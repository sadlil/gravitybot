import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setupTestEnv, wait } from './helpers.mjs';

const env = setupTestEnv('gb-runtime-');
test.after(() => env.cleanup());

const {
  answerQuestionCard,
  createBotSubthread,
  createQuestionCard,
  findBot,
  findGroup,
  findThread,
  loadState,
  upsertBot,
  upsertGroup
} = await import('../src/store/index.mjs');
const { createApprovalCard } = await import('../src/approvals/index.mjs');
const { parseTranscriptTurns } = await import('../src/runtime/transcript.mjs');
const { cancelThreadTurns, delegateTaskToSubthread, findMentionedBots, sendChatMessage } = await import('../src/runtime/executor.mjs');

test('transcript parser extracts tool steps, final reply, and library files/links', () => {
  const convId = 'conv-transcript-sample';
  const logsDir = join(env.brainDir, convId, '.system_generated', 'logs');
  mkdirSync(logsDir, { recursive: true });
  const lines = [
    { step_index: 0, type: 'USER_INPUT', created_at: '2026-11-22T10:00:00Z', content: 'Check status' },
    { step_index: 1, type: 'PLANNER_RESPONSE', source: 'MODEL', status: 'DONE', tool_calls: [{ name: 'write_file', args: { Path: '/tmp/report.md' } }] },
    { step_index: 2, type: 'PLANNER_RESPONSE', source: 'MODEL', status: 'DONE', content: 'Created report.md — see https://antigravity.google/docs' }
  ];
  writeFileSync(join(logsDir, 'transcript_full.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n') + '\n');

  const turns = parseTranscriptTurns(convId);
  assert.equal(turns.length, 1);
  assert.equal(turns[0].steps[0].label, 'Created report.md');
  assert.match(turns[0].finalReply, /Created report\.md/);
  assert.equal(turns[0].libraryItems.length, 2);
});

test('mention detection finds @name and @id while excluding sender', () => {
  const bots = [
    { id: 'bot-atlas', name: 'Atlas' },
    { id: 'bot-scout', name: 'Scout' }
  ];
  const found = findMentionedBots(bots, 'Hey @Scout please review @bot-atlas notes', 'bot-atlas');
  assert.deepEqual(found.map((b) => b.id), ['bot-scout']);
});

test('transcript parser resolves explicit hook transcriptPath outside default brain dir', () => {
  const customDir = join(env.root, 'antigravity-ide', 'brain', 'conv-ide-1', '.system_generated', 'logs');
  mkdirSync(customDir, { recursive: true });
  const explicit = join(customDir, 'transcript.jsonl');
  const lines = [
    { step_index: 0, type: 'USER_INPUT', created_at: '2026-11-22T11:00:00Z', content: 'Run IDE check' },
    { step_index: 1, type: 'PLANNER_RESPONSE', source: 'MODEL', status: 'DONE', content: 'IDE check passed.' }
  ];
  writeFileSync(explicit, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');

  const turns = parseTranscriptTurns('conv-ide-1', { transcriptPath: explicit });
  assert.equal(turns.length, 1);
  assert.equal(turns[0].finalReply, 'IDE check passed.');
});

test('compact transcript hydrates truncated_fields from transcript_full.jsonl', () => {
  const convId = 'conv-truncated-1';
  const logsDir = join(env.brainDir, convId, '.system_generated', 'logs');
  mkdirSync(logsDir, { recursive: true });
  writeFileSync(
    join(logsDir, 'transcript.jsonl'),
    [
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: 'Summarize' }),
      JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', source: 'MODEL', status: 'DONE', content: 'Trunc...', truncated_fields: ['content'] })
    ].join('\n') + '\n'
  );
  writeFileSync(
    join(logsDir, 'transcript_full.jsonl'),
    [
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: 'Summarize' }),
      JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', source: 'MODEL', status: 'DONE', content: 'Full untruncated summary reply.' })
    ].join('\n') + '\n'
  );

  const turns = parseTranscriptTurns(convId);
  assert.equal(turns[0].finalReply, 'Full untruncated summary reply.');
});

