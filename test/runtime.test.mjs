import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setupTestEnv, waitFor } from './helpers.mjs';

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
    {
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      source: 'MODEL',
      status: 'DONE',
      tool_calls: [{ name: 'write_file', args: { Path: '/tmp/report.md' } }]
    },
    {
      step_index: 2,
      type: 'PLANNER_RESPONSE',
      source: 'MODEL',
      status: 'DONE',
      content: 'Created report.md — see https://antigravity.google/docs'
    }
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
  assert.deepEqual(
    found.map((b) => b.id),
    ['bot-scout']
  );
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
      JSON.stringify({
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        source: 'MODEL',
        status: 'DONE',
        content: 'Trunc...',
        truncated_fields: ['content']
      })
    ].join('\n') + '\n'
  );
  writeFileSync(
    join(logsDir, 'transcript_full.jsonl'),
    [
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: 'Summarize' }),
      JSON.stringify({
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        source: 'MODEL',
        status: 'DONE',
        content: 'Full untruncated summary reply.'
      })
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
  const alphaAfter = await waitFor(() => {
    const b = findBot(loadState(), b1.id);
    return b?.worklog?.[0]?.status === 'completed' ? b : null;
  });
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
  await waitFor(() => findBot(loadState(), b2.id)?.status !== 'idle');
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
  const originLink = await waitFor(() => {
    const msg = findBot(loadState(), sqlBot.id)?.messages.find((m) => m.id === delRes.linkMessage.id);
    return msg?.taskStatus === 'completed' ? msg : null;
  });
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
  await waitFor(() => findBot(loadState(), uiBot.id)?.status === 'idle');

  // Put uiBot on RoomHold -> unmentioned CSS message falls back to active member (sqlBot), but explicit @DesignKit still wakes uiBot
  upsertGroup({ id: room.id, pausedBotIds: [uiBot.id] });
  const heldTurn = await sendChatMessage({ threadId: room.id, text: 'Another CSS layout question' });
  assert.deepEqual(heldTurn.responders, [sqlBot.id]);
  await waitFor(() => findBot(loadState(), sqlBot.id)?.status === 'idle');

  const explicitHeld = await sendChatMessage({ threadId: room.id, text: '@DesignKit please chime in' });
  assert.deepEqual(explicitHeld.responders, [uiBot.id]);
  await waitFor(() => findBot(loadState(), uiBot.id)?.status === 'idle');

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
    {
      step_index: 0,
      source: 'USER_EXPLICIT',
      type: 'USER_INPUT',
      status: 'DONE',
      created_at: '2026-11-23T16:43:00Z',
      content: 'Check email'
    },
    {
      step_index: 1,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      tool_calls: [{ name: 'list_plugin_accounts', args: {} }]
    },
    {
      step_index: 2,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-11-23T16:43:03Z',
      content: 'Add Gmail first.'
    },
    // Low-priority host notice must NOT split turns
    {
      step_index: 3,
      source: 'SYSTEM',
      type: 'SYSTEM_MESSAGE',
      status: 'DONE',
      content: '[Message] priority=MESSAGE_PRIORITY_LOW content=[BROWSER_HOST_FACTS]'
    },
    // Real follow-up message sent via `agentapi send-message`
    {
      step_index: 4,
      source: 'SYSTEM',
      type: 'SYSTEM_MESSAGE',
      status: 'DONE',
      created_at: '2026-11-23T16:59:11Z',
      content:
        '<SYSTEM_MESSAGE>\n[Message] timestamp=2026-11-23T16:59:11Z sender=system priority=MESSAGE_PRIORITY_HIGH content=okay added.\n</SYSTEM_MESSAGE>'
    },
    {
      step_index: 5,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      tool_calls: [{ name: 'run_command', args: { toolSummary: 'Verify Gmail CLI' } }]
    },
    {
      step_index: 6,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-11-23T16:59:24Z',
      content: 'Gmail is installed — please sign in.'
    }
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
      JSON.stringify({
        step_index: 0,
        source: 'USER_EXPLICIT',
        type: 'USER_INPUT',
        status: 'DONE',
        created_at: '2026-11-23T17:00:00Z',
        content: 'Run check'
      }),
      JSON.stringify({
        step_index: 1,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        tool_calls: [{ name: 'read_file', args: { Path: '/tmp/a.txt' } }]
      })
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
    assert.equal(
      recvBeforeDrain.messages.some((m) => m.kind === 'error'),
      false
    );
  } finally {
    if (prevDry !== undefined) process.env.GRAVITYBOT_DRY_RUN = prevDry;
    if (prevAddr !== undefined) process.env.ANTIGRAVITY_LS_ADDRESS = prevAddr;
  }

  // 3. Studio sidecar drains pendingDispatches and wakes ReceiverBot cleanly (in dry-run mode)
  const drained = await drainPendingDispatches();
  assert.equal(drained.length, 1);
  assert.equal(drained[0].ok, true);
  assert.equal(loadState().pendingDispatches.length, 0);
  const recvAfter = await waitFor(() => {
    const b = findBot(loadState(), receiver.id);
    return b?.status === 'idle' ? b : null;
  });
  assert.equal(recvAfter.status, 'idle');
  assert.equal(
    recvAfter.messages.some((m) => m.kind === 'error'),
    false
  );
});

