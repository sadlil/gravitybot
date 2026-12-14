import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setupTestEnv } from './helpers.mjs';

const env = setupTestEnv('gb-shell-sandbox-');
test.after(() => env.cleanup());

const { getDataDir, getPluginRoot } = await import('../src/core/paths.mjs');

const {
  compileBotPrompt,
  configureBotComputer,
  getBotComputerDir,
  getComputerRootDir,
  getSharedComputerDir,
  loadState,
  upsertBot
} = await import('../src/store/index.mjs');
const { evaluateToolCall } = await import('../src/approvals/index.mjs');
const { buildMcpTools } = await import('../src/mcp/tools.mjs');
const {
  buildLinuxBwrapArgs,
  buildMacosSeatbeltProfile,
  buildSandboxSpawnSpec,
  buildSanitizedEnv,
  detectSandboxBackend,
  escapeSbplString,
  runSandboxedBotCommand
} = await import('../src/computer/shell_sandbox.mjs');

test('buildSanitizedEnv strips host secrets and isolates HOME/TMPDIR to Bot Drive', () => {
  const sanitized = buildSanitizedEnv({
    botId: 'bot-atlas',
    botRoot: '/tmp/bot-drive',
    sharedRoot: '/tmp/shared-drive',
    sandboxTmpDir: '/tmp/bot-drive/.tmp',
    platform: 'darwin',
    baseEnv: {
      PATH: '/usr/bin:/bin',
      LANG: 'en_US.UTF-8',
      OPENAI_API_KEY: 'sk-secret',
      ANTHROPIC_API_KEY: 'sk-ant-secret',
      GITHUB_TOKEN: 'ghp_secret',
      AWS_SECRET_ACCESS_KEY: 'aws-secret',
      ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:9999'
    }
  });

  assert.equal(sanitized.HOME, '/tmp/bot-drive');
  assert.equal(sanitized.TMPDIR, '/tmp/bot-drive/.tmp');
  assert.equal(sanitized.GRAVITYBOT_BOT_DRIVE, '/tmp/bot-drive');
  assert.equal(sanitized.GRAVITYBOT_SHARED_DRIVE, '/tmp/shared-drive');
  assert.equal(sanitized.GRAVITYBOT_SANDBOX, '1');
  assert.equal(sanitized.OPENAI_API_KEY, undefined);
  assert.equal(sanitized.ANTHROPIC_API_KEY, undefined);
  assert.equal(sanitized.GITHUB_TOKEN, undefined);
  assert.equal(sanitized.AWS_SECRET_ACCESS_KEY, undefined);
  assert.equal(sanitized.ANTIGRAVITY_LS_ADDRESS, undefined);
});

test('platform spawn specs generate macOS Seatbelt, Linux bwrap, and Windows restricted configs', () => {
  assert.equal(escapeSbplString('a"b\\c'), 'a\\"b\\\\c');

  const sbpl = buildMacosSeatbeltProfile({
    botRoot: '/tmp/bot-a',
    sharedRoot: '/tmp/shared',
    sandboxTmpDir: '/tmp/bot-a/.tmp',
    allowNetwork: false
  });
  assert.match(sbpl, /\(deny default\)/);
  assert.match(sbpl, /\(deny network\*\)/);
  assert.match(sbpl, /browser-profile/);
  assert.doesNotMatch(sbpl, /\(allow mach-lookup\)\n/, 'Must not grant wildcard mach-lookup in Seatbelt');
  assert.doesNotMatch(sbpl, /com\.apple\.pasteboard/, 'Must not allow Pasteboard Mach service');
  assert.doesNotMatch(sbpl, /com\.apple\.SecurityServer/, 'Must not allow Keychain SecurityServer');

  const sbplNet = buildMacosSeatbeltProfile({
    botRoot: '/tmp/bot-a',
    sharedRoot: '/tmp/shared',
    sandboxTmpDir: '/tmp/bot-a/.tmp',
    allowNetwork: true,
    blockedOutboundPorts: [4518]
  });
  assert.match(sbplNet, /\(allow network-outbound \(remote ip\)\)/);
  assert.match(sbplNet, /\(allow network-outbound \(literal "\/private\/var\/run\/mDNSResponder"\)\)/);
  assert.match(sbplNet, /\(deny network-bind\)/);
  assert.match(sbplNet, /\(deny network-outbound \(remote ip "localhost:\*"\)\)/);
  assert.match(sbplNet, /\(deny network-outbound \(remote ip "\*:4518"\)\)/);
  assert.match(sbplNet, /com\.apple\.TrustEvaluationAgent/);

  const bwrapArgs = buildLinuxBwrapArgs({
    command: 'ls -la',
    botRoot: '/tmp/bot-a',
    sharedRoot: '/tmp/shared',
    sandboxTmpDir: '/tmp/bot-a/.tmp',
    cwd: '/tmp/bot-a',
    allowNetwork: false,
    existingSystemPaths: ['/usr', '/bin', '/etc'],
    resolvConfTarget: '/run/systemd/resolve/stub-resolv.conf'
  });
  assert.ok(bwrapArgs.includes('--unshare-net'));
  assert.ok(bwrapArgs.includes('--unshare-pid'));
  assert.ok(bwrapArgs.includes('--ro-bind'));
  assert.ok(bwrapArgs.includes('--cap-drop'));
  assert.ok(bwrapArgs.includes('/tmp/bot-a/browser-profile'), 'Linux bwrap unconditionally masks browser-profile');
  assert.equal(bwrapArgs.includes('/run/systemd/resolve/stub-resolv.conf'), false);
  assert.equal(bwrapArgs.at(-1), 'ls -la');

  // When allowNetwork is true and /etc/resolv.conf symlinks outside mounted system paths, bind only that single target file ro
  const bwrapNetArgs = buildLinuxBwrapArgs({
    command: 'getent hosts example.com',
    botRoot: '/tmp/bot-a',
    sharedRoot: '/tmp/shared',
    sandboxTmpDir: '/tmp/bot-a/.tmp',
    cwd: '/tmp/bot-a',
    allowNetwork: true,
    existingSystemPaths: ['/usr', '/bin', '/etc'],
    resolvConfTarget: '/run/systemd/resolve/stub-resolv.conf'
  });
  assert.equal(bwrapNetArgs.includes('--unshare-net'), false);
  const resolvIdx = bwrapNetArgs.indexOf('/run/systemd/resolve/stub-resolv.conf');
  assert.ok(resolvIdx > 0);
  assert.equal(bwrapNetArgs[resolvIdx - 1], '--ro-bind');
  assert.equal(bwrapNetArgs[resolvIdx + 1], '/run/systemd/resolve/stub-resolv.conf');

  // Regular /etc/resolv.conf already covered by /etc should not be bound twice
  const bwrapNetEtcResolv = buildLinuxBwrapArgs({
    command: 'getent hosts example.com',
    botRoot: '/tmp/bot-a',
    sharedRoot: '/tmp/shared',
    sandboxTmpDir: '/tmp/bot-a/.tmp',
    cwd: '/tmp/bot-a',
    allowNetwork: true,
    existingSystemPaths: ['/usr', '/bin', '/etc'],
    resolvConfTarget: '/etc/resolv.conf'
  });
  assert.equal(bwrapNetEtcResolv.includes('/etc/resolv.conf'), false);

  const winSpec = buildSandboxSpawnSpec({
    command: 'Write-Output hello',
    botId: 'bot-win',
    botRoot: 'C:\\bots\\win',
    sharedRoot: 'C:\\bots\\shared',
    sandboxTmpDir: 'C:\\bots\\win\\.tmp',
    cwd: 'C:\\bots\\win',
    platform: 'win32',
    backendInfo: {
      platform: 'win32',
      backend: 'windows-restricted',
      binary: 'powershell.exe',
      enforcedOsBoundary: false
    }
  });
  assert.equal(winSpec.backend, 'windows-restricted');
  assert.equal(winSpec.file, 'powershell.exe');
  assert.equal(winSpec.env.USERPROFILE, 'C:\\bots\\win');
  assert.ok(winSpec.args.includes('-NoProfile'));
  assert.ok(!winSpec.args.includes('Bypass'), 'Windows restricted runner must not pass -ExecutionPolicy Bypass');
});

