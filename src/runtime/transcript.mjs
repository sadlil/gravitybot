// Parses Antigravity conversation transcripts into live activity steps,
// final assistant replies, library references, and surfaced errors.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import {
  cleanReplyText,
  getCandidateBrainDirs,
  parseListPluginAccountsOutput,
  recordObservedPluginAccounts
} from '../core/index.mjs';

const URL_RE = /https?:\/\/[^\s)>"'`\]]+/gi;
const IMAGE_PATH_RE = /(?:file:\/\/)?(\/[^\s"'<>\])]+\.(?:png|jpg|jpeg|webp|gif|svg))/gi;
const AUTH_HOST_RE =
  /(?:^|\.)(?:accounts\.google\.com|myaccount\.google\.com|login\.microsoftonline\.com|appleid\.apple\.com|okta\.com|auth0\.com)(?:$|:|\/)|\b(?:login|signin|sign-in|sso|oauth|auth)\./i;
const PAYMENT_HOST_RE =
  /(?:^|\.)(?:stripe\.com|paypal\.com|adyen\.com|braintreegateway\.com|pay\.google\.com)(?:$|:|\/)|\b(?:checkout|billing|pay)\./i;
const SUBAGENT_ID_IN_GENERIC_RE =
  /"conversationId"\s*:\s*"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"/i;
const BG_TASK_ID_IN_GENERIC_RE = /background task with task id:\s*([^\s\r\n]+)/i;
const MSG_SENDER_RE = /\[Message\]\s+timestamp=[^\s]+\s+sender=([^\s]+)/i;
const UUID_ONLY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SUBAGENT_SPAWN_GRACE_MS = 60 * 1000;
const SUBAGENT_DONE_IDLE_MS = 6 * 1000;
const SUBAGENT_DELIVERY_GRACE_MS = 15 * 1000;
const SUBAGENT_RETRY_GRACE_MS = 95 * 1000;
const SUBAGENT_STEP_STALE_MS = 5 * 60 * 1000;
const TASK_INTERIM_RELEASE_MS = 12 * 1000;
const TASK_LOG_IDLE_MS = 10 * 1000;
const TASK_NO_LOG_GRACE_MS = 15 * 1000;
const TASK_MAX_HOLD_MS = 30 * 1000;
const transcriptCache = new Map();
const MAX_TRANSCRIPT_CACHE = 64;

function normalizeExtractedUrl(raw) {
  return String(raw || '')
    .trim()
    .replace(/[.,;:!?)\]]+$/, '');
}

export function parseBrowserHostFacts(rawContent) {
  const text = String(rawContent || '');
  if (!text.includes('BROWSER_HOST_FACTS')) return null;

  const visitedOrigins = [];
  const blockedOrigins = [];
  let screenshotPath = null;
  const paymentRequired = /\bPAYMENT_REQUIRED\b/i.test(text);

  const addUnique = (arr, val) => {
    const clean = normalizeExtractedUrl(val);
    if (clean && !arr.includes(clean)) arr.push(clean);
  };

  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    if (/screenshot/i.test(trimmed)) {
      const shotMatch = /(?:file:\/\/)?(\/[^\s"'<>\])]+\.(?:png|jpg|jpeg|webp|gif|svg))/i.exec(trimmed);
      if (shotMatch) screenshotPath = shotMatch[1];
    }

    const isBlockedLine = /(?:^|[\s_.-])(?:blocked|declined|denied|payment_required|protected)(?:$|[\s_.:=-])/i.test(
      trimmed
    );
    const isVisitedLine =
      !isBlockedLine && /(?:^|[\s_.-])(?:visited|step[-_ ]end|origins?|tabs?|navigated)(?:$|[\s_.:=-])/i.test(trimmed);

    const urlsInLine = [...trimmed.matchAll(URL_RE)].map((m) => normalizeExtractedUrl(m[0]));
    if (isBlockedLine) {
      if (urlsInLine.length) {
        urlsInLine.forEach((u) => addUnique(blockedOrigins, u));
      } else {
        for (const hostMatch of trimmed.matchAll(/\b([a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[^\s,;\])"']*)?)/gi)) {
          const cand = hostMatch[1];
          if (!/\.(?:png|jpg|jpeg|webp|gif|svg|jsonl?)$/i.test(cand)) {
            addUnique(blockedOrigins, cand);
          }
        }
      }
    } else if (isVisitedLine) {
      urlsInLine.forEach((u) => addUnique(visitedOrigins, u));
    }
  }

  if (!screenshotPath) {
    const anyShot = IMAGE_PATH_RE.exec(text);
    IMAGE_PATH_RE.lastIndex = 0;
    if (anyShot) screenshotPath = anyShot[1];
  }

  if (visitedOrigins.length === 0 && blockedOrigins.length === 0) {
    for (const m of text.matchAll(URL_RE)) {
      const u = normalizeExtractedUrl(m[0]);
      if (AUTH_HOST_RE.test(u) || PAYMENT_HOST_RE.test(u)) addUnique(blockedOrigins, u);
      else addUnique(visitedOrigins, u);
    }
  }

  return {
    visitedOrigins,
    blockedOrigins,
    screenshotPath,
    currentUrl: visitedOrigins.at(-1) || blockedOrigins.at(-1) || null,
    paymentRequired
  };
}

function unwrapQuotedString(v) {
  if (typeof v !== 'string') return '';
  const trimmed = v.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed === 'string') return parsed;
    } catch {
      // keep raw
    }
  }
  return trimmed;
}

