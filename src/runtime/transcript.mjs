// Parses Antigravity conversation transcripts into live activity steps,
// final assistant replies, library references, and surfaced errors.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { cleanReplyText, getCandidateBrainDirs } from '../core/index.mjs';

const URL_RE = /https?:\/\/[^\s)>"'`\]]+/gi;
const transcriptCache = new Map();
const MAX_TRANSCRIPT_CACHE = 64;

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
    const role = unwrapQuotedString(args.Role || args.TypeName);
    return { id: `tc_${index}`, kind: 'tool', label: `Asked ${role || 'helper'}`, detail: role };
  }
  if (name === 'call_mcp_tool' || name.startsWith('mcp_')) {
    const toolName = name === 'call_mcp_tool' ? unwrapQuotedString(args.ToolName) : name.replace(/^mcp_[^_]+_/, '');
    if (toolName === 'bot_send_message') return { id: `tc_${index}`, kind: 'message', label: 'Messaged a teammate', detail: toolName };
    if (toolName === 'bot_memory_add' || toolName === 'shared_memory_upsert') return { id: `tc_${index}`, kind: 'memory', label: 'Saved to memory', detail: toolName };
    if (toolName === 'bot_skill_save') return { id: `tc_${index}`, kind: 'tool', label: 'Saved a skill', detail: toolName };
    if (toolName === 'bot_routine_upsert') return { id: `tc_${index}`, kind: 'tool', label: 'Updated a routine', detail: toolName };
    if (toolName === 'bot_section_upsert') return { id: `tc_${index}`, kind: 'tool', label: 'Organized section', detail: toolName };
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
  // Any other high-priority message that wakes up a conversation after the previous turn already finished
  if (currentTurn?.finalReply && /\[Message\]\s+timestamp=[^\s]+/i.test(content)) {
    return true;
  }
  return false;
}

export function parseTranscriptTurns(conversationId, options = {}) {
  const explicitPath = typeof options === 'string' ? options : options?.transcriptPath || null;
  const bypassCache = typeof options === 'object' && Boolean(options?.bypassCache);
  const filePath = getTranscriptPath(conversationId, { explicitPath, preferFull: false });
  if (!filePath) return [];

  let cacheKey = '';
  try {
    const st = statSync(filePath);
    cacheKey = `${st.mtimeMs}:${st.size}`;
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
      current = {
        turnIndex: turns.length,
        userStepIndex: idx,
        maxStepIndex: idx,
        startedAt: step.created_at || null,
        finishedAt: null,
        steps: [],
        libraryItems: [],
        finalReply: null,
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

    if (step.type === 'ERROR_MESSAGE') {
      const errText = String(step.error || step.content || 'Execution error').trim();
      if (errText) {
        current.lastError = errText;
        current.hadReplyAfterError = false;
      }
      continue;
    }

    if (step.source === 'MODEL' && step.type === 'PLANNER_RESPONSE') {
      const toolCalls = Array.isArray(step.tool_calls) ? step.tool_calls : [];
      if (toolCalls.length > 0) {
        for (const tc of toolCalls) {
          const item = summarizeToolCall(tc, ++stepCounter);
          current.steps.push({ id: item.id, kind: item.kind, label: item.label, detail: item.detail });
          if (item.libraryFile) {
            current.libraryItems.push({ ...item.libraryFile, conversationId });
          }
        }
        current.hadReplyAfterError = true;
      } else if ((!step.status || step.status === 'DONE') && typeof step.content === 'string' && step.content.trim()) {
        const cleaned = cleanReplyText(step.content);
        current.sawFinalStep = true;
        current.finalStepIndex = idx;
        current.finishedAt = step.created_at || null;
        current.hadReplyAfterError = true;
        if (cleaned) {
          current.finalReply = cleaned;
          for (const link of extractLinksFromText(cleaned, conversationId)) {
            current.libraryItems.push(link);
          }
        }
      }
    }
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
