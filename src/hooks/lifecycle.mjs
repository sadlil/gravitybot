// Antigravity lifecycle hook implementation (SessionStart, PreInvocation, PreToolUse, Stop).

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  bindConversationToBot,
  buildBotRunPrompt,
  buildPersonaDeltaPrompt,
  buildVolatileUpdatePrompt,
  computePromptDigests,
  findBot,
  findGroup,
  getCandidateBrainDirs,
  loadState,
  mutateState,
  nowIso,
  RE_ANCHOR_AFTER_TURNS,
  recordAuditEvent,
  resolveTimezone
} from '../store/index.mjs';
import { createApprovalCard, evaluateToolCall, waitForApprovalSync } from '../approvals/index.mjs';
import { cleanupBotBrowserSession, trackBrowserCleanup } from '../computer/browser_engine.mjs';
import { syncConversationTranscript } from '../runtime/executor.mjs';

function isSubagentTranscript(transcriptPath) {
  if (!transcriptPath || !existsSync(transcriptPath)) return false;
  try {
    const firstLine = readFileSync(transcriptPath, 'utf-8').split(/\r?\n/).find(Boolean);
    if (!firstLine) return false;
    const step0 = JSON.parse(firstLine);
    return (
      step0?.type === 'SYSTEM_MESSAGE' &&
      /\[Message\]\s+timestamp=[^\s]+\s+sender=[0-9a-f]{8}-[0-9a-f]{4}-/i.test(String(step0.content || ''))
    );
  } catch {
    return false;
  }
}

function findParentConversationForSubagent(convId, state) {
  if (!convId) return null;
  const lower = String(convId).trim().toLowerCase();
  const brainDirs = getCandidateBrainDirs();
  for (const parentConvId of Object.keys(state.conversationBindings || {})) {
    if (!parentConvId || parentConvId.startsWith('dry_')) continue;
    for (const root of brainDirs) {
      if (
        existsSync(join(root, parentConvId, '.system_generated', 'subagents', `${lower}.json`)) ||
        existsSync(join(root, parentConvId, '.system_generated', 'subagents', `${convId}.json`))
      ) {
        return parentConvId;
      }
    }
  }
  return null;
}

function isChildSubagentInvocation({ convId, lastInput, transcriptPath, payload, state }) {
  if (payload?.parentConversationId || Number(payload?.nestingDepth) > 0) return true;
  if (/\[Message\]\s+timestamp=[^\s]+\s+sender=[0-9a-f]{8}-[0-9a-f]{4}-/i.test(String(lastInput || ''))) {
    return true;
  }
  if (isSubagentTranscript(transcriptPath)) return true;
  if (convId && findParentConversationForSubagent(convId, state)) return true;
  return false;
}

function detectMentionedBot(state, text, { allowAtMention = true } = {}) {
  if (!text || typeof text !== 'string') return null;
  const tag = /\[GravityBot Active Identity:\s*([^(\]]+)/i.exec(text);
  if (tag) {
    const tagged = findBot(state, tag[1].trim());
    if (tagged) return tagged;
  }
  if (!allowAtMention) return null;
  const lower = text.toLowerCase();
  for (const bot of state.bots || []) {
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`@${esc(bot.id)}\\b`, 'i').test(lower) || new RegExp(`@${esc(bot.name)}\\b`, 'i').test(lower)) {
      return bot;
    }
  }
  return null;
}

