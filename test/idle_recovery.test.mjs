import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setupTestEnv } from './helpers.mjs';

const env = setupTestEnv('gravitybot-idle-recovery-');
process.on('exit', () => env.cleanup());

import {
  answerQuestionCard,
  appendMessage,
  bindConversation,
  createQuestionCard,
  findBot,
  loadState,
  mutateState,
  upsertBot
} from '../src/store/index.mjs';
import { createApprovalCard, decideApproval } from '../src/approvals/index.mjs';
import { RoutineScheduler, upsertRoutine } from '../src/routines/index.mjs';
import { parseTranscriptTurns } from '../src/runtime/transcript.mjs';
import {
  cancelThreadTurns,
  getAgentApiHealth,
  recoverUnresponsiveTurns,
  runRoutineNow,
  syncConversationTranscript,
  syncPendingTurns
} from '../src/runtime/executor.mjs';
import { createStudioServer } from '../src/studio/server.mjs';
import { bundleStudioJs } from '../src/studio/assets.mjs';
import { executeBotBrowserViaStudioOrLocal, getBotBrowserSession } from '../src/computer/browser_engine.mjs';

test('parseTranscriptTurns updates transcriptIdleMs dynamically so 25s terminal error detection fires without 10m hang', () => {
  const { result: bot } = upsertBot({ name: 'ErrorDetectorBot', instructions: 'Test error recovery.' });
  const convId = '11112222-3333-4444-5555-666677778888';
  const logsDir = join(env.brainDir, convId, '.system_generated', 'logs');
  mkdirSync(logsDir, { recursive: true });
  const tp = join(logsDir, 'transcript.jsonl');

  writeFileSync(
    tp,
    [
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: 'Run health check' }),
      JSON.stringify({
        step_index: 1,
        type: 'ERROR_MESSAGE',
        status: 'DONE',
        content: 'Invalid request: context token limit exceeded'
      })
    ].join('\n') + '\n',
    'utf-8'
  );

  // First parse while file is fresh (idle < 25s) — must NOT cache a frozen idleMs
  const first = parseTranscriptTurns(convId, { transcriptPath: tp });
  assert.equal(first.length, 1);
  assert.match(first[0].lastError || '', /context token limit/i);
  assert.ok(first[0].transcriptIdleMs < 10_000);

  // Age transcript mtime by 35 seconds (simulating Antigravity stalling without Stop)
  const past = new Date(Date.now() - 35_000);
  utimesSync(tp, past, past);

  const second = parseTranscriptTurns(convId, { transcriptPath: tp });
  assert.ok(second[0].transcriptIdleMs >= 30_000, 'transcriptIdleMs must advance as file ages');

  const { result: act } = appendMessage(bot.id, {
    role: 'activity',
    fromBotId: bot.id,
    text: '',
    conversationId: convId,
    activity: { state: 'working', startedAt: new Date(Date.now() - 40_000).toISOString(), finishedAt: null, steps: [] }
  });
  mutateState((s) => {
    findBot(s, bot.id).activeConversationId = convId;
    const b = bindConversation(convId, { botId: bot.id, kind: 'direct', transcriptPath: tp }).result;
    b.turns = [
      {
        id: 'turn_err_idle',
        expectedTurnIndex: 0,
        afterStepIndex: -1,
        activityMsgId: act.id,
        targetThreadId: bot.id,
        targetType: 'bot',
        botId: bot.id,
        startedAt: new Date(Date.now() - 40_000).toISOString(),
        status: 'running',
        syncedStepCount: 0
      }
    ];
  });

  const synced = syncConversationTranscript(convId);
  assert.ok(
    synced && synced[0].status === 'failed',
    'Stalled ERROR_MESSAGE turn should fail after 25s instead of waiting 10m'
  );
  assert.equal(loadState().conversationBindings[convId].turns[0].status, 'failed');
});

