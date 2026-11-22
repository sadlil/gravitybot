// Bot memory, shared memory, worklog, library, bindings, audit log, settings, and rules.

import {
  MAX_AUDIT_ENTRIES,
  MAX_CONVERSATION_BINDINGS,
  MAX_CONVERSATIONS_PER_BOT,
  MAX_LIBRARY_ITEMS,
  MAX_MEMORIES_PER_BOT,
  MAX_TURNS_PER_BINDING,
  MAX_WORKLOG_ENTRIES,
  MEMORY_CATEGORIES,
  SHARED_CATEGORIES
} from '../core/constants.mjs';
import { nowIso, shortId, slugify } from '../core/utils.mjs';
import { mutateState } from './persistence.mjs';
import { findBot, requireBot } from './bots.mjs';

export function addBotMemory(botId, { category = 'fact', content, pinned = false, source = 'agent' } = {}) {
  return mutateState((state) => {
    const bot = requireBot(state, botId);
    const text = String(content || '').trim();
    if (!text) throw new Error('Memory content cannot be empty');
    const existing = bot.memories.find((m) => m.content.toLowerCase() === text.toLowerCase());
    if (existing) {
      existing.updatedAt = nowIso();
      if (pinned) existing.pinned = true;
      return existing;
    }
    const ts = nowIso();
    const entry = {
      id: shortId('mem'),
      category: MEMORY_CATEGORIES.has(category) ? category : 'fact',
      content: text,
      pinned: Boolean(pinned),
      source: String(source || 'agent'),
      createdAt: ts,
      updatedAt: ts
    };
    bot.memories.unshift(entry);
    if (bot.memories.length > MAX_MEMORIES_PER_BOT) bot.memories.length = MAX_MEMORIES_PER_BOT;
    bot.updatedAt = ts;
    return entry;
  });
}

export function updateBotMemory(botId, memoryId, patch = {}) {
  return mutateState((state) => {
    const bot = requireBot(state, botId);
    const mem = bot.memories.find((m) => m.id === memoryId);
    if (!mem) throw new Error(`Memory ${memoryId} not found on ${bot.name}`);
    if (patch.content !== undefined && String(patch.content).trim()) mem.content = String(patch.content).trim();
    if (patch.category !== undefined && MEMORY_CATEGORIES.has(patch.category)) mem.category = patch.category;
    if (patch.pinned !== undefined) mem.pinned = Boolean(patch.pinned);
    mem.updatedAt = nowIso();
    return mem;
  });
}

export function deleteBotMemory(botId, memoryId) {
  return mutateState((state) => {
    const bot = requireBot(state, botId);
    const idx = bot.memories.findIndex((m) => m.id === memoryId);
    if (idx === -1) throw new Error(`Memory ${memoryId} not found on ${bot.name}`);
    return bot.memories.splice(idx, 1)[0];
  });
}

export function upsertSharedMemory({ id, key, category, content, authorBotId, pinned } = {}) {
  return mutateState((state) => {
    const ts = nowIso();
    const normKey = slugify(key || String(content || '').slice(0, 32) || 'shared-note');
    let item = state.sharedMemory.find((m) => (id && m.id === id) || (!id && m.key === normKey));
    if (!item) {
      const text = String(content || '').trim();
      if (!text) throw new Error('Shared memory content cannot be empty');
      item = {
        id: shortId('shared'),
        key: normKey,
        category: SHARED_CATEGORIES.has(category) ? category : 'about-you',
        content: text,
        authorBotId: authorBotId || 'user',
        pinned: Boolean(pinned),
        updatedAt: ts
      };
      state.sharedMemory.unshift(item);
    } else {
      if (key !== undefined) item.key = normKey;
      if (category !== undefined && SHARED_CATEGORIES.has(category)) item.category = category;
      if (content !== undefined && String(content).trim()) item.content = String(content).trim();
      if (authorBotId !== undefined) item.authorBotId = authorBotId;
      if (pinned !== undefined) item.pinned = Boolean(pinned);
      item.updatedAt = ts;
    }
    return item;
  });
}

