// Bot Computer state, placement overrides, Takeover cards, and confined Bot/Shared Drive storage.

import { execFile } from 'node:child_process';
import {
  closeSync,
  constants as fsConstants,
  copyFileSync,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import {
  COMPUTER_MODE_LABELS,
  COMPUTER_MODES,
  MAX_COMPUTER_ACTIVITY,
  MAX_COMPUTER_FILE_BYTES,
  MAX_COMPUTER_FRAMES,
  MAX_TAKEOVERS
} from '../core/constants.mjs';
import {
  getBotComputerDir,
  getCandidateBrainDirs,
  getComputerRootDir,
  getConversationBrowserSandboxDirs,
  getDataDir,
  getPluginRoot,
  getSharedComputerDir,
  isDryRun
} from '../core/paths.mjs';
import { nowIso, shortId, toStringList } from '../core/utils.mjs';
import { findBot, findThread, requireBot, requireThread } from './bots.mjs';
import { redactSecrets } from './memory.mjs';
import { pushMessage } from './messages.mjs';
import { loadState, makeMessage, mutateState } from './persistence.mjs';

export const COMPUTER_MODE_DETAILS = [
  {
    id: 'off',
    label: COMPUTER_MODE_LABELS.off,
    summary: 'Conversation and memory only — shell, file writes, and browser are off.'
  },
  {
    id: 'browser',
    label: COMPUTER_MODE_LABELS.browser,
    summary: 'Built-in browser and Bot Drive files — host shell and outside edits stay off.'
  },
  {
    id: 'workspace',
    label: COMPUTER_MODE_LABELS.workspace,
    summary: 'Private Bot Drive, Shared Team Drive, built-in browser, and sandboxed shell.'
  },
  {
    id: 'host',
    label: COMPUTER_MODE_LABELS.host,
    summary: 'Approved folders and local tools on this computer under Auto-Review.'
  },
  {
    id: 'container',
    label: COMPUTER_MODE_LABELS.container,
    summary: 'Isolated Docker, Podman, or SSH container target.'
  }
];

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg']);
const HIDDEN_DRIVE_DIRS = new Set(['browser-profile', '.tmp', '.staged_uploads', '.staged_references']);
const O_NOFOLLOW_FLAG = typeof fsConstants?.O_NOFOLLOW === 'number' ? fsConstants.O_NOFOLLOW : 0;
const TEXT_EXTS = new Set([
  '.md',
  '.txt',
  '.json',
  '.jsonl',
  '.csv',
  '.tsv',
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.jsx',
  '.py',
  '.sh',
  '.zsh',
  '.yml',
  '.yaml',
  '.toml',
  '.ini',
  '.cfg',
  '.html',
  '.htm',
  '.css',
  '.sql',
  '.xml',
  '.log'
]);

export function makeDefaultComputer(mode = 'workspace') {
  return {
    mode: COMPUTER_MODES.includes(mode) ? mode : 'workspace',
    status: 'idle',
    currentUrl: null,
    lastScreenPath: null,
    lastScreenAt: null,
    screenHistory: [],
    recentCommands: [],
    visitedOrigins: [],
    blockedOrigins: [],
    allowedPaths: [],
    mountedDirs: [],
    hostConsentGrantedAt: null,
    containerTarget: null
  };
}

const BLOCKED_MOUNT_SYSTEM_ROOTS = [
  '/etc',
  '/private/etc',
  '/proc',
  '/dev',
  '/sys',
  '/boot',
  '/root',
  '/run',
  '/var',
  '/private/var',
  '/opt',
  '/usr',
  '/bin',
  '/sbin',
  '/lib',
  '/lib64',
  '/System',
  '/Library',
  '/Applications',
  '/Volumes',
  '/cores'
];

const BLOCKED_EXACT_TEMP_ROOTS = ['/tmp', '/private/tmp'];
// eslint-disable-next-line no-control-regex -- intentional ASCII control-character validation
const CONTROL_CHARS_RE = /[\x00-\x1f\x7f]/;

export function expandHostDirInput(rawPath) {
  const raw = String(rawPath || '');
  if (CONTROL_CHARS_RE.test(raw)) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed === '~') return resolve(homedir());
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return resolve(homedir(), trimmed.slice(2));
  }
  return resolve(trimmed);
}

function resolveCanonicalMountPath(absPath) {
  const resolved = resolve(absPath);
  if (existsSync(resolved)) {
    try {
      return realpathSync(resolved);
    } catch {
      return resolved;
    }
  }
  let cur = resolved;
  const tail = [];
  for (;;) {
    if (existsSync(cur)) {
      try {
        const realBase = realpathSync(cur);
        return tail.length ? join(realBase, ...tail.reverse()) : realBase;
      } catch {
        return resolved;
      }
    }
    const parent = dirname(cur);
    if (parent === cur) return resolved;
    tail.push(basename(cur));
    cur = parent;
  }
}

function isSameOrChildPath(target, root) {
  return target === root || target.startsWith(`${root}${sep}`);
}

function isStrictChildOfTempRoot(canonicalTarget) {
  const tempRoots = [tmpdir(), ...BLOCKED_EXACT_TEMP_ROOTS].map((p) => resolveCanonicalMountPath(p)).filter(Boolean);
  for (const tmpRoot of tempRoots) {
    if (canonicalTarget.startsWith(`${tmpRoot}${sep}`)) {
      const relSeg = canonicalTarget.slice(tmpRoot.length + sep.length).split(sep)[0] || '';
      // Never allow hidden socket/IPC directories inside /tmp (e.g. .X11-unix, .ICE-unix)
      if (relSeg && !relSeg.startsWith('.')) return true;
    }
  }
  return false;
}

