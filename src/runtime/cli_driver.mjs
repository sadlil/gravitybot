// Antigravity CLI (`agy`) streaming worker driver for standalone Server Mode.
// Manages persistent `agy --input-format stream-json --output-format stream-json`
// subprocesses so GravityBot runs without the Antigravity Desktop App.

import { execFile, execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { resolvePluginInstallDir } from '../core/installer.mjs';
import { getAgentsDir, getBotComputerDir, getDataDir, resolveAgyBinary } from '../core/paths.mjs';
import { summarizeToolCall } from './transcript.mjs';

const PROBE_CACHE_TTL_MS = 60_000;
const MAX_STDERR_CHARS = 4096;
const SAFE_MODEL_RE = /^[a-z0-9][a-z0-9._-]{0,127}$/i;
const SAFE_AGENT_RE = /^[a-z0-9][a-z0-9_-]{0,127}$/i;
const SAFE_CONV_ID_RE = /^[a-z0-9][a-z0-9_-]{0,127}$/i;
const VALID_CLI_MODES = new Set(['auto', 'accept-edits', 'default']);

const sessionsByConvId = new Map();
let probeCache = { binary: '', at: 0, result: null };
let probeRefreshInFlight = false;

export { resolveAgyBinary };

export function resetCliProbeCache() {
  probeCache = { binary: '', at: 0, result: null };
  probeRefreshInFlight = false;
}

function parseProbeError(binary, err) {
  const code = err?.code;
  const rawMsg = String(err?.stderr || err?.message || 'Antigravity CLI not available').trim();
  const msg =
    code === 'ENOENT' ? `Could not find Antigravity CLI ('${binary}').` : rawMsg.split(/\r?\n/)[0].slice(0, 180);
  return { available: false, version: '', binary, error: msg };
}

function refreshAgyProbeAsync(binary) {
  if (probeRefreshInFlight) return;
  probeRefreshInFlight = true;
  execFile(binary, ['--version'], { encoding: 'utf-8', timeout: 5000 }, (err, stdout) => {
    probeRefreshInFlight = false;
    const now = Date.now();
    if (err) {
      probeCache = { binary, at: now, result: parseProbeError(binary, err) };
      return;
    }
    const version = String(stdout || '')
      .trim()
      .split(/\r?\n/)[0]
      .trim();
    probeCache = { binary, at: now, result: { available: true, version: version || 'unknown', binary, error: null } };
  });
}

export function probeAgyCli({ force = false } = {}) {
  const binary = resolveAgyBinary();
  const now = Date.now();
  if (!force && probeCache.result && probeCache.binary === binary) {
    if (now - probeCache.at >= PROBE_CACHE_TTL_MS) {
      refreshAgyProbeAsync(binary);
    }
    return probeCache.result;
  }
  try {
    const out = execFileSync(binary, ['--version'], {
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
  if (/authentication required|not authenticated|sign in required|please log in/i.test(combined)) {
    return "Antigravity CLI is not signed in — run 'agy' (or 'agy acp --login') once, or set GEMINI_API_KEY.";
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
  const params = info.parameters && typeof info.parameters === 'object' ? info.parameters : {};
  const stepKey = stepUpdate.step_index !== undefined ? stepUpdate.step_index : index;
  return summarizeToolCall({ name: toolName, args: params }, stepKey, 'cli_tc');
}

function clearSessionIdleTimer(session) {
  if (session?.idleTimer) {
    clearTimeout(session.idleTimer);
    session.idleTimer = null;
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
    session.rl?.close();
  } catch {
    // ignore
  }
  try {
    if (session.child.stdin && !session.child.stdin.destroyed) {
      session.child.stdin.end();
    }
  } catch {
    // ignore
  }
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
  for (const item of turnsToFail) {
    if (item.callbacks?.onResult) {
      Promise.resolve(
        item.callbacks.onResult(session.conversationId, {
          status: 'ERROR',
          response: '',
          error: errMsg,
          usage: null,
          streamSteps: item.steps,
          libraryItems: item.libraryItems
        })
      ).catch(() => {});
    }
  }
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

function createSpawnedSession({ botId, model, resumeConversationId = null, cwd = null }) {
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
      conversationId: resumeConversationId || null,
      pid: child.pid || null,
      busy: false,
      exited: false,
      aborted: false,
      closing: false,
      stderrTail: '',
      lastUsedAt: Date.now(),
      idleTimer: null,
      streamSteps: [],
      streamLibraryItems: [],
      activeTurn: null,
      pendingTurns: []
    };

    let initSettled = false;
    const settleInit = (result) => {
      if (initSettled) return;
      initSettled = true;
      clearTimeout(initTimer);
      resolvePromise(result);
    };

    const initTimer = setTimeout(() => {
      session.aborted = true;
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
      settleInit({ ok: false, error: 'Timed out waiting for Antigravity CLI to initialize.' });
    }, getInitTimeoutMs());
    initTimer.unref?.();

    child.stderr?.on('data', (chunk) => {
      session.stderrTail = (session.stderrTail + String(chunk || '')).slice(-MAX_STDERR_CHARS);
    });

    child.stdin?.on('error', () => {
      // handled by close/exit handlers
    });

    const rl = createInterface({ input: child.stdout, crlfDelay: Infinity });
    session.rl = rl;

    rl.on('line', (line) => {
      const trimmed = String(line || '').trim();
      if (!trimmed) return;
      let msg;
      try {
        msg = JSON.parse(trimmed);
      } catch {
        return;
      }

      if (msg.event === 'init') {
        const convId = String(msg.conversation_id || resumeConversationId || '').trim();
        if (!convId || !SAFE_CONV_ID_RE.test(convId)) {
          session.aborted = true;
          try {
            child.kill('SIGTERM');
          } catch {
            // ignore
          }
          settleInit({ ok: false, error: 'Antigravity CLI did not return a valid conversation ID.' });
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
          scheduleIdleClose(session);
        }
      }
    });

    child.on('error', (err) => {
      session.exited = true;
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
        settleInit({ ok: false, error: errMsg });
        return;
      }
      if (!session.aborted && (session.busy || session.pendingTurns.length > 0)) {
        failAllSessionTurns(session, errMsg);
      }
    });

    child.on('close', (code) => {
      session.exited = true;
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
        const errMsg = formatCliError('', code ? 'ERROR' : '', session.stderrTail);
        settleInit({ ok: false, error: errMsg });
        return;
      }
      if (!session.aborted && (session.busy || session.pendingTurns.length > 0)) {
        const errMsg = formatCliError('', 'ERROR', session.stderrTail);
        failAllSessionTurns(session, errMsg);
      }
    });
  });
}

export async function openCliSession({ botId, model, resumeConversationId = null, cwd = null } = {}) {
  const resumeId = resumeConversationId ? String(resumeConversationId).trim() : null;
  if (resumeId && !SAFE_CONV_ID_RE.test(resumeId)) {
    return { ok: false, error: 'Invalid conversation ID.' };
  }
  if (resumeId && sessionsByConvId.has(resumeId)) {
    const existing = sessionsByConvId.get(resumeId);
    if (existing && !existing.exited && !existing.aborted && !existing.closing) {
      if (!model || existing.model === model) {
        clearSessionIdleTimer(existing);
        existing.lastUsedAt = Date.now();
        return { ok: true, conversationId: resumeId, session: existing, reusedWorker: true };
      }
      if (!existing.busy) {
        closeSessionGracefully(existing);
      }
    }
  }
  return createSpawnedSession({ botId, model, resumeConversationId: resumeId, cwd });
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
  const s = sessionsByConvId.get(String(conversationId));
  if (!s) return false;
  s.aborted = true;
  s.busy = false;
  s.activeTurn = null;
  s.pendingTurns.length = 0;
  clearSessionIdleTimer(s);
  sessionsByConvId.delete(String(conversationId));
  try {
    s.rl?.close();
  } catch {
    // ignore
  }
  try {
    if (!s.exited) {
      s.child.kill('SIGINT');
      const killTimer = setTimeout(() => {
        if (!s.exited) {
          try {
            s.child.kill('SIGTERM');
          } catch {
            // ignore
          }
        }
      }, 1500);
      killTimer.unref?.();
    }
  } catch {
    // ignore
  }
  return true;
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
    idleWorkers
  };
}

export async function stopAllCliWorkers({ timeoutMs = 2500 } = {}) {
  const sessions = [...sessionsByConvId.values()];
  sessionsByConvId.clear();
  if (!sessions.length) return;

  const waitPromises = sessions.map(
    (s) =>
      new Promise((resolvePromise) => {
        if (s.exited) return resolvePromise();
        const wasBusy = s.busy;
        s.aborted = true;
        s.busy = false;
        s.activeTurn = null;
        s.pendingTurns.length = 0;
        clearSessionIdleTimer(s);
        const done = () => resolvePromise();
        s.child.once('close', done);
        try {
          s.rl?.close();
        } catch {
          // ignore
        }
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
