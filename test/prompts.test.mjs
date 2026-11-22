import test from 'node:test';
import assert from 'node:assert/strict';
import { setupTestEnv } from './helpers.mjs';

const env = setupTestEnv('gb-prompts-');
test.after(() => env.cleanup());

const {
  addBotMemory,
  compileBotPrompt,
  computePromptDigests,
  formatTodayGuidance,
  HEAVY_PROMPT_BYTES,
  loadState,
  previewBotPrompt,
  updateSettings,
  upsertBot,
  upsertSection,
  upsertSharedMemory
} = await import('../src/store/index.mjs');

test('XML prompt compiler splits stable vs volatile sections and keeps day-granularity cache warmth', () => {
  updateSettings({ everyBotRules: 'Always prefer TypeScript ESM and concise diffs.' });
  const { result: sec } = upsertSection({
    name: 'Platform Engineering',
    instructions: 'All changes in this section require node:test coverage.'
  });
  const { result: lead } = upsertBot({
    name: 'Atlas',
    label: 'Staff Engineer',
    sectionId: sec.id,
    instructions: 'Own backend architecture and review system performance.',
    antiJobs: ['drop production tables'],
    approvalBoundaries: ['deploy to staging']
  });
  upsertSection({ id: sec.id, leadBotId: lead.id });
  const { result: peer } = upsertBot({ name: 'Scout', label: 'QA Specialist', sectionId: sec.id });
  addBotMemory(lead.id, { category: 'rule', content: 'Run full test suite before reporting done', pinned: true });
  upsertSharedMemory({ key: 'repo-root', category: 'convention', content: 'Zero external npm dependencies' });

  const state = loadState();
  const bot = state.bots.find((b) => b.id === lead.id);
  const section = state.sections.find((s) => s.id === sec.id);

  const morning = new Date('2026-11-22T09:05:00Z');
  const evening = new Date('2026-11-22T21:45:00Z');

  const c1 = compileBotPrompt(bot, 'Audit lock contention', {
    sharedMemory: state.sharedMemory,
    allBots: state.bots,
    section,
    everyBotRules: state.settings.everyBotRules,
    timezone: 'UTC',
    now: morning
  });
  const c2 = compileBotPrompt(bot, 'Audit lock contention', {
    sharedMemory: state.sharedMemory,
    allBots: state.bots,
    section,
    everyBotRules: state.settings.everyBotRules,
    timezone: 'UTC',
    now: evening
  });

  // Same calendar day produces byte-identical <today>, stable prefix, and full compiled text
  assert.equal(formatTodayGuidance(morning, 'UTC'), formatTodayGuidance(evening, 'UTC'));
  assert.equal(c1.stable, c2.stable);
  assert.equal(c1.text, c2.text);

  // Ordered XML tags and fencing
  const ids = c1.sections.map((s) => s.id);
  assert.deepEqual(ids.slice(0, 6), [
    'identity',
    'every_bot_rules',
    'section_context',
    'standing_instructions',
    'boundaries',
    'how_to_work'
  ]);
  assert.equal(ids.at(-1), 'today');
  assert.match(c1.stable, /--- BEGIN STANDING INSTRUCTIONS \(\d+ bytes\) ---/);
  assert.match(c1.stable, /Section Lead/);
  assert.match(c1.stable, /never ask for permission in prose beforehand/);
  assert.match(c1.stable, /never expose internal MCP tool identifiers/);
  assert.match(c1.volatile, /<team_roster>[\s\S]*Scout/);
  assert.match(c1.volatile, /<core_memory>[\s\S]*Run full test suite/);
  assert.match(c1.volatile, /<user_message>\nAudit lock contention\n<\/user_message>/);

  // Changing peer status mutates volatileDigest while keeping stableDigest identical
  const dBefore = computePromptDigests(bot, {
    sharedMemory: state.sharedMemory,
    allBots: state.bots,
    section,
    everyBotRules: state.settings.everyBotRules,
    timezone: 'UTC',
    now: morning
  });
  upsertBot({ id: peer.id, status: 'working' });
  const stateAfter = loadState();
  const dAfter = computePromptDigests(stateAfter.bots.find((b) => b.id === lead.id), {
    sharedMemory: stateAfter.sharedMemory,
    allBots: stateAfter.bots,
    section: stateAfter.sections.find((s) => s.id === sec.id),
    everyBotRules: stateAfter.settings.everyBotRules,
    timezone: 'UTC',
    now: morning
  });
  assert.equal(dBefore.stableDigest, dAfter.stableDigest);
  assert.notEqual(dBefore.volatileDigest, dAfter.volatileDigest);
});

test('unattended routine mode, untrusted webhook payload fencing, and heavyPrompt detection', () => {
  const { result: bot } = upsertBot({
    name: 'Sentinel',
    instructions: 'Monitor CI health and triage regressions.'
  });

  const routineCompiled = compileBotPrompt(bot, 'Check failing workflows', {
    routineName: 'Hourly CI Watch',
    mode: 'webhook',
    quietWhenIdle: true,
    previousRunSummary: 'Build #401 passed cleanly.',
    webhookPayload: { action: 'workflow_run.completed', conclusion: 'failure' },
    timezone: 'UTC'
  });

  assert.match(routineCompiled.volatile, /<run_mode>[\s\S]*Nobody is watching this run live/);
  assert.match(routineCompiled.volatile, /NOTHING NEW/);
  assert.match(routineCompiled.volatile, /NEEDS INPUT:/);
  assert.match(routineCompiled.volatile, /<previous_run_summary>\nBuild #401 passed cleanly\.\n<\/previous_run_summary>/);
  assert.match(routineCompiled.volatile, /<untrusted_webhook_payload>[\s\S]*"conclusion": "failure"[\s\S]*<\/untrusted_webhook_payload>/);
  assert.equal(routineCompiled.heavyPrompt, false);

  // Heavy prompt warning triggers when person-written instructions exceed HEAVY_PROMPT_BYTES
  upsertBot({ id: bot.id, instructions: 'Rule line.\n'.repeat(Math.ceil(HEAVY_PROMPT_BYTES / 10) + 50) });
  const preview = previewBotPrompt(loadState().bots.find((b) => b.id === bot.id), loadState());
  assert.equal(preview.heavyPrompt, true);
  assert.ok(preview.totalBytes > HEAVY_PROMPT_BYTES);
  assert.ok(preview.estimatedTokens > 6000);
});