export function isBlockedMountPath(absPath) {
  const raw = String(absPath || '');
  if (!raw || CONTROL_CHARS_RE.test(raw)) return true;
  const resolved = resolve(raw);
  const canonical = resolveCanonicalMountPath(resolved);
  if (canonical === '/' || resolved === '/' || /^[a-zA-Z]:[\\/]?$/.test(canonical)) {
    return true;
  }

  // Block exact OS temp roots (/tmp, /private/tmp, os.tmpdir()) and hidden /tmp/.* IPC dirs
  for (const tmpRoot of [tmpdir(), ...BLOCKED_EXACT_TEMP_ROOTS]) {
    const tmpResolved = resolve(tmpRoot);
    const tmpCanonical = resolveCanonicalMountPath(tmpResolved);
    if (resolved === tmpResolved || canonical === tmpCanonical) {
      return true;
    }
    if (canonical.startsWith(`${tmpCanonical}${sep}`)) {
      const firstSeg = canonical.slice(tmpCanonical.length + sep.length).split(sep)[0] || '';
      if (firstSeg.startsWith('.')) return true;
    }
  }

  const homeRaw = resolve(homedir());
  const homeCanonical = resolveCanonicalMountPath(homeRaw);
  if (resolved === homeRaw || canonical === homeCanonical) {
    return true;
  }

  // Block ALL hidden dot-directories/files directly inside $HOME (~/.ssh, ~/.config/*, ~/.local/*, ~/.gemini, etc.)
  for (const [candidate, baseHome] of [
    [resolved, homeRaw],
    [canonical, homeCanonical]
  ]) {
    if (candidate.startsWith(`${baseHome}${sep}`)) {
      const topHomeSeg = candidate.slice(baseHome.length + sep.length).split(sep)[0] || '';
      if (topHomeSeg.startsWith('.')) return true;
    }
  }

  const inScopedTempSubdir = isStrictChildOfTempRoot(canonical);

  for (const sysRoot of BLOCKED_MOUNT_SYSTEM_ROOTS) {
    const sysCanonical = resolveCanonicalMountPath(sysRoot);
    // On macOS, os.tmpdir() resolves under /private/var/folders/.../T; allow explicit non-hidden child folders there
    // while keeping /var, /private/var, /var/db, /var/run, and tmpdir() root itself strictly blocked.
    if (inScopedTempSubdir && (sysRoot === '/var' || sysRoot === '/private/var')) {
      continue;
    }
    if (isSameOrChildPath(resolved, sysRoot) || isSameOrChildPath(canonical, sysCanonical)) {
      return true;
    }
  }

  const sensitiveDirs = [
    join(homeRaw, 'Library'),
    join(homeRaw, 'bin'),
    join(homeRaw, '.ssh'),
    join(homeRaw, '.gnupg'),
    join(homeRaw, '.aws'),
    join(homeRaw, '.kube'),
    join(homeRaw, '.docker'),
    join(homeRaw, '.config'),
    join(homeRaw, '.local'),
    join(homeRaw, '.azure'),
    join(homeRaw, '.password-store'),
    join(homeRaw, '.gemini'),
    getPluginRoot(),
    getDataDir(),
    getComputerRootDir()
  ];
  for (const dir of sensitiveDirs) {
    const dirResolved = resolve(dir);
    const dirCanonical = resolveCanonicalMountPath(dirResolved);
    if (isSameOrChildPath(resolved, dirResolved) || isSameOrChildPath(canonical, dirCanonical)) {
      return true;
    }
  }
  // Reject ancestors of any protected path (e.g. /home, /Users, /private, /var/folders, parent of PLUGIN_DATA/PLUGIN_ROOT)
  const protectedAncestors = [
    homeRaw,
    tmpdir(),
    ...BLOCKED_EXACT_TEMP_ROOTS,
    ...BLOCKED_MOUNT_SYSTEM_ROOTS,
    ...sensitiveDirs
  ];
  for (const dir of protectedAncestors) {
    const dirResolved = resolve(dir);
    const dirCanonical = resolveCanonicalMountPath(dirResolved);
    if (isSameOrChildPath(dirResolved, resolved) || isSameOrChildPath(dirCanonical, canonical)) {
      return true;
    }
  }
  return false;
}

export function normalizeMountAccess(rawAccess) {
  const norm = String(rawAccess || '')
    .trim()
    .toLowerCase();
  return norm === 'ro' || norm === 'readonly' || norm === 'read-only' ? 'ro' : 'rw';
}

export function normalizeMountedDirs(rawList, { strict = false } = {}) {
  if (strict && rawList !== undefined && !Array.isArray(rawList)) {
    throw new Error('mountedDirs must be an array.');
  }
  const items = Array.isArray(rawList) ? rawList : rawList !== undefined && rawList !== null ? [rawList] : [];
  const byPath = new Map();

  for (const item of items) {
    const rawPath = typeof item === 'string' ? item : item && typeof item === 'object' ? item.path : '';
    if (CONTROL_CHARS_RE.test(String(rawPath || ''))) {
      if (strict) throw new Error('Invalid folder path.');
      continue;
    }
    const expanded = expandHostDirInput(rawPath);
    if (!expanded) {
      if (strict) throw new Error('Mounted folder path cannot be empty.');
      continue;
    }
    if (isBlockedMountPath(expanded)) {
      if (strict) throw new Error(`Protected directory cannot be mounted: ${expanded}`);
      continue;
    }
    if (existsSync(expanded)) {
      let lst;
      try {
        lst = lstatSync(expanded);
      } catch {
        if (strict) throw new Error(`Unable to inspect folder: ${expanded}`);
        continue;
      }
      if (lst.isSymbolicLink()) {
        if (strict) throw new Error(`Mounted path cannot be a symbolic link: ${expanded}`);
        continue;
      }
    }
    if (strict) {
      if (!existsSync(expanded)) {
        throw new Error(`Folder not found: ${expanded}`);
      }
      let st;
      try {
        st = statSync(expanded);
      } catch {
        throw new Error(`Unable to inspect folder: ${expanded}`);
      }
      if (!st.isDirectory()) {
        throw new Error(`Mounted path must be a folder: ${expanded}`);
      }
    }

    const access = typeof item === 'object' && item !== null ? normalizeMountAccess(item.access) : 'rw';
    // Last-wins deduplication by expanded path so re-submitting with a new access mode updates cleanly
    byPath.set(expanded, { path: expanded, access });
  }

  const out = Array.from(byPath.values());
  if (strict && out.length > 20) {
    throw new Error('Up to 20 mounted folders are supported per Bot.');
  }
  return out.slice(0, 20);
}

const COMPUTER_PRIVILEGE_RANK = {
  off: 0,
  browser: 1,
  workspace: 2,
  container: 3,
  host: 4
};

