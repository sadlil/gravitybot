// Parses Antigravity conversation transcripts into live activity steps,
// final assistant replies, library references, and surfaced errors.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { cleanReplyText, getCandidateBrainDirs } from '../core/index.mjs';

const URL_RE = /https?:\/\/[^\s)>"'`\]]+/gi;
const IMAGE_PATH_RE = /(?:file:\/\/)?(\/[^\s"'<>\]\)]+\.(?:png|jpg|jpeg|webp|gif|svg))/gi;
const AUTH_HOST_RE = /(?:^|\.)(?:accounts\.google\.com|myaccount\.google\.com|login\.microsoftonline\.com|appleid\.apple\.com|okta\.com|auth0\.com)(?:$|:|\/)|\b(?:login|signin|sign-in|sso|oauth|auth)\./i;
const PAYMENT_HOST_RE = /(?:^|\.)(?:stripe\.com|paypal\.com|adyen\.com|braintreegateway\.com|pay\.google\.com)(?:$|:|\/)|\b(?:checkout|billing|pay)\./i;
const transcriptCache = new Map();
const MAX_TRANSCRIPT_CACHE = 64;

function normalizeExtractedUrl(raw) {
  return String(raw || '').trim().replace(/[.,;:!?)\]]+$/, '');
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
      const shotMatch = /(?:file:\/\/)?(\/[^\s"'<>\]\)]+\.(?:png|jpg|jpeg|webp|gif|svg))/i.exec(trimmed);
      if (shotMatch) screenshotPath = shotMatch[1];
    }

    const isBlockedLine = /(?:^|[\s_.-])(?:blocked|declined|denied|payment_required|protected)(?:$|[\s_.:=-])/i.test(trimmed);
    const isVisitedLine = !isBlockedLine && /(?:^|[\s_.-])(?:visited|step[-_ ]end|origins?|tabs?|navigated)(?:$|[\s_.:=-])/i.test(trimmed);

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

function summarizeToolCall(tc, index) {
  const name = String(tc?.name || 'tool');
  const args = tc?.args || {};

  if (name === 'run_command') {
    const summary = unwrapQuotedString(args.toolSummary);
    const cmd = unwrapQuotedString(args.CommandLine || args.command);
    const shortCmd = cmd.split(/\r?\n/)[0].slice(0, 90);
    return {
      id: `tc_${index}`,
      kind: 'command',
      label: summary || `Ran \`${shortCmd || 'command'}\``,
      detail: shortCmd
    };
  }
  if (name === 'read_file') {
    const path = unwrapQuotedString(args.Path || args.path);
    return { id: `tc_${index}`, kind: 'file', label: `Read ${basename(path) || 'file'}`, detail: path };
  }
  if (name === 'write_file' || name === 'edit_file') {
    const path = unwrapQuotedString(args.Path || args.path);
    const verb = name === 'write_file' ? 'Created' : 'Edited';
    return {
      id: `tc_${index}`,
      kind: 'file',
      label: `${verb} ${basename(path) || 'file'}`,
      detail: path,
      libraryFile: path ? { kind: 'file', title: basename(path), path } : null
    };
  }
  if (name === 'search_web') {
    const q = unwrapQuotedString(args.query);
    return { id: `tc_${index}`, kind: 'search', label: `Searched: ${q.slice(0, 72)}`, detail: q };
  }
  if (name === 'invoke_subagent') {
    const typeName = unwrapQuotedString(args.TypeName || args.typeName);
    const role = unwrapQuotedString(args.Role || args.TypeName);
    const promptText = unwrapQuotedString(args.Prompt || args.prompt);
    if (typeName.toLowerCase() === 'browser') {
      const firstUrl = URL_RE.exec(promptText)?.[0] || '';
      URL_RE.lastIndex = 0;
      return {
        id: `tc_${index}`,
        kind: 'browser',
        label: role ? `Browser: ${role}` : 'Used browser',
        detail: normalizeExtractedUrl(firstUrl) || role || 'browser',
        browserUrl: normalizeExtractedUrl(firstUrl) || null
      };
    }
    return { id: `tc_${index}`, kind: 'tool', label: `Asked ${role || 'helper'}`, detail: role };
  }
  if (name === 'call_mcp_tool' || name.startsWith('mcp_')) {
    const toolName = name === 'call_mcp_tool' ? unwrapQuotedString(args.ToolName) : name.replace(/^mcp_[^_]+_/, '');
    if (toolName === 'bot_send_message') return { id: `tc_${index}`, kind: 'message', label: 'Messaged a teammate', detail: toolName };
    if (toolName === 'bot_memory_add' || toolName === 'shared_memory_upsert') return { id: `tc_${index}`, kind: 'memory', label: 'Saved to memory', detail: toolName };
    if (toolName === 'bot_skill_save') return { id: `tc_${index}`, kind: 'tool', label: 'Saved a skill', detail: toolName };
    if (toolName === 'bot_routine_upsert') return { id: `tc_${index}`, kind: 'tool', label: 'Updated a routine', detail: toolName };
    if (toolName === 'bot_section_upsert') return { id: `tc_${index}`, kind: 'tool', label: 'Organized section', detail: toolName };
    if (toolName === 'bot_browser') {
      const subArgs = name === 'call_mcp_tool' && args.Arguments && typeof args.Arguments === 'object' ? args.Arguments : args;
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
        id: `tc_${index}`,
        kind: 'browser',
        label,
        detail: bUrl || bAct,
        browserUrl: bUrl.startsWith('http') ? bUrl : null
      };
    }
    return { id: `tc_${index}`, kind: 'tool', label: `Used ${toolName || 'tool'}`, detail: toolName };
  }
  return { id: `tc_${index}`, kind: 'tool', label: `Used ${name}`, detail: name };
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

function isFollowUpTurnStep(step, currentTurn) {
  if (!step) return false;
  if (step.type === 'USER_INPUT') return true;
  if (step.type !== 'SYSTEM_MESSAGE') return false;
  const content = String(step.content || '');
  if (!content) return false;
  // Ignore low-priority host telemetry / task cancellation notices
  if (
    content.includes('[BROWSER_HOST_FACTS') ||
    /priority=MESSAGE_PRIORITY_LOW\b/i.test(content) ||
    /Tool execution was canceled/i.test(content)
  ) {
    return false;
  }
  // Antigravity records `agentapi send-message` follow-ups as SYSTEM_MESSAGE with sender=system
  if (/\[Message\]\s+timestamp=[^\s]+\s+sender=system\b/i.test(content)) {
    return true;
  }
  // Subagent callback messages (sender=<uuid>) always continue the active turn that spawned the subagent
  if (/\[Message\]\s+timestamp=[^\s]+\s+sender=[0-9a-f]{8}-[0-9a-f]{4}-/i.test(content)) {
    return false;
  }
  // Any other high-priority message that wakes up a conversation after the previous turn already finished
  if (currentTurn?.finalReply && /\[Message\]\s+timestamp=[^\s]+/i.test(content)) {
    return true;
  }
  return false;
}

export function parseTranscriptTurns(conversationId, options = {}) {
  const explicitPath = typeof options === 'string' ? options : options?.transcriptPath || null;
  const bypassCache = typeof options === 'object' && Boolean(options?.bypassCache);
  const allowInterimFinalize = typeof options === 'object' && Boolean(options?.allowInterimFinalize);
  const filePath = getTranscriptPath(conversationId, { explicitPath, preferFull: false });
  if (!filePath) return [];

  let cacheKey = '';
  try {
    const st = statSync(filePath);
    cacheKey = `${st.mtimeMs}:${st.size}:${allowInterimFinalize ? 1 : 0}`;
    if (!bypassCache) {
      const hit = transcriptCache.get(filePath);
      if (hit && hit.key === cacheKey) return hit.turns;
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
  const pendingSubagentIds = new Set();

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
    if (isFollowUpTurnStep(step, current)) {
      if (current) current.hasPendingSubagents = pendingSubagentIds.size > 0;
      awaitingSubagentSpawns = 0;
      pendingSubagentIds.clear();
      current = {
        turnIndex: turns.length,
        userStepIndex: idx,
        maxStepIndex: idx,
        startedAt: step.created_at || null,
        finishedAt: null,
        steps: [],
        libraryItems: [],
        usedBrowser: false,
        hasPendingSubagents: false,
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

    if (step.type === 'GENERIC' && awaitingSubagentSpawns > 0) {
      const subMatch = /"conversationId"\s*:\s*"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"/i.exec(
        String(step.content || '')
      );
      if (subMatch) {
        pendingSubagentIds.add(subMatch[1].toLowerCase());
        awaitingSubagentSpawns = Math.max(0, awaitingSubagentSpawns - 1);
      } else if (step.status === 'ERROR' || step.status === 'INVALID') {
        awaitingSubagentSpawns = Math.max(0, awaitingSubagentSpawns - 1);
      }
    }

    if (step.type === 'SYSTEM_MESSAGE') {
      awaitingSubagentSpawns = 0;
      const sysContent = String(step.content || '');
      const senderMatch = /\[Message\]\s+timestamp=[^\s]+\s+sender=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/i.exec(
        sysContent
      );
      if (senderMatch) {
        pendingSubagentIds.delete(senderMatch[1].toLowerCase());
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
      }
      continue;
    }

    if (step.source === 'MODEL' && step.type === 'PLANNER_RESPONSE') {
      awaitingSubagentSpawns = 0;
      const toolCalls = Array.isArray(step.tool_calls) ? step.tool_calls : [];
      if (toolCalls.length > 0) {
        for (const tc of toolCalls) {
          if (String(tc?.name || '') === 'invoke_subagent') {
            awaitingSubagentSpawns++;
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
            if (/\.(?:png|jpg|jpeg|webp|svg)$/i.test(item.libraryFile.path || '') && !current.computerTelemetry.screenshotPath) {
              current.computerTelemetry.screenshotPath = item.libraryFile.path;
            }
          }
        }
        current.hadReplyAfterError = true;
      } else if ((!step.status || step.status === 'DONE') && typeof step.content === 'string' && step.content.trim()) {
        const cleaned = cleanReplyText(step.content);
        current.hadReplyAfterError = true;
        if (pendingSubagentIds.size > 0 || awaitingSubagentSpawns > 0) {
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
            for (const link of extractLinksFromText(cleaned, conversationId)) {
              current.libraryItems.push(link);
            }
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

  if (current) {
    current.hasPendingSubagents = pendingSubagentIds.size > 0;
  }

  if (allowInterimFinalize && current && !current.sawFinalStep && current.interimReply && !current.hasPendingSubagents) {
    current.sawFinalStep = true;
    current.finalReply = current.interimReply;
    current.finalStepIndex = current.interimStepIndex;
    current.finishedAt = current.interimFinishedAt;
  }

  if (cacheKey) {
    if (transcriptCache.size >= MAX_TRANSCRIPT_CACHE) {
      const oldestKey = transcriptCache.keys().next().value;
      if (oldestKey) transcriptCache.delete(oldestKey);
    }
    transcriptCache.set(filePath, { key: cacheKey, turns });
  }
  return turns;
}