export function deleteSharedMemory(idOrKey) {
  return mutateState((state) => {
    const idx = state.sharedMemory.findIndex((m) => m.id === idOrKey || m.key === idOrKey);
    if (idx === -1) throw new Error(`Shared memory not found: ${idOrKey}`);
    return state.sharedMemory.splice(idx, 1)[0];
  });
}

export function appendBotWorklog(botId, { type = 'task', title, summary, status = 'completed', conversationId = null } = {}) {
  return mutateState((state) => {
    const bot = requireBot(state, botId);
    const entry = {
      id: shortId('log'),
      timestamp: nowIso(),
      type: String(type || 'task'),
      title: String(title || 'Activity').trim().slice(0, 160),
      summary: String(summary || '').trim().slice(0, 600),
      status: String(status || 'completed'),
      conversationId: conversationId || null
    };
    bot.worklog.unshift(entry);
    if (bot.worklog.length > MAX_WORKLOG_ENTRIES) bot.worklog.length = MAX_WORKLOG_ENTRIES;
    return entry;
  });
}

export function updateBotWorklog(botId, worklogId, patch = {}) {
  return mutateState((state) => {
    const bot = findBot(state, botId);
    if (!bot || !Array.isArray(bot.worklog)) return null;
    const entry =
      (worklogId && bot.worklog.find((w) => w.id === worklogId)) ||
      (patch.conversationId && bot.worklog.find((w) => w.conversationId === patch.conversationId && w.status === 'in_progress')) ||
      null;
    if (!entry) return null;
    if (patch.status) entry.status = String(patch.status);
    if (patch.summary !== undefined && String(patch.summary).trim()) {
      entry.summary = String(patch.summary).trim().slice(0, 600);
    }
    if (patch.conversationId) entry.conversationId = patch.conversationId;
    entry.updatedAt = nowIso();
    return entry;
  });
}

function pruneConversationBindings(state) {
  const entries = Object.entries(state.conversationBindings || {});
  if (entries.length <= MAX_CONVERSATION_BINDINGS) return;
  const removable = entries
    .filter(([, b]) => !(b?.turns || []).some((t) => t.status === 'running'))
    .sort((a, b) => Date.parse(a[1]?.lastActiveAt || 0) - Date.parse(b[1]?.lastActiveAt || 0));
  const excess = entries.length - MAX_CONVERSATION_BINDINGS;
  for (let i = 0; i < excess && i < removable.length; i++) {
    delete state.conversationBindings[removable[i][0]];
  }
}

export function addLibraryItems(state, botId, items = []) {
  const bot = findBot(state, botId);
  if (!bot) return [];
  const added = [];
  for (const item of items) {
    const target = item.path || item.url;
    if (!target) continue;
    const existing = bot.library.find((x) => (x.path || x.url) === target);
    if (existing) {
      existing.updatedAt = nowIso();
      continue;
    }
    const entry = {
      id: shortId('lib'),
      kind: item.kind || (item.url ? 'link' : 'file'),
      title: String(item.title || target).slice(0, 200),
      path: item.path || null,
      url: item.url || null,
      conversationId: item.conversationId || null,
      pinned: false,
      createdAt: nowIso()
    };
    bot.library.unshift(entry);
    added.push(entry);
  }
  if (bot.library.length > MAX_LIBRARY_ITEMS) bot.library.length = MAX_LIBRARY_ITEMS;
  return added;
}

export function pinLibraryItem(botId, itemId, pinned = true) {
  return mutateState((state) => {
    const bot = requireBot(state, botId);
    const item = bot.library.find((x) => x.id === itemId);
    if (!item) throw new Error(`Library item not found: ${itemId}`);
    item.pinned = Boolean(pinned);
    return item;
  });
}

