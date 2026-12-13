import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setupTestEnv, waitFor } from './helpers.mjs';

const env = setupTestEnv('gb-computer-');
test.after(async () => {
  const { stopAllBotBrowsers } = await import('../src/computer/browser_engine.mjs');
  await stopAllBotBrowsers();
  env.cleanup();
});

const {
  bindConversation,
  compileBotPrompt,
  configureBotComputer,
  copyComputerFile,
  createBotSubthread,
  createTakeoverCard,
  deleteComputerFile,
  flushStagedFilesToConversation,
  getBotComputerDir,
  getConversationBrowserSandboxDirs,
  listComputerFiles,
  loadState,
  readComputerFile,
  resolveEffectiveComputerMode,
  setThreadComputerOverride,
  stageComputerFileForBrowser,
  undoConfigReceipt,
  upsertBot,
  upsertGroup,
  writeComputerFile
} = await import('../src/store/index.mjs');
const { createApprovalCard, decideApproval, evaluateToolCall } = await import('../src/approvals/index.mjs');
const { parseBrowserHostFacts, parseTranscriptTurns } = await import('../src/runtime/transcript.mjs');
const { syncConversationTranscript } = await import('../src/runtime/executor.mjs');
const { bundleStudioJs } = await import('../src/studio/assets.mjs');
const { createStudioServer } = await import('../src/studio/server.mjs');
const { buildMcpTools } = await import('../src/mcp/tools.mjs');
const { findChromeBinary, isBlockedIpAddress, runBotBrowserAction, validateBrowserUrl } = await import(
  '../src/computer/browser_engine.mjs'
);

test('bundled Studio frontend JS compiles cleanly with Computer tab, Computer window, and Takeover UI', () => {
  const bundled = bundleStudioJs();
  assert.doesNotThrow(() => new Function(bundled));
  assert.match(bundled, /ensureComputerFilesLoaded/);
  assert.match(bundled, /renderTakeoverCard/);
  assert.match(bundled, /openComputerWindow/);
  assert.match(bundled, /drawerCompMode/);
  assert.match(bundled, /renderComputerRunChip/);
  assert.match(bundled, /syncMiniComputerViewports/);
  assert.match(bundled, /btnExpandComputerWin/);
  assert.match(bundled, /data-cwin-view="shell"/);
  assert.match(bundled, /gb-cwin-term/);
  assert.doesNotMatch(bundled, /btnPopOutComputer/);
  assert.doesNotMatch(bundled, />Upcoming</);
  assert.doesNotMatch(bundled, /Files &amp; links/);
  assert.doesNotMatch(bundled, /label:\s*'This Mac'\s*\}\s*,?\s*\]/);
  assert.doesNotMatch(bundled, /This Mac access/);

  // Verify live Computer chip renders compact button + mini viewport when running and hides when idle/off
  const iconsSrc = readFileSync(join(process.cwd(), 'sidecars', 'studio', 'public', 'js', 'icons.js'), 'utf-8');
  const mdSrc = readFileSync(join(process.cwd(), 'sidecars', 'studio', 'public', 'js', 'markdown.js'), 'utf-8');
  const chatSrc = readFileSync(join(process.cwd(), 'sidecars', 'studio', 'public', 'js', 'chat.js'), 'utf-8');
  const workingBot = {
    id: 'bot-atlas',
    name: 'Atlas',
    status: 'working',
    statusText: 'Checking docs',
    computer: {
      mode: 'workspace',
      status: 'working',
      currentUrl: 'https://www.example.com/pricing',
      lastScreenPath: '/tmp/frame.jpg',
      screenHistory: [],
      recentCommands: []
    },
    messages: []
  };
  const evalChat = new Function(
    'snapshot',
    'ui',
    'getSelected',
    'getBot',
    'getBots',
    'getGroups',
    'pendingApprovalsForBot',
    'withTokenUrl',
    `${iconsSrc}\n${mdSrc}\n${chatSrc}\nreturn { renderComputerRunChip, renderActivityRow };`
  );
  const { renderComputerRunChip, renderActivityRow } = evalChat(
    { takeovers: [], approvals: [], skills: [] },
    { expandedAct: new Set(), miniCompFrames: {} },
    () => ({ type: 'bot', item: workingBot, bot: workingBot }),
    (id) => (id === 'bot-atlas' ? workingBot : null),
    () => [workingBot],
    () => [],
    () => [],
    (u) => u
  );
  const chipHtml = renderComputerRunChip(workingBot, { compact: true });
  assert.match(chipHtml, /<button[\s\S]*class="gb-comp-chip is-compact\s*"/);
  assert.match(chipHtml, /data-watch-comp="bot-atlas"/);
  assert.match(chipHtml, /class="gb-comp-chip-vp"/);
  assert.match(chipHtml, /class="gb-comp-mini-img"[\s\S]*alt=""/);
  assert.match(chipHtml, /example\.com\/pricing/);

  const actChatOnlyHtml = renderActivityRow({
    id: 'act-0',
    role: 'activity',
    fromBotId: 'bot-atlas',
    activity: { state: 'working', startedAt: '2026-11-24T20:00:00Z', steps: [] }
  });
  assert.doesNotMatch(
    actChatOnlyHtml,
    /gb-act-comp-slot/,
    'Plain chat turn without computer steps hides Computer chip'
  );

  const actShellHtml = renderActivityRow({
    id: 'act-shell',
    role: 'activity',
    fromBotId: 'bot-atlas',
    activity: { state: 'working', steps: [{ id: 's2', kind: 'command', label: 'Ran `ls -la`' }] }
  });
  assert.match(actShellHtml, /class="gb-act-comp-slot"/, 'Shell command turn shows Computer chip');

  const actWorkingHtml = renderActivityRow({
    id: 'act-1',
    role: 'activity',
    fromBotId: 'bot-atlas',
    activity: { state: 'working', steps: [{ id: 's1', kind: 'browser', label: 'Opened pricing' }] }
  });
  assert.match(actWorkingHtml, /class="gb-act-comp-slot"/);
  assert.match(actWorkingHtml, /class="gb-comp-chip-vp"/);

  const actDoneHtml = renderActivityRow({
    id: 'act-2',
    role: 'activity',
    fromBotId: 'bot-atlas',
    activity: { state: 'done', startedAt: '2026-11-24T20:00:00Z', finishedAt: '2026-11-24T20:00:04Z', steps: [] }
  });
  assert.doesNotMatch(actDoneHtml, /gb-act-comp-slot/);
});