test('multi-subagent fan-out, send_message subagent resume, background task wakeup, silent subagent recovery, and post-turn async follow-ups propagate cleanly', async () => {
  const { runHook } = await import('../src/hooks/lifecycle.mjs');

  // 1. Parallel multi-subagent fan-out + send_message subagent resume across Stop hooks and syncPendingTurns
  const { result: bot } = upsertBot({ name: 'AtlasFanout', instructions: 'Coordinate subagents.' });
  const convId = '11111111-aaaa-bbbb-cccc-222222222222';
  const subA = 'aaaaaaaa-1111-2222-3333-bbbbbbbbbbbb';
  const subB = 'cccccccc-1111-2222-3333-dddddddddddd';
  const logsDir = join(env.brainDir, convId, '.system_generated', 'logs');
  mkdirSync(logsDir, { recursive: true });
  const transcriptPath = join(logsDir, 'transcript.jsonl');

  const { result: act1 } = appendMessage(bot.id, {
    role: 'activity',
    fromBotId: bot.id,
    text: '',
    conversationId: convId,
    activity: { state: 'working', startedAt: new Date().toISOString(), finishedAt: null, steps: [] }
  });

  mutateState((s) => {
    findBot(s, bot.id).activeConversationId = convId;
    findBot(s, bot.id).status = 'working';
    const b = bindConversation(convId, { botId: bot.id, kind: 'direct', transcriptPath }).result;
    b.turns = [
      {
        id: 't_fanout',
        expectedTurnIndex: 0,
        afterStepIndex: -1,
        activityMsgId: act1.id,
        targetThreadId: bot.id,
        targetType: 'bot',
        botId: bot.id,
        startedAt: new Date().toISOString(),
        status: 'running',
        syncedStepCount: 0
      }
    ];
  });

  const phase1 = [
    JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: 'Compare gloves on two sites' }),
    JSON.stringify({
      step_index: 1,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      tool_calls: [
        { name: 'invoke_subagent', args: { TypeName: 'research', Role: 'Site A Checker', Prompt: 'Check Site A' } },
        { name: 'invoke_subagent', args: { TypeName: 'research', Role: 'Site B Checker', Prompt: 'Check Site B' } }
      ]
    }),
    JSON.stringify({
      step_index: 2,
      source: 'MODEL',
      type: 'GENERIC',
      status: 'DONE',
      content: `{"conversationId": "${subA}"}`
    }),
    JSON.stringify({
      step_index: 3,
      source: 'MODEL',
      type: 'GENERIC',
      status: 'DONE',
      content: `{"conversationId": "${subB}"}`
    }),
    JSON.stringify({
      step_index: 4,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      content: 'Spinning up both researchers now — I will report back shortly.'
    })
  ];
  writeFileSync(transcriptPath, `${phase1.join('\n')}\n`, 'utf-8');

  // Child subagent transcript mentioning @AtlasFanout must NOT hijack or rebind the Bot's conversation
  const subALogsDir = join(env.brainDir, subA, '.system_generated', 'logs');
  mkdirSync(subALogsDir, { recursive: true });
  const subATranscript = join(subALogsDir, 'transcript.jsonl');
  writeFileSync(
    subATranscript,
    JSON.stringify({
      step_index: 0,
      source: 'SYSTEM',
      type: 'SYSTEM_MESSAGE',
      content: `[Message] timestamp=2026-11-24T17:15:21Z sender=${convId} priority=MESSAGE_PRIORITY_HIGH content=Check Site A for @AtlasFanout`
    }) + '\n',
    'utf-8'
  );
  runHook('PreInvocation', {
    conversationId: subA,
    lastUserInput: 'Check Site A for @AtlasFanout',
    transcriptPath: subATranscript
  });
  assert.equal(loadState().conversationBindings[subA], undefined, 'Child subagent is not bound as a Bot conversation');

  // Invocation #1 stops -> turn stays running even after syncPendingTurns runs
  runHook('Stop', { conversationId: convId, transcriptPath });
  syncPendingTurns();
  assert.equal(loadState().conversationBindings[convId].turns[0].status, 'running');
  assert.equal(findBot(loadState(), bot.id).status, 'working');

  // Subagent A replies, while Subagent B is still pending -> Invocation #2 stops with another interim note
  const phase2 = [
    ...phase1,
    JSON.stringify({
      step_index: 5,
      source: 'SYSTEM',
      type: 'SYSTEM_MESSAGE',
      content: `[Message] timestamp=2026-11-24T17:15:35Z sender=${subA} priority=MESSAGE_PRIORITY_HIGH content=Site A has Thermal Gloves at €9.`
    }),
    JSON.stringify({
      step_index: 6,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      content: 'Got Site A results, still waiting for Site B…'
    })
  ];
  writeFileSync(transcriptPath, `${phase2.join('\n')}\n`, 'utf-8');
  runHook('Stop', { conversationId: convId, transcriptPath });
  assert.equal(loadState().conversationBindings[convId].turns[0].status, 'running', 'Still waiting on second subagent');

  // Subagent B replies, and parent follows up with Subagent A via send_message before answering
  const phase3 = [
    ...phase2,
    JSON.stringify({
      step_index: 7,
      source: 'SYSTEM',
      type: 'SYSTEM_MESSAGE',
      content: `[Message] timestamp=2026-11-24T17:15:45Z sender=${subB} priority=MESSAGE_PRIORITY_HIGH content=Site B has Fleece Gloves at €12.`
    }),
    JSON.stringify({
      step_index: 8,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      tool_calls: [{ name: 'send_message', args: { Recipient: subA, Message: 'Confirm stock on Site A' } }]
    }),
    JSON.stringify({
      step_index: 9,
      source: 'MODEL',
      type: 'GENERIC',
      status: 'DONE',
      content: `Message sent to "${subA}".`
    }),
    JSON.stringify({
      step_index: 10,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      content: 'Confirming stock on Site A…'
    })
  ];
  writeFileSync(transcriptPath, `${phase3.join('\n')}\n`, 'utf-8');
  runHook('Stop', { conversationId: convId, transcriptPath });
  assert.equal(
    loadState().conversationBindings[convId].turns[0].status,
    'running',
    'send_message to spawned subagent keeps turn running'
  );

  // Subagent A confirms stock -> parent emits final synthesized answer
  const phase4 = [
    ...phase3,
    JSON.stringify({
      step_index: 11,
      source: 'SYSTEM',
      type: 'SYSTEM_MESSAGE',
      content: `[Message] timestamp=2026-11-24T17:15:55Z sender=${subA} priority=MESSAGE_PRIORITY_HIGH content=In stock with next-day delivery.`
    }),
    JSON.stringify({
      step_index: 12,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      content: 'Best option: **Thermal Gloves (€9 on Site A, in stock)** vs Fleece Gloves (€12 on Site B).'
    })
  ];
  writeFileSync(transcriptPath, `${phase4.join('\n')}\n`, 'utf-8');
  runHook('Stop', { conversationId: convId, transcriptPath });

  const afterFanout = findBot(loadState(), bot.id);
  assert.equal(afterFanout.status, 'idle');
  assert.match(afterFanout.messages.at(-1).text, /Thermal Gloves \(€9 on Site A, in stock\)/);
  assert.equal(
    afterFanout.messages.some((m) => m.role === 'bot' && /Spinning up both researchers|Confirming stock/.test(m.text)),
    false,
    'Interim status notes do not replace or clutter the final reply'
  );

  // 2. Post-turn async wakeup (e.g. timer or late subagent message after turn already completed) propagates to Bot chat
  const phase5 = [
    ...phase4,
    JSON.stringify({
      step_index: 13,
      source: 'SYSTEM',
      type: 'SYSTEM_MESSAGE',
      created_at: '2026-11-24T17:18:00Z',
      content: `[Message] timestamp=2026-11-24T17:18:00Z sender=${subB} priority=MESSAGE_PRIORITY_HIGH content=Price drop alert: Site B Fleece Gloves dropped to €8!`
    }),
    JSON.stringify({
      step_index: 14,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-11-24T17:18:04Z',
      content: 'Follow-up update: **Fleece Gloves on Site B** just dropped to **€8**.'
    })
  ];
  writeFileSync(transcriptPath, `${phase5.join('\n')}\n`, 'utf-8');
  syncPendingTurns();

  const afterLateFollowUp = findBot(loadState(), bot.id);
  assert.match(afterLateFollowUp.messages.at(-1).text, /dropped to \*\*€8\*\*/);

  // 3. Background run_command task wakeup + silent subagent output recovery
  const bgConv = '33333333-aaaa-bbbb-cccc-444444444444';
  const silentSub = 'ffffffff-1111-2222-3333-eeeeeeeeeeee';
  const bgLogsDir = join(env.brainDir, bgConv, '.system_generated', 'logs');
  mkdirSync(bgLogsDir, { recursive: true });
  const bgTranscript = join(bgLogsDir, 'transcript.jsonl');

  const { result: actBg } = appendMessage(bot.id, {
    role: 'activity',
    fromBotId: bot.id,
    text: '',
    conversationId: bgConv,
    activity: { state: 'working', startedAt: new Date().toISOString(), finishedAt: null, steps: [] }
  });
  mutateState((s) => {
    findBot(s, bot.id).activeConversationId = bgConv;
    findBot(s, bot.id).status = 'working';
    const b = bindConversation(bgConv, { botId: bot.id, kind: 'direct', transcriptPath: bgTranscript }).result;
    b.turns = [
      {
        id: 't_bg',
        expectedTurnIndex: 0,
        afterStepIndex: -1,
        activityMsgId: actBg.id,
        targetThreadId: bot.id,
        targetType: 'bot',
        botId: bot.id,
        startedAt: new Date().toISOString(),
        status: 'running',
        syncedStepCount: 0
      }
    ];
  });

  // Background command enters RUNNING state -> Stop hook keeps turn running until task callback arrives
  const bgLines1 = [
    JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: 'Run long benchmark and delegate summary' }),
    JSON.stringify({
      step_index: 1,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      tool_calls: [{ name: 'run_command', args: { CommandLine: 'node bench.mjs', toolSummary: 'Run benchmark' } }]
    }),
    JSON.stringify({
      step_index: 2,
      source: 'MODEL',
      type: 'GENERIC',
      status: 'RUNNING',
      content: `Tool is running as a background task with task id: ${bgConv}/task-2`
    }),
    JSON.stringify({
      step_index: 3,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      content: 'Started benchmark in background; waiting for completion.'
    })
  ];
  writeFileSync(bgTranscript, `${bgLines1.join('\n')}\n`, 'utf-8');
  runHook('Stop', { conversationId: bgConv, transcriptPath: bgTranscript });
  assert.equal(
    loadState().conversationBindings[bgConv].turns[0].status,
    'running',
    'Background task keeps turn running'
  );

  // Task finishes, then parent spawns a custom subagent that finishes WITHOUT calling send_message
  const silentSubDir = join(env.brainDir, silentSub, '.system_generated', 'logs');
  mkdirSync(silentSubDir, { recursive: true });
  const silentSubFile = join(silentSubDir, 'transcript.jsonl');
  writeFileSync(
    silentSubFile,
    [
      JSON.stringify({
        step_index: 0,
        source: 'SYSTEM',
        type: 'SYSTEM_MESSAGE',
        content: `[Message] timestamp=2026-11-24T17:20:00Z sender=${bgConv} priority=MESSAGE_PRIORITY_HIGH content=Summarize benchmark`
      }),
      JSON.stringify({
        step_index: 1,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        content: 'Benchmark summary: p95 latency improved by 42% (18ms -> 10.4ms).'
      })
    ].join('\n') + '\n',
    'utf-8'
  );
  const pastSec = (Date.now() - 12_000) / 1000;
  utimesSync(silentSubFile, pastSec, pastSec);

  const bgLines2 = [
    ...bgLines1,
    JSON.stringify({
      step_index: 4,
      source: 'SYSTEM',
      type: 'SYSTEM_MESSAGE',
      content: `[Message] timestamp=2026-11-24T17:19:58Z sender=${bgConv}/task-2 priority=MESSAGE_PRIORITY_HIGH content=Task id "${bgConv}/task-2" finished with result:\nDone`
    }),
    JSON.stringify({
      step_index: 5,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      tool_calls: [
        { name: 'invoke_subagent', args: { TypeName: 'self', Role: 'Bench Summarizer', Prompt: 'Summarize benchmark' } }
      ]
    }),
    JSON.stringify({
      step_index: 6,
      source: 'MODEL',
      type: 'GENERIC',
      status: 'DONE',
      content: `{"conversationId": "${silentSub}"}`
    }),
    JSON.stringify({
      step_index: 7,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      content: 'Delegating summary…'
    })
  ];
  writeFileSync(bgTranscript, `${bgLines2.join('\n')}\n`, 'utf-8');

  // Stop hook sees subagent already finished silently without send_message -> recovers subagent's output directly
  runHook('Stop', { conversationId: bgConv, transcriptPath: bgTranscript });
  const afterSilent = findBot(loadState(), bot.id);
  assert.equal(loadState().conversationBindings[bgConv].turns[0].status, 'done');
  assert.match(afterSilent.messages.at(-1).text, /p95 latency improved by 42%/);

  // 4. Continuation recovery: if a turn previously finalized at an interim step, later post-callback steps still forward to chat
  const contConv = '55555555-aaaa-bbbb-cccc-666666666666';
  const contSub = '77777777-aaaa-bbbb-cccc-888888888888';
  const contDir = join(env.brainDir, contConv, '.system_generated', 'logs');
  mkdirSync(contDir, { recursive: true });
  const contTranscript = join(contDir, 'transcript.jsonl');
  writeFileSync(
    contTranscript,
    [
      JSON.stringify({
        step_index: 0,
        type: 'USER_INPUT',
        content: 'Open browser go to amazon and find winter gloves'
      }),
      JSON.stringify({
        step_index: 1,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        tool_calls: [
          {
            name: 'invoke_subagent',
            args: { TypeName: 'browser', Role: 'Amazon Searcher', Prompt: 'Find winter gloves' }
          }
        ]
      }),
      JSON.stringify({
        step_index: 2,
        source: 'MODEL',
        type: 'GENERIC',
        status: 'DONE',
        content: `{"conversationId": "${contSub}"}`
      }),
      JSON.stringify({
        step_index: 3,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        content: 'I have opened the browser to search Amazon for winter gloves — I will share options shortly.'
      }),
      JSON.stringify({
        step_index: 4,
        source: 'SYSTEM',
        type: 'SYSTEM_MESSAGE',
        content: `[Message] timestamp=2026-11-24T17:15:39Z sender=${contSub} priority=MESSAGE_PRIORITY_HIGH content=BLOCKED / BROWSER_UNAVAILABLE`
      }),
      JSON.stringify({
        step_index: 5,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        tool_calls: [
          {
            name: 'call_mcp_tool',
            args: {
              ServerName: 'gravitybot_gravitybot_mcp',
              ToolName: 'bot_browser',
              Arguments: { botId: bot.id, action: 'open', url: 'https://www.amazon.ie/s?k=winter+gloves' }
            }
          }
        ]
      }),
      JSON.stringify({
        step_index: 6,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        content: 'Found **WESTWOOD FOX Winter Gloves Touchscreen** on Amazon.ie for **€9.02** (4.2 ★).'
      })
    ].join('\n') + '\n',
    'utf-8'
  );

  mutateState((s) => {
    findBot(s, bot.id).activeConversationId = contConv;
    const b = bindConversation(contConv, { botId: bot.id, kind: 'direct', transcriptPath: contTranscript }).result;
    b.turns = [
      {
        id: 't_premature',
        expectedTurnIndex: 0,
        afterStepIndex: -1,
        targetThreadId: bot.id,
        targetType: 'bot',
        botId: bot.id,
        status: 'done',
        syncedStepCount: 1,
        matchedUserStepIndex: 0,
        deliveredStepIndex: 3
      }
    ];
  });

  syncPendingTurns();
  const afterRecovery = findBot(loadState(), bot.id);
  assert.match(afterRecovery.messages.at(-1).text, /WESTWOOD FOX Winter Gloves Touchscreen/);
});

