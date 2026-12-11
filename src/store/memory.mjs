// Bot memory, shared memory, worklog, library, bindings, audit log, settings, and rules.

import { createHash } from 'node:crypto';
import {
  MAX_ARCHIVED_MEMORIES,
  MAX_AUDIT_ENTRIES,
  MAX_CONVERSATION_BINDINGS,
  MAX_CONVERSATIONS_PER_BOT,
  MAX_FORGOTTEN_HASHES,
  MAX_LIBRARY_ITEMS,
  MAX_MEMORIES_PER_BOT,
  MAX_MEMORY_JOURNAL,
  MAX_TURNS_PER_BINDING,
  MAX_WORKLOG_ENTRIES,
  MEMORY_CATEGORIES,
  SECTION_MEMORY_CATEGORIES,
  SHARED_CATEGORIES
} from '../core/constants.mjs';
import { nowIso, shortId, slugify } from '../core/utils.mjs';
import { mutateState } from './persistence.mjs';
import { findBot, findSection, requireBot } from './bots.mjs';

const SECRET_PATTERNS = [
  /\bsk-[A-Za-z0-9_-]{16,}\b/g,
  /\b[srp]k_(?:live|test)_[0-9A-Za-z]{16,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{24,}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}\b/g,
  /\bya29\.[0-9A-Za-z._-]{20,}\b/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
  /\bnpm_[A-Za-z0-9]{20,}\b/g,
  /\bpypi-[A-Za-z0-9_-]{24,}\b/g,
  /\bgbw_[a-f0-9]{24,}\b/gi,
  /\bxox[baprs]-[0-9A-Za-z-]{16,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}\b/gi,
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
  /\b(?:postgres|postgresql|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s"'`]+/gi
];

export function redactSecrets(input) {
  let out = String(input || '');
  let redacted = false;
  for (const re of SECRET_PATTERNS) {
    out = out.replace(re, (m) => {
      redacted = true;
      return /^Bearer\s+/i.test(m) ? 'Bearer [redacted-secret]' : '[redacted-secret]';
    });
  }
  return { text: out.trim(), redacted };
}

export function memoryFingerprint(content) {
  const norm = String(content || '')
    .toLowerCase()
    .replace(/\buntil\s+\d{4}-\d{2}-\d{2}\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return createHash('sha1').update(norm).digest('hex').slice(0, 16);
}

export function parseMemoryExpiry(content, explicitExpiresAt = null) {
  if (explicitExpiresAt && /^\d{4}-\d{2}-\d{2}$/.test(String(explicitExpiresAt).trim())) {
    return String(explicitExpiresAt).trim();
  }
  const m = /\buntil\s+(\d{4}-\d{2}-\d{2})\b/i.exec(String(content || ''));
  return m ? m[1] : null;
}

function recordForgottenHash(state, content) {
  const fp = memoryFingerprint(content);
  if (!fp) return;
  state.forgottenHashes = Array.isArray(state.forgottenHashes) ? state.forgottenHashes : [];
  if (!state.forgottenHashes.includes(fp)) {
    state.forgottenHashes.unshift(fp);
    if (state.forgottenHashes.length > MAX_FORGOTTEN_HASHES) state.forgottenHashes.length = MAX_FORGOTTEN_HASHES;
  }
}

function clearForgottenHash(state, content) {
  const fp = memoryFingerprint(content);
  if (!fp || !Array.isArray(state.forgottenHashes)) return;
  state.forgottenHashes = state.forgottenHashes.filter((h) => h !== fp);
}

export function isForgottenMemory(state, content) {
  const fp = memoryFingerprint(content);
  return Boolean(fp && Array.isArray(state?.forgottenHashes) && state.forgottenHashes.includes(fp));
}

function pushMemoryJournal(bot, entry) {
  bot.memoryJournal = Array.isArray(bot.memoryJournal) ? bot.memoryJournal : [];
  bot.memoryJournal.unshift({
    id: shortId('mj'),
    timestamp: nowIso(),
    ...entry
  });
  if (bot.memoryJournal.length > MAX_MEMORY_JOURNAL) bot.memoryJournal.length = MAX_MEMORY_JOURNAL;
}

export function addBotMemory(
  botId,
  {
    category = 'fact',
    topic = '',
    content,
    pinned = false,
    enabled = true,
    reviewState = 'confirmed',
    expiresAt = null,
    provenance = null,
    source = 'agent'
  } = {}
) {
  return mutateState((state) => {
    const bot = requireBot(state, botId);
    const { text } = redactSecrets(content);
    if (!text) throw new Error('Memory content cannot be empty');

    const isBackgroundSource = source === 'upkeep' || source === 'dream';
    if (isBackgroundSource && isForgottenMemory(state, text)) {
      return null;
    }
    if (!isBackgroundSource) {
      clearForgottenHash(state, text);
    }

    const existing = bot.memories.find((m) => m.content.toLowerCase() === text.toLowerCase());
    if (existing) {
      existing.updatedAt = nowIso();
      if (pinned) existing.pinned = true;
      if (!isBackgroundSource && existing.reviewState === 'unreviewed') existing.reviewState = 'confirmed';
      return existing;
    }

    const ts = nowIso();
    const entry = {
      id: shortId('mem'),
      category: MEMORY_CATEGORIES.has(category) ? category : 'fact',
      topic: topic ? slugify(topic) : '',
      content: text,
      pinned: Boolean(pinned),
      enabled: enabled !== false,
      reviewState: reviewState === 'unreviewed' ? 'unreviewed' : 'confirmed',
      expiresAt: parseMemoryExpiry(text, expiresAt),
      provenance: provenance && typeof provenance === 'object' ? provenance : null,
      source: String(source || 'agent'),
      createdAt: ts,
      updatedAt: ts
    };
    bot.memories.unshift(entry);
    if (bot.memories.length > MAX_MEMORIES_PER_BOT) {
      const overflow = bot.memories.splice(MAX_MEMORIES_PER_BOT);
      bot.archivedMemories = [
        ...overflow.map((o) => ({ ...o, archivedAt: ts, archivedReason: 'overflow' })),
        ...(bot.archivedMemories || [])
      ].slice(0, MAX_ARCHIVED_MEMORIES);
    }
    pushMemoryJournal(bot, {
      action: 'added',
      source,
      summary: `Added: "${text.slice(0, 68)}"`,
      revert: { type: 'remove', memoryId: entry.id }
    });
    bot.updatedAt = ts;
    return entry;
  });
}

export function updateBotMemory(botId, memoryId, patch = {}) {
  return mutateState((state) => {
    const bot = requireBot(state, botId);
    const mem = bot.memories.find((m) => m.id === memoryId);
    if (!mem) throw new Error(`Memory ${memoryId} not found on ${bot.name}`);
    const previous = JSON.parse(JSON.stringify(mem));

    if (patch.content !== undefined && String(patch.content).trim()) {
      mem.content = redactSecrets(patch.content).text;
      mem.expiresAt = parseMemoryExpiry(mem.content, patch.expiresAt ?? mem.expiresAt);
    } else if (patch.expiresAt !== undefined) {
      mem.expiresAt = patch.expiresAt ? parseMemoryExpiry('', patch.expiresAt) : null;
    }
    if (patch.category !== undefined && MEMORY_CATEGORIES.has(patch.category)) mem.category = patch.category;
    if (patch.topic !== undefined) mem.topic = patch.topic ? slugify(patch.topic) : '';
    if (patch.pinned !== undefined) mem.pinned = Boolean(patch.pinned);
    if (patch.enabled !== undefined) mem.enabled = Boolean(patch.enabled);
    if (patch.reviewState !== undefined && ['confirmed', 'unreviewed'].includes(patch.reviewState)) {
      mem.reviewState = patch.reviewState;
    }
    mem.updatedAt = nowIso();
    pushMemoryJournal(bot, {
      action: 'updated',
      source: patch.source || 'studio',
      summary: `Updated: "${mem.content.slice(0, 68)}"`,
      revert: { type: 'replace', previous }
    });
    return mem;
  });
}

export function confirmBotMemory(botId, memoryId) {
  return updateBotMemory(botId, memoryId, { reviewState: 'confirmed', enabled: true, source: 'confirm' });
}

export function deleteBotMemory(botId, memoryId) {
  return mutateState((state) => {
    const bot = requireBot(state, botId);
    const idx = bot.memories.findIndex((m) => m.id === memoryId);
    if (idx === -1) throw new Error(`Memory ${memoryId} not found on ${bot.name}`);
    const removed = bot.memories.splice(idx, 1)[0];
    recordForgottenHash(state, removed.content);
    pushMemoryJournal(bot, {
      action: 'deleted',
      source: 'user',
      summary: `Removed: "${removed.content.slice(0, 68)}"`,
      revert: { type: 'restore', entry: removed }
    });
    return removed;
  });
}

export function revertBotMemoryJournal(botId, journalId) {
  return mutateState((state) => {
    const bot = requireBot(state, botId);
    const j = (bot.memoryJournal || []).find((x) => x.id === journalId);
    if (!j || j.reverted) throw new Error(`Journal entry not found or already reverted: ${journalId}`);
    const rev = j.revert || {};
    if (rev.type === 'remove' && rev.memoryId) {
      bot.memories = bot.memories.filter((m) => m.id !== rev.memoryId);
    } else if (rev.type === 'replace' && rev.previous) {
      const idx = bot.memories.findIndex((m) => m.id === rev.previous.id);
      if (idx >= 0) bot.memories[idx] = { ...rev.previous, updatedAt: nowIso() };
      else bot.memories.unshift({ ...rev.previous, updatedAt: nowIso() });
    } else if (rev.type === 'restore' && rev.entry) {
      clearForgottenHash(state, rev.entry.content);
      if (!bot.memories.some((m) => m.id === rev.entry.id)) {
        bot.memories.unshift({ ...rev.entry, updatedAt: nowIso() });
      }
    }
    j.reverted = true;
    j.revertedAt = nowIso();
    bot.updatedAt = nowIso();
    return { journal: j, memories: bot.memories };
  });
}

export function upsertSectionMemory({
  sectionId,
  id,
  key,
  category = 'convention',
  content,
  authorBotId = 'user',
  pinned = false
} = {}) {
  return mutateState((state) => {
    const section = findSection(state, sectionId);
    if (!section) throw new Error(`Section not found: ${sectionId}`);
    section.memories = Array.isArray(section.memories) ? section.memories : [];
    const ts = nowIso();
    const { text } = redactSecrets(content);
    const normKey = slugify(key || text.slice(0, 32) || 'section-note');
    let item = section.memories.find((m) => (id && m.id === id) || (!id && m.key === normKey));
    if (!item) {
      if (!text) throw new Error('Section memory content cannot be empty');
      clearForgottenHash(state, text);
      item = {
        id: shortId('secmem'),
        key: normKey,
        category: SECTION_MEMORY_CATEGORIES.has(category) ? category : 'convention',
        content: text,
        authorBotId,
        pinned: Boolean(pinned),
        enabled: true,
        updatedAt: ts
      };
      section.memories.unshift(item);
    } else {
      if (key !== undefined) item.key = normKey;
      if (category !== undefined && SECTION_MEMORY_CATEGORIES.has(category)) item.category = category;
      if (content !== undefined && text) item.content = text;
      if (pinned !== undefined) item.pinned = Boolean(pinned);
      item.updatedAt = ts;
    }
    return item;
  });
}

export function deleteSectionMemory(sectionId, idOrKey) {
  return mutateState((state) => {
    const section = findSection(state, sectionId);
    if (!section) throw new Error(`Section not found: ${sectionId}`);
    section.memories = Array.isArray(section.memories) ? section.memories : [];
    const idx = section.memories.findIndex((m) => m.id === idOrKey || m.key === idOrKey);
    if (idx === -1) throw new Error(`Section memory not found: ${idOrKey}`);
    const removed = section.memories.splice(idx, 1)[0];
    recordForgottenHash(state, removed.content);
    return removed;
  });
}

export function upsertSharedMemory({ id, key, category, content, authorBotId, pinned } = {}) {
  return mutateState((state) => {
    const ts = nowIso();
    const { text } = redactSecrets(content);
    const normKey = slugify(key || text.slice(0, 32) || 'shared-note');
    let item = state.sharedMemory.find((m) => (id && m.id === id) || (!id && m.key === normKey));
    if (!item) {
      if (!text) throw new Error('Shared memory content cannot be empty');
      clearForgottenHash(state, text);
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
      if (content !== undefined && text) item.content = text;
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
    const removed = state.sharedMemory.splice(idx, 1)[0];
    recordForgottenHash(state, removed.content);
    return removed;
  });
}

export function appendBotWorklog(
  botId,
  { type = 'task', title, summary, status = 'completed', conversationId = null } = {}
) {
  return mutateState((state) => {
    const bot = requireBot(state, botId);
    const entry = {
      id: shortId('log'),
      timestamp: nowIso(),
      type: String(type || 'task'),
      title: redactSecrets(String(title || 'Activity')).text.slice(0, 160),
      summary: redactSecrets(String(summary || '')).text.slice(0, 600),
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
      (patch.conversationId &&
        bot.worklog.find((w) => w.conversationId === patch.conversationId && w.status === 'in_progress')) ||
      null;
    if (!entry) return null;
    if (patch.status) entry.status = String(patch.status);
    if (patch.summary !== undefined && String(patch.summary).trim()) {
      entry.summary = redactSecrets(String(patch.summary)).text.slice(0, 600);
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
    if (!item || item.kind === 'link') continue;
    const filePath = String(item.path || '').trim();
    if (!filePath || /^https?:\/\//i.test(filePath)) continue;
    const existing = bot.library.find((x) => x.path === filePath);
    if (existing) {
      existing.updatedAt = nowIso();
      continue;
    }
    const defaultTitle = filePath.split('/').pop() || filePath;
    const entry = {
      id: shortId('lib'),
      kind: 'file',
      title: String(item.title || defaultTitle).slice(0, 200),
      path: filePath,
      url: null,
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
      subthreadId: fields.subthreadId !== undefined ? fields.subthreadId : existing.subthreadId || null,
      model: fields.model || existing.model || null,
      computerMode: fields.computerMode || existing.computerMode || null,
      kind: fields.kind || existing.kind || 'direct',
      routineAccess: fields.routineAccess || existing.routineAccess || 'standard',
      background:
        fields.background !== undefined
          ? Boolean(fields.background)
          : existing.background !== undefined
            ? existing.background
            : true,
      hubAttached: fields.hubAttached !== undefined ? Boolean(fields.hubAttached) : Boolean(existing.hubAttached),
      trigger: fields.trigger || existing.trigger || 'chat',
      title: fields.title || existing.title || `[Bot] ${bot.name}`,
      transcriptPath: fields.transcriptPath || existing.transcriptPath || null,
      personaDigest: fields.personaDigest !== undefined ? fields.personaDigest : existing.personaDigest || null,
      stableDigest: fields.stableDigest !== undefined ? fields.stableDigest : existing.stableDigest || null,
      volatileDigest: fields.volatileDigest !== undefined ? fields.volatileDigest : existing.volatileDigest || null,
      turnsSinceFull:
        fields.turnsSinceFull !== undefined ? Number(fields.turnsSinceFull) || 0 : Number(existing.turnsSinceFull) || 0,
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

export function bindConversationToBot(
  conversationId,
  botId,
  { title, trigger = 'manual', background, transcriptPath = null } = {}
) {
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
    if (['auto', 'en', 'ru'].includes(patch.language)) s.language = patch.language;
    if (['simple', 'advanced'].includes(patch.interfaceMode)) s.interfaceMode = patch.interfaceMode;
    if (patch.autoReview !== undefined) s.autoReview = Boolean(patch.autoReview);
    if (patch.timezone !== undefined) s.timezone = String(patch.timezone || 'auto');
    if (patch.everyBotRules !== undefined)
      s.everyBotRules = String(patch.everyBotRules || '')
        .trim()
        .slice(0, 2000);
    return s;
  });
}

export function upsertCustomRule({
  id,
  description,
  pattern,
  action = 'ask',
  botId = null,
  toolName = null,
  source = 'user'
} = {}) {
  return mutateState((state) => {
    const desc = String(description || pattern || '').trim();
    if (!desc) throw new Error('Describe the action this rule applies to.');
    const scopedBot = botId ? findBot(state, botId)?.id || null : null;
    const scopedTool = toolName ? String(toolName).trim() : null;
    let rule = id ? state.settings.customRules.find((r) => r.id === id) : null;
    if (!rule) {
      rule = {
        id: shortId('rule'),
        description: desc,
        pattern: String(pattern || desc).trim(),
        action: action === 'allow' ? 'allow' : 'ask',
        botId: scopedBot,
        toolName: scopedTool,
        source,
        createdAt: nowIso()
      };
      state.settings.customRules.push(rule);
    } else {
      rule.description = desc;
      if (pattern !== undefined) rule.pattern = String(pattern || desc).trim();
      rule.action = action === 'allow' ? 'allow' : 'ask';
      rule.botId = scopedBot;
      if (toolName !== undefined) rule.toolName = scopedTool;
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
