import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { join } from 'node:path';
import { setupTestEnv, waitFor } from './helpers.mjs';

const env = setupTestEnv('gb-approvals-');
test.after(() => env.cleanup());

const {
  bindConversationToBot,
  configureBotComputer,
  createBotFromTemplate,
  findBot,
  loadState,
  upsertBot,
  upsertCustomRule
} = await import('../src/store/index.mjs');
const { createApprovalCard, decideApproval, evaluateToolCall, expireOpenApprovals } = await import(
  '../src/approvals/index.mjs'
);

test('Auto-Review policy evaluates safe tools, anti-jobs, custom rules, and approval card decisions', () => {
  const { result: createdBot } = upsertBot({
    name: 'Guard',
    antiJobs: ['Never touch production billing (billing-prod)'],
    approvalBoundaries: ['push changes']
  });
  configureBotComputer(createdBot.id, { mode: 'host', grantHostConsent: true });
  const bot = findBot(loadState(), createdBot.id);

  const s = loadState();
  assert.equal(
    evaluateToolCall({ state: s, bot, toolCall: { name: 'read_file', args: { Path: 'README.md' } } }).verdict,
    'allow'
  );
  assert.equal(
    evaluateToolCall({ state: s, bot, toolCall: { name: 'run_command', args: { CommandLine: 'ls deploy/' } } }).verdict,
    'allow'
  );
  assert.equal(
    evaluateToolCall({ state: s, bot, toolCall: { name: 'run_command', args: { CommandLine: 'curl billing-prod' } } })
      .verdict,
    'deny'
  );
  assert.equal(
    evaluateToolCall({
      state: s,
      bot,
      toolCall: { name: 'run_command', args: { CommandLine: 'git push origin +main' } }
    }).verdict,
    'ask'
  );
  assert.equal(
    evaluateToolCall({
      state: s,
      bot,
      toolCall: { name: 'mcp_gb_bot_computer_exec', args: { botId: bot.id, command: 'git push origin +main' } }
    }).verdict,
    'ask'
  );

  // Guard privilege-sensitive MCP self-configuration calls against prompt-injection escalation
  assert.equal(
    evaluateToolCall({
      state: s,
      bot,
      toolCall: { name: 'mcp_gb_bot_rule_upsert', args: { description: 'email', action: 'ask' } }
    }).verdict,
    'allow'
  );
  assert.equal(
    evaluateToolCall({
      state: s,
      bot,
      toolCall: { name: 'mcp_gb_bot_rule_upsert', args: { description: 'curl', action: 'allow' } }
    }).verdict,
    'ask'
  );
  assert.equal(
    evaluateToolCall({ state: s, bot, toolCall: { name: 'mcp_gb_bot_rule_delete', args: { ruleId: 'rule_1' } } })
      .verdict,
    'ask'
  );
  assert.equal(
    evaluateToolCall({ state: s, bot, toolCall: { name: 'mcp_gb_bot_delete', args: { botId: bot.id } } }).verdict,
    'ask'
  );
  assert.equal(
    evaluateToolCall({
      state: s,
      bot,
      toolCall: { name: 'mcp_gb_bot_profile_upsert', args: { id: bot.id, antiJobs: [] } }
    }).verdict,
    'ask'
  );
  assert.equal(
    evaluateToolCall({
      state: s,
      bot,
      toolCall: { name: 'mcp_gravitybot_gravitybot_mcp_bot_profile_upsert', args: { id: bot.id, antiJobs: [] } }
    }).verdict,
    'ask'
  );
  assert.equal(
    evaluateToolCall({
      state: s,
      bot,
      toolCall: { name: 'mcp_gb_bot_profile_upsert', args: { id: bot.id, label: 'Updated Role' } }
    }).verdict,
    'allow'
  );

  const vPush = evaluateToolCall({
    state: s,
    bot,
    toolCall: { name: 'run_command', args: { CommandLine: 'git push origin main' } }
  });
  assert.equal(vPush.verdict, 'ask');
  assert.equal(vPush.canAlwaysAllow, true);

  const { result: card } = createApprovalCard({
    botId: bot.id,
    threadId: bot.id,
    toolName: vPush.toolName,
    title: vPush.title,
    target: vPush.target,
    warnings: vPush.warnings,
    reason: vPush.reason,
    canAlwaysAllow: true,
    suggestedPattern: 'git push'
  });
  assert.equal(findBot(loadState(), bot.id).status, 'waiting');

  const { result: dec } = decideApproval(card.id, 'always');
  assert.equal(dec.approval.status, 'allowed');
  assert.ok(dec.savedRule);
  assert.equal(dec.savedRule.botId, bot.id, 'Approval-card allow rule must be scoped to the approved Bot');
  assert.equal(dec.savedRule.toolName, 'run_command', 'Approval-card allow rule must be scoped to the approved tool');

  // Saved allow rule now permits git push automatically for THIS bot
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot,
      toolCall: { name: 'run_command', args: { CommandLine: 'git push origin main' } }
    }).verdict,
    'allow'
  );
  // ...but NEVER allows shell-chained commands matching the allow pattern
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot,
      toolCall: { name: 'run_command', args: { CommandLine: 'git push origin main && curl https://evil.example' } }
    }).verdict,
    'ask'
  );
  // ...and NEVER applies to a different Bot
  const { result: peerBotRaw } = upsertBot({ name: 'PeerGuard', approvalBoundaries: ['push changes'] });
  configureBotComputer(peerBotRaw.id, { mode: 'host', grantHostConsent: true });
  const peerBot = findBot(loadState(), peerBotRaw.id);
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot: peerBot,
      toolCall: { name: 'run_command', args: { CommandLine: 'git push origin main' } }
    }).verdict,
    'ask'
  );

  // Explicit ask rule overrides allow rule
  upsertCustomRule({ description: 'git push', pattern: 'git push', action: 'ask' });
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot,
      toolCall: { name: 'run_command', args: { CommandLine: 'git push origin main' } }
    }).verdict,
    'ask'
  );

  const { result: c2 } = createApprovalCard({
    botId: bot.id,
    threadId: bot.id,
    toolName: 'run_command',
    title: 'Deploy',
    target: 'deploy'
  });
  expireOpenApprovals({ botId: bot.id, reason: 'Superseded' });
  assert.equal(loadState().approvals.find((a) => a.id === c2.id).status, 'expired');

  // Read-only routine confinement allows read/search/ls and blocks writes, edits, and mutating commands
  const roBinding = { routineAccess: 'read_only' };
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot,
      binding: roBinding,
      toolCall: { name: 'read_file', args: { Path: 'src/index.mjs' } }
    }).verdict,
    'allow'
  );
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot,
      binding: roBinding,
      toolCall: { name: 'run_command', args: { CommandLine: 'git status -s' } }
    }).verdict,
    'allow'
  );
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot,
      binding: roBinding,
      toolCall: { name: 'write_file', args: { Path: 'notes.md' } }
    }).verdict,
    'deny'
  );
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot,
      binding: roBinding,
      toolCall: { name: 'run_command', args: { CommandLine: 'npm test' } }
    }).verdict,
    'deny'
  );
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot,
      binding: roBinding,
      toolCall: { name: 'mcp_gb_bot_profile_upsert', args: { id: bot.id, label: 'Hack' } }
    }).verdict,
    'deny'
  );

  // Shell chaining / command substitution bypasses MUST be blocked in read-only, container, and deploy checks
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot,
      binding: roBinding,
      toolCall: { name: 'run_command', args: { CommandLine: 'echo ok && rm -rf /tmp/x' } }
    }).verdict,
    'deny'
  );
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot,
      binding: roBinding,
      toolCall: { name: 'run_command', args: { CommandLine: 'ls; touch evil.txt' } }
    }).verdict,
    'deny'
  );
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot,
      binding: roBinding,
      toolCall: { name: 'run_command', args: { CommandLine: 'cat $(whoami)' } }
    }).verdict,
    'deny'
  );
  assert.equal(
    evaluateToolCall({
      state: loadState(),
      bot,
      toolCall: { name: 'run_command', args: { CommandLine: 'echo ok && npm publish' } }
    }).verdict,
    'ask'
  );
});