test('subagent Stop hook, GravityBot Subagent Callback continuation, idle approval ticks, and stale working status sweep cleanly', async () => {
  const { runHook } = await import('../src/hooks/lifecycle.mjs');
  const { expireOpenApprovals } = await import('../src/approvals/index.mjs');

  const { result: bot } = upsertBot({ name: 'AtlasCloseCheck', instructions: 'Coordinate subagent tasks.' });

  // 1. Idle expireOpenApprovals({ onlyTimedOut: true }) does NOT increment state.version when nothing expired
  const verBefore = loadState().version;
  expireOpenApprovals({ onlyTimedOut: true });
  assert.equal(loadState().version, verBefore, 'Idle approval check must not rewrite state or bump version');

  const parentConv = '88888888-1111-2222-3333-444444444444';
  const childSub = '99999999-1111-2222-3333-444444444444';
  const parentBaseDir = join(env.brainDir, parentConv, '.system_generated');
  mkdirSync(join(parentBaseDir, 'logs'), { recursive: true });
  mkdirSync(join(parentBaseDir, 'subagents'), { recursive: true });
  writeFileSync(
    join(parentBaseDir, 'subagents', `${childSub}.json`),
    JSON.stringify({ conversationId: childSub, state: 'SUBAGENT_STATE_ALIVE', spawnStepIndex: 2 }),
    'utf-8'
  );

  const parentTranscript = join(parentBaseDir, 'logs', 'transcript.jsonl');
  const { result: actMsg } = appendMessage(bot.id, {
    role: 'activity',
    fromBotId: bot.id,
    text: '',
    conversationId: parentConv,
    activity: { state: 'working', startedAt: '2026-11-24T20:12:09Z', finishedAt: null, steps: [] }
  });

  mutateState((s) => {
    const b = findBot(s, bot.id);
    b.activeConversationId = parentConv;
    b.status = 'working';
    if (b.computer) b.computer.status = 'working';
    const binding = bindConversation(parentConv, {
      botId: bot.id,
      kind: 'direct',
      transcriptPath: parentTranscript
    }).result;
    binding.turns.push({
      id: 'turn_sub_close_1',
      expectedTurnIndex: 0,
      afterStepIndex: -1,
      activityMsgId: actMsg.id,
      targetThreadId: bot.id,
      targetType: 'bot',
      botId: bot.id,
      startedAt: '2026-11-24T20:12:09Z',
      status: 'running',
      syncedStepCount: 0
    });
  });

  // 2. Child subagent SessionStart BEFORE child transcript exists does NOT hijack activeConversationId
  runHook('SessionStart', {
    conversationId: childSub,
    parentConversationId: parentConv,
    nestingDepth: 1,
    lastUserInput: `[GravityBot Active Identity: ${bot.name} (@${bot.id})]\nCheck Google for today's date.`
  });
  assert.equal(findBot(loadState(), bot.id).activeConversationId, parentConv);
  assert.equal(Boolean(loadState().conversationBindings[childSub]), false);

  // Parent invokes subagent and pauses with interim reply
  const pLines1 = [
    JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: 'Check Google for todays date via subagent' }),
    JSON.stringify({
      step_index: 1,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      tool_calls: [
        {
          name: 'invoke_subagent',
          args: { TypeName: 'google-date-checker', Role: 'Date Checker', Prompt: 'Check date' }
        }
      ]
    }),
    JSON.stringify({
      step_index: 2,
      source: 'MODEL',
      type: 'GENERIC',
      status: 'DONE',
      content: `{"conversationId": "${childSub}"}`
    }),
    JSON.stringify({
      step_index: 3,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      content: 'Launched subagent to check Google — waiting for its reply.'
    })
  ];
  writeFileSync(parentTranscript, `${pLines1.join('\n')}\n`, 'utf-8');
  runHook('Stop', { conversationId: parentConv, transcriptPath: parentTranscript });
  assert.equal(loadState().conversationBindings[parentConv].turns[0].status, 'running');

  // 3. Child subagent finishes WITHOUT send_message and fires its own Stop hook immediately (mtime = NOW, 0ms idle wait!)
  const childLogsDir = join(env.brainDir, childSub, '.system_generated', 'logs');
  mkdirSync(childLogsDir, { recursive: true });
  const childTranscript = join(childLogsDir, 'transcript.jsonl');
  writeFileSync(
    childTranscript,
    [
      JSON.stringify({
        step_index: 0,
        source: 'SYSTEM',
        type: 'SYSTEM_MESSAGE',
        content: `[Message] timestamp=2026-11-24T20:12:22Z sender=${parentConv} priority=MESSAGE_PRIORITY_HIGH content=Check date`
      }),
      JSON.stringify({
        step_index: 1,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        content: 'Google shows Tuesday, 24 November 2026.'
      })
    ].join('\n') + '\n',
    'utf-8'
  );

  // Stop hook on child subagent records stoppedSubagents[childSub] immediately without waiting 6s
  runHook('Stop', { conversationId: childSub, transcriptPath: childTranscript });
  assert.ok(loadState().stoppedSubagents[childSub]);

  // Simulate GravityBot Subagent Callback delivered via send-message (sender=system) + parent synthesized reply
  const pLines2 = [
    ...pLines1,
    JSON.stringify({
      step_index: 4,
      source: 'SYSTEM',
      type: 'SYSTEM_MESSAGE',
      content:
        '[Message] timestamp=2026-11-24T20:12:33Z sender=system priority=MESSAGE_PRIORITY_HIGH content=[GravityBot Subagent Callback]\n[Subagent completed]\nGoogle shows Tuesday, 24 November 2026.'
    }),
    JSON.stringify({
      step_index: 5,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      content: 'The subagent confirmed today is **Tuesday, 24 November 2026**.'
    })
  ];
  writeFileSync(parentTranscript, `${pLines2.join('\n')}\n`, 'utf-8');
  runHook('Stop', { conversationId: parentConv, transcriptPath: parentTranscript });

  const afterParentDone = findBot(loadState(), bot.id);
  assert.equal(loadState().conversationBindings[parentConv].turns[0].status, 'done');
  assert.equal(afterParentDone.status, 'idle', 'Bot transitions immediately to idle once subagent + parent finish');
  assert.equal(afterParentDone.computer.status, 'idle');
  assert.equal(afterParentDone.messages.find((m) => m.id === actMsg.id).activity.state, 'done');
  assert.match(afterParentDone.messages.at(-1).text, /Tuesday, 24 November 2026/);

  // 4. Subsequent user message on the same conversation executes cleanly instead of getting stuck pending
  const { result: actMsg2 } = appendMessage(bot.id, {
    role: 'activity',
    fromBotId: bot.id,
    text: '',
    conversationId: parentConv,
    activity: { state: 'working', startedAt: '2026-11-24T20:13:00Z', finishedAt: null, steps: [] }
  });
  mutateState((s) => {
    const b = findBot(s, bot.id);
    b.status = 'working';
    s.conversationBindings[parentConv].turns.push({
      id: 'turn_sub_close_2',
      expectedTurnIndex: 1,
      afterStepIndex: 5,
      activityMsgId: actMsg2.id,
      targetThreadId: bot.id,
      targetType: 'bot',
      botId: bot.id,
      startedAt: '2026-11-24T20:13:00Z',
      status: 'running',
      syncedStepCount: 0
    });
  });

  const pLines3 = [
    ...pLines2,
    JSON.stringify({
      step_index: 6,
      source: 'SYSTEM',
      type: 'SYSTEM_MESSAGE',
      content:
        '[Message] timestamp=2026-11-24T20:13:00Z sender=system priority=MESSAGE_PRIORITY_HIGH content=What day of the week is tomorrow?'
    }),
    JSON.stringify({
      step_index: 7,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      content: 'Tomorrow is **Wednesday, 25 November 2026**.'
    })
  ];
  writeFileSync(parentTranscript, `${pLines3.join('\n')}\n`, 'utf-8');
  runHook('Stop', { conversationId: parentConv, transcriptPath: parentTranscript });

  const afterFollowUp = findBot(loadState(), bot.id);
  assert.equal(loadState().conversationBindings[parentConv].turns[1].status, 'done');
  assert.equal(afterFollowUp.status, 'idle');
  assert.match(afterFollowUp.messages.at(-1).text, /Wednesday, 25 November 2026/);

  // 5. Stale working flag without running turns or working activities is swept back to idle by syncPendingTurns()
  mutateState((s) => {
    const b = findBot(s, bot.id);
    b.status = 'working';
    b.computer.status = 'working';
  });
  syncPendingTurns();
  assert.equal(findBot(loadState(), bot.id).status, 'idle');
  assert.equal(findBot(loadState(), bot.id).computer.status, 'idle');
});

