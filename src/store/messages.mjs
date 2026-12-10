// Thread message, reaction, read-state, and teammate handoff operations.

import { MAX_THREAD_MESSAGES } from '../core/constants.mjs';
import { cleanReplyText, nowIso } from '../core/utils.mjs';
import { makeMessage, mutateState } from './persistence.mjs';
import { findThread, requireBot, requireThread } from './bots.mjs';

export function pushMessage(thread, msg) {
  thread.messages = Array.isArray(thread.messages) ? thread.messages : [];
  thread.messages.push(msg);
  if (thread.messages.length > MAX_THREAD_MESSAGES) {
    thread.messages = thread.messages.slice(-MAX_THREAD_MESSAGES);
  }
  thread.lastMessageAt = msg.timestamp;
  thread.updatedAt = msg.timestamp;
  return msg;
}

export function appendMessage(threadId, fields, { markUnread = false } = {}) {
  return mutateState((state) => {
    const { thread } = requireThread(state, threadId);
    const msg = pushMessage(thread, makeMessage(fields));
    if (fields?.role === 'user') {
      thread.lastReadMessageId = msg.id;
      thread.unreadCount = 0;
    } else if (markUnread) {
      thread.unreadCount = (Number(thread.unreadCount) || 0) + 1;
    }
    return msg;
  });
}

export function updateMessage(threadId, messageId, patchOrFn) {
  return mutateState((state) => {
    const t = findThread(state, threadId);
    if (!t) return null;
    const msg = t.thread.messages.find((m) => m.id === messageId);
    if (!msg) return null;
    if (typeof patchOrFn === 'function') patchOrFn(msg, t.thread, state);
    else Object.assign(msg, patchOrFn);
    return msg;
  });
}

export function deleteMessage(threadId, messageId) {
  return mutateState((state) => {
    const { thread } = requireThread(state, threadId);
    const idx = thread.messages.findIndex((m) => m.id === messageId);
    if (idx === -1) throw new Error(`Message not found: ${messageId}`);
    return thread.messages.splice(idx, 1)[0];
  });
}

export function clearThread(threadId) {
  return mutateState((state) => {
    const { type, thread, bot } = requireThread(state, threadId);
    const ts = nowIso();
    if (type === 'bot') {
      thread.messages = [
        makeMessage({
          role: 'bot',
          fromBotId: thread.id,
          text: `Chat cleared. I still remember what you've taught me.`,
          timestamp: ts
        })
      ];
      thread.activeConversationId = null;
      thread.handoffConversationId = null;
    } else if (type === 'subthread') {
      thread.messages = [
        makeMessage({
          role: 'bot',
          fromBotId: bot?.id || thread.botId,
          text: `Thread "${thread.title}" cleared.`,
          timestamp: ts
        })
      ];
      thread.activeConversationId = null;
      thread.handoffConversationId = null;
    } else {
      thread.messages = [makeMessage({ role: 'event', kind: 'system', text: 'Chat cleared.', timestamp: ts })];
      thread.conversations = {};
    }
    thread.unreadCount = 0;
    thread.lastReadMessageId = thread.messages.at(-1)?.id || null;
    return { cleared: true, threadId: thread.id };
  });
}

export function toggleReaction(threadId, messageId, emoji) {
  return mutateState((state) => {
    const { thread } = requireThread(state, threadId);
    const msg = thread.messages.find((m) => m.id === messageId);
    if (!msg) throw new Error(`Message not found: ${messageId}`);
    const e = String(emoji || '')
      .trim()
      .slice(0, 8);
    if (!e) throw new Error('Emoji is required.');
    msg.reactions = Array.isArray(msg.reactions) ? msg.reactions : [];
    msg.reactions = msg.reactions.includes(e) ? msg.reactions.filter((x) => x !== e) : [...msg.reactions, e];
    return msg;
  });
}

export function markThreadRead(threadId, read = true) {
  return mutateState((state) => {
    const t = findThread(state, threadId);
    if (!t) return null;
    if (read) {
      t.thread.unreadCount = 0;
      t.thread.lastReadMessageId = t.thread.messages?.at(-1)?.id || t.thread.lastReadMessageId || null;
    } else {
      t.thread.unreadCount = Math.max(1, Number(t.thread.unreadCount) || 0);
    }
    return t.thread.id;
  });
}

export function recordHandoff({ fromBotId, toBotId, text, conversationId = null, isReply = false }) {
  return mutateState((state) => {
    const sender = requireBot(state, fromBotId);
    const recipient = requireBot(state, toBotId);
    const clean = cleanReplyText(text);
    if (!clean) throw new Error('Message cannot be empty');
    const ts = nowIso();
    const base = {
      role: 'handoff',
      fromBotId: sender.id,
      toBotId: recipient.id,
      text: clean,
      conversationId,
      isReply,
      timestamp: ts
    };
    const senderMsg = pushMessage(sender, makeMessage({ ...base, direction: 'outgoing' }));
    const recipientMsg = pushMessage(recipient, makeMessage({ ...base, direction: 'incoming' }));
    if (!isReply) recipient.unreadCount = (Number(recipient.unreadCount) || 0) + 1;
    else sender.unreadCount = (Number(sender.unreadCount) || 0) + 1;
    return { sender, recipient, senderMsg, recipientMsg };
  });
}
