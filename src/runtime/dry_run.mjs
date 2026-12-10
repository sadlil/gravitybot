// Isolated dry-run simulator used for automated tests and local Studio preview.

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  addBotMemory,
  createTakeoverCard,
  ensureBotComputerDirs,
  findBot,
  findThread,
  loadState,
  mutateState,
  recordBotComputerTelemetry,
  recordConfigReceipt,
  shortId,
  STUDIO_PROJECT_NAME,
  upsertBot,
  upsertCustomRule
} from '../store/index.mjs';
import { createApprovalCard, evaluateToolCall } from '../approvals/index.mjs';
import { upsertRoutine } from '../routines/service.mjs';

function inferSimulatedToolCall(prompt, bot = null) {
  const p = String(prompt || '');
  const useSandboxShell = (bot?.computer?.mode || 'workspace') === 'workspace';
  const makeShellCall = (cmd) =>
    useSandboxShell
      ? { name: 'bot_computer_exec', args: { botId: bot?.id || '', command: cmd } }
      : { name: 'run_command', args: { CommandLine: cmd } };
  if (/\bgit\s+push\s+--force\b/i.test(p)) return makeShellCall('git push --force origin main');
  if (/\bgit\s+push\b/i.test(p)) return makeShellCall('git push origin main');
  if (/\brm\s+-rf\b/i.test(p)) return makeShellCall('rm -rf ./dist');
  if (/\b(deploy|publish)\b/i.test(p)) return makeShellCall('npm run deploy -- --env=production');
  if (/\b(send\s+an?\s+email|email\s+\w+)\b/i.test(p)) {
    return { name: 'send_email', args: { to: 'team@example.com', subject: 'Update' } };
  }
  return null;
}

function handleDryRunSelfConfig(bot, prompt) {
  const p = String(prompt || '').trim();

  if (!bot.instructions) {
    const stripped = p
      .replace(/^(?:mostly\s+)?(?:help\s+me\s+with|your\s+job\s+is(?:\s+to)?|focus\s+on)\s+/i, '')
      .replace(/[.!?]+$/, '')
      .trim();
    const rawLabel =
      stripped.length <= 40
        ? stripped
        : stripped
            .split(/[,.;\n]/)[0]
            .slice(0, 40)
            .trim();
    const inferredLabel = rawLabel ? rawLabel[0].toUpperCase() + rawLabel.slice(1) : 'Personal teammate';
    const shortLabel = bot.label ? bot.label : inferredLabel;
    const prevFields = {
      label: bot.label || '',
      instructions: bot.instructions || '',
      onboardingDismissed: Boolean(bot.onboardingDismissed)
    };
    upsertBot({ id: bot.id, label: shortLabel, instructions: `Help the user with: ${p}`, onboardingDismissed: true });
    addBotMemory(bot.id, { category: 'rule', content: `Primary role: ${p}`, pinned: true, source: 'onboarding' });
    recordConfigReceipt({
      botId: bot.id,
      kind: 'profile',
      summary: `Configured instructions for ${bot.name}`,
      undoAction: { type: 'restore_bot_fields', fields: prevFields }
    });
    return {
      step: { id: shortId('st'), kind: 'memory', label: `Saved role: ${shortLabel}`, detail: 'Configured from chat' },
      reply: `Got it — I'll focus on **${inferredLabel}**.\n\nSend me your first task whenever you're ready, or let me know which actions should always ask for your OK first.`
    };
  }

  if (/what do you remember/i.test(p)) {
    const fresh = findBot(loadState(), bot.id);
    const items = (fresh?.memories || []).map((m) => `- ${m.content}`);
    return {
      step: { id: shortId('st'), kind: 'memory', label: 'Checked saved memory', detail: `${items.length} items` },
      reply: items.length
        ? `Here's what I remember:\n\n${items.join('\n')}`
        : "I haven't saved any memories yet — tell me anything you want me to keep in mind."
    };
  }

  if (/\b(every\s+(weekday|morning|day|monday|friday|hour)|set up a routine|schedule\s+)/i.test(p)) {
    const cron = /monday/i.test(p)
      ? '0 9 * * 1'
      : /friday/i.test(p)
        ? '0 16 * * 5'
        : /hour/i.test(p)
          ? '0 * * * *'
          : '0 9 * * 1-5';
    const { result: rt } = upsertRoutine({
      name: p.slice(0, 42),
      botId: bot.id,
      prompt: p,
      triggerType: 'cron',
      cronExpression: cron,
      enabled: true
    });
    recordConfigReceipt({
      botId: bot.id,
      kind: 'routine',
      routineId: rt.id,
      summary: `Scheduled routine "${rt.name}"`,
      detail: cron,
      undoAction: { type: 'delete_routine', routineId: rt.id }
    });
    return {
      step: { id: shortId('st'), kind: 'tool', label: `Scheduled "${rt.name}"`, detail: cron },
      reply: `Done — I scheduled that routine for you. Open my workspace panel anytime to pause, test, or review its history.`
    };
  }

  const askRule = /\balways ask(?:\s+me)?\s+before\s+(.+)/i.exec(p);
  if (askRule) {
    const what = askRule[1].replace(/[.!?]+$/, '').trim();
    const { result: rule } = upsertCustomRule({
      description: what,
      pattern: what,
      action: 'ask',
      botId: bot.id,
      source: 'chat'
    });
    addBotMemory(bot.id, { category: 'rule', content: `Always ask before: ${what}`, pinned: true, source: 'chat' });
    recordConfigReceipt({
      botId: bot.id,
      kind: 'rule',
      summary: `Added rule: Ask first before "${what}"`,
      undoAction: { type: 'delete_rule', ruleId: rule.id }
    });
    return {
      step: { id: shortId('st'), kind: 'memory', label: `Added rule: ask before "${what}"`, detail: 'Auto-review' },
      reply: `Saved — I'll always pause and ask for your OK before **${what}**.`
    };
  }

  return null;
}