test('continuous messages release long background shell tasks cleanly, deliver late task callbacks, and coalesce rapid inputs without hanging', () => {
  const { runHook } = awaitSyncHook();
  const { result: bot } = upsertBot({
    name: 'PulseContinuous',
    instructions: 'Run diagnostics and answer follow-ups.'
  });
  const convId = '6e4d0429-aaaa-4a71-817f-44b71be9fc11';
  const logsDir = join(env.brainDir, convId, '.system_generated', 'logs');
  const tasksDir = join(env.brainDir, convId, '.system_generated', 'tasks');
  mkdirSync(logsDir, { recursive: true });
  mkdirSync(tasksDir, { recursive: true });
  const transcriptFile = join(logsDir, 'transcript_full.jsonl');
  const taskLogFile = join(tasksDir, 'task-2.log');
  writeFileSync(taskLogFile, 'PING 1.1.1.1: 64 bytes...\n', 'utf-8');

  const startIso = new Date(Date.now() - 20_000).toISOString();
  const { result: act1 } = appendMessage(bot.id, {
    role: 'activity',
    fromBotId: bot.id,
    text: '',
    conversationId: convId,
    activity: { state: 'working', startedAt: startIso, finishedAt: null, steps: [] }
  });

  mutateState((s) => {
    const b = findBot(s, bot.id);
    b.activeConversationId = convId;
    b.status = 'working';
    const binding = bindConversation(convId, { botId: bot.id, kind: 'direct', transcriptPath: transcriptFile }).result;
    binding.turns = [
      {
        id: 'turn_bg_cmd_1',
        expectedTurnIndex: 0,
        afterStepIndex: -1,
        activityMsgId: act1.id,
        targetThreadId: bot.id,
        targetType: 'bot',
        botId: bot.id,
        startedAt: startIso,
        status: 'running',
        syncedStepCount: 0
      }
    ];
  });

  const baseLines = [
    JSON.stringify({
      step_index: 0,
      source: 'USER_EXPLICIT',
      type: 'USER_INPUT',
      status: 'DONE',
      content: 'Run longer diagnostic shells'
    }),
    JSON.stringify({
      step_index: 1,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      tool_calls: [
        {
          name: 'run_command',
          args: { CommandLine: '"ping -c 5 1.1.1.1 && iostat -c 3 1"', toolSummary: '"Run diagnostics"' }
        }
      ]
    }),
    JSON.stringify({
      step_index: 2,
      source: 'MODEL',
      type: 'GENERIC',
      status: 'RUNNING',
      content: `Tool is running as a background task with task id: ${convId}/task-2`
    }),
    JSON.stringify({
      step_index: 3,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      content: 'Running the longer diagnostic commands now — I will share the results once it finishes.'
    })
  ];
  writeFileSync(transcriptFile, `${baseLines.join('\n')}\n`, 'utf-8');

  // Immediately on Stop, task-2 is fresh so interim reply waits briefly
  runHook('Stop', { conversationId: convId, transcriptPath: transcriptFile });
  assert.equal(loadState().conversationBindings[convId].turns[0].status, 'running');
  assert.ok(loadState().conversationBindings[convId].turns[0].awaitingAsyncAt);

  // Once 13s elapse with no wakeup, interim reply releases so continuous messages are unblocked
  const thirteenSecAgo = new Date(Date.now() - 13_000);
  utimesSync(transcriptFile, thirteenSecAgo, thirteenSecAgo);
  syncPendingTurns();
  mutateState((s) => {
    const t = s.conversationBindings[convId].turns[0];
    if (t.stopSeenAt) t.stopSeenAt = new Date(Date.now() - 10_000).toISOString();
  });
  syncPendingTurns();

  let pulseBot = findBot(loadState(), bot.id);
  assert.equal(loadState().conversationBindings[convId].turns[0].status, 'done');
  assert.equal(pulseBot.status, 'idle');
  assert.match(pulseBot.messages.at(-1).text, /Running the longer diagnostic commands now/);

  // User sends continuous message #2 and #3 back-to-back (coalesced into one model response)
  const contIso1 = new Date().toISOString();
  const contIso2 = new Date(Date.now() + 500).toISOString();
  const { result: act2 } = appendMessage(bot.id, {
    role: 'activity',
    fromBotId: bot.id,
    text: '',
    conversationId: convId,
    activity: { state: 'working', startedAt: contIso1, finishedAt: null, steps: [] }
  });
  const { result: act3 } = appendMessage(bot.id, {
    role: 'activity',
    fromBotId: bot.id,
    text: '',
    conversationId: convId,
    activity: { state: 'working', startedAt: contIso2, finishedAt: null, steps: [] }
  });
  mutateState((s) => {
    findBot(s, bot.id).status = 'working';
    s.conversationBindings[convId].turns.push(
      {
        id: 'turn_cont_2',
        expectedTurnIndex: 1,
        afterStepIndex: 3,
        activityMsgId: act2.id,
        targetThreadId: bot.id,
        targetType: 'bot',
        botId: bot.id,
        startedAt: contIso1,
        status: 'running',
        syncedStepCount: 0
      },
      {
        id: 'turn_cont_3',
        expectedTurnIndex: 2,
        afterStepIndex: 3,
        activityMsgId: act3.id,
        targetThreadId: bot.id,
        targetType: 'bot',
        botId: bot.id,
        startedAt: contIso2,
        status: 'running',
        syncedStepCount: 0
      }
    );
  });

  const contLines = [
    ...baseLines,
    JSON.stringify({
      step_index: 4,
      source: 'SYSTEM',
      type: 'SYSTEM_MESSAGE',
      content:
        '[Message] timestamp=2026-11-24T21:49:00Z sender=system priority=MESSAGE_PRIORITY_HIGH content=Quick check 1'
    }),
    JSON.stringify({
      step_index: 5,
      source: 'SYSTEM',
      type: 'SYSTEM_MESSAGE',
      content:
        '[Message] timestamp=2026-11-24T21:49:01Z sender=system priority=MESSAGE_PRIORITY_HIGH content=Quick check 2'
    }),
    JSON.stringify({
      step_index: 6,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      content: 'Handled both quick checks cleanly.'
    })
  ];
  writeFileSync(transcriptFile, `${contLines.join('\n')}\n`, 'utf-8');
  syncPendingTurns();

  pulseBot = findBot(loadState(), bot.id);
  assert.equal(loadState().conversationBindings[convId].turns[1].status, 'done');
  assert.equal(loadState().conversationBindings[convId].turns[2].status, 'done');
  assert.equal(pulseBot.status, 'idle');
  assert.equal(pulseBot.messages.find((m) => m.id === act2.id).activity.state, 'done');
  assert.equal(pulseBot.messages.find((m) => m.id === act3.id).activity.state, 'done');
  assert.equal(
    pulseBot.messages.filter((m) => m.role === 'bot' && m.text === 'Handled both quick checks cleanly.').length,
    1
  );

  // Later, background task-2 finishes and sends its async wakeup — auto-enrolled and delivered!
  const lateTaskLines = [
    ...contLines,
    JSON.stringify({
      step_index: 7,
      source: 'SYSTEM',
      type: 'SYSTEM_MESSAGE',
      content: `[Message] timestamp=2026-11-24T21:49:30Z sender=${convId}/task-2 priority=MESSAGE_PRIORITY_HIGH content=Benchmark complete: 500k hashes in 0.41s`
    }),
    JSON.stringify({
      step_index: 8,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      content: 'Diagnostic benchmark finished: **500k SHA-256 hashes in 0.41s**.'
    })
  ];
  writeFileSync(transcriptFile, `${lateTaskLines.join('\n')}\n`, 'utf-8');
  syncPendingTurns();

  pulseBot = findBot(loadState(), bot.id);
  assert.equal(pulseBot.status, 'idle');
  assert.match(pulseBot.messages.at(-1).text, /500k SHA-256 hashes in 0\.41s/);
});

