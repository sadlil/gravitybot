import test from 'node:test';
import assert from 'node:assert/strict';
import { setupTestEnv } from './helpers.mjs';

const env = setupTestEnv('gb-memory-');
test.after(() => env.cleanup());

const {
  addBotMemory,
  addLibraryItems,
  appendMessage,
  compileBotPrompt,
  confirmBotMemory,
  deleteBotMemory,
  findBot,
  loadState,
  mutateState,
  normalizeState,
  recallContextForTurn,
  revertBotMemoryJournal,
  runBotDreamConsolidation,
  searchMemoriesGlobal,
  tidyBotMemories,
  updateBotMemory,
  upsertBot,
  upsertSection,
  upsertSectionMemory
} = await import('../src/store/index.mjs');

test('secret redaction, expiry parsing, tidy archival, journal revert, and forget blocklist', () => {
  const { result: bot } = upsertBot({ name: 'Atlas', instructions: 'Own platform core' });

  // Secrets are scrubbed before hitting disk
  const { result: secretMem } = addBotMemory(bot.id, {
    category: 'fact',
    content: 'Use token sk-abcdefghijklmnopqrstuvwxyz123456 and Bearer supersecrettokenvalue12345'
  });
  assert.doesNotMatch(secretMem.content, /sk-abcdef/);
  assert.doesNotMatch(secretMem.content, /supersecrettokenvalue/);
  assert.match(secretMem.content, /\[redacted-secret\]/);

  // Expiry parsed automatically from "until YYYY-MM-DD"
  const { result: expiring } = addBotMemory(bot.id, {
    category: 'fact',
    content: 'Release code freeze active until 2026-05-01'
  });
  assert.equal(expiring.expiresAt, '2026-05-01');

  const tidyRes = tidyBotMemories(bot.id, { todayIso: '2026-05-02' }).result;
  assert.equal(tidyRes.expiredCount, 1);
  const afterTidy = findBot(loadState(), bot.id);
  assert.ok(!afterTidy.memories.some((m) => m.id === expiring.id));
  assert.ok(afterTidy.archivedMemories.some((m) => m.id === expiring.id && m.archivedReason === 'expired'));

  // Deleting a memory records a forgottenHash so background upkeep/Dream skips it, while journal revert restores it
  const { result: ruleMem } = addBotMemory(bot.id, {
    category: 'rule',
    content: 'Always format SQL keywords in uppercase'
  });
  deleteBotMemory(bot.id, ruleMem.id);

  const blockedDream = addBotMemory(bot.id, {
    category: 'rule',
    content: 'Always format SQL keywords in uppercase',
    source: 'dream'
  }).result;
  assert.equal(blockedDream, null, 'Expected forgottenHash to block Dream re-capture');

  // Revert the deletion from memoryJournal
  const delJournal = findBot(loadState(), bot.id).memoryJournal.find((j) => j.action === 'deleted');
  revertBotMemoryJournal(bot.id, delJournal.id);
  assert.ok(findBot(loadState(), bot.id).memories.some((m) => m.id === ruleMem.id));
});

test('Section shared memory, BM25 ranking, topic recallContextForTurn, and muted memory exclusion', () => {
  const { result: sec } = upsertSection({ name: 'Backend Team' });
  const { result: bot } = upsertBot({ name: 'Vera', sectionId: sec.id, instructions: 'Review backend services' });

  upsertSectionMemory({
    sectionId: sec.id,
    key: 'db-migration-policy',
    category: 'convention',
    content: 'Every database schema migration requires a backward-compatible rollback script',
    pinned: true
  });

  addBotMemory(bot.id, {
    category: 'fact',
    topic: 'caching-layer',
    content: 'Transcript parser caches hydrated turns keyed by mtimeMs and byte size'
  });
  const { result: muted } = addBotMemory(bot.id, {
    category: 'preference',
    content: 'Muted note about legacy COBOL mainframe'
  });
  updateBotMemory(bot.id, muted.id, { enabled: false });

  const state = loadState();
  const hits = searchMemoriesGlobal(state, { botId: bot.id, query: 'database rollback migration' });
  assert.equal(hits.sectionMemory.length, 1);
  assert.match(hits.sectionMemory[0].content, /backward-compatible rollback/);

  // Muted memory is excluded from search and compiled prompts
  const mutedHits = searchMemoriesGlobal(state, { botId: bot.id, query: 'legacy COBOL mainframe' });
  assert.equal(mutedHits.privateMemories.length, 0);

  // Topic-scoped memory is recalled dynamically on matching user turn
  const recalled = recallContextForTurn({
    state,
    bot: findBot(state, bot.id),
    query: 'How does the transcript caching layer track mtimeMs?'
  });
  assert.match(recalled, /Topic \(caching-layer\)/);
  assert.match(recalled, /mtimeMs/);
});

