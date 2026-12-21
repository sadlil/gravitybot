import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import vm from 'node:vm';
import { setupTestEnv, waitFor } from './helpers.mjs';

const env = setupTestEnv('gb-cli-driver-');
const prevDryRun = process.env.GRAVITYBOT_DRY_RUN;
delete process.env.GRAVITYBOT_DRY_RUN;

const mockAgyPath = join(env.root, 'mock-agy.mjs');
const spawnLogPath = join(env.root, 'mock-agy-spawns.jsonl');

const MOCK_AGY_SRC = `#!/usr/bin/env node
import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const args = process.argv.slice(2);
if (args.includes('--version')) {
  console.log('1.5.23-mock');
  process.exit(0);
}
if (args[0] === 'login' && args.includes('--status')) {
  if (process.env.MOCK_AGY_AUTH_STATE === 'signed_out') {
    console.log('Not signed in.');
    process.exit(1);
  }
  if (process.env.MOCK_AGY_AUTH_STATE === 'signed_in') {
    console.log('Signed in as tester@example.com (Google OAuth).');
    process.exit(0);
  }
  process.exit(0);
}

const logPath = process.env.MOCK_AGY_LOG;
function getArg(flag) {
  const idx = args.indexOf(flag);
  return idx >= 0 ? args[idx + 1] || '' : '';
}

const resumeConv = getArg('--conversation');
const model = getArg('--model');
const agent = getArg('--agent');
const convId = resumeConv || ('conv-' + process.pid + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6));

if (logPath) {
  appendFileSync(logPath, JSON.stringify({
    event: 'spawn',
    pid: process.pid,
    convId,
    resumeConv,
    model,
    agent,
    args,
    hasTokenEnv: Boolean(process.env.GRAVITYBOT_TOKEN || process.env.GRAVITYBOT_LAN_TOKEN || process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN)
  }) + '\\n');
}

if (process.env.MOCK_AGY_INIT_AUTH_ERR === '1') {
  console.error('authentication required: please sign in');
  process.exit(1);
}

const initDelayMs = Number.parseInt(process.env.MOCK_AGY_SLOW_INIT_MS || '0', 10) || 0;
let initialized = false;
const emitInit = () => {
  if (initialized) return;
  initialized = true;
  console.log(JSON.stringify({
    event: 'init',
    conversation_id: convId,
    init: { model, agent, cwd: process.cwd(), tools: ['run_command'], permission_mode: 'auto' }
  }));
};
if (initDelayMs > 0) {
  setTimeout(emitInit, initDelayMs).unref();
} else {
  emitInit();
}

let turns = 0;
const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let msg;
  try { msg = JSON.parse(trimmed); } catch { return; }
  if (msg.event !== 'user') return;
  turns += 1;
  const text = String(msg.message?.content || '');
  if (logPath) {
    appendFileSync(logPath, JSON.stringify({ event: 'turn', pid: process.pid, convId, turns, text }) + '\\n');
  }
  if (text.includes('__AUTH_FAIL__')) {
    console.error('authentication required');
    process.exit(1);
  }
  if (text.includes('__CRASH_TURN__')) {
    console.error('transient worker crash');
    process.exit(2);
  }
  if (text.includes('__BOM_NOISE__')) {
    console.log('diagnostic non-json line');
    process.stdout.write('\\uFEFF' + JSON.stringify({
      event: 'result',
      result: { conversation_id: convId, status: 'SUCCESS', response: 'Clean BOM reply #' + turns, num_turns: turns }
    }) + '\\n');
    return;
  }
  if (text.includes('__ERR_RESULT__')) {
    console.log(JSON.stringify({
      event: 'result',
      result: { conversation_id: convId, status: 'ERROR', response: '', error: 'Model execution failed', num_turns: turns }
    }));
    return;
  }
  if (text.includes('__SLOW__')) {
    setTimeout(() => {
      console.log(JSON.stringify({
        event: 'result',
        result: { conversation_id: convId, status: 'SUCCESS', response: 'Slow done', num_turns: turns }
      }));
    }, 8000).unref();
    return;
  }
  if (text.includes('__DELAYED_180__')) {
    const turnNum = turns;
    setTimeout(() => {
      console.log(JSON.stringify({
        event: 'result',
        result: { conversation_id: convId, status: 'SUCCESS', response: 'Delayed reply #' + turnNum + ' (pid=' + process.pid + ')', num_turns: turnNum }
      }));
    }, 180).unref();
    return;
  }
  if (text.includes('__BURST_DELTAS__')) {
    for (let i = 0; i < 50; i += 1) {
      console.log(JSON.stringify({
        event: 'step_update',
        step_update: {
          conversation_id: convId,
          step_index: 2,
          state: 'ACTIVE',
          step_type: 'agent_response',
          text_delta: 'word' + i + ' '
        }
      }));
    }
  }
  if (text.includes('__TOOL__')) {
    console.log(JSON.stringify({
      event: 'step_update',
      step_update: {
        conversation_id: convId,
        step_index: 1,
        state: 'DONE',
        step_type: 'tool',
        tool_name: 'write_to_file',
        tool_info: { name: 'write_to_file', parameters: { TargetFile: '/tmp/cli-note.md' } }
      }
    }));
  }
  const reply = 'Mock reply #' + turns + ' (pid=' + process.pid + ')';
  console.log(JSON.stringify({
    event: 'result',
    result: { conversation_id: convId, status: 'SUCCESS', response: reply, num_turns: turns }
  }));
});

rl.on('close', () => {
  if (logPath) {
    appendFileSync(logPath, JSON.stringify({ event: 'exit', pid: process.pid, convId }) + '\\n');
  }
  process.exit(0);
});
`;