let cachedRunHook = null;
const { runHook: importedRunHook } = await import('../src/hooks/lifecycle.mjs');
cachedRunHook = importedRunHook;
function awaitSyncHook() {
  return { runHook: cachedRunHook };
}

test('bot-to-bot handoffs and delegated tasks propagate replies back to the calling Bot and render full handoff text in Studio UI', async () => {
  const { readFileSync } = await import('node:fs');
  const { result: atlas } = upsertBot({ name: 'AtlasCoord', instructions: 'Coordinate teammates.' });
  const { result: pixel } = upsertBot({ name: 'PixelWorker', instructions: 'Check system status and time.' });

  // Give Pixel an existing direct user conversation to ensure handoffs do not clobber activeConversationId
  mutateState((s) => {
    findBot(s, pixel.id).activeConversationId = 'conv-user-direct-pixel';
  });

  // 1. Bot-to-bot handoff (expectReply: true) wakes Pixel AND propagates Pixel's reply back to wake AtlasCoord
  const handoff = await handoffBetweenBots({
    fromBotId: atlas.id,
    toBotId: pixel.id,
    message: 'Please check the current UTC time and reply back.',
    expectReply: true
  });
  assert.equal(handoff.ok, true);
  await waitFor(() => {
    const s = loadState();
    const a = findBot(s, atlas.id);
    const p = findBot(s, pixel.id);
    return (
      a?.status === 'idle' &&
      p?.status === 'idle' &&
      a.messages.some(
        (m) =>
          m.role === 'bot' && m.fromBotId === atlas.id && /Teammate reply from PixelWorker|PixelWorker/i.test(m.text)
      )
    );
  });

  let s1 = loadState();
  let atlasAfterHandoff = findBot(s1, atlas.id);
  let pixelAfterHandoff = findBot(s1, pixel.id);
  assert.equal(pixelAfterHandoff.activeConversationId, 'conv-user-direct-pixel');
  assert.ok(pixelAfterHandoff.handoffConversationId);
  assert.equal(atlasAfterHandoff.status, 'idle');
  assert.equal(pixelAfterHandoff.status, 'idle');
  // Atlas has both the incoming handoff card AND a propagated role:'bot' reply in Atlas's chat (with no Done activity card)
  assert.ok(
    atlasAfterHandoff.messages.some((m) => m.role === 'handoff' && m.direction === 'incoming' && m.isReply === true)
  );
  assert.ok(!atlasAfterHandoff.messages.some((m) => m.role === 'activity'));
  assert.ok(
    atlasAfterHandoff.messages.some(
      (m) => m.role === 'bot' && m.fromBotId === atlas.id && /Teammate reply from PixelWorker|PixelWorker/i.test(m.text)
    ),
    'Calling Bot wakes up and posts propagated teammate reply in its own chat'
  );

  // 2. Bot-to-bot delegated task (bot_delegate_task) wakes AtlasCoord when PixelWorker completes the subthread
  const beforeBotMsgCount = atlasAfterHandoff.messages.filter((m) => m.role === 'bot').length;
  const delegated = await delegateTaskToSubthread({
    botId: pixel.id,
    fromBotId: atlas.id,
    originThreadId: atlas.id,
    title: 'Check UTC Clock',
    prompt: 'Return exact UTC timestamp.'
  });
  assert.equal(delegated.ok, true);
  await waitFor(() => {
    const s = loadState();
    const a = findBot(s, atlas.id);
    const tc = a?.messages.find((m) => m.id === delegated.linkMessage.id);
    return tc?.taskStatus === 'completed' && a.messages.filter((m) => m.role === 'bot').length > beforeBotMsgCount;
  });

  let s2 = loadState();
  let atlasAfterDelegate = findBot(s2, atlas.id);
  const taskCard = atlasAfterDelegate.messages.find((m) => m.id === delegated.linkMessage.id);
  assert.equal(taskCard.taskStatus, 'completed');
  assert.ok(taskCard.summary.length > 0);
  assert.ok(
    atlasAfterDelegate.messages.filter((m) => m.role === 'bot').length > beforeBotMsgCount,
    'Delegating Bot automatically receives completion callback and posts to origin chat'
  );

  // 3. Studio chat.js renderHandoffCard & renderHandoffGroup render centered summary with clickable Bot names
  const chatSrc = readFileSync(join(process.cwd(), 'sidecars', 'studio', 'public', 'js', 'chat.js'), 'utf-8');
  const buildHandoffRenderer = new Function(
    'getBot',
    'mascotSvg',
    'iconSvg',
    'esc',
    'renderMd',
    `${chatSrc}\nreturn { renderHandoffCard, renderHandoffGroup };`
  );
  const { renderHandoffCard, renderHandoffGroup } = buildHandoffRenderer(
    (id) =>
      id === pixel.id
        ? { id: pixel.id, name: 'PixelWorker', mascot: 'orb', color: '#10B981' }
        : id === 'bot-vera'
          ? { id: 'bot-vera', name: 'Vera', mascot: 'nova', color: '#3B82F6' }
          : null,
    () => '<svg></svg>',
    () => '<svg></svg>',
    (v) => String(v ?? ''),
    (md) => `<p>${md}</p>`
  );
  const incomingMsg = {
    id: 'msg_h1',
    role: 'handoff',
    direction: 'incoming',
    isReply: true,
    fromBotId: pixel.id,
    toBotId: atlas.id,
    text: 'UTC is 2026-11-24 21:27:06'
  };
  const outgoingMsg = {
    id: 'msg_h2',
    role: 'handoff',
    direction: 'outgoing',
    fromBotId: atlas.id,
    toBotId: pixel.id,
    text: 'Please check UTC time'
  };
  const outgoingMsg2 = {
    id: 'msg_h3',
    role: 'handoff',
    direction: 'outgoing',
    fromBotId: atlas.id,
    toBotId: 'bot-vera',
    text: 'Check PRs'
  };
  const renderedIncoming = renderHandoffCard(incomingMsg);
  assert.match(renderedIncoming, /Message received from/);
  assert.match(renderedIncoming, /data-jump-thread="[^"]*pixel/i);
  assert.doesNotMatch(renderedIncoming, /Open chat/);
  assert.doesNotMatch(renderedIncoming, /UTC is 2026-11-24 21:27:06/);

  const renderedOutgoing = renderHandoffCard(outgoingMsg);
  assert.match(renderedOutgoing, /Message sent to/);
  assert.match(renderedOutgoing, /PixelWorker/);
  assert.doesNotMatch(renderedOutgoing, /Open chat/);
  assert.doesNotMatch(renderedOutgoing, /Please check UTC time/);

  const groupedHtml = renderHandoffGroup([outgoingMsg, outgoingMsg2, incomingMsg]);
  assert.match(groupedHtml, /gb-handoff-card is-group/);
  assert.match(groupedHtml, /Message sent to/);
  assert.match(groupedHtml, /PixelWorker[\s\S]*Vera/);
  assert.match(groupedHtml, /gb-handoff-dir-badge/);
  assert.match(groupedHtml, /Message received from/);
  assert.equal((groupedHtml.match(/gb-handoff-row/g) || []).length, 2);
});