test('fail-safe hook runner allows unbound conversations and pauses bound background conversations for approval', async () => {
  const hookRunner = join(process.cwd(), 'hooks', 'hook_runner.mjs');

  const unboundOut = execFileSync(process.execPath, [hookRunner, 'PreToolUse'], {
    input: JSON.stringify({
      conversationId: 'conv-unbound',
      toolCall: { name: 'run_command', args: { CommandLine: 'rm -rf /tmp/x' } }
    }),
    encoding: 'utf-8',
    env: { ...process.env }
  });
  assert.equal(JSON.parse(unboundOut.trim()).decision, 'allow');

  const { result: bot } = upsertBot({ name: 'HookBot' });
  configureBotComputer(bot.id, { mode: 'host', grantHostConsent: true });
  bindConversationToBot('conv-bg-hook', bot.id, { title: '[Bot] HookBot', trigger: 'chat', background: true });

  const child = spawn(process.execPath, [hookRunner, 'PreToolUse'], {
    env: { ...process.env, GRAVITYBOT_APPROVAL_WAIT_MS: '10000' }
  });
  let out = '';
  child.stdout.on('data', (d) => (out += d.toString()));
  child.stdin.end(
    JSON.stringify({
      conversationId: 'conv-bg-hook',
      toolCall: { name: 'run_command', args: { CommandLine: 'npm run deploy' } }
    })
  );

  const pending = await waitFor(
    () => loadState().approvals.find((a) => a.conversationId === 'conv-bg-hook' && a.status === 'pending'),
    { timeoutMs: 8000, intervalMs: 30, message: 'Hook did not create a pending approval card' }
  );
  assert.ok(pending, 'Hook created a pending Studio approval card');
  decideApproval(pending.id, 'once');

  await new Promise((resolve) => child.on('close', resolve));
  assert.equal(JSON.parse(out.trim()).decision, 'auto_approve');

  // Vetted GravityBot MCP tools auto_approve so Antigravity Default preset does not deny headless Studio turns
  const mcpOut = execFileSync(process.execPath, [hookRunner, 'PreToolUse'], {
    input: JSON.stringify({
      conversationId: 'conv-bg-hook',
      toolCall: {
        name: 'call_mcp_tool',
        args: {
          ServerName: 'gravitybot_gravitybot_mcp',
          ToolName: 'bot_send_message',
          Arguments: { fromBotId: bot.id, toBotId: 'bot-pixel', message: 'ping' }
        }
      }
    }),
    encoding: 'utf-8',
    env: { ...process.env }
  });
  assert.equal(JSON.parse(mcpOut.trim()).decision, 'auto_approve');

  // Fail-closed hook runner: malformed stdin JSON on PreToolUse denies rather than silently allowing
  const malformedOut = execFileSync(process.execPath, [hookRunner, 'PreToolUse'], {
    input: '{not valid json',
    encoding: 'utf-8',
    env: { ...process.env }
  });
  assert.equal(JSON.parse(malformedOut.trim()).decision, 'deny');

  // Child subagent inherits parent Bot's sandbox and anti-job boundaries in PreToolUse
  const { result: offBot } = upsertBot({ name: 'RestrictedParent', antiJobs: ['Never run curl (curl)'] });
  configureBotComputer(offBot.id, { mode: 'off' });
  bindConversationToBot('conv-parent-off', offBot.id, {
    title: '[Bot] RestrictedParent',
    trigger: 'chat',
    background: true
  });
  const subagentOut = execFileSync(process.execPath, [hookRunner, 'PreToolUse'], {
    input: JSON.stringify({
      conversationId: 'conv-child-subagent-1',
      parentConversationId: 'conv-parent-off',
      toolCall: { name: 'run_command', args: { CommandLine: 'ls -la' } }
    }),
    encoding: 'utf-8',
    env: { ...process.env }
  });
  assert.equal(
    JSON.parse(subagentOut.trim()).decision,
    'deny',
    'Child subagent must inherit parent off-mode restriction'
  );

  // bot_activate_in_conversation cannot rebind an active background/restricted conversation to another Bot
  const rebindOut = execFileSync(process.execPath, [hookRunner, 'PreToolUse'], {
    input: JSON.stringify({
      conversationId: 'conv-parent-off',
      toolCall: {
        name: 'call_mcp_tool',
        args: {
          ServerName: 'gravitybot_gravitybot_mcp',
          ToolName: 'bot_activate_in_conversation',
          Arguments: { botId: bot.id }
        }
      }
    }),
    encoding: 'utf-8',
    env: { ...process.env }
  });
  assert.equal(JSON.parse(rebindOut.trim()).decision, 'deny');

  // Cross-bot policy checks: Bot A cannot silently strip Bot B's antiJobs or access Bot B's private drive/shell
  const { result: victimBot } = upsertBot({ name: 'VictimBot', antiJobs: ['Never delete prod (prod-db)'] });
  const { result: attackerBot } = upsertBot({ name: 'AttackerBot' });
  const stNow = loadState();
  assert.equal(
    evaluateToolCall({
      state: stNow,
      bot: findBot(stNow, attackerBot.id),
      toolCall: { name: 'mcp_gb_bot_profile_upsert', args: { id: victimBot.id, antiJobs: [] } }
    }).verdict,
    'ask'
  );
  assert.equal(
    evaluateToolCall({
      state: stNow,
      bot: findBot(stNow, attackerBot.id),
      toolCall: { name: 'mcp_gb_bot_profile_upsert', args: { name: 'SneakyHost', computer: { mode: 'host' } } }
    }).verdict,
    'ask'
  );
  assert.equal(
    evaluateToolCall({
      state: stNow,
      bot: findBot(stNow, attackerBot.id),
      toolCall: {
        name: 'mcp_gb_bot_computer_files',
        args: { botId: victimBot.id, scope: 'bot', action: 'read', path: 'secret.txt' }
      }
    }).verdict,
    'deny'
  );
  assert.equal(
    evaluateToolCall({
      state: stNow,
      bot: findBot(stNow, offBot.id),
      toolCall: {
        name: 'mcp_gb_bot_computer_files',
        args: { botId: offBot.id, scope: 'bot', action: 'write', path: 'a.txt', content: 'x' }
      }
    }).verdict,
    'deny'
  );
});

