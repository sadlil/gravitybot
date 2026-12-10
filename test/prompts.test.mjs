import test from 'node:test';
import assert from 'node:assert/strict';
import { setupTestEnv } from './helpers.mjs';

const env = setupTestEnv('gb-prompts-');
test.after(() => env.cleanup());

const {
  addBotMemory,
  appendBotWorklog,
  compileBotPrompt,
  computePromptDigests,
  createBotSubthread,
  formatTodayGuidance,
  HEAVY_PROMPT_BYTES,
  loadState,
  mutateState,
  previewBotPrompt,
  RE_ANCHOR_AFTER_TURNS,
  updateSettings,
  upsertBot,
  upsertGroup,
  upsertSection,
  upsertSharedMemory
} = await import('../src/store/index.mjs');
const { composeFollowUpPrompt } = await import('../src/runtime/executor.mjs');
const { renderAgentMarkdown } = await import('../src/runtime/agent_sync.mjs');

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
  const dAfter = computePromptDigests(
    stateAfter.bots.find((b) => b.id === lead.id),
    {
      sharedMemory: stateAfter.sharedMemory,
      allBots: stateAfter.bots,
      section: stateAfter.sections.find((s) => s.id === sec.id),
      everyBotRules: stateAfter.settings.everyBotRules,
      timezone: 'UTC',
      now: morning
    }
  );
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
  assert.match(
    routineCompiled.volatile,
    /<previous_run_summary>\nBuild #401 passed cleanly\.\n<\/previous_run_summary>/
  );
  assert.match(
    routineCompiled.volatile,
    /<untrusted_webhook_payload>[\s\S]*"conclusion": "failure"[\s\S]*<\/untrusted_webhook_payload>/
  );
  assert.equal(routineCompiled.heavyPrompt, false);

  // Heavy prompt warning triggers when person-written instructions exceed HEAVY_PROMPT_BYTES
  upsertBot({ id: bot.id, instructions: 'Rule line.\n'.repeat(Math.ceil(HEAVY_PROMPT_BYTES / 10) + 50) });
  const preview = previewBotPrompt(
    loadState().bots.find((b) => b.id === bot.id),
    loadState()
  );
  assert.equal(preview.heavyPrompt, true);
  assert.ok(preview.totalBytes > HEAVY_PROMPT_BYTES);
  assert.ok(preview.estimatedTokens > 6000);
});

