// Cross-platform OS-sandboxed shell execution engine for Bot Computer ("workspace" mode).
// - macOS: /usr/bin/sandbox-exec (Seatbelt SBPL profile confined to Bot Drive + Shared Team Drive)
// - Linux: bwrap (bubblewrap mount/PID/network namespaces confined to Bot Drive + Shared Team Drive)
// - Windows: restricted PowerShell / cmd runner with isolated HOME/USERPROFILE/TEMP and sanitized env

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import loadStudioConfig from '../../studio.config.mjs';
import { isDryRun } from '../core/paths.mjs';
import {
  ensureBotComputerDirs,
  expandHostDirInput,
  filterSafeActiveMounts,
  findBot,
  loadState,
  recordBotComputerTelemetry,
  resolveSafeDrivePath
} from '../store/index.mjs';

export const DEFAULT_SHELL_TIMEOUT_MS = 30_000;
export const MAX_SHELL_TIMEOUT_MS = 120_000;
export const MAX_SHELL_OUTPUT_BYTES = 64 * 1024;

const SAFE_POSIX_ENV_KEYS = [
  'PATH',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'TERM',
  'TZ',
  'COLORTERM',
  'NO_COLOR',
  'NODE_ENV',
  'PYTHONUTF8'
];

const SAFE_WINDOWS_ENV_KEYS = [
  ...SAFE_POSIX_ENV_KEYS,
  'SYSTEMROOT',
  'COMSPEC',
  'PATHEXT',
  'WINDIR',
  'OS',
  'NUMBER_OF_PROCESSORS',
  'PROCESSOR_ARCHITECTURE',
  'PROGRAMFILES',
  'PROGRAMFILES(X86)',
  'COMMONPROGRAMFILES',
  'SYSTEMDRIVE'
];

const MACOS_READ_ONLY_SYSTEM_SUBPATHS = [
  '/usr',
  '/bin',
  '/sbin',
  '/System',
  '/Library',
  '/opt/homebrew',
  '/opt/local',
  '/etc',
  '/private/etc',
  '/var/db',
  '/private/var/db',
  '/var/run',
  '/private/var/run',
  '/dev',
  '/Applications/Xcode.app',
  '/Applications/CommandLineTools'
];

const LINUX_READ_ONLY_SYSTEM_PATHS = ['/usr', '/bin', '/sbin', '/lib', '/lib64', '/etc', '/opt'];

function safeRealpath(targetPath) {
  try {
    return realpathSync(targetPath);
  } catch {
    return resolve(targetPath);
  }
}

function nearestRealpath(targetPath) {
  const resolved = resolve(targetPath);
  if (existsSync(resolved)) return safeRealpath(resolved);
  let cur = resolved;
  const tail = [];
  for (;;) {
    if (existsSync(cur)) {
      const base = safeRealpath(cur);
      return tail.length ? join(base, ...tail.reverse()) : base;
    }
    const parent = dirname(cur);
    if (parent === cur) return resolved;
    tail.push(basename(cur));
    cur = parent;
  }
}