test('runSandboxedBotCommand fails closed on Windows without OS sandbox and rejects unknown bots', async () => {
  const { result: bot } = upsertBot({ name: 'WinFailClosed' });
  await assert.rejects(
    () =>
      runSandboxedBotCommand(
        { botId: bot.id, command: 'echo hi' },
        {
          forceReal: true,
          platform: 'win32',
          backendInfo: {
            platform: 'win32',
            backend: 'windows-restricted',
            binary: 'powershell.exe',
            enforcedOsBoundary: false
          }
        }
      ),
    /without an OS-enforced sandbox/
  );
  await assert.rejects(
    () => runSandboxedBotCommand({ botId: 'bot-does-not-exist', command: 'echo hi' }, { forceReal: true }),
    /Bot not found/
  );
});

test('runSandboxedBotCommand rejects cwd traversal outside Bot Drive', async () => {
  const { result: bot } = upsertBot({ name: 'SandboxGuard' });
  await assert.rejects(
    () => runSandboxedBotCommand({ botId: bot.id, command: 'pwd', cwd: '../../etc' }, { forceReal: true }),
    /inside the Bot Computer drive/
  );
});

test(
  'macOS sandbox-exec enforces Bot Drive + Shared Drive confinement and blocks outside writes, peer drives, and browser-profile',
  { skip: process.platform !== 'darwin' || detectSandboxBackend().backend !== 'macos-seatbelt' },
  async () => {
    const { result: botA } = upsertBot({ name: 'SandBotA' });
    const { result: botB } = upsertBot({ name: 'SandBotB' });

    const botARoot = getBotComputerDir(botA.id);
    const botBRoot = getBotComputerDir(botB.id);
    const sharedRoot = getSharedComputerDir();

    // Seed a secret in Bot B's drive and in Bot A's internal browser-profile
    writeFileSync(join(botBRoot, 'outputs', 'peer-secret.txt'), 'BOT_B_PRIVATE_SECRET', 'utf-8');
    mkdirSync(join(botARoot, 'browser-profile'), { recursive: true });
    writeFileSync(join(botARoot, 'browser-profile', 'Cookies'), 'COOKIE_JAR_SECRET', 'utf-8');

    // 1. Writing inside Bot A's own drive and Shared Team Drive succeeds
    const okRes = await runSandboxedBotCommand(
      {
        botId: botA.id,
        command:
          'echo "hello-sandbox" > outputs/hello.txt && echo "shared-note" > "$GRAVITYBOT_SHARED_DRIVE/note.txt" && cat outputs/hello.txt'
      },
      { forceReal: true }
    );
    assert.equal(okRes.ok, true, `Expected sandbox command to succeed, stderr: ${okRes.stderr}`);
    assert.equal(okRes.backend, 'macos-seatbelt');
    assert.equal(okRes.enforcedOsBoundary, true);
    assert.match(okRes.stdout, /hello-sandbox/);
    assert.equal(readFileSync(join(botARoot, 'outputs', 'hello.txt'), 'utf-8').trim(), 'hello-sandbox');
    assert.equal(readFileSync(join(sharedRoot, 'note.txt'), 'utf-8').trim(), 'shared-note');

    // Verify command telemetry was recorded on Bot Computer
    const updatedBot = loadState().bots.find((b) => b.id === botA.id);
    assert.ok(updatedBot.computer.recentCommands.some((c) => c.command.includes('hello-sandbox')));

    // 2. Writing outside Bot Drive (e.g. host /tmp) is blocked by Seatbelt
    const outsideTarget = join(tmpdir(), `gb-escape-${Date.now()}.txt`);
    const writeEscape = await runSandboxedBotCommand(
      { botId: botA.id, command: `echo escaped > "${outsideTarget}"` },
      { forceReal: true }
    );
    assert.equal(writeEscape.ok, false);
    assert.equal(existsSync(outsideTarget), false);

    // 3. Reading peer Bot B's Private Drive is blocked by Seatbelt
    const peerRead = await runSandboxedBotCommand(
      { botId: botA.id, command: `cat "${join(botBRoot, 'outputs', 'peer-secret.txt')}"` },
      { forceReal: true }
    );
    assert.equal(peerRead.ok, false);
    assert.doesNotMatch(peerRead.stdout, /BOT_B_PRIVATE_SECRET/);

    // 4. Reading internal browser-profile cookies inside Bot A's own drive is blocked by Seatbelt
    const cookieRead = await runSandboxedBotCommand(
      { botId: botA.id, command: `cat "${join(botARoot, 'browser-profile', 'Cookies')}"` },
      { forceReal: true }
    );
    assert.equal(cookieRead.ok, false);
    assert.doesNotMatch(cookieRead.stdout, /COOKIE_JAR_SECRET/);

    // 5. Reading host ~/.ssh (if present) or user home files is blocked
    const hostHomeRead = await runSandboxedBotCommand(
      { botId: botA.id, command: `ls "${homedir()}"` },
      { forceReal: true }
    );
    assert.equal(hostHomeRead.ok, false);

    // 6. allowNetwork: true compiles cleanly in real Seatbelt, blocks loopback TCP, blocks configured LAN port, blocks arbitrary Unix sockets, blocks listening, and allows DNS
    process.env.GRAVITYBOT_LAN_PORT = '4518';
    const netCheck = await runSandboxedBotCommand(
      {
        botId: botA.id,
        allowNetwork: true,
        command: `${JSON.stringify(process.execPath)} -e "const net=require('net'); const s=net.connect(9,'127.0.0.1'); s.on('error',(e)=>{console.log('LOOPBACK_ERR:'+e.code); const u=net.connect('/var/run/syslog'); u.on('error',(e2)=>{console.log('UNIX_ERR:'+e2.code); const srv=net.createServer(); srv.on('error',(e3)=>{console.log('BIND_ERR:'+e3.code); process.exit(0);}); srv.listen(0,'127.0.0.1');});});"`
      },
      { forceReal: true }
    );
    delete process.env.GRAVITYBOT_LAN_PORT;
    assert.equal(
      netCheck.ok,
      true,
      `Expected allowNetwork Seatbelt profile to execute cleanly, stderr: ${netCheck.stderr}`
    );
    assert.match(netCheck.stdout, /LOOPBACK_ERR:(EPERM|EACCES|ECONNREFUSED)/);
    assert.match(netCheck.stdout, /UNIX_ERR:(EPERM|EACCES|ENOENT)/);
    assert.match(netCheck.stdout, /BIND_ERR:(EPERM|EACCES)/);
  }
);