export function summarizeToolCall(tc, index, idPrefix = 'tc') {
  const name = String(tc?.name || 'tool');
  const args = tc?.args || {};
  const id = `${idPrefix}_${index}`;

  if (name === 'run_command') {
    const summary = unwrapQuotedString(args.toolSummary);
    const cmd = unwrapQuotedString(args.CommandLine || args.command);
    const shortCmd = cmd.split(/\r?\n/)[0].slice(0, 90);
    return {
      id,
      kind: 'command',
      label: summary || `Ran \`${shortCmd || 'command'}\``,
      detail: shortCmd
    };
  }
  if (name === 'read_file' || name === 'view_file') {
    const path = unwrapQuotedString(args.AbsolutePath || args.Path || args.path);
    return { id, kind: 'file', label: `Read ${basename(path) || 'file'}`, detail: path };
  }
  if (
    name === 'write_file' ||
    name === 'edit_file' ||
    name === 'write_to_file' ||
    name === 'replace_file_content' ||
    name === 'multi_replace_file_content' ||
    name === 'sed_file' ||
    name === 'notebook_edit'
  ) {
    const path = unwrapQuotedString(args.TargetFile || args.NotebookPath || args.Path || args.path);
    const verb = name === 'write_file' || name === 'write_to_file' ? 'Created' : 'Edited';
    return {
      id,
      kind: 'file',
      label: `${verb} ${basename(path) || 'file'}`,
      detail: path,
      libraryFile: path ? { kind: 'file', title: basename(path), path } : null
    };
  }
  if (name === 'search_web') {
    const q = unwrapQuotedString(args.query);
    return { id, kind: 'search', label: `Searched: ${q.slice(0, 72)}`, detail: q };
  }
  if (name === 'browser_subagent' || name === 'open_browser_url') {
    const rawUrl = unwrapQuotedString(args.Url || args.url || '');
    const task = unwrapQuotedString(args.Task || args.task || args.TaskName || '');
    const url = normalizeExtractedUrl(rawUrl || URL_RE.exec(task)?.[0] || '');
    URL_RE.lastIndex = 0;
    return {
      id,
      kind: 'browser',
      label: url ? `Browser: ${url.slice(0, 64)}` : task ? `Browser: ${task.slice(0, 48)}` : 'Used browser',
      detail: url || task || 'browser',
      browserUrl: url || null
    };
  }
  if (name === 'invoke_subagent') {
    const typeName = unwrapQuotedString(args.TypeName || args.typeName);
    const role = unwrapQuotedString(args.Role || args.TypeName);
    const promptText = unwrapQuotedString(args.Prompt || args.prompt);
    if (typeName.toLowerCase() === 'browser') {
      const firstUrl = URL_RE.exec(promptText)?.[0] || '';
      URL_RE.lastIndex = 0;
      return {
        id,
        kind: 'browser',
        label: role ? `Browser: ${role}` : 'Used browser',
        detail: normalizeExtractedUrl(firstUrl) || role || 'browser',
        browserUrl: normalizeExtractedUrl(firstUrl) || null
      };
    }
    return { id, kind: 'tool', label: `Asked ${role || 'helper'}`, detail: role };
  }
  if (name === 'send_message') {
    return { id, kind: 'message', label: 'Followed up with helper', detail: name };
  }
  if (name === 'run_workflow') {
    const desc = unwrapQuotedString(args.Description || args.description);
    return {
      id,
      kind: 'tool',
      label: desc ? `Workflow: ${desc.slice(0, 64)}` : 'Ran workflow',
      detail: desc || name
    };
  }
  if (name === 'call_mcp_tool' || name.startsWith('mcp_')) {
    const toolName =
      name === 'call_mcp_tool'
        ? unwrapQuotedString(args.ToolName || args.toolName)
        : name.replace(/^mcp_+(?:gravitybot_+gravitybot_mcp|gravitybot_mcp|[^_]+)_+/, '');
    if (toolName === 'bot_send_message') return { id, kind: 'message', label: 'Messaged a teammate', detail: toolName };
    if (toolName === 'bot_memory_add' || toolName === 'shared_memory_upsert')
      return { id, kind: 'memory', label: 'Saved to memory', detail: toolName };
    if (toolName === 'bot_skill_save') return { id, kind: 'tool', label: 'Saved a skill', detail: toolName };
    if (toolName === 'bot_routine_upsert') return { id, kind: 'tool', label: 'Updated a schedule', detail: toolName };
    if (toolName === 'bot_section_upsert') return { id, kind: 'tool', label: 'Organized section', detail: toolName };
    if (toolName === 'bot_computer_exec') {
      const subArgs =
        name === 'call_mcp_tool' && args.Arguments && typeof args.Arguments === 'object' ? args.Arguments : args;
      const cmd = unwrapQuotedString(String(subArgs.command || ''));
      const shortCmd = cmd.split(/\r?\n/)[0].slice(0, 90);
      return {
        id,
        kind: 'command',
        label: shortCmd ? `Ran \`${shortCmd}\`` : 'Ran shell command',
        detail: shortCmd || toolName
      };
    }
    if (toolName === 'bot_browser') {
      const subArgs =
        name === 'call_mcp_tool' && args.Arguments && typeof args.Arguments === 'object' ? args.Arguments : args;
      const bAct = unwrapQuotedString(String(subArgs.action || 'snapshot')).toLowerCase();
      const bUrl = unwrapQuotedString(String(subArgs.url || ''));
      const bText = unwrapQuotedString(String(subArgs.text || ''));
      const label =
        bAct === 'open'
          ? `Opened ${bUrl.slice(0, 64) || 'page'}`
          : bAct === 'click' || bAct === 'dblclick'
            ? `Clicked on page${subArgs.ref ? ` (ref #${subArgs.ref})` : ''}`
            : bAct === 'type'
              ? `Typed "${bText.slice(0, 28)}"`
              : bAct === 'scroll'
                ? `Scrolled ${subArgs.direction || 'down'}`
                : 'Checked browser page';
      return {
        id,
        kind: 'browser',
        label,
        detail: bUrl || bAct,
        browserUrl: bUrl.startsWith('http') ? bUrl : null
      };
    }
    return { id, kind: 'tool', label: `Used ${toolName || 'tool'}`, detail: toolName };
  }
  return { id, kind: 'tool', label: `Used ${name}`, detail: name };
}

export function extractLinksFromText(text, conversationId = null) {
  const seen = new Set();
  const out = [];
  for (const m of String(text || '').matchAll(URL_RE)) {
    const url = m[0].replace(/[.,;:!?]+$/, '');
    if (url.includes('vertexaisearch.cloud.google.com/grounding-api-redirect')) continue;
    if (seen.has(url)) continue;
    seen.add(url);
    let title = url;
    try {
      const u = new URL(url);
      title = `${u.hostname}${u.pathname === '/' ? '' : u.pathname}`.slice(0, 80);
    } catch {
      // keep raw
    }
    out.push({ kind: 'link', title, url, conversationId });
  }
  return out;
}

export function getTranscriptPath(conversationId, { explicitPath = null, preferFull = false } = {}) {
  if (explicitPath && existsSync(explicitPath)) {
    if (!preferFull) return explicitPath;
    const siblingFull = join(dirname(explicitPath), 'transcript_full.jsonl');
    return existsSync(siblingFull) ? siblingFull : explicitPath;
  }
  if (!conversationId) return null;
  for (const brainDir of getCandidateBrainDirs()) {
    const logsDir = join(brainDir, conversationId, '.system_generated', 'logs');
    const compact = join(logsDir, 'transcript.jsonl');
    const full = join(logsDir, 'transcript_full.jsonl');
    if (preferFull) {
      if (existsSync(full)) return full;
      if (existsSync(compact)) return compact;
    } else {
      if (existsSync(compact)) return compact;
      if (existsSync(full)) return full;
    }
  }
  return null;
}

function loadFullStepsByIndex(compactFilePath) {
  if (!compactFilePath || compactFilePath.endsWith('transcript_full.jsonl')) return null;
  const fullPath = join(dirname(compactFilePath), 'transcript_full.jsonl');
  if (!existsSync(fullPath)) return null;
  const byIdx = new Map();
  try {
    for (const line of readFileSync(fullPath, 'utf-8').split(/\r?\n/)) {
      if (!line) continue;
      try {
        const parsed = JSON.parse(line);
        if (parsed?.step_index !== undefined) byIdx.set(Number(parsed.step_index), parsed);
      } catch {
        // skip malformed line
      }
    }
  } catch {
    return null;
  }
  return byIdx;
}

function inspectSubagentState(subId, parentConversationId, parentMtimeMs, nowMs = Date.now(), stoppedSubagents = null) {
  const lowerSubId = String(subId || '').toLowerCase();
  const hasStoppedHook = Boolean(lowerSubId && stoppedSubagents?.[lowerSubId]);
  const subFile = getTranscriptPath(subId, { preferFull: false });
  if (!subFile) {
    if (hasStoppedHook) return { active: false, silentReply: null };
    return {
      active: !parentMtimeMs || Math.max(0, nowMs - parentMtimeMs) < SUBAGENT_SPAWN_GRACE_MS,
      silentReply: null
    };
  }

  let st;
  try {
    st = statSync(subFile);
  } catch {
    return { active: false, silentReply: null };
  }

  const idleMs = Math.max(0, nowMs - st.mtimeMs);
  if (!hasStoppedHook && idleMs < SUBAGENT_DONE_IDLE_MS) {
    return { active: true, silentReply: null };
  }

  let rawLines;
  try {
    rawLines = readFileSync(subFile, 'utf-8').split(/\r?\n/).filter(Boolean);
  } catch {
    return { active: false, silentReply: null };
  }

  const parentLower = String(parentConversationId || '').toLowerCase();
  let lastStep = null;
  let sentCallback = false;
  let subAwaitingSpawns = 0;
  const subPendingIds = new Set();

  for (const line of rawLines) {
    let step;
    try {
      step = JSON.parse(line);
    } catch {
      continue;
    }
    lastStep = step;

    if (step.type === 'SYSTEM_MESSAGE') {
      subAwaitingSpawns = 0;
      const m = MSG_SENDER_RE.exec(String(step.content || ''));
      if (m) {
        const sender = m[1].toLowerCase();
        if (parentLower && sender === parentLower) {
          sentCallback = false;
        } else {
          subPendingIds.delete(sender);
        }
      }
      continue;
    }

    if (step.type === 'GENERIC' && subAwaitingSpawns > 0) {
      const m = SUBAGENT_ID_IN_GENERIC_RE.exec(String(step.content || ''));
      if (m) {
        subPendingIds.add(m[1].toLowerCase());
        subAwaitingSpawns = Math.max(0, subAwaitingSpawns - 1);
      } else if (step.status === 'ERROR' || step.status === 'INVALID') {
        subAwaitingSpawns = Math.max(0, subAwaitingSpawns - 1);
      }
      continue;
    }

    if (step.source === 'MODEL' && step.type === 'PLANNER_RESPONSE') {
      subAwaitingSpawns = 0;
      const tcs = Array.isArray(step.tool_calls) ? step.tool_calls : [];
      for (const tc of tcs) {
        const tcName = String(tc?.name || '');
        if (tcName === 'invoke_subagent') subAwaitingSpawns++;
        if (tcName === 'send_message') {
          const rec = unwrapQuotedString(tc?.args?.Recipient || tc?.args?.recipient).toLowerCase();
          if (!parentLower || rec === parentLower) sentCallback = true;
        }
      }
    }
  }

  if (sentCallback) {
    return { active: idleMs < SUBAGENT_DELIVERY_GRACE_MS, silentReply: null };
  }

  if (
    lastStep &&
    lastStep.source === 'MODEL' &&
    lastStep.type === 'PLANNER_RESPONSE' &&
    (!Array.isArray(lastStep.tool_calls) || lastStep.tool_calls.length === 0) &&
    (!lastStep.status || lastStep.status === 'DONE') &&
    subAwaitingSpawns === 0 &&
    subPendingIds.size === 0
  ) {
    let finalSubStep = lastStep;
    if (Array.isArray(lastStep.truncated_fields) && lastStep.truncated_fields.includes('content')) {
      const fullMap = loadFullStepsByIndex(subFile);
      const hydrated = fullMap?.get(Number(lastStep.step_index ?? -1));
      if (hydrated) finalSubStep = hydrated;
    }
    return {
      active: false,
      silentReply: cleanReplyText(finalSubStep.content || '') || null
    };
  }

  if (hasStoppedHook) {
    return { active: false, silentReply: null };
  }

  if (lastStep?.type === 'ERROR_MESSAGE') {
    return { active: idleMs < SUBAGENT_RETRY_GRACE_MS, silentReply: null };
  }

  return { active: idleMs < SUBAGENT_STEP_STALE_MS, silentReply: null };
}

function inspectBackgroundTaskState(
  taskId,
  parentConversationId,
  parentMtimeMs,
  nowMs = Date.now(),
  hasInterimReply = false
) {
  const parentIdleMs = parentMtimeMs ? Math.max(0, nowMs - parentMtimeMs) : 0;
  // Once the model already emitted an interim status message and paused, release after a brief window
  // so continuous chat messages are never held behind long-running shell commands; late task wakeups
  // still auto-enroll via continuationSource / isAsyncFollowUp when they finish.
  if (hasInterimReply && parentIdleMs >= TASK_INTERIM_RELEASE_MS) {
    return { active: false };
  }
  if (parentIdleMs >= TASK_MAX_HOLD_MS) {
    return { active: false };
  }

  const raw = String(taskId || '').trim();
  const slug = raw.includes('/') ? raw.split('/').pop() : raw;
  if (slug && parentConversationId) {
    for (const brainDir of getCandidateBrainDirs()) {
      const logPath = join(brainDir, parentConversationId, '.system_generated', 'tasks', `${slug}.log`);
      if (existsSync(logPath)) {
        try {
          const st = statSync(logPath);
          const taskIdleMs = Math.max(0, nowMs - st.mtimeMs);
          if (taskIdleMs >= TASK_LOG_IDLE_MS && parentIdleMs >= TASK_LOG_IDLE_MS) {
            return { active: false };
          }
          return { active: true };
        } catch {
          return { active: false };
        }
      }
    }
  }

  return { active: parentIdleMs < TASK_NO_LOG_GRACE_MS };
}

function isFollowUpTurnStep(step, currentTurn) {
  if (!step) return null;
  if (step.type === 'USER_INPUT') return { split: true, asyncFollowUp: false };
  if (step.type !== 'SYSTEM_MESSAGE') return null;
  const content = String(step.content || '');
  if (!content) return null;
  // Ignore low-priority host telemetry / task cancellation notices
  if (
    content.includes('[BROWSER_HOST_FACTS') ||
    /priority=MESSAGE_PRIORITY_LOW\b/i.test(content) ||
    /Tool execution was canceled/i.test(content)
  ) {
    return null;
  }
  // GravityBot-injected silent subagent callback continues the active turn (or starts an async follow-up after completion)
  if (content.includes('[GravityBot Subagent Callback]')) {
    if (!currentTurn) return { split: true, asyncFollowUp: true };
    return currentTurn.sawFinalStep ? { split: true, asyncFollowUp: true } : null;
  }
  // Antigravity records `agentapi send-message` follow-ups as SYSTEM_MESSAGE with sender=system
  if (/\[Message\]\s+timestamp=[^\s]+\s+sender=system\b/i.test(content)) {
    return { split: true, asyncFollowUp: false };
  }
  // Subagent callback (sender=<uuid>) or background task callback (sender=<uuid>/task-<N>):
  // - While currentTurn is still open (!sawFinalStep), continue the active turn that spawned it.
  // - After currentTurn already finished (sawFinalStep), start an async follow-up turn so late or
  //   multi-wave subagent/task/timer replies still propagate to the Bot chat window.
  if (/\[Message\]\s+timestamp=[^\s]+\s+sender=[0-9a-f]{8}-[0-9a-f]{4}-/i.test(content)) {
    if (!currentTurn) return { split: true, asyncFollowUp: true };
    return currentTurn.sawFinalStep ? { split: true, asyncFollowUp: true } : null;
  }
  // Any other high-priority message that wakes up a conversation after the previous turn already finished
  if (currentTurn?.sawFinalStep && /\[Message\]\s+timestamp=[^\s]+/i.test(content)) {
    return { split: true, asyncFollowUp: true };
  }
  return null;
}

export function parseTranscriptTurns(conversationId, options = {}) {
  const explicitPath = typeof options === 'string' ? options : options?.transcriptPath || null;
  const bypassCache = typeof options === 'object' && Boolean(options?.bypassCache);
  const allowInterimFinalize = typeof options === 'object' && Boolean(options?.allowInterimFinalize);
  const stoppedSubagents = typeof options === 'object' && options?.stoppedSubagents ? options.stoppedSubagents : null;
  const filePath = getTranscriptPath(conversationId, { explicitPath, preferFull: false });
  if (!filePath) return [];

  let cacheKey = '';
  let fileMtimeMs = 0;
  try {
    const st = statSync(filePath);
    fileMtimeMs = st.mtimeMs;
    const fullPath = getTranscriptPath(conversationId, { explicitPath, preferFull: true });
    let fullSig = '';
    if (fullPath && fullPath !== filePath) {
      try {
        const fst = statSync(fullPath);
        fullSig = `:${fst.mtimeMs}:${fst.size}`;
      } catch {
        // full transcript optional
      }
    }
    cacheKey = `${st.mtimeMs}:${st.size}${fullSig}:${allowInterimFinalize ? 1 : 0}`;
    if (!bypassCache) {
      const hit = transcriptCache.get(filePath);
      if (hit && hit.key === cacheKey) {
        const latestCached = hit.turns.at(-1);
        if (latestCached) {
          latestCached.transcriptIdleMs = fileMtimeMs ? Math.max(0, Date.now() - fileMtimeMs) : 0;
        }
        return hit.turns;
      }
    }
  } catch {
    return [];
  }

  let lines;
  try {
    lines = readFileSync(filePath, 'utf-8').split(/\r?\n/).filter(Boolean);
  } catch {
    return [];
  }

  let fullByIdx = null;
  const turns = [];
  let current = null;
  let stepCounter = 0;
  let awaitingSubagentSpawns = 0;
  let awaitingPluginAccounts = 0;
  let pendingNonDaemonTaskCall = false;
  const spawnedSubagentIds = new Set();
  const pendingSubagentIds = new Set();
  const pendingTaskIds = new Set();

  for (const line of lines) {
    let step;
    try {
      step = JSON.parse(line);
    } catch {
      continue;
    }
    const idx = Number(step.step_index ?? 0);
    if (
      Array.isArray(step.truncated_fields) &&
      (step.truncated_fields.includes('content') || step.truncated_fields.includes('tool_calls'))
    ) {
      if (fullByIdx === null) fullByIdx = loadFullStepsByIndex(filePath) || new Map();
      const hydrated = fullByIdx.get(idx);
      if (hydrated) step = hydrated;
    }
    const followUp = isFollowUpTurnStep(step, current);
    if (followUp?.split) {
      if (current) {
        current.hasPendingSubagents = false;
        if (
          !current.sawFinalStep &&
          current.lastModelStepIndex < 0 &&
          current.steps.length === 0 &&
          !current.finalReply &&
          !current.interimReply
        ) {
          current.coalescedIntoTurnIndex = turns.length;
        }
      }
      awaitingSubagentSpawns = 0;
      awaitingPluginAccounts = 0;
      pendingNonDaemonTaskCall = false;
      pendingSubagentIds.clear();
      pendingTaskIds.clear();
      current = {
        turnIndex: turns.length,
        userStepIndex: idx,
        maxStepIndex: idx,
        lastModelStepIndex: -1,
        lastStepType: step.type,
        isAsyncFollowUp: Boolean(followUp.asyncFollowUp),
        isCoalescedEmpty: false,
        coalescedIntoTurnIndex: null,
        startedAt: step.created_at || null,
        finishedAt: null,
        steps: [],
        libraryItems: [],
        usedBrowser: false,
        hasPendingSubagents: false,
        pendingSubagentIds: [],
        pendingTaskIds: [],
        silentSubagentOutputs: [],
        retryingNotice: null,
        computerTelemetry: {
          currentUrl: null,
          screenshotPath: null,
          visitedOrigins: [],
          blockedOrigins: [],
          commands: [],
          takeoverHint: null,
          hubBrowserUnavailable: false
        },
        finalReply: null,
        interimReply: null,
        interimStepIndex: null,
        interimFinishedAt: null,
        sawFinalStep: false,
        finalStepIndex: null,
        lastError: null,
        hadReplyAfterError: false
      };
      turns.push(current);
      stepCounter = 0;
      continue;
    }
    if (!current) continue;
    if (idx > current.maxStepIndex) current.maxStepIndex = idx;
    current.lastStepType = step.type;

    if (step.type === 'GENERIC') {
      const genericContent = String(step.content || '');
      if (awaitingPluginAccounts > 0 && genericContent.includes('Accounts connected for installed plugins:')) {
        awaitingPluginAccounts = Math.max(0, awaitingPluginAccounts - 1);
        try {
          const parsedAccounts = parseListPluginAccountsOutput(genericContent);
          if (parsedAccounts.length) recordObservedPluginAccounts(parsedAccounts);
        } catch {
          // ignore non-critical account cache update errors
        }
      }
      if (awaitingSubagentSpawns > 0) {
        const subMatch = SUBAGENT_ID_IN_GENERIC_RE.exec(genericContent);
        if (subMatch) {
          const subId = subMatch[1].toLowerCase();
          spawnedSubagentIds.add(subId);
          pendingSubagentIds.add(subId);
          awaitingSubagentSpawns = Math.max(0, awaitingSubagentSpawns - 1);
        } else if (step.status === 'ERROR' || step.status === 'INVALID') {
          awaitingSubagentSpawns = Math.max(0, awaitingSubagentSpawns - 1);
        }
      }
      if (pendingNonDaemonTaskCall && step.status === 'RUNNING') {
        const taskMatch = BG_TASK_ID_IN_GENERIC_RE.exec(String(step.content || ''));
        if (taskMatch) {
          pendingTaskIds.add(taskMatch[1].trim().toLowerCase());
        }
      }
    }

    if (step.type === 'SYSTEM_MESSAGE') {
      const sysContent = String(step.content || '');
      if (
        /All your subagents and background tasks have been stopped/i.test(sysContent) ||
        /Tool execution was canceled/i.test(sysContent)
      ) {
        awaitingSubagentSpawns = 0;
        pendingNonDaemonTaskCall = false;
        pendingSubagentIds.clear();
        pendingTaskIds.clear();
      }
      const isLowPriority =
        sysContent.includes('BROWSER_HOST_FACTS') || /priority=MESSAGE_PRIORITY_LOW\b/i.test(sysContent);
      if (!isLowPriority) {
        awaitingSubagentSpawns = 0;
        pendingNonDaemonTaskCall = false;
      }
      const senderMatch = MSG_SENDER_RE.exec(sysContent);
      if (senderMatch) {
        const sender = senderMatch[1].trim().toLowerCase();
        pendingSubagentIds.delete(sender);
        pendingTaskIds.delete(sender);
        if (sysContent.includes('[GravityBot Subagent Callback]')) {
          pendingSubagentIds.clear();
        }
        if (!isLowPriority && (sender !== 'system' || sysContent.includes('[GravityBot Subagent Callback]'))) {
          current.interimReply = null;
          current.interimStepIndex = null;
          current.interimFinishedAt = null;
        }
        if (
          /conversation is not open in any Hub window/i.test(sysContent) ||
          /\bBROWSER_UNAVAILABLE\b/i.test(sysContent)
        ) {
          current.computerTelemetry.hubBrowserUnavailable = true;
        }
      }
    }

    if (step.type === 'SYSTEM_MESSAGE' && String(step.content || '').includes('BROWSER_HOST_FACTS')) {
      const facts = parseBrowserHostFacts(step.content);
      if (facts) {
        current.usedBrowser = true;
        for (const u of facts.visitedOrigins) {
          if (!current.computerTelemetry.visitedOrigins.includes(u)) current.computerTelemetry.visitedOrigins.push(u);
        }
        for (const b of facts.blockedOrigins) {
          if (!current.computerTelemetry.blockedOrigins.includes(b)) current.computerTelemetry.blockedOrigins.push(b);
        }
        if (facts.currentUrl) current.computerTelemetry.currentUrl = facts.currentUrl;
        if (facts.screenshotPath) current.computerTelemetry.screenshotPath = facts.screenshotPath;
        if (facts.paymentRequired) {
          const origin = facts.blockedOrigins.at(-1) || facts.visitedOrigins.at(-1) || '';
          current.computerTelemetry.takeoverHint = {
            kind: 'payment',
            origin,
            url: origin,
            screenshotPath: facts.screenshotPath || current.computerTelemetry.screenshotPath
          };
        } else if (facts.blockedOrigins.some((o) => PAYMENT_HOST_RE.test(o))) {
          const origin = facts.blockedOrigins.find((o) => PAYMENT_HOST_RE.test(o)) || '';
          current.computerTelemetry.takeoverHint = {
            kind: 'payment',
            origin,
            url: origin,
            screenshotPath: facts.screenshotPath || current.computerTelemetry.screenshotPath
          };
        } else if (facts.blockedOrigins.some((o) => AUTH_HOST_RE.test(o))) {
          const origin = facts.blockedOrigins.find((o) => AUTH_HOST_RE.test(o)) || '';
          current.computerTelemetry.takeoverHint = {
            kind: 'signin',
            origin,
            url: origin,
            screenshotPath: facts.screenshotPath || current.computerTelemetry.screenshotPath
          };
        }
      }
      continue;
    }

    if (step.type === 'ERROR_MESSAGE') {
      const errText = String(step.error || step.content || 'Execution error').trim();
      if (errText) {
        current.lastError = errText;
        current.hadReplyAfterError = false;
        if (/\(attempt\s+\d+\)|UNAVAILABLE|503|overloaded|rate.?limit/i.test(errText)) {
          current.retryingNotice = 'Model busy — retrying…';
        }
      }
      continue;
    }

    if (step.source === 'MODEL' && step.type === 'PLANNER_RESPONSE') {
      current.lastModelStepIndex = idx;
      current.retryingNotice = null;
      awaitingSubagentSpawns = 0;
      awaitingPluginAccounts = 0;
      pendingNonDaemonTaskCall = false;
      const toolCalls = Array.isArray(step.tool_calls) ? step.tool_calls : [];
      if (toolCalls.length > 0) {
        current.interimReply = null;
        current.interimStepIndex = null;
        current.interimFinishedAt = null;
        for (const tc of toolCalls) {
          const tcName = String(tc?.name || '');
          if (tcName === 'list_plugin_accounts') {
            awaitingPluginAccounts += 1;
          } else if (tcName === 'invoke_subagent') {
            awaitingSubagentSpawns++;
          } else if (tcName === 'send_message') {
            const recipient = unwrapQuotedString(tc?.args?.Recipient || tc?.args?.recipient).toLowerCase();
            if (recipient && UUID_ONLY_RE.test(recipient) && spawnedSubagentIds.has(recipient)) {
              pendingSubagentIds.add(recipient);
            }
          } else if (tcName === 'manage_subagents') {
            const subAction = unwrapQuotedString(tc?.args?.Action || tc?.args?.action).toLowerCase();
            if (subAction === 'kill_all') {
              pendingSubagentIds.clear();
            } else if (subAction === 'kill' && Array.isArray(tc?.args?.ConversationIds)) {
              for (const cid of tc.args.ConversationIds) {
                pendingSubagentIds.delete(unwrapQuotedString(String(cid)).toLowerCase());
              }
            }
          } else if (tcName === 'run_command' || tcName === 'run_workflow') {
            const isDaemon =
              tc?.args?.IsDaemon === true ||
              unwrapQuotedString(String(tc?.args?.IsDaemon || '')).toLowerCase() === 'true';
            if (!isDaemon) pendingNonDaemonTaskCall = true;
          } else if (tcName === 'manage_task') {
            const taskAction = unwrapQuotedString(tc?.args?.Action || tc?.args?.action).toLowerCase();
            if (taskAction === 'kill') {
              const tid = unwrapQuotedString(tc?.args?.TaskId || tc?.args?.taskId).toLowerCase();
              if (tid) pendingTaskIds.delete(tid);
            }
          }
          const item = summarizeToolCall(tc, ++stepCounter);
          current.steps.push({ id: item.id, kind: item.kind, label: item.label, detail: item.detail });
          if (item.kind === 'browser') {
            current.usedBrowser = true;
            if (item.browserUrl && !current.computerTelemetry.currentUrl) {
              current.computerTelemetry.currentUrl = item.browserUrl;
            }
          } else if (item.kind === 'command' && item.detail) {
            current.computerTelemetry.commands.push({ command: item.detail, summary: item.label });
          }
          if (item.libraryFile) {
            current.libraryItems.push({ ...item.libraryFile, conversationId });
          }
        }
        current.hadReplyAfterError = true;
      } else if ((!step.status || step.status === 'DONE') && typeof step.content === 'string' && step.content.trim()) {
        const cleaned = cleanReplyText(step.content);
        current.hadReplyAfterError = true;
        if (pendingSubagentIds.size > 0 || awaitingSubagentSpawns > 0 || pendingTaskIds.size > 0) {
          if (cleaned) {
            current.interimReply = cleaned;
            current.interimStepIndex = idx;
            current.interimFinishedAt = step.created_at || null;
          }
        } else {
          current.sawFinalStep = true;
          current.finalStepIndex = idx;
          current.finishedAt = step.created_at || null;
          if (cleaned) {
            current.finalReply = cleaned;
            if (current.usedBrowser && !current.computerTelemetry.takeoverHint) {
              const asksHandoff = /\b(?:browser|tab|continue|resume|take over)\b/i.test(cleaned);
              if (asksHandoff && /\b(?:payment|checkout|card details|billing)\b/i.test(cleaned)) {
                current.computerTelemetry.takeoverHint = {
                  kind: 'payment',
                  origin: current.computerTelemetry.currentUrl || '',
                  url: current.computerTelemetry.currentUrl || '',
                  screenshotPath: current.computerTelemetry.screenshotPath
                };
              } else if (asksHandoff && /\b(?:captcha|verify you are human|bot check|turnstile)\b/i.test(cleaned)) {
                current.computerTelemetry.takeoverHint = {
                  kind: 'captcha',
                  origin: current.computerTelemetry.currentUrl || '',
                  url: current.computerTelemetry.currentUrl || '',
                  screenshotPath: current.computerTelemetry.screenshotPath
                };
              } else if (asksHandoff && /\b(?:sign in|log in|two-factor|2fa|mfa|passkey|sso)\b/i.test(cleaned)) {
                current.computerTelemetry.takeoverHint = {
                  kind: 'signin',
                  origin: current.computerTelemetry.currentUrl || '',
                  url: current.computerTelemetry.currentUrl || '',
                  screenshotPath: current.computerTelemetry.screenshotPath
                };
              }
            }
          }
        }
      }
    }
  }

  if (current && !current.sawFinalStep) {
    const activeSubagentIds = [];
    const activeTaskIds = [];
    const silentSubagentOutputs = [];
    const nowMs = Date.now();
    for (const subId of pendingSubagentIds) {
      const status = inspectSubagentState(subId, conversationId, fileMtimeMs, nowMs, stoppedSubagents);
      if (status.active) {
        activeSubagentIds.push(subId);
      } else if (status.silentReply) {
        silentSubagentOutputs.push({ subagentId: subId, reply: status.silentReply });
      }
    }
    for (const taskId of pendingTaskIds) {
      const taskStatus = inspectBackgroundTaskState(
        taskId,
        conversationId,
        fileMtimeMs,
        nowMs,
        Boolean(current.interimReply)
      );
      if (taskStatus.active) {
        activeTaskIds.push(taskId);
      }
    }
    current.pendingSubagentIds = activeSubagentIds;
    current.pendingTaskIds = activeTaskIds;
    current.silentSubagentOutputs = silentSubagentOutputs;
    current.hasPendingSubagents =
      awaitingSubagentSpawns > 0 || activeSubagentIds.length > 0 || activeTaskIds.length > 0;
    current.transcriptIdleMs = fileMtimeMs ? Math.max(0, nowMs - fileMtimeMs) : 0;
  }

  if (allowInterimFinalize && current && !current.sawFinalStep && !current.hasPendingSubagents) {
    const fallbackReply =
      current.silentSubagentOutputs?.length > 0
        ? current.silentSubagentOutputs.map((x) => x.reply).join('\n\n')
        : current.interimReply;
    if (fallbackReply) {
      current.sawFinalStep = true;
      current.finalReply = fallbackReply;
      current.finalStepIndex = current.interimStepIndex ?? current.maxStepIndex;
      current.finishedAt = current.interimFinishedAt || null;
    }
  }

  for (let i = turns.length - 2; i >= 0; i--) {
    const t = turns[i];
    if (typeof t.coalescedIntoTurnIndex === 'number' && !t.sawFinalStep) {
      const next = turns[t.coalescedIntoTurnIndex];
      if (next?.sawFinalStep) {
        t.sawFinalStep = true;
        t.isCoalescedEmpty = true;
        t.finalReply = '';
        t.finalStepIndex = t.maxStepIndex;
        t.finishedAt = next.finishedAt;
      }
    }
  }

  const latestTurn = turns.at(-1);
  const canCache =
    !latestTurn?.hasPendingSubagents &&
    !(latestTurn?.silentSubagentOutputs?.length > 0) &&
    !(latestTurn?.lastError && !latestTurn?.sawFinalStep);
  if (cacheKey && canCache) {
    if (transcriptCache.size >= MAX_TRANSCRIPT_CACHE) {
      const oldestKey = transcriptCache.keys().next().value;
      if (oldestKey) transcriptCache.delete(oldestKey);
    }
    transcriptCache.set(filePath, { key: cacheKey, turns });
  }
  return turns;
}