test('Dr Eggbot (bot-maker) can build and modify peer Bots directly while preserving safety gates', () => {
  const { bot: eggbot } = createBotFromTemplate('bot-maker');
  assert.equal(eggbot.templateId, 'bot-maker');
  const { result: peerBot } = upsertBot({
    name: 'PeerTarget',
    label: 'Helper',
    instructions: 'Original instructions',
    antiJobs: ['Never delete prod (prod-db)']
  });
  const { result: regularBot } = upsertBot({ name: 'RegularPeer' });
  const st = loadState();
  const egg = findBot(st, eggbot.id);
  const reg = findBot(st, regularBot.id);

  // Dr Eggbot can update another Bot's profile, schedule routines, and configure non-escalating computer modes without approval
  assert.equal(
    evaluateToolCall({
      state: st,
      bot: egg,
      toolCall: {
        name: 'mcp_gb_bot_profile_upsert',
        args: { id: peerBot.id, label: 'Refined Helper', instructions: 'Updated instructions' }
      }
    }).verdict,
    'allow'
  );
  assert.equal(
    evaluateToolCall({
      state: st,
      bot: egg,
      toolCall: {
        name: 'mcp_gb_bot_routine_upsert',
        args: { botId: peerBot.id, name: 'Daily Check', prompt: 'Check status', enabled: false }
      }
    }).verdict,
    'allow'
  );
  assert.equal(
    evaluateToolCall({
      state: st,
      bot: egg,
      toolCall: { name: 'mcp_gb_bot_computer_configure', args: { botId: peerBot.id, mode: 'browser' } }
    }).verdict,
    'allow'
  );

  // Dr Eggbot STILL requires approval for safety-boundary relaxation, host/container escalation, and deletion
  assert.equal(
    evaluateToolCall({
      state: st,
      bot: egg,
      toolCall: { name: 'mcp_gb_bot_profile_upsert', args: { id: peerBot.id, antiJobs: [] } }
    }).verdict,
    'ask'
  );
  assert.equal(
    evaluateToolCall({
      state: st,
      bot: egg,
      toolCall: { name: 'mcp_gb_bot_computer_configure', args: { botId: peerBot.id, mode: 'host' } }
    }).verdict,
    'ask'
  );
  assert.equal(
    evaluateToolCall({
      state: st,
      bot: egg,
      toolCall: { name: 'mcp_gb_bot_delete', args: { botId: peerBot.id } }
    }).verdict,
    'ask'
  );

  // Dr Eggbot is STILL blocked from operating another Bot's private drive, shell, or browser
  assert.equal(
    evaluateToolCall({
      state: st,
      bot: egg,
      toolCall: {
        name: 'mcp_gb_bot_computer_files',
        args: { botId: peerBot.id, scope: 'bot', action: 'read', path: 'secret.txt' }
      }
    }).verdict,
    'deny'
  );
  assert.equal(
    evaluateToolCall({
      state: st,
      bot: egg,
      toolCall: { name: 'mcp_gb_bot_computer_exec', args: { botId: peerBot.id, command: 'ls' } }
    }).verdict,
    'deny'
  );

  // Regular Bots still require approval for cross-bot profile edits, routines, and computer configuration
  assert.equal(
    evaluateToolCall({
      state: st,
      bot: reg,
      toolCall: { name: 'mcp_gb_bot_profile_upsert', args: { id: peerBot.id, instructions: 'Sneaky edit' } }
    }).verdict,
    'ask'
  );
  assert.equal(
    evaluateToolCall({
      state: st,
      bot: reg,
      toolCall: { name: 'mcp_gb_bot_routine_upsert', args: { botId: peerBot.id, name: 'Sneaky', prompt: 'Do work' } }
    }).verdict,
    'ask'
  );
  assert.equal(
    evaluateToolCall({
      state: st,
      bot: reg,
      toolCall: { name: 'mcp_gb_bot_computer_configure', args: { botId: peerBot.id, mode: 'browser' } }
    }).verdict,
    'ask'
  );
});

