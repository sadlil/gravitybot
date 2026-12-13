import test from 'node:test';
import assert from 'node:assert/strict';
import { setupTestEnv, waitFor } from './helpers.mjs';

const env = setupTestEnv('gb-routines-');
test.after(() => env.cleanup());

const { findBot, loadState, mutateState, upsertBot } = await import('../src/store/index.mjs');
const {
  decorateRoutine,
  deleteRoutine,
  finishRunRecord,
  humanizeCron,
  matchesCron,
  minIntervalMinutes,
  nextRunAt,
  projectUpcomingRuns,
  rotateWebhookKey,
  RoutineScheduler,
  setRoutineEnabled,
  startRunRecord,
  upsertRoutine
} = await import('../src/routines/index.mjs');
const { runRoutineNow } = await import('../src/runtime/executor.mjs');

test('cron matching, nextRunAt, humanizeCron, and interval guard', () => {
  assert.equal(matchesCron('30 9 * * 1-5', new Date('2026-11-23T09:30:00Z'), 'UTC'), true);
  assert.equal(matchesCron('30 9 * * 1-5', new Date('2026-11-22T09:30:00Z'), 'UTC'), false);
  assert.equal(humanizeCron('0 9 * * 1-5'), 'Every weekday at 9:00 AM');
  assert.equal(minIntervalMinutes('*/15 * * * *'), 15);
  assert.equal(minIntervalMinutes('* * * * *'), 1);

  const next = nextRunAt('0 9 * * 1-5', 'UTC', new Date('2026-11-22T12:00:00Z'));
  assert.equal(next, '2026-11-23T09:00:00.000Z');

  // DST spring-forward Sunday (2026-03-08 in America/New_York is 23h): must not skip 00:30 Monday
  const dstNext = nextRunAt('30 0 * * 1', 'America/New_York', new Date('2026-03-08T05:00:00Z'));
  assert.equal(dstNext, '2026-03-09T04:30:00.000Z');
});

test('routine CRUD enforces >=5m cadence and supports webhook key rotation and toggle', () => {
  const { result: bot } = upsertBot({ name: 'Timer' });
  assert.throws(
    () => upsertRoutine({ name: 'Too fast', botId: bot.id, prompt: 'Ping', cronExpression: '* * * * *' }),
    /5 minutes apart/
  );

  const { state, result: wh } = upsertRoutine({
    name: 'Deploy hook',
    botId: bot.id,
    prompt: 'Inspect deploy',
    triggerType: 'webhook'
  });
  assert.ok(wh.webhookKey.startsWith('gbw_'));
  const decorated = decorateRoutine(wh, state.settings);
  assert.equal(decorated.webhookPath, `/api/webhook/${wh.id}`);

  const { result: rotated } = rotateWebhookKey(wh.id);
  assert.notEqual(rotated.webhookKey, wh.webhookKey);

  const { result: paused } = setRoutineEnabled(wh.id, false);
  assert.equal(paused.enabled, false);

  deleteRoutine(wh.id);
});