export function inspectComputerConfigEscalation(targetBot, args = {}) {
  const curMode = targetBot?.computer?.mode || 'workspace';
  const nextMode = args.mode ? String(args.mode).trim().toLowerCase() : curMode;
  const curRank = COMPUTER_PRIVILEGE_RANK[curMode] ?? 2;
  const nextRank = COMPUTER_PRIVILEGE_RANK[nextMode] ?? curRank;

  // 1. Check host allowedPaths additions/replacements (including string/non-array inputs)
  const curAllowedList = normalizeAllowedPaths(targetBot?.computer?.allowedPaths);
  const curAllowedSet = new Set(curAllowedList);
  const curAllowedCanon = new Set(curAllowedList.map((p) => resolveCanonicalMountPath(p)));
  const addedHostPaths = [];
  let invalidHostPathsType = false;
  if (args.allowedPaths !== undefined && args.allowedPaths !== null) {
    if (!Array.isArray(args.allowedPaths) && typeof args.allowedPaths !== 'string') {
      invalidHostPathsType = true;
    } else {
      for (const p of normalizeAllowedPaths(args.allowedPaths)) {
        const canon = resolveCanonicalMountPath(p);
        if (!curAllowedSet.has(p) || !curAllowedCanon.has(canon)) {
          addedHostPaths.push(p);
        }
      }
    }
  }
  const addsHostPaths = invalidHostPathsType || addedHostPaths.length > 0;

  // 2. Check mountedDirs additions, ro -> rw upgrades, non-array coercion, and dropped nested ro masks
  const curByExpanded = new Map();
  const curByCanon = new Map();
  const curList = [];
  for (const m of targetBot?.computer?.mountedDirs || []) {
    if (!m?.path) continue;
    const exp = expandHostDirInput(m.path) || resolve(String(m.path));
    const canon = resolveCanonicalMountPath(exp);
    const acc = normalizeMountAccess(m.access);
    curByExpanded.set(exp, acc);
    curByCanon.set(canon, acc);
    curList.push({ path: exp, canon, access: acc });
  }

  const mountChanges = [];
  let nonArrayMounts = false;
  if (args.mountedDirs !== undefined && args.mountedDirs !== null) {
    if (!Array.isArray(args.mountedDirs)) {
      nonArrayMounts = true;
    }
    const rawItems = Array.isArray(args.mountedDirs) ? args.mountedDirs : [args.mountedDirs];
    const dedupedNext = new Map();
    for (const entry of rawItems) {
      const rawP = typeof entry === 'string' ? entry : entry && typeof entry === 'object' ? entry.path : '';
      const rawStr = String(rawP || '').trim();
      const expanded = expandHostDirInput(rawP);
      const displayPath = expanded || rawStr || '(invalid path)';
      const canon = expanded ? resolveCanonicalMountPath(expanded) : displayPath;
      const nextAccess = typeof entry === 'object' && entry !== null ? normalizeMountAccess(entry.access) : 'rw';
      dedupedNext.set(canon, { displayPath, canon, expanded, nextAccess });
    }

    for (const item of dedupedNext.values()) {
      const prevExp = item.expanded ? curByExpanded.get(item.expanded) : undefined;
      const prevCanon = item.expanded ? curByCanon.get(item.canon) : undefined;
      const prevAccess = prevExp === 'ro' || prevCanon === 'ro' ? 'ro' : prevExp && prevCanon ? prevExp : undefined;
      if (!prevAccess || (prevAccess === 'ro' && item.nextAccess === 'rw')) {
        mountChanges.push({ path: item.displayPath, access: item.nextAccess });
      }
    }

    // Detect removing a nested read-only mount while keeping a parent read-write mount
    for (const cur of curList) {
      if (cur.access !== 'ro') continue;
      const kept = dedupedNext.get(cur.canon);
      if (kept && kept.nextAccess === 'ro') continue;
      const coveredByRwParent = Array.from(dedupedNext.values()).some(
        (n) => n.nextAccess === 'rw' && isSameOrChildPath(cur.canon, n.canon)
      );
      if (coveredByRwParent) {
        mountChanges.push({ path: cur.path, access: 'rw' });
      }
    }
  }

  const addsMounts = nonArrayMounts || mountChanges.length > 0;
  const modeEscalates =
    nextMode === 'host' || nextMode === 'container' || nextRank > curRank || args.grantHostConsent === true;
  const requiresApproval = Boolean(modeEscalates || addsHostPaths || addsMounts);

  const label = COMPUTER_MODE_LABELS[nextMode] || nextMode;
  const detailParts = [];
  if (modeEscalates || nextMode !== curMode || (!mountChanges.length && !addedHostPaths.length)) {
    detailParts.push(`${label}${args.containerTarget ? ` (${args.containerTarget})` : ''}`);
  }
  if (mountChanges.length) {
    detailParts.push(...mountChanges.map((m) => `${m.path} (${m.access === 'ro' ? 'read-only' : 'read-write'})`));
  } else if (nonArrayMounts) {
    detailParts.push('non-array mountedDirs');
  }
  if (addedHostPaths.length) {
    detailParts.push(...addedHostPaths.map((p) => `${p} (approved host path)`));
  } else if (invalidHostPathsType) {
    detailParts.push('non-array allowedPaths');
  }

  return {
    curMode,
    nextMode,
    curRank,
    nextRank,
    addsHostPaths,
    addedHostPaths,
    addsMounts,
    mountChanges,
    modeEscalates,
    requiresApproval,
    approvalTarget: detailParts.join(', ').slice(0, 600)
  };
}

export function filterSafeActiveMounts(mountedDirs = []) {
  if (!Array.isArray(mountedDirs) || !mountedDirs.length) return [];
  const safe = [];
  for (const m of mountedDirs) {
    if (!m?.path) continue;
    const expanded = expandHostDirInput(m.path);
    if (!expanded || !existsSync(expanded) || isBlockedMountPath(expanded)) continue;
    try {
      const lst = lstatSync(expanded);
      if (lst.isSymbolicLink()) continue;
      const st = statSync(expanded);
      if (!st.isDirectory()) continue;
      const realPath = realpathSync(expanded);
      if (isBlockedMountPath(realPath)) continue;
      safe.push({
        path: expanded,
        realPath,
        access: normalizeMountAccess(m.access)
      });
    } catch {
      continue;
    }
  }
  return safe;
}

export function normalizeAllowedPaths(rawPaths) {
  const list = toStringList(rawPaths);
  const out = [];
  const seen = new Set();
  for (const p of list) {
    const trimmed = String(p || '').trim();
    if (!trimmed) continue;
    const abs = resolve(trimmed);
    if (seen.has(abs)) continue;
    seen.add(abs);
    out.push(abs);
    if (out.length >= 20) break;
  }
  return out;
}

export function normalizeBotComputer(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const mode = COMPUTER_MODES.includes(src.mode) ? src.mode : 'workspace';
  const status = ['idle', 'working', 'waiting', 'takeover_needed'].includes(src.status) ? src.status : 'idle';
  return {
    mode,
    status,
    currentUrl: typeof src.currentUrl === 'string' && src.currentUrl.trim() ? src.currentUrl.trim() : null,
    lastScreenPath:
      typeof src.lastScreenPath === 'string' && src.lastScreenPath.trim() ? src.lastScreenPath.trim() : null,
    lastScreenAt: typeof src.lastScreenAt === 'string' && src.lastScreenAt.trim() ? src.lastScreenAt.trim() : null,
    screenHistory: Array.isArray(src.screenHistory)
      ? src.screenHistory
          .filter((f) => f && typeof f === 'object' && f.path)
          .slice(-MAX_COMPUTER_FRAMES)
          .map((f) => ({
            id: String(f.id || shortId('frm')),
            path: String(f.path),
            url: f.url ? String(f.url) : null,
            label: f.label ? String(f.label).slice(0, 120) : '',
            conversationId: f.conversationId ? String(f.conversationId) : null,
            timestamp: f.timestamp || nowIso()
          }))
      : [],
    recentCommands: Array.isArray(src.recentCommands)
      ? src.recentCommands
          .filter((c) => c && typeof c === 'object' && c.command)
          .slice(-MAX_COMPUTER_ACTIVITY)
          .map((c) => ({
            id: String(c.id || shortId('cmd')),
            command: String(c.command).slice(0, 240),
            summary: c.summary ? String(c.summary).slice(0, 120) : '',
            cwd: c.cwd ? String(c.cwd).slice(0, 160) : '',
            status: c.status === 'running' ? 'running' : 'done',
            exitCode: typeof c.exitCode === 'number' ? c.exitCode : null,
            stdout: typeof c.stdout === 'string' ? c.stdout.slice(0, 4000) : '',
            stderr: typeof c.stderr === 'string' ? c.stderr.slice(0, 2000) : '',
            conversationId: c.conversationId ? String(c.conversationId) : null,
            timestamp: c.timestamp || nowIso()
          }))
      : [],
    visitedOrigins: toStringList(src.visitedOrigins).slice(-20),
    blockedOrigins: toStringList(src.blockedOrigins).slice(-12),
    allowedPaths: normalizeAllowedPaths(src.allowedPaths),
    mountedDirs: normalizeMountedDirs(src.mountedDirs, { strict: false }),
    hostConsentGrantedAt:
      typeof src.hostConsentGrantedAt === 'string' && src.hostConsentGrantedAt.trim()
        ? src.hostConsentGrantedAt.trim()
        : null,
    containerTarget:
      typeof src.containerTarget === 'string' && src.containerTarget.trim()
        ? src.containerTarget.trim().slice(0, 160)
        : null
  };
}