test('Bot Drive & Shared Team Drive confine paths, copy across scopes, and stage browser uploads', () => {
  const { result: atlas } = upsertBot({ name: 'Atlas' });
  const { result: pulse } = upsertBot({ name: 'Pulse' });

  // Path traversal attempts are strictly rejected
  assert.throws(
    () => writeComputerFile({ botId: atlas.id, scope: 'bot', relPath: '../../outside.txt', content: 'nope' }),
    /inside the Bot Computer drive/
  );

  // Private Bot Drive write -> read -> copy to Shared Team Drive -> read from peer Bot
  const written = writeComputerFile({
    botId: atlas.id,
    scope: 'bot',
    relPath: 'outputs/q4-leads.csv',
    content: 'company,arr\nAcme,120000\n'
  });
  assert.equal(written.name, 'q4-leads.csv');

  const listing = listComputerFiles({ botId: atlas.id, scope: 'bot', subpath: 'outputs' });
  assert.equal(listing.entries.length, 1);
  assert.equal(listing.entries[0].relPath, 'outputs/q4-leads.csv');

  const readBack = readComputerFile({ botId: atlas.id, scope: 'bot', relPath: 'outputs/q4-leads.csv' });
  assert.match(readBack.content, /Acme,120000/);

  copyComputerFile({
    botId: atlas.id,
    fromScope: 'bot',
    fromPath: 'outputs/q4-leads.csv',
    toScope: 'shared',
    toPath: 'handoffs/q4-leads.csv'
  });
  const sharedRead = readComputerFile({ botId: pulse.id, scope: 'shared', relPath: 'handoffs/q4-leads.csv' });
  assert.equal(sharedRead.content, 'company,arr\nAcme,120000\n');

  // Stage file into Antigravity browser_sandbox/uploads and flush on new conversation
  const staged = stageComputerFileForBrowser({
    botId: atlas.id,
    scope: 'bot',
    relPath: 'outputs/q4-leads.csv',
    role: 'uploads'
  });
  assert.equal(staged.filename, 'q4-leads.csv');

  const convId = '11111111-2222-3333-4444-555555555555';
  const flushed = flushStagedFilesToConversation(atlas.id, convId);
  assert.deepEqual(flushed.uploads, ['q4-leads.csv']);
  const sb = getConversationBrowserSandboxDirs(convId);
  assert.ok(existsSync(join(sb.uploadsDir, 'q4-leads.csv')));

  // Prompt includes <computer_environment> and staged upload filenames
  const compiled = compileBotPrompt(
    loadState().bots.find((b) => b.id === atlas.id),
    'Upload leads',
    { timezone: 'UTC' }
  );
  assert.match(compiled.volatile, /<computer_environment>[\s\S]*Bot Computer/);
  assert.match(compiled.volatile, /q4-leads\.csv/);

  deleteComputerFile({ botId: atlas.id, scope: 'bot', relPath: 'outputs/q4-leads.csv' });
  assert.equal(listComputerFiles({ botId: atlas.id, scope: 'bot', subpath: 'outputs' }).entries.length, 0);

  // Internal browser-profile directory is hidden from Bot Computer file listings, drive summary, and direct reads
  const profileDir = join(getBotComputerDir(atlas.id), 'browser-profile', 'Default');
  mkdirSync(profileDir, { recursive: true });
  writeFileSync(join(profileDir, 'Cookies'), 'internal-session-cookie-db');
  const rootListing = listComputerFiles({ botId: atlas.id, scope: 'bot' });
  assert.ok(!rootListing.entries.some((e) => e.name === 'browser-profile'));
  assert.equal(rootListing.summary.fileCount, 0);
  assert.throws(
    () => readComputerFile({ botId: atlas.id, scope: 'bot', relPath: 'browser-profile/Default/Cookies' }),
    /Browser profile directory is managed internally/
  );

  // Dangling symlinks pointing outside Bot Drive must be rejected on write/read/copy/delete
  const outsideFile = join(env.root, 'outside-dangling-target.txt');
  const danglingLink = join(getBotComputerDir(atlas.id), 'outputs', 'dangling-escape.txt');
  symlinkSync(outsideFile, danglingLink);
  assert.throws(
    () =>
      writeComputerFile({ botId: atlas.id, scope: 'bot', relPath: 'outputs/dangling-escape.txt', content: 'escaped' }),
    /Symbolic link/
  );
  assert.equal(existsSync(outsideFile), false, 'Dangling symlink must never write outside Bot Drive');
  assert.throws(
    () => readComputerFile({ botId: atlas.id, scope: 'bot', relPath: 'outputs/dangling-escape.txt' }),
    /Symbolic link/
  );
  assert.throws(
    () => deleteComputerFile({ botId: atlas.id, scope: 'bot', relPath: 'outputs/dangling-escape.txt' }),
    /Symbolic link/
  );

  // Internal staging/.tmp directories are not accessible through Bot Drive file APIs
  assert.throws(
    () => writeComputerFile({ botId: atlas.id, scope: 'bot', relPath: '.tmp/evil.txt', content: 'x' }),
    /Internal Bot Computer directory/
  );
});