function handleSessionStartOrPreInvocation(eventType, payload) {
  const state = loadState();
  const convId = payload.conversationId || '';
  const lastInput = payload.lastUserInput || '';
  const transcriptPath =
    typeof payload.transcriptPath === 'string' && payload.transcriptPath.trim() ? payload.transcriptPath.trim() : null;

  const isExistingBinding = Boolean(convId && state.conversationBindings?.[convId]);
  if (!isExistingBinding && isChildSubagentInvocation({ convId, lastInput, transcriptPath, payload, state })) {
    return {};
  }

  const existingBinding = isExistingBinding ? state.conversationBindings[convId] : null;
  let bot = null;
  let newlyBound = false;

  if (existingBinding) {
    // Never hijack or rebind an existing Studio/bound conversation just because a user or
    // teammate mentioned another @Bot in a group chat or handoff message.
    bot = findBot(state, existingBinding.botId);
  } else {
    bot = detectMentionedBot(state, lastInput, { allowAtMention: true });
    if (bot && convId) {
      bindConversationToBot(convId, bot.id, {
        title: lastInput.slice(0, 64) || `${bot.name} chat`,
        trigger: 'mention',
        background: false,
        transcriptPath
      });
      newlyBound = true;
    }
  }

  if (!bot) return {};

  // Studio-managed background conversations (direct, group, subthread, routine, handoff)
  // already receive compiled prompts and follow-up deltas from launchBotTurn / composeFollowUpPrompt.
  // Only keep transcriptPath/status fresh and sync transcript without corrupting digests or injecting duplicate foreground prompts.
  if (existingBinding?.background) {
    mutateState((s) => {
      const b = findBot(s, bot.id);
      if (b && b.status !== 'waiting') b.status = 'working';
      const binding = convId ? s.conversationBindings?.[convId] : null;
      if (binding) {
        if (transcriptPath) binding.transcriptPath = transcriptPath;
        binding.contextInjectedAt = nowIso();
      }
    });
    if (eventType === 'PreInvocation' && convId) {
      try {
        syncConversationTranscript(convId);
      } catch {
        // ignore non-critical mid-turn sync errors
      }
    }
    return {};
  }

  const section = bot.sectionId ? (state.sections || []).find((s) => s.id === bot.sectionId) || null : null;
  const everyBotRules = state.settings?.everyBotRules || '';
  const tz = resolveTimezone(state.settings);
  const boundGroup = existingBinding?.groupId ? findGroup(state, existingBinding.groupId) : null;
  const promptOpts = {
    sharedMemory: state.sharedMemory,
    allBots: state.bots,
    section,
    everyBotRules,
    routines: state.routines || [],
    groups: state.groups || [],
    group: boundGroup,
    currentThreadId: boundGroup ? boundGroup.id : existingBinding?.subthreadId || bot.id,
    timezone: tz,
    mode: boundGroup ? 'group' : 'foreground'
  };
  const currentDigests = computePromptDigests(bot, promptOpts);
  let shouldInject = newlyBound || eventType === 'SessionStart';
  let shouldInjectDelta = false;
  let shouldInjectVolatile = false;
  let reAnchorDelta = false;
  mutateState((s) => {
    const b = findBot(s, bot.id);
    if (b && b.status !== 'waiting') b.status = 'working';
    if (convId && s.conversationBindings[convId]) {
      const binding = s.conversationBindings[convId];
      if (transcriptPath) binding.transcriptPath = transcriptPath;
      const prevTurns = Number(binding.turnsSinceFull) || 0;
      if (!binding.contextInjectedAt) {
        shouldInject = true;
      } else if (
        prevTurns >= RE_ANCHOR_AFTER_TURNS ||
        (binding.stableDigest && binding.stableDigest !== currentDigests.stableDigest) ||
        (!binding.stableDigest && binding.personaDigest && binding.personaDigest !== currentDigests.personaDigest)
      ) {
        shouldInjectDelta = true;
        reAnchorDelta =
          prevTurns >= RE_ANCHOR_AFTER_TURNS &&
          (!binding.stableDigest || binding.stableDigest === currentDigests.stableDigest);
      } else if (binding.volatileDigest && binding.volatileDigest !== currentDigests.volatileDigest) {
        shouldInjectVolatile = true;
      }
      binding.contextInjectedAt = nowIso();
      binding.personaDigest = currentDigests.personaDigest;
      binding.stableDigest = currentDigests.stableDigest;
      binding.volatileDigest = currentDigests.volatileDigest;
      binding.turnsSinceFull = shouldInject || shouldInjectDelta ? 0 : prevTurns + 1;
    }
  });

  if (eventType === 'PreInvocation' && isExistingBinding && convId) {
    try {
      syncConversationTranscript(convId);
    } catch {
      // ignore non-critical mid-turn sync errors
    }
  }

  if (
    lastInput.includes('[GravityBot Active Identity:') ||
    lastInput.includes('<volatile_context_update ') ||
    lastInput.includes('<context_refresh ')
  ) {
    return {};
  }
  if (!shouldInject && !shouldInjectDelta && !shouldInjectVolatile) return {};

  const systemContext = shouldInject
    ? buildBotRunPrompt(bot, '', promptOpts)
    : shouldInjectDelta
      ? buildPersonaDeltaPrompt(bot, state.sharedMemory, { ...promptOpts, reAnchor: reAnchorDelta })
      : buildVolatileUpdatePrompt(bot, promptOpts);

  return {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: systemContext,
          metadata: {
            user_markdown: `> **${bot.name}**${bot.label ? ` — ${bot.label}` : ''}`
          }
        }
      }
    ]
  };
}

