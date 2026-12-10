// Bots, Sections, and Group Chat CRUD operations.

import {
  BOT_COLORS,
  BOT_MASCOTS,
  COMPUTER_MODES,
  DEFAULT_TOOLS,
  MAX_BOT_REVISIONS,
  MAX_GROUP_MEMBERS,
  MAX_SECTIONS,
  MIN_GROUP_MEMBERS,
  VALID_MODEL_TIERS
} from '../core/constants.mjs';
import { getBotComputerDir, getSharedComputerDir } from '../core/paths.mjs';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { colorFromSeed, newWebhookKey, nowIso, shortId, slugify, toStringList } from '../core/utils.mjs';
import { loadState, makeMessage, mutateState } from './persistence.mjs';

// ---------------------------------------------------------------------------
// Lookups
// ---------------------------------------------------------------------------

export function findBot(state, idOrName) {
  if (!idOrName) return null;
  const needle = String(idOrName).trim().toLowerCase().replace(/^@/, '');
  return (
    state.bots.find((b) => b.id.toLowerCase() === needle) ||
    state.bots.find((b) => b.id.toLowerCase() === `bot-${needle}`) ||
    state.bots.find((b) => b.name.toLowerCase() === needle) ||
    null
  );
}

export function findGroup(state, idOrName) {
  if (!idOrName) return null;
  const needle = String(idOrName).trim().toLowerCase();
  return (
    state.groups.find((g) => g.id.toLowerCase() === needle) ||
    state.groups.find((g) => g.name.toLowerCase() === needle) ||
    null
  );
}

export function findSection(state, idOrName) {
  if (!idOrName) return null;
  const needle = String(idOrName).trim().toLowerCase();
  return (
    (state.sections || []).find((s) => s.id.toLowerCase() === needle) ||
    (state.sections || []).find((s) => s.name.toLowerCase() === needle) ||
    null
  );
}

export function findThread(state, threadId) {
  if (!threadId) return null;
  const group = findGroup(state, threadId);
  if (group) return { type: 'group', thread: group, bot: null };
  const bot = findBot(state, threadId);
  if (bot) return { type: 'bot', thread: bot, bot };
  const needle = String(threadId).trim().toLowerCase();
  for (const b of state.bots || []) {
    const sub = (b.subthreads || []).find((st) => st.id.toLowerCase() === needle);
    if (sub) return { type: 'subthread', thread: sub, bot: b };
  }
  return null;
}

export function requireBot(state, botId) {
  const bot = findBot(state, botId);
  if (!bot) throw new Error(`Bot not found: ${botId}`);
  return bot;
}

export function requireThread(state, threadId) {
  const t = findThread(state, threadId);
  if (!t) throw new Error(`Conversation not found: ${threadId}`);
  return t;
}

// ---------------------------------------------------------------------------
// Sections (collapsible sidebar groupings for Bots)
// ---------------------------------------------------------------------------

export function upsertSection(input = {}) {
  return mutateState((state) => {
    const ts = nowIso();
    state.sections = Array.isArray(state.sections) ? state.sections : [];
    let section = input.id ? findSection(state, input.id) : null;

    if (!section) {
      const name = String(input.name || '')
        .trim()
        .slice(0, 40);
      if (!name) throw new Error('Section name is required.');
      if (state.sections.length >= MAX_SECTIONS) {
        throw new Error(`You can create up to ${MAX_SECTIONS} sections.`);
      }
      const duplicate = state.sections.find((s) => s.name.toLowerCase() === name.toLowerCase());
      if (duplicate) return duplicate;

      section = {
        id: shortId('sec'),
        name,
        instructions: String(input.instructions || '')
          .trim()
          .slice(0, 2000),
        leadBotId: input.leadBotId ? findBot(state, input.leadBotId)?.id || null : null,
        memories: [],
        collapsed: Boolean(input.collapsed),
        order: state.sections.length,
        createdAt: ts,
        updatedAt: ts
      };
      state.sections.push(section);
      return section;
    }

    if (input.name !== undefined) {
      const name = String(input.name || '')
        .trim()
        .slice(0, 40);
      if (!name) throw new Error('Section name cannot be empty.');
      section.name = name;
    }
    if (input.instructions !== undefined) {
      section.instructions = String(input.instructions || '')
        .trim()
        .slice(0, 2000);
    }
    if (input.leadBotId !== undefined) {
      section.leadBotId = input.leadBotId ? findBot(state, input.leadBotId)?.id || null : null;
    }
    if (input.collapsed !== undefined) section.collapsed = Boolean(input.collapsed);
    if (typeof input.order === 'number') section.order = input.order;
    section.updatedAt = ts;
    state.sections.sort((a, b) => a.order - b.order);
    return section;
  });
}