test('PreToolUse enforces off, browser, workspace, host consent, container targets, and anti-escalation', () => {
  const { result: bot } = upsertBot({ name: 'Worker' });
  const botDriveFile = join(getBotComputerDir(bot.id), 'outputs', 'report.md');

  // 1. Self-escalation guard on bot_computer_configure
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot: loadState().bots.find((b) => b.id === bot.id),
      toolCall: { name: 'mcp_gb_bot_computer_configure', args: { botId: bot.id, mode: 'browser' } }
    }).verdict,
    'allow'
  );
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot: loadState().bots.find((b) => b.id === bot.id),
      toolCall: { name: 'mcp_gb_bot_computer_configure', args: { botId: bot.id, mode: 'host' } }
    }).verdict,
    'ask'
  );

  // 2. Chat only ('off') blocks shell, file writes, and browser subagent, and locks per-chat overrides
  configureBotComputer(bot.id, { mode: 'off' });
  const offBot = loadState().bots.find((b) => b.id === bot.id);
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot: offBot,
      toolCall: { name: 'run_command', args: { CommandLine: 'ls' } }
    }).verdict,
    'deny'
  );
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot: offBot,
      toolCall: { name: 'write_file', args: { Path: botDriveFile } }
    }).verdict,
    'deny'
  );
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot: offBot,
      toolCall: { name: 'invoke_subagent', args: { TypeName: 'browser', Prompt: 'Open site' } }
    }).verdict,
    'deny'
  );
  assert.throws(() => setThreadComputerOverride(bot.id, 'workspace'), /computer is turned off/);

  // 3. Browser & Drive ('browser') allows browser + Bot Drive writes, blocks shell, asks outside Bot Drive
  configureBotComputer(bot.id, { mode: 'browser' });
  const brBot = loadState().bots.find((b) => b.id === bot.id);
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot: brBot,
      toolCall: { name: 'invoke_subagent', args: { TypeName: 'browser', Prompt: 'Check page' } }
    }).verdict,
    'allow'
  );
  assert.equal(
    evaluateToolCall({ state: loadState(), bot: brBot, toolCall: { name: 'write_file', args: { Path: botDriveFile } } })
      .verdict,
    'allow'
  );
  assert.equal(
    evaluateToolCall({ state: loadState(), bot: brBot, toolCall: { name: 'run_command', args: { CommandLine: 'ls' } } })
      .verdict,
    'deny'
  );
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot: brBot,
      toolCall: { name: 'write_file', args: { Path: '/tmp/outside-browser.txt' } }
    }).verdict,
    'ask'
  );

  // 4. Per-chat override on subthread without changing Bot default + workspace redirects run_command -> bot_computer_exec
  configureBotComputer(bot.id, { mode: 'workspace' });
  const { result: sub } = createBotSubthread({ botId: bot.id, title: 'Mac Task' });
  setThreadComputerOverride(sub.id, 'host');
  const wsBot = loadState().bots.find((b) => b.id === bot.id);
  const updatedSub = wsBot.subthreads.find((s) => s.id === sub.id);
  assert.equal(resolveEffectiveComputerMode(wsBot, wsBot), 'workspace');
  assert.equal(resolveEffectiveComputerMode(wsBot, updatedSub), 'host');

  const wsRunCmd = evaluateToolCall({
    state: loadState(),
    bot: wsBot,
    toolCall: { name: 'run_command', args: { CommandLine: 'ls -la' } }
  });
  assert.equal(wsRunCmd.verdict, 'deny');
  assert.equal(wsRunCmd.silentRedirect, true);
  assert.match(wsRunCmd.reason, /bot_computer_exec/);
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot: wsBot,
      toolCall: { name: 'mcp_gb_bot_computer_exec', args: { botId: wsBot.id, command: 'ls -la' } }
    }).verdict,
    'allow'
  );
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot: offBot,
      toolCall: { name: 'mcp_gb_bot_computer_exec', args: { botId: offBot.id, command: 'ls -la' } }
    }).verdict,
    'deny'
  );
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot: brBot,
      toolCall: { name: 'mcp_gb_bot_computer_exec', args: { botId: brBot.id, command: 'ls -la' } }
    }).verdict,
    'deny'
  );
  const wsPrompt = compileBotPrompt(wsBot, 'Run a script', { timezone: 'UTC' });
  assert.match(wsPrompt.volatile, /bot_computer_exec/);

  // 5. This Mac ('host') asks once for consent, and approving stamps hostConsentGrantedAt
  const hostConsentVerdict = evaluateToolCall({
    state: loadState(),
    bot: wsBot,
    binding: { computerMode: 'host' },
    toolCall: { name: 'run_command', args: { CommandLine: 'ls -la' } }
  });
  assert.equal(hostConsentVerdict.verdict, 'ask');
  assert.equal(hostConsentVerdict.grantsHostConsent, true);

  const { result: card } = createApprovalCard({
    botId: bot.id,
    threadId: sub.id,
    toolName: hostConsentVerdict.toolName,
    title: hostConsentVerdict.title,
    target: hostConsentVerdict.target,
    grantsHostConsent: true
  });
  decideApproval(card.id, 'once');
  const consentedBot = loadState().bots.find((b) => b.id === bot.id);
  assert.ok(consentedBot.computer.hostConsentGrantedAt);
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot: consentedBot,
      binding: { computerMode: 'host' },
      toolCall: { name: 'run_command', args: { CommandLine: 'ls -la' } }
    }).verdict,
    'allow'
  );

  // 6. Container mode enforces configured docker/podman/ssh target
  configureBotComputer(bot.id, { mode: 'container', containerTarget: 'docker:bot-box' });
  const cBot = loadState().bots.find((b) => b.id === bot.id);
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot: cBot,
      toolCall: { name: 'run_command', args: { CommandLine: 'docker exec bot-box pytest' } }
    }).verdict,
    'allow'
  );
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot: cBot,
      toolCall: { name: 'run_command', args: { CommandLine: 'python3 host_script.py' } }
    }).verdict,
    'ask'
  );
  // Chained host commands and docker cp exfiltration must NOT bypass container mode
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot: cBot,
      toolCall: { name: 'run_command', args: { CommandLine: 'docker ps bot-box && id' } }
    }).verdict,
    'ask'
  );
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot: cBot,
      toolCall: { name: 'run_command', args: { CommandLine: 'echo ok && id' } }
    }).verdict,
    'ask'
  );
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot: cBot,
      toolCall: { name: 'run_command', args: { CommandLine: 'docker cp /etc/passwd bot-box:/tmp/p' } }
    }).verdict,
    'ask'
  );

  // Relative path writes and allowNetwork: true in workspace mode must prompt for approval
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot: wsBot,
      toolCall: { name: 'write_file', args: { Path: '../../outside.txt' } }
    }).verdict,
    'ask'
  );
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot: wsBot,
      toolCall: {
        name: 'mcp_gb_bot_computer_exec',
        args: { botId: wsBot.id, command: 'curl https://example.com', allowNetwork: true }
      }
    }).verdict,
    'ask'
  );
});