export function bindConversation(conversationId, fields = {}) {
  if (!conversationId) return null;
  return mutateState((state) => {
    const bot = requireBot(state, fields.botId);
    const ts = nowIso();
    const existing = state.conversationBindings[conversationId] || {};
    const binding = {
      ...existing,
      botId: bot.id,
      groupId: fields.groupId !== undefined ? fields.groupId : existing.groupId || null,
      kind: fields.kind || existing.kind || 'direct',
      background: fields.background !== undefined ? Boolean(fields.background) : existing.background !== undefined ? existing.background : true,
      trigger: fields.trigger || existing.trigger || 'chat',
      title: fields.title || existing.title || `[Bot] ${bot.name}`,
      transcriptPath: fields.transcriptPath || existing.transcriptPath || null,
      personaDigest: fields.personaDigest !== undefined ? fields.personaDigest : existing.personaDigest || null,
      boundAt: existing.boundAt || ts,
      lastActiveAt: ts,
      turns: Array.isArray(existing.turns) ? existing.turns.slice(-MAX_TURNS_PER_BINDING) : []
    };
    state.conversationBindings[conversationId] = binding;
    pruneConversationBindings(state);
    const convo = bot.conversations.find((c) => c.conversationId === conversationId);
    if (convo) {
      convo.lastActiveAt = ts;
    } else {
      bot.conversations.unshift({
        conversationId,
        title: binding.title,
        startedAt: ts,
        lastActiveAt: ts,
        trigger: binding.trigger,
        kind: binding.kind
      });
      if (bot.conversations.length > MAX_CONVERSATIONS_PER_BOT) bot.conversations.length = MAX_CONVERSATIONS_PER_BOT;
    }
    return binding;
  });
}

export function bindConversationToBot(conversationId, botId, { title, trigger = 'manual', background, transcriptPath = null } = {}) {
  return bindConversation(conversationId, {
    botId,
    title,
    trigger,
    transcriptPath,
    background: background !== undefined ? background : !['mention', 'mcp_activate', 'studio_bind'].includes(trigger)
  });
}

export function recordAuditEvent({ botId, conversationId, toolName, target, decision, reason }) {
  return mutateState((state) => {
    const entry = {
      id: shortId('audit'),
      timestamp: nowIso(),
      botId: botId || null,
      conversationId: conversationId || null,
      toolName: String(toolName || ''),
      target: String(target || '').slice(0, 300),
      decision: String(decision || 'allow'),
      reason: String(reason || '')
    };
    state.auditLog.unshift(entry);
    if (state.auditLog.length > MAX_AUDIT_ENTRIES) state.auditLog.length = MAX_AUDIT_ENTRIES;
    return entry;
  });
}

export function updateSettings(patch = {}) {
  return mutateState((state) => {
    const s = state.settings;
    if (['system', 'light', 'dark'].includes(patch.appearance)) s.appearance = patch.appearance;
    if (['simple', 'advanced'].includes(patch.interfaceMode)) s.interfaceMode = patch.interfaceMode;
    if (patch.autoReview !== undefined) s.autoReview = Boolean(patch.autoReview);
    if (patch.timezone !== undefined) s.timezone = String(patch.timezone || 'auto');
    if (patch.everyBotRules !== undefined) s.everyBotRules = String(patch.everyBotRules || '').trim().slice(0, 2000);
    return s;
  });
}

export function upsertCustomRule({ id, description, pattern, action = 'ask', botId = null, source = 'user' } = {}) {
  return mutateState((state) => {
    const desc = String(description || pattern || '').trim();
    if (!desc) throw new Error('Describe the action this rule applies to.');
    const scopedBot = botId ? findBot(state, botId)?.id || null : null;
    let rule = id ? state.settings.customRules.find((r) => r.id === id) : null;
    if (!rule) {
      rule = {
        id: shortId('rule'),
        description: desc,
        pattern: String(pattern || desc).trim(),
        action: action === 'allow' ? 'allow' : 'ask',
        botId: scopedBot,
        source,
        createdAt: nowIso()
      };
      state.settings.customRules.push(rule);
    } else {
      rule.description = desc;
      if (pattern !== undefined) rule.pattern = String(pattern || desc).trim();
      rule.action = action === 'allow' ? 'allow' : 'ask';
      rule.botId = scopedBot;
    }
    return rule;
  });
}

export function deleteCustomRule(id) {
  return mutateState((state) => {
    const idx = state.settings.customRules.findIndex((r) => r.id === id);
    if (idx === -1) throw new Error(`Rule not found: ${id}`);
    return state.settings.customRules.splice(idx, 1)[0];
  });
}