test('Dream consolidation holds unreviewed candidates out of prompts until confirmed and proposes workflow ideas', () => {
  const { result: bot } = upsertBot({ name: 'Scout', instructions: 'Assist with PR reviews' });

  appendMessage(bot.id, {
    role: 'user',
    text: 'Please review the open pull request diff for auth. Also remember that we always run node --test before merging.'
  });
  appendMessage(bot.id, {
    role: 'user',
    text: 'Can you check the latest pull request diff on main?'
  });
  appendMessage(bot.id, {
    role: 'user',
    text: 'Audit this PR diff for edge cases.'
  });

  const dream = runBotDreamConsolidation(bot.id);
  assert.equal(dream.candidateMemories.length, 1);
  assert.equal(dream.candidateMemories[0].reviewState, 'unreviewed');
  assert.match(dream.candidateMemories[0].content, /always run node --test/);
  assert.ok(dream.suggestedIdeas.some((i) => i.patternId === 'pr-review' && i.evidenceCount >= 2));

  // Unreviewed candidate is NOT injected into compiled prompt before confirmation
  const beforeConfirm = compileBotPrompt(findBot(loadState(), bot.id), 'Run check');
  assert.doesNotMatch(beforeConfirm.text, /always run node --test/);

  // Confirming promotes it into active core memory
  confirmBotMemory(bot.id, dream.candidateMemories[0].id);
  const afterConfirm = compileBotPrompt(findBot(loadState(), bot.id), 'Run check');
  assert.match(afterConfirm.text, /always run node --test/);
});

test('Library stores only files and strips legacy link entries on normalization', () => {
  const { result: bot } = upsertBot({ name: 'Archivist', instructions: 'Organize reports' });

  mutateState((state) => {
    const added = addLibraryItems(state, bot.id, [
      { kind: 'link', title: 'Docs', url: 'https://antigravity.google/docs' },
      { url: 'https://example.com/only-url' },
      { kind: 'file', title: 'q4-summary.md', path: '/tmp/q4-summary.md' }
    ]);
    assert.equal(added.length, 1);
    assert.equal(added[0].kind, 'file');
    assert.equal(added[0].path, '/tmp/q4-summary.md');
  });

  const libAfter = findBot(loadState(), bot.id).library;
  assert.equal(libAfter.length, 1);
  assert.equal(libAfter[0].title, 'q4-summary.md');
  assert.equal(libAfter[0].url, null);

  // Legacy persisted link entries are removed during normalizeState
  const rawState = loadState();
  const rawBot = findBot(rawState, bot.id);
  rawBot.library.push({
    id: 'lib_legacy_link',
    kind: 'link',
    title: 'Old URL',
    url: 'https://old.example.com',
    path: null
  });
  normalizeState(rawState);
  assert.equal(findBot(rawState, bot.id).library.length, 1);
  assert.equal(findBot(rawState, bot.id).library[0].path, '/tmp/q4-summary.md');
});

test('expanded secret redaction scrubs AWS/JWT/webhook keys in worklog and telemetry, and state file uses 0600 permissions', async () => {
  const { statSync } = await import('node:fs');
  const { appendBotWorklog, getStatePath, recordBotComputerTelemetry } = await import('../src/store/index.mjs');
  const { result: bot } = upsertBot({ name: 'SecretHygieneBot' });

  const { result: log } = appendBotWorklog(bot.id, {
    title: 'Deploy with AKIAIOSFODNN7EXAMPLE',
    summary:
      'Used jwt eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U and gbw_0123456789abcdef0123456789abcdef'
  });
  assert.doesNotMatch(log.title, /AKIAIOSFODNN7EXAMPLE/);
  assert.doesNotMatch(log.summary, /eyJhbGci/);
  assert.doesNotMatch(log.summary, /gbw_0123456/);
  assert.match(log.summary, /\[redacted-secret\]/);

  recordBotComputerTelemetry(bot.id, {
    commands: [
      {
        command: 'curl -H "Authorization: Bearer supersecrettokenvalue99999" https://example.com',
        stdout: 'key=sk_live_1234567890abcdef123456',
        stderr: 'token=npm_1234567890abcdefghij1234'
      }
    ]
  });
  const updated = findBot(loadState(), bot.id);
  const cmd = updated.computer.recentCommands.at(-1);
  assert.doesNotMatch(cmd.command, /supersecrettokenvalue99999/);
  assert.doesNotMatch(cmd.stdout, /sk_live_1234567890/);
  assert.doesNotMatch(cmd.stderr, /npm_1234567890/);

  if (process.platform !== 'win32') {
    const mode = statSync(getStatePath()).mode & 0o777;
    assert.equal(mode, 0o600, `Expected gravitybot_state.json mode 0600, got ${mode.toString(8)}`);
  }
});