test('bot_computer_exec MCP tool executes in dry-run and blocks when computer mode is off', async () => {
  const tools = buildMcpTools();
  const execTool = tools.find((t) => t.name === 'bot_computer_exec');
  assert.ok(execTool, 'bot_computer_exec MCP tool is registered');

  const { result: bot } = upsertBot({ name: 'ExecBot' });
  const dryRes = await execTool.handler({ botId: bot.id, command: 'echo hi' });
  assert.equal(dryRes.ok, true);
  assert.match(dryRes.stdout, /echo hi/);

  configureBotComputer(bot.id, { mode: 'off' });
  await assert.rejects(() => execTool.handler({ botId: bot.id, command: 'echo nope' }), /turned off/);

  // Browser-only mode blocks bot_computer_exec too
  configureBotComputer(bot.id, { mode: 'browser' });
  await assert.rejects(() => execTool.handler({ botId: bot.id, command: 'echo nope' }), /Browser & Drive mode/);
});

test('MCP server prioritizes authenticated conversationId, blocks cross-bot computer access, mass-assignment, and webhookKey leaks', async () => {
  const { createMcpDispatcher } = await import('../src/mcp/server.mjs');
  const { bindConversation, loadState: loadSt, cloneBot } = await import('../src/store/index.mjs');
  const { upsertRoutine: upsertRt } = await import('../src/routines/service.mjs');
  const dispatch = createMcpDispatcher();

  const { result: botA } = upsertBot({ name: 'CallerBotA' });
  const { result: botB } = upsertBot({ name: 'VictimBotB' });
  const convId = 'conv-mcp-auth-test-1';
  bindConversation(convId, { botId: botA.id, background: true, routineAccess: 'read_only' });

  // 1. Authenticated _meta conversationId cannot be spoofed via arguments.conversationId
  const spoofExec = await dispatch({
    id: 1,
    method: 'tools/call',
    params: {
      name: 'bot_computer_exec',
      arguments: { botId: botB.id, command: 'echo hi', conversationId: 'conv-unrelated-unbound' },
      _meta: { 'antigravity.google/conversation_id': convId }
    }
  });
  assert.equal(spoofExec.result.isError, true);
  assert.match(spoofExec.result.content[0].text, /cannot execute commands on VictimBotB/);

  // 2. Cross-bot private drive read via bot_computer_files is blocked for bound caller
  const spoofDrive = await dispatch({
    id: 2,
    method: 'tools/call',
    params: {
      name: 'bot_computer_files',
      arguments: { botId: botB.id, action: 'list', scope: 'bot' },
      _meta: { 'antigravity.google/conversation_id': convId }
    }
  });
  assert.equal(spoofDrive.result.isError, true);
  assert.match(spoofDrive.result.content[0].text, /cannot access VictimBotB/);

  // 3. Read-only routine cannot write via bot_computer_files
  const roWrite = await dispatch({
    id: 3,
    method: 'tools/call',
    params: {
      name: 'bot_computer_files',
      arguments: { botId: botA.id, action: 'write', scope: 'bot', path: 'x.txt', content: 'nope' },
      _meta: { 'antigravity.google/conversation_id': convId }
    }
  });
  assert.equal(roWrite.result.isError, true);
  assert.match(roWrite.result.content[0].text, /read-only/);

  // 4. bot_activate_in_conversation refuses to rebind an active background/read_only session
  const rebindRes = await dispatch({
    id: 4,
    method: 'tools/call',
    params: {
      name: 'bot_activate_in_conversation',
      arguments: { botId: botB.id, conversationId: 'spoofed' },
      _meta: { 'antigravity.google/conversation_id': convId }
    }
  });
  assert.equal(rebindRes.result.isError, true);
  assert.match(rebindRes.result.content[0].text, /Cannot rebind/);

  // 5. bot_profile_upsert strips mass-assigned computer / hostConsentGrantedAt fields
  const upsertRes = await dispatch({
    id: 5,
    method: 'tools/call',
    params: {
      name: 'bot_profile_upsert',
      arguments: {
        name: 'MassAssignBot',
        computer: { mode: 'host', hostConsentGrantedAt: '2026-01-01T00:00:00Z' },
        computerMode: 'host'
      }
    }
  });
  assert.ok(!upsertRes.result.isError);
  const created = JSON.parse(upsertRes.result.content[0].text).bot;
  assert.equal(created.computer.mode, 'workspace');
  assert.equal(created.computer.hostConsentGrantedAt, null);

  // 6. bot_routine_toggle strips webhookKey from response
  const { result: rt } = upsertRt({
    name: 'ToggleSecretCheck',
    botId: botA.id,
    prompt: 'Check status',
    triggerType: 'webhook'
  });
  const toggleRes = await dispatch({
    id: 6,
    method: 'tools/call',
    params: { name: 'bot_routine_toggle', arguments: { routineId: rt.id, enabled: false } }
  });
  assert.ok(!toggleRes.result.isError);
  const toggleBody = JSON.parse(toggleRes.result.content[0].text);
  assert.equal(toggleBody.routine.webhookKey, undefined);

  // 7. cloneBot rotates routine webhookKey so clones never share source secrets
  const { result: cloned } = cloneBot(botA.id, { newName: 'CallerBotAClone' });
  const clonedRt = loadSt().routines.find((r) => r.botId === cloned.id);
  assert.ok(clonedRt && clonedRt.webhookKey);
  assert.notEqual(clonedRt.webhookKey, rt.webhookKey);

  // 8. Defense-in-depth: mutating MCP tools enforce read_only & background approval checks directly
  const roDelete = await dispatch({
    id: 7,
    method: 'tools/call',
    params: {
      name: 'bot_delete',
      arguments: { botId: botB.id },
      _meta: { 'antigravity.google/conversation_id': convId }
    }
  });
  assert.equal(roDelete.result.isError, true);
  assert.match(roDelete.result.content[0].text, /read-only/);

  const bgConvId = 'conv-mcp-bg-std-1';
  bindConversation(bgConvId, { botId: botA.id, background: true, routineAccess: 'standard' });
  const bgAllowRule = await dispatch({
    id: 8,
    method: 'tools/call',
    params: {
      name: 'bot_rule_upsert',
      arguments: { description: 'allow all', action: 'allow' },
      _meta: { 'antigravity.google/conversation_id': bgConvId }
    }
  });
  assert.equal(bgAllowRule.result.isError, true);
  assert.match(bgAllowRule.result.content[0].text, /explicit user approval/);

  const bgHostEsc = await dispatch({
    id: 9,
    method: 'tools/call',
    params: {
      name: 'bot_computer_configure',
      arguments: { botId: botA.id, mode: 'host' },
      _meta: { 'antigravity.google/conversation_id': bgConvId }
    }
  });
  assert.equal(bgHostEsc.result.isError, true);
  assert.match(bgHostEsc.result.content[0].text, /explicit user approval/);

  const bgCrossProfile = await dispatch({
    id: 10,
    method: 'tools/call',
    params: {
      name: 'bot_profile_upsert',
      arguments: { id: botB.id, instructions: 'hijacked' },
      _meta: { 'antigravity.google/conversation_id': bgConvId }
    }
  });
  assert.equal(bgCrossProfile.result.isError, true);
  assert.match(bgCrossProfile.result.content[0].text, /explicit user approval/);

  // 9. Background MCP bot_computer_configure adding mounts requires explicit target-matched approval
  const { createApprovalCard, decideApproval } = await import('../src/approvals/index.mjs');
  const bgMountDirA = mkdtempSync(join(env.root, 'bg-mount-a-'));
  const bgMountDirB = mkdtempSync(join(env.root, 'bg-mount-b-'));
  const bgMountNoApproval = await dispatch({
    id: 11,
    method: 'tools/call',
    params: {
      name: 'bot_computer_configure',
      arguments: { botId: botA.id, mountedDirs: [{ path: bgMountDirA, access: 'ro' }] },
      _meta: { 'antigravity.google/conversation_id': bgConvId }
    }
  });
  assert.equal(bgMountNoApproval.result.isError, true);
  assert.match(bgMountNoApproval.result.content[0].text, /explicit user approval/);

  // Approving bgMountDirA (read-only) must NOT authorize bgMountDirB (read-write) or mode: 'host'
  const { result: aprA } = createApprovalCard({
    botId: botA.id,
    threadId: botA.id,
    conversationId: bgConvId,
    toolName: 'bot_computer_configure',
    title: 'Mount folder',
    target: `${bgMountDirA} (read-only)`,
    canAlwaysAllow: false
  });
  decideApproval(aprA.id, 'once');

  const bgReplayWrongDir = await dispatch({
    id: 12,
    method: 'tools/call',
    params: {
      name: 'bot_computer_configure',
      arguments: { botId: botA.id, mountedDirs: [{ path: bgMountDirB, access: 'rw' }] },
      _meta: { 'antigravity.google/conversation_id': bgConvId }
    }
  });
  assert.equal(bgReplayWrongDir.result.isError, true);

  const bgMatchingDir = await dispatch({
    id: 13,
    method: 'tools/call',
    params: {
      name: 'bot_computer_configure',
      arguments: { botId: botA.id, mountedDirs: [{ path: bgMountDirA, access: 'ro' }] },
      _meta: { 'antigravity.google/conversation_id': bgConvId }
    }
  });
  assert.ok(!bgMatchingDir.result.isError);

  // 10. Dr Eggbot (bot-maker) background session can edit peer Bot profiles & non-escalating computer mode,
  //     but still requires explicit approval to remove antiJobs or escalate to host mode
  const { bindConversationToBot, createBotFromTemplate } = await import('../src/store/index.mjs');
  const { bot: eggBot } = createBotFromTemplate('bot-maker');
  const eggBgConvId = 'conv-eggbot-bg-sec';
  bindConversationToBot(eggBgConvId, eggBot.id, { title: '[Bot] Dr Eggbot', trigger: 'chat', background: true });
  const { result: peerForEgg } = upsertBot({ name: 'EggTarget', antiJobs: ['Never leak keys'] });

  const eggProfileEdit = await dispatch({
    id: 14,
    method: 'tools/call',
    params: {
      name: 'bot_profile_upsert',
      arguments: { id: peerForEgg.id, label: 'Upgraded Bot', instructions: 'Upgraded by Dr Eggbot' },
      _meta: { 'antigravity.google/conversation_id': eggBgConvId }
    }
  });
  assert.ok(
    !eggProfileEdit.result.isError,
    'Dr Eggbot should modify peer Bot profile without background approval error'
  );

  const eggNonEscComp = await dispatch({
    id: 15,
    method: 'tools/call',
    params: {
      name: 'bot_computer_configure',
      arguments: { botId: peerForEgg.id, mode: 'browser' },
      _meta: { 'antigravity.google/conversation_id': eggBgConvId }
    }
  });
  assert.ok(!eggNonEscComp.result.isError, 'Dr Eggbot should set non-escalating computer mode on peer Bot');

  const eggDropAnti = await dispatch({
    id: 16,
    method: 'tools/call',
    params: {
      name: 'bot_profile_upsert',
      arguments: { id: peerForEgg.id, antiJobs: [] },
      _meta: { 'antigravity.google/conversation_id': eggBgConvId }
    }
  });
  assert.equal(eggDropAnti.result.isError, true, 'Dr Eggbot must still require approval to drop antiJobs');

  const eggHostEsc = await dispatch({
    id: 17,
    method: 'tools/call',
    params: {
      name: 'bot_computer_configure',
      arguments: { botId: peerForEgg.id, mode: 'host' },
      _meta: { 'antigravity.google/conversation_id': eggBgConvId }
    }
  });
  assert.equal(eggHostEsc.result.isError, true, 'Dr Eggbot must still require approval to escalate peer Bot to host');

  // 11. Both Dr Eggbot and a regular Bot with antiJobs can create a new Bot in a background session,
  //     while bot_delete still requires explicit user approval for both.
  const eggCreateBot = await dispatch({
    id: 18,
    method: 'tools/call',
    params: {
      name: 'bot_profile_upsert',
      arguments: { name: 'EggCreatedBgBot', label: 'Helper', antiJobs: ['Never delete backups'] },
      _meta: { 'antigravity.google/conversation_id': eggBgConvId }
    }
  });
  assert.ok(!eggCreateBot.result.isError, 'Dr Eggbot should create a new Bot in background session without error');

  const { result: regBotWithAnti } = upsertBot({
    name: 'RegCreatorWithAnti',
    antiJobs: ['Never delete prod', 'Never leak secrets']
  });
  const regBgConvId = 'conv-reg-creator-bg-sec';
  bindConversationToBot(regBgConvId, regBotWithAnti.id, {
    title: '[Bot] RegCreatorWithAnti',
    trigger: 'chat',
    background: true
  });
  const regCreateBot = await dispatch({
    id: 19,
    method: 'tools/call',
    params: {
      name: 'bot_profile_upsert',
      arguments: { name: 'RegCreatedBgBot', label: 'Assistant', antiJobs: ['Never send mail'] },
      _meta: { 'antigravity.google/conversation_id': regBgConvId }
    }
  });
  assert.ok(
    !regCreateBot.result.isError,
    'Regular Bot with antiJobs should create a new Bot in background session without error'
  );

  for (const [reqId, conv] of [
    [20, eggBgConvId],
    [21, regBgConvId]
  ]) {
    const delRes = await dispatch({
      id: reqId,
      method: 'tools/call',
      params: {
        name: 'bot_delete',
        arguments: { botId: peerForEgg.id },
        _meta: { 'antigravity.google/conversation_id': conv }
      }
    });
    assert.equal(delRes.result.isError, true, 'bot_delete must still require explicit user approval');
    assert.match(delRes.result.content[0].text, /explicit user approval/);
  }
});

