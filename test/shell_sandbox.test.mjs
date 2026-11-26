import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { setupTestEnv } from './helpers.mjs';

const env = setupTestEnv('gb-shell-sandbox-');
test.after(() => env.cleanup());

const { upsertBot, getBotComputerDir, getSharedComputerDir, loadState, configureBotComputer } = await import('../src/store/index.mjs');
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
    allowNetwork: true
  });
  assert.match(sbplNet, /\(allow network-outbound \(remote ip\)\)/);
  assert.match(sbplNet, /\(allow network-outbound \(literal "\/private\/var\/run\/mDNSResponder"\)\)/);
  assert.match(sbplNet, /\(deny network-bind\)/);
  assert.match(sbplNet, /\(deny network-outbound \(remote ip "localhost:\*"\)\)/);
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
    backendInfo: { platform: 'win32', backend: 'windows-restricted', binary: 'powershell.exe', enforcedOsBoundary: false }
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
          backendInfo: { platform: 'win32', backend: 'windows-restricted', binary: 'powershell.exe', enforcedOsBoundary: false }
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
        command: 'echo "hello-sandbox" > outputs/hello.txt && echo "shared-note" > "$GRAVITYBOT_SHARED_DRIVE/note.txt" && cat outputs/hello.txt'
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

    // 6. allowNetwork: true compiles cleanly in real Seatbelt, blocks loopback TCP, blocks arbitrary Unix sockets, blocks listening, and allows DNS
    const netCheck = await runSandboxedBotCommand(
      {
        botId: botA.id,
        allowNetwork: true,
        command: `${JSON.stringify(process.execPath)} -e "const net=require('net'); const s=net.connect(9,'127.0.0.1'); s.on('error',(e)=>{console.log('LOOPBACK_ERR:'+e.code); const u=net.connect('/var/run/syslog'); u.on('error',(e2)=>{console.log('UNIX_ERR:'+e2.code); const srv=net.createServer(); srv.on('error',(e3)=>{console.log('BIND_ERR:'+e3.code); process.exit(0);}); srv.listen(0,'127.0.0.1');});});"`
      },
      { forceReal: true }
    );
    assert.equal(netCheck.ok, true, `Expected allowNetwork Seatbelt profile to execute cleanly, stderr: ${netCheck.stderr}`);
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
});