/**
 * Resolves the effective computer mode for a Bot turn.
 * Matches MausBot's rule: if the Bot's own `Works on` is `off`, no chat of that Bot gets a computer;
 * otherwise a thread's `computerOverride` overrides the Bot's default for that thread only.
 */
export function resolveEffectiveComputerMode(bot, thread = null) {
  const botMode = COMPUTER_MODES.includes(bot?.computer?.mode) ? bot.computer.mode : 'workspace';
  if (botMode === 'off') return 'off';
  const override = thread?.computerOverride;
  if (override && COMPUTER_MODES.includes(override)) return override;
  return botMode;
}

export function ensureBotComputerDirs(botId) {
  const botRoot = getBotComputerDir(botId);
  const sharedRoot = getSharedComputerDir();
  for (const sub of ['downloads', 'scripts', 'outputs']) {
    mkdirSync(join(botRoot, sub), { recursive: true });
  }
  return { botRoot, sharedRoot, computerRoot: getComputerRootDir() };
}

export function configureBotComputer(botId, patch = {}) {
  return mutateState((state) => {
    const bot = requireBot(state, botId);
    bot.computer = normalizeBotComputer(bot.computer);
    const previous = JSON.parse(JSON.stringify(bot.computer));
    const ts = nowIso();

    if (patch.mode !== undefined) {
      const nextMode = String(patch.mode || '')
        .trim()
        .toLowerCase();
      if (!COMPUTER_MODES.includes(nextMode)) {
        throw new Error(`Invalid computer mode "${patch.mode}". Choose one of: ${COMPUTER_MODES.join(', ')}.`);
      }
      bot.computer.mode = nextMode;
      if (nextMode === 'off') {
        for (const st of bot.subthreads || []) st.computerOverride = null;
        bot.computerOverride = null;
      }
    }

    if (patch.allowedPaths !== undefined) {
      bot.computer.allowedPaths = normalizeAllowedPaths(patch.allowedPaths);
    }

    if (patch.mountedDirs !== undefined) {
      bot.computer.mountedDirs = normalizeMountedDirs(patch.mountedDirs, { strict: true });
    }

    if (patch.grantHostConsent === true) {
      bot.computer.hostConsentGrantedAt = ts;
    } else if (patch.grantHostConsent === false) {
      bot.computer.hostConsentGrantedAt = null;
    } else if (patch.hostConsentGrantedAt !== undefined) {
      bot.computer.hostConsentGrantedAt = patch.hostConsentGrantedAt ? String(patch.hostConsentGrantedAt) : null;
    }

    if (patch.containerTarget !== undefined) {
      const target = String(patch.containerTarget || '')
        .trim()
        .slice(0, 160);
      bot.computer.containerTarget = target || null;
    }

    if (bot.computer.mode !== 'off') {
      ensureBotComputerDirs(bot.id);
    }

    bot.updatedAt = ts;
    return { bot, computer: bot.computer, previous };
  });
}

export function setThreadComputerOverride(threadId, modeOrNull) {
  return mutateState((state) => {
    const target = requireThread(state, threadId);
    if (target.type === 'group') {
      throw new Error('Each Bot in a group chat uses its own computer setting.');
    }
    const bot = target.bot || target.thread;
    const thread = target.thread;

    const isRunning = Object.values(state.conversationBindings || {}).some(
      (b) =>
        b?.botId === bot.id &&
        (b.turns || []).some(
          (t) =>
            t.status === 'running' && (t.targetThreadId === thread.id || (!t.targetThreadId && thread.id === bot.id))
        )
    );
    if (isRunning) {
      throw new Error('Wait for the current run to finish before changing where this chat works.');
    }

    const raw = modeOrNull === null || modeOrNull === undefined ? '' : String(modeOrNull).trim().toLowerCase();
    if (!raw || raw === 'follow' || raw === 'default' || raw === 'auto') {
      thread.computerOverride = null;
    } else {
      if (!COMPUTER_MODES.includes(raw)) {
        throw new Error(`Invalid computer mode "${modeOrNull}".`);
      }
      if (bot.computer?.mode === 'off' && raw !== 'off') {
        throw new Error(`${bot.name}'s computer is turned off. Enable a computer for ${bot.name} first.`);
      }
      thread.computerOverride = raw === bot.computer?.mode ? null : raw;
    }
    thread.updatedAt = nowIso();
    return {
      threadId: thread.id,
      botId: bot.id,
      computerOverride: thread.computerOverride || null,
      effectiveMode: resolveEffectiveComputerMode(bot, thread)
    };
  });
}

// ---------------------------------------------------------------------------
// Confined Bot Drive & Shared Team Drive Filesystem Operations
// ---------------------------------------------------------------------------

function resolveDriveRoot(botId, scope = 'bot') {
  if (scope === 'shared') return getSharedComputerDir();
  if (!botId) throw new Error('botId is required for Bot Drive access.');
  ensureBotComputerDirs(botId);
  return getBotComputerDir(botId);
}

function assertNoSymlinkComponents(realRoot, normalizedRel) {
  if (!normalizedRel) return;
  const segments = normalizedRel.split('/').filter(Boolean);
  let cur = realRoot;
  for (const seg of segments) {
    if (seg === '.' || seg === '..') {
      throw new Error('Path must stay inside the Bot Computer drive.');
    }
    cur = join(cur, seg);
    let st;
    try {
      st = lstatSync(cur);
    } catch (err) {
      if (err && err.code === 'ENOENT') break;
      throw err;
    }
    if (st.isSymbolicLink()) {
      throw new Error('Symbolic link inside or outside the Bot Computer drive is not allowed.');
    }
  }
}