export function scheduleDryRunTurn({
  conversationId,
  turnId,
  bot,
  prompt,
  group,
  senderBot,
  routineName,
  background,
  onComplete
}) {
  const fast = /^(1|true)$/i.test(String(process.env.GRAVITYBOT_DRY_RUN_FAST || ''));
  const stepMs = fast ? 30 : 200;

  const pushStep = (step) => {
    mutateState((s) => {
      const b = s.conversationBindings[conversationId];
      const t = b?.turns?.find((x) => x.id === turnId);
      if (!t || t.status !== 'running') return;
      const thread = findThread(s, t.targetThreadId)?.thread;
      const actMsg = thread?.messages.find((m) => m.id === t.activityMsgId);
      if (actMsg?.activity) actMsg.activity.steps = [...(actMsg.activity.steps || []), step];
      const liveBot = findBot(s, bot.id);
      if (liveBot && liveBot.status !== 'waiting') liveBot.statusText = step.label;
    });
  };

  setTimeout(() => {
    const freshBot = findBot(loadState(), bot.id) || bot;
    const selfCfg = !routineName && !senderBot && !group ? handleDryRunSelfConfig(freshBot, prompt) : null;
    if (selfCfg) {
      pushStep(selfCfg.step);
      setTimeout(() => onComplete({ conversationId, turnId, replyText: selfCfg.reply }), stepMs).unref?.();
      return;
    }

    pushStep({ id: shortId('st'), kind: 'search', label: 'Checked workspace & memory', detail: STUDIO_PROJECT_NAME });

    setTimeout(() => {
      const freshState = loadState();
      const curBot = findBot(freshState, bot.id) || bot;
      const riskyTool = inferSimulatedToolCall(prompt, curBot);
      if (riskyTool) {
        const curBinding = freshState.conversationBindings?.[conversationId] || null;
        const verdict = evaluateToolCall({ state: freshState, bot: curBot, toolCall: riskyTool, binding: curBinding });

        if (verdict.verdict === 'deny') {
          pushStep({ id: shortId('st'), kind: 'error', label: 'Stopped by boundary', detail: verdict.reason });
          onComplete({ conversationId, turnId, replyText: `I stopped before doing that: ${verdict.reason}` });
          return;
        }
        if (verdict.verdict === 'ask') {
          pushStep({
            id: shortId('st'),
            kind: 'command',
            label: `Waiting for OK: ${verdict.title}`,
            detail: verdict.target
          });
          const { result: approval } = createApprovalCard({
            botId: curBot.id,
            threadId: group?.id || curBot.id,
            conversationId,
            toolName: verdict.toolName,
            title: verdict.title,
            target: verdict.target,
            warnings: verdict.warnings,
            reason: verdict.reason,
            ruleId: verdict.ruleId,
            canAlwaysAllow: verdict.canAlwaysAllow,
            suggestedPattern: verdict.suggestedPattern,
            background
          });
          const poll = setInterval(
            () => {
              const cur = loadState().approvals.find((a) => a.id === approval.id);
              if (!cur || cur.status !== 'pending') {
                clearInterval(poll);
                const approved = cur?.status === 'allowed';
                pushStep({
                  id: shortId('st'),
                  kind: approved ? 'command' : 'note',
                  label: approved ? `Completed: ${verdict.title}` : `Skipped (${cur?.status || 'denied'})`,
                  detail: verdict.target
                });
                onComplete({
                  conversationId,
                  turnId,
                  replyText: approved
                    ? `Done — approved and completed **${verdict.title.toLowerCase()}**.`
                    : `Got it — I skipped that and didn't change anything.`
                });
              }
            },
            fast ? 35 : 160
          );
          poll.unref?.();
          return;
        }
      }

      const signInDry = /\[DRY_SIGNIN_NEEDED:\s*([^\]]+)\]/i.exec(String(prompt || ''));
      if (signInDry && freshBot.computer?.mode !== 'off') {
        const targetOrigin = signInDry[1].trim();
        const { botRoot } = ensureBotComputerDirs(freshBot.id);
        const shotPath = join(botRoot, 'outputs', `signin-${Date.now()}.svg`);
        writeFileSync(
          shotPath,
          `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450"><rect width="800" height="450" fill="#0f172a"/><text x="400" y="225" text-anchor="middle" fill="#f8fafc" font-family="system-ui" font-size="18">Sign in required: ${targetOrigin.replace(/[<>&"]/g, '')}</text></svg>`,
          'utf-8'
        );
        recordBotComputerTelemetry(freshBot.id, {
          conversationId,
          currentUrl: targetOrigin,
          screenshotPath: shotPath,
          visitedOrigins: [targetOrigin],
          blockedOrigins: [targetOrigin]
        });
        onComplete({
          conversationId,
          turnId,
          replyText: `I reached **${targetOrigin}**, which needs you to sign in directly in the browser tab. Click **Continue** once you're signed in.`
        });
        createTakeoverCard({
          botId: freshBot.id,
          threadId: group?.id || freshBot.id,
          conversationId,
          kind: 'signin',
          origin: targetOrigin,
          url: targetOrigin,
          screenshotPath: shotPath
        });
        return;
      }

      const needsInputDry = /\[DRY_NEEDS_INPUT:\s*([^\]]+)\]/i.exec(String(prompt || ''));
      const replyText = routineName
        ? /\[DRY_NOTHING_NEW\]/i.test(String(prompt || ''))
          ? 'NOTHING NEW'
          : needsInputDry
            ? `NEEDS INPUT: ${needsInputDry[1].trim()}`
            : `### ${routineName}\n\nChecked everything — no blockers found.`
        : senderBot
          ? `Thanks ${senderBot.name} — looked into "${String(prompt).slice(0, 70)}". Here's the summary.`
          : `Done on **"${String(prompt).slice(0, 80)}"**.\n\n- Reviewed the workspace and saved notes.\n- Reference: https://antigravity.google/docs`;

      const libItems = [];
      if (/\b(write|create|draft|report|summary|file)\b/i.test(prompt)) {
        const fname = `${bot.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-notes.md`;
        pushStep({ id: shortId('st'), kind: 'file', label: `Created ${fname}`, detail: fname });
        libItems.push({ kind: 'file', title: fname, path: fname, conversationId });
      }
      onComplete({ conversationId, turnId, replyText, libraryItems: libItems });
    }, stepMs).unref?.();
  }, stepMs).unref?.();
}
