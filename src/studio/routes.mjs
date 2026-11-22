// Modular Studio HTTP API route definitions.

import {
  clearThread,
  cloneBot,
  deleteBot,
  deleteCustomRule,
  deleteGroup,
  deleteMessage,
  deleteSection,
  markThreadRead,
  pinLibraryItem,
  readStateVersion,
  reorderSections,
  resetBotConversation,
  toggleReaction,
  updateSettings,
  upsertBot,
  upsertCustomRule,
  upsertGroup,
  upsertSection
} from '../store/index.mjs';
import { syncAllBotAgents } from '../runtime/agent_sync.mjs';
import { decideApproval, expireOpenApprovals } from '../approvals/index.mjs';
import { deleteRoutine, rotateWebhookKey, setRoutineEnabled } from '../routines/service.mjs';
import { execAgentApi, handoffBetweenBots, runRoutineNow, sendChatMessage } from '../runtime/executor.mjs';

export function createStudioRoutes({ bootId, buildSnapshot }) {
  return new Map([
    ['GET:/api/version', async () => ({ version: readStateVersion(), bootId })],
    ['GET:/api/bootstrap', async () => buildSnapshot()],

    // Chat
    [
      'POST:/api/chat/send',
      async ({ body }) => {
        const res = await sendChatMessage({
          threadId: body.threadId || body.botId,
          text: body.text ?? body.prompt,
          skillSlug: body.skillSlug || null,
          replyToId: body.replyToId || null
        });
        return { ok: true, ...res, snapshot: buildSnapshot() };
      }
    ],
    [
      'POST:/api/messages/react',
      async ({ body }) => ({ ok: true, message: toggleReaction(body.threadId, body.messageId, body.emoji).result, snapshot: buildSnapshot() })
    ],
    [
      'POST:/api/messages/delete',
      async ({ body }) => ({ ok: true, removed: deleteMessage(body.threadId, body.messageId).result, snapshot: buildSnapshot() })
    ],
    [
      'POST:/api/messages/clear',
      async ({ body }) => ({ ok: true, cleared: clearThread(body.threadId).result, snapshot: buildSnapshot() })
    ],
    [
      'POST:/api/threads/mark-read',
      async ({ body }) => {
        markThreadRead(body.threadId, true);
        return { ok: true, snapshot: buildSnapshot() };
      }
    ],
    [
      'POST:/api/threads/mark-unread',
      async ({ body }) => {
        markThreadRead(body.threadId, false);
        return { ok: true, snapshot: buildSnapshot() };
      }
    ],

    // Sections (collapsible sidebar groups for Bots)
    [
      'POST:/api/sections/upsert',
      async ({ body }) => ({ ok: true, section: upsertSection(body).result, snapshot: buildSnapshot() })
    ],
    [
      'POST:/api/sections/delete',
      async ({ body }) => ({ ok: true, removed: deleteSection(body.sectionId || body.id).result, snapshot: buildSnapshot() })
    ],
    [
      'POST:/api/sections/reorder',
      async ({ body }) => ({ ok: true, sections: reorderSections(body.orderedIds || body.ids).result, snapshot: buildSnapshot() })
    ],

    // Bots
    [
      'POST:/api/bots/upsert',
      async ({ body }) => {
        const { state, result: bot } = upsertBot(body);
        syncAllBotAgents(state);
        return { ok: true, bot, snapshot: buildSnapshot() };
      }
    ],
    [
      'POST:/api/bots/clone',
      async ({ body }) => {
        const { state, result: bot } = cloneBot(body.botId || body.sourceBotId, { newName: body.newName });
        syncAllBotAgents(state);
        return { ok: true, bot, snapshot: buildSnapshot() };
      }
    ],
    [
      'POST:/api/bots/delete',
      async ({ body }) => {
        const { state, result: removed } = deleteBot(body.botId);
        syncAllBotAgents(state);
        return { ok: true, removed, snapshot: buildSnapshot() };
      }
    ],
    [
      'POST:/api/bots/reset',
      async ({ body }) => ({ ok: true, bot: resetBotConversation(body.botId).result, snapshot: buildSnapshot() })
    ],

    // Groups
    [
      'POST:/api/groups/upsert',
      async ({ body }) => ({ ok: true, group: upsertGroup(body).result, snapshot: buildSnapshot() })
    ],
    [
      'POST:/api/groups/delete',
      async ({ body }) => ({ ok: true, removed: deleteGroup(body.groupId || body.id).result, snapshot: buildSnapshot() })
    ],

    // Approvals, handoffs, library
    [
      'POST:/api/approvals/decide',
      async ({ body }) => ({ ok: true, ...decideApproval(body.approvalId, body.decision).result, snapshot: buildSnapshot() })
    ],
    [
      'POST:/api/handoff',
      async ({ body }) => ({
        ok: true,
        ...(await handoffBetweenBots({ fromBotId: body.fromBotId, toBotId: body.toBotId, message: body.message })),
        snapshot: buildSnapshot()
      })
    ],
    [
      'POST:/api/library/pin',
      async ({ body }) => ({ ok: true, item: pinLibraryItem(body.botId, body.itemId, body.pinned).result, snapshot: buildSnapshot() })
    ],

    // Routines
    [
      'POST:/api/routines/toggle',
      async ({ body }) => ({ ok: true, routine: setRoutineEnabled(body.routineId, body.enabled).result, snapshot: buildSnapshot() })
    ],
    [
      'POST:/api/routines/test',
      async ({ body }) => ({ ok: true, run: await runRoutineNow(body.routineId, { trigger: 'test' }), snapshot: buildSnapshot() })
    ],
    [
      'POST:/api/routines/rotate-key',
      async ({ body }) => ({ ok: true, routine: rotateWebhookKey(body.routineId).result, snapshot: buildSnapshot() })
    ],
    [
      'POST:/api/routines/delete',
      async ({ body }) => ({ ok: true, removed: deleteRoutine(body.routineId).result, snapshot: buildSnapshot() })
    ],

    // Settings & Custom Rules
    [
      'POST:/api/settings/update',
      async ({ body }) => {
        const patch = body.patch || body;
        const { result: settings } = updateSettings(patch);
        if (patch.autoReview !== undefined) {
          expireOpenApprovals({ all: true, reason: 'Closed because Auto-review settings changed' });
        }
        return { ok: true, settings, snapshot: buildSnapshot() };
      }
    ],
    [
      'POST:/api/rules/upsert',
      async ({ body }) => {
        const { result: rule } = upsertCustomRule(body);
        expireOpenApprovals({ all: true, reason: 'Closed because Custom Rules changed' });
        return { ok: true, rule, snapshot: buildSnapshot() };
      }
    ],
    [
      'POST:/api/rules/delete',
      async ({ body }) => {
        const { result: removed } = deleteCustomRule(body.id || body.ruleId);
        expireOpenApprovals({ all: true, reason: 'Closed because Custom Rules changed' });
        return { ok: true, removed, snapshot: buildSnapshot() };
      }
    ],

    // Sidecar SDK bridge — locked strictly to `gravitybot/studio`
    [
      'POST:/_sidecar/send-message',
      async ({ body }) => {
        const args = ['send-message'];
        if (body.title) args.push('--title', body.title);
        args.push(body.conversationId || '', body.message || '');
        const res = await execAgentApi(args);
        return res.data || res;
      }
    ],
    [
      'POST:/_sidecar/new-conversation',
      async ({ body }) => {
        const args = ['new-conversation', `--model=${body.model || 'pro'}`];
        if (body.title) args.push(`--title=${body.title}`);
        if (body.profile) args.push(`--profile=${body.profile}`);
        args.push('--', body.message || '');
        const res = await execAgentApi(args);
        return res.data || res;
      }
    ],
    [
      'POST:/_sidecar/get-conversation-metadata',
      async ({ body }) => (await execAgentApi(['get-conversation-metadata', body.conversationId || ''])).data || {}
    ]
  ]);
}
