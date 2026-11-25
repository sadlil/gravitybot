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
  assert.match(sbplNet, /\(allow network-outbound\)/);
  assert.match(sbplNet, /\(deny network-outbound \(remote ip "localhost:\*"\)\)/);
  assert.match(sbplNet, /\(deny network-inbound\)/);

  const bwrapArgs = buildLinuxBwrapArgs({
    command: 'ls -la',
    botRoot: '/tmp/bot-a',
    sharedRoot: '/tmp/shared',
    sandboxTmpDir: '/tmp/bot-a/.tmp',
    cwd: '/tmp/bot-a',
    allowNetwork: false,
    existingSystemPaths: ['/usr', '/bin', '/etc']
  });
  assert.ok(bwrapArgs.includes('--unshare-net'));
  assert.ok(bwrapArgs.includes('--unshare-pid'));
  assert.ok(bwrapArgs.includes('--ro-bind'));
  assert.ok(bwrapArgs.includes('--cap-drop'));
  assert.ok(bwrapArgs.includes('/tmp/bot-a/browser-profile'), 'Linux bwrap unconditionally masks browser-profile');
  assert.equal(bwrapArgs.at(-1), 'ls -la');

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
});