export function resolveSafeDrivePath({ botId, scope = 'bot', relPath = '' }) {
  const rawRel = String(relPath || '')
    .replace(/\\/g, '/')
    .trim();
  if (rawRel.includes('\0')) throw new Error('Invalid file path.');
  const rootDir = resolveDriveRoot(botId, scope);
  const realRoot = realpathSync(rootDir);
  const stripped = rawRel.replace(/^\/+/, '');
  const candidate = stripped ? resolve(realRoot, stripped) : realRoot;

  if (candidate !== realRoot && !candidate.startsWith(`${realRoot}${sep}`)) {
    throw new Error('Path must stay inside the Bot Computer drive.');
  }

  const normalizedRel = candidate === realRoot ? '' : relative(realRoot, candidate).split(sep).join('/');
  const topSegment = normalizedRel.split('/')[0] || '';
  if (topSegment === 'browser-profile') {
    throw new Error('Browser profile directory is managed internally and hidden from Bot Drive.');
  }
  if (HIDDEN_DRIVE_DIRS.has(topSegment)) {
    throw new Error('Internal Bot Computer directory is not accessible.');
  }

  // Walk every component via lstatSync so BOTH valid AND dangling symlinks are rejected.
  assertNoSymlinkComponents(realRoot, normalizedRel);

  return { rootDir: realRoot, targetPath: candidate, relPath: normalizedRel };
}

function readFileNoFollow(absPath, maxBytes = null) {
  let fd;
  try {
    fd = openSync(absPath, fsConstants.O_RDONLY | O_NOFOLLOW_FLAG);
  } catch (err) {
    if (err && (err.code === 'ELOOP' || err.code === 'EMLINK')) {
      throw new Error('Symbolic link inside or outside the Bot Computer drive is not allowed.', { cause: err });
    }
    throw err;
  }
  try {
    const st = fstatSync(fd);
    if (st.isDirectory()) throw new Error('Path is a folder.');
    if (!st.isFile()) throw new Error('Only regular files can be read.');
    if (maxBytes === null) {
      if (st.size > MAX_COMPUTER_FILE_BYTES) {
        throw new Error(`File exceeds the ${Math.round(MAX_COMPUTER_FILE_BYTES / (1024 * 1024))} MB limit.`);
      }
      return { buf: readFileSync(fd), size: st.size, truncated: false };
    }
    const toRead = Math.min(st.size, maxBytes);
    const buf = Buffer.allocUnsafe(toRead);
    let offset = 0;
    while (offset < toRead) {
      const n = readSync(fd, buf, offset, toRead - offset, offset);
      if (n <= 0) break;
      offset += n;
    }
    return { buf: buf.subarray(0, offset), size: st.size, truncated: st.size > maxBytes };
  } finally {
    closeSync(fd);
  }
}

function writeFileNoFollow(absPath, buf) {
  let fd;
  try {
    fd = openSync(absPath, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_TRUNC | O_NOFOLLOW_FLAG, 0o600);
  } catch (err) {
    if (err && (err.code === 'ELOOP' || err.code === 'EMLINK')) {
      throw new Error('Symbolic link inside or outside the Bot Computer drive is not allowed.', { cause: err });
    }
    throw err;
  }
  try {
    writeFileSync(fd, buf);
  } finally {
    closeSync(fd);
  }
}

function describeEntry(absPath, relPath) {
  const st = lstatSync(absPath);
  const isDir = st.isDirectory();
  const ext = isDir ? '' : extname(absPath).toLowerCase();
  return {
    name: basename(absPath),
    relPath,
    absPath,
    kind: isDir ? 'dir' : 'file',
    size: isDir ? 0 : st.size,
    mtimeMs: st.mtimeMs,
    updatedAt: new Date(st.mtimeMs).toISOString(),
    ext,
    isImage: !isDir && IMAGE_EXTS.has(ext),
    isText: !isDir && (TEXT_EXTS.has(ext) || ext === '')
  };
}

function walkDriveSummary(rootDir, maxVisited = 250) {
  let fileCount = 0;
  let totalBytes = 0;
  const stack = [rootDir];
  let visited = 0;
  while (stack.length > 0 && visited < maxVisited) {
    const dir = stack.pop();
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (ent.name.startsWith('.') || HIDDEN_DRIVE_DIRS.has(ent.name)) continue;
      if (++visited > maxVisited) break;
      const full = join(dir, ent.name);
      try {
        if (ent.isSymbolicLink()) continue;
        if (ent.isDirectory()) stack.push(full);
        else if (ent.isFile()) {
          fileCount++;
          totalBytes += statSync(full).size;
        }
      } catch {
        // ignore transient fs race
      }
    }
  }
  return { fileCount, totalBytes };
}

export function listComputerFiles({ botId, scope = 'bot', subpath = '' } = {}) {
  const normScope = scope === 'shared' ? 'shared' : 'bot';
  const { rootDir, targetPath, relPath } = resolveSafeDrivePath({ botId, scope: normScope, relPath: subpath });
  mkdirSync(targetPath, { recursive: true });

  const entries = [];
  for (const name of readdirSync(targetPath)) {
    if (name.startsWith('.') || HIDDEN_DRIVE_DIRS.has(name)) continue;
    const childAbs = join(targetPath, name);
    try {
      const st = lstatSync(childAbs);
      if (st.isSymbolicLink()) continue;
      const childRel = relPath ? `${relPath}/${name}` : name;
      entries.push(describeEntry(childAbs, childRel));
    } catch {
      // skip unreadable entry
    }
  }

  entries.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1;
    if (a.kind === 'dir') return a.name.localeCompare(b.name);
    return b.mtimeMs - a.mtimeMs || a.name.localeCompare(b.name);
  });

  const botRoot = botId ? getBotComputerDir(botId) : null;
  const sharedRoot = getSharedComputerDir();
  const stagedDir = botRoot ? join(botRoot, '.staged_uploads') : null;
  const stagedUploads =
    stagedDir && existsSync(stagedDir) ? readdirSync(stagedDir).filter((n) => !n.startsWith('.')) : [];

  return {
    scope: normScope,
    subpath: relPath,
    rootPath: rootDir,
    botRoot,
    sharedRoot,
    entries,
    stagedUploads,
    summary: walkDriveSummary(rootDir)
  };
}

export function readComputerFileBuffer({ botId, scope = 'bot', relPath } = {}) {
  if (!relPath) throw new Error('relPath is required.');
  const normScope = scope === 'shared' ? 'shared' : 'bot';
  const safe = resolveSafeDrivePath({ botId, scope: normScope, relPath });
  if (!existsSync(safe.targetPath)) throw new Error(`File not found: ${safe.relPath}`);
  const { buf } = readFileNoFollow(safe.targetPath, null);
  return { ...safe, buffer: buf };
}

export function readComputerFile({ botId, scope = 'bot', relPath, maxBytes = 128_000 } = {}) {
  if (!relPath) throw new Error('relPath is required.');
  const normScope = scope === 'shared' ? 'shared' : 'bot';
  const { targetPath, relPath: cleanRel } = resolveSafeDrivePath({ botId, scope: normScope, relPath });
  if (!existsSync(targetPath)) throw new Error(`File not found: ${cleanRel}`);
  const info = describeEntry(targetPath, cleanRel);
  if (info.kind === 'dir') throw new Error(`"${cleanRel}" is a folder.`);

  if (info.isImage) {
    return {
      ...info,
      scope: normScope,
      content: null,
      truncated: false
    };
  }

  const { buf: slice, truncated } = readFileNoFollow(targetPath, maxBytes);
  const looksBinary = slice.includes(0);
  return {
    ...info,
    scope: normScope,
    isBinary: looksBinary,
    content: looksBinary ? null : slice.toString('utf-8'),
    truncated
  };
}

