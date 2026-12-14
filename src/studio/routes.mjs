// Modular Studio HTTP API route definitions.

import {
  addBotMemory,
  answerQuestionCard,
  BOT_TEMPLATES,
  captureHostScreenPreview,
  clearThread,
  cloneBot,
  configureBotComputer,
  confirmBotMemory,
  copyComputerFile,
  createBotFromTemplate,
  createBotSubthread,
  createQuestionCard,
  DEFAULT_BOT_MODEL,
  deleteBot,
  deleteBotMemory,
  deleteBotSubthread,
  deleteComputerFile,
  deleteCustomRule,
  deleteGroup,
  deleteMessage,
  deleteSection,
  deleteSectionMemory,
  deleteSharedMemory,
  dismissBotIdea,
  exportTeamPackage,
  findBot,
  getDefaultBotModel,
  importTeamPackage,
  listAvailableModels,
  listComputerFiles,
  loadState,
  markThreadRead,
  pickNextBotIdentity,
  pinLibraryItem,
  previewBotPrompt,
  previewBotReset,
  readComputerFile,
  readStateVersion,
  renameBotSubthread,
  reorderSections,
  reorderThreads,
  resetBotConversation,
  resolveTakeoverCard,
  restoreBotRevision,
  revertBotMemoryJournal,
  runBotDreamConsolidation,
  searchMemoriesGlobal,
  setThreadComputerOverride,
  stageComputerFileForBrowser,
  suggestOnboardingOptions,
  tidyBotMemories,
  toggleReaction,
  undoConfigReceipt,
  updateBotMemory,
  updateSettings,
  upsertBot,
  upsertCustomRule,
  upsertGroup,
  upsertSection,
  upsertSectionMemory,
  upsertSharedMemory,
  VALID_MODEL_TIERS,
  writeComputerFile
} from '../store/index.mjs';
import { syncAllBotAgents } from '../runtime/agent_sync.mjs';
import { runBotBrowserAction } from '../computer/browser_engine.mjs';
import { decideApproval, expireOpenApprovals } from '../approvals/index.mjs';
import {
  decorateRoutine,
  deleteRoutine,
  projectUpcomingRuns,
  rotateWebhookKey,
  setRoutineEnabled,
  upsertRoutine
} from '../routines/service.mjs';
import {
  cancelThreadTurns,
  delegateTaskToSubthread,
  execAgentApi,
  getAgentApiHealth,
  getRuntimeStatus,
  getRuntimeStatusAsync,
  handoffBetweenBots,
  resolveRuntimeMode,
  runRoutineNow,
  sendChatMessage
} from '../runtime/executor.mjs';
import { enableInstalledPlugin, installPluginFromCatalog, listInstalledPlugins } from './plugins.mjs';
import {
  discoverAntigravityConnectors,
  invalidateConnectorsCache,
  sanitizeConnectorsForUi,
  toggleAntigravityConnector
} from '../core/connectors.mjs';