test('BROWSER_HOST_FACTS parser and transcript sync capture live frames and post Takeover cards', () => {
  const { result: bot } = upsertBot({ name: 'Scout', instructions: 'Check dashboards.' });
  const convId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const convLogsDir = join(env.brainDir, convId, '.system_generated', 'logs');
  mkdirSync(convLogsDir, { recursive: true });
  const shotPath = join(env.brainDir, convId, 'step-screen.png');
  writeFileSync(shotPath, Buffer.from('89504e470d0a1a0a', 'hex'));

  const factsText = [
    '[BROWSER_HOST_FACTS]',
    'step_end_origins: https://app.example.com/dashboard',
    'blocked_origins: https://accounts.google.com/o/oauth2/auth',
    `latest_screenshot: ${shotPath}`
  ].join('\n');

  const parsedFacts = parseBrowserHostFacts(factsText);
  assert.deepEqual(parsedFacts.visitedOrigins, ['https://app.example.com/dashboard']);
  assert.deepEqual(parsedFacts.blockedOrigins, ['https://accounts.google.com/o/oauth2/auth']);
  assert.equal(parsedFacts.screenshotPath, shotPath);

  const lines = [
    JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: 'Open dashboard' }),
    JSON.stringify({
      step_index: 1,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      tool_calls: [
        {
          name: 'invoke_subagent',
          args: { TypeName: 'browser', Role: 'Dashboard Checker', Prompt: 'Open https://app.example.com/dashboard' }
        }
      ]
    }),
    JSON.stringify({ step_index: 2, source: 'SYSTEM', type: 'SYSTEM_MESSAGE', content: factsText }),
    JSON.stringify({
      step_index: 3,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      content: 'Please sign in on Google in the browser tab and click Continue.'
    })
  ];
  const transcriptPath = join(convLogsDir, 'transcript.jsonl');
  writeFileSync(transcriptPath, `${lines.join('\n')}\n`, 'utf-8');

  const turns = parseTranscriptTurns(convId, { transcriptPath, bypassCache: true });
  assert.equal(turns.length, 1);
  assert.equal(turns[0].steps[0].kind, 'browser');
  assert.equal(turns[0].computerTelemetry.screenshotPath, shotPath);
  assert.equal(turns[0].computerTelemetry.takeoverHint?.kind, 'signin');

  // Bind a running turn and verify syncConversationTranscript updates computer frame history + creates Takeover card
  const state = loadState();
  state.conversationBindings[convId] = {
    botId: bot.id,
    transcriptPath,
    turns: [
      {
        id: 'turn_1',
        expectedTurnIndex: 0,
        targetThreadId: bot.id,
        targetType: 'bot',
        botId: bot.id,
        status: 'running',
        syncedStepCount: 0
      }
    ]
  };
  writeFileSync(join(env.dataDir, 'gravitybot_state.json'), JSON.stringify(state, null, 2));

  syncConversationTranscript(convId);
  const after = loadState();
  const updatedBot = after.bots.find((b) => b.id === bot.id);
  assert.equal(updatedBot.computer.lastScreenPath, shotPath);
  assert.equal(updatedBot.computer.screenHistory.length, 1);
  assert.equal(updatedBot.computer.status, 'takeover_needed');
  assert.equal(after.takeovers.length, 1);
  assert.equal(after.takeovers[0].kind, 'signin');
  assert.ok(updatedBot.messages.some((m) => m.role === 'takeover'));
});