writeFileSync(mockAgyPath, MOCK_AGY_SRC, 'utf-8');
chmodSync(mockAgyPath, 0o755);

process.env.GRAVITYBOT_AGY_EXE = mockAgyPath;
process.env.MOCK_AGY_LOG = spawnLogPath;

const {
  cancelThreadTurns,
  configureRuntime,
  findBot,
  getCliPoolStats,
  handoffBetweenBots,
  loadState,
  openCliSession,
  parseTranscriptTurns,
  probeAgyCli,
  readStateVersion,
  resetCliProbeCache,
  resolveRuntimeMode,
  sendChatMessage,
  sendCliTurn,
  stopAllCliWorkers,
  summarizeToolCall,
  upsertBot,
  upsertRoutine
} = await import('../src/runtime/index.mjs').then(async (rt) => {
  const store = await import('../src/store/index.mjs');
  const routines = await import('../src/routines/service.mjs');
  return { ...rt, ...store, ...routines };
});
const { createStudioServer } = await import('../src/studio/server.mjs');
const { bundleStudioJs, loadPreloadJs } = await import('../src/studio/assets.mjs');

function readSpawnEvents() {
  try {
    return readFileSync(spawnLogPath, 'utf-8')
      .split(/\r?\n/)
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}

test.after(async () => {
  await stopAllCliWorkers();
  delete process.env.GRAVITYBOT_AGY_EXE;
  delete process.env.MOCK_AGY_LOG;
  delete process.env.GRAVITYBOT_CLI_IDLE_MS;
  delete process.env.GRAVITYBOT_CLI_MAX_WORKERS;
  delete process.env.GRAVITYBOT_MCP_PROCESS;
  if (prevDryRun !== undefined) process.env.GRAVITYBOT_DRY_RUN = prevDryRun;
  env.cleanup();
});

test('runtime mode resolution respects App-first precedence, CLI fallback when enabled, and MCP queueing', async () => {
  resetCliProbeCache();
  const probe = probeAgyCli({ force: true });
  assert.equal(probe.available, true);
  assert.equal(probe.version, '1.5.23-mock');

  const prevLs = process.env.ANTIGRAVITY_LS_ADDRESS;
  const prevRt = process.env.GRAVITYBOT_RUNTIME;
  try {
    // 1. Desktop App present -> sidecar wins in auto mode
    process.env.ANTIGRAVITY_LS_ADDRESS = '127.0.0.1:49999';
    configureRuntime({ mode: 'auto', allowCliInProcess: true });
    assert.equal(resolveRuntimeMode(), 'sidecar');

    // 2. Desktop App absent + allowCliInProcess -> cli mode
    delete process.env.ANTIGRAVITY_LS_ADDRESS;
    assert.equal(resolveRuntimeMode(), 'cli');

    // 3. Explicit sidecar without App -> unavailable
    configureRuntime({ mode: 'sidecar', allowCliInProcess: true });
    assert.equal(resolveRuntimeMode(), 'unavailable');

    // 4. Explicit cli without App -> cli
    configureRuntime({ mode: 'cli', allowCliInProcess: false });
    assert.equal(resolveRuntimeMode(), 'cli');

    // 5. MCP subprocess never spawns nested CLI workers; it queues to pendingDispatches
    process.env.GRAVITYBOT_MCP_PROCESS = '1';
    assert.equal(resolveRuntimeMode(), 'unavailable');

    const { result: b1 } = upsertBot({ name: 'McpQueueA', instructions: 'Delegate' });
    const { result: b2 } = upsertBot({ name: 'McpQueueB', instructions: 'Receive' });
    const queuedRes = await handoffBetweenBots({
      fromBotId: b1.id,
      toBotId: b2.id,
      message: 'Handle this in Server process',
      expectReply: true
    });
    assert.equal(queuedRes.ok, true);
    assert.equal(queuedRes.launch.queued, true);
    assert.ok(loadState().pendingDispatches.length >= 1);
  } finally {
    delete process.env.GRAVITYBOT_MCP_PROCESS;
    if (prevLs !== undefined) process.env.ANTIGRAVITY_LS_ADDRESS = prevLs;
    else delete process.env.ANTIGRAVITY_LS_ADDRESS;
    if (prevRt !== undefined) process.env.GRAVITYBOT_RUNTIME = prevRt;
    else delete process.env.GRAVITYBOT_RUNTIME;
    configureRuntime({ mode: 'auto', allowCliInProcess: true });
  }
});

test('cli driver strips server auth tokens, validates conversationId, and enforces maxWorkers eviction', async () => {
  const prevTok = process.env.GRAVITYBOT_TOKEN;
  const prevLanTok = process.env.GRAVITYBOT_LAN_TOKEN;
  const prevMax = process.env.GRAVITYBOT_CLI_MAX_WORKERS;
  process.env.GRAVITYBOT_TOKEN = 'top-secret-hub-token';
  process.env.GRAVITYBOT_LAN_TOKEN = 'top-secret-lan-token-0123456789abcd';
  process.env.GRAVITYBOT_CLI_MAX_WORKERS = '2';

  try {
    // Reject flag-injection conversation IDs
    const badRes = await openCliSession({ botId: 'bot-atlas', resumeConversationId: '--dangerously-skip-permissions' });
    assert.equal(badRes.ok, false);
    assert.match(badRes.error, /Invalid conversation ID/);

    const s1 = await openCliSession({ botId: 'bot-atlas', model: 'gemini-4-hydrogen-medium' });
    const s2 = await openCliSession({ botId: 'bot-atlas', model: 'gemini-4-hydrogen-medium' });
    assert.equal(s1.ok, true);
    assert.equal(s2.ok, true);
    assert.equal(getCliPoolStats().activeWorkers, 2);

    const spawnEvs = readSpawnEvents().filter((e) => e.convId === s1.conversationId || e.convId === s2.conversationId);
    assert.equal(spawnEvs.length, 2);
    assert.equal(
      spawnEvs.every((e) => e.hasTokenEnv === false),
      true,
      'Studio auth secrets must be stripped'
    );

    // Opening a 3rd idle worker evicts the oldest idle worker (s1)
    const s3 = await openCliSession({ botId: 'bot-atlas', model: 'gemini-4-hydrogen-medium' });
    assert.equal(s3.ok, true);
    assert.equal(getCliPoolStats().activeWorkers, 2);
    await waitFor(() => readSpawnEvents().some((e) => e.event === 'exit' && e.convId === s1.conversationId));
  } finally {
    if (prevTok !== undefined) process.env.GRAVITYBOT_TOKEN = prevTok;
    else delete process.env.GRAVITYBOT_TOKEN;
    if (prevLanTok !== undefined) process.env.GRAVITYBOT_LAN_TOKEN = prevLanTok;
    else delete process.env.GRAVITYBOT_LAN_TOKEN;
    if (prevMax !== undefined) process.env.GRAVITYBOT_CLI_MAX_WORKERS = prevMax;
    else delete process.env.GRAVITYBOT_CLI_MAX_WORKERS;
    await stopAllCliWorkers();
  }
});

test('cli driver reuses warm worker across turns, serializes concurrent turns FIFO, and throttles stream deltas', async () => {
  configureRuntime({ mode: 'cli', allowCliInProcess: true });
  process.env.GRAVITYBOT_CLI_IDLE_MS = '10000';

  try {
    const { result: bot } = upsertBot({ name: 'VmPilot', instructions: 'Help on headless VMs.' });

    // Turn 1: spawns worker, records CLI library item, and throttles 50 streaming deltas
    const verBeforeBurst = readStateVersion();
    const res1 = await sendChatMessage({ threadId: bot.id, text: 'Hello __TOOL__ __BURST_DELTAS__' });
    assert.equal(res1.ok, true);
    assert.equal(res1.launch.runtime, 'cli');
    const convId = res1.launch.conversationId;
    assert.ok(convId);

    await waitFor(() => {
      const b = findBot(loadState(), bot.id);
      return b?.status === 'idle' && b.messages.some((m) => m.role === 'bot' && /Mock reply #1/.test(m.text))
        ? b
        : null;
    });
    const verAfterBurst = readStateVersion();
    assert.ok(
      verAfterBurst - verBeforeBurst <= 12,
      `Expected throttled state writes, got ${verAfterBurst - verBeforeBurst}`
    );

    const botAfterTurn1 = findBot(loadState(), bot.id);
    assert.ok(botAfterTurn1.library.some((it) => it.kind === 'file' && it.path === '/tmp/cli-note.md'));

    const spawnsAfterTurn1 = readSpawnEvents().filter((e) => e.event === 'spawn' && e.convId === convId);
    assert.equal(spawnsAfterTurn1.length, 1);
    assert.equal(spawnsAfterTurn1[0].agent, bot.id);
    const firstPid = spawnsAfterTurn1[0].pid;

    // Turn 2 (immediate): must reuse the EXACT same worker PID!
    const res2 = await sendChatMessage({ threadId: bot.id, text: 'Second turn' });
    assert.equal(res2.launch.conversationId, convId);
    assert.equal(res2.launch.reusedThread, true);
    await waitFor(() => {
      const b = findBot(loadState(), bot.id);
      return b?.status === 'idle' && b.messages.some((m) => m.role === 'bot' && /Mock reply #2/.test(m.text))
        ? b
        : null;
    });

    const spawnsAfterTurn2 = readSpawnEvents().filter((e) => e.event === 'spawn' && e.convId === convId);
    assert.equal(spawnsAfterTurn2.length, 1, 'Warm worker reused without respawning');
    const turnsOnFirstPid = readSpawnEvents().filter((e) => e.event === 'turn' && e.pid === firstPid);
    assert.equal(turnsOnFirstPid.length, 2);

    // Concurrent FIFO queuing on the same worker: two rapid turns serialize cleanly on one worker
    const session = (
      await openCliSession({
        botId: bot.id,
        model: 'gemini-4-hydrogen-medium',
        resumeConversationId: convId
      })
    ).session;
    const fifoResults = [];
    const q1 = sendCliTurn(session, '__DELAYED_180__', {
      onResult: (_cid, r) => fifoResults.push(r.response)
    });
    const q2 = sendCliTurn(session, 'Follow-up after delay', {
      onResult: (_cid, r) => fifoResults.push(r.response)
    });
    // Arm short idle TTL now so scheduleIdleClose uses it only after both FIFO turns finish
    process.env.GRAVITYBOT_CLI_IDLE_MS = '350';
    assert.equal(q1.queued, false);
    assert.equal(q2.queued, true);
    await waitFor(() => (fifoResults.length === 2 ? true : null));
    assert.match(fifoResults[0], /Delayed reply #3/);
    assert.match(fifoResults[1], /Mock reply #4/);

    // Wait past idle TTL -> worker closes gracefully
    await waitFor(() => readSpawnEvents().some((e) => e.event === 'exit' && e.pid === firstPid), {
      timeoutMs: 6000,
      message: 'Idle CLI worker did not exit'
    });

    // Turn 3 after idle eviction: respawns with --conversation <convId>
    process.env.GRAVITYBOT_CLI_IDLE_MS = '10000';
    const res3 = await sendChatMessage({ threadId: bot.id, text: 'Third turn after idle' });
    assert.equal(res3.launch.conversationId, convId);
    await waitFor(() => {
      const b = findBot(loadState(), bot.id);
      return b?.status === 'idle' &&
        b.messages.some(
          (m) => m.role === 'bot' && /pid=/.test(m.text) && !new RegExp(`pid=${firstPid}\\b`).test(m.text)
        )
        ? b
        : null;
    });

    const spawnsAfterTurn3 = readSpawnEvents().filter((e) => e.event === 'spawn' && e.convId === convId);
    assert.equal(spawnsAfterTurn3.length, 2);
    assert.equal(spawnsAfterTurn3[1].resumeConv, convId);
  } finally {
    delete process.env.GRAVITYBOT_CLI_IDLE_MS;
    await stopAllCliWorkers();
  }
});

test('cli driver aborts slow turns on cancelThreadTurns and surfaces CLI/auth errors cleanly', async () => {
  configureRuntime({ mode: 'cli', allowCliInProcess: true });
  const { result: bot } = upsertBot({ name: 'CancelErrBot', instructions: 'Test stop & errors.' });

  // 1. Slow turn -> cancelThreadTurns kills worker and marks Bot idle
  const slowRes = await sendChatMessage({ threadId: bot.id, text: 'Run __SLOW__' });
  const slowConv = slowRes.launch.conversationId;
  await waitFor(() => readSpawnEvents().some((e) => e.event === 'turn' && e.convId === slowConv));
  const cancelRes = cancelThreadTurns(bot.id);
  assert.ok(cancelRes.stoppedCount >= 1);
  assert.equal(findBot(loadState(), bot.id).status, 'idle');

  // 2. ERROR result payload -> error card delivered immediately
  await sendChatMessage({ threadId: bot.id, text: 'Trigger __ERR_RESULT__' });
  await waitFor(() => {
    const b = findBot(loadState(), bot.id);
    return b?.status === 'idle' && b.messages.some((m) => m.kind === 'error' && /Model execution failed/.test(m.text))
      ? b
      : null;
  });

  // 3. Process exits with authentication required -> friendly sign-in hint
  await sendChatMessage({ threadId: bot.id, text: 'Trigger __AUTH_FAIL__' });
  await waitFor(() => {
    const b = findBot(loadState(), bot.id);
    return b?.status === 'idle' && b.messages.some((m) => m.kind === 'error' && /not signed in/i.test(m.text))
      ? b
      : null;
  });
  await stopAllCliWorkers();
});

test('transcript parser maps agy CLI tool names (view_file, write_to_file, replace_file_content, browser_subagent)', () => {
  const convId = 'conv-cli-tools-1';
  const logsDir = join(env.brainDir, convId, '.system_generated', 'logs');
  mkdirSync(logsDir, { recursive: true });
  const lines = [
    { step_index: 0, type: 'USER_INPUT', created_at: '2026-12-13T10:00:00Z', content: 'Update docs' },
    {
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      source: 'MODEL',
      status: 'DONE',
      tool_calls: [
        { name: 'view_file', args: { AbsolutePath: '/tmp/notes.md' } },
        { name: 'write_to_file', args: { TargetFile: '/tmp/out.md' } },
        { name: 'replace_file_content', args: { TargetFile: '/tmp/patch.mjs' } },
        { name: 'browser_subagent', args: { Url: 'https://example.com/docs', Task: 'Read docs' } }
      ]
    },
    { step_index: 2, type: 'PLANNER_RESPONSE', source: 'MODEL', status: 'DONE', content: 'Done.' }
  ];
  writeFileSync(join(logsDir, 'transcript_full.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n') + '\n');

  const turns = parseTranscriptTurns(convId);
  assert.equal(turns.length, 1);
  assert.equal(turns[0].steps[0].label, 'Read notes.md');
  assert.equal(turns[0].steps[1].label, 'Created out.md');
  assert.equal(turns[0].steps[2].label, 'Edited patch.mjs');
  assert.equal(turns[0].steps[3].kind, 'browser');
  assert.equal(turns[0].libraryItems.length, 2);
  assert.deepEqual(
    turns[0].libraryItems.map((i) => i.path),
    ['/tmp/out.md', '/tmp/patch.mjs']
  );
});

test('Server mode HTTP end-to-end: /healthz, /api/bootstrap runtime status, chat turn via CLI driver, and clean stop', async () => {
  const studio = createStudioServer({
    serverMode: true,
    runtime: 'cli',
    host: '127.0.0.1',
    port: 0,
    token: 'server-mode-test-token-0123456789abcdef',
    lanPort: 0
  });
  try {
    const info = await studio.start();
    assert.equal(info.mode, 'cli');
    assert.ok(info.port > 0);

    // /healthz works without auth token (GET + HEAD)
    const healthHead = await fetch(`http://127.0.0.1:${info.port}/healthz`, { method: 'HEAD' });
    assert.equal(healthHead.status, 200);
    const healthRes = await fetch(`http://127.0.0.1:${info.port}/healthz`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.mode, 'cli');
    assert.equal(typeof healthJson.uptimeSeconds, 'number');
    assert.equal(healthJson.agyAvailable, true);
    assert.ok(healthJson.cliWorkers && typeof healthJson.cliWorkers.maxWorkers === 'number');

    // /api/runtime supports ?refresh=1 and returns rich runtime diagnostics
    process.env.MOCK_AGY_AUTH_STATE = 'signed_out';
    const signedOutRes = await fetch(`http://127.0.0.1:${info.port}/api/runtime?refresh=1`, {
      headers: { Authorization: `Bearer ${info.token}` }
    });
    assert.equal(signedOutRes.status, 200);
    const signedOutJson = await signedOutRes.json();
    assert.equal(signedOutJson.runtime.agyAuthState, 'signed_out');

    // Once agy login succeeds in another terminal, /api/bootstrap re-probes stale signed_out state automatically
    process.env.MOCK_AGY_AUTH_STATE = 'signed_in';
    const bootRes = await fetch(`http://127.0.0.1:${info.port}/api/bootstrap`, {
      headers: { 'X-Sidecar-Token': info.token }
    });
    assert.equal(bootRes.status, 200);
    const bootJson = await bootRes.json();
    assert.equal(bootJson.runtime?.mode, 'cli');
    assert.equal(bootJson.runtime?.agyVersion, '1.5.23-mock');
    assert.equal(bootJson.runtime?.agyAuthState, 'signed_in');

    const rtRes = await fetch(`http://127.0.0.1:${info.port}/api/runtime?refresh=1`, {
      headers: { Authorization: `Bearer ${info.token}` }
    });
    assert.equal(rtRes.status, 200);
    const rtJson = await rtRes.json();
    assert.equal(rtJson.ok, true);
    assert.equal(rtJson.runtime.agyPath, mockAgyPath);
    assert.equal(rtJson.runtime.agyVersion, '1.5.23-mock');
    assert.equal(rtJson.runtime.agyAuthState, 'signed_in');
    assert.ok(rtJson.runtime.cliWorkers.maxWorkers >= 1);
    assert.equal(typeof rtJson.uptimeSeconds, 'number');
    delete process.env.MOCK_AGY_AUTH_STATE;

    const bot = bootJson.bots[0];
    assert.ok(bot?.id);

    // Send chat message via HTTP API and verify mock agy replies
    const sendRes = await fetch(`http://127.0.0.1:${info.port}/api/chat/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': info.token },
      body: JSON.stringify({ threadId: bot.id, text: 'Hello over HTTP Server mode' })
    });
    assert.equal(sendRes.status, 200);
    const sendJson = await sendRes.json();
    assert.equal(sendJson.launch.runtime, 'cli');

    await waitFor(() => {
      const b = findBot(loadState(), bot.id);
      return b?.status === 'idle' && b.messages.some((m) => m.role === 'bot' && /Mock reply/.test(m.text)) ? b : null;
    });

    // Sidecar bridge routes reject cleanly in CLI server mode
    const sidecarBridgeRes = await fetch(`http://127.0.0.1:${info.port}/_sidecar/new-conversation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': info.token },
      body: JSON.stringify({ message: 'hi' })
    });
    assert.equal(sidecarBridgeRes.status, 500);
    const sidecarErr = await sidecarBridgeRes.json();
    assert.match(sidecarErr.error, /Desktop App mode/);
  } finally {
    await studio.stop();
  }
});

test('gravitybot serve subprocess starts in Server mode, handles chat, and exits 0 on SIGTERM; run-routine waits for CLI completion', async () => {
  const subDataDir = join(env.root, 'serve-sub-data');
  mkdirSync(subDataDir, { recursive: true });
  const cliPath = join(process.cwd(), 'bin', 'gravitybot.mjs');
  const childEnv = { ...process.env };
  delete childEnv.ANTIGRAVITY_LS_ADDRESS;
  delete childEnv.GRAVITYBOT_DRY_RUN;
  childEnv.GRAVITYBOT_AGY_EXE = mockAgyPath;

  const child = spawn(process.execPath, [cliPath, 'serve', '--port=0', `--data-dir=${subDataDir}`, '--runtime=cli'], {
    env: childEnv,
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => (stdout += d.toString()));
  child.stderr.on('data', (d) => (stderr += d.toString()));

  try {
    const urlMatch = await waitFor(
      () => /Open UI:\s*(http:\/\/127\.0\.0\.1:(\d+)\/\?token=([a-f0-9]+))/i.exec(stdout),
      { timeoutMs: 15000, message: `serve did not print URL. stdout=${stdout} stderr=${stderr}` }
    );
    const port = Number(urlMatch[2]);
    const token = urlMatch[3];

    const health = await fetch(`http://127.0.0.1:${port}/healthz`).then((r) => r.json());
    assert.equal(health.ok, true);
    assert.equal(health.mode, 'cli');

    const boot = await fetch(`http://127.0.0.1:${port}/api/bootstrap`, {
      headers: { 'X-Sidecar-Token': token }
    }).then((r) => r.json());
    const bot = boot.bots[0];
    assert.ok(bot?.id);

    const sendRes = await fetch(`http://127.0.0.1:${port}/api/chat/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': token },
      body: JSON.stringify({ threadId: bot.id, text: 'Ping from CLI serve test' })
    });
    assert.equal(sendRes.status, 200);

    await waitFor(async () => {
      const b = await fetch(`http://127.0.0.1:${port}/api/bootstrap`, {
        headers: { 'X-Sidecar-Token': token }
      }).then((r) => r.json());
      const found = b.bots.find((x) => x.id === bot.id);
      return found?.status === 'idle' && found.messages.some((m) => m.role === 'bot' && /Mock reply/.test(m.text));
    });

    const exitPromise = new Promise((resolveExit) => child.once('close', (code) => resolveExit(code)));
    child.kill('SIGTERM');
    const exitCode = await exitPromise;
    assert.equal(exitCode, 0);
  } finally {
    if (child.exitCode === null) {
      child.kill('SIGKILL');
    }
    rmSync(subDataDir, { recursive: true, force: true });
  }

  // Test `gravitybot run-routine` in CLI mode waits for turn completion before exiting
  const { result: rtBot } = upsertBot({ name: 'CliRoutineBot', instructions: 'Run CLI routine' });
  const { result: rt } = upsertRoutine({
    name: 'Headless Check',
    botId: rtBot.id,
    prompt: 'Check status __DELAYED_180__',
    triggerType: 'cron',
    cronExpression: '0 9 * * *'
  });
  const rtOut = execFileSync(process.execPath, [cliPath, 'run-routine', rt.id], {
    env: {
      ...childEnv,
      GRAVITYBOT_DATA_DIR: env.dataDir,
      GRAVITYBOT_AGENTS_DIR: env.agentsDir,
      GRAVITYBOT_SKILLS_DIR: env.skillsDir,
      GRAVITYBOT_BRAIN_DIR: env.brainDir
    },
    encoding: 'utf-8',
    timeout: 15000
  });
  const rtJson = JSON.parse(rtOut.trim());
  assert.equal(rtJson.launch.runtime, 'cli');
  const finishedBot = findBot(loadState(), rtBot.id);
  assert.equal(finishedBot.status, 'idle');
  assert.ok(finishedBot.messages.some((m) => m.role === 'bot' && /Delayed reply/.test(m.text)));
});

test('Studio UI bundle compiles cleanly with standalone Server Mode runtime card and preload shim', () => {
  const bundle = bundleStudioJs();
  assert.doesNotThrow(() => new vm.Script(bundle, { filename: 'studio-bundle.js' }));
  assert.match(bundle, /function isEmbeddedInAntigravityApp/);
  assert.match(bundle, /Server Mode \(Antigravity CLI/);

  const standalonePreload = loadPreloadJs({ standalone: true });
  assert.doesNotThrow(() => new vm.Script(standalonePreload, { filename: 'preload-standalone.js' }));
  assert.match(standalonePreload, /standalone:\s*true/);
});

test('cli driver drains busy worker before model change, recovers queued turns on crash, and handles BOM/MCP names', async () => {
  configureRuntime({ mode: 'cli', allowCliInProcess: true });
  try {
    // 1. Model change while worker is busy waits for in-flight + queued turns to drain before spawning new model worker
    const s1 = await openCliSession({ botId: 'bot-atlas', model: 'gemini-4-hydrogen-medium' });
    assert.equal(s1.ok, true);
    const convId = s1.conversationId;
    const drainOrder = [];
    sendCliTurn(s1.session, '__DELAYED_180__', {
      onResult: (_cid, r) => drainOrder.push(`t1:${r.response}`)
    });
    sendCliTurn(s1.session, 'Queued same-model turn', {
      onResult: (_cid, r) => drainOrder.push(`t2:${r.response}`)
    });

    const s2Promise = openCliSession({
      botId: 'bot-atlas',
      model: 'gemini-4-hydrogen-high',
      resumeConversationId: convId
    });
    const s2 = await s2Promise;
    assert.equal(s2.ok, true);
    assert.equal(s2.reusedWorker, false);
    assert.equal(drainOrder.length, 2, 'Old model turns must finish draining before model switch');

    const spawnsForConv = readSpawnEvents().filter((e) => e.event === 'spawn' && e.convId === convId);
    assert.equal(spawnsForConv.length, 2);
    assert.equal(spawnsForConv[0].model, 'gemini-4-hydrogen-medium');
    assert.equal(spawnsForConv[1].model, 'gemini-4-hydrogen-high');
    assert.notEqual(spawnsForConv[0].pid, spawnsForConv[1].pid);

    // BOM + non-JSON preamble stdout edge case
    const bomResults = [];
    sendCliTurn(s2.session, '__BOM_NOISE__', {
      onResult: (_cid, r) => bomResults.push(r)
    });
    await waitFor(() => (bomResults.length === 1 ? bomResults[0] : null));
    assert.equal(bomResults[0].status, 'SUCCESS');
    assert.match(bomResults[0].response, /Clean BOM reply/);

    // 2. Worker crash while turns are queued fails active turn and recovers queued turns on replacement worker
    const crashResults = [];
    sendCliTurn(s2.session, '__CRASH_TURN__', {
      onResult: (_cid, r) => crashResults.push({ idx: 1, ...r })
    });
    sendCliTurn(s2.session, 'Recover me after crash', {
      onResult: (_cid, r) => crashResults.push({ idx: 2, ...r })
    });
    await waitFor(() => (crashResults.length === 2 ? crashResults : null));
    const t1 = crashResults.find((r) => r.idx === 1);
    const t2 = crashResults.find((r) => r.idx === 2);
    assert.equal(t1.status, 'ERROR');
    assert.match(t1.error, /transient worker crash/i);
    assert.equal(t2.status, 'SUCCESS');
    assert.match(t2.response, /Mock reply #1/);

    // 3. Auth failure fails both active and queued turns without respawning
    const authSpawnsBefore = readSpawnEvents().filter((e) => e.event === 'spawn' && e.convId === convId).length;
    const activeAfterCrash = (
      await openCliSession({ botId: 'bot-atlas', model: 'gemini-4-hydrogen-high', resumeConversationId: convId })
    ).session;
    const authResults = [];
    sendCliTurn(activeAfterCrash, '__AUTH_FAIL__', {
      onResult: (_cid, r) => authResults.push({ idx: 1, ...r })
    });
    sendCliTurn(activeAfterCrash, 'Should also fail without respawn', {
      onResult: (_cid, r) => authResults.push({ idx: 2, ...r })
    });
    await waitFor(() => (authResults.length === 2 ? authResults : null));
    assert.equal(authResults[0].status, 'ERROR');
    assert.equal(authResults[1].status, 'ERROR');
    assert.match(authResults[1].error, /not signed in/i);
    const authSpawnsAfter = readSpawnEvents().filter((e) => e.event === 'spawn' && e.convId === convId).length;
    assert.equal(authSpawnsAfter, authSpawnsBefore);

    // 4. summarizeToolCall strips multi-segment and double-underscore GravityBot MCP prefixes cleanly
    assert.equal(
      summarizeToolCall({ name: 'mcp_gravitybot_mcp_bot_computer_exec', args: { command: 'ls -la' } }, 0).kind,
      'command'
    );
    assert.equal(
      summarizeToolCall(
        { name: 'mcp__gravitybot_mcp__bot_browser', args: { action: 'open', url: 'https://example.com' } },
        1
      ).kind,
      'browser'
    );
  } finally {
    await stopAllCliWorkers();
  }
});

test('cancelThreadTurns aborts cold-start CLI launch before init completes and queued chat turns deliver cleanly', async () => {
  configureRuntime({ mode: 'cli', allowCliInProcess: true });
  const { result: bot } = upsertBot({ name: 'ColdStopBot', instructions: 'Test cold-start cancel and queuing.' });

  // 1. Cold-start abort while agy is still initializing
  const prevSlowInit = process.env.MOCK_AGY_SLOW_INIT_MS;
  process.env.MOCK_AGY_SLOW_INIT_MS = '3000';
  try {
    const launchPromise = sendChatMessage({ threadId: bot.id, text: 'Hello during slow init' });
    await waitFor(() => readSpawnEvents().some((e) => e.event === 'spawn' && e.agent === bot.id));
    const cancelRes = cancelThreadTurns(bot.id);
    assert.ok(cancelRes.stoppedCount >= 1);
    const launchRes = await launchPromise;
    assert.equal(launchRes.launch.aborted, true);
    assert.equal(findBot(loadState(), bot.id).status, 'idle');
  } finally {
    if (prevSlowInit !== undefined) process.env.MOCK_AGY_SLOW_INIT_MS = prevSlowInit;
    else delete process.env.MOCK_AGY_SLOW_INIT_MS;
  }

  // 2. Queued sequential sendChatMessage turns on the same Bot both deliver without premature stopSeenAt closure
  const r1 = await sendChatMessage({ threadId: bot.id, text: 'First __DELAYED_180__' });
  const r2 = await sendChatMessage({ threadId: bot.id, text: 'Second __DELAYED_180__' });
  assert.equal(r1.launch.conversationId, r2.launch.conversationId);
  await waitFor(() => {
    const b = findBot(loadState(), bot.id);
    const replies = b.messages.filter((m) => m.role === 'bot' && /Delayed reply/.test(m.text));
    return b.status === 'idle' && replies.length >= 2 ? b : null;
  });
  const replies = findBot(loadState(), bot.id).messages.filter((m) => m.role === 'bot' && /Delayed reply/.test(m.text));
  assert.match(replies[0].text, /Delayed reply #1/);
  assert.match(replies[1].text, /Delayed reply #2/);
  await stopAllCliWorkers();
});

test('gravitybot doctor reports readiness & cleans stale runtime, and serve prints friendly EADDRINUSE error', async () => {
  const cliPath = join(process.cwd(), 'bin', 'gravitybot.mjs');
  const docDataDir = join(env.root, 'doc-data');
  const docCfgDir = join(env.root, 'doc-cfg');
  mkdirSync(docDataDir, { recursive: true });
  mkdirSync(join(docCfgDir, 'plugins', 'gravitybot'), { recursive: true });
  writeFileSync(
    join(docCfgDir, 'plugins', 'gravitybot', 'plugin.json'),
    JSON.stringify({ name: 'gravitybot', version: '0.1.1' })
  );
  // Seed a stale studio_runtime.json with an impossible dead PID
  writeFileSync(
    join(docDataDir, 'studio_runtime.json'),
    JSON.stringify({ pid: 99999999, port: 44444, token: 'stale' })
  );

  const docEnv = {
    ...process.env,
    GRAVITYBOT_DATA_DIR: docDataDir,
    ANTIGRAVITY_CONFIG_DIR: docCfgDir,
    GRAVITYBOT_AGY_EXE: mockAgyPath,
    MOCK_AGY_AUTH_STATE: 'signed_in'
  };
  delete docEnv.ANTIGRAVITY_LS_ADDRESS;
  delete docEnv.GRAVITYBOT_DRY_RUN;

  const docJson = JSON.parse(
    execFileSync(
      process.execPath,
      [cliPath, 'doctor', '--json', `--data-dir=${docDataDir}`, `--config-dir=${docCfgDir}`],
      {
        env: docEnv,
        encoding: 'utf-8',
        timeout: 8000
      }
    )
  );
  assert.equal(docJson.agy.available, true);
  assert.equal(docJson.agy.authState, 'signed_in');
  assert.equal(docJson.plugin.installed, true);
  assert.equal(docJson.serverModeReady, true);
  assert.equal(docJson.dataDir.studioRuntime.cleaned, true);

  // When signed out, doctor --strict exits 1
  let strictCode = 0;
  try {
    execFileSync(
      process.execPath,
      [cliPath, 'doctor', '--strict', `--data-dir=${docDataDir}`, `--config-dir=${docCfgDir}`],
      {
        env: { ...docEnv, MOCK_AGY_AUTH_STATE: 'signed_out' },
        encoding: 'utf-8',
        timeout: 8000
      }
    );
  } catch (err) {
    strictCode = err.status;
  }
  assert.equal(strictCode, 1);

  // Port in use error gives actionable guidance
  const blocker = createServer();
  await new Promise((resolve) => blocker.listen(0, '127.0.0.1', resolve));
  const busyPort = blocker.address().port;
  try {
    let serveErr = '';
    let serveCode = 0;
    try {
      execFileSync(process.execPath, [cliPath, 'serve', `--port=${busyPort}`, `--data-dir=${docDataDir}`], {
        env: docEnv,
        encoding: 'utf-8',
        timeout: 8000
      });
    } catch (err) {
      serveCode = err.status;
      serveErr = String(err.stderr || err.message || '');
    }
    assert.equal(serveCode, 1);
    assert.match(serveErr, /already in use/i);
    assert.match(serveErr, /--port=/);
  } finally {
    await new Promise((resolve) => blocker.close(resolve));
    rmSync(docDataDir, { recursive: true, force: true });
    rmSync(docCfgDir, { recursive: true, force: true });
  }
});

test('gravitybot healthcheck probes running server, handles wildcard host, and exits 1 when stopped', async () => {
  const { checkStudioHealth, resolveHealthcheckTarget } = await import('../src/studio/healthcheck.mjs');

  // Wildcard host resolves to loopback and TLS auto-detects from cert + key
  const target = resolveHealthcheckTarget({
    env: {
      GRAVITYBOT_HOST: '0.0.0.0',
      GRAVITYBOT_PORT: '4567',
      GRAVITYBOT_TLS_CERT: '/tmp/cert.pem',
      GRAVITYBOT_TLS_KEY: '/tmp/key.pem'
    }
  });
  assert.equal(target.host, '127.0.0.1');
  assert.equal(target.port, 4567);
  assert.equal(target.tls, true);
  assert.equal(target.url, 'https://127.0.0.1:4567/healthz');

  const dataDir = join(env.root, 'healthcheck-data');
  mkdirSync(dataDir, { recursive: true });
  const prevDataDir = process.env.GRAVITYBOT_DATA_DIR;
  const savedDryRun = process.env.GRAVITYBOT_DRY_RUN;
  process.env.GRAVITYBOT_DATA_DIR = dataDir;
  process.env.GRAVITYBOT_DRY_RUN = '1';

  const studio = createStudioServer({ port: 0, host: '127.0.0.1', serverMode: true });
  const info = await studio.start();
  const cliPath = join(process.cwd(), 'bin', 'gravitybot.mjs');
  try {
    const okRes = await checkStudioHealth({ host: '0.0.0.0', port: info.port });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.statusCode, 200);
    assert.equal(okRes.payload?.ok, true);

    const cliOut = await new Promise((resolvePromise, rejectPromise) => {
      execFile(
        process.execPath,
        [cliPath, 'healthcheck', `--port=${info.port}`, '--json'],
        {
          env: { ...process.env, GRAVITYBOT_DATA_DIR: dataDir },
          encoding: 'utf-8',
          timeout: 8000
        },
        (err, stdout) => {
          if (err) rejectPromise(err);
          else resolvePromise(stdout);
        }
      );
    });
    const cliJson = JSON.parse(cliOut);
    assert.equal(cliJson.ok, true);
    assert.equal(cliJson.payload?.ok, true);
  } finally {
    await studio.stop();
  }

  // After stopping the server, healthcheck must fail and exit 1
  let exitCode = 0;
  try {
    execFileSync(process.execPath, [cliPath, 'healthcheck', `--port=${info.port}`, '--timeout=500', '--quiet'], {
      env: { ...process.env, GRAVITYBOT_DATA_DIR: dataDir },
      encoding: 'utf-8',
      timeout: 8000
    });
  } catch (err) {
    exitCode = err.status;
  }
  assert.equal(exitCode, 1);

  if (prevDataDir === undefined) delete process.env.GRAVITYBOT_DATA_DIR;
  else process.env.GRAVITYBOT_DATA_DIR = prevDataDir;
  if (savedDryRun === undefined) delete process.env.GRAVITYBOT_DRY_RUN;
  else process.env.GRAVITYBOT_DRY_RUN = savedDryRun;
  rmSync(dataDir, { recursive: true, force: true });
});