export function escapeSbplString(str) {
  return String(str || '')
    .replace(/\0/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r');
}

function compareMountDepth(aPath, bPath) {
  const aDepth = String(aPath || '')
    .split('/')
    .filter(Boolean).length;
  const bDepth = String(bPath || '')
    .split('/')
    .filter(Boolean).length;
  return aDepth - bDepth || aPath.length - bPath.length || aPath.localeCompare(bPath);
}

function resolveExecutable(candidates = []) {
  for (const cand of candidates) {
    if (!cand) continue;
    if (cand.includes('/') || cand.includes('\\')) {
      if (existsSync(cand)) return cand;
      continue;
    }
    const probe = process.platform === 'win32' ? 'where' : 'which';
    try {
      const res = spawnSync(probe, [cand], { encoding: 'utf-8', timeout: 2000 });
      if (res.status === 0 && res.stdout) {
        const first = res.stdout
          .split(/\r?\n/)
          .map((l) => l.trim())
          .find(Boolean);
        if (first && existsSync(first)) return first;
      }
    } catch {
      // ignore probe failure
    }
  }
  return null;
}

export function detectSandboxBackend({ platform = process.platform } = {}) {
  if (platform === 'darwin') {
    const bin = resolveExecutable([
      process.env.GRAVITYBOT_SANDBOX_EXEC_PATH?.trim(),
      '/usr/bin/sandbox-exec',
      'sandbox-exec'
    ]);
    if (bin) {
      return { platform, backend: 'macos-seatbelt', binary: bin, enforcedOsBoundary: true };
    }
    return { platform, backend: 'unavailable', binary: null, enforcedOsBoundary: false };
  }

  if (platform === 'linux') {
    const bwrap = resolveExecutable([process.env.GRAVITYBOT_BWRAP_PATH?.trim(), '/usr/bin/bwrap', 'bwrap']);
    if (bwrap) {
      return { platform, backend: 'linux-bwrap', binary: bwrap, enforcedOsBoundary: true };
    }
    return { platform, backend: 'unavailable', binary: null, enforcedOsBoundary: false };
  }

  if (platform === 'win32') {
    const customWrapper = process.env.GRAVITYBOT_WIN_SANDBOX_EXE?.trim();
    if (customWrapper && existsSync(customWrapper)) {
      return { platform, backend: 'windows-wrapper', binary: customWrapper, enforcedOsBoundary: true };
    }
    const shellBin =
      resolveExecutable(['pwsh.exe', 'powershell.exe', process.env.COMSPEC || 'C:\\Windows\\System32\\cmd.exe']) ||
      'powershell.exe';
    return { platform, backend: 'windows-restricted', binary: shellBin, enforcedOsBoundary: false };
  }

  return { platform, backend: 'unavailable', binary: null, enforcedOsBoundary: false };
}

export function buildSanitizedEnv({
  botId,
  botRoot,
  sharedRoot,
  sandboxTmpDir,
  extraMounts = [],
  platform = process.platform,
  baseEnv = process.env
}) {
  const allowKeys = platform === 'win32' ? SAFE_WINDOWS_ENV_KEYS : SAFE_POSIX_ENV_KEYS;
  const env = {};
  for (const key of allowKeys) {
    if (typeof baseEnv[key] === 'string' && baseEnv[key].length > 0) {
      env[key] = baseEnv[key];
    }
  }

  if (!env.PATH) {
    env.PATH =
      platform === 'win32'
        ? 'C:\\Windows\\System32;C:\\Windows'
        : '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin';
  }

  const extraBinDirs = [];
  for (const m of extraMounts || []) {
    const raw = String(m?.path || '')
      .trim()
      .replace(/[\\/]+$/, '');
    if (raw && (raw.endsWith('/bin') || raw.endsWith('\\bin'))) {
      extraBinDirs.push(safeRealpath(raw));
    }
  }
  if (extraBinDirs.length) {
    const sepChar = platform === 'win32' ? ';' : ':';
    // Append extra bin directories AFTER trusted OS paths so mounted folders cannot hijack system binaries (sh, git, ls, rg)
    const merged = [...String(env.PATH || '').split(sepChar), ...extraBinDirs].filter(Boolean);
    env.PATH = Array.from(new Set(merged)).join(sepChar);
  }

  env.HOME = botRoot;
  env.TMPDIR = sandboxTmpDir;
  env.TMP = sandboxTmpDir;
  env.TEMP = sandboxTmpDir;
  env.XDG_CACHE_HOME = join(sandboxTmpDir, 'cache');
  env.XDG_CONFIG_HOME = join(sandboxTmpDir, 'config');
  env.XDG_DATA_HOME = join(sandboxTmpDir, 'data');
  env.GRAVITYBOT_BOT_ID = String(botId || '');
  env.GRAVITYBOT_BOT_DRIVE = botRoot;
  env.GRAVITYBOT_SHARED_DRIVE = sharedRoot;
  env.GRAVITYBOT_SANDBOX = '1';

  if (platform === 'win32') {
    env.USERPROFILE = botRoot;
    env.APPDATA = join(sandboxTmpDir, 'appdata');
    env.LOCALAPPDATA = join(sandboxTmpDir, 'localappdata');
  }

  return env;
}

const MACOS_SAFE_MACH_SERVICES = [
  'com.apple.system.logger',
  'com.apple.system.notification_center',
  'com.apple.system.opendirectoryd.libinfo',
  'com.apple.system.opendirectoryd.membership',
  'com.apple.diagnosticd',
  'com.apple.bsd.dirhelper',
  'com.apple.CoreServices.coreservicesd'
];

const MACOS_NETWORK_MACH_SERVICES = [
  'com.apple.SystemConfiguration.configd',
  'com.apple.SystemConfiguration.DNSConfiguration',
  'com.apple.DNSService.mDNSResponder',
  'com.apple.trustd',
  'com.apple.trustd.agent',
  'com.apple.TrustEvaluationAgent',
  'com.apple.ocspd'
];

export function buildMacosSeatbeltProfile({
  botRoot,
  sharedRoot,
  sandboxTmpDir,
  allowNetwork = false,
  readOnly = false,
  extraReadOnlyPaths = [],
  extraMounts = [],
  blockedOutboundPorts = []
}) {
  const realBotRoot = safeRealpath(botRoot);
  const realSharedRoot = safeRealpath(sharedRoot);
  const realTmpDir = safeRealpath(sandboxTmpDir);
  const browserProfilePath = join(realBotRoot, 'browser-profile');

  // Include current Node runtime prefix read-only so `node` works inside sandbox,
  // but NEVER expose `/` or the user's home directory (e.g., if node lives in ~/bin/node).
  const userHome = safeRealpath(homedir());
  const nodeBinDir = dirname(safeRealpath(process.execPath));
  const nodePrefixDir = dirname(nodeBinDir);
  const isTooBroad = (p) => {
    const norm = String(p || '').replace(/\/+$/, '') || '/';
    return (
      norm === '/' || norm === '/Users' || norm === '/home' || norm === userHome || userHome.startsWith(`${norm}/`)
    );
  };
  const safeNodePath = !isTooBroad(nodePrefixDir) ? nodePrefixDir : !isTooBroad(nodeBinDir) ? nodeBinDir : null;

  const sortedExtraMounts = [];
  const seenMounts = new Set([realBotRoot, realSharedRoot, realTmpDir]);
  for (const m of extraMounts || []) {
    if (!m?.path || !existsSync(m.path)) continue;
    const realMount = safeRealpath(m.path);
    if (!realMount.startsWith('/') || seenMounts.has(realMount)) continue;
    if (isTooBroad(realMount)) continue;
    seenMounts.add(realMount);
    sortedExtraMounts.push({
      realMount: realMount.replace(/\/+$/, '') || '/',
      access: m.access === 'ro' ? 'ro' : 'rw'
    });
  }
  sortedExtraMounts.sort((a, b) => compareMountDepth(a.realMount, b.realMount));

  const readOnlyPaths = Array.from(
    new Set(
      [...MACOS_READ_ONLY_SYSTEM_SUBPATHS, ...(safeNodePath ? [safeNodePath] : []), ...extraReadOnlyPaths]
        .filter((p) => typeof p === 'string' && p.startsWith('/'))
        .map((p) => p.replace(/\/+$/, '') || '/')
        .filter((p) => !isTooBroad(p))
    )
  );

  const machServices = allowNetwork
    ? [...MACOS_SAFE_MACH_SERVICES, ...MACOS_NETWORK_MACH_SERVICES]
    : MACOS_SAFE_MACH_SERVICES;
  const machRules = machServices.map((svc) => `(global-name "${escapeSbplString(svc)}")`).join(' ');
  const driveOps = readOnly ? 'file-read*' : 'file-read* file-write*';

  const lines = [
    '(version 1)',
    '(deny default)',
    '(allow process-exec)',
    '(allow process-fork)',
    '(allow signal (target self))',
    '(allow sysctl-read)',
    `(allow mach-lookup ${machRules})`,
    '(allow file-read-metadata)',
    '(allow file-read-data (literal "/"))',
    '(allow file-read* file-write* (literal "/dev/null") (literal "/dev/zero") (literal "/dev/random") (literal "/dev/urandom") (literal "/dev/tty") (literal "/dev/dtracehelper"))',
    '(allow file-ioctl (literal "/dev/tty") (literal "/dev/null"))',
    ...readOnlyPaths.map((roPath) => `(allow file-read* (subpath "${escapeSbplString(roPath)}"))`),
    // Confined drives for this Bot (read-only when routineAccess === 'read_only')
    `(allow ${driveOps} (subpath "${escapeSbplString(realBotRoot)}"))`,
    `(deny file-write-unlink (literal "${escapeSbplString(realBotRoot)}"))`,
    `(allow ${driveOps} (subpath "${escapeSbplString(realSharedRoot)}"))`,
    `(deny file-write-unlink (literal "${escapeSbplString(realSharedRoot)}"))`,
    `(allow ${driveOps} (subpath "${escapeSbplString(realTmpDir)}"))`,
    // Emit extra mounts in shallow-to-deep order so multi-level nested ro/rw overrides win cleanly in Seatbelt,
    // while preventing mount-root deletion/symlink-swap and protecting .git/hooks, .git/config, and .envrc
    ...sortedExtraMounts.flatMap((m) => {
      const escaped = escapeSbplString(m.realMount);
      if (m.access === 'ro' || readOnly) {
        return [`(allow file-read* (subpath "${escaped}"))`, `(deny file-write* (subpath "${escaped}"))`];
      }
      return [
        `(allow file-read* file-write* (subpath "${escaped}"))`,
        `(deny file-write-unlink (literal "${escaped}"))`,
        `(deny file-write* (subpath "${escaped}/.git/hooks") (literal "${escaped}/.git/config") (literal "${escaped}/.envrc"))`
      ];
    }),
    // Block access to internal browser session cookies/profile inside Bot Drive
    `(deny file-read* file-write* (subpath "${escapeSbplString(browserProfilePath)}"))`
  ];

  if (allowNetwork) {
    // Allow outbound IP + macOS DNS resolver socket (other local Unix sockets like docker.sock stay denied by default),
    // allow ICMP/UDP replies via network-inbound while denying listening sockets (network-bind), loopback, and Studio's LAN port.
    lines.push('(allow network-outbound (remote ip))');
    lines.push('(allow network-outbound (literal "/private/var/run/mDNSResponder"))');
    lines.push('(allow network-outbound (literal "/var/run/mDNSResponder"))');
    lines.push('(allow network-inbound (local ip))');
    lines.push('(allow system-socket)');
    lines.push('(deny network-bind)');
    lines.push('(deny network-outbound (remote ip "localhost:*"))');
    const portSet = new Set(
      (blockedOutboundPorts || [])
        .map((p) => Number.parseInt(String(p), 10))
        .filter((p) => Number.isInteger(p) && p > 0 && p <= 65535)
    );
    try {
      const cfg = loadStudioConfig();
      if (Number.isInteger(cfg.lanPort) && cfg.lanPort > 0 && cfg.lanPort <= 65535) {
        portSet.add(cfg.lanPort);
      }
    } catch {
      // ignore config lookup errors
    }
    for (const p of portSet) {
      lines.push(`(deny network-outbound (remote ip "*:${p}"))`);
    }
  } else {
    lines.push('(deny network*)');
  }

  return `${lines.join('\n')}\n`;
}

export function buildLinuxBwrapArgs({
  command,
  botRoot,
  sharedRoot,
  sandboxTmpDir,
  cwd,
  allowNetwork = false,
  readOnly = false,
  existingSystemPaths = null,
  resolvConfTarget = null,
  extraMounts = []
}) {
  const realBotRoot = safeRealpath(botRoot);
  const realSharedRoot = safeRealpath(sharedRoot);
  const realTmpDir = safeRealpath(sandboxTmpDir);
  const realCwd = safeRealpath(cwd || realBotRoot);
  const browserProfilePath = join(realBotRoot, 'browser-profile');

  const args = [
    '--die-with-parent',
    '--new-session',
    '--cap-drop',
    'ALL',
    '--unshare-pid',
    '--unshare-ipc',
    '--unshare-uts'
  ];

  if (!allowNetwork) {
    args.push('--unshare-net');
  }

  const sysPaths = Array.isArray(existingSystemPaths)
    ? existingSystemPaths
    : LINUX_READ_ONLY_SYSTEM_PATHS.filter((p) => existsSync(p));

  for (const sp of sysPaths) {
    args.push('--ro-bind', sp, sp);
  }

  // On systemd-resolved hosts, /etc/resolv.conf symlinks into /run/systemd/resolve/*.
  // Bind only that single resolved file read-only when network is enabled, without exposing /run.
  if (allowNetwork) {
    const resolvedResolvConf =
      typeof resolvConfTarget === 'string'
        ? resolvConfTarget.trim()
        : existsSync('/etc/resolv.conf')
          ? safeRealpath('/etc/resolv.conf')
          : '';
    if (resolvedResolvConf && resolvedResolvConf.startsWith('/')) {
      const coveredBySysPath = sysPaths.some((sp) => {
        const cleanSp = sp.replace(/\/+$/, '') || '/';
        return resolvedResolvConf === cleanSp || resolvedResolvConf.startsWith(`${cleanSp}/`);
      });
      const targetExists =
        typeof resolvConfTarget === 'string'
          ? true
          : existsSync(resolvedResolvConf) &&
            (() => {
              try {
                return statSync(resolvedResolvConf).isFile();
              } catch {
                return false;
              }
            })();
      if (!coveredBySysPath && targetExists) {
        args.push('--ro-bind', resolvedResolvConf, resolvedResolvConf);
      }
    }
  }

  const bindFlag = readOnly ? '--ro-bind' : '--bind';
  args.push('--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp');
  args.push(bindFlag, realBotRoot, realBotRoot);
  args.push(bindFlag, realSharedRoot, realSharedRoot);
  args.push(bindFlag, realTmpDir, realTmpDir);
  const boundRoots = new Set([realBotRoot, realSharedRoot, realTmpDir]);
  const sortedMounts = [];
  for (const m of extraMounts || []) {
    if (!m?.path || !existsSync(m.path)) continue;
    const realMount = safeRealpath(m.path);
    if (boundRoots.has(realMount)) continue;
    boundRoots.add(realMount);
    sortedMounts.push({ realMount, access: m.access === 'ro' ? 'ro' : 'rw' });
  }
  // Sort parents before children by path segment depth so nested ro/rw overrides take precedence in bwrap
  sortedMounts.sort((a, b) => compareMountDepth(a.realMount, b.realMount));
  for (const m of sortedMounts) {
    const isRoMount = m.access === 'ro' || readOnly;
    args.push(isRoMount ? '--ro-bind' : '--bind', m.realMount, m.realMount);
    if (!isRoMount) {
      for (const guardedRel of [join('.git', 'hooks'), join('.git', 'config'), '.envrc']) {
        const guardedPath = join(m.realMount, guardedRel);
        try {
          if (existsSync(guardedPath) && !lstatSync(guardedPath).isSymbolicLink()) {
            args.push('--ro-bind', guardedPath, guardedPath);
          }
        } catch {
          // ignore transient stat errors
        }
      }
    }
  }

  // Unconditionally mask browser-profile inside the container so pre-creation races cannot expose or poison cookies
  args.push('--tmpfs', browserProfilePath);

  args.push('--chdir', realCwd, '--', '/bin/sh', '-lc', command);
  return args;
}

export function buildSandboxSpawnSpec({
  command,
  botId,
  botRoot,
  sharedRoot,
  sandboxTmpDir,
  cwd,
  allowNetwork = false,
  readOnly = false,
  extraMounts = [],
  platform = process.platform,
  backendInfo = null
}) {
  const info = backendInfo || detectSandboxBackend({ platform });
  const env = buildSanitizedEnv({ botId, botRoot, sharedRoot, sandboxTmpDir, extraMounts, platform });
  const realCwd = safeRealpath(cwd || botRoot);

  if (info.backend === 'macos-seatbelt') {
    const profile = buildMacosSeatbeltProfile({
      botRoot,
      sharedRoot,
      sandboxTmpDir,
      allowNetwork,
      readOnly,
      extraMounts
    });
    return {
      backend: info.backend,
      enforcedOsBoundary: true,
      file: info.binary,
      args: ['-p', profile, '/bin/zsh', '-lc', command],
      cwd: realCwd,
      env
    };
  }

  if (info.backend === 'linux-bwrap') {
    const args = buildLinuxBwrapArgs({
      command,
      botRoot,
      sharedRoot,
      sandboxTmpDir,
      cwd: realCwd,
      allowNetwork,
      readOnly,
      extraMounts
    });
    return {
      backend: info.backend,
      enforcedOsBoundary: true,
      file: info.binary,
      args,
      cwd: realCwd,
      env
    };
  }

  if (info.backend === 'windows-wrapper') {
    return {
      backend: info.backend,
      enforcedOsBoundary: true,
      file: info.binary,
      args: ['--cwd', realCwd, '--bot-root', botRoot, '--shared-root', sharedRoot, '--', command],
      cwd: realCwd,
      env
    };
  }

  if (info.backend === 'windows-restricted') {
    const lowerBin = String(info.binary || '').toLowerCase();
    const isCmd = lowerBin.endsWith('cmd.exe');
    const args = isCmd ? ['/d', '/s', '/c', command] : ['-NoProfile', '-NonInteractive', '-Command', command];
    return {
      backend: info.backend,
      enforcedOsBoundary: false,
      file: info.binary,
      args,
      cwd: realCwd,
      env
    };
  }

  throw new Error(
    `No OS sandbox backend is available on ${platform}. Install bubblewrap (bwrap) on Linux or ensure /usr/bin/sandbox-exec is present on macOS.`
  );
}

function appendCapped(current, chunk, maxBytes) {
  if (current.truncated) return current;
  const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf-8');
  const remaining = maxBytes - current.bytes;
  if (remaining <= 0) {
    current.truncated = true;
    return current;
  }
  if (buf.length > remaining) {
    current.chunks.push(buf.subarray(0, remaining));
    current.bytes += remaining;
    current.truncated = true;
  } else {
    current.chunks.push(buf);
    current.bytes += buf.length;
  }
  return current;
}

export async function runSandboxedBotCommand(
  {
    botId,
    command,
    cwd = '',
    scope = 'bot',
    timeoutMs = DEFAULT_SHELL_TIMEOUT_MS,
    allowNetwork = false,
    readOnly = false,
    conversationId = null
  } = {},
  { forceReal = false, allowUnsandboxedFallback = false, platform = process.platform, backendInfo = null } = {}
) {
  const trimmedCmd = String(command || '').trim();
  if (!trimmedCmd) throw new Error('command is required.');
  if (!botId) throw new Error('botId is required.');

  const state = loadState();
  const bot = findBot(state, botId);
  if (!bot) throw new Error(`Bot not found: ${botId}`);
  const resolvedBotId = bot.id;

  const { botRoot, sharedRoot } = ensureBotComputerDirs(resolvedBotId);
  const sandboxTmpDir = join(botRoot, '.tmp');
  mkdirSync(sandboxTmpDir, { recursive: true, mode: 0o700 });

  // Pre-create browser-profile safely (rejecting symlinks) so Linux bwrap always mounts --tmpfs over it
  const browserProfilePath = join(botRoot, 'browser-profile');
  if (existsSync(browserProfilePath)) {
    if (lstatSync(browserProfilePath).isSymbolicLink()) {
      throw new Error('Internal browser-profile directory cannot be a symbolic link.');
    }
  } else {
    mkdirSync(browserProfilePath, { recursive: true, mode: 0o700 });
  }

  const normScope = scope === 'shared' ? 'shared' : 'bot';
  const rawCwd = String(cwd || '').trim();
  if (rawCwd.includes('\0')) throw new Error('Invalid working directory path.');

  const extraMounts = filterSafeActiveMounts(bot?.computer?.mountedDirs).map((m) => ({
    path: m.realPath,
    access: m.access
  }));

  const isAbsCwd =
    rawCwd.startsWith('/') || rawCwd === '~' || rawCwd.startsWith('~/') || /^[a-zA-Z]:[\\/]/.test(rawCwd);
  let targetCwd = '';
  let cwdLabel = '';
  if (isAbsCwd) {
    const expandedCwd = expandHostDirInput(rawCwd);
    const canonicalCwd = nearestRealpath(expandedCwd);
    const realBotRoot = safeRealpath(botRoot);
    const realSharedRoot = safeRealpath(sharedRoot);
    const browserProfilePath = join(realBotRoot, 'browser-profile');
    if (canonicalCwd === browserProfilePath || canonicalCwd.startsWith(`${browserProfilePath}${sep}`)) {
      throw new Error('Cannot use browser-profile as working directory.');
    }
    const allowedRoots = [
      { root: realBotRoot, access: 'rw' },
      { root: realSharedRoot, access: 'rw' },
      ...extraMounts.map((m) => ({ root: safeRealpath(m.path), access: m.access === 'ro' ? 'ro' : 'rw' }))
    ];
    let bestMatch = null;
    for (const entry of allowedRoots) {
      if (canonicalCwd === entry.root || canonicalCwd.startsWith(`${entry.root}${sep}`)) {
        if (!bestMatch || entry.root.length > bestMatch.root.length) bestMatch = entry;
      }
    }
    if (!bestMatch) {
      throw new Error('Path must stay inside the Bot Computer drive or a mounted directory.');
    }
    if (existsSync(canonicalCwd) && !statSync(canonicalCwd).isDirectory()) {
      throw new Error(`Working directory is not a folder: ${canonicalCwd}`);
    }
    if (bestMatch.access === 'ro') {
      if (!existsSync(canonicalCwd)) {
        throw new Error(`Directory does not exist inside read-only mount: ${canonicalCwd}`);
      }
    } else {
      mkdirSync(canonicalCwd, { recursive: true });
    }
    targetCwd = canonicalCwd;
    cwdLabel = canonicalCwd;
  } else {
    const safeCwd = resolveSafeDrivePath({ botId: resolvedBotId, scope: normScope, relPath: rawCwd });
    mkdirSync(safeCwd.targetPath, { recursive: true });
    targetCwd = safeCwd.targetPath;
    cwdLabel = safeCwd.relPath || '~';
  }

  const clampedTimeout = Math.min(Math.max(Number(timeoutMs) || DEFAULT_SHELL_TIMEOUT_MS, 1_000), MAX_SHELL_TIMEOUT_MS);

  if (isDryRun() && !forceReal) {
    const dryStdout = `[dry-run sandbox] ${trimmedCmd}\n`;
    recordBotComputerTelemetry(resolvedBotId, {
      conversationId,
      commands: [
        {
          command: trimmedCmd,
          summary: 'Sandboxed shell (dry-run)',
          cwd: cwdLabel,
          status: 'done',
          exitCode: 0,
          stdout: dryStdout,
          stderr: ''
        }
      ]
    });
    return {
      ok: true,
      dryRun: true,
      backend: detectSandboxBackend().backend,
      enforcedOsBoundary: detectSandboxBackend().enforcedOsBoundary,
      exitCode: 0,
      signal: null,
      timedOut: false,
      cwd: targetCwd,
      botRoot,
      sharedRoot,
      stdout: dryStdout,
      stderr: '',
      truncated: false,
      durationMs: 1
    };
  }

  const spec = buildSandboxSpawnSpec({
    command: trimmedCmd,
    botId: resolvedBotId,
    botRoot,
    sharedRoot,
    sandboxTmpDir,
    cwd: targetCwd,
    allowNetwork: Boolean(allowNetwork),
    readOnly: Boolean(readOnly),
    extraMounts,
    platform,
    backendInfo
  });

  const allowUnsandboxed =
    Boolean(allowUnsandboxedFallback) ||
    /^(1|true|yes)$/i.test(String(process.env.GRAVITYBOT_ALLOW_UNSANDBOXED_WINDOWS || ''));
  if (!spec.enforcedOsBoundary && !allowUnsandboxed) {
    throw new Error(
      `Refusing to run Bot Computer shell without an OS-enforced sandbox on ${platform}. Configure GRAVITYBOT_WIN_SANDBOX_EXE or switch to an OS with sandbox-exec / bwrap.`
    );
  }

  const startedAt = Date.now();
  recordBotComputerTelemetry(resolvedBotId, {
    conversationId,
    commands: [
      {
        command: trimmedCmd,
        summary: 'Running…',
        cwd: cwdLabel,
        status: 'running'
      }
    ]
  });

  const isPosix = process.platform !== 'win32';
  const execResult = await new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(spec.file, spec.args, {
      cwd: spec.cwd,
      env: spec.env,
      detached: isPosix,
      stdio: ['ignore', 'pipe', 'pipe']
    });

    const killTree = (sig) => {
      try {
        if (isPosix && child.pid) process.kill(-child.pid, sig);
        else child.kill(sig);
      } catch {
        try {
          child.kill(sig);
        } catch {
          // ignore kill error
        }
      }
    };

    const outState = { chunks: [], bytes: 0, truncated: false };
    const errState = { chunks: [], bytes: 0, truncated: false };
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      killTree('SIGTERM');
      setTimeout(() => {
        killTree('SIGKILL');
      }, 1500).unref?.();
    }, clampedTimeout);
    timer.unref?.();

    child.stdout?.on('data', (chunk) => appendCapped(outState, chunk, MAX_SHELL_OUTPUT_BYTES));
    child.stderr?.on('data', (chunk) => appendCapped(errState, chunk, MAX_SHELL_OUTPUT_BYTES));

    child.on('error', (err) => {
      clearTimeout(timer);
      rejectPromise(err);
    });

    child.on('close', (code, signal) => {
      clearTimeout(timer);
      resolvePromise({
        exitCode: typeof code === 'number' ? code : timedOut ? 124 : 1,
        signal: signal || null,
        timedOut,
        stdout: Buffer.concat(outState.chunks).toString('utf-8'),
        stderr: Buffer.concat(errState.chunks).toString('utf-8'),
        truncated: outState.truncated || errState.truncated,
        durationMs: Date.now() - startedAt
      });
    });
  });

  recordBotComputerTelemetry(resolvedBotId, {
    conversationId,
    commands: [
      {
        command: trimmedCmd,
        summary: `Sandbox (${spec.backend}) exit ${execResult.exitCode}`,
        cwd: cwdLabel,
        status: 'done',
        exitCode: execResult.exitCode,
        stdout: execResult.stdout,
        stderr: execResult.stderr
      }
    ]
  });

  return {
    ok: execResult.exitCode === 0 && !execResult.timedOut,
    backend: spec.backend,
    enforcedOsBoundary: spec.enforcedOsBoundary,
    ...execResult,
    cwd: spec.cwd,
    botRoot,
    sharedRoot
  };
}
