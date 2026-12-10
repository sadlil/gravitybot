// Deterministic memory tidy pass (expiry/dedup/overflow) and cross-turn "Dream" consolidation.

import { CORE_MEMORY_BUDGET_BYTES } from './prompts.mjs';
import { MAX_ARCHIVED_MEMORIES } from '../core/constants.mjs';
import { nowIso, shortId } from '../core/utils.mjs';
import { requireBot } from './bots.mjs';
import { addBotMemory, isForgottenMemory, memoryFingerprint, redactSecrets } from './memory.mjs';
import { loadState, mutateState } from './persistence.mjs';
import { isMemoryExpired, tokenizeRecall } from './recall.mjs';

const PREFERENCE_SIGNAL_RE =
  /\b(?:always|never|prefer|remember(?:\s+that)?|from now on|make sure(?:\s+to)?|we use|don't ever|do not)\b/i;

const WORKFLOW_PATTERNS = [
  {
    id: 'pr-review',
    title: 'Recurring PR & Diff Review',
    kind: 'routine',
    re: /\b(?:review|audit|check)\b[\s\S]{0,36}\b(?:pr|pull request|diff|branch)\b/i,
    prompt: 'Check open pull requests and recent branch diffs, then summarize blockers and missing tests.'
  },
  {
    id: 'test-health',
    title: 'Automated Test & CI Health Check',
    kind: 'routine',
    re: /\b(?:run|check|verify|fix)\b[\s\S]{0,36}\b(?:test|suite|ci|build)\b/i,
    prompt: 'Run the test suite, inspect any failing cases, and report a concise health summary.'
  },
  {
    id: 'daily-brief',
    title: 'Morning Workspace Summary',
    kind: 'routine',
    re: /\b(?:summarize|summary|status|priorities|brief|standup)\b/i,
    prompt: "Summarize recent workspace progress, active blockers, and today's top priorities."
  },
  {
    id: 'release-notes',
    title: 'Release Notes Checklist',
    kind: 'skill',
    re: /\b(?:changelog|release notes|draft release|version bump)\b/i,
    prompt: 'Inspect recent commits since the last tag, group user-facing changes, and draft crisp release notes.'
  }
];

export function tidyBotMemories(botId, { todayIso = new Date().toISOString().slice(0, 10) } = {}) {
  return mutateState((state) => {
    const bot = requireBot(state, botId);
    const ts = nowIso();
    bot.memories = Array.isArray(bot.memories) ? bot.memories : [];
    bot.archivedMemories = Array.isArray(bot.archivedMemories) ? bot.archivedMemories : [];

    const kept = [];
    const archivedNow = [];
    const seenFp = new Set();

    for (const m of bot.memories) {
      if (isMemoryExpired(m, todayIso)) {
        archivedNow.push({ ...m, archivedAt: ts, archivedReason: 'expired' });
        continue;
      }
      const fp = memoryFingerprint(m.content);
      if (!m.pinned && fp && seenFp.has(fp)) {
        archivedNow.push({ ...m, archivedAt: ts, archivedReason: 'duplicate' });
        continue;
      }
      if (fp) seenFp.add(fp);
      kept.push(m);
    }

    // Overflow oldest unpinned untopiced memories if core budget is exceeded
    let coreBytes = 0;
    let coreCount = 0;
    const finalKept = [];
    for (const m of kept) {
      if (m.pinned || m.topic) {
        finalKept.push(m);
        continue;
      }
      const bytes = Buffer.byteLength(m.content || '', 'utf8') + 18;
      if (coreCount >= 60 || coreBytes + bytes > CORE_MEMORY_BUDGET_BYTES) {
        archivedNow.push({ ...m, archivedAt: ts, archivedReason: 'overflow' });
      } else {
        coreBytes += bytes;
        coreCount++;
        finalKept.push(m);
      }
    }

    bot.memories = finalKept;
    if (archivedNow.length > 0) {
      bot.archivedMemories = [...archivedNow, ...bot.archivedMemories].slice(0, MAX_ARCHIVED_MEMORIES);
      bot.updatedAt = ts;
    }

    return {
      botId: bot.id,
      activeCount: bot.memories.length,
      archivedDelta: archivedNow.length,
      expiredCount: archivedNow.filter((a) => a.archivedReason === 'expired').length,
      dedupedCount: archivedNow.filter((a) => a.archivedReason === 'duplicate').length,
      overflowCount: archivedNow.filter((a) => a.archivedReason === 'overflow').length
    };
  });
}

export function tidyAllBotsMemories({ todayIso } = {}) {
  const state = loadState();
  const summaries = [];
  for (const bot of state.bots || []) {
    summaries.push(tidyBotMemories(bot.id, { todayIso }).result);
  }
  return summaries;
}

function detectPolarity(text) {
  if (/\b(?:never|do not|don't|avoid|stop)\b/i.test(text)) return 'negative';
  if (/\b(?:always|must|prefer|use)\b/i.test(text)) return 'positive';
  return 'neutral';
}

export function runBotDreamConsolidation(botId) {
  const initialState = loadState();
  const initialBot = requireBot(initialState, botId);

  // Gather all user messages across main messages (and threads if present)
  const threadList =
    Array.isArray(initialBot.threads) && initialBot.threads.length
      ? initialBot.threads
      : [{ id: initialBot.id, messages: initialBot.messages || [] }];

  const userMessages = [];
  for (const th of threadList) {
    for (const m of th.messages || []) {
      if (m.role === 'user' && typeof m.text === 'string' && m.text.trim().length >= 12) {
        userMessages.push({
          threadId: th.id,
          conversationId: m.conversationId || initialBot.activeConversationId || null,
          text: m.text.trim()
        });
      }
    }
  }

  const candidateMemories = [];
  const existingMem = initialBot.memories || [];

  for (const um of userMessages) {
    // Questions or hypothetical asks are never durable facts
    if (um.text.endsWith('?')) continue;
    const sentences = um.text
      .split(/(?<=[.!;\n])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 12 && s.length <= 240);

    for (const sentence of sentences) {
      if (sentence.endsWith('?')) continue;
      if (!PREFERENCE_SIGNAL_RE.test(sentence)) continue;

      // Hard verbatim quote check: verify the exact sentence exists in the user's message
      if (!um.text.includes(sentence)) continue;

      const { text: clean, redacted } = redactSecrets(sentence);
      if (redacted || !clean) continue;
      if (isForgottenMemory(initialState, clean)) continue;

      const fp = memoryFingerprint(clean);
      if (existingMem.some((m) => memoryFingerprint(m.content) === fp)) continue;

      // Check if this contradicts an existing confirmed rule/preference on overlapping terms
      const candPolarity = detectPolarity(clean);
      const candTokens = new Set(tokenizeRecall(clean));
      let contradictsMemoryId = null;
      if (candPolarity !== 'neutral' && candTokens.size >= 2) {
        for (const em of existingMem) {
          if (em.reviewState === 'unreviewed') continue;
          const emPolarity = detectPolarity(em.content);
          if (emPolarity !== 'neutral' && emPolarity !== candPolarity) {
            const overlap = tokenizeRecall(em.content).filter((t) => candTokens.has(t));
            if (overlap.length >= 2) {
              contradictsMemoryId = em.id;
              break;
            }
          }
        }
      }

      const category = /\b(?:never|always|must|do not|don't)\b/i.test(clean) ? 'rule' : 'preference';
      const { result: created } = addBotMemory(initialBot.id, {
        category,
        content: clean,
        pinned: false,
        // Candidate memories from Dream stay 'unreviewed' until confirmed in Studio
        reviewState: 'unreviewed',
        source: 'dream',
        provenance: {
          source: 'dream',
          conversationId: um.conversationId,
          quote: sentence,
          contradictsMemoryId
        }
      });
      if (created) candidateMemories.push(created);
      if (candidateMemories.length >= 6) break;
    }
    if (candidateMemories.length >= 6) break;
  }

  // Synthesize recurring workflow suggestions (>= 2 distinct user asks matching a pattern)
  const addedIdeas = [];
  mutateState((state) => {
    const bot = requireBot(state, botId);
    bot.suggestedIdeas = Array.isArray(bot.suggestedIdeas) ? bot.suggestedIdeas : [];
    const existingRoutines = (state.routines || []).filter((r) => r.botId === bot.id);

    for (const pat of WORKFLOW_PATTERNS) {
      const matches = userMessages.filter((um) => pat.re.test(um.text));
      if (matches.length < 2) continue;
      if (bot.suggestedIdeas.some((idea) => idea.patternId === pat.id)) continue;
      if (existingRoutines.some((r) => pat.re.test(`${r.name} ${r.prompt}`))) continue;

      const idea = {
        id: shortId('idea'),
        patternId: pat.id,
        kind: pat.kind,
        title: pat.title,
        prompt: pat.prompt,
        evidenceCount: matches.length,
        dismissed: false,
        createdAt: nowIso()
      };
      bot.suggestedIdeas.unshift(idea);
      addedIdeas.push(idea);
    }
    if (bot.suggestedIdeas.length > 8) bot.suggestedIdeas.length = 8;
  });

  const tidy = tidyBotMemories(botId).result;
  return {
    botId: initialBot.id,
    candidateMemories,
    suggestedIdeas: addedIdeas,
    tidy
  };
}

export function dismissBotIdea(botId, ideaId) {
  return mutateState((state) => {
    const bot = requireBot(state, botId);
    const idea = (bot.suggestedIdeas || []).find((i) => i.id === ideaId);
    if (!idea) throw new Error(`Suggested idea not found: ${ideaId}`);
    idea.dismissed = true;
    return idea;
  });
}
