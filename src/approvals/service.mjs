// Approval card creation, decision handling, expiration, and synchronous hook wait.

import {
  findBot,
  findGroup,
  loadState,
  mutateState,
  nowIso,
  pushMessage,
  recordAuditEvent,
  shortId,
  upsertCustomRule
} from '../store/index.mjs';

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export function createApprovalCard({
  botId,
  threadId,
  conversationId = null,
  toolName,
  title,
  target,
  warnings = [],
  reason = '',
  ruleId = null,
  canAlwaysAllow = true,
  grantsHostConsent = false,
  suggestedPattern = '',
  background = false,
  ttlMs
}) {
  return mutateState((state) => {
    const bot = findBot(state, botId);
    if (!bot) throw new Error(`Bot not found: ${botId}`);
    const ts = nowIso();
    // Both interactive and background approval cards honour a consistent TTL (default 30m, aligned with PreToolUse hook timeout).
    const defaultTtl = Number(process.env.GRAVITYBOT_APPROVAL_TTL_MS) || 29 * 60 * 1000;
    const expiresAt = new Date(Date.now() + (ttlMs || defaultTtl)).toISOString();
    const approval = {
      id: shortId('apr'),
      botId: bot.id,
      threadId: threadId || bot.id,
      conversationId: conversationId || null,
      toolName: String(toolName || ''),
      title: String(title || 'Approve action'),
      target: String(target || '').slice(0, 600),
      warnings: Array.isArray(warnings) ? warnings : [],
      reason: String(reason || ''),
      ruleId: ruleId || null,
      canAlwaysAllow: Boolean(canAlwaysAllow),
      grantsHostConsent: Boolean(grantsHostConsent),
      suggestedPattern: String(suggestedPattern || target || '').slice(0, 200),
      background: Boolean(background),
      status: 'pending',
      decision: null,
      savedRuleId: null,
      createdAt: ts,
      decidedAt: null,
      expiresAt
    };
    state.approvals.unshift(approval);
    if (state.approvals.length > 200) state.approvals.length = 200;

    // Surface approval requests inside the Bot's direct thread AND in the active Group thread when triggered from a group.
    const approvalMsgFields = {
      role: 'approval',
      fromBotId: bot.id,
      approvalId: approval.id,
      text: '',
      timestamp: ts,
      reactions: []
    };
    pushMessage(bot, { id: shortId('msg'), ...approvalMsgFields });
    if (threadId && threadId !== bot.id) {
      const group = findGroup(state, threadId);
      if (group) {
        pushMessage(group, { id: shortId('msg'), ...approvalMsgFields });
        group.unreadCount = (Number(group.unreadCount) || 0) + 1;
      }
    }
    bot.status = 'waiting';
    bot.statusText = 'Needs your OK';
    bot.unreadCount = (Number(bot.unreadCount) || 0) + 1;

    return approval;
  });
}

export function decideApproval(approvalId, decision) {
  const norm = decision === 'allow' ? 'once' : String(decision || '').toLowerCase();
  if (!['once', 'always', 'deny'].includes(norm)) {
    throw new Error(`Invalid decision "${decision}". Expected once, always, or deny.`);
  }
  return mutateState((state) => {
    const approval = state.approvals.find((a) => a.id === approvalId);
    if (!approval) throw new Error(`Approval not found: ${approvalId}`);

    if (approval.status === 'expired' && norm === 'always' && approval.canAlwaysAllow) {
      const { result: rule } = upsertCustomRule({
        description: approval.title,
        pattern: approval.suggestedPattern || approval.target,
        action: 'allow',
        botId: approval.botId || null,
        toolName: approval.toolName || null,
        source: 'approval-card'
      });
      approval.savedRuleId = rule.id;
      return { approval, savedRule: rule };
    }

    if (approval.status !== 'pending') {
      return { approval, alreadyDecided: true };
    }

    const ts = nowIso();
    let savedRule = null;
    if (norm === 'always' && approval.canAlwaysAllow !== false) {
      const res = upsertCustomRule({
        description: approval.title,
        pattern: approval.suggestedPattern || approval.target,
        action: 'allow',
        botId: approval.botId || null,
        toolName: approval.toolName || null,
        source: 'approval-card'
      });
      savedRule = res.result;
      approval.savedRuleId = savedRule.id;
    }

    approval.status = norm === 'deny' ? 'denied' : 'allowed';
    approval.decision = norm;
    approval.decidedAt = ts;

    // Refresh running turn activity so approving a card after >10m does not immediately time out
    const convBinding = approval.conversationId ? state.conversationBindings?.[approval.conversationId] : null;
    if (convBinding && Array.isArray(convBinding.turns)) {
      for (const t of convBinding.turns) {
        if (t && t.status === 'running') t.lastActivityAt = ts;
      }
    }

    const bot = findBot(state, approval.botId);
    if (bot) {
      if (norm !== 'deny' && approval.grantsHostConsent && bot.computer) {
        bot.computer.hostConsentGrantedAt = ts;
      }
      const stillPending = state.approvals.some((a) => a.botId === bot.id && a.status === 'pending');
      if (!stillPending) {
        bot.status = norm === 'deny' ? 'idle' : 'working';
        bot.statusText = norm === 'deny' ? '' : 'Continuing…';
      }
    }

    recordAuditEvent({
      botId: approval.botId,
      conversationId: approval.conversationId,
      toolName: approval.toolName,
      target: approval.target,
      decision: approval.status === 'allowed' ? `approved:${norm}` : 'denied',
      reason: approval.reason
    });

    return { approval, savedRule };
  });
}

