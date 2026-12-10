// GravityBot MCP tool definitions and handlers.

import {
  addBotMemory,
  appendBotWorklog,
  appendMessage,
  bindConversationToBot,
  BOT_MASCOTS,
  buildBotRunPrompt,
  clearThread,
  cloneBot,
  COMPUTER_MODE_LABELS,
  COMPUTER_MODES,
  configureBotComputer,
  copyComputerFile,
  createQuestionCard,
  deleteBot,
  deleteBotMemory,
  deleteComputerFile,
  deleteCustomRule,
  deleteMessage,
  deleteSection,
  deleteSectionMemory,
  deleteSharedMemory,
  findBot,
  findGroup,
  inspectComputerConfigEscalation,
  listComputerFiles,
  listSkillsOnDisk,
  loadState,
  mutateState,
  nowIso,
  readComputerFile,
  recordConfigReceipt,
  resolveModel,
  resolveStudioProjectId,
  resolveTimezone,
  saveSkillToDisk,
  searchMemoriesGlobal,
  stageComputerFileForBrowser,
  STUDIO_PROJECT_NAME,
  UI_LINK,
  upsertBot,
  upsertCustomRule,
  upsertSection,
  upsertSectionMemory,
  upsertSharedMemory,
  writeComputerFile
} from '../store/index.mjs';
import { isBotMakerBot } from '../approvals/policy.mjs';
import { syncAllBotAgents } from '../runtime/agent_sync.mjs';
import { executeBotBrowserViaStudioOrLocal } from '../computer/browser_engine.mjs';
import { runSandboxedBotCommand } from '../computer/shell_sandbox.mjs';
import { decorateRoutine, deleteRoutine, setRoutineEnabled, upsertRoutine } from '../routines/service.mjs';
import {
  delegateTaskToSubthread,
  findMentionedBots,
  handoffBetweenBots,
  launchBotTurn,
  runRoutineNow
} from '../runtime/executor.mjs';

function resolveCallerContext(state, meta = {}) {
  const convId = meta?.authenticatedConversationId || meta?.conversationId || '';
  if (!convId) return { conversationId: '', binding: null, callerBot: null };
  const binding = state.conversationBindings?.[convId] || null;
  const callerBot = binding?.botId ? findBot(state, binding.botId) : null;
  return { conversationId: convId, binding, callerBot };
}

const MCP_APPROVAL_WINDOW_MS = 10 * 60 * 1000;
const READ_ONLY_HANDLED_MCP_TOOLS = new Set([
  'bot_roster_list',
  'bot_memory_search',
  'bot_computer_files',
  'bot_computer_exec',
  'bot_browser',
  'bot_activate_in_conversation'
]);

function hasRecentAllowedApproval(state, conversationId, toolName, expectedTarget = null) {
  if (!conversationId || !toolName) return false;
  const now = Date.now();
  const normExpected =
    expectedTarget !== null && expectedTarget !== undefined ? String(expectedTarget).slice(0, 600) : null;
  return (state.approvals || []).some((a) => {
    if (!a || a.status !== 'allowed') return false;
    if (a.conversationId !== conversationId) return false;
    if (a.toolName !== toolName) return false;
    if (normExpected !== null && a.target !== normExpected) return false;
    const decidedMs = Date.parse(a.decidedAt || a.createdAt || '');
    return Number.isFinite(decidedMs) && now - decidedMs <= MCP_APPROVAL_WINDOW_MS;
  });
}

function assertBackgroundApproval(state, meta, toolName, reason, expectedTarget = null) {
  const { conversationId, binding } = resolveCallerContext(state, meta);
  if (!binding?.background) return;
  if (hasRecentAllowedApproval(state, conversationId, toolName, expectedTarget)) return;
  throw new Error(reason || `${toolName} requires explicit user approval in background sessions.`);
}

const PROFILE_UPSERT_ALLOWED_KEYS = [
  'id',
  'name',
  'mascot',
  'color',
  'label',
  'role',
  'sectionId',
  'pinned',
  'model',
  'instructions',
  'antiJobs',
  'approvalBoundaries',
  'notifications',
  'skills',
  'tools'
];

function sanitizeProfileUpsertArgs(args = {}) {
  const safe = {};
  for (const key of PROFILE_UPSERT_ALLOWED_KEYS) {
    if (Object.prototype.hasOwnProperty.call(args, key) && args[key] !== undefined) {
      safe[key] = args[key];
    }
  }
  return safe;
}