test('syncConversationTranscript deduplicates unchanged computer telemetry so 1s polls do not cause state write storms', () => {
  const { result: bot } = upsertBot({ name: 'TelemetryStormBot', instructions: 'Test telemetry dedupe.' });
  const convId = '22223333-4444-5555-6666-777788889999';
  const logsDir = join(env.brainDir, convId, '.system_generated', 'logs');
  mkdirSync(logsDir, { recursive: true });
  const tp = join(logsDir, 'transcript.jsonl');

  writeFileSync(
    tp,
    [
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: 'Open example.com' }),
      JSON.stringify({
        step_index: 1,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        tool_calls: [
          {
            name: 'call_mcp_tool',
            args: {
              ServerName: 'gravitybot_gravitybot_mcp',
              ToolName: 'bot_browser',
              Arguments: { botId: bot.id, action: 'open', url: 'https://example.com' }
            }
          }
        ]
      })
    ].join('\n') + '\n',
    'utf-8'
  );

  mutateState((s) => {
    findBot(s, bot.id).activeConversationId = convId;
    const b = bindConversation(convId, { botId: bot.id, kind: 'direct', transcriptPath: tp }).result;
    b.turns = [
      {
        id: 'turn_tel_1',
        expectedTurnIndex: 0,
        afterStepIndex: -1,
        targetThreadId: bot.id,
        targetType: 'bot',
        botId: bot.id,
        startedAt: new Date().toISOString(),
        status: 'running',
        syncedStepCount: 0
      }
    ];
  });

  // First sync records step + telemetry
  syncConversationTranscript(convId);
  const verAfterFirst = loadState().version;

  // Subsequent 1s sync ticks with unchanged transcript must NOT bump state.version
  syncConversationTranscript(convId);
  syncConversationTranscript(convId);
  syncConversationTranscript(convId);
  assert.equal(
    loadState().version,
    verAfterFirst,
    'Repeated sync ticks with identical telemetry must not rewrite state'
  );
});

test('approving an Auto-Review card after >10m refreshes turn.lastActivityAt so syncPendingTurns does not immediately time out', () => {
  const { result: bot } = upsertBot({ name: 'LongApprovalBot', instructions: 'Wait for approval.' });
  const convId = '33334444-5555-6666-7777-888899990000';
  const twelveMinsAgo = new Date(Date.now() - 12 * 60_000).toISOString();

  mutateState((s) => {
    findBot(s, bot.id).activeConversationId = convId;
    const b = bindConversation(convId, { botId: bot.id, kind: 'direct', background: true }).result;
    b.turns = [
      {
        id: 'turn_long_apr',
        expectedTurnIndex: 0,
        afterStepIndex: -1,
        targetThreadId: bot.id,
        targetType: 'bot',
        botId: bot.id,
        startedAt: twelveMinsAgo,
        status: 'running',
        syncedStepCount: 0
      }
    ];
  });

  const { result: card } = createApprovalCard({
    botId: bot.id,
    threadId: bot.id,
    conversationId: convId,
    toolName: 'run_command',
    title: 'Run deploy script',
    target: 'npm run deploy',
    reason: 'Needs OK'
  });

  decideApproval(card.id, 'once');
  const turnAfterApprove = loadState().conversationBindings[convId].turns[0];
  assert.ok(turnAfterApprove.lastActivityAt, 'decideApproval must refresh turn.lastActivityAt');

  syncPendingTurns();
  assert.equal(
    loadState().conversationBindings[convId].turns[0].status,
    'running',
    'Turn must stay running immediately after approving a >10m card'
  );
  cancelThreadTurns(bot.id);
});

test('cancelThreadTurns finishes routine run records and RoutineScheduler reconciles orphaned running routines', async () => {
  const { result: bot } = upsertBot({ name: 'RoutineStopBot', instructions: 'Run check-ins.' });
  const { result: routine } = upsertRoutine({
    botId: bot.id,
    name: 'Hourly Watch',
    prompt: 'Check health',
    triggerType: 'interval',
    intervalMinutes: 60
  });

  await runRoutineNow(routine.id, { trigger: 'manual' });
  const afterStart = loadState().routines.find((r) => r.id === routine.id);
  assert.equal(afterStart.lastRunStatus, 'running');

  // Stopping the bot thread must finish the routine run record instead of leaving it wedged in 'running'
  cancelThreadTurns(bot.id);
  const afterCancel = loadState().routines.find((r) => r.id === routine.id);
  assert.equal(afterCancel.lastRunStatus, 'failed');
  assert.ok(afterCancel.history.every((h) => h.status !== 'running'));

  // Simulate an orphaned 'running' routine from a crash (>2m old, no running turn)
  mutateState((s) => {
    const r = s.routines.find((x) => x.id === routine.id);
    r.lastRunStatus = 'running';
    r.lastRunAt = new Date(Date.now() - 5 * 60_000).toISOString();
    r.history.unshift({ id: 'run_orphan', status: 'running', startedAt: r.lastRunAt });
  });

  const scheduler = new RoutineScheduler();
  await scheduler.tick(new Date(), { ignoreDowntime: true });
  const afterReconcile = loadState().routines.find((r) => r.id === routine.id);
  assert.notEqual(afterReconcile.lastRunStatus, 'running', 'Orphaned running routine must be reconciled on tick');
});