export function writeComputerFile({
  botId,
  scope = 'bot',
  relPath,
  content = '',
  encoding = 'utf-8',
  mkdir = false
} = {}) {
  if (!relPath) throw new Error('File path is required.');
  const normScope = scope === 'shared' ? 'shared' : 'bot';
  const { targetPath, relPath: cleanRel } = resolveSafeDrivePath({ botId, scope: normScope, relPath });
  if (!cleanRel) throw new Error('Provide a file or folder name inside the drive.');

  if (mkdir) {
    mkdirSync(targetPath, { recursive: true });
    return describeEntry(targetPath, cleanRel);
  }

  const buf =
    encoding === 'base64' ? Buffer.from(String(content || ''), 'base64') : Buffer.from(String(content ?? ''), 'utf-8');

  if (buf.length > MAX_COMPUTER_FILE_BYTES) {
    throw new Error(`File exceeds the ${Math.round(MAX_COMPUTER_FILE_BYTES / (1024 * 1024))} MB limit.`);
  }

  mkdirSync(dirname(targetPath), { recursive: true });
  // Re-check after directory creation and open with O_NOFOLLOW to prevent symlink/TOCTOU writes
  resolveSafeDrivePath({ botId, scope: normScope, relPath });
  writeFileNoFollow(targetPath, buf);
  return describeEntry(targetPath, cleanRel);
}

export function deleteComputerFile({ botId, scope = 'bot', relPath } = {}) {
  if (!relPath) throw new Error('File path is required.');
  const normScope = scope === 'shared' ? 'shared' : 'bot';
  const { rootDir, targetPath, relPath: cleanRel } = resolveSafeDrivePath({ botId, scope: normScope, relPath });
  if (!cleanRel || targetPath === rootDir) {
    throw new Error('Cannot delete the root drive directory.');
  }
  if (!existsSync(targetPath)) throw new Error(`File not found: ${cleanRel}`);
  rmSync(targetPath, { recursive: true, force: true });
  return { deleted: true, scope: normScope, relPath: cleanRel };
}

export function copyComputerFile({ botId, fromScope = 'bot', fromPath, toScope = 'shared', toPath = '' } = {}) {
  if (!fromPath) throw new Error('Source path is required.');
  const srcScope = fromScope === 'shared' ? 'shared' : 'bot';
  const dstScope = toScope === 'shared' ? 'shared' : 'bot';
  const src = resolveSafeDrivePath({ botId, scope: srcScope, relPath: fromPath });
  if (!existsSync(src.targetPath) || lstatSync(src.targetPath).isDirectory()) {
    throw new Error(`Source file not found: ${src.relPath || fromPath}`);
  }
  const destRel = String(toPath || '').trim() || basename(src.targetPath);
  const dst = resolveSafeDrivePath({ botId, scope: dstScope, relPath: destRel });
  const { buf } = readFileNoFollow(src.targetPath, null);
  mkdirSync(dirname(dst.targetPath), { recursive: true });
  resolveSafeDrivePath({ botId, scope: dstScope, relPath: destRel });
  writeFileNoFollow(dst.targetPath, buf);
  return {
    copied: true,
    from: { scope: srcScope, relPath: src.relPath },
    to: { scope: dstScope, ...describeEntry(dst.targetPath, dst.relPath) }
  };
}

/**
 * Stages a single-segment filename into Antigravity's `browser_sandbox/uploads` or `references`
 * directory for the Bot's active conversation (and queues it in `.staged_uploads` if no conversation is open yet).
 */
export function stageComputerFileForBrowser({
  botId,
  scope = 'bot',
  relPath,
  conversationId = null,
  role = 'uploads'
} = {}) {
  const state = loadState();
  const bot = requireBot(state, botId);
  const srcScope = scope === 'shared' ? 'shared' : 'bot';
  const src = resolveSafeDrivePath({ botId: bot.id, scope: srcScope, relPath });
  if (!existsSync(src.targetPath) || lstatSync(src.targetPath).isDirectory()) {
    throw new Error(`File not found: ${src.relPath || relPath}`);
  }
  const singleName = basename(src.targetPath).replace(/[^a-zA-Z0-9._-]+/g, '_');
  const targetRole = role === 'references' ? 'references' : 'uploads';
  const activeConv = conversationId || bot.activeConversationId || null;

  // Always save in Bot's pending staging queue so a new conversation receives it too
  const botQueueDir = join(
    getBotComputerDir(bot.id),
    targetRole === 'references' ? '.staged_references' : '.staged_uploads'
  );
  mkdirSync(botQueueDir, { recursive: true });
  const queuedPath = join(botQueueDir, singleName);
  copyFileSync(src.targetPath, queuedPath);

  let stagedPath = queuedPath;
  if (activeConv) {
    const sandboxDirs = getConversationBrowserSandboxDirs(activeConv);
    const destDir = targetRole === 'references' ? sandboxDirs.referencesDir : sandboxDirs.uploadsDir;
    mkdirSync(destDir, { recursive: true });
    stagedPath = join(destDir, singleName);
    copyFileSync(src.targetPath, stagedPath);
  }

  return {
    staged: true,
    filename: singleName,
    role: targetRole,
    conversationId: activeConv,
    stagedPath
  };
}

export function flushStagedFilesToConversation(botId, conversationId) {
  if (!botId || !conversationId) return { uploads: [], references: [] };
  const botDir = getBotComputerDir(botId);
  const sandboxDirs = getConversationBrowserSandboxDirs(conversationId);
  const synced = { uploads: [], references: [] };

  for (const [sub, key, destDir] of [
    ['.staged_uploads', 'uploads', sandboxDirs.uploadsDir],
    ['.staged_references', 'references', sandboxDirs.referencesDir]
  ]) {
    const qDir = join(botDir, sub);
    if (!existsSync(qDir)) continue;
    let names;
    try {
      names = readdirSync(qDir).filter((n) => !n.startsWith('.'));
    } catch {
      continue;
    }
    if (!names.length) continue;
    mkdirSync(destDir, { recursive: true });
    for (const name of names) {
      const from = join(qDir, name);
      const to = join(destDir, name);
      try {
        const st = lstatSync(from);
        if (!st.isSymbolicLink() && st.isFile()) {
          copyFileSync(from, to);
          synced[key].push(key === 'references' ? to : name);
        }
      } catch {
        // ignore copy race
      }
    }
  }
  return synced;
}

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function resolveAllowedScreenPath(botId, rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return null;
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.includes('\0') || !existsSync(trimmed)) return null;
  let realTarget;
  try {
    realTarget = realpathSync(trimmed);
    const st = lstatSync(realTarget);
    if (!st.isFile()) return null;
  } catch {
    return null;
  }
  const ext = extname(realTarget).toLowerCase();
  if (!IMAGE_EXTS.has(ext)) return null;
  if (realTarget.split(sep).includes('browser-profile')) return null;

  const allowedRoots = [botId ? getBotComputerDir(botId) : null, ...getCandidateBrainDirs()]
    .filter(Boolean)
    .map((dir) => {
      try {
        return existsSync(dir) ? realpathSync(dir) : resolve(dir);
      } catch {
        return resolve(dir);
      }
    });
  const ok = allowedRoots.some((root) => realTarget === root || realTarget.startsWith(`${root}${sep}`));
  return ok ? realTarget : null;
}