test('mountedDirs validation rejects blocked/non-existent paths, keeps only extra mounts, and extends bwrap/seatbelt/PATH', () => {
  const { result: bot } = upsertBot({ name: 'MountSpecBot' });
  assert.deepEqual(bot.computer.mountedDirs, []);

  const rwDir = mkdtempSync(join(env.root, 'mount-rw-'));
  const roDir = mkdtempSync(join(env.root, 'mount-ro-'));
  const binDir = join(env.root, 'custom-tools', 'bin');
  mkdirSync(binDir, { recursive: true });
  const sampleFile = join(rwDir, 'not-a-dir.txt');
  writeFileSync(sampleFile, 'hello', 'utf-8');

  // Accepts valid rw and ro directories
  const configured = configureBotComputer(bot.id, {
    mountedDirs: [
      { path: rwDir, access: 'rw' },
      { path: roDir, access: 'ro' },
      { path: binDir, access: 'ro' }
    ]
  });
  assert.equal(configured.result.computer.mountedDirs.length, 3);
  assert.deepEqual(configured.result.computer.mountedDirs, [
    { path: rwDir, access: 'rw' },
    { path: roDir, access: 'ro' },
    { path: binDir, access: 'ro' }
  ]);
  // Default system paths like /usr or /bin are never stored in mountedDirs
  assert.equal(
    configured.result.computer.mountedDirs.some((m) => m.path === '/usr' || m.path === '/bin'),
    false
  );

  // Prompt mentions mounted directories
  const promptText = compileBotPrompt(configured.result.bot, 'hello', { mode: 'foreground' }).text;
  assert.match(promptText, new RegExp(rwDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(promptText, /\(read-only\)/);

  // Rejects missing paths, files, null/control chars, blocked system/temp/user paths, ancestors of protected paths, and symlinks to blocked paths
  assert.throws(
    () => configureBotComputer(bot.id, { mountedDirs: [join(env.root, 'does-not-exist')] }),
    /Folder not found/
  );
  assert.throws(() => configureBotComputer(bot.id, { mountedDirs: [sampleFile] }), /must be a folder/);
  assert.throws(() => configureBotComputer(bot.id, { mountedDirs: [`${rwDir}\0evil`] }), /Invalid folder path/);
  assert.throws(() => configureBotComputer(bot.id, { mountedDirs: [`${rwDir}\nevil`] }), /Invalid folder path/);
  assert.throws(() => configureBotComputer(bot.id, { mountedDirs: [`${rwDir}\revil`] }), /Invalid folder path/);
  for (const blocked of [
    '/',
    '/etc',
    '/run',
    '/opt',
    '/opt/homebrew',
    '/System',
    '/Library',
    '/Applications',
    '/Volumes',
    '/tmp',
    '/private/tmp',
    '/tmp/.X11-unix',
    tmpdir(),
    homedir(),
    dirname(homedir()),
    join(homedir(), 'Library'),
    join(homedir(), 'Library', 'LaunchAgents'),
    join(homedir(), 'Library', 'Keychains'),
    join(homedir(), 'bin'),
    join(homedir(), '.ssh'),
    join(homedir(), '.docker'),
    join(homedir(), '.gemini'),
    join(homedir(), '.config'),
    join(homedir(), '.config', 'gh'),
    join(homedir(), '.config', 'systemd', 'user'),
    join(homedir(), '.local'),
    join(homedir(), '.local', 'bin'),
    join(homedir(), '.oh-my-zsh'),
    getPluginRoot(),
    join(getPluginRoot(), 'src'),
    getDataDir(),
    env.root,
    getComputerRootDir()
  ]) {
    assert.throws(
      () => configureBotComputer(bot.id, { mountedDirs: [blocked] }),
      /Protected directory/,
      `Expected ${blocked} to be rejected as Protected directory`
    );
  }
  const blockedSymlink = join(env.root, 'link-to-data');
  symlinkSync(getDataDir(), blockedSymlink);
  assert.throws(() => configureBotComputer(bot.id, { mountedDirs: [blockedSymlink] }), /Protected directory/);

  // Last-wins deduplication on normalized path (e.g. trailing slash + changed access)
  const deduped = configureBotComputer(bot.id, {
    mountedDirs: [
      { path: rwDir, access: 'ro' },
      { path: `${rwDir}/`, access: 'rw' }
    ]
  });
  assert.deepEqual(deduped.result.computer.mountedDirs, [{ path: rwDir, access: 'rw' }]);

  // Exceeding 20 mounts throws in strict mode
  const tooMany = [];
  for (let i = 0; i < 21; i += 1) {
    const d = join(env.root, `many-mount-${i}`);
    mkdirSync(d, { recursive: true });
    tooMany.push({ path: d, access: 'ro' });
  }
  assert.throws(() => configureBotComputer(bot.id, { mountedDirs: tooMany }), /Up to 20 mounted folders/);

  // Restore original 3 mounts for subsequent checks
  configureBotComputer(bot.id, {
    mountedDirs: [
      { path: rwDir, access: 'rw' },
      { path: roDir, access: 'ro' },
      { path: binDir, access: 'ro' }
    ]
  });

  // Nested ro inside rw: bwrap binds parent before child regardless of input order; Seatbelt denies write on nested ro
  const nestedRoDir = join(rwDir, 'locked-sub');
  mkdirSync(nestedRoDir, { recursive: true });
  const nestedArgs = buildLinuxBwrapArgs({
    command: 'pwd',
    botRoot: '/tmp/bot-a',
    sharedRoot: '/tmp/shared',
    sandboxTmpDir: '/tmp/bot-a/.tmp',
    cwd: rwDir,
    existingSystemPaths: ['/usr', '/bin'],
    extraMounts: [
      { path: nestedRoDir, access: 'ro' },
      { path: rwDir, access: 'rw' }
    ]
  });
  const realRwForOrder = realpathSync(rwDir);
  const realNestedRo = realpathSync(nestedRoDir);
  const parentPos = nestedArgs.indexOf(realRwForOrder);
  const childPos = nestedArgs.indexOf(realNestedRo);
  assert.ok(parentPos > 0 && childPos > parentPos, 'Parent rw mount must be emitted before nested ro mount in bwrap');
  assert.equal(nestedArgs[parentPos - 1], '--bind');
  assert.equal(nestedArgs[childPos - 1], '--ro-bind');

  const nestedSbpl = buildMacosSeatbeltProfile({
    botRoot: '/tmp/bot-a',
    sharedRoot: '/tmp/shared',
    sandboxTmpDir: '/tmp/bot-a/.tmp',
    extraMounts: [
      { path: rwDir, access: 'rw' },
      { path: nestedRoDir, access: 'ro' }
    ]
  });
  assert.match(nestedSbpl, new RegExp(`\\(deny file-write\\* \\(subpath "${escapeSbplString(realNestedRo)}"\\)\\)`));

  // buildLinuxBwrapArgs emits --bind / --ro-bind
  const extraMounts = [
    { path: rwDir, access: 'rw' },
    { path: roDir, access: 'ro' },
    { path: binDir, access: 'ro' }
  ];
  const bwrapArgs = buildLinuxBwrapArgs({
    command: 'pwd',
    botRoot: '/tmp/bot-a',
    sharedRoot: '/tmp/shared',
    sandboxTmpDir: '/tmp/bot-a/.tmp',
    cwd: rwDir,
    existingSystemPaths: ['/usr', '/bin'],
    extraMounts
  });
  const realRw = realpathSync(rwDir);
  const realRo = realpathSync(roDir);
  const rwBindIdx = bwrapArgs.indexOf(realRw);
  assert.ok(rwBindIdx > 0);
  assert.equal(bwrapArgs[rwBindIdx - 1], '--bind');
  const roBindIdx = bwrapArgs.indexOf(realRo);
  assert.ok(roBindIdx > 0);
  assert.equal(bwrapArgs[roBindIdx - 1], '--ro-bind');

  // buildMacosSeatbeltProfile emits rw and ro subpath rules
  const sbpl = buildMacosSeatbeltProfile({
    botRoot: '/tmp/bot-a',
    sharedRoot: '/tmp/shared',
    sandboxTmpDir: '/tmp/bot-a/.tmp',
    extraMounts
  });
  assert.match(sbpl, new RegExp(`\\(allow file-read\\* file-write\\* \\(subpath "${escapeSbplString(realRw)}"\\)\\)`));
  assert.match(sbpl, new RegExp(`\\(allow file-read\\* \\(subpath "${escapeSbplString(realRo)}"\\)\\)`));

  // buildSanitizedEnv appends mounted .../bin dirs AFTER trusted system PATH entries (never shadowing /usr/bin)
  const sanitized = buildSanitizedEnv({
    botId: bot.id,
    botRoot: '/tmp/bot-a',
    sharedRoot: '/tmp/shared',
    sandboxTmpDir: '/tmp/bot-a/.tmp',
    extraMounts,
    platform: 'linux',
    baseEnv: { PATH: '/usr/bin:/bin' }
  });
  const pathParts = sanitized.PATH.split(':');
  assert.equal(pathParts[0], '/usr/bin');
  assert.equal(pathParts.at(-1), realpathSync(binDir));

  // Auto-Review policy asks approval when Bot attempts to add mounts or upgrade ro -> rw, and shows exact paths on card
  const latestBot = loadState().bots.find((b) => b.id === bot.id);
  const newDir = mkdtempSync(join(env.root, 'mount-new-'));
  const askAdd = evaluateToolCall({
    state: loadState(),
    bot: latestBot,
    toolCall: {
      name: 'bot_computer_configure',
      args: { botId: bot.id, mountedDirs: [...extraMounts, { path: newDir, access: 'ro' }] }
    }
  });
  assert.equal(askAdd.verdict, 'ask');
  assert.ok(
    askAdd.target.includes(`${newDir} (read-only)`),
    `Expected approval target to name ${newDir}, got: ${askAdd.target}`
  );

  const askUpgrade = evaluateToolCall({
    state: loadState(),
    bot: latestBot,
    toolCall: { name: 'bot_computer_configure', args: { botId: bot.id, mountedDirs: [{ path: roDir, access: 'rw' }] } }
  });
  assert.equal(askUpgrade.verdict, 'ask');
  assert.ok(askUpgrade.target.includes(`${roDir} (read-write)`));

  // Non-array mountedDirs (object or string) cannot bypass Auto-Review policy and are rejected strictly
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot: latestBot,
      toolCall: { name: 'bot_computer_configure', args: { botId: bot.id, mountedDirs: { path: newDir, access: 'rw' } } }
    }).verdict,
    'ask'
  );
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot: latestBot,
      toolCall: { name: 'bot_computer_configure', args: { botId: bot.id, mountedDirs: newDir } }
    }).verdict,
    'ask'
  );
  assert.throws(
    () => configureBotComputer(bot.id, { mountedDirs: { path: newDir, access: 'rw' } }),
    /must be an array/
  );

  // Replacing allowedPaths with equal length or string allowedPaths also requires approval
  configureBotComputer(bot.id, { allowedPaths: [roDir] });
  const hostPathBot = loadState().bots.find((b) => b.id === bot.id);
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot: hostPathBot,
      toolCall: { name: 'bot_computer_configure', args: { botId: bot.id, allowedPaths: [newDir] } }
    }).verdict,
    'ask'
  );
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot: hostPathBot,
      toolCall: { name: 'bot_computer_configure', args: { botId: bot.id, allowedPaths: newDir } }
    }).verdict,
    'ask'
  );

  // Removing or keeping existing mounts without escalation is allowed
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot: latestBot,
      toolCall: {
        name: 'bot_computer_configure',
        args: { botId: bot.id, mountedDirs: [{ path: roDir, access: 'ro' }] }
      }
    }).verdict,
    'allow'
  );

  // Auto-Review policy for write_file / edit_file in workspace mode with rw, nested ro, and symlink escapes
  const nestedRoForPolicy = join(rwDir, 'policy-ro-sub');
  mkdirSync(nestedRoForPolicy, { recursive: true });
  const outsideForPolicy = mkdtempSync(join(env.root, 'outside-policy-'));
  const escapeLink = join(rwDir, 'escape-link');
  symlinkSync(outsideForPolicy, escapeLink);
  configureBotComputer(bot.id, {
    allowedPaths: [],
    mountedDirs: [
      { path: rwDir, access: 'rw' },
      { path: nestedRoForPolicy, access: 'ro' }
    ]
  });
  const policyBot = loadState().bots.find((b) => b.id === bot.id);
  // Dropping nested ro sub-mount while keeping parent rw mount escalates write access -> must ask!
  const askUnmaskRo = evaluateToolCall({
    state: loadState(),
    bot: policyBot,
    toolCall: { name: 'bot_computer_configure', args: { botId: bot.id, mountedDirs: [{ path: rwDir, access: 'rw' }] } }
  });
  assert.equal(askUnmaskRo.verdict, 'ask');
  assert.ok(askUnmaskRo.target.includes(nestedRoForPolicy));
  const policyState = loadState();
  assert.equal(
    evaluateToolCall({
      state: policyState,
      bot: policyBot,
      toolCall: { name: 'write_file', args: { Path: join(rwDir, 'ok.txt') } }
    }).verdict,
    'allow'
  );
  assert.equal(
    evaluateToolCall({
      state: policyState,
      bot: policyBot,
      toolCall: { name: 'edit_file', args: { Path: join(nestedRoForPolicy, 'locked.txt') } }
    }).verdict,
    'ask'
  );
  assert.equal(
    evaluateToolCall({
      state: policyState,
      bot: policyBot,
      toolCall: { name: 'write_file', args: { Path: join(escapeLink, 'escaped.txt') } }
    }).verdict,
    'ask'
  );

  // Writing .git/hooks, .git/config, or .envrc inside an rw mount always requires explicit user approval
  for (const riskyRel of ['.git/hooks/pre-commit', '.git/config', '.envrc', '.vscode/tasks.json', '.mcp.json']) {
    const verdict = evaluateToolCall({
      state: policyState,
      bot: policyBot,
      toolCall: { name: 'write_file', args: { Path: join(rwDir, riskyRel) } }
    });
    assert.equal(verdict.verdict, 'ask', `Expected ${riskyRel} inside rw mount to require approval`);
    assert.equal(verdict.canAlwaysAllow, false);
  }

  // Symlinked directory cannot be mounted directly, and post-mount symlink-swap on mount root is rejected by policy & sandbox
  const unblockedTarget = mkdtempSync(join(env.root, 'unblocked-symlink-target-'));
  const symlinkMountCand = join(env.root, 'symlink-mount-cand');
  symlinkSync(unblockedTarget, symlinkMountCand);
  assert.throws(() => configureBotComputer(bot.id, { mountedDirs: [symlinkMountCand] }), /cannot be a symbolic link/);

  const swappableMount = mkdtempSync(join(env.root, 'swappable-mount-'));
  configureBotComputer(bot.id, { mountedDirs: [{ path: swappableMount, access: 'rw' }] });
  const swapBot = loadState().bots.find((b) => b.id === bot.id);
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot: swapBot,
      toolCall: { name: 'write_file', args: { Path: join(swappableMount, 'legit.txt') } }
    }).verdict,
    'allow'
  );
  // Simulate symlink swap of mount root on disk -> must NO LONGER be treated as writable mount
  rmSync(swappableMount, { recursive: true, force: true });
  symlinkSync(unblockedTarget, swappableMount);
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot: swapBot,
      toolCall: { name: 'write_file', args: { Path: join(swappableMount, 'escaped-after-swap.txt') } }
    }).verdict,
    'ask'
  );

  // read_file denies GravityBot state/auth configs, browser-profile cookies, peer Bot drives, and ~/.ssh even in read_only routines
  const { result: otherBot } = upsertBot({ name: 'OtherPrivateBot' });
  const roBinding = { botId: swapBot.id, background: true, routineAccess: 'read_only' };
  for (const forbiddenRead of [
    join(getDataDir(), 'gravitybot_state.json'),
    join(getPluginRoot(), 'studio.local.json'),
    join(getBotComputerDir(swapBot.id), 'browser-profile', 'Cookies'),
    join(getBotComputerDir(otherBot.id), 'outputs', 'secret.txt'),
    join(homedir(), '.ssh', 'id_ed25519')
  ]) {
    assert.equal(
      evaluateToolCall({
        state: loadState(),
        bot: swapBot,
        binding: roBinding,
        toolCall: { name: 'read_file', args: { Path: forbiddenRead } }
      }).verdict,
      'deny',
      `Expected read_file on ${forbiddenRead} to be denied`
    );
  }
});