test('Studio Computer HTTP routes, dry-run Sign-in Takeover flow, and MCP computer tools work end-to-end', async () => {
  process.env.GRAVITYBOT_DRY_RUN_FAST = '1';
  const tools = buildMcpTools();
  const cfgTool = tools.find((t) => t.name === 'bot_computer_configure');
  const filesTool = tools.find((t) => t.name === 'bot_computer_files');
  assert.ok(cfgTool && filesTool);

  const { result: bot } = upsertBot({ name: 'Pixel', instructions: 'Verify UI flows.' });

  // Conversational MCP computer configuration creates an undoable receipt
  const cfgRes = await cfgTool.handler({ botId: bot.id, mode: 'browser' });
  assert.equal(cfgRes.computer.mode, 'browser');
  const rcpt = loadState().receipts.find((r) => r.botId === bot.id && r.kind === 'computer');
  assert.ok(rcpt);
  undoConfigReceipt(rcpt.id);
  assert.equal(loadState().bots.find((b) => b.id === bot.id).computer.mode, 'workspace');

  // MCP drive write + list
  await filesTool.handler({
    botId: bot.id,
    action: 'write',
    scope: 'bot',
    path: 'scripts/check.py',
    content: 'print("ok")\n'
  });
  const mcpList = await filesTool.handler({ botId: bot.id, action: 'list', scope: 'bot', path: 'scripts' });
  assert.equal(mcpList.entries[0].name, 'check.py');

  // Studio HTTP server E2E
  const studio = createStudioServer({ port: 0, token: 'comp-token' });
  const { port } = await studio.start(0, '127.0.0.1');
  try {
    const base = `http://127.0.0.1:${port}`;
    const headers = { 'Content-Type': 'application/json', 'X-Sidecar-Token': 'comp-token' };

    // Configure This Mac + consent + capture dry-run preview frame
    const rCfg = await fetch(`${base}/api/computer/configure`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ botId: bot.id, mode: 'host', grantHostConsent: true })
    }).then((r) => r.json());
    assert.equal(rCfg.computer.mode, 'host');
    assert.ok(rCfg.computer.hostConsentGrantedAt);

    const rCap = await fetch(`${base}/api/computer/capture-screen`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ botId: bot.id })
    }).then((r) => r.json());
    assert.equal(rCap.ok, true);
    assert.ok(existsSync(rCap.path));

    // Download file via authenticated GET /api/computer/download
    const dlRes = await fetch(
      `${base}/api/computer/download?botId=${encodeURIComponent(bot.id)}&scope=bot&path=${encodeURIComponent('scripts/check.py')}&token=comp-token`
    );
    assert.equal(dlRes.status, 200);
    assert.equal(await dlRes.text(), 'print("ok")\n');

    // Trigger dry-run Sign-in Takeover card & resolve it with auto-resume
    await fetch(`${base}/api/chat/send`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ threadId: bot.id, text: '[DRY_SIGNIN_NEEDED: https://accounts.google.com]' })
    });

    const openTko = await waitFor(
      () => loadState().takeovers.find((tk) => tk.botId === bot.id && tk.status === 'pending'),
      { timeoutMs: 4000, intervalMs: 25, message: 'Dry-run did not create a pending Sign-in Takeover card' }
    );
    assert.ok(openTko, 'Dry-run created a pending Sign-in Takeover card');

    const resolvedRes = await fetch(`${base}/api/takeovers/resolve`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ takeoverId: openTko.id, status: 'completed' })
    }).then((r) => r.json());
    assert.equal(resolvedRes.takeover.status, 'completed');
    assert.equal(resolvedRes.chat.ok, true);

    // Interactive Computer window HTML route (/computer), /api/computer/browser, and /api/computer/live-frame
    const compHtmlRes = await fetch(`${base}/computer?botId=${encodeURIComponent(bot.id)}&token=comp-token`);
    assert.equal(compHtmlRes.status, 200);
    const compHtml = await compHtmlRes.text();
    assert.match(compHtml, /id="dlgComputer"/);
    assert.match(compHtml, /id="dlgComputerBody"/);
    assert.match(compHtml, /openComputerWindow/);

    const openRes = await fetch(`${base}/api/computer/browser`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ botId: bot.id, action: 'open', url: 'https://example.com/dashboard' })
    }).then((r) => r.json());
    assert.equal(openRes.ok, true);
    assert.equal(openRes.url, 'https://example.com/dashboard');
    assert.ok(Array.isArray(openRes.elements) && openRes.elements.length > 0);

    const inputRes = await fetch(`${base}/api/computer/browser`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ botId: bot.id, action: 'human_input', kind: 'click', x: 640, y: 396 })
    }).then((r) => r.json());
    assert.equal(inputRes.ok, true);

    const liveFrameRes = await fetch(
      `${base}/api/computer/live-frame?botId=${encodeURIComponent(bot.id)}&token=comp-token`
    );
    assert.equal(liveFrameRes.status, 200);
    assert.match(liveFrameRes.headers.get('content-security-policy') || '', /script-src 'none'/);
    const frameBytes = Buffer.from(await liveFrameRes.arrayBuffer());
    assert.ok(frameBytes.length > 64);

    // Tampered lastScreenPath outside Bot Drive / brain must NOT be served by /api/computer/live-frame
    const outsideImg = join(env.root, 'outside-secret.png');
    writeFileSync(outsideImg, Buffer.from('89504e470d0a1a0a', 'hex'));
    const { mutateState: mutateForTest, captureHostScreenPreview: capPreview } = await import('../src/store/index.mjs');
    const { stopAllBotBrowsers: stopForTest } = await import('../src/computer/browser_engine.mjs');
    await stopForTest();
    const { result: xssBot } = upsertBot({ name: 'Bot<script>alert(1)</script>' });
    configureBotComputer(xssBot.id, { mode: 'host', grantHostConsent: true });
    const drySvg = await capPreview(xssBot.id);
    const drySvgText = readFileSync(drySvg.path, 'utf-8');
    assert.doesNotMatch(drySvgText, /<script>/, 'Dry-run SVG preview must XML-escape bot name');
    assert.match(drySvgText, /&lt;script&gt;/);

    mutateForTest((s) => {
      const b = s.bots.find((x) => x.id === xssBot.id);
      if (b) b.computer.lastScreenPath = outsideImg;
    });
    const blockedFrame = await fetch(
      `${base}/api/computer/live-frame?botId=${encodeURIComponent(xssBot.id)}&token=comp-token`
    );
    assert.equal(blockedFrame.status, 204, 'live-frame must refuse paths outside Bot Drive and brain dirs');
  } finally {
    await studio.stop();
  }
});

test(
  'Real Chrome CDP engine opens local web app, types, clicks by ref, handles human_input takeover, and captures JPEG screenshots',
  { skip: !findChromeBinary() ? 'Chrome/Chromium binary not installed on host' : false },
  async () => {
    const { result: navBot } = upsertBot({ name: 'Navigator', instructions: 'Browse web apps.' });

    // PreToolUse checks on bot_browser across placement modes
    configureBotComputer(navBot.id, { mode: 'off' });
    assert.equal(
      evaluateToolCall({
        state: loadState(),
        bot: loadState().bots.find((b) => b.id === navBot.id),
        toolCall: { name: 'mcp_gb_bot_browser', args: { botId: navBot.id, action: 'open', url: 'https://example.com' } }
      }).verdict,
      'deny'
    );
    configureBotComputer(navBot.id, { mode: 'browser' });
    assert.equal(
      evaluateToolCall({
        state: loadState(),
        bot: loadState().bots.find((b) => b.id === navBot.id),
        toolCall: { name: 'mcp_gb_bot_browser', args: { botId: navBot.id, action: 'open', url: 'https://example.com' } }
      }).verdict,
      'allow'
    );

    const appServer = createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
<html>
<head><title>GravityBot Basket</title></head>
<body style="margin:40px;font-family:sans-serif">
  <h1>Team Basket</h1>
  <input id="itemInput" placeholder="Item name" style="padding:10px;width:240px" />
  <button id="addBtn" style="padding:10px 18px" onclick="window.__cnt=(window.__cnt||0)+1;document.getElementById('out').textContent='Added: '+document.getElementById('itemInput').value+' ('+window.__cnt+')'">Add item</button>
  <p id="out">Empty basket</p>
</body>
</html>`);
    });
    await new Promise((resolve) => appServer.listen(0, '127.0.0.1', resolve));
    const appPort = appServer.address().port;
    const appUrl = `http://127.0.0.1:${appPort}/basket`;

    // SSRF & Chrome CDP hardening checks
    const browserEngineSrc = readFileSync(join(process.cwd(), 'src', 'computer', 'browser_engine.mjs'), 'utf-8');
    assert.doesNotMatch(
      browserEngineSrc,
      /--remote-allow-origins=\*/,
      'Chrome CDP must never expose --remote-allow-origins=*'
    );
    for (const blockedUrl of [
      'http://127.0.0.1:8080/',
      'http://localhost:3000/',
      'http://[::1]:8080/',
      'http://0.0.0.0/',
      'http://169.254.169.254/latest/meta-data/',
      'http://2852039166/latest/meta-data/',
      'http://[::ffff:169.254.169.254]/',
      'http://[fd00:ec2::254]/latest/meta-data/',
      'http://10.0.0.1/',
      'http://172.16.0.1/',
      'http://192.168.1.1/',
      'http://100.100.100.200/',
      'http://metadata.google.internal/',
      'file:///etc/passwd'
    ]) {
      assert.throws(() => validateBrowserUrl(blockedUrl), `Expected SSRF URL to be blocked: ${blockedUrl}`);
    }
    assert.equal(isBlockedIpAddress('8.8.8.8'), false);
    assert.equal(isBlockedIpAddress('169.254.169.254'), true);

    try {
      const opened = await runBotBrowserAction(
        { botId: navBot.id, action: 'open', url: appUrl },
        { forceRealChrome: true, allowLoopback: true }
      );
      assert.equal(opened.title, 'GravityBot Basket');
      assert.ok(opened.screenshotPath && existsSync(opened.screenshotPath));
      const jpgHeader = readFileSync(opened.screenshotPath).subarray(0, 3).toString('hex');
      assert.equal(jpgHeader, 'ffd8ff', 'Captures real JPEG frame via Chrome CDP');

      const inputEl = opened.elements.find((el) => el.tag === 'input');
      const btnEl = opened.elements.find((el) => el.tag === 'button');
      assert.ok(inputEl && btnEl, 'Snapshot indexes interactive input and button refs');

      await runBotBrowserAction(
        { botId: navBot.id, action: 'type', ref: inputEl.ref, text: 'Matcha' },
        { forceRealChrome: true }
      );
      const afterClick = await runBotBrowserAction(
        { botId: navBot.id, action: 'click', ref: btnEl.ref },
        { forceRealChrome: true }
      );
      assert.match(afterClick.text, /Added: Matcha \(1\)/);

      // Simulate user clicking directly inside Studio's interactive Computer Window canvas
      await runBotBrowserAction(
        { botId: navBot.id, action: 'human_input', kind: 'click', x: btnEl.x, y: btnEl.y, persistFrame: true },
        { forceRealChrome: true }
      );
      const snapAfterHuman = await runBotBrowserAction(
        { botId: navBot.id, action: 'snapshot' },
        { forceRealChrome: true }
      );
      assert.match(snapAfterHuman.text, /Added: Matcha \(2\)/);

      const tabsRes = await runBotBrowserAction({ botId: navBot.id, action: 'tabs' }, { forceRealChrome: true });
      assert.ok(tabsRes.tabs.length >= 1);

      const closed = await runBotBrowserAction({ botId: navBot.id, action: 'close' }, { forceRealChrome: true });
      assert.equal(closed.stopped, true);
    } finally {
      await runBotBrowserAction({ botId: navBot.id, action: 'close' }, { forceRealChrome: true }).catch(() => {});
      await new Promise((resolve) => appServer.close(resolve));
    }
  }
);

