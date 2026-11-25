// Atomic JSON persistence, cross-process locking, and schema normalization.

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import {
  BOT_COLORS,
  BOT_MASCOTS,
  COMPUTER_MODES,
  DEFAULT_TOOLS,
  SCHEMA_VERSION
} from '../core/constants.mjs';
import { getStatePath } from '../core/paths.mjs';
import { cleanReplyText, newWebhookKey, nowIso, shortId, toStringList } from '../core/utils.mjs';

const LOCK_STALE_MS = 10_000;
const LOCK_WAIT_MS = 12_000;

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export function defaultSettings() {
  return {
    appearance: 'system',
    interfaceMode: 'simple',
    timezone: 'auto',
    autoReview: true,
    everyBotRules: '',
    customRules: []
  };
}

export function makeMessage(fields) {
  return {
    id: fields.id || shortId('msg'),
    role: fields.role || 'event',
    text: fields.text !== undefined ? cleanReplyText(fields.text) : '',
    timestamp: fields.timestamp || nowIso(),
    reactions: Array.isArray(fields.reactions) ? fields.reactions : [],
    ...Object.fromEntries(
      Object.entries(fields).filter(
        ([k, v]) => !['id', 'role', 'text', 'timestamp', 'reactions'].includes(k) && v !== undefined && v !== null
      )
    )
  };
}

export function makeRoutine(input, ts = nowIso()) {
  const rawTrigger = String(input.triggerType || 'cron');
  const triggerType =
    rawTrigger === 'webhook' || rawTrigger === 'event'
      ? 'webhook'
      : rawTrigger === 'interval'
        ? 'interval'
        : rawTrigger === 'once'
          ? 'once'
          : 'cron';
  return {
    id: input.id || shortId('routine'),
    name: String(input.name || 'Scheduled task').trim(),
    description: String(input.description || '').trim(),
    botId: String(input.botId || '').trim(),
    skillSlug: String(input.skillSlug || '').trim(),
    prompt: String(input.prompt || '').trim(),
    triggerType,
    cronExpression: String(input.cronExpression || '0 9 * * 1-5').trim(),
    intervalMinutes: Math.max(5, Math.min(1440, parseInt(input.intervalMinutes, 10) || 60)),
    runAt: input.runAt ? String(input.runAt).trim() : null,
    accessMode: input.accessMode === 'read_only' ? 'read_only' : 'standard',
    quietWhenIdle: Boolean(input.quietWhenIdle),
    continuity: input.continuity !== false,
    doneWhen: String(input.doneWhen || '').trim(),
    timezone: String(input.timezone || 'auto').trim(),
    webhookKey: input.webhookKey || newWebhookKey(),
    enabled: input.enabled !== undefined ? Boolean(input.enabled) : true,
    exportNativeSidecar: Boolean(input.exportNativeSidecar),
    health: input.health || 'ok',
    pausedReason: String(input.pausedReason || ''),
    needsInputQuestion: String(input.needsInputQuestion || ''),
    consecutiveFailures: Number(input.consecutiveFailures) || 0,
    skippedSilentCount: Number(input.skippedSilentCount) || 0,
    lastOutputSummary: String(input.lastOutputSummary || ''),
    lastRunAt: null,
    lastRunStatus: 'never',
    lastConversationId: null,
    lastFiredSlot: null,
    runCount: 0,
    history: [],
    createdAt: ts,
    updatedAt: ts
  };
}

export function buildDefaultState() {
  return {
    schemaVersion: SCHEMA_VERSION,
    version: 1,
    updatedAt: nowIso(),
    defaultBotSeeded: false,
    settings: defaultSettings(),
    sections: [],
    bots: [],
    groups: [],
    sharedMemory: [],
    forgottenHashes: [],
    routines: [],
    approvals: [],
    takeovers: [],
    questions: [],
    receipts: [],
    pendingDispatches: [],
    stoppedSubagents: {},
    schedulerLastTickAt: null,
    conversationBindings: {},
    auditLog: []
  };
}