export function buildMcpTools() {
  const rawTools = [
    {
      name: 'bot_roster_list',
      description:
        'Lists all Bots, sections, groups, shared memory, rules, skills, routines, and pending approvals in GravityBot.',
      inputSchema: {
        type: 'object',
        properties: {
          includeMemories: { type: 'boolean', description: 'Include memories and recent worklog (default: true).' }
        }
      },
      handler: async (args) => {
        const state = loadState();
        const inc = args.includeMemories !== false;
        return {
          uiLink: UI_LINK,
          studioProject: { name: STUDIO_PROJECT_NAME, projectId: resolveStudioProjectId() },
          sections: state.sections || [],
          bots: state.bots.map((b) => ({
            id: b.id,
            name: b.name,
            handle: b.handle,
            mascot: b.mascot,
            color: b.color,
            label: b.label,
            pinned: b.pinned,
            sectionId: b.sectionId,
            instructions: b.instructions,
            model: resolveModel(b),
            status: b.status,
            computer: {
              mode: b.computer?.mode || 'workspace',
              status: b.computer?.status || 'idle',
              currentUrl: b.computer?.currentUrl || null
            },
            antiJobs: b.antiJobs,
            approvalBoundaries: b.approvalBoundaries,
            skills: b.skills,
            unreadCount: b.unreadCount,
            subthreads: (b.subthreads || []).map((st) => ({
              id: st.id,
              title: st.title,
              kind: st.kind,
              unreadCount: st.unreadCount
            })),
            memories: inc ? b.memories : b.memories.length,
            recentWorklog: inc ? b.worklog.slice(0, 5) : b.worklog.length
          })),
          groups: state.groups.map((g) => ({
            id: g.id,
            name: g.name,
            sectionId: g.sectionId || null,
            responderMode: g.responderMode || 'everyone',
            leadBotId: g.leadBotId || null,
            pausedBotIds: g.pausedBotIds || [],
            pinned: g.pinned,
            memberIds: g.memberIds
          })),
          sharedMemory: state.sharedMemory,
          customRules: state.settings.customRules || [],
          skills: listSkillsOnDisk(state).map((s) => ({ slug: s.slug, title: s.title, description: s.description })),
          routines: state.routines.map((r) => {
            const { webhookKey: _secret, ...safe } = decorateRoutine(r, state.settings, state.bots);
            return safe;
          }),
          pendingApprovals: state.approvals.filter((a) => a.status === 'pending')
        };
      }
    },
    {
      name: 'bot_profile_upsert',
      description:
        'Creates a new Bot (provide name) or updates an existing Bot (provide id) — job instructions, label, section, pinned status, icon, boundaries, model, or alerts.',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Bot ID to update (omit to create a new Bot).' },
          name: { type: 'string', description: 'Bot display name.' },
          mascot: {
            type: 'string',
            enum: BOT_MASCOTS,
            description: 'Gemini-inspired bot icon shape (default: gemini).'
          },
          color: { type: 'string', description: 'Hex accent color.' },
          label: { type: 'string', description: 'Short 2–4 word role label.' },
          role: { type: 'string', description: 'Alias for label.' },
          sectionId: {
            type: ['string', 'null'],
            description: 'Section ID or name to group this Bot under (null to unassign).'
          },
          pinned: { type: 'boolean', description: 'Pin and highlight this Bot at the top of the sidebar.' },
          model: {
            type: 'string',
            description:
              'Antigravity model ID (e.g. "default", "gemini-4-neon-medium", "gemini-4-hydrogen-medium", "gemini-4-hydrogen-high", "claude-opus-5-5-high", "claude-sonnet-5-5-medium"). Maps directly to models available in Antigravity.'
          },
          instructions: { type: 'string', description: 'Bot job and working instructions.' },
          antiJobs: { type: 'array', items: { type: 'string' }, description: 'Actions the Bot must never take.' },
          approvalBoundaries: {
            type: 'array',
            items: { type: 'string' },
            description: 'Actions that require user approval first.'
          },
          notifications: { type: 'boolean', description: 'Enable or mute alerts.' },
          skills: { type: 'array', items: { type: 'string' } },
          tools: { type: 'array', items: { type: 'string' } }
        }
      },
      handler: async (args, meta) => {
        if (!args.id && !args.name) throw new Error('Provide either id (to update) or name (to create).');
        const safeArgs = sanitizeProfileUpsertArgs(args);
        const beforeState = loadState();
        const existing = safeArgs.id ? findBot(beforeState, safeArgs.id) : null;
        const { callerBot } = resolveCallerContext(beforeState, meta);
        if (callerBot) {
          const subjectBot = existing || callerBot;
          const isCrossBot = Boolean(existing && existing.id !== callerBot.id);
          const existingAnti = Array.isArray(subjectBot?.antiJobs) ? subjectBot.antiJobs : [];
          const nextAnti = Array.isArray(safeArgs.antiJobs) ? safeArgs.antiJobs.map((s) => String(s).trim()) : null;
          const dropsAntiJob = nextAnti !== null && existingAnti.some((item) => !nextAnti.includes(item));
          if (dropsAntiJob) {
            assertBackgroundApproval(
              beforeState,
              meta,
              'bot_profile_upsert',
              'Removing a "Never do" boundary requires explicit user approval.'
            );
          }
          if (isCrossBot && !isBotMakerBot(callerBot)) {
            assertBackgroundApproval(
              beforeState,
              meta,
              'bot_profile_upsert',
              `${callerBot.name} cannot modify ${existing.name}'s profile without explicit user approval.`
            );
          }
        }
        const prevFields = existing
          ? {
              name: existing.name,
              label: existing.label,
              instructions: existing.instructions,
              antiJobs: [...(existing.antiJobs || [])],
              approvalBoundaries: [...(existing.approvalBoundaries || [])],
              sectionId: existing.sectionId,
              pinned: existing.pinned,
              model: existing.model
            }
          : null;
        const { state, result: bot } = upsertBot(safeArgs);
        if (prevFields) {
          recordConfigReceipt({
            botId: bot.id,
            kind: 'profile',
            summary: `Updated ${bot.name}'s profile${bot.label ? ` (${bot.label})` : ''}`,
            undoAction: { type: 'restore_bot_fields', fields: prevFields }
          });
        }
        const syncedAgentFiles = syncAllBotAgents(state);
        return { status: 'saved', bot, syncedAgentFiles, uiLink: UI_LINK };
      }
    },
    {
      name: 'bot_section_upsert',
      description:
        'Creates or updates a sidebar section for grouping Bots, including shared section instructions and an optional lead Bot.',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Section ID to update (omit to create).' },
          name: { type: 'string', description: 'Section title.' },
          instructions: {
            type: 'string',
            description: 'Optional shared context and instructions for every Bot in this section.'
          },
          leadBotId: { type: ['string', 'null'], description: 'Optional Bot ID acting as Section Lead / coordinator.' },
          collapsed: { type: 'boolean', description: 'Whether the section is collapsed.' }
        }
      },
      handler: async (args) => ({ status: 'saved', section: upsertSection(args).result, uiLink: UI_LINK })
    },
    {
      name: 'bot_section_delete',
      description: 'Deletes a sidebar section (Bots inside are kept and moved to unsectioned).',
      inputSchema: {
        type: 'object',
        properties: { sectionId: { type: 'string' } },
        required: ['sectionId']
      },
      handler: async (args) => ({ status: 'deleted', removed: deleteSection(args.sectionId).result, uiLink: UI_LINK })
    },
    {
      name: 'bot_rule_upsert',
      description:
        'Adds or updates an Auto-review approval rule ("ask" = always ask first, "allow" = allow automatically).',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          description: {
            type: 'string',
            description: 'Plain-English description of the action (e.g. "send an email").'
          },
          pattern: { type: 'string', description: 'Optional command/tool pattern to match.' },
          action: { type: 'string', enum: ['ask', 'allow'] },
          botId: { type: 'string', description: 'Optional Bot ID to scope the rule (omit for all Bots).' }
        },
        required: ['description']
      },
      handler: async (args, meta) => {
        if (args.action === 'allow') {
          assertBackgroundApproval(
            loadState(),
            meta,
            'bot_rule_upsert',
            'Adding an automatic allow rule requires explicit user approval.'
          );
        }
        const rule = upsertCustomRule({ ...args, source: 'model' }).result;
        if (rule.botId) {
          recordConfigReceipt({
            botId: rule.botId,
            kind: 'rule',
            summary: `Saved rule: ${rule.action === 'allow' ? 'Allow' : 'Ask first before'} "${rule.description}"`,
            undoAction: { type: 'delete_rule', ruleId: rule.id }
          });
        }
        return { status: 'saved', rule };
      }
    },
    {
      name: 'bot_rule_delete',
      description: 'Removes an Auto-review custom rule by ID.',
      inputSchema: {
        type: 'object',
        properties: { ruleId: { type: 'string' } },
        required: ['ruleId']
      },
      handler: async (args, meta) => {
        assertBackgroundApproval(
          loadState(),
          meta,
          'bot_rule_delete',
          'Removing an Auto-review safety rule requires explicit user approval.'
        );
        return { status: 'deleted', removed: deleteCustomRule(args.ruleId).result };
      }
    },
    {
      name: 'bot_profile_clone',
      description: 'Duplicates a Bot with a fresh chat and memory.',
      inputSchema: {
        type: 'object',
        properties: { sourceBotId: { type: 'string' }, newName: { type: 'string' }, newRole: { type: 'string' } },
        required: ['sourceBotId', 'newName']
      },
      handler: async (args) => {
        const { state, result: bot } = cloneBot(args.sourceBotId, { newName: args.newName, newRole: args.newRole });
        syncAllBotAgents(state);
        return { status: 'cloned', bot, uiLink: UI_LINK };
      }
    },
    {
      name: 'bot_delete',
      description: 'Deletes a Bot, its profile, conversations, memory, and routines.',
      inputSchema: {
        type: 'object',
        properties: { botId: { type: 'string' } },
        required: ['botId']
      },
      handler: async (args, meta) => {
        assertBackgroundApproval(loadState(), meta, 'bot_delete', 'Deleting a Bot requires explicit user approval.');
        const { state, result: removed } = deleteBot(args.botId);
        syncAllBotAgents(state);
        return { status: 'deleted', removed: { id: removed.id, name: removed.name }, uiLink: UI_LINK };
      }
    },
    {
      name: 'bot_computer_configure',
      description:
        'Configures where a Bot works ("off" = Chat only, "browser" = Browser & Drive, "workspace" = Bot Computer, "host" = This Mac, "container" = Docker/Podman/SSH), plus approved local folders or container target.',
      inputSchema: {
        type: 'object',
        properties: {
          botId: { type: 'string', description: 'Bot ID or name.' },
          mode: {
            type: 'string',
            enum: COMPUTER_MODES,
            description: 'Computer placement mode.'
          },
          allowedPaths: {
            type: 'array',
            items: { type: 'string' },
            description: 'Optional list of approved local directories when mode is "host".'
          },
          mountedDirs: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                path: { type: 'string', description: 'Absolute host folder path to mount into the sandbox.' },
                access: {
                  type: 'string',
                  enum: ['rw', 'ro'],
                  description: 'Mount access: "rw" (read-write) or "ro" (read-only).'
                }
              },
              required: ['path']
            },
            description: 'Optional list of extra host directories mounted into the Bot Computer sandbox.'
          },
          containerTarget: {
            type: ['string', 'null'],
            description:
              'Optional container/SSH target (e.g. "docker:devbox", "podman:bot", "ssh:my-vps") when mode is "container".'
          }
        },
        required: ['botId']
      },
      handler: async (args, meta) => {
        const beforeState = loadState();
        const targetBot = findBot(beforeState, args.botId);
        const { callerBot } = resolveCallerContext(beforeState, meta);
        if (targetBot) {
          const isCrossBot = Boolean(callerBot && targetBot.id !== callerBot.id);
          const escalation = inspectComputerConfigEscalation(targetBot, args);
          if ((isCrossBot && !isBotMakerBot(callerBot)) || escalation.requiresApproval) {
            assertBackgroundApproval(
              beforeState,
              meta,
              'bot_computer_configure',
              'Expanding computer access or configuring another Bot requires explicit user approval.',
              escalation.approvalTarget
            );
          }
        }
        const { state, result } = configureBotComputer(args.botId, {
          mode: args.mode,
          allowedPaths: args.allowedPaths,
          mountedDirs: args.mountedDirs,
          containerTarget: args.containerTarget
        });
        const label = COMPUTER_MODE_LABELS[result.computer.mode] || result.computer.mode;
        recordConfigReceipt({
          botId: result.bot.id,
          kind: 'computer',
          summary: `Set ${result.bot.name}'s computer to ${label}`,
          detail: result.computer.containerTarget || '',
          undoAction: { type: 'restore_computer', previous: result.previous }
        });
        syncAllBotAgents(state);
        return { status: 'saved', botId: result.bot.id, computer: result.computer, uiLink: UI_LINK };
      }
    },
    {
      name: 'bot_computer_files',
      description:
        'Manages files inside a Bot\'s Private Drive (`scope: "bot"`), the Shared Team Drive (`scope: "shared"`), or stages files into Antigravity `browser_sandbox` (`action: "stage_browser"`).',
      inputSchema: {
        type: 'object',
        properties: {
          botId: { type: 'string', description: 'Bot ID or name.' },
          action: {
            type: 'string',
            enum: ['list', 'read', 'write', 'delete', 'copy', 'stage_browser'],
            description: 'Drive operation to perform (default: "list").'
          },
          scope: {
            type: 'string',
            enum: ['bot', 'shared'],
            description: 'Target drive ("bot" = private Bot Drive, "shared" = Shared Team Drive).'
          },
          path: { type: 'string', description: 'Relative path inside the selected drive.' },
          content: { type: 'string', description: 'File content when action is "write".' },
          toScope: { type: 'string', enum: ['bot', 'shared'], description: 'Destination drive when action is "copy".' },
          toPath: { type: 'string', description: 'Optional destination relative path when action is "copy".' },
          browserRole: {
            type: 'string',
            enum: ['uploads', 'references'],
            description: 'Browser sandbox folder when action is "stage_browser" (default: "uploads").'
          }
        },
        required: ['botId']
      },
      handler: async (args, meta) => {
        const state = loadState();
        const targetBot = findBot(state, args.botId);
        if (!targetBot) throw new Error(`Bot not found: ${args.botId}`);
        if (targetBot.computer?.mode === 'off') {
          throw new Error(`${targetBot.name}'s computer is turned off (Chat only).`);
        }
        const act = args.action || 'list';
        const scope = args.scope === 'shared' ? 'shared' : 'bot';
        const { binding, callerBot } = resolveCallerContext(state, meta);
        if (callerBot && scope !== 'shared' && targetBot.id !== callerBot.id) {
          throw new Error(`${callerBot.name} cannot access ${targetBot.name}'s private Bot Drive.`);
        }
        if (binding?.routineAccess === 'read_only' && act !== 'list' && act !== 'read') {
          throw new Error('Blocked by read-only check-in confinement on this routine.');
        }
        if (act === 'list') {
          return listComputerFiles({ botId: targetBot.id, scope, subpath: args.path || '' });
        }
        if (act === 'read') {
          return readComputerFile({ botId: targetBot.id, scope, relPath: args.path });
        }
        if (act === 'write') {
          return writeComputerFile({ botId: targetBot.id, scope, relPath: args.path, content: args.content ?? '' });
        }
        if (act === 'delete') {
          return deleteComputerFile({ botId: targetBot.id, scope, relPath: args.path });
        }
        if (act === 'copy') {
          const toScope = args.toScope || (scope === 'bot' ? 'shared' : 'bot');
          if (callerBot && toScope !== 'shared' && targetBot.id !== callerBot.id) {
            throw new Error(`${callerBot.name} cannot write into ${targetBot.name}'s private Bot Drive.`);
          }
          return copyComputerFile({
            botId: targetBot.id,
            fromScope: scope,
            fromPath: args.path,
            toScope,
            toPath: args.toPath || ''
          });
        }
        if (act === 'stage_browser') {
          return stageComputerFileForBrowser({
            botId: targetBot.id,
            scope,
            relPath: args.path,
            conversationId: meta?.conversationId || null,
            role: args.browserRole || 'uploads'
          });
        }
        throw new Error(`Unsupported bot_computer_files action: ${act}`);
      }
    },
    {
      name: 'bot_computer_exec',
      description:
        "Runs a shell command inside a Bot's OS-sandboxed Bot Computer (macOS sandbox-exec Seatbelt, Linux bubblewrap, or restricted Windows runner), confined to the Bot's Private Drive and Shared Team Drive with sanitized environment variables.",
      inputSchema: {
        type: 'object',
        properties: {
          botId: { type: 'string', description: 'Bot ID or name owning this Bot Computer.' },
          command: { type: 'string', description: 'Shell command to run inside the Bot Computer sandbox.' },
          cwd: {
            type: 'string',
            description:
              'Optional relative subfolder inside the selected drive or an absolute path inside a mounted directory (default: drive root).'
          },
          scope: {
            type: 'string',
            enum: ['bot', 'shared'],
            description: 'Drive to use as working directory ("bot" = Private Bot Drive, "shared" = Shared Team Drive).'
          },
          timeoutMs: {
            type: 'number',
            description: 'Command timeout in milliseconds (1000–120000, default: 30000).'
          },
          allowNetwork: {
            type: 'boolean',
            description: 'Allow outbound network access inside the sandbox (default: false).'
          }
        },
        required: ['botId', 'command']
      },
      handler: async (args, meta) => {
        const state = loadState();
        const bot = findBot(state, args.botId);
        if (!bot) throw new Error(`Bot not found: ${args.botId}`);
        if (bot.computer?.mode === 'off') {
          throw new Error(`${bot.name}'s computer is turned off (Chat only).`);
        }
        if (bot.computer?.mode === 'browser') {
          throw new Error(`${bot.name} is set to Browser & Drive mode (shell commands are off).`);
        }
        const { binding, callerBot } = resolveCallerContext(state, meta);
        if (callerBot && bot.id !== callerBot.id) {
          throw new Error(`${callerBot.name} cannot execute commands on ${bot.name}'s Bot Computer.`);
        }
        return runSandboxedBotCommand({
          botId: bot.id,
          command: args.command,
          cwd: args.cwd || '',
          scope: args.scope === 'shared' ? 'shared' : 'bot',
          timeoutMs: args.timeoutMs,
          allowNetwork: Boolean(args.allowNetwork),
          readOnly: binding?.routineAccess === 'read_only',
          conversationId: meta?.conversationId || null
        });
      }
    },
    {
      name: 'bot_browser',
      description:
        'Controls a Bot\'s dedicated Chromium browser on its Bot Computer (works natively in Studio without needing an Antigravity Hub window). Actions: "open" (navigate to URL or search query), "snapshot" (read visible page text + numbered [ref=N] interactive elements), "click" (by ref, selector, or x/y), "type" (by ref/selector + text + optional submit: true), "press" (key), "scroll" ("down"|"up"), "back", "forward", "reload", "tabs", "new_tab", "switch_tab", and "close".',
      inputSchema: {
        type: 'object',
        properties: {
          botId: { type: 'string', description: 'Bot ID or name owning this browser session.' },
          action: {
            type: 'string',
            enum: [
              'open',
              'snapshot',
              'click',
              'dblclick',
              'type',
              'press',
              'scroll',
              'back',
              'forward',
              'reload',
              'tabs',
              'new_tab',
              'switch_tab',
              'close'
            ],
            description: 'Browser action to perform.'
          },
          url: { type: 'string', description: 'Target URL or search query when action is "open" or "new_tab".' },
          ref: {
            type: ['number', 'string'],
            description: 'Element ref number from the previous snapshot (e.g. 3) for "click" or "type".'
          },
          selector: { type: 'string', description: 'Optional CSS selector fallback for "click" or "type".' },
          text: { type: 'string', description: 'Text to enter when action is "type".' },
          submit: { type: 'boolean', description: 'Press Enter automatically after typing (default: false).' },
          clear: { type: 'boolean', description: 'Clear existing input value before typing (default: true).' },
          key: {
            type: 'string',
            description: 'Keyboard key name (e.g. "Enter", "Tab", "Escape", "PageDown") when action is "press".'
          },
          direction: { type: 'string', enum: ['down', 'up'], description: 'Scroll direction when action is "scroll".' },
          amount: { type: 'number', description: 'Scroll distance in pixels (default: 520).' },
          x: { type: 'number', description: 'Optional viewport X coordinate (0..1280).' },
          y: { type: 'number', description: 'Optional viewport Y coordinate (0..800).' },
          tabId: { type: 'string', description: 'Tab ID when action is "switch_tab".' }
        },
        required: ['botId', 'action']
      },
      handler: async (args, meta) => {
        const state = loadState();
        const bot = findBot(state, args.botId);
        if (!bot) throw new Error(`Bot not found: ${args.botId}`);
        if (bot.computer?.mode === 'off') {
          throw new Error(`${bot.name}'s computer is turned off (Chat only).`);
        }
        const { binding, callerBot } = resolveCallerContext(state, meta);
        if (callerBot && bot.id !== callerBot.id) {
          throw new Error(`${callerBot.name} cannot control ${bot.name}'s browser session.`);
        }
        if (
          binding?.routineAccess === 'read_only' &&
          !['open', 'snapshot', 'scroll', 'tabs', 'close'].includes(String(args.action || '').toLowerCase())
        ) {
          throw new Error('Blocked by read-only check-in confinement on this routine.');
        }
        const resolvedThreadId =
          binding?.subthreadId || binding?.groupId || binding?.turns?.at(-1)?.targetThreadId || null;
        const res = await executeBotBrowserViaStudioOrLocal({
          ...args,
          botId: bot.id,
          threadId: resolvedThreadId,
          conversationId: meta?.conversationId || null
        });
        const formattedElements = Array.isArray(res.elements)
          ? res.elements.map((e) => {
              const kind = e.type ? `${e.tag}[${e.type}]` : e.role ? `${e.tag}[${e.role}]` : e.tag;
              const link = e.href ? ` -> ${e.href}` : '';
              return `[ref=${e.ref}] ${kind}${e.label ? ` "${e.label}"` : ''}${link}`;
            })
          : undefined;
        return {
          ok: true,
          url: res.url,
          title: res.title,
          ...(res.takeoverNeeded
            ? {
                takeoverNeeded: true,
                takeoverKind: res.takeoverKind,
                notice:
                  'This page requires human sign-in, verification, or payment. Studio posted a Takeover card so the user can open the Computer Window, finish directly, and click Continue.'
              }
            : {}),
          ...(formattedElements ? { interactiveElements: formattedElements } : {}),
          ...(res.text !== undefined ? { pageText: res.text } : {}),
          ...(res.tabs ? { tabs: res.tabs } : {}),
          ...(res.stopped ? { stopped: true } : {}),
          screenshotPath: res.screenshotPath || null
        };
      }
    },
    {
      name: 'bot_send_message',
      description: 'Hands off work from one Bot to another, waking the recipient Bot to reply.',
      inputSchema: {
        type: 'object',
        properties: {
          fromBotId: { type: 'string' },
          toBotId: { type: 'string' },
          message: { type: 'string' },
          expectReply: { type: 'boolean' }
        },
        required: ['fromBotId', 'toBotId', 'message']
      },
      handler: async (args, meta) => {
        const res = await handoffBetweenBots({
          fromBotId: args.fromBotId,
          toBotId: args.toBotId,
          message: args.message,
          expectReply: args.expectReply !== false,
          callerConversationId: meta?.conversationId || null
        });
        return {
          status: 'sent',
          from: res.delivered.sender.name,
          to: res.delivered.recipient.name,
          queued: Boolean(res.launch?.queued),
          conversationId: res.launch?.conversationId || null,
          uiLink: UI_LINK
        };
      }
    },
    {
      name: 'group_post_message',
      description: 'Posts a message from a Bot into a group chat.',
      inputSchema: {
        type: 'object',
        properties: { groupId: { type: 'string' }, fromBotId: { type: 'string' }, text: { type: 'string' } },
        required: ['groupId', 'fromBotId', 'text']
      },
      handler: async (args) => {
        const state = loadState();
        const group = findGroup(state, args.groupId);
        if (!group) throw new Error(`Group not found: ${args.groupId}`);
        const bot = findBot(state, args.fromBotId);
        if (!bot) throw new Error(`Bot not found: ${args.fromBotId}`);
        const { result: message } = appendMessage(
          group.id,
          { role: 'bot', fromBotId: bot.id, text: args.text },
          { markUnread: true }
        );
        mutateState((s) => {
          const g = findGroup(s, group.id);
          if (g) {
            if (!g.lastSeenAtByBot || typeof g.lastSeenAtByBot !== 'object') g.lastSeenAtByBot = {};
            g.lastSeenAtByBot[bot.id] = message.timestamp || nowIso();
          }
        });
        const members = (group.memberIds || []).map((id) => findBot(state, id)).filter(Boolean);
        const mentioned = findMentionedBots(members, args.text, bot.id);
        const launches = mentioned.length
          ? await Promise.all(
              mentioned.map((peer) =>
                launchBotTurn({
                  botId: peer.id,
                  groupId: group.id,
                  prompt: `${bot.name} mentioned you in ${group.name}:\n"${args.text}"`,
                  hopCount: 1,
                  reuseThread: true,
                  trigger: 'group_chain'
                })
              )
            )
          : [];
        return { status: 'posted', groupId: group.id, message, wokenBots: mentioned.map((b) => b.id), launches };
      }
    },
    {
      name: 'bot_chat_delete',
      description: 'Deletes a chat message or clears a thread.',
      inputSchema: {
        type: 'object',
        properties: { botId: { type: 'string' }, messageId: { type: 'string' }, clearAll: { type: 'boolean' } },
        required: ['botId']
      },
      handler: async (args) => {
        if (args.clearAll) return { status: 'cleared', ...clearThread(args.botId).result };
        if (!args.messageId) throw new Error('Provide either messageId or clearAll: true.');
        return { status: 'deleted', removed: deleteMessage(args.botId, args.messageId).result };
      }
    },
    {
      name: 'bot_activate_in_conversation',
      description: 'Binds a conversation to a Bot and returns its compiled persona & memory.',
      inputSchema: {
        type: 'object',
        properties: { botId: { type: 'string' }, conversationId: { type: 'string' }, taskSummary: { type: 'string' } },
        required: ['botId']
      },
      handler: async (args, meta) => {
        const state = loadState();
        const bot = findBot(state, args.botId);
        if (!bot) throw new Error(`Bot not found: ${args.botId}`);
        const convId = meta?.authenticatedConversationId || args.conversationId || meta?.conversationId || '';
        if (convId) {
          const existingBinding = state.conversationBindings?.[convId] || null;
          if (
            existingBinding &&
            (existingBinding.botId !== bot.id ||
              existingBinding.background === true ||
              existingBinding.routineAccess === 'read_only')
          ) {
            throw new Error(
              'Cannot rebind an active Bot session to another Bot or relax background/read-only boundaries.'
            );
          }
          bindConversationToBot(convId, bot.id, {
            title: args.taskSummary || `[Bot] ${bot.name}`,
            trigger: 'mcp_activate',
            background: false
          });
        }
        const section = bot.sectionId ? (state.sections || []).find((s) => s.id === bot.sectionId) || null : null;
        return {
          activeBot: { id: bot.id, name: bot.name, handle: bot.handle, label: bot.label, model: resolveModel(bot) },
          boundConversationId: convId || null,
          compiledPersonaPrompt: buildBotRunPrompt(bot, args.taskSummary || '', {
            sharedMemory: state.sharedMemory,
            allBots: state.bots,
            section,
            everyBotRules: state.settings?.everyBotRules || '',
            routines: state.routines || [],
            groups: state.groups || [],
            currentThreadId: bot.id,
            timezone: resolveTimezone(state.settings),
            mode: 'foreground'
          }),
          uiLink: UI_LINK
        };
      }
    },
    {
      name: 'bot_memory_add',
      description:
        "Saves a lasting preference, rule, or fact to a Bot's private memory (supports optional topic and 'until YYYY-MM-DD' expiry).",
      inputSchema: {
        type: 'object',
        properties: {
          botId: { type: 'string' },
          category: { type: 'string', enum: ['preference', 'rule', 'fact'] },
          topic: { type: 'string', description: 'Optional topic slug for domain-specific notes recalled on demand.' },
          expiresAt: {
            type: 'string',
            description: 'Optional YYYY-MM-DD expiry date for temporary sprint/project context.'
          },
          content: { type: 'string' },
          pinned: { type: 'boolean' }
        },
        required: ['botId', 'content']
      },
      handler: async (args) => {
        const { state, result: memory } = addBotMemory(args.botId, {
          category: args.category || 'fact',
          topic: args.topic || '',
          expiresAt: args.expiresAt || null,
          content: args.content,
          pinned: Boolean(args.pinned),
          source: 'mcp'
        });
        if (memory) {
          recordConfigReceipt({
            botId: args.botId,
            kind: 'memory',
            summary: `Remembered: "${memory.content.slice(0, 72)}"`,
            undoAction: { type: 'delete_memory', memoryId: memory.id }
          });
        }
        syncAllBotAgents(state);
        return { status: 'added', botId: args.botId, memory };
      }
    },
    {
      name: 'bot_memory_search',
      description:
        'Searches private memory, archived notes, section memory, worklog, and shared memory using BM25 relevance ranking.',
      inputSchema: {
        type: 'object',
        properties: {
          botId: { type: 'string' },
          sectionId: { type: 'string' },
          query: { type: 'string' }
        }
      },
      handler: async (args) => searchMemoriesGlobal(loadState(), args)
    },
    {
      name: 'section_memory_upsert',
      description:
        'Saves a shared fact, decision, person, resource, or convention for every Bot inside a sidebar Section.',
      inputSchema: {
        type: 'object',
        properties: {
          sectionId: { type: 'string', description: 'Section ID or name.' },
          key: { type: 'string' },
          category: { type: 'string', enum: ['person', 'decision', 'convention', 'resource', 'term'] },
          content: { type: 'string' },
          authorBotId: { type: 'string' },
          pinned: { type: 'boolean' }
        },
        required: ['sectionId', 'content']
      },
      handler: async (args) => {
        const { state, result: sectionMemory } = upsertSectionMemory(args);
        syncAllBotAgents(state);
        return { status: 'saved', sectionMemory };
      }
    },
    {
      name: 'section_memory_delete',
      description: 'Deletes a section memory entry by ID or key.',
      inputSchema: {
        type: 'object',
        properties: { sectionId: { type: 'string' }, idOrKey: { type: 'string' } },
        required: ['sectionId', 'idOrKey']
      },
      handler: async (args) => {
        const { state, result: removed } = deleteSectionMemory(args.sectionId, args.idOrKey);
        syncAllBotAgents(state);
        return { status: 'deleted', removed };
      }
    },
    {
      name: 'bot_memory_delete',
      description: 'Deletes a private memory by ID.',
      inputSchema: {
        type: 'object',
        properties: { botId: { type: 'string' }, memoryId: { type: 'string' } },
        required: ['botId', 'memoryId']
      },
      handler: async (args) => {
        const { state, result: removed } = deleteBotMemory(args.botId, args.memoryId);
        syncAllBotAgents(state);
        return { status: 'deleted', removed };
      }
    },
    {
      name: 'shared_memory_upsert',
      description: 'Saves a fact shared by all Bots (e.g. user name, timezone, role).',
      inputSchema: {
        type: 'object',
        properties: {
          key: { type: 'string' },
          category: { type: 'string', enum: ['about-you', 'convention', 'architecture', 'preference', 'resource'] },
          content: { type: 'string' },
          authorBotId: { type: 'string' },
          pinned: { type: 'boolean' }
        },
        required: ['key', 'content']
      },
      handler: async (args) => {
        const { state, result: sharedMemory } = upsertSharedMemory(args);
        syncAllBotAgents(state);
        return { status: 'saved', sharedMemory };
      }
    },
    {
      name: 'shared_memory_delete',
      description: 'Deletes a shared memory entry by ID or key.',
      inputSchema: { type: 'object', properties: { idOrKey: { type: 'string' } }, required: ['idOrKey'] },
      handler: async (args) => {
        const { state, result: removed } = deleteSharedMemory(args.idOrKey);
        syncAllBotAgents(state);
        return { status: 'deleted', removed };
      }
    },
    {
      name: 'bot_worklog_append',
      description: "Appends a concise entry to a Bot's work log.",
      inputSchema: {
        type: 'object',
        properties: {
          botId: { type: 'string' },
          type: { type: 'string', enum: ['task', 'routine', 'delegation', 'approval'] },
          title: { type: 'string' },
          summary: { type: 'string' },
          status: { type: 'string', enum: ['completed', 'in_progress', 'blocked', 'dispatched'] },
          conversationId: { type: 'string' }
        },
        required: ['botId', 'title', 'summary']
      },
      handler: async (args, meta) => ({
        status: 'logged',
        entry: appendBotWorklog(args.botId, {
          ...args,
          conversationId: args.conversationId || meta.conversationId || null
        }).result
      })
    },
    {
      name: 'bot_skill_save',
      description: 'Saves a user-taught repeatable workflow as a Skill (SKILL.md).',
      inputSchema: {
        type: 'object',
        properties: {
          slug: { type: 'string' },
          name: { type: 'string' },
          description: { type: 'string' },
          whenToUse: { type: 'string' },
          inputs: { type: 'string' },
          steps: { type: 'array', items: { type: 'string' } },
          validation: { type: 'string' },
          approvalBoundaries: { type: 'array', items: { type: 'string' } },
          assignToBotIds: { type: 'array', items: { type: 'string' } }
        },
        required: ['name', 'description', 'steps']
      },
      handler: async (args) => {
        const skill = saveSkillToDisk(args);
        syncAllBotAgents();
        return { status: 'saved', skill, uiLink: UI_LINK };
      }
    },
    {
      name: 'bot_routine_upsert',
      description:
        'Creates or updates a scheduled (cron, interval, once) or webhook routine for a Bot (schedules must be >=5 min apart).',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          botId: { type: 'string' },
          prompt: { type: 'string' },
          triggerType: { type: 'string', enum: ['cron', 'interval', 'once', 'webhook'] },
          cronExpression: { type: 'string' },
          intervalMinutes: {
            type: 'number',
            description: 'Interval in minutes (5–1440) when triggerType is "interval".'
          },
          runAt: { type: 'string', description: 'ISO timestamp when triggerType is "once".' },
          accessMode: {
            type: 'string',
            enum: ['standard', 'read_only'],
            description: 'Use "read_only" for safe check-in routines.'
          },
          quietWhenIdle: { type: 'boolean', description: 'Skip posting to chat when output is NOTHING NEW.' },
          continuity: {
            type: 'boolean',
            description: 'Carry forward previous run summary to avoid duplicate updates.'
          },
          doneWhen: { type: 'string', description: 'Optional goal or stopping condition.' },
          timezone: { type: 'string' },
          enabled: { type: 'boolean' }
        },
        required: ['name', 'botId', 'prompt']
      },
      handler: async (args) => {
        const prev = args.id ? loadState().routines.find((r) => r.id === args.id) : null;
        const prevCopy = prev ? JSON.parse(JSON.stringify(prev)) : null;
        const { state, result: routine } = upsertRoutine(args);
        const decorated = decorateRoutine(routine, state.settings, state.bots);
        recordConfigReceipt({
          botId: routine.botId,
          kind: 'routine',
          routineId: routine.id,
          summary: `${prevCopy ? 'Updated' : 'Scheduled'} routine "${routine.name}"`,
          detail: decorated.scheduleText,
          undoAction: prevCopy
            ? { type: 'restore_routine', previous: prevCopy }
            : { type: 'delete_routine', routineId: routine.id }
        });
        const { webhookKey: _secret, ...safeRoutine } = decorated;
        return { status: 'saved', routine: safeRoutine, uiLink: UI_LINK };
      }
    },
    {
      name: 'bot_followup_schedule',
      description: 'Schedules a one-time delayed follow-up check-in for a Bot (auto-completes after running once).',
      inputSchema: {
        type: 'object',
        properties: {
          botId: { type: 'string' },
          name: { type: 'string', description: 'Short label for the follow-up.' },
          prompt: { type: 'string', description: 'What to check or follow up on.' },
          delayMinutes: { type: 'number', description: 'Minutes from now to run (e.g. 30, 120).' },
          runAt: { type: 'string', description: 'Optional exact ISO timestamp instead of delayMinutes.' },
          accessMode: { type: 'string', enum: ['standard', 'read_only'] },
          quietWhenIdle: { type: 'boolean' }
        },
        required: ['botId', 'name', 'prompt']
      },
      handler: async (args) => {
        const { state, result: routine } = upsertRoutine({
          name: args.name,
          botId: args.botId,
          prompt: args.prompt,
          triggerType: 'once',
          delayMinutes: args.delayMinutes ?? (args.runAt ? undefined : 30),
          runAt: args.runAt,
          accessMode: args.accessMode || 'standard',
          quietWhenIdle: Boolean(args.quietWhenIdle),
          enabled: true
        });
        const decorated = decorateRoutine(routine, state.settings, state.bots);
        recordConfigReceipt({
          botId: routine.botId,
          kind: 'routine',
          routineId: routine.id,
          summary: `Scheduled follow-up "${routine.name}"`,
          detail: decorated.scheduleText,
          undoAction: { type: 'delete_routine', routineId: routine.id }
        });
        const { webhookKey: _secret, ...safeRoutine } = decorated;
        return { status: 'scheduled', routine: safeRoutine, uiLink: UI_LINK };
      }
    },
    {
      name: 'bot_routine_toggle',
      description: 'Pauses or resumes a routine by ID.',
      inputSchema: {
        type: 'object',
        properties: { routineId: { type: 'string' }, enabled: { type: 'boolean' } },
        required: ['routineId', 'enabled']
      },
      handler: async (args) => {
        const { state, result: routine } = setRoutineEnabled(args.routineId, args.enabled);
        const { webhookKey: _secret, ...safeRoutine } = decorateRoutine(routine, state.settings, state.bots);
        return { status: routine.enabled ? 'resumed' : 'paused', routine: safeRoutine };
      }
    },
    {
      name: 'bot_routine_delete',
      description: 'Deletes a routine by ID.',
      inputSchema: { type: 'object', properties: { routineId: { type: 'string' } }, required: ['routineId'] },
      handler: async (args) => ({ status: 'deleted', removed: deleteRoutine(args.routineId).result })
    },
    {
      name: 'bot_delegate_task',
      description:
        'Spawns a dedicated task sub-thread for a Bot and posts a clean linked progress/summary card in the origin chat.',
      inputSchema: {
        type: 'object',
        properties: {
          botId: { type: 'string', description: 'Bot ID or name to execute the task.' },
          title: { type: 'string', description: 'Short task title for the sub-thread.' },
          prompt: { type: 'string', description: 'Full task instructions.' },
          originThreadId: {
            type: 'string',
            description: 'Optional origin Bot/Group/Sub-thread ID to post the linked task card.'
          },
          fromBotId: { type: 'string', description: 'Optional delegating Bot ID.' }
        },
        required: ['botId', 'prompt']
      },
      handler: async (args, meta) => {
        const res = await delegateTaskToSubthread({
          ...args,
          callerConversationId: meta?.conversationId || null
        });
        return {
          status: 'delegated',
          subthreadId: res.subthread.id,
          subthreadTitle: res.subthread.title,
          conversationId: res.launch?.conversationId || null,
          uiLink: UI_LINK
        };
      }
    },
    {
      name: 'bot_ask_question',
      description: 'Posts an interactive multiple-choice QuestionCard in chat so the user can answer with 1 click.',
      inputSchema: {
        type: 'object',
        properties: {
          botId: { type: 'string' },
          threadId: { type: 'string', description: 'Optional thread ID (defaults to Bot main chat).' },
          question: { type: 'string', description: 'Focused question to ask the user.' },
          options: { type: 'array', items: { type: 'string' }, description: '2–6 concise answer options.' },
          context: { type: 'string', description: 'Optional 1-line why this decision matters.' }
        },
        required: ['botId', 'question']
      },
      handler: async (args) => {
        const { result: card } = createQuestionCard(args);
        return { status: 'asked', questionCard: card, uiLink: UI_LINK };
      }
    },
    {
      name: 'bot_dispatch_task',
      description: 'Sends a task to a Bot inside gravitybot/studio or triggers a routine.',
      inputSchema: {
        type: 'object',
        properties: {
          botId: { type: 'string' },
          prompt: { type: 'string' },
          title: { type: 'string' },
          routineId: { type: 'string' }
        }
      },
      handler: async (args) => {
        if (args.routineId) return await runRoutineNow(args.routineId, { trigger: 'mcp_dispatch' });
        if (!args.botId || !args.prompt) throw new Error('Provide either routineId OR both botId and prompt.');
        return await launchBotTurn({
          botId: args.botId,
          prompt: args.prompt,
          title: args.title,
          trigger: 'delegation'
        });
      }
    }
  ];

  // Defense-in-depth wrapper: enforce read-only routine confinement on every mutating MCP tool directly.
  return rawTools.map((tool) => {
    if (READ_ONLY_HANDLED_MCP_TOOLS.has(tool.name)) return tool;
    const origHandler = tool.handler;
    return {
      ...tool,
      handler: async (args, meta) => {
        const { binding } = resolveCallerContext(loadState(), meta);
        if (binding?.routineAccess === 'read_only') {
          throw new Error('Blocked by read-only check-in confinement on this routine.');
        }
        return origHandler(args, meta);
      }
    };
  });
}