test('group chat hooks never hijack bound conversations on @mentions, parallel @everyone launches cleanly, cancelThreadTurns scopes to group, and group_post_message wakes mentioned bots', async () => {
  process.env.GRAVITYBOT_DRY_RUN = '1';
  process.env.GRAVITYBOT_DRY_RUN_FAST = '1';

  const { runHook } = await import('../src/hooks/lifecycle.mjs');
  const { buildMcpTools } = await import('../src/mcp/tools.mjs');
  const { flushPendingTurnLaunches } = await import('../src/runtime/executor.mjs');

  const { result: drBot } = upsertBot({ name: 'Dr Eggbot', instructions: 'Build and audit bots.' });
  const { result: atlasBot } = upsertBot({ name: 'AtlasLead', instructions: 'Coordinate team.' });
  const { result: grp } = upsertGroup({
    name: 'Core Crew',
    memberIds: [drBot.id, atlasBot.id],
    leadBotId: atlasBot.id
  });
  assert.equal(grp.responderMode, 'everyone', 'New group chats default to everyone replying');

  // 0. Plain group message without @mentions wakes all active group members by default
  const defaultAllRes = await sendChatMessage({ threadId: grp.id, text: 'Hello group, introduce yourselves' });
  assert.equal(defaultAllRes.mode, 'group');
  assert.deepEqual(defaultAllRes.responders.sort(), [drBot.id, atlasBot.id].sort());
  await waitFor(() => {
    const s = loadState();
    return findBot(s, drBot.id)?.status === 'idle' && findBot(s, atlasBot.id)?.status === 'idle';
  });

  // 1. Short slug mention (@dr-eggbot) resolves to bot-dr-eggbot
  const shortSlugMatches = findMentionedBots([drBot, atlasBot], 'Hey @dr-eggbot please audit this');
  assert.deepEqual(
    shortSlugMatches.map((b) => b.id),
    [drBot.id]
  );

  // 2. PreInvocation on an existing bound group conversation mentioning another @Bot must NOT hijack botId or background flag
  const groupConvId = 'aaaa1111-bbbb-2222-cccc-3333dddd4444';
  mutateState((s) => {
    const g = findGroup(s, grp.id);
    g.conversations[atlasBot.id] = groupConvId;
    bindConversation(groupConvId, {
      botId: atlasBot.id,
      groupId: grp.id,
      kind: 'group',
      background: true,
      trigger: 'group_chat',
      stableDigest: 'keep-me-stable',
      volatileDigest: 'keep-me-volatile'
    });
  });

  const hookRes = runHook('PreInvocation', {
    conversationId: groupConvId,
    lastUserInput: `@${drBot.name} and @${atlasBot.name} please review the plan`
  });
  assert.deepEqual(hookRes, {}, 'Background group binding should not receive duplicate foreground prompt injection');

  const bindingAfterHook = loadState().conversationBindings[groupConvId];
  assert.equal(bindingAfterHook.botId, atlasBot.id, 'Group conversation botId must not be hijacked by @mention');
  assert.equal(
    bindingAfterHook.background,
    true,
    'Group conversation background flag must stay true for Studio approvals'
  );
  assert.equal(bindingAfterHook.groupId, grp.id);
  assert.equal(bindingAfterHook.stableDigest, 'keep-me-stable', 'Group conversation digests must not be clobbered');

  // 3. @everyone launches all active group members in parallel
  const allRes = await sendChatMessage({ threadId: grp.id, text: '@everyone quick status check' });
  assert.equal(allRes.mode, 'group');
  assert.deepEqual(allRes.responders.sort(), [drBot.id, atlasBot.id].sort());
  assert.equal(allRes.launches.length, 2);
  await waitFor(() => {
    const s = loadState();
    const g = findGroup(s, grp.id);
    return (
      findBot(s, drBot.id)?.status === 'idle' &&
      findBot(s, atlasBot.id)?.status === 'idle' &&
      g?.messages.some((m) => m.role === 'bot' && m.fromBotId === drBot.id) &&
      g?.messages.some((m) => m.role === 'bot' && m.fromBotId === atlasBot.id)
    );
  });

  const grpAfterEveryone = findGroup(loadState(), grp.id);
  assert.ok(grpAfterEveryone.messages.some((m) => m.role === 'bot' && m.fromBotId === drBot.id));
  assert.ok(grpAfterEveryone.messages.some((m) => m.role === 'bot' && m.fromBotId === atlasBot.id));

  // 4. cancelThreadTurns on a group only cancels turns targeting that group, leaving member 1:1 chats intact
  const directConvId = 'bbbb2222-cccc-3333-dddd-4444eeee5555';
  const groupTurnConvId = 'cccc3333-dddd-4444-eeee-5555ffff6666';
  mutateState((s) => {
    const db = bindConversation(directConvId, { botId: atlasBot.id, kind: 'direct', background: true }).result;
    db.turns = [
      { id: 'turn_direct', targetThreadId: atlasBot.id, targetType: 'bot', botId: atlasBot.id, status: 'running' }
    ];
    const gb = bindConversation(groupTurnConvId, {
      botId: atlasBot.id,
      groupId: grp.id,
      kind: 'group',
      background: true
    }).result;
    gb.turns = [
      { id: 'turn_group', targetThreadId: grp.id, targetType: 'group', botId: atlasBot.id, status: 'running' }
    ];
    findBot(s, atlasBot.id).status = 'working';
  });

  const cancelRes = cancelThreadTurns(grp.id);
  assert.equal(cancelRes.stoppedCount, 1);
  const afterCancel = loadState();
  assert.equal(afterCancel.conversationBindings[groupTurnConvId].turns[0].status, 'failed');
  assert.equal(
    afterCancel.conversationBindings[directConvId].turns[0].status,
    'running',
    'Unrelated 1:1 turn stays running'
  );
  assert.equal(findBot(afterCancel, atlasBot.id).status, 'working', 'Bot stays working for its unrelated 1:1 turn');

  // Clean up the synthetic 1:1 turn
  cancelThreadTurns(atlasBot.id);

  // 5. group_post_message MCP tool updates lastSeenAtByBot and wakes @mentioned teammates
  const postTool = buildMcpTools().find((t) => t.name === 'group_post_message');
  const postRes = await postTool.handler({
    groupId: grp.id,
    fromBotId: atlasBot.id,
    text: `Hey @${drBot.name}, can you double-check the audit?`
  });
  assert.equal(postRes.status, 'posted');
  assert.deepEqual(postRes.wokenBots, [drBot.id]);
  assert.equal(postRes.launches.length, 1);
  await flushPendingTurnLaunches(1000);
  await waitFor(() => {
    const s = loadState();
    const g = findGroup(s, grp.id);
    return findBot(s, drBot.id)?.status === 'idle' && g?.lastSeenAtByBot?.[atlasBot.id];
  });
  const grpAfterPost = findGroup(loadState(), grp.id);
  assert.ok(grpAfterPost.lastSeenAtByBot?.[atlasBot.id]);
});