// ---------------------------------------------------------------------------
// Live Screen Telemetry & Takeover / Sign-in Needed Cards
// ---------------------------------------------------------------------------

export function recordBotComputerTelemetry(
  botId,
  {
    conversationId = null,
    currentUrl = undefined,
    screenshotPath = null,
    screenLabel = '',
    visitedOrigins = [],
    blockedOrigins = [],
    commands = []
  } = {}
) {
  return mutateState((state) => {
    const bot = findBot(state, botId);
    if (!bot) return null;
    bot.computer = normalizeBotComputer(bot.computer);
    const ts = nowIso();

    if (currentUrl !== undefined && currentUrl) {
      bot.computer.currentUrl = String(currentUrl).trim();
    }

    for (const origin of visitedOrigins || []) {
      const clean = String(origin || '').trim();
      if (!clean) continue;
      bot.computer.visitedOrigins = [...bot.computer.visitedOrigins.filter((x) => x !== clean), clean].slice(-20);
      if (!currentUrl) bot.computer.currentUrl = clean;
    }

    if (Array.isArray(blockedOrigins) && blockedOrigins.length > 0) {
      for (const origin of blockedOrigins) {
        const clean = String(origin || '').trim();
        if (!clean) continue;
        bot.computer.blockedOrigins = [...bot.computer.blockedOrigins.filter((x) => x !== clean), clean].slice(-12);
      }
    }

    const safeShot = resolveAllowedScreenPath(bot.id, screenshotPath);
    if (safeShot) {
      const absShot = resolve(screenshotPath);
      bot.computer.lastScreenPath = absShot;
      bot.computer.lastScreenAt = ts;
      const already = bot.computer.screenHistory.find((f) => f.path === absShot || f.path === safeShot);
      if (!already) {
        bot.computer.screenHistory.push({
          id: shortId('frm'),
          path: absShot,
          url: bot.computer.currentUrl || null,
          label: String(screenLabel || bot.computer.currentUrl || 'Browser view').slice(0, 120),
          conversationId: conversationId || null,
          timestamp: ts
        });
        if (bot.computer.screenHistory.length > MAX_COMPUTER_FRAMES) {
          bot.computer.screenHistory = bot.computer.screenHistory.slice(-MAX_COMPUTER_FRAMES);
        }
      }
    }

    for (const cmd of commands || []) {
      const rawCmd = typeof cmd === 'string' ? cmd : cmd?.command;
      if (!rawCmd) continue;
      const isObj = typeof cmd === 'object' && cmd !== null;
      const summary = isObj && cmd.summary ? redactSecrets(String(cmd.summary)).text.slice(0, 120) : '';
      const cwd = isObj && cmd.cwd ? String(cmd.cwd).slice(0, 160) : '';
      const cmdStatus = isObj && cmd.status === 'running' ? 'running' : 'done';
      const exitCode = isObj && typeof cmd.exitCode === 'number' ? cmd.exitCode : null;
      const stdout = isObj && typeof cmd.stdout === 'string' ? redactSecrets(cmd.stdout).text.slice(0, 4000) : '';
      const stderr = isObj && typeof cmd.stderr === 'string' ? redactSecrets(cmd.stderr).text.slice(0, 2000) : '';
      const trimmedCmd = redactSecrets(String(rawCmd)).text.slice(0, 240);
      const lastEntry = bot.computer.recentCommands.at(-1);
      if (lastEntry && lastEntry.command === trimmedCmd && lastEntry.conversationId === conversationId) {
        if (lastEntry.status === 'running' || stdout || stderr || exitCode !== null) {
          lastEntry.summary = summary || lastEntry.summary;
          if (cwd) lastEntry.cwd = cwd;
          lastEntry.status = cmdStatus;
          if (exitCode !== null) lastEntry.exitCode = exitCode;
          if (stdout) lastEntry.stdout = stdout;
          if (stderr) lastEntry.stderr = stderr;
          lastEntry.timestamp = ts;
        }
        continue;
      }
      bot.computer.recentCommands.push({
        id: shortId('cmd'),
        command: trimmedCmd,
        summary,
        cwd,
        status: cmdStatus,
        exitCode,
        stdout,
        stderr,
        conversationId: conversationId || null,
        timestamp: ts
      });
      if (bot.computer.recentCommands.length > MAX_COMPUTER_ACTIVITY) {
        bot.computer.recentCommands = bot.computer.recentCommands.slice(-MAX_COMPUTER_ACTIVITY);
      }
    }

    return bot.computer;
  });
}

export function createTakeoverCard({
  botId,
  threadId = null,
  conversationId = null,
  kind = 'signin',
  origin = '',
  url = '',
  title = '',
  reason = '',
  screenshotPath = null
} = {}) {
  return mutateState((state) => {
    const bot = requireBot(state, botId);
    bot.computer = normalizeBotComputer(bot.computer);
    state.takeovers = Array.isArray(state.takeovers) ? state.takeovers : [];
    const binding = conversationId ? state.conversationBindings?.[conversationId] || null : null;
    const boundThreadId = binding?.subthreadId || binding?.groupId || binding?.turns?.at(-1)?.targetThreadId || null;
    const effectiveThreadId = threadId || boundThreadId || bot.id;
    const targetInfo = findThread(state, effectiveThreadId);
    const targetThread = targetInfo?.thread || bot;
    const cleanOrigin = String(origin || url || '').trim();
    const normKind = ['signin', 'payment', 'captcha', 'takeover'].includes(kind) ? kind : 'signin';

    // Deduplicate open pending takeover on the same conversation & origin/kind
    const existing = state.takeovers.find(
      (tk) =>
        tk.status === 'pending' &&
        tk.botId === bot.id &&
        tk.conversationId === (conversationId || null) &&
        tk.kind === normKind &&
        (tk.origin || '') === cleanOrigin
    );
    const safeShot = resolveAllowedScreenPath(bot.id, screenshotPath);
    if (existing) {
      if (safeShot) existing.screenshotPath = safeShot;
      return existing;
    }

    const ts = nowIso();
    const defaultTitle =
      normKind === 'payment'
        ? `Payment step needed${cleanOrigin ? ` on ${cleanOrigin}` : ''}`
        : normKind === 'captcha'
          ? `Verification needed${cleanOrigin ? ` on ${cleanOrigin}` : ''}`
          : `Sign in needed${cleanOrigin ? ` on ${cleanOrigin}` : ''}`;

    const card = {
      id: shortId('tko'),
      botId: bot.id,
      threadId: targetThread.id,
      conversationId: conversationId || bot.activeConversationId || null,
      kind: normKind,
      origin: cleanOrigin,
      url: String(url || cleanOrigin || '').trim(),
      title: String(title || defaultTitle).slice(0, 180),
      reason: String(
        reason ||
          (normKind === 'payment'
            ? 'Bots never enter payment details. Complete checkout in the browser, then resume.'
            : 'Bots never handle passwords, MFA, or CAPTCHAs. Finish in the browser, then click Continue.')
      ).slice(0, 320),
      screenshotPath: safeShot || resolveAllowedScreenPath(bot.id, bot.computer.lastScreenPath) || null,
      status: 'pending',
      createdAt: ts,
      resolvedAt: null
    };

    state.takeovers.unshift(card);
    if (state.takeovers.length > MAX_TAKEOVERS) state.takeovers.length = MAX_TAKEOVERS;

    const msgFields = {
      role: 'takeover',
      fromBotId: bot.id,
      takeoverId: card.id,
      conversationId: card.conversationId,
      text: card.title,
      timestamp: ts
    };
    pushMessage(targetThread, makeMessage(msgFields));
    if (targetThread.id !== bot.id) {
      targetThread.unreadCount = (Number(targetThread.unreadCount) || 0) + 1;
      if (targetInfo?.type === 'group') {
        pushMessage(bot, makeMessage(msgFields));
      }
    }

    bot.status = 'waiting';
    bot.statusText = normKind === 'payment' ? 'Payment needed' : 'Sign-in needed';
    bot.computer.status = 'takeover_needed';
    bot.unreadCount = (Number(bot.unreadCount) || 0) + 1;
    return card;
  });
}

