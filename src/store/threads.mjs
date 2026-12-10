// Multi-thread sub-conversations per Bot and structured inline QuestionCards.

import { MAX_QUESTIONS, MAX_SUBTHREADS_PER_BOT } from '../core/constants.mjs';
import { nowIso, shortId, toStringList } from '../core/utils.mjs';
import { makeMessage, mutateState } from './persistence.mjs';
import { findThread, requireBot, requireThread } from './bots.mjs';
import { pushMessage } from './messages.mjs';

export function createBotSubthread({ botId, title, kind = 'topic', parentThreadId = null, introText = '' } = {}) {
  return mutateState((state) => {
    const bot = requireBot(state, botId);
    const ts = nowIso();
    bot.subthreads = Array.isArray(bot.subthreads) ? bot.subthreads : [];
    if (bot.subthreads.length >= MAX_SUBTHREADS_PER_BOT) {
      throw new Error(`${bot.name} already has ${MAX_SUBTHREADS_PER_BOT} open threads.`);
    }
    const cleanTitle =
      String(title || 'New topic')
        .trim()
        .slice(0, 60) || 'New topic';
    const subKind = kind === 'task' ? 'task' : 'topic';
    const sub = {
      id: shortId('sub'),
      botId: bot.id,
      title: cleanTitle,
      kind: subKind,
      parentThreadId: parentThreadId || bot.id,
      messages: [
        makeMessage({
          role: 'bot',
          fromBotId: bot.id,
          text: introText || `Started **${cleanTitle}** — keeping this work focused in its own thread.`,
          timestamp: ts
        })
      ],
      activeConversationId: null,
      computerOverride: null,
      unreadCount: 0,
      lastReadMessageId: null,
      lastMessageAt: ts,
      createdAt: ts,
      updatedAt: ts
    };
    bot.subthreads.unshift(sub);
    bot.updatedAt = ts;
    return sub;
  });
}

export function renameBotSubthread(subthreadId, title) {
  return mutateState((state) => {
    const found = findThread(state, subthreadId);
    if (!found || found.type !== 'subthread') throw new Error(`Sub-thread not found: ${subthreadId}`);
    const cleanTitle = String(title || '')
      .trim()
      .slice(0, 60);
    if (!cleanTitle) throw new Error('Thread title cannot be empty.');
    found.thread.title = cleanTitle;
    found.thread.updatedAt = nowIso();
    return found.thread;
  });
}

export function deleteBotSubthread(subthreadId) {
  return mutateState((state) => {
    for (const bot of state.bots || []) {
      const idx = (bot.subthreads || []).findIndex((st) => st.id === subthreadId);
      if (idx !== -1) {
        const removed = bot.subthreads.splice(idx, 1)[0];
        for (const [convId, binding] of Object.entries(state.conversationBindings || {})) {
          if (binding?.subthreadId === removed.id) delete state.conversationBindings[convId];
        }
        return removed;
      }
    }
    throw new Error(`Sub-thread not found: ${subthreadId}`);
  });
}

export function createQuestionCard({ botId, threadId, question, options = [], context = '' } = {}) {
  return mutateState((state) => {
    const bot = requireBot(state, botId);
    const target = threadId ? requireThread(state, threadId) : { thread: bot };
    const qText = String(question || '').trim();
    if (!qText) throw new Error('Question text is required.');
    const ts = nowIso();
    const card = {
      id: shortId('q'),
      botId: bot.id,
      threadId: target.thread.id,
      question: qText.slice(0, 320),
      options: toStringList(options).slice(0, 6),
      context: String(context || '')
        .trim()
        .slice(0, 300),
      status: 'pending',
      answer: null,
      createdAt: ts,
      answeredAt: null
    };
    state.questions = Array.isArray(state.questions) ? state.questions : [];
    state.questions.unshift(card);
    if (state.questions.length > MAX_QUESTIONS) state.questions.length = MAX_QUESTIONS;

    pushMessage(
      target.thread,
      makeMessage({
        role: 'question',
        fromBotId: bot.id,
        questionId: card.id,
        text: card.question,
        timestamp: ts
      })
    );
    target.thread.unreadCount = (Number(target.thread.unreadCount) || 0) + 1;
    return card;
  });
}

export function answerQuestionCard(questionId, answerText) {
  return mutateState((state) => {
    const q = (state.questions || []).find((x) => x.id === questionId);
    if (!q) throw new Error(`Question not found: ${questionId}`);
    if (q.status === 'answered') {
      return { ...q, alreadyAnswered: true };
    }
    const ans = String(answerText || '').trim();
    if (!ans) throw new Error('Answer cannot be empty.');
    q.status = 'answered';
    q.answer = ans.slice(0, 500);
    q.answeredAt = nowIso();
    return q;
  });
}