test('worklog transitions to completed, group approvals surface in group thread, and cancelThreadTurns stops runs', async () => {
  const { result: b1 } = upsertBot({ name: 'Alpha', instructions: 'Build features' });
  const { result: b2 } = upsertBot({ name: 'Beta', instructions: 'Review code' });
  const { result: grp } = upsertGroup({ name: 'Squad', memberIds: [b1.id, b2.id] });

  await sendChatMessage({ threadId: b1.id, text: 'Draft release checklist' });
  await wait(140);
  const alphaAfter = findBot(loadState(), b1.id);
  assert.equal(alphaAfter.worklog[0].status, 'completed');

  // Group approval card appears in both the group transcript and the Bot's direct transcript
  const { result: apr } = createApprovalCard({
    botId: b1.id,
    threadId: grp.id,
    toolName: 'run_command',
    title: 'Push commits',
    target: 'git push origin main'
  });
  assert.ok(findGroup(loadState(), grp.id).messages.some((m) => m.role === 'approval' && m.approvalId === apr.id));

  // Cancel running turn on Beta
  await sendChatMessage({ threadId: b2.id, text: 'Deploy to production now' });
  await wait(50);
  const cancelled = cancelThreadTurns(b2.id);
  assert.ok(cancelled.stoppedCount >= 1);
  assert.equal(findBot(loadState(), b2.id).status, 'idle');
});

test('sub-thread delegation posts linked task card, smart group room routes by expertise & RoomHold, and QuestionCard records answers', async () => {
  process.env.GRAVITYBOT_DRY_RUN = '1';
  process.env.GRAVITYBOT_DRY_RUN_FAST = '1';

  const { result: sqlBot } = upsertBot({
    name: 'PostgresPro',
    label: 'Database & SQL migrations',
    instructions: 'Optimize SQL queries, indexes, and Postgres schema.'
  });
  const { result: uiBot } = upsertBot({
    name: 'DesignKit',
    label: 'CSS & Accessibility',
    instructions: 'Audit CSS layouts, contrast, and dialog focus.'
  });

  // 1. Sub-thread creation + task delegation posts task_link in origin chat and completes cleanly
  const { result: topicSub } = createBotSubthread({ botId: sqlBot.id, title: 'Index audit', kind: 'topic' });
  assert.equal(findThread(loadState(), topicSub.id)?.type, 'subthread');

  const delRes = await delegateTaskToSubthread({
    botId: sqlBot.id,
    title: 'Analyze slow query',
    prompt: 'Inspect pg_stat_statements for slow joins',
    originThreadId: sqlBot.id
  });
  await wait(120);
  const sAfterDel = loadState();
  const originLink = findBot(sAfterDel, sqlBot.id).messages.find((m) => m.id === delRes.linkMessage.id);
  assert.equal(originLink.role, 'task_link');
  assert.equal(originLink.taskStatus, 'completed');
  assert.ok(originLink.summary.length > 0);

  // 2. Smart group room routing: smart match, mentions-only quiet mode, and pausedBotIds (RoomHold)
  const { result: room } = upsertGroup({
    name: 'Architecture Room',
    memberIds: [sqlBot.id, uiBot.id],
    responderMode: 'smart',
    leadBotId: sqlBot.id
  });

  const uiTurn = await sendChatMessage({ threadId: room.id, text: 'Check CSS contrast and dialog accessibility' });
  assert.deepEqual(uiTurn.responders, [uiBot.id], 'Smart mode wakes CSS specialist for accessibility message');
  await wait(120);

  // Put uiBot on RoomHold -> unmentioned CSS message falls back to active member (sqlBot), but explicit @DesignKit still wakes uiBot
  upsertGroup({ id: room.id, pausedBotIds: [uiBot.id] });
  const heldTurn = await sendChatMessage({ threadId: room.id, text: 'Another CSS layout question' });
  assert.deepEqual(heldTurn.responders, [sqlBot.id]);
  await wait(120);

  const explicitHeld = await sendChatMessage({ threadId: room.id, text: '@DesignKit please chime in' });
  assert.deepEqual(explicitHeld.responders, [uiBot.id]);
  await wait(120);

  // Mentions-only mode stays quiet when nobody is @mentioned
  upsertGroup({ id: room.id, responderMode: 'mentions', pausedBotIds: [] });
  const quietTurn = await sendChatMessage({ threadId: room.id, text: 'Just dropping a note for later' });
  assert.equal(quietTurn.mode, 'group-quiet');
  assert.equal(quietTurn.launches.length, 0);

  // 3. Structured QuestionCard lifecycle
  const { result: qCard } = createQuestionCard({
    botId: sqlBot.id,
    threadId: sqlBot.id,
    question: 'Which migration strategy do you prefer?',
    options: ['Expand/contract', 'In-place index concurrently']
  });
  assert.equal(qCard.status, 'pending');
  const { result: answered } = answerQuestionCard(qCard.id, 'Expand/contract');
  assert.equal(answered.status, 'answered');
  assert.equal(answered.answer, 'Expand/contract');
});
