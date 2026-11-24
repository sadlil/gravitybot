// Cross-platform OS-sandboxed shell execution engine for Bot Computer ("workspace" mode).
// - macOS: /usr/bin/sandbox-exec (Seatbelt SBPL profile confined to Bot Drive + Shared Team Drive)
// - Linux: bwrap (bubblewrap mount/PID/network namespaces confined to Bot Drive + Shared Team Drive)
// - Windows: restricted PowerShell / cmd runner with isolated HOME/USERPROFILE/TEMP and sanitized env

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { getBotComputerDir, getSharedComputerDir, isDryRun } from '../core/paths.mjs';
import { ensureBotComputerDirs, findBot, loadState, recordBotComputerTelemetry, resolveSafeDrivePath } from '../store/index.mjs';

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

export function escapeSbplString(str) {
  return String(str || '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"');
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
    const bin = resolveExecutable([process.env.GRAVITYBOT_SANDBOX_EXEC_PATH?.trim(), '/usr/bin/sandbox-exec', 'sandbox-exec']);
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

export function buildMacosSeatbeltProfile({
  botRoot,
  sharedRoot,
  sandboxTmpDir,
  allowNetwork = false,
  extraReadOnlyPaths = []
}) {
  const realBotRoot = safeRealpath(botRoot);
  const realSharedRoot = safeRealpath(sharedRoot);
  const realTmpDir = safeRealpath(sandboxTmpDir);
  const browserProfilePath = join(realBotRoot, 'browser-profile');

  // Include current Node runtime prefix (e.g. nvm/volta/asdf) read-only so `node` works inside sandbox
  const nodeBinDir = dirname(safeRealpath(process.execPath));
  const nodePrefixDir = dirname(nodeBinDir);

  const readOnlyPaths = Array.from(
    new Set(
      [...MACOS_READ_ONLY_SYSTEM_SUBPATHS, nodePrefixDir, ...extraReadOnlyPaths]
        .filter((p) => typeof p === 'string' && p.startsWith('/'))
        .map((p) => p.replace(/\/+$/, '') || '/')
    )
  );

  const lines = [
    '(version 1)',
    '(deny default)',
    '(allow process-exec)',
    '(allow process-fork)',
    '(allow signal (target self))',
    '(allow sysctl-read)',
    '(allow mach-lookup)',
    '(allow ipc-posix-shm)',
    '(allow file-read-metadata)',
    '(allow file-read-data (literal "/"))',
    '(allow file-read* file-write* (literal "/dev/null") (literal "/dev/zero") (literal "/dev/random") (literal "/dev/urandom") (literal "/dev/tty") (literal "/dev/dtracehelper"))',
    '(allow file-ioctl (literal "/dev/tty") (literal "/dev/null"))',
    // Confined read-write drives for this Bot
    `(allow file-read* file-write* (subpath "${escapeSbplString(realBotRoot)}"))`,
    `(allow file-read* file-write* (subpath "${escapeSbplString(realSharedRoot)}"))`,
    `(allow file-read* file-write* (subpath "${escapeSbplString(realTmpDir)}"))`,
    // Block access to internal browser session cookies/profile inside Bot Drive
    `(deny file-read* file-write* (subpath "${escapeSbplString(browserProfilePath)}"))`
  ];

  for (const roPath of readOnlyPaths) {
    lines.push(`(allow file-read* (subpath "${escapeSbplString(roPath)}"))`);
  }

  if (allowNetwork) {
    lines.push('(allow network-outbound)');
    lines.push('(allow network-inbound (local ip "localhost:*"))');
    lines.push('(allow system-socket)');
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
  existingSystemPaths = null
}) {
  const realBotRoot = safeRealpath(botRoot);
  const realSharedRoot = safeRealpath(sharedRoot);
  const realTmpDir = safeRealpath(sandboxTmpDir);
  const realCwd = safeRealpath(cwd || realBotRoot);
  const browserProfilePath = join(realBotRoot, 'browser-profile');

  const args = [
    '--die-with-parent',
    '--new-session',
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

  args.push('--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp');
  args.push('--bind', realBotRoot, realBotRoot);
  args.push('--bind', realSharedRoot, realSharedRoot);
  args.push('--bind', realTmpDir, realTmpDir);

  if (existsSync(browserProfilePath)) {
    args.push('--tmpfs', browserProfilePath);
  }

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
  platform = process.platform,
  backendInfo = null
}) {
  const info = backendInfo || detectSandboxBackend({ platform });
  const env = buildSanitizedEnv({ botId, botRoot, sharedRoot, sandboxTmpDir, platform });
  const realCwd = safeRealpath(cwd || botRoot);

  if (info.backend === 'macos-seatbelt') {
    const profile = buildMacosSeatbeltProfile({ botRoot, sharedRoot, sandboxTmpDir, allowNetwork });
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
    const args = buildLinuxBwrapArgs({ command, botRoot, sharedRoot, sandboxTmpDir, cwd: realCwd, allowNetwork });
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
    const args = isCmd
      ? ['/d', '/s', '/c', command]
      : ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command];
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
    conversationId = null
  } = {},
  { forceReal = false } = {}
) {
  const trimmedCmd = String(command || '').trim();
  if (!trimmedCmd) throw new Error('command is required.');
  if (!botId) throw new Error('botId is required.');

  const state = loadState();
  const bot = findBot(state, botId);
  const resolvedBotId = bot ? bot.id : String(botId).trim();

  const { botRoot, sharedRoot } = ensureBotComputerDirs(resolvedBotId);
  const sandboxTmpDir = join(botRoot, '.tmp');
  mkdirSync(sandboxTmpDir, { recursive: true });

  const normScope = scope === 'shared' ? 'shared' : 'bot';
  const safeCwd = resolveSafeDrivePath({ botId: resolvedBotId, scope: normScope, relPath: cwd || '' });
  mkdirSync(safeCwd.targetPath, { recursive: true });

  const clampedTimeout = Math.min(Math.max(Number(timeoutMs) || DEFAULT_SHELL_TIMEOUT_MS, 1_000), MAX_SHELL_TIMEOUT_MS);

  if (isDryRun() && !forceReal) {
    const dryStdout = `[dry-run sandbox] ${trimmedCmd}\n`;
    recordBotComputerTelemetry(resolvedBotId, {
      conversationId,
      commands: [
        {
          command: trimmedCmd,
          summary: 'Sandboxed shell (dry-run)',
          cwd: safeCwd.relPath || '~',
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
      cwd: safeCwd.targetPath,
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
    cwd: safeCwd.targetPath,
    allowNetwork: Boolean(allowNetwork)
  });

  const startedAt = Date.now();
  recordBotComputerTelemetry(resolvedBotId, {
    conversationId,
    commands: [
      {
        command: trimmedCmd,
        summary: 'Running…',
        cwd: safeCwd.relPath || '~',
        status: 'running'
      }
    ]
  });

  const execResult = await new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(spec.file, spec.args, {
      cwd: spec.cwd,
      env: spec.env,
      stdio: ['ignore', 'pipe', 'pipe']
    });

    const outState = { chunks: [], bytes: 0, truncated: false };
    const errState = { chunks: [], bytes: 0, truncated: false };
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore kill error
      }
      setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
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
        cwd: safeCwd.relPath || '~',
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