export function writeJsonAtomic(filePath, data) {
  mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 });
  const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}.${randomBytes(3).toString('hex')}`;
  try {
    writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { encoding: 'utf-8', mode: 0o600 });
    renameSync(tmp, filePath);
  } finally {
    try {
      if (existsSync(tmp)) rmSync(tmp, { force: true });
    } catch {
      // ignore cleanup errors
    }
  }
}

function tryReclaimStaleLock(lockDir) {
  const trash = `${lockDir}.stale.${process.pid}.${Date.now()}.${randomBytes(3).toString('hex')}`;
  try {
    // Atomic rename ensures two contenders cannot delete each other's freshly acquired lock
    renameSync(lockDir, trash);
  } catch {
    return;
  }
  try {
    rmSync(trash, { recursive: true, force: true });
  } catch {
    // ignore cleanup errors
  }
}

function acquireLock() {
  const lockDir = `${getStatePath()}.lock`;
  const ownerToken = `${process.pid}:${Date.now()}:${randomBytes(4).toString('hex')}`;
  const started = Date.now();
  for (;;) {
    try {
      mkdirSync(lockDir);
      try {
        writeFileSync(join(lockDir, 'owner'), ownerToken, { encoding: 'utf-8', mode: 0o600 });
      } catch {
        // best-effort owner marker
      }
      return { lockDir, ownerToken };
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      try {
        const mtimeMs = statSync(lockDir).mtimeMs;
        if (Date.now() - mtimeMs > LOCK_STALE_MS) {
          tryReclaimStaleLock(lockDir);
          continue;
        }
      } catch {
        continue;
      }
      if (Date.now() - started > LOCK_WAIT_MS) {
        tryReclaimStaleLock(lockDir);
        continue;
      }
      sleepSync(10 + Math.floor(Math.random() * 15));
    }
  }
}

function releaseLock(lock) {
  if (!lock || !lock.lockDir) return;
  try {
    const ownerFile = join(lock.lockDir, 'owner');
    if (existsSync(ownerFile)) {
      const currentOwner = readFileSync(ownerFile, 'utf-8').trim();
      if (currentOwner && currentOwner !== lock.ownerToken) {
        return;
      }
    }
    rmSync(lock.lockDir, { recursive: true, force: true });
  } catch {
    // ignore
  }
}

function migrateMessage(m, ownerBotId) {
  const base = { ...m };
  if (!Array.isArray(base.reactions)) base.reactions = [];
  if (base.role === 'teammate') {
    base.role = 'handoff';
    base.direction = base.direction || (base.fromBotId === ownerBotId ? 'outgoing' : 'incoming');
  } else if (base.role === 'system') {
    base.role = 'event';
    base.kind = base.kind || 'system';
  } else if (base.role === 'bot' && !base.fromBotId && ownerBotId) {
    base.fromBotId = ownerBotId;
  }
  return base;
}

export function normalizeState(state) {
  const ts = nowIso();
  const prevSchema = Number(state.schemaVersion) || 1;

  state.settings = { ...defaultSettings(), ...(state.settings || {}) };
  state.settings.customRules = Array.isArray(state.settings.customRules) ? state.settings.customRules : [];
  state.sections = Array.isArray(state.sections) ? state.sections : [];
  state.bots = Array.isArray(state.bots) ? state.bots : [];
  state.groups = Array.isArray(state.groups) ? state.groups : [];
  if (state.defaultBotSeeded === undefined) {
    state.defaultBotSeeded = state.bots.length > 0 || state.groups.length > 0;
  } else {
    state.defaultBotSeeded = Boolean(state.defaultBotSeeded);
  }
  state.sharedMemory = Array.isArray(state.sharedMemory) ? state.sharedMemory : [];
  state.forgottenHashes = Array.isArray(state.forgottenHashes) ? state.forgottenHashes : [];
  state.routines = Array.isArray(state.routines) ? state.routines : [];
  state.approvals = Array.isArray(state.approvals) ? state.approvals : [];
  state.takeovers = Array.isArray(state.takeovers) ? state.takeovers : [];
  state.questions = Array.isArray(state.questions) ? state.questions : [];
  state.receipts = Array.isArray(state.receipts) ? state.receipts : [];
  if (state.schedulerLastTickAt === undefined) state.schedulerLastTickAt = null;
  state.auditLog = Array.isArray(state.auditLog) ? state.auditLog : [];
  state.conversationBindings =
    state.conversationBindings && typeof state.conversationBindings === 'object' ? state.conversationBindings : {};

  // Normalize user sections
  state.sections = state.sections
    .filter((s) => s && typeof s === 'object' && String(s.name || '').trim())
    .map((s, idx) => ({
      id: String(s.id || shortId('sec')),
      name: String(s.name).trim().slice(0, 40),
      instructions: String(s.instructions || '').trim().slice(0, 2000),
      leadBotId: s.leadBotId ? String(s.leadBotId) : null,
      memories: Array.isArray(s.memories) ? s.memories : [],
      collapsed: Boolean(s.collapsed),
      order: typeof s.order === 'number' ? s.order : idx,
      createdAt: s.createdAt || ts,
      updatedAt: s.updatedAt || ts
    }))
    .sort((a, b) => a.order - b.order);

  const validSectionIds = new Set(state.sections.map((s) => s.id));

  for (const b of state.bots) {
    if (b.label === undefined) b.label = b.role || '';
    b.role = b.label;
    if (!b.handle) b.handle = `@${b.id}`;
    if (!b.avatarSeed) b.avatarSeed = b.id;
    if (!BOT_MASCOTS.includes(b.mascot)) b.mascot = BOT_MASCOTS[0];
    if (!b.color || !/^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(String(b.color).trim())) b.color = BOT_COLORS[0];
    if (!b.sectionId || !validSectionIds.has(b.sectionId)) b.sectionId = null;
    if (
      !b.model ||
      b.model === 'auto' ||
      (prevSchema < 3 && b.model === 'flash') ||
      (b.model !== 'default' && !/^[a-z0-9][a-z0-9._-]{0,95}$/i.test(String(b.model).trim()))
    ) {
      b.model = 'default';
    }
    if (!b.computer || typeof b.computer !== 'object') {
      b.computer = {
        mode: 'workspace',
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
    } else {
      if (!COMPUTER_MODES.includes(b.computer.mode)) b.computer.mode = 'workspace';
      if (!['idle', 'working', 'waiting', 'takeover_needed'].includes(b.computer.status)) b.computer.status = 'idle';
      if (b.computer.currentUrl === undefined) b.computer.currentUrl = null;
      if (b.computer.lastScreenPath === undefined) b.computer.lastScreenPath = null;
      if (b.computer.lastScreenAt === undefined) b.computer.lastScreenAt = null;
      if (!Array.isArray(b.computer.screenHistory)) b.computer.screenHistory = [];
      if (!Array.isArray(b.computer.recentCommands)) b.computer.recentCommands = [];
      b.computer.visitedOrigins = toStringList(b.computer.visitedOrigins).slice(-20);
      b.computer.blockedOrigins = toStringList(b.computer.blockedOrigins).slice(-12);
      b.computer.allowedPaths = toStringList(b.computer.allowedPaths).slice(0, 20);
      b.computer.mountedDirs = Array.isArray(b.computer.mountedDirs)
        ? b.computer.mountedDirs
            .filter((m) => m && typeof m === 'object' && typeof m.path === 'string' && m.path.trim())
            .slice(0, 20)
            .map((m) => ({ path: m.path.trim(), access: m.access === 'ro' ? 'ro' : 'rw' }))
        : [];
      if (b.computer.hostConsentGrantedAt === undefined) b.computer.hostConsentGrantedAt = null;
      if (b.computer.containerTarget === undefined) b.computer.containerTarget = null;
    }
    if (b.computerOverride === undefined || (b.computerOverride && !COMPUTER_MODES.includes(b.computerOverride))) {
      b.computerOverride = null;
    }
    if (b.handoffConversationId === undefined) b.handoffConversationId = null;
    if (b.notifications === undefined) b.notifications = true;
    if (b.onboardingDismissed === undefined) {
      b.onboardingDismissed = Boolean(b.instructions) || (b.messages || []).some((m) => m.role === 'user');
    }
    if (!Array.isArray(b.library)) b.library = [];
    b.library = b.library.filter((it) => it && it.kind !== 'link' && Boolean(it.path) && !/^https?:\/\//i.test(String(it.path)));
    if (!Array.isArray(b.memories)) b.memories = [];
    for (const m of b.memories) {
      if (m.enabled === undefined) m.enabled = true;
      if (!m.reviewState) m.reviewState = 'confirmed';
      if (m.topic === undefined) m.topic = '';
      if (m.expiresAt === undefined) m.expiresAt = null;
    }
    if (!Array.isArray(b.archivedMemories)) b.archivedMemories = [];
    if (!Array.isArray(b.memoryJournal)) b.memoryJournal = [];
    if (!Array.isArray(b.suggestedIdeas)) b.suggestedIdeas = [];
    if (!Array.isArray(b.worklog)) b.worklog = [];
    if (!Array.isArray(b.revisions)) b.revisions = [];
    if (!Array.isArray(b.conversations)) b.conversations = [];
    if (!Array.isArray(b.antiJobs)) b.antiJobs = [];
    if (!Array.isArray(b.approvalBoundaries)) b.approvalBoundaries = [];
    if (!Array.isArray(b.skills)) b.skills = [];
    if (!Array.isArray(b.tools) || !b.tools.length) b.tools = [...DEFAULT_TOOLS];
    if (typeof b.unreadCount !== 'number') b.unreadCount = 0;
    if (!['idle', 'working', 'waiting'].includes(b.status)) b.status = 'idle';
    if (b.statusText === undefined) b.statusText = '';
    if (!Array.isArray(b.messages)) b.messages = [];
    if (prevSchema < 2) b.messages = b.messages.map((m) => migrateMessage(m, b.id));
    if (b.lastReadMessageId === undefined) b.lastReadMessageId = null;
    if (!b.lastMessageAt) b.lastMessageAt = b.messages.at(-1)?.timestamp || b.updatedAt || ts;
    if (prevSchema < 8) {
      if (b.computer?.mode === 'browser') b.computer.mode = 'workspace';
      if (b.status !== 'working' && b.computer) {
        b.computer.status = 'idle';
        b.computer.currentUrl = null;
        b.computer.lastScreenPath = null;
        b.computer.lastScreenAt = null;
        b.computer.screenHistory = [];
      }
      // Roll active conversation bindings once so Bots pick up the clean Bot Computer workflow prompt
      b.activeConversationId = null;
      for (const st of b.subthreads || []) st.activeConversationId = null;
    }
    if (!Array.isArray(b.subthreads)) b.subthreads = [];
    for (const st of b.subthreads) {
      if (!st.id) st.id = shortId('sub');
      st.botId = b.id;
      st.title = String(st.title || 'Topic').trim().slice(0, 60) || 'Topic';
      if (!['topic', 'task'].includes(st.kind)) st.kind = 'topic';
      if (!Array.isArray(st.messages)) st.messages = [];
      if (typeof st.unreadCount !== 'number') st.unreadCount = 0;
      if (st.lastReadMessageId === undefined) st.lastReadMessageId = null;
      if (st.activeConversationId === undefined) st.activeConversationId = null;
      if (st.computerOverride === undefined || (st.computerOverride && !COMPUTER_MODES.includes(st.computerOverride))) {
        st.computerOverride = null;
      }
      if (!st.lastMessageAt) st.lastMessageAt = st.messages.at(-1)?.timestamp || st.updatedAt || ts;
    }
  }

  for (const g of state.groups) {
    if (!Array.isArray(g.messages)) g.messages = [];
    if (!Array.isArray(g.memberIds)) g.memberIds = [];
    if (!g.sectionId || !validSectionIds.has(g.sectionId)) g.sectionId = null;
    if (g.instructions === undefined) g.instructions = '';
    if (!['smart', 'lead', 'mentions', 'everyone'].includes(g.responderMode)) g.responderMode = 'everyone';
    if (!g.leadBotId || !g.memberIds.includes(g.leadBotId)) g.leadBotId = g.memberIds[0] || null;
    g.pausedBotIds = Array.isArray(g.pausedBotIds) ? g.pausedBotIds.filter((id) => g.memberIds.includes(id)) : [];
    if (!g.conversations || typeof g.conversations !== 'object') g.conversations = {};
    if (typeof g.unreadCount !== 'number') g.unreadCount = 0;
    if (g.lastReadMessageId === undefined) g.lastReadMessageId = null;
    if (!g.lastMessageAt) g.lastMessageAt = g.messages.at(-1)?.timestamp || g.updatedAt || ts;
  }

  for (const r of state.routines) {
    if (!r.webhookKey) r.webhookKey = newWebhookKey();
    if (!Array.isArray(r.history)) r.history = [];
    if (r.triggerType === 'event') r.triggerType = 'webhook';
    if (!['cron', 'interval', 'once', 'webhook'].includes(r.triggerType)) r.triggerType = 'cron';
    if (!r.intervalMinutes) r.intervalMinutes = 60;
    if (!r.accessMode) r.accessMode = 'standard';
    if (r.quietWhenIdle === undefined) r.quietWhenIdle = false;
    if (r.continuity === undefined) r.continuity = true;
    if (r.doneWhen === undefined) r.doneWhen = '';
    if (!r.health) r.health = 'ok';
    if (r.pausedReason === undefined) r.pausedReason = '';
    if (r.needsInputQuestion === undefined) r.needsInputQuestion = '';
    if (typeof r.consecutiveFailures !== 'number') r.consecutiveFailures = 0;
    if (typeof r.skippedSilentCount !== 'number') r.skippedSilentCount = 0;
    if (r.lastOutputSummary === undefined) r.lastOutputSummary = '';
    if (!r.timezone) r.timezone = 'auto';
  }

  if (!Array.isArray(state.pendingDispatches)) state.pendingDispatches = [];
  if (!state.stoppedSubagents || typeof state.stoppedSubagents !== 'object' || Array.isArray(state.stoppedSubagents)) {
    state.stoppedSubagents = {};
  }
  state.schemaVersion = SCHEMA_VERSION;
  state.version = Number(state.version) || 1;
  state.updatedAt = state.updatedAt || ts;
  return state;
}

function readStateFile() {
  const path = getStatePath();
  if (!existsSync(path)) return null;
  const raw = readFileSync(path, 'utf-8');
  if (!raw.trim()) return null;
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object') throw new Error('Invalid state root');
  return parsed;
}

let activeState = null;

export function loadState() {
  if (activeState) return activeState;
  try {
    const parsed = readStateFile();
    if (!parsed) {
      return normalizeState(buildDefaultState());
    }
    if (parsed.schemaVersion !== SCHEMA_VERSION) {
      return mutateState(() => null).state;
    }
    normalizeState(parsed);
    return parsed;
  } catch (err) {
    console.error('[gravitybot] Failed to read state:', err?.message || err);
    return buildDefaultState();
  }
}

const stateListeners = new Set();

export function onStateChange(listener) {
  if (typeof listener !== 'function') return () => {};
  stateListeners.add(listener);
  return () => stateListeners.delete(listener);
}

export function saveState(state) {
  state.version = (Number(state.version) || 1) + 1;
  state.updatedAt = nowIso();
  writeJsonAtomic(getStatePath(), state);
  for (const fn of stateListeners) {
    try {
      fn(state.version, state.updatedAt);
    } catch {
      // ignore listener errors
    }
  }
  return state;
}

export function mutateState(mutatorFn) {
  if (activeState) {
    const result = mutatorFn(activeState);
    return { state: activeState, result };
  }
  const lock = acquireLock();
  try {
    let state;
    try {
      state = readStateFile();
    } catch (err) {
      const isCorruptJson = err instanceof SyntaxError || err?.message === 'Invalid state root';
      if (!isCorruptJson) {
        throw err;
      }
      try {
        renameSync(getStatePath(), `${getStatePath()}.corrupt.${Date.now()}`);
      } catch {
        // ignore backup rename failures
      }
      state = null;
    }
    if (!state) state = buildDefaultState();
    normalizeState(state);
    activeState = state;
    const result = mutatorFn(state);
    saveState(state);
    return { state, result };
  } finally {
    activeState = null;
    releaseLock(lock);
  }
}

export function readStateVersion() {
  try {
    const raw = readFileSync(getStatePath(), 'utf-8');
    const m = /"version":\s*(\d+)/.exec(raw.slice(0, 400));
    if (m) return Number(m[1]);
    return Number(JSON.parse(raw).version) || 0;
  } catch {
    return 0;
  }
}