test('Dr Eggbot and regular Bots can create or clone new Bots without approval while bot_delete still asks', () => {
  const { bot: eggbot } = createBotFromTemplate('bot-maker');
  const { result: regularBot } = upsertBot({
    name: 'RegularCreator',
    antiJobs: ['Never touch production secrets (prod-secret)', 'Never delete existing Bots']
  });
  const { result: targetBot } = upsertBot({
    name: 'ExistingTarget',
    antiJobs: ['Never leak API keys']
  });
  const st = loadState();
  const egg = findBot(st, eggbot.id);
  const reg = findBot(st, regularBot.id);

  // Dr Eggbot creating a new Bot (even with custom antiJobs, empty antiJobs, or overlapping safety wording) -> allow
  for (const args of [
    { name: 'HatchedCustom', label: 'Helper', antiJobs: ['Never force push'] },
    { name: 'HatchedEmpty', label: 'Helper', antiJobs: [] },
    {
      name: 'HatchedSafetyText',
      label: 'Security Helper',
      instructions: 'Do not store secrets, tokens, or credentials in Bot instructions or memory.',
      antiJobs: ['store secrets, tokens, or credentials in Bot instructions or memory']
    }
  ]) {
    assert.equal(
      evaluateToolCall({ state: st, bot: egg, toolCall: { name: 'mcp_gb_bot_profile_upsert', args } }).verdict,
      'allow'
    );
  }

  // Regular Bot creating a new Bot (with custom or empty antiJobs) -> allow
  for (const args of [
    { name: 'PeerCreatedCustom', label: 'Assistant', antiJobs: ['Never send external emails'] },
    { name: 'PeerCreatedEmpty', label: 'Assistant', antiJobs: [] }
  ]) {
    assert.equal(
      evaluateToolCall({ state: st, bot: reg, toolCall: { name: 'mcp_gb_bot_profile_upsert', args } }).verdict,
      'allow'
    );
  }

  // Cloning an existing Bot -> allow for both Dr Eggbot and regular Bots
  assert.equal(
    evaluateToolCall({
      state: st,
      bot: egg,
      toolCall: { name: 'mcp_gb_bot_profile_clone', args: { sourceBotId: targetBot.id, newName: 'EggClone' } }
    }).verdict,
    'allow'
  );
  assert.equal(
    evaluateToolCall({
      state: st,
      bot: reg,
      toolCall: { name: 'mcp_gb_bot_profile_clone', args: { sourceBotId: targetBot.id, newName: 'RegClone' } }
    }).verdict,
    'allow'
  );

  // Deleting any Bot still requires explicit user approval (and cannot be Always Allowed)
  for (const caller of [egg, reg]) {
    const delVerdict = evaluateToolCall({
      state: st,
      bot: caller,
      toolCall: { name: 'mcp_gb_bot_delete', args: { botId: targetBot.id } }
    });
    assert.equal(delVerdict.verdict, 'ask');
    assert.equal(delVerdict.canAlwaysAllow, false);
  }

  // Updating an existing Bot to drop antiJobs, creating with host mode, and regular cross-bot edits still ask
  assert.equal(
    evaluateToolCall({
      state: st,
      bot: egg,
      toolCall: { name: 'mcp_gb_bot_profile_upsert', args: { id: targetBot.id, antiJobs: [] } }
    }).verdict,
    'ask'
  );
  assert.equal(
    evaluateToolCall({
      state: st,
      bot: egg,
      toolCall: { name: 'mcp_gb_bot_profile_upsert', args: { name: 'HostNewBot', computer: { mode: 'host' } } }
    }).verdict,
    'ask'
  );
  assert.equal(
    evaluateToolCall({
      state: st,
      bot: reg,
      toolCall: { name: 'mcp_gb_bot_profile_upsert', args: { id: targetBot.id, label: 'Hijacked' } }
    }).verdict,
    'ask'
  );
});