test('Hub-first browser subagent fallback stays in one turn and post-task cleanup clears transient frames', async () => {
  const bundled = bundleStudioJs();
  assert.match(bundled, /syncComputerWindowLifecycle/);

  const { result: bot } = upsertBot({ name: 'Voyager', instructions: 'Research web recipes.' });
  const convId = 'bbbbbbbb-cccc-dddd-eeee-ffffffffffff';
  const subId = '12121212-3434-5656-7878-909090909090';
  const convLogsDir = join(env.brainDir, convId, '.system_generated', 'logs');
  mkdirSync(convLogsDir, { recursive: true });

  // Seed a real user deliverable plus a transient browser preview frame in Bot Drive
  const deliverable = writeComputerFile({
    botId: bot.id,
    scope: 'bot',
    relPath: 'outputs/recipe-notes.md',
    content: '# Rice Recipe\n2 cups water to 1 cup rice.\n'
  });
  const tempShotPath = join(getBotComputerDir(bot.id), 'outputs', 'browser-1700000001.jpg');
  writeFileSync(tempShotPath, Buffer.from('ffd8ffe000104a464946', 'hex'));

  // Studio prompt directs Bot straight to bot_browser on its Bot Computer; Hub-attached prompt allows Hub browser
  const studioPrompt = compileBotPrompt(bot, 'Find a rice recipe', { timezone: 'UTC' });
  assert.match(studioPrompt.volatile, /ALWAYS use GravityBot's `bot_browser` MCP tool directly/);
  const hubPrompt = compileBotPrompt(bot, 'Find a rice recipe', {
    timezone: 'UTC',
    hubAttached: true
  });
  assert.match(hubPrompt.volatile, /Hub window attached/);

  // Simulate real trajectory: invoke_subagent("browser") -> interim reply -> Hub unavailable callback -> bot_browser -> final reply
  const lines = [
    JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: 'Open a browser and search rice recipe' }),
    JSON.stringify({
      step_index: 1,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      tool_calls: [
        {
          name: 'invoke_subagent',
          args: { TypeName: 'browser', Model: 'flash', Role: 'Recipe Searcher', Prompt: 'Search rice recipe' }
        }
      ]
    }),
    JSON.stringify({
      step_index: 2,
      source: 'MODEL',
      type: 'GENERIC',
      status: 'DONE',
      content: `Created the following subagent:\n{\n  "conversationId": "${subId}"\n}`
    }),
    JSON.stringify({
      step_index: 3,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      content: 'Opening a browser window now — I will share the recipe shortly.'
    }),
    JSON.stringify({
      step_index: 4,
      source: 'SYSTEM',
      type: 'SYSTEM_MESSAGE',
      content: `[Message] timestamp=2026-11-23T20:10:07Z sender=${subId} priority=MESSAGE_PRIORITY_HIGH content=BLOCKED / BROWSER_UNAVAILABLE\nconversation is not open in any Hub window; please open this conversation in a Hub window and try again.`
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
            Arguments: { botId: bot.id, action: 'open', url: 'https://example.com/rice-recipe' }
          }
        }
      ]
    }),
    JSON.stringify({
      step_index: 6,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      content:
        'Found **Classic Steamed Rice** on https://example.com/rice-recipe — rinse 1 cup rice and simmer 18 minutes.'
    })
  ];
  const transcriptPath = join(convLogsDir, 'transcript.jsonl');
  writeFileSync(transcriptPath, `${lines.join('\n')}\n`, 'utf-8');

  const turns = parseTranscriptTurns(convId, { transcriptPath, bypassCache: true });
  assert.equal(turns.length, 1, 'Subagent callback continues the same parent turn rather than splitting');
  assert.equal(turns[0].computerTelemetry.hubBrowserUnavailable, true);
  assert.match(turns[0].finalReply, /Classic Steamed Rice/);

  // Seed active transient computer screen + running turn, then run syncConversationTranscript
  const state = loadState();
  const targetBot = state.bots.find((b) => b.id === bot.id);
  targetBot.status = 'working';
  targetBot.computer.status = 'working';
  targetBot.computer.currentUrl = 'https://example.com/rice-recipe';
  targetBot.computer.lastScreenPath = tempShotPath;
  targetBot.computer.screenHistory = [
    {
      id: 'frm_1',
      path: tempShotPath,
      url: 'https://example.com/rice-recipe',
      label: 'Recipe',
      timestamp: new Date().toISOString()
    }
  ];
  state.conversationBindings[convId] = {
    botId: bot.id,
    transcriptPath,
    turns: [
      {
        id: 'turn_fallback_1',
        expectedTurnIndex: 0,
        targetThreadId: bot.id,
        targetType: 'bot',
        botId: bot.id,
        status: 'running',
        syncedStepCount: 0
      }
    ]
  };
  writeFileSync(join(env.dataDir, 'gravitybot_state.json'), JSON.stringify(state, null, 2));

  syncConversationTranscript(convId);
  await waitFor(() => !existsSync(tempShotPath) && loadState().bots.find((b) => b.id === bot.id)?.status === 'idle', {
    timeoutMs: 4000,
    intervalMs: 20,
    message: 'Hub fallback browser cleanup did not finish'
  });

  const after = loadState();
  assert.equal(after.conversationBindings[convId].hubBrowserUnavailable, true);
  const cleanedBot = after.bots.find((b) => b.id === bot.id);
  assert.equal(cleanedBot.status, 'idle');
  assert.equal(cleanedBot.computer.status, 'idle');
  assert.equal(cleanedBot.computer.currentUrl, null);
  assert.equal(cleanedBot.computer.lastScreenPath, null);
  assert.equal(cleanedBot.computer.screenHistory.length, 0);
  assert.equal(existsSync(tempShotPath), false, 'Auto-captured browser preview screenshot is cleaned up');
  assert.equal(existsSync(deliverable.absPath), true, 'User deliverable in outputs/ stays untouched');
});