function matchesExpirationFilter(a, now, { onlyTimedOut, all, botId, threadId }) {
  if (!a || a.status !== 'pending') return false;
  if (onlyTimedOut) {
    return Boolean(a.expiresAt && Date.parse(a.expiresAt) <= now);
  }
  if (!all) {
    if (botId && a.botId !== botId) return false;
    if (threadId && a.threadId !== threadId && a.botId !== threadId) return false;
  }
  return true;
}

export function expireOpenApprovals({
  botId = null,
  threadId = null,
  all = false,
  onlyTimedOut = false,
  reason = 'Closed before answered'
} = {}) {
  const preNow = Date.now();
  const current = loadState();
  const filterOpts = { onlyTimedOut, all, botId, threadId };
  if (!(current.approvals || []).some((a) => matchesExpirationFilter(a, preNow, filterOpts))) {
    return { state: current, result: [] };
  }

  return mutateState((state) => {
    const now = Date.now();
    const expired = [];
    for (const a of state.approvals) {
      if (!matchesExpirationFilter(a, now, filterOpts)) continue;
      a.status = 'expired';
      a.decision = 'expired';
      a.decidedAt = nowIso();
      a.expiredReason = reason;
      expired.push(a);
    }
    if (expired.length) {
      for (const bot of state.bots) {
        if (bot.status === 'waiting' && !state.approvals.some((a) => a.botId === bot.id && a.status === 'pending')) {
          bot.status = 'idle';
          bot.statusText = '';
        }
      }
    }
    return expired;
  });
}

export function waitForApprovalSync(approvalId, { timeoutMs, pollMs = 200 } = {}) {
  const maxWait = Number(timeoutMs ?? process.env.GRAVITYBOT_APPROVAL_WAIT_MS) || 29 * 60 * 1000;
  const deadline = Date.now() + maxWait;
  while (Date.now() < deadline) {
    const state = loadState();
    const a = state.approvals.find((x) => x.id === approvalId);
    if (!a) return { status: 'denied', reason: 'Approval request was removed.' };
    if (a.status !== 'pending') return a;
    if (a.expiresAt && Date.parse(a.expiresAt) <= Date.now()) {
      expireOpenApprovals({ onlyTimedOut: true, reason: 'Timed out waiting for approval' });
      return { ...a, status: 'expired' };
    }
    sleepSync(pollMs);
  }

  mutateState((state) => {
    const a = state.approvals.find((x) => x.id === approvalId);
    if (a && a.status === 'pending') {
      a.status = 'expired';
      a.decision = 'expired';
      a.decidedAt = nowIso();
      a.expiredReason = 'Timed out waiting for approval';
      const bot = findBot(state, a.botId);
      if (bot && bot.status === 'waiting') {
        bot.status = 'idle';
        bot.statusText = '';
      }
    }
  });
  return { status: 'expired', reason: 'Timed out waiting for approval.' };
}