export function deleteSection(sectionId) {
  return mutateState((state) => {
    const target = findSection(state, sectionId);
    if (!target) throw new Error(`Section not found: ${sectionId}`);
    state.sections = (state.sections || []).filter((s) => s.id !== target.id);
    state.sections.forEach((s, idx) => {
      s.order = idx;
    });
    for (const bot of state.bots) {
      if (bot.sectionId === target.id) bot.sectionId = null;
    }
    for (const grp of state.groups || []) {
      if (grp.sectionId === target.id) grp.sectionId = null;
    }
    return target;
  });
}

export function reorderSections(orderedIds = []) {
  return mutateState((state) => {
    const ids = toStringList(orderedIds);
    const byId = new Map((state.sections || []).map((s) => [s.id, s]));
    const next = [];
    for (const id of ids) {
      const item = byId.get(id);
      if (item) {
        next.push(item);
        byId.delete(id);
      }
    }
    for (const rest of byId.values()) next.push(rest);
    next.forEach((s, idx) => {
      s.order = idx;
    });
    state.sections = next;
    return next;
  });
}

// ---------------------------------------------------------------------------
// Bots
// ---------------------------------------------------------------------------

const SAFE_BOT_ID_RE = /^bot-[a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?$/;
const SAFE_HEX_COLOR_RE = /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i;
const SAFE_MODEL_ID_RE = /^[a-z0-9][a-z0-9._-]{0,95}$/i;

export function isValidBotId(id) {
  return SAFE_BOT_ID_RE.test(String(id || ''));
}

export function sanitizeBotColor(raw, fallback = BOT_COLORS[0]) {
  const s = String(raw || '').trim();
  return SAFE_HEX_COLOR_RE.test(s) ? s : fallback;
}

export function sanitizeBotModel(raw, fallback = 'default') {
  const s = String(raw || '').trim();
  if (!s || s === 'default' || s === 'auto') return 'default';
  if (VALID_MODEL_TIERS.has(s) || (SAFE_MODEL_ID_RE.test(s) && s.includes('-'))) return s;
  return fallback;
}

function uniqueBotId(state, base) {
  let candidate = base.startsWith('bot-') ? base : `bot-${base}`;
  let n = 2;
  const root = candidate;
  while (state.bots.some((b) => b.id === candidate)) candidate = `${root}-${n++}`;
  return candidate;
}

function resolveSectionId(state, rawSectionId) {
  if (rawSectionId === null || rawSectionId === '') return null;
  const sec = findSection(state, rawSectionId);
  return sec ? sec.id : null;
}

function makeBot(state, input, ts = nowIso()) {
  const name = String(input.name || 'New Bot').trim() || 'New Bot';
  const label = String(input.label ?? input.role ?? '').trim();
  const id = input.id;
  const avatarSeed = String(input.avatarSeed || id || slugify(name));
  const mascot = BOT_MASCOTS.includes(input.mascot) ? input.mascot : BOT_MASCOTS[0];
  const color = sanitizeBotColor(input.color, colorFromSeed(avatarSeed) || BOT_COLORS[0]);
  const sectionId = input.sectionId ? resolveSectionId(state, input.sectionId) : null;

  return {
    id,
    templateId: input.templateId ? String(input.templateId).trim() : null,
    name,
    handle: `@${id}`,
    avatarSeed,
    mascot,
    avatar: String(input.avatar || '').trim(),
    color,
    label,
    role: label,
    sectionId,
    instructions: String(input.instructions || '').trim(),
    antiJobs: toStringList(input.antiJobs),
    approvalBoundaries: input.approvalBoundaries !== undefined ? toStringList(input.approvalBoundaries) : [],
    skills: toStringList(input.skills),
    tools: toStringList(input.tools).length ? toStringList(input.tools) : [...DEFAULT_TOOLS],
    model: sanitizeBotModel(input.model, 'default'),
    pinned: Boolean(input.pinned),
    hidden: Boolean(input.hidden),
    order: typeof input.order === 'number' && Number.isFinite(input.order) ? input.order : (state.bots || []).length,
    notifications: input.notifications !== false,
    onboardingDismissed: Boolean(input.instructions),
    status: 'idle',
    statusText: '',
    unreadCount: 0,
    lastReadMessageId: null,
    lastMessageAt: ts,
    subthreads: [],
    computerOverride: null,
    computer: {
      mode: COMPUTER_MODES.includes(input.computerMode || input.computer?.mode)
        ? input.computerMode || input.computer?.mode
        : 'workspace',
      status: 'idle',
      currentUrl: null,
      lastScreenPath: null,
      lastScreenAt: null,
      screenHistory: [],
      recentCommands: [],
      visitedOrigins: [],
      blockedOrigins: [],
      allowedPaths: [],
      mountedDirs: [],
      hostConsentGrantedAt: null,
      containerTarget: null
    },
    memories: [],
    archivedMemories: [],
    memoryJournal: [],
    suggestedIdeas: [],
    worklog: [],
    revisions: [],
    library: [],
    messages: [
      makeMessage({
        role: 'bot',
        fromBotId: id,
        text:
          String(input.greeting || '').trim() ||
          (String(input.instructions || '').trim()
            ? `Hey — I'm ${name}${label ? `, your ${label}` : ''}. I'm all set up and ready whenever you are.`
            : label
              ? `Hey — I'm ${name}, your ${label}. Tell me what you'd like me to focus on and how you prefer to work, and I'll remember it.`
              : `Hey — I'm ${name}. What would you like me to help you with? Tell me your goals or preferences and I'll remember them.`),
        timestamp: ts
      })
    ],
    conversations: [],
    activeConversationId: null,
    createdAt: ts,
    updatedAt: ts
  };
}

export function upsertBot(input = {}) {
  return mutateState((state) => {
    const ts = nowIso();
    let bot = input.id ? findBot(state, input.id) : null;
    if (!bot) {
      const rawCustomId = input.id !== undefined && input.id !== null ? String(input.id).trim() : '';
      if (
        rawCustomId &&
        (/[/\\]|\.\./.test(rawCustomId) || (rawCustomId.startsWith('bot-') && !isValidBotId(rawCustomId)))
      ) {
        throw new Error(
          `Invalid Bot ID "${rawCustomId}". Bot IDs must use only lowercase letters, numbers, and hyphens.`
        );
      }
      const id =
        rawCustomId && isValidBotId(rawCustomId) && !findBot(state, rawCustomId)
          ? rawCustomId
          : uniqueBotId(state, slugify(input.name || 'bot'));
      bot = makeBot(state, { ...input, id }, ts);
      if (bot.computer.mode !== 'off') {
        try {
          const bDir = getBotComputerDir(bot.id);
          getSharedComputerDir();
          for (const sub of ['downloads', 'scripts', 'outputs']) mkdirSync(join(bDir, sub), { recursive: true });
        } catch {
          // ignore best-effort directory setup
        }
      }
      state.bots.push(bot);
      state.defaultBotSeeded = true;
      return bot;
    }

    const prevSnapshot = {
      label: bot.label || '',
      instructions: bot.instructions || '',
      antiJobs: [...(bot.antiJobs || [])],
      approvalBoundaries: [...(bot.approvalBoundaries || [])]
    };

    if (input.name !== undefined && String(input.name).trim()) bot.name = String(input.name).trim();
    if (input.mascot !== undefined && BOT_MASCOTS.includes(input.mascot)) bot.mascot = input.mascot;
    if (input.avatar !== undefined) bot.avatar = String(input.avatar).trim();
    if (input.color !== undefined && String(input.color).trim()) {
      bot.color = sanitizeBotColor(input.color, bot.color || BOT_COLORS[0]);
    }
    if (input.sectionId !== undefined) bot.sectionId = resolveSectionId(state, input.sectionId);

    const label = input.label !== undefined ? input.label : input.role;
    if (label !== undefined) {
      bot.label = String(label).trim();
      bot.role = bot.label;
    }
    if (input.instructions !== undefined) {
      bot.instructions = String(input.instructions).trim();
      if (bot.instructions) bot.onboardingDismissed = true;
    }
    if (input.antiJobs !== undefined) bot.antiJobs = toStringList(input.antiJobs);
    if (input.approvalBoundaries !== undefined) bot.approvalBoundaries = toStringList(input.approvalBoundaries);
    if (input.skills !== undefined) bot.skills = toStringList(input.skills);
    if (input.tools !== undefined && toStringList(input.tools).length) bot.tools = toStringList(input.tools);
    if (input.model !== undefined) {
      const prevModel = bot.model;
      bot.model = sanitizeBotModel(input.model, prevModel || 'default');
      if (prevModel !== bot.model) {
        bot.activeConversationId = null;
        for (const st of bot.subthreads || []) st.activeConversationId = null;
      }
    }
    if (input.pinned !== undefined) bot.pinned = Boolean(input.pinned);
    if (input.hidden !== undefined) bot.hidden = Boolean(input.hidden);
    if (input.notifications !== undefined) bot.notifications = Boolean(input.notifications);
    if (input.onboardingDismissed !== undefined) bot.onboardingDismissed = Boolean(input.onboardingDismissed);
    if (input.status !== undefined && ['idle', 'working', 'waiting'].includes(input.status)) bot.status = input.status;
    if (input.computerMode !== undefined && COMPUTER_MODES.includes(input.computerMode)) {
      bot.computer.mode = input.computerMode;
    }

    const changedFields = [];
    if (prevSnapshot.label !== bot.label) changedFields.push('role');
    if (prevSnapshot.instructions !== bot.instructions) changedFields.push('instructions');
    if (JSON.stringify(prevSnapshot.antiJobs) !== JSON.stringify(bot.antiJobs)) changedFields.push('never-do');
    if (JSON.stringify(prevSnapshot.approvalBoundaries) !== JSON.stringify(bot.approvalBoundaries))
      changedFields.push('ask-first');

    if (
      changedFields.length > 0 &&
      !input.skipRevision &&
      (prevSnapshot.instructions ||
        prevSnapshot.label ||
        prevSnapshot.antiJobs.length ||
        prevSnapshot.approvalBoundaries.length)
    ) {
      bot.revisions = Array.isArray(bot.revisions) ? bot.revisions : [];
      bot.revisions.unshift({
        id: shortId('rev'),
        timestamp: ts,
        summary: `Updated ${changedFields.join(', ')}`,
        ...prevSnapshot
      });
      if (bot.revisions.length > MAX_BOT_REVISIONS) bot.revisions.length = MAX_BOT_REVISIONS;
    }

    bot.updatedAt = ts;
    return bot;
  });
}

export function restoreBotRevision(botId, revisionId) {
  return mutateState((state) => {
    const bot = requireBot(state, botId);
    const rev = (bot.revisions || []).find((r) => r.id === revisionId);
    if (!rev) throw new Error(`Revision not found: ${revisionId}`);
    const ts = nowIso();
    bot.revisions.unshift({
      id: shortId('rev'),
      timestamp: ts,
      summary: `Before restoring ${rev.id}`,
      label: bot.label || '',
      instructions: bot.instructions || '',
      antiJobs: [...(bot.antiJobs || [])],
      approvalBoundaries: [...(bot.approvalBoundaries || [])]
    });
    if (bot.revisions.length > MAX_BOT_REVISIONS) bot.revisions.length = MAX_BOT_REVISIONS;
    bot.label = rev.label || '';
    bot.role = bot.label;
    bot.instructions = rev.instructions || '';
    bot.antiJobs = [...(rev.antiJobs || [])];
    bot.approvalBoundaries = [...(rev.approvalBoundaries || [])];
    bot.updatedAt = ts;
    return bot;
  });
}

export function previewBotReset(botId, state = loadState()) {
  const bot = requireBot(state, botId);
  const routines = (state.routines || []).filter((r) => r.botId === bot.id);
  return {
    botId: bot.id,
    botName: bot.name,
    messageCount: (bot.messages || []).length,
    conversationCount: (bot.conversations || []).length,
    preservedMemories: (bot.memories || []).length,
    preservedRoutines: routines.length,
    preservedSkills: (bot.skills || []).length
  };
}

export function cloneBot(sourceBotId, { newName, newRole } = {}) {
  return mutateState((state) => {
    const source = requireBot(state, sourceBotId);
    const ts = nowIso();
    const name = String(newName || `${source.name} copy`).trim();
    const id = uniqueBotId(state, slugify(name));
    const bot = makeBot(
      state,
      {
        id,
        name,
        mascot: source.mascot,
        avatar: source.avatar,
        color: source.color,
        sectionId: source.sectionId,
        label: newRole !== undefined ? newRole : source.label,
        instructions: source.instructions,
        antiJobs: source.antiJobs,
        approvalBoundaries: source.approvalBoundaries,
        skills: source.skills,
        tools: source.tools,
        model: source.model
      },
      ts
    );
    state.bots.push(bot);
    for (const r of state.routines.filter((x) => x.botId === source.id)) {
      state.routines.push({
        ...r,
        id: shortId('routine'),
        botId: bot.id,
        webhookKey: newWebhookKey(),
        enabled: false,
        history: [],
        runCount: 0,
        lastRunAt: null,
        lastRunStatus: 'never',
        lastConversationId: null,
        lastFiredSlot: null,
        createdAt: ts,
        updatedAt: ts
      });
    }
    return bot;
  });
}

export function deleteBot(botId) {
  return mutateState((state) => {
    const target = requireBot(state, botId);
    state.defaultBotSeeded = true;
    state.bots = state.bots.filter((b) => b.id !== target.id);
    state.routines = state.routines.filter((r) => r.botId !== target.id);
    state.approvals = state.approvals.filter((a) => a.botId !== target.id);
    state.takeovers = (state.takeovers || []).filter((tk) => tk.botId !== target.id);
    state.questions = (state.questions || []).filter((q) => q.botId !== target.id);
    for (const [convId, binding] of Object.entries(state.conversationBindings)) {
      if (binding?.botId === target.id) delete state.conversationBindings[convId];
    }
    for (const s of state.sections || []) {
      if (s.leadBotId === target.id) s.leadBotId = null;
    }
    for (const g of state.groups) {
      g.memberIds = g.memberIds.filter((id) => id !== target.id);
      g.pausedBotIds = (g.pausedBotIds || []).filter((id) => id !== target.id);
      if (g.leadBotId === target.id) g.leadBotId = g.memberIds[0] || null;
      delete g.conversations[target.id];
    }
    state.groups = state.groups.filter((g) => g.memberIds.length >= 1);
    return target;
  });
}

export function resetBotConversation(botId) {
  return mutateState((state) => {
    const bot = requireBot(state, botId);
    const ts = nowIso();
    bot.activeConversationId = null;
    bot.messages = [
      makeMessage({
        role: 'bot',
        fromBotId: bot.id,
        text: `Fresh start. I still remember what you've told me. What's next?`,
        timestamp: ts
      })
    ];
    bot.unreadCount = 0;
    bot.status = 'idle';
    bot.statusText = '';
    bot.updatedAt = ts;
    return bot;
  });
}

// ---------------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------------

export function upsertGroup(input = {}) {
  return mutateState((state) => {
    const ts = nowIso();
    const memberIds = Array.from(
      new Set(
        toStringList(input.memberIds)
          .map((id) => findBot(state, id)?.id)
          .filter(Boolean)
      )
    );
    let group = input.id ? findGroup(state, input.id) : null;
    if (
      input.memberIds !== undefined &&
      (memberIds.length < MIN_GROUP_MEMBERS || memberIds.length > MAX_GROUP_MEMBERS)
    ) {
      throw new Error(`A group chat needs ${MIN_GROUP_MEMBERS} to ${MAX_GROUP_MEMBERS} Bots.`);
    }
    if (!group) {
      if (!memberIds.length) throw new Error(`A group chat needs ${MIN_GROUP_MEMBERS} to ${MAX_GROUP_MEMBERS} Bots.`);
      const names = memberIds.map((id) => findBot(state, id).name);
      const sectionId = input.sectionId ? resolveSectionId(state, input.sectionId) : null;
      const responderMode = ['smart', 'lead', 'mentions', 'everyone'].includes(input.responderMode)
        ? input.responderMode
        : 'everyone';
      const leadBotId =
        input.leadBotId && memberIds.includes(findBot(state, input.leadBotId)?.id)
          ? findBot(state, input.leadBotId).id
          : memberIds[0];
      group = {
        id: shortId('grp'),
        name: String(input.name || '').trim() || names.join(', '),
        sectionId,
        instructions: String(input.instructions || '')
          .trim()
          .slice(0, 2000),
        responderMode,
        leadBotId,
        pausedBotIds: [],
        memberIds,
        messages: [
          makeMessage({ role: 'event', kind: 'system', text: `${names.join(', ')} are in this group.`, timestamp: ts })
        ],
        conversations: {},
        unreadCount: 0,
        lastReadMessageId: null,
        pinned: Boolean(input.pinned),
        order:
          typeof input.order === 'number' && Number.isFinite(input.order) ? input.order : (state.groups || []).length,
        lastMessageAt: ts,
        createdAt: ts,
        updatedAt: ts
      };
      state.groups.push(group);
      return group;
    }
    if (input.name !== undefined && String(input.name).trim()) group.name = String(input.name).trim();
    if (input.sectionId !== undefined) group.sectionId = resolveSectionId(state, input.sectionId);
    if (input.instructions !== undefined)
      group.instructions = String(input.instructions || '')
        .trim()
        .slice(0, 2000);
    if (input.responderMode !== undefined && ['smart', 'lead', 'mentions', 'everyone'].includes(input.responderMode)) {
      group.responderMode = input.responderMode;
    }
    if (input.memberIds !== undefined) {
      const removed = group.memberIds.filter((id) => !memberIds.includes(id));
      group.memberIds = memberIds;
      group.pausedBotIds = (group.pausedBotIds || []).filter((id) => memberIds.includes(id));
      if (!memberIds.includes(group.leadBotId)) group.leadBotId = memberIds[0] || null;
      for (const id of removed) delete group.conversations[id];
    }
    if (input.leadBotId !== undefined) {
      const candidate = input.leadBotId ? findBot(state, input.leadBotId)?.id : null;
      group.leadBotId = candidate && group.memberIds.includes(candidate) ? candidate : group.memberIds[0] || null;
    }
    if (input.pausedBotIds !== undefined) {
      group.pausedBotIds = Array.from(
        new Set(
          toStringList(input.pausedBotIds)
            .map((id) => findBot(state, id)?.id)
            .filter((id) => id && group.memberIds.includes(id))
        )
      );
    }
    if (input.pinned !== undefined) group.pinned = Boolean(input.pinned);
    group.updatedAt = ts;
    return group;
  });
}

export function reorderThreads({ orderedIds = [], draggedId = null, sectionId = undefined, pinned = undefined } = {}) {
  return mutateState((state) => {
    const ts = nowIso();
    const byId = new Map();
    for (const b of state.bots || []) byId.set(b.id, b);
    for (const g of state.groups || []) byId.set(g.id, g);

    if (draggedId && byId.has(draggedId)) {
      const target = byId.get(draggedId);
      if (sectionId !== undefined) {
        target.sectionId = resolveSectionId(state, sectionId);
      }
      if (pinned !== undefined) {
        target.pinned = Boolean(pinned);
      }
      target.updatedAt = ts;
    }

    const ids = toStringList(orderedIds);
    ids.forEach((id, idx) => {
      const item = byId.get(id);
      if (item) {
        item.order = idx;
        item.updatedAt = ts;
      }
    });

    return { orderedIds: ids };
  });
}

export function deleteGroup(groupId) {
  return mutateState((state) => {
    const group = findGroup(state, groupId);
    if (!group) throw new Error(`Group not found: ${groupId}`);
    state.groups = state.groups.filter((g) => g.id !== group.id);
    for (const [convId, binding] of Object.entries(state.conversationBindings)) {
      if (binding?.groupId === group.id) delete state.conversationBindings[convId];
    }
    return group;
  });
}