test('recoverUnresponsiveTurns recovers ingested-but-silent reused conversations and never-started new conversations', async () => {
  const { result: bot } = upsertBot({ name: 'IdleWakeBot', instructions: 'Recover idle turns.' });

  // Case 1: Reused conversation where Antigravity wrote SYSTEM_MESSAGE step 2 but never produced a PLANNER_RESPONSE
  const reusedConv = '44445555-6666-7777-8888-999900001111';
  const logsDir = join(env.brainDir, reusedConv, '.system_generated', 'logs');
  mkdirSync(logsDir, { recursive: true });
  const tp = join(logsDir, 'transcript.jsonl');
  writeFileSync(
    tp,
    [
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: 'Earlier prompt' }),
      JSON.stringify({
        step_index: 1,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        content: 'Earlier reply'
      }),
      JSON.stringify({
        step_index: 2,
        source: 'SYSTEM',
        type: 'SYSTEM_MESSAGE',
        content: '[Message] timestamp=2026-11-25T10:00:00Z sender=system content=Are you still awake?'
      })
    ].join('\n') + '\n',
    'utf-8'
  );

  // Temporarily enable non-dry-run recovery check via dryRun=0 + stubbed LS address?
  // Note: recoverUnresponsiveTurns exits early in dryRun, so verify both the guard and non-dry-run path safely.
  const prevDry = process.env.GRAVITYBOT_DRY_RUN;
  const prevLs = process.env.ANTIGRAVITY_LS_ADDRESS;
  const prevExe = process.env.ANTIGRAVITY_AGENTAPI_EXE;
  const prevProj = process.env.ANTIGRAVITY_PROJECT_ID;
  const prevConv = process.env.ANTIGRAVITY_CONVERSATION_ID;
  const fakeAgentApi = join(env.root, 'agentapi');
  writeFileSync(
    fakeAgentApi,
    `#!${process.execPath}\nconsole.log(JSON.stringify({ conversationId: '55556666-7777-8888-9999-000011112222' }));\n`,
    { mode: 0o755 }
  );

  try {
    process.env.GRAVITYBOT_DRY_RUN = '0';
    process.env.ANTIGRAVITY_LS_ADDRESS = '127.0.0.1:1';
    process.env.ANTIGRAVITY_AGENTAPI_EXE = fakeAgentApi;
    process.env.ANTIGRAVITY_PROJECT_ID = process.env.GRAVITYBOT_PROJECT_ID;
    delete process.env.ANTIGRAVITY_CONVERSATION_ID;

    mutateState((s) => {
      findBot(s, bot.id).activeConversationId = reusedConv;
      const b = bindConversation(reusedConv, { botId: bot.id, kind: 'direct', transcriptPath: tp }).result;
      b.turns = [
        {
          id: 't_old',
          expectedTurnIndex: 0,
          afterStepIndex: -1,
          matchedUserStepIndex: 0,
          deliveredStepIndex: 1,
          status: 'done'
        },
        {
          id: 't_stuck_ingested',
          expectedTurnIndex: 1,
          afterStepIndex: 1,
          reusedThread: true,
          rawPrompt: 'Are you still awake?',
          targetThreadId: bot.id,
          targetType: 'bot',
          botId: bot.id,
          startedAt: new Date(Date.now() - 30_000).toISOString(),
          status: 'running',
          syncedStepCount: 0
        }
      ];
    });

    const recovered = await recoverUnresponsiveTurns();
    assert.equal(recovered.length, 1, 'Ingested-but-silent reused turn must be recovered onto a fresh conversation');
    assert.equal(recovered[0].ok, true, recovered[0].error || 'Relaunch should succeed');
    assert.equal(recovered[0].conversationId, '55556666-7777-8888-9999-000011112222');
    assert.equal(loadState().conversationBindings[reusedConv].turns[1].status, 'superseded');
    assert.ok(
      loadState().conversationBindings['55556666-7777-8888-9999-000011112222'].turns[0].recoveredAt,
      'Relaunched turn is marked recoveredAt so it never loops infinitely'
    );
    assert.equal(getAgentApiHealth().ok, true);

    // Case 2: Brand-new conversation whose transcript was never created after 30s recovers once,
    // and the relaunched turn (which has recoveredAt) does NOT loop a second time.
    const ghostConv = '66667777-8888-9999-0000-111122223333';
    mutateState((s) => {
      findBot(s, bot.id).activeConversationId = ghostConv;
      const b = bindConversation(ghostConv, { botId: bot.id, kind: 'direct' }).result;
      b.turns = [
        {
          id: 't_ghost_new',
          expectedTurnIndex: 0,
          afterStepIndex: -1,
          reusedThread: false,
          rawPrompt: 'Wake up fresh thread',
          targetThreadId: bot.id,
          targetType: 'bot',
          botId: bot.id,
          startedAt: new Date(Date.now() - 35_000).toISOString(),
          status: 'running',
          syncedStepCount: 0
        }
      ];
    });
    const recoveredNew = await recoverUnresponsiveTurns();
    assert.equal(recoveredNew.length, 1, 'Never-started new conversation with no transcript must recover once');
    assert.equal(loadState().conversationBindings[ghostConv].turns[0].status, 'superseded');
  } finally {
    process.env.GRAVITYBOT_DRY_RUN = prevDry;
    if (prevLs === undefined) delete process.env.ANTIGRAVITY_LS_ADDRESS;
    else process.env.ANTIGRAVITY_LS_ADDRESS = prevLs;
    if (prevExe === undefined) delete process.env.ANTIGRAVITY_AGENTAPI_EXE;
    else process.env.ANTIGRAVITY_AGENTAPI_EXE = prevExe;
    if (prevProj === undefined) delete process.env.ANTIGRAVITY_PROJECT_ID;
    else process.env.ANTIGRAVITY_PROJECT_ID = prevProj;
    if (prevConv === undefined) delete process.env.ANTIGRAVITY_CONVERSATION_ID;
    else process.env.ANTIGRAVITY_CONVERSATION_ID = prevConv;
    cancelThreadTurns(bot.id);
  }
});