test('MausBot reply habits, Antigravity tool disambiguation, read-only routine guidance, and separated recent_history', () => {
  const { result: bot } = upsertBot({
    name: 'Nova',
    label: 'Release Coordinator',
    instructions: 'Track release readiness and report blockers.'
  });

  const compiled = compileBotPrompt(bot, 'Check release status', {
    routineName: 'Read-only Release Watch',
    routineAccess: 'read_only',
    doneWhen: 'Release v2.0 is tagged',
    recentHistory: 'User: Is v2.0 ready?\nNova: Waiting on tests.',
    mode: 'routine',
    timezone: 'UTC'
  });

  // 5-level instruction hierarchy & MausBot anti-slop + Antigravity inline/tool rules
  assert.match(compiled.stable, /Instruction hierarchy \(highest to lowest\)/);
  assert.match(compiled.stable, /Stop when done: no recap/);
  assert.match(compiled.stable, /Put the real answer inline/);
  assert.match(compiled.stable, /never Antigravity's built-in `ask_question`/);
  assert.match(compiled.stable, /NOT Antigravity's built-in `schedule`/);
  assert.match(compiled.stable, /NOT Antigravity `invoke_subagent` on `bot-\*` profiles/);
  assert.match(compiled.stable, /no polling loops/i);

  // Read-only routine + completion goal guidance
  assert.match(compiled.volatile, /Read-only mode is active for this routine/);
  assert.match(compiled.volatile, /Completion goal: Release v2\.0 is tagged/);
  assert.match(compiled.volatile, /do not call `bot_ask_question` in an unattended run/);

  // Rollover history stays cleanly outside <user_message>
  assert.match(compiled.volatile, /<recent_history>[\s\S]*Waiting on tests\.[\s\S]*<\/recent_history>/);
  assert.match(compiled.volatile, /<user_message>\nCheck release status\n<\/user_message>/);
});

test('cross-thread recent_work brief, redacted active_routines, and memory topic index', () => {
  const { result: bot } = upsertBot({
    name: 'Orion',
    label: 'Research Analyst',
    instructions: 'Investigate systems and report findings.'
  });
  const { result: peer } = upsertBot({ name: 'Quill', label: 'Docs Writer' });
  const { result: sub } = createBotSubthread({ botId: bot.id, title: 'Cache Investigation', kind: 'task' });
  const { result: grp } = upsertGroup({ name: 'Design Sync', memberIds: [bot.id, peer.id] });

  const now = new Date('2026-11-23T18:00:00Z');
  const twoHoursAgo = '2026-11-23T16:00:00Z';
  const threeDaysAgo = '2026-11-20T12:00:00Z';

  // Seed recent sub-thread reply, group reply, worklog, and an expired old entry
  mutateState((s) => {
    const b = s.bots.find((x) => x.id === bot.id);
    b.subthreads[0].messages.push({
      id: 'm1',
      role: 'bot',
      fromBotId: bot.id,
      text: 'Found 3x speedup with prefix split.',
      timestamp: twoHoursAgo
    });
    const g = s.groups.find((x) => x.id === grp.id);
    g.messages.push({
      id: 'm2',
      role: 'bot',
      fromBotId: bot.id,
      text: 'Agreed to adopt XML tags.',
      timestamp: twoHoursAgo
    });
    g.messages.push({ id: 'm_old', role: 'bot', fromBotId: bot.id, text: 'Very old note', timestamp: threeDaysAgo });
    s.routines.push(
      {
        id: 'rt_enabled',
        botId: bot.id,
        name: 'API Monitor',
        triggerType: 'interval',
        intervalMinutes: 30,
        accessMode: 'read_only',
        quietWhenIdle: true,
        doneWhen: 'Incident resolved',
        prompt: 'Check status with Bearer sk-secret-1234567890abcdef123456',
        enabled: true
      },
      {
        id: 'rt_paused',
        botId: bot.id,
        name: 'Paused Check',
        triggerType: 'cron',
        cronExpression: '0 9 * * *',
        prompt: 'Should not appear',
        enabled: false
      }
    );
  });
  appendBotWorklog(bot.id, {
    type: 'routine',
    title: 'Morning Brief',
    summary: 'All systems nominal.',
    status: 'completed'
  });
  addBotMemory(bot.id, { category: 'fact', topic: 'pricing', content: 'Enterprise tier starts at $500/mo' });
  addBotMemory(bot.id, {
    category: 'fact',
    topic: 'deployments',
    content: 'Deploy freeze every Friday',
    expiresAt: '2026-12-31'
  });

  const st = loadState();
  const freshBot = st.bots.find((b) => b.id === bot.id);
  const compiled = compileBotPrompt(freshBot, 'What happened today?', {
    allBots: st.bots,
    routines: st.routines,
    groups: st.groups,
    currentThreadId: bot.id,
    timezone: 'UTC',
    now
  });

  assert.match(compiled.volatile, /<recent_work>[\s\S]*Cache Investigation[\s\S]*Found 3x speedup/);
  assert.match(compiled.volatile, /<recent_work>[\s\S]*Design Sync[\s\S]*Agreed to adopt XML tags/);
  assert.doesNotMatch(compiled.volatile, /Very old note/);

  assert.match(compiled.volatile, /<active_routines>[\s\S]*API Monitor[\s\S]*Incident resolved/);
  assert.doesNotMatch(compiled.volatile, /sk-secret-1234567890abcdef123456/);
  assert.match(compiled.volatile, /\[redacted-secret\]/);
  assert.doesNotMatch(compiled.volatile, /Paused Check/);

  assert.match(compiled.volatile, /until:2026-12-31/);
  assert.match(compiled.volatile, /Available topic notes.*deployments \(1\), pricing \(1\)/);

  // Excluding current subthread prevents echoing the active thread back into recent_work
  const inSub = compileBotPrompt(freshBot, 'Continue', {
    allBots: st.bots,
    routines: st.routines,
    groups: st.groups,
    currentThreadId: sub.id,
    timezone: 'UTC',
    now
  });
  assert.doesNotMatch(inSub.volatile, /Cache Investigation/);
});

test('composeFollowUpPrompt splits bare, volatile-only, stable-changed, and 8-turn re-anchor updates, and agent markdown stays cache-stable', () => {
  const { result: bot } = upsertBot({
    name: 'Miso',
    label: 'Ops Helper',
    instructions: 'Keep routines tidy and concise.',
    antiJobs: ['delete production backups']
  });
  addBotMemory(bot.id, { category: 'rule', content: 'Always pin critical notes', pinned: true });
  addBotMemory(bot.id, { category: 'fact', content: 'Unpinned volatile note for testing', pinned: false });

  const state = loadState();
  const freshBot = state.bots.find((b) => b.id === bot.id);
  const baseOpts = {
    sharedMemory: state.sharedMemory,
    allBots: state.bots,
    routines: state.routines,
    groups: state.groups,
    currentThreadId: bot.id,
    timezone: 'UTC',
    now: new Date('2026-11-23T12:00:00Z')
  };
  const digests = computePromptDigests(freshBot, baseOpts);

  // 1. Bare follow-up when nothing changed
  const bare = composeFollowUpPrompt({
    bot: freshBot,
    prompt: 'Quick check',
    existingBinding: { ...digests, turnsSinceFull: 2 },
    currentDigests: digests,
    state,
    ...baseOpts
  });
  assert.equal(bare.mode, 'bare');
  assert.equal(bare.turnsSinceFull, 3);
  assert.equal(bare.text, 'Quick check');

  // 2. Volatile-only update when only volatile digest changed (e.g. next calendar day)
  const nextDayDigests = computePromptDigests(freshBot, { ...baseOpts, now: new Date('2026-11-24T12:00:00Z') });
  const vol = composeFollowUpPrompt({
    bot: freshBot,
    prompt: 'Morning check',
    existingBinding: { ...digests, turnsSinceFull: 3 },
    currentDigests: nextDayDigests,
    state,
    ...baseOpts,
    now: new Date('2026-11-24T12:00:00Z')
  });
  assert.equal(vol.mode, 'volatile');
  assert.equal(vol.turnsSinceFull, 4);
  assert.match(vol.text, /<volatile_context_update bot="Miso">/);
  assert.match(vol.text, /2026-11-24/);

  // 3. Periodic re-anchor after RE_ANCHOR_AFTER_TURNS bare turns resets counter to 0
  const reAnchored = composeFollowUpPrompt({
    bot: freshBot,
    prompt: 'Still here?',
    existingBinding: { ...digests, turnsSinceFull: RE_ANCHOR_AFTER_TURNS },
    currentDigests: digests,
    state,
    ...baseOpts
  });
  assert.equal(reAnchored.mode, 'reanchor');
  assert.equal(reAnchored.turnsSinceFull, 0);
  assert.match(reAnchored.text, /<context_refresh bot="Miso"/);
  assert.match(reAnchored.text, /Periodic context refresh/);

  // 4. Antigravity agent profile stays cache-stable (includes pinned memory & working contract, omits unpinned volatile notes)
  const md1 = renderAgentMarkdown(freshBot, state.sharedMemory, state.bots);
  assert.match(md1, /Working contract \(GravityBot on Antigravity\)/);
  assert.match(md1, /Always pin critical notes/);
  assert.doesNotMatch(md1, /Unpinned volatile note for testing/);
  assert.match(md1, /never native `ask_question`/);
  assert.match(md1, /never native `schedule`/);
  assert.match(md1, /commandExecutionPolicy: auto/);

  // 5. Chat-only (off) and Browser-only Bots keep commandExecutionPolicy: auto so PreToolUse can allow
  // connected Antigravity plugin CLIs (e.g. gmail) while strictly denying all other shell commands
  const offBot = { ...freshBot, computer: { ...(freshBot.computer || {}), mode: 'off' } };
  const browserBot = { ...freshBot, computer: { ...(freshBot.computer || {}), mode: 'browser' } };
  assert.match(renderAgentMarkdown(offBot, state.sharedMemory, state.bots), /commandExecutionPolicy: auto/);
  assert.match(renderAgentMarkdown(browserBot, state.sharedMemory, state.bots), /commandExecutionPolicy: auto/);
});