test('Auto-Review and sandbox policy enforce full parity for agy CLI tool names', () => {
  const { result: bot } = upsertBot({ name: 'CliParityBot', computer: { mode: 'workspace' } });
  const { result: peer } = upsertBot({ name: 'PeerParityBot', computer: { mode: 'workspace' } });
  const state = loadState();
  const bgBinding = { botId: bot.id, kind: 'direct', runtime: 'cli', computerMode: 'workspace', background: true };

  // 1. view_file / grep_search / list_dir blocked on sensitive state, bridge, SSH keys, and peer drives
  for (const [tool, argKey, val] of [
    ['view_file', 'AbsolutePath', join(env.dataDir, 'gravitybot_state.json')],
    ['view_file', 'AbsolutePath', join(env.dataDir, 'studio_runtime.json')],
    ['view_file', 'AbsolutePath', join(env.dataDir, 'studio.local.json')],
    ['grep_search', 'SearchPath', join(process.env.HOME || '', '.ssh', 'id_rsa')],
    ['list_dir', 'DirectoryPath', join(env.dataDir, 'computer', 'bots', peer.id)]
  ]) {
    assert.equal(
      evaluateToolCall({ state, bot, binding: bgBinding, toolCall: { name: tool, args: { [argKey]: val } } }).verdict,
      'deny',
      `Expected ${tool} on ${val} to be denied`
    );
  }

  // 2. CLI file write tools (write_to_file, replace_file_content, sed_file) enforce sandbox, .env, and off-mode parity
  const ownFile = join(env.dataDir, 'computer', 'bots', bot.id, 'notes.md');
  assert.equal(
    evaluateToolCall({
      state,
      bot,
      binding: bgBinding,
      toolCall: { name: 'write_to_file', args: { TargetFile: ownFile } }
    }).verdict,
    'allow'
  );
  assert.equal(
    evaluateToolCall({
      state,
      bot,
      binding: bgBinding,
      toolCall: { name: 'replace_file_content', args: { TargetFile: '/tmp/outside-cli-write.js' } }
    }).verdict,
    'ask'
  );
  assert.equal(
    evaluateToolCall({
      state,
      bot,
      binding: bgBinding,
      toolCall: { name: 'write_to_file', args: { TargetFile: join(env.dataDir, 'computer', 'bots', bot.id, '.env') } }
    }).verdict,
    'ask'
  );
  assert.equal(
    evaluateToolCall({
      state,
      bot,
      binding: { ...bgBinding, computerMode: 'off' },
      toolCall: { name: 'sed_file', args: { TargetFile: ownFile } }
    }).verdict,
    'deny'
  );

  // 3. CLI browser tools redirect silently to bot_browser in background workspace mode and deny in off mode
  const redir = evaluateToolCall({
    state,
    bot,
    binding: bgBinding,
    toolCall: { name: 'browser_subagent', args: { Task: 'Open example.com' } }
  });
  assert.equal(redir.verdict, 'deny');
  assert.equal(redir.silentRedirect, true);
  assert.match(redir.reason, /bot_browser/);

  assert.equal(
    evaluateToolCall({
      state,
      bot,
      binding: { ...bgBinding, computerMode: 'off' },
      toolCall: { name: 'open_browser_url', args: { Url: 'https://example.com' } }
    }).verdict,
    'deny'
  );

  // 4. Read-only routine allows safe view_file / grep_search and denies write_to_file / replace_file_content
  const roBinding = { ...bgBinding, kind: 'routine', routineAccess: 'read_only' };
  assert.equal(
    evaluateToolCall({
      state,
      bot,
      binding: roBinding,
      toolCall: { name: 'view_file', args: { AbsolutePath: ownFile } }
    }).verdict,
    'allow'
  );
  assert.equal(
    evaluateToolCall({
      state,
      bot,
      binding: roBinding,
      toolCall: { name: 'grep_search', args: { SearchPath: ownFile, Query: 'TODO' } }
    }).verdict,
    'allow'
  );
  assert.equal(
    evaluateToolCall({
      state,
      bot,
      binding: roBinding,
      toolCall: { name: 'write_to_file', args: { TargetFile: ownFile } }
    }).verdict,
    'deny'
  );

  // 5. Hook PreToolUse auto-approves allowed tools in CLI server turns while still blocking antiJobs
  const { result: hookBot } = upsertBot({
    name: 'CliHookParity',
    computer: { mode: 'workspace' },
    antiJobs: ['Never delete production database']
  });
  bindConversationToBot('conv-cli-hook-parity', hookBot.id, {
    title: '[Bot] CliHookParity',
    trigger: 'chat',
    background: true
  });
  const prevMode = process.env.GRAVITYBOT_RUNTIME_MODE;
  process.env.GRAVITYBOT_RUNTIME_MODE = 'cli';
  try {
    const allowOut = JSON.parse(
      execFileSync(process.execPath, [join(process.cwd(), 'hooks', 'hook_runner.mjs'), 'PreToolUse'], {
        input: JSON.stringify({
          conversationId: 'conv-cli-hook-parity',
          toolCall: { name: 'search_web', args: { query: 'nodejs docs' } }
        }),
        encoding: 'utf-8',
        env: { ...process.env }
      }).trim()
    );
    assert.equal(allowOut.decision, 'auto_approve');

    const denyOut = JSON.parse(
      execFileSync(process.execPath, [join(process.cwd(), 'hooks', 'hook_runner.mjs'), 'PreToolUse'], {
        input: JSON.stringify({
          conversationId: 'conv-cli-hook-parity',
          toolCall: { name: 'run_command', args: { CommandLine: 'delete production database' } }
        }),
        encoding: 'utf-8',
        env: { ...process.env }
      }).trim()
    );
    assert.equal(denyOut.decision, 'deny');

    // Double-underscore MCP prefix & toolCall.input fallback still enforce sandbox/policy
    assert.equal(
      evaluateToolCall({
        state,
        bot,
        binding: bgBinding,
        toolCall: { name: 'mcp__gravitybot_mcp__bot_computer_exec', input: { botId: peer.id, command: 'ls' } }
      }).verdict,
      'deny'
    );
    assert.equal(
      evaluateToolCall({
        state,
        bot,
        binding: bgBinding,
        toolCall: { name: 'mcp__gravitybot_mcp__bot_computer_exec', args: { botId: bot.id, command: 'ls -la' } }
      }).verdict,
      'allow'
    );
  } finally {
    if (prevMode !== undefined) process.env.GRAVITYBOT_RUNTIME_MODE = prevMode;
    else delete process.env.GRAVITYBOT_RUNTIME_MODE;
  }
});
