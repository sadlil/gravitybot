// Zero-dependency BM25 + bigram contextual recall engine for Bot memories and history.

import { findBot, findSection } from './bots.mjs';

const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'by',
  'can',
  'do',
  'for',
  'from',
  'have',
  'how',
  'i',
  'in',
  'is',
  'it',
  'me',
  'my',
  'of',
  'on',
  'or',
  'our',
  'please',
  'should',
  'that',
  'the',
  'this',
  'to',
  'us',
  'we',
  'what',
  'when',
  'where',
  'with',
  'you',
  'your'
]);

export function tokenizeRecall(text) {
  const lower = String(text || '').toLowerCase();
  const tokens = [];

  for (const m of lower.matchAll(/[a-z0-9_./-]{2,}/g)) {
    const raw = m[0].replace(/^[./_-]+|[./_-]+$/g, '');
    if (raw.length >= 2 && !STOP_WORDS.has(raw)) {
      tokens.push(raw);
      if (raw.includes('-') || raw.includes('_') || raw.includes('/')) {
        for (const sub of raw.split(/[-_/]+/)) {
          if (sub.length >= 2 && !STOP_WORDS.has(sub)) tokens.push(sub);
        }
      }
    }
  }

  // CJK character bigrams so non-Latin scripts recall accurately
  const cjk = lower.replace(/[^\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]+/g, ' ').trim();
  if (cjk) {
    for (const run of cjk.split(/\s+/)) {
      if (run.length === 1) tokens.push(run);
      for (let i = 0; i < run.length - 1; i++) tokens.push(run.slice(i, i + 2));
    }
  }

  return tokens;
}

export function isMemoryExpired(mem, todayIso = new Date().toISOString().slice(0, 10)) {
  if (!mem?.expiresAt) return false;
  return String(mem.expiresAt) < todayIso;
}

export function bm25Search(query, docs = [], { limit = 10 } = {}) {
  const qTokens = Array.from(new Set(tokenizeRecall(query)));
  if (!qTokens.length || !docs.length) return [];

  const qRaw = String(query || '')
    .trim()
    .toLowerCase();
  const docTokens = docs.map((d) => tokenizeRecall(d.searchText || d.content || ''));
  const avgLen = docTokens.reduce((acc, t) => acc + t.length, 0) / Math.max(1, docs.length);

  const df = new Map();
  for (const toks of docTokens) {
    const uniq = new Set(toks);
    for (const tok of uniq) df.set(tok, (df.get(tok) || 0) + 1);
  }

  const N = docs.length;
  const k1 = 1.5;
  const b = 0.75;
  const scored = [];

  for (let i = 0; i < docs.length; i++) {
    const toks = docTokens[i];
    if (!toks.length) continue;
    const tfMap = new Map();
    for (const t of toks) tfMap.set(t, (tfMap.get(t) || 0) + 1);

    let score = 0;
    let matchedTerms = 0;
    for (const qt of qTokens) {
      let tf = tfMap.get(qt) || 0;
      if (!tf) {
        // Prefix partial match boost for 4+ char stems
        if (qt.length >= 4) {
          for (const [dt, count] of tfMap.entries()) {
            if (dt.startsWith(qt) || qt.startsWith(dt)) {
              tf += count * 0.55;
            }
          }
        }
      }
      if (tf > 0) {
        matchedTerms++;
        const docFreq = df.get(qt) || 0.5;
        const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
        const denom = tf + k1 * (1 - b + b * (toks.length / Math.max(1, avgLen)));
        score += idf * ((tf * (k1 + 1)) / denom);
      }
    }

    const hay = String(docs[i].searchText || docs[i].content || '').toLowerCase();
    if (qRaw.length >= 4 && hay.includes(qRaw)) {
      score += 2.2;
      matchedTerms = Math.max(matchedTerms, 1);
    }

    if (matchedTerms === 0 || score <= 0) continue;
    if (qTokens.length >= 5 && matchedTerms < 2 && !hay.includes(qRaw)) continue;
    if (docs[i].pinned) score *= 1.18;

    scored.push({ ...docs[i], score: Number(score.toFixed(4)), matchedTerms });
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, limit);
}