test('Studio browser bridge propagates HTTP errors without spawning competing local Chrome, and Studio bundle compiles with SSE reconnect & double-answer guard', async () => {
  const { result: bot } = upsertBot({ name: 'BridgeCheckBot', instructions: 'Test browser bridge.' });
  const srv = createStudioServer({ port: 0, token: 'idle-test-token' });
  const { port } = await srv.start(0);
  try {
    // 1. /api/version exposes agentApiHealth
    const verRes = await fetch(`http://127.0.0.1:${port}/api/version?token=idle-test-token`);
    assert.equal(verRes.status, 200);
    const verJson = await verRes.json();
    assert.equal(typeof verJson.agentApiHealth?.ok, 'boolean');

    // 2. Calling bot_browser for an unknown botId via Studio bridge throws Studio's error directly
    await assert.rejects(
      () => executeBotBrowserViaStudioOrLocal({ botId: 'nonexistent-bot-xyz', action: 'snapshot' }),
      /Bot not found/i
    );

    // 3. Browser session status reports running:false cleanly when no process is alive
    const sess = getBotBrowserSession(bot.id);
    assert.equal(sess.getStatus().running, false);

    // 4. QuestionCard rejects duplicate sends via alreadyAnswered flag
    const { result: q } = createQuestionCard({ botId: bot.id, question: 'Continue?', options: ['Yes', 'No'] });
    const firstAns = answerQuestionCard(q.id, 'Yes').result;
    assert.equal(firstAns.status, 'answered');
    assert.equal(firstAns.alreadyAnswered, undefined);
    const secondAns = answerQuestionCard(q.id, 'No').result;
    assert.equal(secondAns.alreadyAnswered, true);
    assert.equal(secondAns.answer, 'Yes');

    // 5. Bundled Studio JS compiles cleanly and includes SSE reconnect + version guard
    const js = bundleStudioJs();
    assert.doesNotThrow(() => new Function(js));
    assert.match(js, /scheduleLiveReconnect/);
    assert.match(js, /pendingTranscriptRender/);
  } finally {
    await srv.stop();
  }
});