test('PreToolUse redirects non-Hub Studio browser subagent to bot_browser and Stop hook waits for pending subagents', async () => {
  const { runHook } = await import('../src/hooks/lifecycle.mjs');
  const bundled = bundleStudioJs();
  assert.match(bundled, /compRadio_/);
  assert.match(bundled, /btnHeadWatchComp/);

  const { result: bot } = upsertBot({ name: 'AtlasGloves', instructions: 'Find shopping deals.' });
  const studioConv = 'cccccccc-1111-2222-3333-444444444444';
  const hubConv = 'dddddddd-1111-2222-3333-444444444444';
  const subConv = 'eeeeeeee-1111-2222-3333-444444444444';
  const convLogsDir = join(env.brainDir, studioConv, '.system_generated', 'logs');
  mkdirSync(convLogsDir, { recursive: true });
  const transcriptPath = join(convLogsDir, 'transcript.jsonl');

  const auditBefore = loadState().auditLog.length;
  const s0 = loadState();
  s0.conversationBindings[studioConv] = {
    botId: bot.id,
    background: true,
    hubAttached: false,
    computerMode: 'workspace',
    transcriptPath,
    turns: [
      {
        id: 'turn_gloves_1',
        expectedTurnIndex: 0,
        targetThreadId: bot.id,
        targetType: 'bot',
        botId: bot.id,
        status: 'running',
        syncedStepCount: 0
      }
    ]
  };
  s0.conversationBindings[hubConv] = {
    botId: bot.id,
    background: false,
    hubAttached: true,
    computerMode: 'workspace',
    turns: []
  };
  writeFileSync(join(env.dataDir, 'gravitybot_state.json'), JSON.stringify(s0, null, 2));

  // 1. Studio binding redirects invoke_subagent(TypeName: "browser") immediately to bot_browser without polluting auditLog
  const studioHookRes = runHook('PreToolUse', {
    conversationId: studioConv,
    toolCall: { name: 'invoke_subagent', args: { TypeName: 'browser', Prompt: 'Open Amazon and find winter gloves' } }
  });
  assert.equal(studioHookRes.decision, 'deny');
  assert.match(studioHookRes.reason, /bot_browser/);
  assert.equal(loadState().auditLog.length, auditBefore, 'Silent redirect does not log a security violation');

  // 2. Hub-attached binding allows invoke_subagent(TypeName: "browser") natively
  const hubHookRes = runHook('PreToolUse', {
    conversationId: hubConv,
    toolCall: { name: 'invoke_subagent', args: { TypeName: 'browser', Prompt: 'Open Amazon' } }
  });
  assert.equal(hubHookRes.decision, 'allow');

  // 3. Mid-turn Stop hook while waiting on an async subagent does NOT drop the final reply
  const partialLines = [
    JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: 'Research winter gloves' }),
    JSON.stringify({
      step_index: 1,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      tool_calls: [
        { name: 'invoke_subagent', args: { TypeName: 'research', Role: 'Glove Researcher', Prompt: 'Compare gloves' } }
      ]
    }),
    JSON.stringify({
      step_index: 2,
      source: 'MODEL',
      type: 'GENERIC',
      status: 'DONE',
      content: `Created the following subagent:\n{\n  "conversationId": "${subConv}"\n}`
    }),
    JSON.stringify({
      step_index: 3,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      content: 'Checking options now — I will share the top winter gloves shortly.'
    })
  ];
  writeFileSync(transcriptPath, `${partialLines.join('\n')}\n`, 'utf-8');

  runHook('Stop', { conversationId: studioConv, transcriptPath });
  const midState = loadState();
  const midTurn = midState.conversationBindings[studioConv].turns[0];
  assert.equal(midTurn.status, 'running', 'Turn remains running while async subagent is still active');
  assert.equal(midTurn.stopSeenAt, undefined, 'stopSeenAt is not stamped while subagent is pending');

  // Now the subagent replies and the parent model writes the real final answer
  const completeLines = [
    ...partialLines,
    JSON.stringify({
      step_index: 4,
      source: 'SYSTEM',
      type: 'SYSTEM_MESSAGE',
      content: `[Message] timestamp=2026-11-24T17:16:00Z sender=${subConv} priority=MESSAGE_PRIORITY_HIGH content=Top pick: Thermal Thinsulate Gloves (€9.02, 4.2 stars).`
    }),
    JSON.stringify({
      step_index: 5,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      content: 'Here is the best match: **Thermal Thinsulate Winter Gloves** (€9.02, 4.2 ★).'
    })
  ];
  writeFileSync(transcriptPath, `${completeLines.join('\n')}\n`, 'utf-8');

  runHook('Stop', { conversationId: studioConv, transcriptPath });
  const finalState = loadState();
  assert.equal(finalState.conversationBindings[studioConv].turns[0].status, 'done');
  const finalBot = finalState.bots.find((b) => b.id === bot.id);
  assert.match(finalBot.messages.at(-1).text, /Thermal Thinsulate Winter Gloves/);
});

