import test from 'node:test';
import assert from 'node:assert/strict';
import { setupTestEnv } from './helpers.mjs';

const env = setupTestEnv('gb-routines-');
test.after(() => env.cleanup());

const { upsertBot } = await import('../src/store/index.mjs');
const {
  decorateRoutine,
  deleteRoutine,
  humanizeCron,
  matchesCron,
  minIntervalMinutes,
  nextRunAt,
  rotateWebhookKey,
  setRoutineEnabled,
  upsertRoutine
} = await import('../src/routines/index.mjs');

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
  assert.throws(() => upsertRoutine({ name: 'Too fast', botId: bot.id, prompt: 'Ping', cronExpression: '* * * * *' }), /5 minutes apart/);

  const { state, result: wh } = upsertRoutine({ name: 'Deploy hook', botId: bot.id, prompt: 'Inspect deploy', triggerType: 'webhook' });
  assert.ok(wh.webhookKey.startsWith('gbw_'));
  const decorated = decorateRoutine(wh, state.settings);
  assert.equal(decorated.webhookPath, `/api/webhook/${wh.id}`);

  const { result: rotated } = rotateWebhookKey(wh.id);
  assert.notEqual(rotated.webhookKey, wh.webhookKey);

  const { result: paused } = setRoutineEnabled(wh.id, false);
  assert.equal(paused.enabled, false);

  deleteRoutine(wh.id);
});