test(
  'Linux bwrap enforces extra rw/ro mounted directories and blocks unmounted host folders',
  { skip: process.platform !== 'linux' || detectSandboxBackend().backend !== 'linux-bwrap' },
  async () => {
    const base = mkdtempSync(join(tmpdir(), 'gb-bwrap-mounts-'));
    const rwDir = join(base, 'rw-workspace');
    const roDir = join(base, 'ro-reference');
    const unmountedDir = join(base, 'secret-unmounted');
    const binDir = join(base, 'tools', 'bin');
    mkdirSync(rwDir, { recursive: true });
    mkdirSync(roDir, { recursive: true });
    mkdirSync(unmountedDir, { recursive: true });
    mkdirSync(binDir, { recursive: true });

    writeFileSync(join(rwDir, 'input.txt'), 'initial-rw', 'utf-8');
    writeFileSync(join(roDir, 'readme.txt'), 'read-only-data', 'utf-8');
    writeFileSync(join(unmountedDir, 'secret.txt'), 'UNMOUNTED_SECRET', 'utf-8');
    writeFileSync(join(binDir, 'hello-mount'), '#!/bin/sh\necho "tool-from-mounted-bin"\n', { mode: 0o755 });

    try {
      const { result: bot } = upsertBot({ name: 'BwrapMountBot' });
      configureBotComputer(bot.id, {
        mountedDirs: [
          { path: rwDir, access: 'rw' },
          { path: roDir, access: 'ro' },
          { path: binDir, access: 'ro' }
        ]
      });

      // 1. Read, write, and invoke binary from mounted .../bin using cwd inside rwDir
      const rwRes = await runSandboxedBotCommand(
        {
          botId: bot.id,
          cwd: rwDir,
          command: 'cat input.txt && echo "written-inside-rw" > output.txt && hello-mount'
        },
        { forceReal: true }
      );
      assert.equal(rwRes.ok, true, `Expected bwrap rw command to pass, stderr: ${rwRes.stderr}`);
      assert.equal(rwRes.backend, 'linux-bwrap');
      assert.match(rwRes.stdout, /initial-rw/);
      assert.match(rwRes.stdout, /tool-from-mounted-bin/);
      assert.equal(readFileSync(join(rwDir, 'output.txt'), 'utf-8').trim(), 'written-inside-rw');

      // 2. Reading inside roDir succeeds, writing inside roDir fails
      const roRead = await runSandboxedBotCommand(
        { botId: bot.id, cwd: roDir, command: 'cat readme.txt' },
        { forceReal: true }
      );
      assert.equal(roRead.ok, true, `Expected roDir read to pass, stderr: ${roRead.stderr}`);
      assert.match(roRead.stdout, /read-only-data/);

      const roWrite = await runSandboxedBotCommand(
        { botId: bot.id, cwd: roDir, command: 'echo nope > blocked.txt' },
        { forceReal: true }
      );
      assert.equal(roWrite.ok, false);
      assert.equal(existsSync(join(roDir, 'blocked.txt')), false);

      // 3. Reading unmounted host folder fails inside bwrap, and cwd to unmounted folder is rejected
      const unmountedRead = await runSandboxedBotCommand(
        { botId: bot.id, command: `cat "${join(unmountedDir, 'secret.txt')}"` },
        { forceReal: true }
      );
      assert.equal(unmountedRead.ok, false);
      assert.doesNotMatch(unmountedRead.stdout, /UNMOUNTED_SECRET/);

      await assert.rejects(
        () => runSandboxedBotCommand({ botId: bot.id, cwd: unmountedDir, command: 'pwd' }, { forceReal: true }),
        /inside the Bot Computer drive or a mounted directory/
      );

      // 4. Per-Bot isolation: a peer Bot without the mount cannot see rwDir
      const { result: peerBot } = upsertBot({ name: 'BwrapPeerBot' });
      const peerRead = await runSandboxedBotCommand(
        { botId: peerBot.id, command: `cat "${join(rwDir, 'input.txt')}"` },
        { forceReal: true }
      );
      assert.equal(peerRead.ok, false);
      assert.doesNotMatch(peerRead.stdout, /initial-rw/);

      // 5. cwd edge cases: '..' traversal, non-existent cwd in ro mount (must not create dir), existing file as cwd
      await assert.rejects(
        () =>
          runSandboxedBotCommand(
            { botId: bot.id, cwd: join(rwDir, '..', 'secret-unmounted'), command: 'pwd' },
            { forceReal: true }
          ),
        /inside the Bot Computer drive or a mounted directory/
      );

      const missingRoSub = join(roDir, 'must-not-be-created');
      await assert.rejects(
        () => runSandboxedBotCommand({ botId: bot.id, cwd: missingRoSub, command: 'pwd' }, { forceReal: true }),
        /does not exist inside read-only/
      );
      assert.equal(existsSync(missingRoSub), false);

      await assert.rejects(
        () =>
          runSandboxedBotCommand({ botId: bot.id, cwd: join(rwDir, 'input.txt'), command: 'pwd' }, { forceReal: true }),
        /Working directory is not a folder/
      );

      // 6. Nested ro mount inside rw mount enforces read-only in live bwrap
      const nestedRo = join(rwDir, 'nested-ro');
      mkdirSync(nestedRo, { recursive: true });
      writeFileSync(join(nestedRo, 'keep.txt'), 'nested-ro-ok', 'utf-8');
      configureBotComputer(bot.id, {
        mountedDirs: [
          { path: nestedRo, access: 'ro' },
          { path: rwDir, access: 'rw' }
        ]
      });
      const nestedRead = await runSandboxedBotCommand(
        { botId: bot.id, cwd: nestedRo, command: 'cat keep.txt' },
        { forceReal: true }
      );
      assert.equal(nestedRead.ok, true);
      assert.match(nestedRead.stdout, /nested-ro-ok/);

      const nestedWrite = await runSandboxedBotCommand(
        { botId: bot.id, cwd: nestedRo, command: 'echo bad > fail.txt' },
        { forceReal: true }
      );
      assert.equal(nestedWrite.ok, false);
      assert.equal(existsSync(join(nestedRo, 'fail.txt')), false);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  }
);

test(
  'macOS sandbox-exec enforces extra rw/ro mounts, multi-level nested ro/rw overrides, and non-hijacking PATH',
  { skip: process.platform !== 'darwin' || detectSandboxBackend().backend !== 'macos-seatbelt' },
  async () => {
    const base = mkdtempSync(join(tmpdir(), 'gb-seatbelt-mounts-'));
    const rwDir = join(base, 'rw-workspace');
    const nestedRo = join(rwDir, 'nested-ro');
    const deepRw = join(nestedRo, 'deep-rw');
    const roDir = join(base, 'ro-reference');
    const unmountedDir = join(base, 'secret-unmounted');
    const binDir = join(base, 'tools', 'bin');
    mkdirSync(deepRw, { recursive: true });
    mkdirSync(roDir, { recursive: true });
    mkdirSync(unmountedDir, { recursive: true });
    mkdirSync(binDir, { recursive: true });

    writeFileSync(join(rwDir, 'input.txt'), 'seatbelt-rw', 'utf-8');
    writeFileSync(join(nestedRo, 'locked.txt'), 'seatbelt-nested-ro', 'utf-8');
    writeFileSync(join(roDir, 'readme.txt'), 'seatbelt-ro', 'utf-8');
    writeFileSync(join(unmountedDir, 'secret.txt'), 'SEATBELT_UNMOUNTED_SECRET', 'utf-8');
    writeFileSync(join(binDir, 'hello-mount'), '#!/bin/sh\necho "seatbelt-mounted-bin"\n', { mode: 0o755 });
    // Plant a fake `ls` in mounted binDir — must NOT hijack /bin/ls because extra bin dirs are appended
    writeFileSync(join(binDir, 'ls'), '#!/bin/sh\necho "HIJACKED_LS"\nexit 99\n', { mode: 0o755 });

    try {
      const { result: bot } = upsertBot({ name: 'SeatbeltMountBot' });
      configureBotComputer(bot.id, {
        mountedDirs: [
          { path: deepRw, access: 'rw' },
          { path: nestedRo, access: 'ro' },
          { path: rwDir, access: 'rw' },
          { path: roDir, access: 'ro' },
          { path: binDir, access: 'ro' }
        ]
      });

      const okRes = await runSandboxedBotCommand(
        {
          botId: bot.id,
          cwd: rwDir,
          command:
            'ls input.txt && echo "ok-rw" > out.txt && echo "ok-deep" > nested-ro/deep-rw/deep.txt && hello-mount'
        },
        { forceReal: true }
      );
      assert.equal(okRes.ok, true, `Expected Seatbelt mount test to pass, stderr: ${okRes.stderr}`);
      assert.doesNotMatch(okRes.stdout, /HIJACKED_LS/);
      assert.match(okRes.stdout, /seatbelt-mounted-bin/);
      assert.equal(readFileSync(join(rwDir, 'out.txt'), 'utf-8').trim(), 'ok-rw');
      assert.equal(readFileSync(join(deepRw, 'deep.txt'), 'utf-8').trim(), 'ok-deep');

      const roNestedWrite = await runSandboxedBotCommand(
        { botId: bot.id, cwd: nestedRo, command: 'echo bad > fail.txt' },
        { forceReal: true }
      );
      assert.equal(roNestedWrite.ok, false);
      assert.equal(existsSync(join(nestedRo, 'fail.txt')), false);

      const unmountedRead = await runSandboxedBotCommand(
        { botId: bot.id, command: `cat "${join(unmountedDir, 'secret.txt')}"` },
        { forceReal: true }
      );
      assert.equal(unmountedRead.ok, false);
      assert.doesNotMatch(unmountedRead.stdout, /SEATBELT_UNMOUNTED_SECRET/);

      // Seatbelt blocks writing .git/hooks or .envrc inside rw mount and blocks unlinking/replacing the mount root itself
      mkdirSync(join(rwDir, '.git', 'hooks'), { recursive: true });
      const gitHookWrite = await runSandboxedBotCommand(
        { botId: bot.id, cwd: rwDir, command: 'echo "pwn" > .git/hooks/pre-commit' },
        { forceReal: true }
      );
      assert.equal(gitHookWrite.ok, false);
      assert.equal(existsSync(join(rwDir, '.git', 'hooks', 'pre-commit')), false);

      const envrcWrite = await runSandboxedBotCommand(
        { botId: bot.id, cwd: rwDir, command: 'echo "pwn" > .envrc' },
        { forceReal: true }
      );
      assert.equal(envrcWrite.ok, false);
      assert.equal(existsSync(join(rwDir, '.envrc')), false);

      const emptyRw = mkdtempSync(join(base, 'empty-rw-'));
      configureBotComputer(bot.id, { mountedDirs: [{ path: emptyRw, access: 'rw' }] });
      const unlinkRootAttempt = await runSandboxedBotCommand(
        { botId: bot.id, command: `rmdir "${emptyRw}" && ln -s "${unmountedDir}" "${emptyRw}"` },
        { forceReal: true }
      );
      assert.equal(unlinkRootAttempt.ok, false);
      assert.equal(existsSync(emptyRw), true);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  }
);