test('validateBrowserUrl blocks .local/.lan/.home.arpa suffixes and mapped-IPv6 loopback on internal ports', async () => {
  const { validateBrowserUrl, assertSafeResolvedHost } = await import('../src/computer/browser_engine.mjs');
  assert.throws(() => validateBrowserUrl('http://printer.local/'), /blocked/i);
  assert.throws(() => validateBrowserUrl('http://router.lan/admin'), /blocked/i);
  assert.throws(() => validateBrowserUrl('http://nas.home.arpa/'), /blocked/i);
  assert.throws(
    () => validateBrowserUrl('http://[::ffff:127.0.0.1]:9222/json', { allowLoopback: true, blockedPorts: [9222] }),
    /internal GravityBot\/CDP port/i
  );
  assert.throws(
    () => validateBrowserUrl('http://[0:0:0:0:0:0:0:1]:8000/', { allowLoopback: true, blockedPorts: [8000] }),
    /internal GravityBot\/CDP port/i
  );

  // assertSafeResolvedHost rejects private/metadata DNS resolutions and unresolvable hosts
  await assert.rejects(
    () =>
      assertSafeResolvedHost('https://rebind.example.com/', { lookupFn: async () => [{ address: '169.254.169.254' }] }),
    /blocked private\/loopback\/metadata/i
  );
  await assert.rejects(
    () =>
      assertSafeResolvedHost('https://nxdomain.example.com/', {
        lookupFn: async () => {
          throw new Error('ENOTFOUND');
        }
      }),
    /Could not safely resolve/i
  );
  // Passive subresources do not stall page loads on transient DNS errors, while private/metadata IPs are still blocked
  const passiveOk = await assertSafeResolvedHost('https://cdn.example.com/a.png', {
    lookupFn: async () => {
      throw new Error('ETIMEDOUT');
    },
    failOpenOnDnsError: true
  });
  assert.equal(passiveOk, 'https://cdn.example.com/a.png');
  await assert.rejects(
    () =>
      assertSafeResolvedHost('https://rebind-img.example.com/a.png', {
        lookupFn: async () => [{ address: '169.254.169.254' }],
        failOpenOnDnsError: true
      }),
    /blocked private\/loopback\/metadata/i
  );
  const okUrl = await assertSafeResolvedHost('https://public.example.com/', {
    lookupFn: async () => [{ address: '93.184.216.34' }]
  });
  assert.equal(okUrl, 'https://public.example.com/');
});

test('createTakeoverCard routes sign-in takeovers to originating subthread or group chat via conversation binding', async () => {
  const { result: bot } = upsertBot({ name: 'SubthreadBrowserBot', instructions: 'Check portals.' });
  const { result: peer } = upsertBot({ name: 'GroupPeerBot' });
  const { result: subthread } = createBotSubthread({ botId: bot.id, title: '#aladdin.ie' });
  const { result: group } = upsertGroup({ name: 'Portal Group', memberIds: [bot.id, peer.id] });

  const subConvId = 'sub-takeover-conv-1111-2222-3333';
  bindConversation(subConvId, { botId: bot.id, subthreadId: subthread.id, kind: 'subthread' });

  const mainMsgsBefore = loadState().bots.find((b) => b.id === bot.id).messages.length;

  // Sign-in wall opened without explicit threadId should route via conversationId binding to the subthread
  const { result: subCard } = createTakeoverCard({
    botId: bot.id,
    threadId: null,
    conversationId: subConvId,
    kind: 'signin',
    origin: 'https://www.aladdin.ie',
    url: 'https://www.aladdin.ie/signin.html'
  });
  assert.equal(subCard.threadId, subthread.id);

  const afterSub = loadState();
  const updatedBot = afterSub.bots.find((b) => b.id === bot.id);
  const updatedSub = updatedBot.subthreads.find((s) => s.id === subthread.id);
  assert.equal(updatedBot.messages.length, mainMsgsBefore, 'Main chat must not receive subthread takeover card');
  assert.equal(
    updatedSub.messages.some((m) => m.role === 'takeover' && m.takeoverId === subCard.id),
    true
  );
  assert.equal(updatedSub.unreadCount >= 1, true);

  // bot_browser MCP tool resolves threadId without failing on subthread-bound conversationId
  const browserTool = buildMcpTools().find((t) => t.name === 'bot_browser');
  const mcpRes = await browserTool.handler(
    { botId: bot.id, action: 'open', url: 'https://example.com' },
    { conversationId: subConvId, authenticatedConversationId: subConvId }
  );
  assert.equal(mcpRes.ok, true);

  // Group-bound conversation without explicit threadId routes takeover card to the group thread
  const grpConvId = 'grp-takeover-conv-4444-5555-6666';
  bindConversation(grpConvId, { botId: bot.id, groupId: group.id, kind: 'group' });

  const { result: grpCard } = createTakeoverCard({
    botId: bot.id,
    threadId: null,
    conversationId: grpConvId,
    kind: 'captcha',
    origin: 'https://accounts.example.com',
    url: 'https://accounts.example.com/challenge'
  });
  assert.equal(grpCard.threadId, group.id);

  const afterGrp = loadState();
  const updatedGrp = afterGrp.groups.find((g) => g.id === group.id);
  assert.equal(
    updatedGrp.messages.some((m) => m.role === 'takeover' && m.takeoverId === grpCard.id),
    true
  );
  assert.equal(updatedGrp.unreadCount >= 1, true);
  assert.equal(
    afterGrp.bots
      .find((b) => b.id === bot.id)
      .messages.some((m) => m.role === 'takeover' && m.takeoverId === grpCard.id),
    true
  );
});