export function createStudioRoutes({ bootId, buildSnapshot, syncPending, getUptimeSeconds }) {
  return new Map([
    [
      'GET:/api/version',
      async () => {
        if (typeof syncPending === 'function') syncPending(750);
        const runtime = getRuntimeStatus();
        const uptimeSeconds = typeof getUptimeSeconds === 'function' ? getUptimeSeconds() : runtime.uptimeSeconds;
        return {
          version: readStateVersion(),
          bootId,
          uptimeSeconds,
          agentApiHealth: getAgentApiHealth(),
          runtime: { ...runtime, uptimeSeconds }
        };
      }
    ],
    [
      'GET:/api/runtime',
      async ({ query }) => {
        const refresh = query?.refresh === '1' || query?.force === '1';
        const runtime = await getRuntimeStatusAsync({ force: refresh, includeAuth: true });
        const uptimeSeconds = typeof getUptimeSeconds === 'function' ? getUptimeSeconds() : runtime.uptimeSeconds;
        return {
          ok: true,
          bootId,
          uptimeSeconds,
          agentApiHealth: getAgentApiHealth(),
          runtime: { ...runtime, uptimeSeconds }
        };
      }
    ],
    [
      'GET:/api/bootstrap',
      async ({ query }) => {
        const current = getRuntimeStatus();
        if (current.mode === 'cli' && current.agyAvailable && current.agyAuthState === 'signed_out') {
          await getRuntimeStatusAsync({ force: true, includeAuth: true }).catch(() => {});
        }
        return buildSnapshot({ forceSync: query?.sync === '1' });
      }
    ],

    // Chat
    [
      'POST:/api/chat/send',
      async ({ body }) => {
        const res = await sendChatMessage({
          threadId: body.threadId || body.botId,
          text: body.text ?? body.prompt,
          skillSlug: body.skillSlug || null,
          replyToId: body.replyToId || null,
          modelOverride: body.modelOverride || null,
          hubConversationId: body.hubConversationId || null
        });
        return { ok: true, ...res, snapshot: buildSnapshot() };
      }
    ],
    [
      'POST:/api/chat/stop',
      async ({ body }) => {
        const res = cancelThreadTurns(body.threadId || body.botId);
        return { ok: true, ...res, snapshot: buildSnapshot() };
      }
    ],
    [
      'POST:/api/messages/react',
      async ({ body }) => ({
        ok: true,
        message: toggleReaction(body.threadId, body.messageId, body.emoji).result,
        snapshot: buildSnapshot()
      })
    ],
    [
      'POST:/api/messages/delete',
      async ({ body }) => ({
        ok: true,
        removed: deleteMessage(body.threadId, body.messageId).result,
        snapshot: buildSnapshot()
      })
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
    [
      'POST:/api/threads/reorder',
      async ({ body }) => {
        const { result } = reorderThreads({
          orderedIds: body.orderedIds || [],
          draggedId: body.draggedId || null,
          sectionId: body.sectionId,
          pinned: body.pinned
        });
        return { ok: true, ...result, snapshot: buildSnapshot() };
      }
    ],
    [
      'POST:/api/subthreads/create',
      async ({ body }) => ({
        ok: true,
        subthread: createBotSubthread(body).result,
        snapshot: buildSnapshot()
      })
    ],
    [
      'POST:/api/subthreads/rename',
      async ({ body }) => ({
        ok: true,
        subthread: renameBotSubthread(body.subthreadId || body.id, body.title || body.name).result,
        snapshot: buildSnapshot()
      })
    ],
    [
      'POST:/api/subthreads/delete',
      async ({ body }) => ({
        ok: true,
        removed: deleteBotSubthread(body.subthreadId || body.id).result,
        snapshot: buildSnapshot()
      })
    ],
    [
      'POST:/api/subthreads/delegate',
      async ({ body }) => ({
        ok: true,
        ...(await delegateTaskToSubthread(body)),
        snapshot: buildSnapshot()
      })
    ],
    [
      'POST:/api/questions/ask',
      async ({ body }) => ({
        ok: true,
        question: createQuestionCard(body).result,
        snapshot: buildSnapshot()
      })
    ],
    [
      'POST:/api/questions/answer',
      async ({ body }) => {
        const { result: question } = answerQuestionCard(body.questionId, body.answer);
        const chatRes =
          !question.alreadyAnswered && body.sendReply !== false
            ? await sendChatMessage({ threadId: question.threadId, text: question.answer })
            : null;
        return { ok: true, question, chat: chatRes, snapshot: buildSnapshot() };
      }
    ],

    // Bot Computer, Drive Files & Takeover Cards
    [
      'POST:/api/computer/configure',
      async ({ body }) => {
        const { state, result } = configureBotComputer(body.botId || body.id, body);
        syncAllBotAgents(state);
        return { ok: true, bot: result.bot, computer: result.computer, snapshot: buildSnapshot() };
      }
    ],
    [
      'POST:/api/computer/thread-override',
      async ({ body }) => {
        const { result } = setThreadComputerOverride(body.threadId, body.mode);
        return { ok: true, ...result, snapshot: buildSnapshot() };
      }
    ],
    [
      'GET:/api/computer/files',
      async ({ query }) => ({
        ok: true,
        ...listComputerFiles({
          botId: query.botId || null,
          scope: query.scope || 'bot',
          subpath: query.subpath || query.path || ''
        })
      })
    ],
    [
      'GET:/api/computer/read',
      async ({ query }) => ({
        ok: true,
        file: readComputerFile({
          botId: query.botId || null,
          scope: query.scope || 'bot',
          relPath: query.path || query.relPath
        })
      })
    ],
    [
      'POST:/api/computer/write',
      async ({ body }) => ({
        ok: true,
        entry: writeComputerFile({
          botId: body.botId || null,
          scope: body.scope || 'bot',
          relPath: body.path || body.relPath,
          content: body.content ?? '',
          encoding: body.encoding || 'utf-8',
          mkdir: Boolean(body.mkdir)
        }),
        snapshot: buildSnapshot()
      })
    ],
    [
      'POST:/api/computer/delete',
      async ({ body }) => ({
        ok: true,
        ...deleteComputerFile({
          botId: body.botId || null,
          scope: body.scope || 'bot',
          relPath: body.path || body.relPath
        }),
        snapshot: buildSnapshot()
      })
    ],
    [
      'POST:/api/computer/copy',
      async ({ body }) => ({
        ok: true,
        ...copyComputerFile({
          botId: body.botId || null,
          fromScope: body.fromScope || 'bot',
          fromPath: body.fromPath,
          toScope: body.toScope || 'shared',
          toPath: body.toPath || ''
        }),
        snapshot: buildSnapshot()
      })
    ],
    [
      'POST:/api/computer/stage-browser',
      async ({ body }) => ({
        ok: true,
        ...stageComputerFileForBrowser({
          botId: body.botId,
          scope: body.scope || 'bot',
          relPath: body.path || body.relPath,
          conversationId: body.conversationId || null,
          role: body.role || 'uploads'
        }),
        snapshot: buildSnapshot()
      })
    ],
    [
      'POST:/api/computer/capture-screen',
      async ({ body }) => {
        const res = await captureHostScreenPreview(body.botId);
        return { ok: true, ...res, snapshot: buildSnapshot() };
      }
    ],
    [
      'POST:/api/computer/browser',
      async ({ body }) => {
        const res = await runBotBrowserAction(body || {});
        return { ok: true, ...res, snapshot: buildSnapshot() };
      }
    ],
    [
      'POST:/api/takeovers/resolve',
      async ({ body }) => {
        const status = body.status === 'dismissed' ? 'dismissed' : 'completed';
        const { result: takeover } = resolveTakeoverCard(body.takeoverId, { status });
        const chatRes =
          status === 'completed' && body.resume !== false && takeover.threadId
            ? await sendChatMessage({
                threadId: takeover.threadId,
                text: String(body.resumeText || 'Signed in, continue.').trim()
              })
            : null;
        return { ok: true, takeover, chat: chatRes, snapshot: buildSnapshot() };
      }
    ],

    // Sections (collapsible sidebar groups for Bots)
    [
      'POST:/api/sections/upsert',
      async ({ body }) => ({ ok: true, section: upsertSection(body).result, snapshot: buildSnapshot() })
    ],
    [
      'POST:/api/sections/delete',
      async ({ body }) => ({
        ok: true,
        removed: deleteSection(body.sectionId || body.id).result,
        snapshot: buildSnapshot()
      })
    ],
    [
      'POST:/api/sections/reorder',
      async ({ body }) => ({
        ok: true,
        sections: reorderSections(body.orderedIds || body.ids).result,
        snapshot: buildSnapshot()
      })
    ],

    // Bots, Templates, Packages & Revisions
    [
      'GET:/api/templates',
      async ({ query }) => {
        const state = loadState();
        const bot = query.botId ? findBot(state, query.botId) : null;
        return {
          ok: true,
          templates: BOT_TEMPLATES,
          nextIdentity: pickNextBotIdentity(state.bots),
          onboardingOptions: suggestOnboardingOptions(state, bot)
        };
      }
    ],
    [
      'GET:/api/bots/prompt-preview',
      async ({ query }) => {
        const state = loadState();
        const bot = findBot(state, query.botId || query.id);
        if (!bot) throw new Error(`Bot not found: ${query.botId || query.id || ''}`);
        return { ok: true, preview: previewBotPrompt(bot, state) };
      }
    ],
    [
      'GET:/api/bots/reset-preview',
      async ({ query }) => {
        const state = loadState();
        return { ok: true, preview: previewBotReset(query.botId || query.id, state) };
      }
    ],
    [
      'POST:/api/bots/from-template',
      async ({ body }) => {
        const res = createBotFromTemplate(body.templateId, body);
        syncAllBotAgents(res.state);
        return { ok: true, bot: res.bot, routines: res.routines, snapshot: buildSnapshot() };
      }
    ],
    [
      'POST:/api/bots/restore-revision',
      async ({ body }) => {
        const { state, result: bot } = restoreBotRevision(body.botId, body.revisionId);
        syncAllBotAgents(state);
        return { ok: true, bot, snapshot: buildSnapshot() };
      }
    ],
    [
      'POST:/api/packages/export',
      async ({ body }) => {
        const pkg = exportTeamPackage(body || {}, loadState());
        return { ok: true, ...pkg };
      }
    ],
    [
      'POST:/api/packages/import',
      async ({ body }) => {
        const res = importTeamPackage(body.markdown, {
          dryRun: Boolean(body.dryRun),
          targetSectionId: body.targetSectionId || null
        });
        if (!res.dryRun) syncAllBotAgents(res.state);
        return { ok: true, ...res, snapshot: res.dryRun ? undefined : buildSnapshot() };
      }
    ],
    [
      'POST:/api/receipts/undo',
      async ({ body }) => {
        const res = undoConfigReceipt(body.receiptId);
        if (res.state) syncAllBotAgents(res.state);
        return { ok: true, undone: res.undone, receipt: res.receipt, snapshot: buildSnapshot() };
      }
    ],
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
      async ({ body }) => ({
        ok: true,
        removed: deleteGroup(body.groupId || body.id).result,
        snapshot: buildSnapshot()
      })
    ],

    // Approvals, handoffs, library
    [
      'POST:/api/approvals/decide',
      async ({ body }) => ({
        ok: true,
        ...decideApproval(body.approvalId, body.decision).result,
        snapshot: buildSnapshot()
      })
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
      async ({ body }) => ({
        ok: true,
        item: pinLibraryItem(body.botId, body.itemId, body.pinned).result,
        snapshot: buildSnapshot()
      })
    ],

    // Memory, Section Memory, Upkeep & Dream Consolidation
    ['GET:/api/memories/search', async ({ query }) => ({ ok: true, ...searchMemoriesGlobal(loadState(), query) })],
    [
      'POST:/api/memories/upsert',
      async ({ body }) => {
        const res = body.memoryId
          ? updateBotMemory(body.botId, body.memoryId, body)
          : addBotMemory(body.botId, {
              category: body.category || 'fact',
              topic: body.topic || '',
              expiresAt: body.expiresAt || null,
              content: body.content,
              pinned: Boolean(body.pinned),
              source: 'studio'
            });
        syncAllBotAgents(res.state);
        return { ok: true, memory: res.result, snapshot: buildSnapshot() };
      }
    ],
    [
      'POST:/api/memories/confirm',
      async ({ body }) => {
        const res = confirmBotMemory(body.botId, body.memoryId);
        syncAllBotAgents(res.state);
        return { ok: true, memory: res.result, snapshot: buildSnapshot() };
      }
    ],
    [
      'POST:/api/memories/revert',
      async ({ body }) => {
        const res = revertBotMemoryJournal(body.botId, body.journalId);
        syncAllBotAgents(res.state);
        return { ok: true, ...res.result, snapshot: buildSnapshot() };
      }
    ],
    [
      'POST:/api/memories/tidy',
      async ({ body }) => {
        const res = tidyBotMemories(body.botId);
        syncAllBotAgents(res.state);
        return { ok: true, tidy: res.result, snapshot: buildSnapshot() };
      }
    ],
    [
      'POST:/api/bots/dream',
      async ({ body }) => {
        const dream = runBotDreamConsolidation(body.botId);
        syncAllBotAgents(loadState());
        return { ok: true, dream, snapshot: buildSnapshot() };
      }
    ],
    [
      'POST:/api/bots/dismiss-idea',
      async ({ body }) => {
        const res = dismissBotIdea(body.botId, body.ideaId);
        return { ok: true, idea: res.result, snapshot: buildSnapshot() };
      }
    ],
    [
      'POST:/api/section-memory/upsert',
      async ({ body }) => {
        const res = upsertSectionMemory(body);
        syncAllBotAgents(res.state);
        return { ok: true, sectionMemory: res.result, snapshot: buildSnapshot() };
      }
    ],
    [
      'POST:/api/section-memory/delete',
      async ({ body }) => {
        const res = deleteSectionMemory(body.sectionId, body.idOrKey || body.id);
        syncAllBotAgents(res.state);
        return { ok: true, removed: res.result, snapshot: buildSnapshot() };
      }
    ],
    [
      'POST:/api/memories/delete',
      async ({ body }) => {
        const res = deleteBotMemory(body.botId, body.memoryId);
        syncAllBotAgents(res.state);
        return { ok: true, removed: res.result, snapshot: buildSnapshot() };
      }
    ],
    [
      'POST:/api/shared-memory/upsert',
      async ({ body }) => {
        const res = upsertSharedMemory(body);
        syncAllBotAgents(res.state);
        return { ok: true, sharedMemory: res.result, snapshot: buildSnapshot() };
      }
    ],
    [
      'POST:/api/shared-memory/delete',
      async ({ body }) => {
        const res = deleteSharedMemory(body.idOrKey || body.id);
        syncAllBotAgents(res.state);
        return { ok: true, removed: res.result, snapshot: buildSnapshot() };
      }
    ],

    // Routines
    [
      'GET:/api/routines/timeline',
      async ({ query }) => {
        const days = Math.max(1, Math.min(14, Number(query.days) || 7));
        return { ok: true, ...projectUpcomingRuns(loadState(), { days }) };
      }
    ],
    [
      'POST:/api/routines/upsert',
      async ({ body }) => {
        const { state, result: routine } = upsertRoutine(body);
        return { ok: true, routine: decorateRoutine(routine, state.settings, state.bots), snapshot: buildSnapshot() };
      }
    ],
    [
      'POST:/api/routines/toggle',
      async ({ body }) => ({
        ok: true,
        routine: setRoutineEnabled(body.routineId, body.enabled).result,
        snapshot: buildSnapshot()
      })
    ],
    [
      'POST:/api/routines/test',
      async ({ body }) => ({
        ok: true,
        run: await runRoutineNow(body.routineId, { trigger: 'test' }),
        snapshot: buildSnapshot()
      })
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

    // Antigravity Models
    [
      'GET:/api/models',
      async () => ({
        ok: true,
        models: listAvailableModels(),
        defaultModel: getDefaultBotModel()
      })
    ],

    // Antigravity Plugins (for native <plugin-card> actions inside Studio chat)
    ['GET:/api/plugins/list', async () => ({ ok: true, plugins: listInstalledPlugins({ force: true }) })],
    [
      'POST:/api/plugins/install',
      async ({ body }) => {
        const res = installPluginFromCatalog(body.catalogId || body.id);
        invalidateConnectorsCache();
        return { ok: true, ...res, snapshot: buildSnapshot() };
      }
    ],
    [
      'POST:/api/plugins/enable',
      async ({ body }) => {
        const res = enableInstalledPlugin(body.name || body.pluginName);
        invalidateConnectorsCache();
        return { ok: true, ...res, snapshot: buildSnapshot() };
      }
    ],

    // Antigravity Connectors (OAuth CLI plugins + MCP servers shared with all Bots)
    [
      'GET:/api/connectors/list',
      async () => ({
        ok: true,
        connectors: sanitizeConnectorsForUi(discoverAntigravityConnectors({ force: true }))
      })
    ],
    [
      'POST:/api/connectors/toggle',
      async ({ body }) => {
        const res = toggleAntigravityConnector({
          id: body.id || '',
          kind: body.kind || '',
          name: body.name || '',
          enabled: body.enabled
        });
        return { ok: true, connectors: res.connectors, snapshot: buildSnapshot() };
      }
    ],

    // Sidecar SDK bridge — locked strictly to `gravitybot/studio` and bound conversations
    [
      'POST:/_sidecar/send-message',
      async ({ body }) => {
        if (resolveRuntimeMode() === 'cli') {
          throw new Error(
            'Sidecar SDK routes require Antigravity Desktop App mode; use /api/chat/send in Server mode.'
          );
        }
        const convId = String(body.conversationId || '').trim();
        if (!convId || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(convId)) throw new Error('Invalid conversationId.');
        const state = loadState();
        const allowedConv =
          Boolean(state.conversationBindings?.[convId]) ||
          convId === String(process.env.ANTIGRAVITY_CONVERSATION_ID || '').trim();
        if (!allowedConv) throw new Error(`Conversation not found: ${convId}`);
        const args = ['send-message'];
        if (body.title)
          args.push(
            `--title=${String(body.title)
              .replace(/[\r\n\0]/g, ' ')
              .slice(0, 120)}`
          );
        args.push('--', convId, String(body.message || ''));
        const res = await execAgentApi(args);
        return res.data || res;
      }
    ],
    [
      'POST:/_sidecar/new-conversation',
      async ({ body }) => {
        if (resolveRuntimeMode() === 'cli') {
          throw new Error(
            'Sidecar SDK routes require Antigravity Desktop App mode; use /api/chat/send in Server mode.'
          );
        }
        const rawModel = String(body.model || DEFAULT_BOT_MODEL).trim();
        const safeModel =
          rawModel === 'default' || rawModel === 'auto'
            ? DEFAULT_BOT_MODEL
            : VALID_MODEL_TIERS.has(rawModel) || /^[a-z0-9][a-z0-9._-]{0,127}$/i.test(rawModel)
              ? rawModel
              : DEFAULT_BOT_MODEL;
        const args = ['new-conversation', `--model=${safeModel}`];
        if (body.title)
          args.push(
            `--title=${String(body.title)
              .replace(/[\r\n\0]/g, ' ')
              .slice(0, 120)}`
          );
        if (body.profile && /^[a-z0-9][a-z0-9_-]{0,127}$/i.test(String(body.profile))) {
          args.push(`--profile=${String(body.profile)}`);
        }
        args.push('--', String(body.message || ''));
        const res = await execAgentApi(args);
        return res.data || res;
      }
    ],
    [
      'POST:/_sidecar/get-conversation-metadata',
      async ({ body }) => {
        if (resolveRuntimeMode() === 'cli') {
          throw new Error(
            'Sidecar SDK routes require Antigravity Desktop App mode; use /api/chat/send in Server mode.'
          );
        }
        const convId = String(body.conversationId || '').trim();
        if (!convId || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(convId)) throw new Error('Invalid conversationId.');
        const state = loadState();
        const allowedConv =
          Boolean(state.conversationBindings?.[convId]) ||
          convId === String(process.env.ANTIGRAVITY_CONVERSATION_ID || '').trim();
        if (!allowedConv) throw new Error(`Conversation not found: ${convId}`);
        return (await execAgentApi(['get-conversation-metadata', convId])).data || {};
      }
    ]
  ]);
}
