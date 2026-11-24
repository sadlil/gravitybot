import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setupTestEnv, wait } from './helpers.mjs';

const env = setupTestEnv('gb-runtime-');
test.after(() => env.cleanup());

const {
  answerQuestionCard,
  appendMessage,
  bindConversation,
  createBotSubthread,
  createQuestionCard,
  findBot,
  findGroup,
  findThread,
  loadState,
  mutateState,
  upsertBot,
  upsertGroup
} = await import('../src/store/index.mjs');
const { createApprovalCard } = await import('../src/approvals/index.mjs');
const { parseTranscriptTurns } = await import('../src/runtime/transcript.mjs');
const {
  cancelThreadTurns,
  delegateTaskToSubthread,
  drainPendingDispatches,
  findMentionedBots,
  formatAgentApiError,
  handoffBetweenBots,
  sendChatMessage,
  syncConversationTranscript,
  syncPendingTurns
} = await import('../src/runtime/executor.mjs');

test('transcript parser extracts tool steps, final reply, and stores only files (not links) in library', () => {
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
  assert.equal(turns[0].libraryItems.length, 1);
  assert.equal(turns[0].libraryItems[0].kind, 'file');
  assert.equal(turns[0].libraryItems[0].path, '/tmp/report.md');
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

test('follow-up SYSTEM_MESSAGE turns from send-message split cleanly and deliver without getting stuck', () => {
  const convId = 'conv-followup-sysmsg';
  const logsDir = join(env.brainDir, convId, '.system_generated', 'logs');
  mkdirSync(logsDir, { recursive: true });
  const transcriptFile = join(logsDir, 'transcript_full.jsonl');
  const lines = [
    { step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: '2026-11-23T16:43:00Z', content: 'Check email' },
    { step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', tool_calls: [{ name: 'list_plugin_accounts', args: {} }] },
    { step_index: 2, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: '2026-11-23T16:43:03Z', content: 'Add Gmail first.' },
    // Low-priority host notice must NOT split turns
    { step_index: 3, source: 'SYSTEM', type: 'SYSTEM_MESSAGE', status: 'DONE', content: '[Message] priority=MESSAGE_PRIORITY_LOW content=[BROWSER_HOST_FACTS]' },
    // Real follow-up message sent via `agentapi send-message`
    { step_index: 4, source: 'SYSTEM', type: 'SYSTEM_MESSAGE', status: 'DONE', created_at: '2026-11-23T16:59:11Z', content: '<SYSTEM_MESSAGE>\n[Message] timestamp=2026-11-23T16:59:11Z sender=system priority=MESSAGE_PRIORITY_HIGH content=okay added.\n</SYSTEM_MESSAGE>' },
    { step_index: 5, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', tool_calls: [{ name: 'run_command', args: { toolSummary: 'Verify Gmail CLI' } }] },
    { step_index: 6, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: '2026-11-23T16:59:24Z', content: 'Gmail is installed — please sign in.' }
  ];
  writeFileSync(transcriptFile, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');

  const turns = parseTranscriptTurns(convId, { transcriptPath: transcriptFile });
  assert.equal(turns.length, 2);
  assert.equal(turns[0].finalReply, 'Add Gmail first.');
  assert.equal(turns[1].userStepIndex, 4);
  assert.equal(turns[1].finalStepIndex, 6);
  assert.equal(turns[1].finalReply, 'Gmail is installed — please sign in.');

  // Wire a bot with a running turn 1 pointing at this conversation and verify syncConversationTranscript delivers it cleanly
  const { result: bot } = upsertBot({ name: 'FollowUpBot', instructions: 'Test follow-ups' });
  const { result: actMsg } = appendMessage(bot.id, {
    role: 'activity',
    fromBotId: bot.id,
    text: '',
    conversationId: convId,
    activity: { state: 'working', startedAt: '2026-11-23T16:59:11Z', finishedAt: null, steps: [] }
  });
  mutateState((s) => {
    const b = bindConversation(convId, { botId: bot.id, kind: 'direct', transcriptPath: transcriptFile }).result;
    b.turns = [
      { id: 't0', expectedTurnIndex: 0, status: 'done', deliveredStepIndex: 2, matchedUserStepIndex: 0 },
      {
        id: 't1',
        expectedTurnIndex: 1,
        afterStepIndex: 2,
        activityMsgId: actMsg.id,
        targetThreadId: bot.id,
        targetType: 'bot',
        botId: bot.id,
        startedAt: '2026-11-23T16:59:11Z',
        status: 'running',
        syncedStepCount: 0
      }
    ];
    findBot(s, bot.id).status = 'working';
  });

  const synced = syncConversationTranscript(convId);
  assert.equal(synced?.length, 1);
  assert.equal(synced[0].status, 'done');

  const updatedBot = findBot(loadState(), bot.id);
  assert.equal(updatedBot.status, 'idle');
  assert.equal(updatedBot.messages.find((m) => m.id === actMsg.id)?.activity?.state, 'done');
  assert.ok(updatedBot.messages.some((m) => m.role === 'bot' && m.text === 'Gmail is installed — please sign in.'));
});

test('stopped silent turns and orphaned working activities finalize cleanly instead of hanging', () => {
  const convId = 'conv-silent-stop';
  const logsDir = join(env.brainDir, convId, '.system_generated', 'logs');
  mkdirSync(logsDir, { recursive: true });
  const transcriptFile = join(logsDir, 'transcript_full.jsonl');
  writeFileSync(
    transcriptFile,
    [
      JSON.stringify({ step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: '2026-11-23T17:00:00Z', content: 'Run check' }),
      JSON.stringify({ step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', tool_calls: [{ name: 'read_file', args: { Path: '/tmp/a.txt' } }] })
    ].join('\n') + '\n'
  );

  const { result: bot } = upsertBot({ name: 'RecoveryBot', instructions: 'Recover stuck turns' });
  const oldTs = new Date(Date.now() - 30_000).toISOString();
  const { result: stopAct } = appendMessage(bot.id, {
    role: 'activity',
    fromBotId: bot.id,
    text: '',
    conversationId: convId,
    activity: { state: 'working', startedAt: oldTs, finishedAt: null, steps: [] }
  });
  const { result: orphanAct } = appendMessage(bot.id, {
    role: 'activity',
    fromBotId: bot.id,
    text: '',
    conversationId: 'conv-gone',
    activity: { state: 'working', startedAt: oldTs, finishedAt: null, steps: [] }
  });

  mutateState((s) => {
    const b = bindConversation(convId, { botId: bot.id, kind: 'direct', transcriptPath: transcriptFile }).result;
    b.turns = [
      {
        id: 't_stop',
        expectedTurnIndex: 0,
        afterStepIndex: -1,
        activityMsgId: stopAct.id,
        targetThreadId: bot.id,
        targetType: 'bot',
        botId: bot.id,
        startedAt: oldTs,
        status: 'running',
        syncedStepCount: 0
      }
    ];
    findBot(s, bot.id).status = 'working';
  });

  // Stop hook fires before any prose reply -> marks stopSeenAt
  syncConversationTranscript(convId, { stopped: true });
  const afterStop = loadState().conversationBindings[convId].turns[0];
  assert.ok(afterStop.stopSeenAt);

  // Simulate grace period elapsed -> syncPendingTurns finalizes both the stopped turn and the orphaned activity
  mutateState((s) => {
    s.conversationBindings[convId].turns[0].stopSeenAt = new Date(Date.now() - 10_000).toISOString();
  });
  syncPendingTurns();

  const finalState = loadState();
  const finalBot = findBot(finalState, bot.id);
  assert.equal(finalState.conversationBindings[convId].turns[0].status, 'done');
  assert.equal(finalBot.status, 'idle');
  assert.equal(finalBot.messages.find((m) => m.id === stopAct.id)?.activity?.state, 'done');
  assert.equal(finalBot.messages.find((m) => m.id === orphanAct.id)?.activity?.state, 'done');
});

test('MCP bot-to-bot handoff queues cleanly when LS env is absent, drains in sidecar, and formats agentapi errors concisely', async () => {
  // 1. Verbose execFile error never leaks full CLI args or system prompt
  const concise = formatAgentApiError(
    new Error('Command failed: /bin/agentapi new-conversation --profile=bot-pixel -- <identity>HUGE PROMPT</identity>'),
    '{"error":"ANTIGRAVITY_LS_ADDRESS is not set"}',
    ''
  );
  assert.doesNotMatch(concise, /Command failed:/);
  assert.doesNotMatch(concise, /HUGE PROMPT/);
  assert.match(concise, /GravityBot Studio is open/i);

  // 2. Simulate MCP process (non-dry-run without ANTIGRAVITY_LS_ADDRESS) calling handoffBetweenBots
  const { result: sender } = upsertBot({ name: 'SenderBot', instructions: 'Delegate tasks.' });
  const { result: receiver } = upsertBot({ name: 'ReceiverBot', instructions: 'Handle delegated tasks.' });

  const prevDry = process.env.GRAVITYBOT_DRY_RUN;
  const prevAddr = process.env.ANTIGRAVITY_LS_ADDRESS;
  delete process.env.GRAVITYBOT_DRY_RUN;
  delete process.env.ANTIGRAVITY_LS_ADDRESS;
  try {
    const handoffRes = await handoffBetweenBots({
      fromBotId: sender.id,
      toBotId: receiver.id,
      message: 'Please run hourly health check',
      expectReply: true
    });
    assert.equal(handoffRes.ok, true);
    assert.equal(handoffRes.launch.queued, true);
    assert.equal(loadState().pendingDispatches.length, 1);
    // Zero error messages dumped onto recipient Bot
    const recvBeforeDrain = findBot(loadState(), receiver.id);
    assert.equal(recvBeforeDrain.messages.some((m) => m.kind === 'error'), false);
  } finally {
    if (prevDry !== undefined) process.env.GRAVITYBOT_DRY_RUN = prevDry;
    if (prevAddr !== undefined) process.env.ANTIGRAVITY_LS_ADDRESS = prevAddr;
  }

  // 3. Studio sidecar drains pendingDispatches and wakes ReceiverBot cleanly (in dry-run mode)
  const drained = await drainPendingDispatches();
  assert.equal(drained.length, 1);
  assert.equal(drained[0].ok, true);
  assert.equal(loadState().pendingDispatches.length, 0);
  await wait(140);
  const recvAfter = findBot(loadState(), receiver.id);
  assert.equal(recvAfter.status, 'idle');
  assert.equal(recvAfter.messages.some((m) => m.kind === 'error'), false);
});