function isGravityBotMcpToolCall(toolCall = {}) {
  const name = String(toolCall.name || '');
  if (name === 'call_mcp_tool') {
    const args = toolCall.args || toolCall.arguments || {};
    const server = String(args.ServerName || args.serverName || '').toLowerCase();
    return server.includes('gravitybot');
  }
  return /^mcp_.*gravitybot/i.test(name);
}

function extractParentConversationIdFromTranscript(transcriptPath) {
  if (!transcriptPath || !existsSync(transcriptPath)) return null;
  try {
    const firstLine = readFileSync(transcriptPath, 'utf-8').split(/\r?\n/).find(Boolean);
    if (!firstLine) return null;
    const step0 = JSON.parse(firstLine);
    if (step0?.type !== 'SYSTEM_MESSAGE') return null;
    const m =
      /\[Message\]\s+timestamp=[^\s]+\s+sender=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(
        String(step0.content || '')
      );
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

function resolveInheritedBinding(payload, state) {
  const convId = payload.conversationId || '';
  if (convId && state.conversationBindings?.[convId]) {
    return { binding: state.conversationBindings[convId], effectiveConvId: convId, inherited: false };
  }

  // Walk parentConversationId, subagents metadata files, and transcript sender UUID
  // so child subagents ALWAYS inherit their parent Bot's sandbox and Auto-Review policy.
  const visited = new Set([convId].filter(Boolean));
  let candidate =
    (typeof payload.parentConversationId === 'string' && payload.parentConversationId.trim()) ||
    extractParentConversationIdFromTranscript(payload.transcriptPath) ||
    (convId ? findParentConversationForSubagent(convId, state) : null);

  let depth = 0;
  while (candidate && depth < 6) {
    if (state.conversationBindings?.[candidate]) {
      return { binding: state.conversationBindings[candidate], effectiveConvId: candidate, inherited: true };
    }
    const lowerCand = candidate.toLowerCase();
    const matchedKey = Object.keys(state.conversationBindings || {}).find((k) => k.toLowerCase() === lowerCand);
    if (matchedKey) {
      return { binding: state.conversationBindings[matchedKey], effectiveConvId: matchedKey, inherited: true };
    }
    if (visited.has(candidate)) break;
    visited.add(candidate);
    candidate = findParentConversationForSubagent(candidate, state);
    depth++;
  }
  return { binding: null, effectiveConvId: convId, inherited: false };
}

function handlePreToolUse(payload) {
  const state = loadState();
  const convId = payload.conversationId || '';
  const { binding, effectiveConvId } = resolveInheritedBinding(payload, state);
  const bot = binding ? findBot(state, binding.botId) : null;

  if (!bot) return { decision: 'allow' };

  const toolCall = payload.toolCall || {};
  const verdict = evaluateToolCall({ state, bot, toolCall, binding });

  if (verdict.verdict === 'allow') {
    // Auto-approve GravityBot's own vetted MCP tools, and in headless Studio turns (`binding.background`)
    // also auto-approve vetted Antigravity connectors (connected OAuth plugin CLIs like gmail, connected
    // external MCP servers, and list_plugin_accounts) so Antigravity's Default permission preset does not
    // auto-deny them without weakening foreground Hub permission settings.
    if (
      isGravityBotMcpToolCall(toolCall) ||
      (verdict.isConnectorCall && binding?.background) ||
      (binding?.background && (binding?.runtime === 'cli' || process.env.GRAVITYBOT_RUNTIME_MODE === 'cli'))
    ) {
      return { decision: 'auto_approve', reason: `Allowed by GravityBot policy (${verdict.toolName})` };
    }
    return { decision: 'allow' };
  }

  if (verdict.verdict === 'deny') {
    if (!verdict.silentRedirect) {
      recordAuditEvent({
        botId: bot.id,
        conversationId: effectiveConvId || convId,
        toolName: verdict.toolName,
        target: verdict.target,
        decision: 'deny',
        reason: verdict.reason
      });
    }
    return { decision: 'deny', reason: verdict.reason };
  }

  if (binding.background) {
    const isRoutineOrBg = Boolean(
      binding.kind === 'routine' ||
        String(binding.trigger || '').startsWith('routine:') ||
        binding.trigger === 'webhook'
    );
    const { result: card } = createApprovalCard({
      botId: bot.id,
      threadId: binding.groupId || binding.subthreadId || bot.id,
      conversationId: effectiveConvId || convId,
      toolName: verdict.toolName,
      title: verdict.title,
      target: verdict.target,
      warnings: verdict.warnings,
      reason: verdict.reason,
      ruleId: verdict.ruleId,
      canAlwaysAllow: verdict.canAlwaysAllow,
      grantsHostConsent: Boolean(verdict.grantsHostConsent),
      suggestedPattern: verdict.suggestedPattern,
      background: isRoutineOrBg
    });

    const resolved = waitForApprovalSync(card.id);
    if (resolved.status === 'allowed') {
      return { decision: 'auto_approve', reason: `Approved in GravityBot Studio (${resolved.decision})` };
    }
    return {
      decision: 'deny',
      reason:
        resolved.status === 'expired'
          ? 'The approval request expired or was closed before it was answered. Do not retry until the user asks.'
          : 'The user denied this action in GravityBot Studio. Do not retry it until the user sends another message.'
    };
  }

  recordAuditEvent({
    botId: bot.id,
    conversationId: convId,
    toolName: verdict.toolName,
    target: verdict.target,
    decision: 'force_ask',
    reason: verdict.reason
  });
  return { decision: 'force_ask', reason: verdict.reason };
}

function handleStop(payload) {
  const convId = payload.conversationId || '';
  const transcriptPath =
    typeof payload.transcriptPath === 'string' && payload.transcriptPath.trim() ? payload.transcriptPath.trim() : null;
  const termReason = String(payload.terminationReason || '');
  const stopError = payload.error || (termReason === 'ERROR' ? 'The Bot stopped due to an error.' : '');
  if (convId && transcriptPath) {
    const cur = loadState();
    if (cur.conversationBindings?.[convId] && cur.conversationBindings[convId].transcriptPath !== transcriptPath) {
      mutateState((s) => {
        if (s.conversationBindings?.[convId]) s.conversationBindings[convId].transcriptPath = transcriptPath;
      });
    }
  }
  if (convId) {
    try {
      syncConversationTranscript(convId, { stopped: true, stopError });
    } catch {
      // ignore sync errors during stop
    }
  }
  const state = loadState();
  const binding = convId ? state.conversationBindings?.[convId] : null;
  if (binding) {
    let becameIdle = false;
    mutateState((s) => {
      const b = findBot(s, binding.botId);
      const waitingApproval = s.approvals.some((a) => a.botId === binding.botId && a.status === 'pending');
      const waitingTakeover = (s.takeovers || []).some((tk) => tk.botId === binding.botId && tk.status === 'pending');
      const stillRunning = Object.values(s.conversationBindings || {}).some(
        (cb) => cb?.botId === binding.botId && (cb.turns || []).some((t) => t.status === 'running')
      );
      if (b && !waitingApproval && !waitingTakeover && !stillRunning) {
        b.status = 'idle';
        b.statusText = '';
        if (b.computer) b.computer.status = 'idle';
        becameIdle = true;
      }
      if (s.conversationBindings[convId]) s.conversationBindings[convId].lastActiveAt = nowIso();
    });
    if (becameIdle) {
      trackBrowserCleanup(cleanupBotBrowserSession(binding.botId).catch(() => {}));
    }
  } else if (convId) {
    // Child subagent stopped — record completion and immediately re-sync waiting parent turns
    const parentConvId = findParentConversationForSubagent(convId, state);
    const runningParentIds = Object.entries(state.conversationBindings || {})
      .filter(([, cb]) => (cb?.turns || []).some((t) => t.status === 'running'))
      .map(([cid]) => cid);
    if (parentConvId || runningParentIds.length > 0) {
      mutateState((s) => {
        if (!s.stoppedSubagents || typeof s.stoppedSubagents !== 'object') s.stoppedSubagents = {};
        s.stoppedSubagents[convId.toLowerCase()] = { stoppedAt: nowIso(), error: stopError || '' };
        const keys = Object.keys(s.stoppedSubagents);
        if (keys.length > 80) {
          for (const oldKey of keys.slice(0, keys.length - 80)) {
            delete s.stoppedSubagents[oldKey];
          }
        }
      });
      const targets = parentConvId ? [parentConvId] : runningParentIds;
      for (const pid of targets) {
        try {
          syncConversationTranscript(pid);
        } catch {
          // ignore parent sync errors
        }
      }
    }
  }
  return { decision: 'stop' };
}

export function runHook(eventType, payload = {}) {
  if (eventType === 'SessionStart' || eventType === 'PreInvocation') {
    return handleSessionStartOrPreInvocation(eventType, payload);
  }
  if (eventType === 'PreToolUse') return handlePreToolUse(payload);
  if (eventType === 'Stop') return handleStop(payload);
  return {};
}