test('interval & once triggers, 7-day timeline projection, quiet check-ins, needs_input, auto-pause, and downtime skip', async () => {
  process.env.GRAVITYBOT_DRY_RUN = '1';
  process.env.GRAVITYBOT_DRY_RUN_FAST = '1';

  const { result: bot } = upsertBot({ name: 'Sentinel', instructions: 'Monitor CI and PRs.' });

  // Interval (<5m rejected, >=5m accepted)
  assert.throws(
    () =>
      upsertRoutine({
        name: 'Fast interval',
        botId: bot.id,
        prompt: 'Check',
        triggerType: 'interval',
        intervalMinutes: 2
      }),
    /5 minutes apart/
  );
  const { result: iv } = upsertRoutine({
    name: 'CI check-in',
    botId: bot.id,
    prompt: 'Check CI [DRY_NOTHING_NEW]',
    triggerType: 'interval',
    intervalMinutes: 30,
    accessMode: 'read_only',
    quietWhenIdle: true
  });
  const decIv = decorateRoutine(iv, loadState().settings, loadState().bots);
  assert.match(decIv.sentence, /Every 30 minutes, Sentinel runs "CI check-in" \(read-only check-in, quiet when idle\)/);

  // Quiet check-in produces succeeded_quiet, increments skippedSilentCount, and leaves chat clean
  const msgCountBefore = findBot(loadState(), bot.id).messages.length;
  await runRoutineNow(iv.id, { trigger: 'test' });
  await waitFor(() => loadState().routines.find((r) => r.id === iv.id && r.lastRunStatus === 'succeeded_quiet'), {
    message: 'Quiet routine did not complete'
  });
  const afterQuiet = loadState();
  const freshIv = afterQuiet.routines.find((r) => r.id === iv.id);
  assert.equal(freshIv.lastRunStatus, 'succeeded_quiet');
  assert.equal(freshIv.skippedSilentCount, 1);
  assert.equal(findBot(afterQuiet, bot.id).messages.length, msgCountBefore);
  assert.equal(findBot(afterQuiet, bot.id).unreadCount, 0);

  // NEEDS INPUT promotion
  const { result: askRt } = upsertRoutine({
    name: 'Branch check',
    botId: bot.id,
    prompt: 'Check release branch [DRY_NEEDS_INPUT: Should I target staging or canary?]',
    triggerType: 'cron',
    cronExpression: '0 9 * * 1-5'
  });
  await runRoutineNow(askRt.id, { trigger: 'test' });
  await waitFor(() => loadState().routines.find((r) => r.id === askRt.id && r.health === 'needs_input'), {
    message: 'Routine did not enter needs_input state'
  });
  const freshAsk = loadState().routines.find((r) => r.id === askRt.id);
  assert.equal(freshAsk.health, 'needs_input');
  assert.equal(freshAsk.needsInputQuestion, 'Should I target staging or canary?');

  // 10 consecutive failures -> auto-pause, then re-enable resets health & failure counter
  for (let i = 0; i < 10; i++) {
    const { result: run } = startRunRecord(askRt.id, { trigger: 'cron' });
    mutateState((s) => {
      finishRunRecord(s, askRt.id, run.id, { status: 'failed', error: `Error #${i + 1}` });
    });
  }
  const autoPaused = loadState().routines.find((r) => r.id === askRt.id);
  assert.equal(autoPaused.enabled, false);
  assert.equal(autoPaused.health, 'auto_paused');
  assert.equal(autoPaused.consecutiveFailures, 10);

  const { result: resumed } = setRoutineEnabled(askRt.id, true);
  assert.equal(resumed.enabled, true);
  assert.equal(resumed.health, 'ok');
  assert.equal(resumed.consecutiveFailures, 0);

  // One-time routine + 7-day timeline projection
  const futureRun = new Date(Date.now() + 2 * 3600_000).toISOString();
  const { result: onceRt } = upsertRoutine({
    name: 'Follow up PR #88',
    botId: bot.id,
    prompt: 'Verify PR #88 green',
    triggerType: 'once',
    runAt: futureRun
  });
  const timeline = projectUpcomingRuns(loadState(), { days: 7 });
  assert.ok(timeline.totalCount >= 3, '7-day timeline projects interval, cron, and once runs');
  assert.ok(timeline.days.some((d) => d.items.some((it) => it.routineId === onceRt.id)));

  // Downtime catch-up skip (>5m gap between scheduler ticks skips missed once window)
  const sched = new RoutineScheduler();
  const t0 = new Date(Date.parse(futureRun) - 10 * 60_000);
  const tWake = new Date(Date.parse(futureRun) + 30 * 60_000); // 40m sleep across futureRun
  await sched.tick(t0);
  const wakeFired = await sched.tick(tWake);
  assert.equal(wakeFired.length, 0, 'Wake tick after >5m sleep skips catch-up storm');
  const skippedOnce = loadState().routines.find((r) => r.id === onceRt.id);
  assert.equal(skippedOnce.enabled, false);
  assert.equal(skippedOnce.health, 'auto_paused');
});