export function resolveTakeoverCard(takeoverId, { status = 'completed' } = {}) {
  return mutateState((state) => {
    state.takeovers = Array.isArray(state.takeovers) ? state.takeovers : [];
    const card = state.takeovers.find((tk) => tk.id === takeoverId);
    if (!card) throw new Error(`Takeover card not found: ${takeoverId}`);
    if (card.status !== 'pending') return card;

    card.status = status === 'dismissed' ? 'dismissed' : 'completed';
    card.resolvedAt = nowIso();

    const convBinding = card.conversationId ? state.conversationBindings?.[card.conversationId] : null;
    if (convBinding && Array.isArray(convBinding.turns)) {
      for (const t of convBinding.turns) {
        if (t && t.status === 'running') t.lastActivityAt = card.resolvedAt;
      }
    }

    const bot = findBot(state, card.botId);
    if (bot) {
      bot.computer = normalizeBotComputer(bot.computer);
      const otherPending = state.takeovers.some((tk) => tk.botId === bot.id && tk.status === 'pending');
      const aprPending = (state.approvals || []).some((a) => a.botId === bot.id && a.status === 'pending');
      if (!otherPending && !aprPending) {
        bot.status = 'idle';
        bot.statusText = '';
        bot.computer.status = 'idle';
      }
    }
    return card;
  });
}

export function clearBotComputerTransientState(botId, { force = false } = {}) {
  return mutateState((state) => {
    const bot = findBot(state, botId);
    if (!bot) return null;
    bot.computer = normalizeBotComputer(bot.computer);

    if (!force) {
      const hasPendingTakeover = (state.takeovers || []).some((tk) => tk.botId === bot.id && tk.status === 'pending');
      const hasRunningTurn = Object.values(state.conversationBindings || {}).some(
        (b) => b?.botId === bot.id && (b.turns || []).some((t) => t.status === 'running')
      );
      if (hasPendingTakeover || hasRunningTurn) return bot.computer;
    }

    // Remove auto-captured transient browser/desktop preview frames while keeping real deliverables untouched
    try {
      const outputsDir = join(getBotComputerDir(bot.id), 'outputs');
      if (existsSync(outputsDir)) {
        for (const name of readdirSync(outputsDir)) {
          if (/^(?:browser|desktop-preview)-\d+\.(?:jpg|jpeg|png|svg|webp)$/i.test(name)) {
            rmSync(join(outputsDir, name), { force: true });
          }
        }
      }
    } catch {
      // ignore file cleanup errors
    }

    bot.computer.status = 'idle';
    bot.computer.currentUrl = null;
    bot.computer.lastScreenPath = null;
    bot.computer.lastScreenAt = null;
    bot.computer.screenHistory = [];
    return bot.computer;
  });
}

/**
 * Captures a preview frame on macOS when `This Mac` (`host`) mode is enabled and consented
 * (or synthesizes a placeholder SVG preview in DRY_RUN mode for automated tests).
 */
export function captureHostScreenPreview(botId) {
  const state = loadState();
  const bot = requireBot(state, botId);
  const comp = normalizeBotComputer(bot.computer);
  if (comp.mode !== 'host') {
    throw new Error(`Switch ${bot.name} to "This Mac" first to capture a desktop preview.`);
  }
  if (!comp.hostConsentGrantedAt) {
    throw new Error(`Approve "This Mac" access for ${bot.name} before capturing a desktop preview.`);
  }

  const { botRoot } = ensureBotComputerDirs(bot.id);
  const tsStamp = Date.now();

  if (isDryRun()) {
    const svgPath = join(botRoot, 'outputs', `desktop-preview-${tsStamp}.svg`);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="480" viewBox="0 0 800 480">
  <rect width="800" height="480" rx="18" fill="#111827"/>
  <rect x="24" y="24" width="752" height="36" rx="10" fill="#1f2937"/>
  <circle cx="46" cy="42" r="6" fill="#ef4444"/><circle cx="66" cy="42" r="6" fill="#f59e0b"/><circle cx="86" cy="42" r="6" fill="#10b981"/>
  <text x="116" y="47" fill="#e5e7eb" font-family="system-ui, sans-serif" font-size="14">${escapeXml(bot.name)} · Desktop Preview (Dry Run)</text>
  <rect x="24" y="80" width="752" height="376" rx="12" fill="#0f172a" stroke="#334155"/>
  <text x="400" y="268" text-anchor="middle" fill="#94a3b8" font-family="monospace" font-size="16">${escapeXml(botRoot)}</text>
</svg>`;
    writeFileSync(svgPath, svg, 'utf-8');
    recordBotComputerTelemetry(bot.id, { screenshotPath: svgPath, screenLabel: 'This Mac preview' });
    return Promise.resolve({ ok: true, path: svgPath });
  }

  if (process.platform !== 'darwin') {
    throw new Error('On-demand desktop screen capture is currently supported on macOS.');
  }

  const outPath = join(botRoot, 'outputs', `desktop-preview-${tsStamp}.png`);
  return new Promise((resolvePromise, rejectPromise) => {
    execFile('/usr/sbin/screencapture', ['-x', outPath], { timeout: 6000 }, (err) => {
      if (err || !existsSync(outPath)) {
        rejectPromise(new Error('Could not capture screen — check macOS Screen Recording permission for Antigravity.'));
        return;
      }
      recordBotComputerTelemetry(bot.id, { screenshotPath: outPath, screenLabel: 'This Mac preview' });
      resolvePromise({ ok: true, path: outPath });
    });
  });
}
