// Antigravity CLI (`agy`) streaming worker driver for standalone Server Mode.
// Manages persistent `agy --input-format stream-json --output-format stream-json`
// subprocesses so GravityBot runs without the Antigravity Desktop App.

import { execFile, execFileSync, spawn } from 'node:child_process';
import { constants as fsConstants, accessSync, existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { delimiter, join, resolve } from 'node:path';
import { resolvePluginInstallDir } from '../core/installer.mjs';
import { getAgentsDir, getBotComputerDir, getDataDir, resolveAgyBinary } from '../core/paths.mjs';
import { summarizeToolCall } from './transcript.mjs';

const PROBE_CACHE_TTL_MS = 60_000;
const SIGNED_OUT_PROBE_TTL_MS = 5_000;
const MAX_STDERR_CHARS = 4096;
const SAFE_MODEL_RE = /^[a-z0-9][a-z0-9._-]{0,127}$/i;
const SAFE_AGENT_RE = /^[a-z0-9][a-z0-9_-]{0,127}$/i;
const SAFE_CONV_ID_RE = /^[a-z0-9][a-z0-9_-]{0,127}$/i;
const VALID_CLI_MODES = new Set(['auto', 'accept-edits', 'plan', 'default']);

const allSessions = new Set();
const sessionsByConvId = new Map();
const openingByConvId = new Map();
const abortedConvIds = new Set();
let probeCache = { binary: '', at: 0, result: null };
let probeRefreshInFlight = false;
let authCache = { binary: '', at: 0, state: 'unknown', detail: '' };
let authProbeInFlight = null;

export { resolveAgyBinary };

export function resetCliProbeCache() {
  probeCache = { binary: '', at: 0, result: null };
  probeRefreshInFlight = false;
  authCache = { binary: '', at: 0, state: 'unknown', detail: '' };
  authProbeInFlight = null;
}

function isExecutableFile(filePath) {
  try {
    accessSync(filePath, process.platform === 'win32' ? fsConstants.F_OK : fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function resolveExecutablePath(binary) {
  const raw = String(binary || '').trim();
  if (!raw) return 'agy';
  if (raw.includes('/') || raw.includes('\\')) {
    return existsSync(raw) ? resolve(raw) : raw;
  }
  const pathEnv = String(process.env.PATH || '');
  const dirs = pathEnv.split(delimiter).filter(Boolean);
  const exts =
    process.platform === 'win32'
      ? String(process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM')
          .split(';')
          .filter(Boolean)
      : [''];
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = join(dir, ext && !raw.toLowerCase().endsWith(ext.toLowerCase()) ? `${raw}${ext}` : raw);
      if (existsSync(candidate) && isExecutableFile(candidate)) {
        return candidate;
      }
    }
  }
  return raw;
}

function isAuthErrorText(text) {
  return /authentication required|not authenticated|sign in required|please log in|not signed in/i.test(
    String(text || '')
  );
}

export function setObservedAgyAuthState(state, detail = '') {
  const norm = state === 'signed_in' || state === 'signed_out' ? state : 'unknown';
  const binary = resolveExecutablePath(resolveAgyBinary());
  authCache = { binary, at: Date.now(), state: norm, detail: String(detail || '').trim() };
}

function getAuthCacheTtlMs(state) {
  return state === 'signed_out' ? SIGNED_OUT_PROBE_TTL_MS : PROBE_CACHE_TTL_MS;
}

export function getCachedAgyAuthState({ refreshIfStale = false, binary = null } = {}) {
  if (process.env.GEMINI_API_KEY?.trim()) {
    return { state: 'signed_in', detail: 'GEMINI_API_KEY configured' };
  }
  const rawBin = binary || resolveAgyBinary();
  const resolvedBin = resolveExecutablePath(rawBin);
  const now = Date.now();
  const ttl = getAuthCacheTtlMs(authCache.state);
  const isStale = authCache.binary !== resolvedBin || authCache.at === 0 || now - authCache.at >= ttl;
  if (refreshIfStale && isStale && !authProbeInFlight) {
    probeAgyAuthState({ force: false, binary: rawBin }).catch(() => {});
  }
  if (authCache.binary === resolvedBin && authCache.state !== 'unknown') {
    return { state: authCache.state, detail: authCache.detail || '' };
  }
  return { state: 'unknown', detail: '' };
}

export async function probeAgyAuthState({ force = false, binary = null } = {}) {
  if (process.env.GEMINI_API_KEY?.trim()) {
    return { state: 'signed_in', detail: 'GEMINI_API_KEY configured' };
  }
  const rawBin = binary || resolveAgyBinary();
  const resolvedBin = resolveExecutablePath(rawBin);
  const now = Date.now();
  const ttl = getAuthCacheTtlMs(authCache.state);
  if (!force && authCache.binary === resolvedBin && authCache.at > 0 && now - authCache.at < ttl) {
    return { state: authCache.state, detail: authCache.detail };
  }
  if (!force && authProbeInFlight) {
    return authProbeInFlight;
  }
  const probeRes = probeAgyCli();
  if (!probeRes.available) {
    authCache = { binary: resolvedBin, at: now, state: 'unknown', detail: '' };
    return { state: 'unknown', detail: '' };
  }

  authProbeInFlight = new Promise((resolvePromise) => {
    execFile(rawBin, ['login', '--status'], { encoding: 'utf-8', timeout: 5000 }, (err, stdout, stderr) => {
      authProbeInFlight = null;
      const combined = `${String(stdout || '')}\n${String(stderr || '')}`.trim();
      const firstLine =
        combined
          .split(/\r?\n/)
          .map((l) => l.trim())
          .find(Boolean) || '';
      let state = 'unknown';
      let detail = '';
      if (!err && /\bsigned\s+in\b/i.test(combined) && !/\bnot\s+signed\s+in\b/i.test(combined)) {
        state = 'signed_in';
        detail = firstLine.slice(0, 180);
      } else if (
        /\b(not\s+signed\s+in|not\s+authenticated|sign\s+in\s+required|logged\s+out|please\s+log\s+in)\b/i.test(
          combined
        )
      ) {
        state = 'signed_out';
        detail = firstLine.slice(0, 180);
      } else if (authCache.binary === resolvedBin && authCache.state !== 'unknown') {
        state = authCache.state;
        detail = authCache.detail;
      }
      authCache = { binary: resolvedBin, at: Date.now(), state, detail };
      resolvePromise({ state, detail });
    });
  });
  return authProbeInFlight;
}

function parseProbeError(binary, err) {
  const code = err?.code;
  const rawMsg = String(err?.stderr || err?.message || 'Antigravity CLI not available').trim();
  const msg =
    code === 'ENOENT' ? `Could not find Antigravity CLI ('${binary}').` : rawMsg.split(/\r?\n/)[0].slice(0, 180);
  return { available: false, version: '', binary, error: msg };
}

function refreshAgyProbeAsync(rawBinary, resolvedBinary) {
  if (probeRefreshInFlight) return;
  probeRefreshInFlight = true;
  execFile(rawBinary, ['--version'], { encoding: 'utf-8', timeout: 5000 }, (err, stdout) => {
    probeRefreshInFlight = false;
    const now = Date.now();
    if (err) {
      probeCache = { binary: resolvedBinary, at: now, result: parseProbeError(resolvedBinary, err) };
      return;
    }
    const version = String(stdout || '')
      .trim()
      .split(/\r?\n/)[0]
      .trim();
    probeCache = {
      binary: resolvedBinary,
      at: now,
      result: { available: true, version: version || 'unknown', binary: resolvedBinary, error: null }
    };
  });
}

export function probeAgyCli({ force = false } = {}) {
  const rawBinary = resolveAgyBinary();
  const binary = resolveExecutablePath(rawBinary);
  const now = Date.now();
  if (!force && probeCache.result && probeCache.binary === binary) {
    if (now - probeCache.at >= PROBE_CACHE_TTL_MS) {
      refreshAgyProbeAsync(rawBinary, binary);
    }
    return probeCache.result;
  }
  try {
    const out = execFileSync(rawBinary, ['--version'], {
      encoding: 'utf-8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    const version = String(out || '')
      .trim()
      .split(/\r?\n/)[0]
      .trim();
    const res = { available: true, version: version || 'unknown', binary, error: null };
    probeCache = { binary, at: now, result: res };
    return res;
  } catch (err) {
    const res = parseProbeError(binary, err);
    probeCache = { binary, at: now, result: res };
    return res;
  }
}

export function isGravityBotPluginInstalled() {
  try {
    return existsSync(join(resolvePluginInstallDir(), 'plugin.json'));
  } catch {
    return false;
  }
}

export function hasInstalledAgentProfile(botId) {
  const cleanId = String(botId || '').trim();
  if (!cleanId || !SAFE_AGENT_RE.test(cleanId)) return false;
  if (process.env.GRAVITYBOT_AGENTS_DIR?.trim()) {
    return existsSync(join(getAgentsDir(), `${cleanId}.md`));
  }
  try {
    return existsSync(join(resolvePluginInstallDir(), 'agents', `${cleanId}.md`));
  } catch {
    return false;
  }
}

function getMaxWorkers() {
  const raw = Number.parseInt(String(process.env.GRAVITYBOT_CLI_MAX_WORKERS || '6'), 10);
  if (!Number.isFinite(raw)) return 6;
  return Math.max(1, Math.min(32, raw));
}

function getIdleTimeoutMs() {
  const raw = Number.parseInt(String(process.env.GRAVITYBOT_CLI_IDLE_MS || String(10 * 60 * 1000)), 10);
  if (!Number.isFinite(raw)) return 10 * 60 * 1000;
  return Math.max(100, raw);
}

function getInitTimeoutMs() {
  const raw = Number.parseInt(String(process.env.GRAVITYBOT_CLI_INIT_TIMEOUT_MS || '30000'), 10);
  if (!Number.isFinite(raw)) return 30_000;
  return Math.max(1000, raw);
}

function getCliMode() {
  const raw = String(process.env.GRAVITYBOT_CLI_MODE || 'auto')
    .trim()
    .toLowerCase();
  return VALID_CLI_MODES.has(raw) ? raw : 'auto';
}

export function formatCliError(errText = '', status = '', stderrTail = '') {
  const combined = `${String(errText || '')}\n${String(stderrTail || '')}`.trim();
  if (isAuthErrorText(combined)) {
    setObservedAgyAuthState('signed_out', 'Authentication required');
    return "Antigravity CLI is not signed in — run 'agy login' once, or set GEMINI_API_KEY.";
  }
  if (/ENOENT/i.test(combined)) {
    return "Could not find the Antigravity CLI ('agy'). Install 'agy' or open GravityBot inside the Antigravity App.";
  }
  const firstLine =
    String(errText || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find(Boolean) ||
    String(stderrTail || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !/^warning:/i.test(l) && !/^[•*]/.test(l) && !/^Fix:/i.test(l))
      .at(-1) ||
    (status && status !== 'SUCCESS' ? `Antigravity CLI ended with status ${status}.` : 'Antigravity CLI failed.');
  const clean = firstLine.replace(/\s+/g, ' ').trim();
  return clean.length > 220 ? `${clean.slice(0, 217)}…` : clean;
}

function summarizeCliStepUpdate(stepUpdate, index) {
  if (!stepUpdate || stepUpdate.step_type !== 'tool') return null;
  const info = stepUpdate.tool_info && typeof stepUpdate.tool_info === 'object' ? stepUpdate.tool_info : {};
  const toolName = String(stepUpdate.tool_name || info.name || 'tool').trim();
  const rawParams = info.parameters || info.arguments || info.args;
  const params = rawParams && typeof rawParams === 'object' ? rawParams : {};
  const stepKey = stepUpdate.step_index !== undefined ? stepUpdate.step_index : index;
  return summarizeToolCall({ name: toolName, args: params }, stepKey, 'cli_tc');
}

function clearSessionIdleTimer(session) {
  if (session?.idleTimer) {
    clearTimeout(session.idleTimer);
    session.idleTimer = null;
  }
}

function notifyDrainWaiters(session) {
  if (!session?.drainWaiters?.size) return;
  const waiters = [...session.drainWaiters];
  session.drainWaiters.clear();
  for (const fn of waiters) {
    try {
      fn();
    } catch {
      // ignore waiter callback errors
    }
  }
}

function closeSessionGracefully(session) {
  if (!session || session.exited || session.aborted) return;
  clearSessionIdleTimer(session);
  if (session.conversationId && sessionsByConvId.get(session.conversationId) === session) {
    sessionsByConvId.delete(session.conversationId);
  }
  session.closing = true;
  try {
    if (session.child.stdin && !session.child.stdin.destroyed) {
      session.child.stdin.end();
    }
  } catch {
    // ignore
  }
}

function closeSessionAndWait(session, graceMs = 1500) {
  if (!session || session.exited) return Promise.resolve();
  return new Promise((resolvePromise) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(termTimer);
      clearTimeout(killTimer);
      resolvePromise();
    };
    session.child.once('close', finish);
    closeSessionGracefully(session);
    const termTimer = setTimeout(() => {
      if (!session.exited) {
        try {
          session.child.kill('SIGTERM');
        } catch {
          finish();
        }
      }
    }, graceMs);
    termTimer.unref?.();
    const killTimer = setTimeout(() => {
      if (!session.exited) {
        try {
          session.child.kill('SIGKILL');
        } catch {
          // ignore
        }
      }
      finish();
    }, graceMs + 1000);
    killTimer.unref?.();
  });
}

function waitForSessionDrain(session, signal = null) {
  if (
    !session ||
    session.exited ||
    session.aborted ||
    session.closing ||
    (!session.busy && session.pendingTurns.length === 0)
  ) {
    return Promise.resolve({ aborted: Boolean(signal?.aborted || session?.aborted) });
  }
  return new Promise((resolvePromise) => {
    let settled = false;
    const cleanup = () => {
      session.drainWaiters.delete(onDrain);
      signal?.removeEventListener('abort', onAbort);
    };
    const onDrain = () => {
      if (settled) return;
      if (
        !session.exited &&
        !session.aborted &&
        !session.closing &&
        (session.busy || session.pendingTurns.length > 0)
      ) {
        return;
      }
      settled = true;
      cleanup();
      resolvePromise({ aborted: Boolean(signal?.aborted || session.aborted) });
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolvePromise({ aborted: true });
    };
    session.drainWaiters.add(onDrain);
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

function scheduleIdleClose(session) {
  clearSessionIdleTimer(session);
  if (
    !session ||
    session.exited ||
    session.aborted ||
    session.closing ||
    session.busy ||
    session.pendingTurns.length > 0
  ) {
    return;
  }
  const idleMs = getIdleTimeoutMs();
  session.idleTimer = setTimeout(() => {
    if (!session.busy && session.pendingTurns.length === 0) closeSessionGracefully(session);
  }, idleMs);
  session.idleTimer.unref?.();
}

function evictOldestIdleWorkerIfNeeded() {
  const maxWorkers = getMaxWorkers();
  if (sessionsByConvId.size < maxWorkers) return;
  let oldest = null;
  for (const s of sessionsByConvId.values()) {
    if (s.busy || s.pendingTurns.length > 0 || s.exited || s.aborted || s.closing) continue;
    if (!oldest || s.lastUsedAt < oldest.lastUsedAt) oldest = s;
  }
  if (oldest) {
    closeSessionGracefully(oldest);
  }
}

function failTurnsList(conversationId, turnsToFail, errMsg) {
  for (const item of turnsToFail) {
    if (item?.callbacks?.onResult) {
      Promise.resolve(
        item.callbacks.onResult(conversationId, {
          status: 'ERROR',
          response: '',
          error: errMsg,
          usage: null,
          streamSteps: item.steps || [],
          libraryItems: item.libraryItems || []
        })
      ).catch(() => {});
    }
  }
}

function failAllSessionTurns(session, errMsg) {
  const turnsToFail = [];
  if (session.activeTurn) {
    turnsToFail.push({
      callbacks: session.activeTurn,
      steps: [...session.streamSteps],
      libraryItems: [...session.streamLibraryItems]
    });
    session.activeTurn = null;
  }
  while (session.pendingTurns.length > 0) {
    const queued = session.pendingTurns.shift();
    turnsToFail.push({ callbacks: queued.callbacks, steps: [], libraryItems: [] });
  }
  session.busy = false;
  session.streamSteps = [];
  session.streamLibraryItems = [];
  notifyDrainWaiters(session);
  failTurnsList(session.conversationId, turnsToFail, errMsg);
}

function handleUnexpectedWorkerExit(session, errMsg) {
  if (session.aborted || (!session.busy && session.pendingTurns.length === 0)) {
    notifyDrainWaiters(session);
    return;
  }
  const activeToFail = session.activeTurn
    ? [
        {
          callbacks: session.activeTurn,
          steps: [...session.streamSteps],
          libraryItems: [...session.streamLibraryItems]
        }
      ]
    : [];
  const queuedTurns = session.pendingTurns.splice(0);
  session.activeTurn = null;
  session.busy = false;
  session.streamSteps = [];
  session.streamLibraryItems = [];
  notifyDrainWaiters(session);

  if (activeToFail.length) {
    failTurnsList(session.conversationId, activeToFail, errMsg);
  }
  if (!queuedTurns.length) return;

  const canRecoverQueued =
    !session.closing &&
    !session.aborted &&
    Boolean(session.conversationId) &&
    !abortedConvIds.has(session.conversationId) &&
    !isAuthErrorText(errMsg) &&
    (session.crashRecoveryCount || 0) < 1;

  if (!canRecoverQueued) {
    failTurnsList(
      session.conversationId,
      queuedTurns.map((q) => ({ callbacks: q.callbacks })),
      errMsg
    );
    return;
  }

  const convId = session.conversationId;
  const recoveryPromise = createSpawnedSession({
    botId: session.botId,
    model: session.model,
    resumeConversationId: convId,
    cwd: session.cwd,
    crashRecoveryCount: (session.crashRecoveryCount || 0) + 1
  })
    .then((res) => {
      if (!res?.ok || !res.session || abortedConvIds.has(convId)) {
        failTurnsList(
          convId,
          queuedTurns.map((q) => ({ callbacks: q.callbacks })),
          res?.error || errMsg
        );
        return res;
      }
      const nextSession = res.session;
      const first = queuedTurns.shift();
      for (const q of queuedTurns) {
        nextSession.pendingTurns.push(q);
      }
      dispatchTurnToWorker(nextSession, first.promptText, first.callbacks);
      return res;
    })
    .catch((err) => {
      failTurnsList(
        convId,
        queuedTurns.map((q) => ({ callbacks: q.callbacks })),
        err instanceof Error ? err.message : errMsg
      );
    })
    .finally(() => {
      if (openingByConvId.get(convId) === recoveryPromise) {
        openingByConvId.delete(convId);
      }
    });
  openingByConvId.set(convId, recoveryPromise);
}

function dispatchTurnToWorker(session, promptText, callbacks) {
  clearSessionIdleTimer(session);
  session.busy = true;
  session.lastUsedAt = Date.now();
  session.streamSteps = [];
  session.streamLibraryItems = [];
  session.activeTurn = callbacks || {};

  const payload = JSON.stringify({ event: 'user', message: { content: String(promptText || '') } }) + '\n';
  try {
    if (!session.child.stdin || session.child.stdin.destroyed || !session.child.stdin.writable) {
      throw new Error('Antigravity CLI stdin is closed.');
    }
    session.child.stdin.write(payload, 'utf-8');
  } catch (err) {
    const errMsg = formatCliError(
      err?.message || 'Failed to write prompt to Antigravity CLI',
      'ERROR',
      session.stderrTail
    );
    failAllSessionTurns(session, errMsg);
  }
}

function buildSanitizedCliEnv() {
  const childEnv = {
    ...process.env,
    GRAVITYBOT_DATA_DIR: getDataDir(),
    GRAVITYBOT_AGENTS_DIR: getAgentsDir(),
    GRAVITYBOT_RUNTIME_MODE: 'cli'
  };
  delete childEnv.ANTIGRAVITY_LS_ADDRESS;
  delete childEnv.GRAVITYBOT_TOKEN;
  delete childEnv.GRAVITYBOT_LAN_TOKEN;
  delete childEnv.ANTIGRAVITY_SIDECAR_UI_TOKEN;
  delete childEnv.ANTIGRAVITY_SIDECAR_AUTH_TOKEN;
  delete childEnv.ANTIGRAVITY_SIDECAR_WEB_TOKEN;
  return childEnv;
}

function killSessionProcess(session, primarySignal = 'SIGTERM') {
  if (!session || session.exited) return;
  try {
    session.child.kill(primarySignal);
    const killTimer = setTimeout(() => {
      if (!session.exited) {
        try {
          session.child.kill('SIGKILL');
        } catch {
          // ignore
        }
      }
    }, 1500);
    killTimer.unref?.();
  } catch {
    // ignore
  }
}

function createSpawnedSession({
  botId,
  model,
  resumeConversationId = null,
  cwd = null,
  signal = null,
  crashRecoveryCount = 0
}) {
  if (signal?.aborted || (resumeConversationId && abortedConvIds.has(resumeConversationId))) {
    return Promise.resolve({ ok: false, aborted: true, error: 'Stopped by user.' });
  }
  return new Promise((resolvePromise) => {
    evictOldestIdleWorkerIfNeeded();

    const binary = resolveAgyBinary();
    const cliMode = getCliMode();
    const args = [
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--disable-slash-commands',
      '--mode',
      cliMode
    ];
    if (model && SAFE_MODEL_RE.test(model)) {
      args.push('--model', model);
    }
    if (botId && SAFE_AGENT_RE.test(botId) && hasInstalledAgentProfile(botId)) {
      args.push('--agent', botId);
    }
    if (resumeConversationId) {
      args.push('--conversation', resumeConversationId);
    }

    const workDir = cwd || (botId ? getBotComputerDir(botId) : getDataDir());
    const childEnv = buildSanitizedCliEnv();

    let child;
    try {
      child = spawn(binary, args, {
        cwd: workDir,
        env: childEnv,
        stdio: ['pipe', 'pipe', 'pipe']
      });
    } catch (err) {
      resolvePromise({ ok: false, error: formatCliError(err?.message || String(err), 'ERROR', '') });
      return;
    }

    const session = {
      child,
      rl: null,
      botId: botId || null,
      model: model || null,
      cwd: workDir,
      conversationId: resumeConversationId || null,
      pid: child.pid || null,
      busy: false,
      exited: false,
      aborted: false,
      closing: false,
      crashRecoveryCount,
      stderrTail: '',
      lastUsedAt: Date.now(),
      idleTimer: null,
      streamSteps: [],
      streamLibraryItems: [],
      activeTurn: null,
      pendingTurns: [],
      drainWaiters: new Set()
    };
    allSessions.add(session);

    let initSettled = false;
    const onAbortSignal = () => {
      session.aborted = true;
      if (session.conversationId && sessionsByConvId.get(session.conversationId) === session) {
        sessionsByConvId.delete(session.conversationId);
      }
      killSessionProcess(session, 'SIGTERM');
      settleInit({ ok: false, aborted: true, error: 'Stopped by user.' });
    };

    const settleInit = (result) => {
      if (initSettled) return;
      initSettled = true;
      clearTimeout(initTimer);
      signal?.removeEventListener('abort', onAbortSignal);
      resolvePromise(result);
    };

    if (signal) {
      if (signal.aborted) {
        onAbortSignal();
        return;
      }
      signal.addEventListener('abort', onAbortSignal, { once: true });
    }

    const initTimer = setTimeout(() => {
      session.aborted = true;
      killSessionProcess(session, 'SIGTERM');
      settleInit({ ok: false, error: 'Timed out waiting for Antigravity CLI to initialize.' });
    }, getInitTimeoutMs());
    initTimer.unref?.();

    child.stderr?.on('data', (chunk) => {
      session.stderrTail = (session.stderrTail + String(chunk || '')).slice(-MAX_STDERR_CHARS);
    });
    child.stderr?.on('error', () => {
      // ignore stream errors; close/error handlers settle state
    });
    child.stdout?.on('error', () => {
      // ignore stream errors; close/error handlers settle state
    });
    child.stdin?.on('error', () => {
      // handled by close/exit handlers
    });

    const rl = createInterface({ input: child.stdout, crlfDelay: Infinity });
    session.rl = rl;

    rl.on('line', (line) => {
      const trimmed = String(line || '')
        .replace(/^\uFEFF/, '')
        .trim();
      if (!trimmed) return;
      let msg;
      try {
        msg = JSON.parse(trimmed);
      } catch {
        return;
      }

      if (msg.event === 'init') {
        const convId = String(msg.conversation_id || msg.conversationId || resumeConversationId || '').trim();
        if (!convId || !SAFE_CONV_ID_RE.test(convId)) {
          session.aborted = true;
          killSessionProcess(session, 'SIGTERM');
          settleInit({ ok: false, error: 'Antigravity CLI did not return a valid conversation ID.' });
          return;
        }
        if (session.aborted || signal?.aborted || abortedConvIds.has(convId)) {
          session.aborted = true;
          killSessionProcess(session, 'SIGTERM');
          settleInit({ ok: false, aborted: true, error: 'Stopped by user.' });
          return;
        }
        session.conversationId = convId;
        session.lastUsedAt = Date.now();
        sessionsByConvId.set(convId, session);
        settleInit({ ok: true, conversationId: convId, session, reusedWorker: false });
        return;
      }

      if (msg.event === 'step_update' && session.activeTurn) {
        const su = msg.step_update || {};
        const stepObj = summarizeCliStepUpdate(su, session.streamSteps.length);
        if (stepObj) {
          const { libraryFile, ...cleanStep } = stepObj;
          if (
            libraryFile?.path &&
            !session.streamLibraryItems.some((item) => item.kind === 'file' && item.path === libraryFile.path)
          ) {
            session.streamLibraryItems.push({ ...libraryFile, conversationId: session.conversationId });
          }
          const existingIdx = session.streamSteps.findIndex(
            (s) => s.id === cleanStep.id && su.step_index !== undefined
          );
          if (existingIdx >= 0) session.streamSteps[existingIdx] = cleanStep;
          else session.streamSteps.push(cleanStep);
        }
        try {
          session.activeTurn.onStepUpdate?.(session.conversationId, su, [...session.streamSteps]);
        } catch {
          // ignore observer errors
        }
        return;
      }

      if (msg.event === 'result') {
        const r = msg.result || {};
        const turn = session.activeTurn;
        session.activeTurn = null;
        session.busy = false;
        session.lastUsedAt = Date.now();
        const status = String(r.status || 'SUCCESS').toUpperCase();
        const response = String(r.response || '');
        const rawErr = r.error ? String(r.error) : '';
        const errMsg = status !== 'SUCCESS' ? formatCliError(rawErr, status, session.stderrTail) : '';
        if (status === 'SUCCESS') {
          setObservedAgyAuthState('signed_in');
        }
        const stepsCopy = [...session.streamSteps];
        const libraryCopy = [...session.streamLibraryItems];
        session.streamSteps = [];
        session.streamLibraryItems = [];
        if (!initSettled) {
          settleInit({ ok: false, error: errMsg || 'Antigravity CLI exited before initializing.' });
          return;
        }
        if (turn?.onResult) {
          Promise.resolve(
            turn.onResult(session.conversationId, {
              status,
              response,
              error: errMsg,
              usage: r.usage || null,
              streamSteps: stepsCopy,
              libraryItems: libraryCopy
            })
          ).catch(() => {});
        }
        if (session.pendingTurns.length > 0 && !session.exited && !session.aborted && !session.closing) {
          const nextTurn = session.pendingTurns.shift();
          dispatchTurnToWorker(session, nextTurn.promptText, nextTurn.callbacks);
        } else {
          notifyDrainWaiters(session);
          scheduleIdleClose(session);
        }
      }
    });

    child.on('error', (err) => {
      session.exited = true;
      allSessions.delete(session);
      clearSessionIdleTimer(session);
      if (session.conversationId && sessionsByConvId.get(session.conversationId) === session) {
        sessionsByConvId.delete(session.conversationId);
      }
      const errMsg = formatCliError(
        err?.code === 'ENOENT' ? 'ENOENT' : err?.message || '',
        'ERROR',
        session.stderrTail
      );
      if (!initSettled) {
        notifyDrainWaiters(session);
        settleInit({ ok: false, error: errMsg });
        return;
      }
      handleUnexpectedWorkerExit(session, errMsg);
    });

    child.on('close', (code) => {
      session.exited = true;
      allSessions.delete(session);
      clearSessionIdleTimer(session);
      try {
        rl.close();
      } catch {
        // ignore
      }
      if (session.conversationId && sessionsByConvId.get(session.conversationId) === session) {
        sessionsByConvId.delete(session.conversationId);
      }
      if (!initSettled) {
        notifyDrainWaiters(session);
        const errMsg = formatCliError('', code ? 'ERROR' : '', session.stderrTail);
        settleInit({ ok: false, error: errMsg });
        return;
      }
      if (!session.aborted && (session.busy || session.pendingTurns.length > 0)) {
        const errMsg = formatCliError('', 'ERROR', session.stderrTail);
        handleUnexpectedWorkerExit(session, errMsg);
      } else {
        notifyDrainWaiters(session);
      }
    });
  });
}

export async function openCliSession({ botId, model, resumeConversationId = null, cwd = null, signal = null } = {}) {
  if (signal?.aborted) {
    return { ok: false, aborted: true, error: 'Stopped by user.' };
  }
  const resumeId = resumeConversationId ? String(resumeConversationId).trim() : null;
  if (resumeId && !SAFE_CONV_ID_RE.test(resumeId)) {
    return { ok: false, error: 'Invalid conversation ID.' };
  }
  if (!resumeId) {
    return createSpawnedSession({ botId, model, resumeConversationId: null, cwd, signal });
  }

  abortedConvIds.delete(resumeId);

  const priorOpen = openingByConvId.get(resumeId);
  if (priorOpen) {
    await priorOpen.catch(() => {});
    if (signal?.aborted || abortedConvIds.has(resumeId)) {
      return { ok: false, aborted: true, error: 'Stopped by user.' };
    }
  }

  const openTask = (async () => {
    const existing = sessionsByConvId.get(resumeId);
    if (existing && !existing.exited && !existing.aborted && !existing.closing) {
      if (!model || existing.model === model) {
        clearSessionIdleTimer(existing);
        existing.lastUsedAt = Date.now();
        return { ok: true, conversationId: resumeId, session: existing, reusedWorker: true };
      }
      if (existing.busy || existing.pendingTurns.length > 0) {
        const drainRes = await waitForSessionDrain(existing, signal);
        if (drainRes.aborted || abortedConvIds.has(resumeId)) {
          return { ok: false, aborted: true, error: 'Stopped by user.' };
        }
      }
      if (!existing.exited && !existing.closing) {
        await closeSessionAndWait(existing);
      }
    }
    if (signal?.aborted || abortedConvIds.has(resumeId)) {
      return { ok: false, aborted: true, error: 'Stopped by user.' };
    }
    return createSpawnedSession({ botId, model, resumeConversationId: resumeId, cwd, signal });
  })();

  openingByConvId.set(resumeId, openTask);
  try {
    return await openTask;
  } finally {
    if (openingByConvId.get(resumeId) === openTask) {
      openingByConvId.delete(resumeId);
    }
  }
}

export function sendCliTurn(session, promptText, { onStepUpdate = null, onResult = null } = {}) {
  if (!session || session.exited || session.aborted || session.closing) {
    throw new Error('Antigravity CLI session is closed.');
  }
  if (session.busy) {
    session.pendingTurns.push({ promptText, callbacks: { onStepUpdate, onResult } });
    return { queued: true };
  }
  dispatchTurnToWorker(session, promptText, { onStepUpdate, onResult });
  return { queued: false };
}

export function hasActiveCliTurn(conversationId) {
  if (!conversationId) return false;
  const s = sessionsByConvId.get(String(conversationId));
  return Boolean(s && (s.busy || s.pendingTurns.length > 0) && !s.exited && !s.aborted);
}

export function abortCliConversation(conversationId) {
  if (!conversationId) return false;
  const cid = String(conversationId);
  abortedConvIds.add(cid);
  let found = false;
  const targets = new Set();
  const mapped = sessionsByConvId.get(cid);
  if (mapped) targets.add(mapped);
  for (const s of allSessions) {
    if (s.conversationId === cid) targets.add(s);
  }
  sessionsByConvId.delete(cid);
  for (const s of targets) {
    found = true;
    s.aborted = true;
    s.busy = false;
    s.activeTurn = null;
    s.pendingTurns.length = 0;
    clearSessionIdleTimer(s);
    notifyDrainWaiters(s);
    try {
      s.rl?.close();
    } catch {
      // ignore
    }
    killSessionProcess(s, 'SIGINT');
  }
  return found;
}

export function getCliPoolStats() {
  let busyWorkers = 0;
  let idleWorkers = 0;
  for (const s of sessionsByConvId.values()) {
    if (s.exited || s.aborted) continue;
    if (s.busy) busyWorkers++;
    else idleWorkers++;
  }
  return {
    activeWorkers: busyWorkers + idleWorkers,
    busyWorkers,
    idleWorkers,
    maxWorkers: getMaxWorkers()
  };
}

export async function stopAllCliWorkers({ timeoutMs = 2500, failActiveTurns = true } = {}) {
  const sessions = [...allSessions];
  sessionsByConvId.clear();
  for (const s of sessions) {
    if (s.conversationId) abortedConvIds.add(s.conversationId);
  }
  if (!sessions.length) return;

  const waitPromises = sessions.map(
    (s) =>
      new Promise((resolvePromise) => {
        if (s.exited) {
          notifyDrainWaiters(s);
          return resolvePromise();
        }
        const wasBusy = s.busy;
        const turnsToFail = [];
        if (failActiveTurns) {
          if (s.activeTurn) {
            turnsToFail.push({
              callbacks: s.activeTurn,
              steps: [...s.streamSteps],
              libraryItems: [...s.streamLibraryItems]
            });
          }
          while (s.pendingTurns.length > 0) {
            const q = s.pendingTurns.shift();
            turnsToFail.push({ callbacks: q.callbacks, steps: [], libraryItems: [] });
          }
        } else {
          s.pendingTurns.length = 0;
        }
        s.aborted = true;
        s.busy = false;
        s.activeTurn = null;
        s.streamSteps = [];
        s.streamLibraryItems = [];
        clearSessionIdleTimer(s);
        notifyDrainWaiters(s);
        if (turnsToFail.length) {
          failTurnsList(s.conversationId, turnsToFail, 'GravityBot server stopped.');
        }
        const done = () => resolvePromise();
        s.child.once('close', done);
        try {
          if (s.child.stdin && !s.child.stdin.destroyed) s.child.stdin.end();
        } catch {
          // ignore
        }
        try {
          s.child.kill(wasBusy ? 'SIGINT' : 'SIGTERM');
        } catch {
          resolvePromise();
        }
      })
  );

  let timer = null;
  await Promise.race([
    Promise.allSettled(waitPromises),
    new Promise((resolvePromise) => {
      timer = setTimeout(() => {
        for (const s of sessions) {
          if (!s.exited) {
            try {
              s.rl?.close();
            } catch {
              // ignore
            }
            try {
              s.child.kill('SIGKILL');
            } catch {
              // ignore
            }
          }
        }
        resolvePromise();
      }, timeoutMs);
      timer.unref?.();
    })
  ]);
  if (timer) clearTimeout(timer);
}