export function searchMemoriesGlobal(
  state,
  { botId = null, sectionId = null, query = '', includeWorklog = true, limit = 15 } = {}
) {
  const today = new Date().toISOString().slice(0, 10);
  const targets = botId ? [findBot(state, botId)].filter(Boolean) : state?.bots || [];
  const q = String(query || '').trim();

  if (!q) {
    const privateMemories = targets.flatMap((b) =>
      (b.memories || [])
        .filter((m) => m.enabled !== false && !isMemoryExpired(m, today))
        .map((m) => ({ scope: 'private', botId: b.id, botName: b.name, ...m }))
    );
    const sec = sectionId
      ? findSection(state, sectionId)
      : targets.length === 1 && targets[0].sectionId
        ? findSection(state, targets[0].sectionId)
        : null;
    return {
      query: '*',
      privateMemories: privateMemories.slice(0, limit),
      sectionMemory: (sec?.memories || []).slice(0, limit),
      sharedMemory: (state?.sharedMemory || []).slice(0, limit)
    };
  }

  const corpus = [];
  for (const b of targets) {
    for (const m of b.memories || []) {
      if (m.enabled === false || isMemoryExpired(m, today)) continue;
      corpus.push({
        scope: 'private',
        botId: b.id,
        botName: b.name,
        pinned: m.pinned,
        item: m,
        searchText: `${m.category || ''} ${m.topic || ''} ${m.content}`
      });
    }
    for (const am of b.archivedMemories || []) {
      corpus.push({
        scope: 'archived',
        botId: b.id,
        botName: b.name,
        pinned: false,
        item: am,
        searchText: `${am.category || ''} ${am.topic || ''} ${am.content}`
      });
    }
    if (includeWorklog) {
      for (const w of (b.worklog || []).slice(0, 40)) {
        corpus.push({
          scope: 'worklog',
          botId: b.id,
          botName: b.name,
          pinned: false,
          item: w,
          searchText: `${w.title || ''} ${w.summary || ''}`
        });
      }
    }
  }

  for (const sec of state?.sections || []) {
    if (sectionId && sec.id !== sectionId && sec.name.toLowerCase() !== String(sectionId).toLowerCase()) continue;
    for (const sm of sec.memories || []) {
      corpus.push({
        scope: 'section',
        sectionId: sec.id,
        sectionName: sec.name,
        pinned: sm.pinned,
        item: sm,
        searchText: `${sec.name} ${sm.category || ''} ${sm.key || ''} ${sm.content}`
      });
    }
  }

  for (const shm of state?.sharedMemory || []) {
    corpus.push({
      scope: 'shared',
      pinned: shm.pinned,
      item: shm,
      searchText: `${shm.category || ''} ${shm.key || ''} ${shm.content}`
    });
  }

  const hits = bm25Search(q, corpus, { limit });
  return {
    query: q,
    privateMemories: hits
      .filter((h) => h.scope === 'private' || h.scope === 'archived')
      .map((h) => ({ botId: h.botId, botName: h.botName, scope: h.scope, score: h.score, ...h.item })),
    sectionMemory: hits
      .filter((h) => h.scope === 'section')
      .map((h) => ({ sectionId: h.sectionId, sectionName: h.sectionName, score: h.score, ...h.item })),
    sharedMemory: hits.filter((h) => h.scope === 'shared').map((h) => ({ score: h.score, ...h.item })),
    worklogHits: hits
      .filter((h) => h.scope === 'worklog')
      .map((h) => ({ botId: h.botId, botName: h.botName, score: h.score, ...h.item }))
  };
}

export function recallContextForTurn({ state: _state, bot, query, maxChars = 3200 } = {}) {
  const q = String(query || '').trim();
  if (!bot || q.length < 8) return '';
  const today = new Date().toISOString().slice(0, 10);

  // Core prompt already carries the top 25 active memories; recall surfaces topic/overflow/archived/worklog context
  const coreIds = new Set(
    [...(bot.memories || [])]
      .filter((m) => m && m.enabled !== false && m.reviewState !== 'unreviewed' && !isMemoryExpired(m, today))
      .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)))
      .slice(0, 25)
      .map((m) => m.id)
  );

  const candidates = [];
  for (const m of bot.memories || []) {
    if (m.enabled === false || m.reviewState === 'unreviewed' || isMemoryExpired(m, today)) continue;
    if (coreIds.has(m.id) && !m.topic) continue;
    candidates.push({
      kind: 'memory',
      label: m.topic ? `Topic (${m.topic})` : m.category || 'fact',
      content: m.content,
      pinned: m.pinned,
      searchText: `${m.topic || ''} ${m.category || ''} ${m.content}`
    });
  }

  for (const am of (bot.archivedMemories || []).slice(0, 60)) {
    if (am.archivedReason === 'expired') continue;
    candidates.push({
      kind: 'archive',
      label: 'Archived note',
      content: am.content,
      pinned: false,
      searchText: `${am.topic || ''} ${am.content}`
    });
  }

  for (const w of (bot.worklog || []).filter((x) => x.status === 'completed').slice(0, 40)) {
    if (!w.summary) continue;
    candidates.push({
      kind: 'worklog',
      label: `Past task (${String(w.timestamp || '').slice(0, 10)})`,
      content: `${w.title}: ${w.summary}`,
      pinned: false,
      searchText: `${w.title} ${w.summary}`
    });
  }

  const hits = bm25Search(q, candidates, { limit: 6 });
  if (!hits.length) return '';

  const lines = [];
  let chars = 0;
  for (const h of hits) {
    const line = `- [${h.label}] ${h.content}`;
    if (lines.length > 0 && chars + line.length + 1 > maxChars) break;
    lines.push(line);
    chars += line.length + 1;
  }
  return lines.join('\n');
}
