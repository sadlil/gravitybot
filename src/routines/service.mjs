// Routine CRUD, run history recording, and optional native sidecar export.

import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  buildBotRunPrompt,
  findBot,
  loadState,
  makeRoutine,
  MAX_ROUTINES_PER_BOT,
  MAX_RUN_HISTORY,
  mutateState,
  newWebhookKey,
  nowIso,
  resolveModel,
  shortId,
  slugify,
  writeJsonAtomic
} from '../store/index.mjs';
import { humanizeCron, minIntervalMinutes, nextRunAt, parseCron, routineTimezone } from './cron.mjs';

function validateSchedule(expression) {
  parseCron(expression);
  if (minIntervalMinutes(expression) < 5) {
    throw new Error('Routine runs must be at least 5 minutes apart.');
  }
}

function validateIntervalMinutes(mins) {
  const num = Number(mins);
  if (!Number.isFinite(num) || num < 5) {
    throw new Error('Routine runs must be at least 5 minutes apart.');
  }
  if (num > 1440) {
    throw new Error('Interval cannot exceed 1440 minutes (24 hours).');
  }
  return Math.round(num);
}

function normalizeRunAt(runAt, delayMinutes) {
  if (delayMinutes !== undefined && delayMinutes !== null && !runAt) {
    const mins = Math.max(1, Math.min(43200, Number(delayMinutes) || 15));
    return new Date(Date.now() + mins * 60_000).toISOString();
  }
  if (!runAt) throw new Error('One-time routine requires runAt or delayMinutes.');
  const ms = Date.parse(String(runAt));
  if (!Number.isFinite(ms)) throw new Error(`Invalid runAt timestamp: ${runAt}`);
  return new Date(ms).toISOString();
}

function formatIntervalLabel(mins) {
  const m = Number(mins) || 60;
  if (m % 60 === 0) {
    const hrs = m / 60;
    return hrs === 1 ? 'Every hour' : `Every ${hrs} hours`;
  }
  return `Every ${m} minutes`;
}

export function decorateRoutine(routine, settings, bots = []) {
  const tz = routineTimezone(routine, settings);
  const bot = Array.isArray(bots) ? bots.find((b) => b.id === routine.botId) : null;
  const botName = bot?.name || 'Bot';

  let scheduleText = `${humanizeCron(routine.cronExpression)} (${tz})`;
  let computedNext = null;

  if (routine.triggerType === 'webhook') {
    scheduleText = 'When the webhook is called';
  } else if (routine.triggerType === 'interval') {
    scheduleText = formatIntervalLabel(routine.intervalMinutes);
    if (routine.enabled) {
      const anchorMs = routine.lastRunAt ? Date.parse(routine.lastRunAt) : Date.parse(routine.createdAt || nowIso());
      computedNext = new Date(anchorMs + (Number(routine.intervalMinutes) || 60) * 60_000).toISOString();
    }
  } else if (routine.triggerType === 'once') {
    if (routine.runAt && Number.isFinite(Date.parse(routine.runAt))) {
      const iso = new Date(Date.parse(routine.runAt)).toISOString();
      scheduleText = `Once at ${iso.replace('T', ' ').slice(0, 16)} UTC`;
      if (routine.enabled) computedNext = iso;
    } else {
      scheduleText = 'One-time follow-up';
    }
  } else if (routine.enabled) {
    computedNext = nextRunAt(routine.cronExpression, tz);
  }

  const modeSuffix = [
    routine.accessMode === 'read_only' ? 'read-only check-in' : '',
    routine.quietWhenIdle ? 'quiet when idle' : ''
  ]
    .filter(Boolean)
    .join(', ');
  const sentence = `${scheduleText}, ${botName} runs "${routine.name}"${modeSuffix ? ` (${modeSuffix})` : ''}.`;

  return {
    ...routine,
    resolvedTimezone: tz,
    scheduleText,
    sentence,
    nextRunAt: computedNext,
    webhookPath: `/api/webhook/${routine.id}`
  };
}

export function upsertRoutine(input = {}) {
  return mutateState((state) => {
    const ts = nowIso();
    let routine = input.id ? state.routines.find((r) => r.id === input.id) : null;
    const rawTrigger = input.triggerType !== undefined ? String(input.triggerType).trim() : undefined;
    const triggerType =
      rawTrigger === 'webhook' || rawTrigger === 'event'
        ? 'webhook'
        : rawTrigger === 'interval'
          ? 'interval'
          : rawTrigger === 'once'
            ? 'once'
            : rawTrigger === 'cron'
              ? 'cron'
              : undefined;
    const effectiveTrigger = triggerType || routine?.triggerType || 'cron';
    const cron = input.cronExpression !== undefined ? String(input.cronExpression).trim() : undefined;

    if (effectiveTrigger === 'cron' && cron !== undefined) validateSchedule(cron);
    const validatedInterval =
      effectiveTrigger === 'interval'
        ? validateIntervalMinutes(input.intervalMinutes ?? routine?.intervalMinutes ?? 60)
        : input.intervalMinutes !== undefined
          ? validateIntervalMinutes(input.intervalMinutes)
          : undefined;
    const validatedRunAt =
      effectiveTrigger === 'once'
        ? normalizeRunAt(input.runAt ?? routine?.runAt, input.delayMinutes)
        : input.runAt
          ? normalizeRunAt(input.runAt)
          : undefined;

    if (input.timezone && input.timezone !== 'auto') {
      try {
        Intl.DateTimeFormat('en-US', { timeZone: input.timezone });
      } catch {
        throw new Error(`Unknown time zone: ${input.timezone}`);
      }
    }
    if (!routine) {
      const bot = findBot(state, input.botId || state.bots[0]?.id);
      if (!bot) throw new Error(`Bot not found: ${input.botId}`);
      if (state.routines.filter((r) => r.botId === bot.id).length >= MAX_ROUTINES_PER_BOT) {
        throw new Error(`${bot.name} already owns ${MAX_ROUTINES_PER_BOT} routines.`);
      }
      if (!String(input.prompt || '').trim()) throw new Error('A routine needs an instruction.');
      routine = makeRoutine(
        {
          ...input,
          botId: bot.id,
          triggerType: effectiveTrigger,
          cronExpression: cron || '0 9 * * 1-5',
          intervalMinutes: validatedInterval ?? 60,
          runAt: validatedRunAt ?? null
        },
        ts
      );
      if (routine.triggerType === 'cron') validateSchedule(routine.cronExpression);
      state.routines.push(routine);
    } else {
      if (input.name !== undefined && String(input.name).trim()) routine.name = String(input.name).trim();
      if (input.description !== undefined) routine.description = String(input.description).trim();
      if (input.botId !== undefined) {
        const bot = findBot(state, input.botId);
        if (!bot) throw new Error(`Bot not found: ${input.botId}`);
        routine.botId = bot.id;
      }
      if (input.skillSlug !== undefined) routine.skillSlug = String(input.skillSlug || '').trim();
      if (input.prompt !== undefined && String(input.prompt).trim()) routine.prompt = String(input.prompt).trim();
      if (triggerType) routine.triggerType = triggerType;
      if (cron !== undefined) routine.cronExpression = cron;
      if (validatedInterval !== undefined) routine.intervalMinutes = validatedInterval;
      if (validatedRunAt !== undefined) routine.runAt = validatedRunAt;
      if (input.accessMode !== undefined) routine.accessMode = input.accessMode === 'read_only' ? 'read_only' : 'standard';
      if (input.quietWhenIdle !== undefined) routine.quietWhenIdle = Boolean(input.quietWhenIdle);
      if (input.continuity !== undefined) routine.continuity = Boolean(input.continuity);
      if (input.doneWhen !== undefined) routine.doneWhen = String(input.doneWhen || '').trim();
      if (input.timezone !== undefined) routine.timezone = String(input.timezone || 'auto');
      if (input.enabled !== undefined) {
        routine.enabled = Boolean(input.enabled);
        if (routine.enabled) {
          routine.consecutiveFailures = 0;
          routine.health = 'ok';
          routine.pausedReason = '';
          routine.needsInputQuestion = '';
        }
      }
      if (input.exportNativeSidecar !== undefined) routine.exportNativeSidecar = Boolean(input.exportNativeSidecar);
      routine.updatedAt = ts;
    }
    if (routine.exportNativeSidecar && routine.enabled && routine.triggerType === 'cron') {
      exportRoutineToNativeSidecar(routine, state);
    } else {
      removeRoutineNativeSidecar(routine);
    }
    return routine;
  });
}

export function deleteRoutine(routineId) {
  return mutateState((state) => {
    const idx = state.routines.findIndex((r) => r.id === routineId);
    if (idx === -1) throw new Error(`Routine not found: ${routineId}`);
    const removed = state.routines.splice(idx, 1)[0];
    removeRoutineNativeSidecar(removed);
    return removed;
  });
}

export function setRoutineEnabled(routineId, enabled) {
  return mutateState((state) => {
    const r = state.routines.find((x) => x.id === routineId);
    if (!r) throw new Error(`Routine not found: ${routineId}`);
    r.enabled = Boolean(enabled);
    if (r.enabled) {
      r.consecutiveFailures = 0;
      r.health = 'ok';
      r.pausedReason = '';
      r.needsInputQuestion = '';
    }
    r.updatedAt = nowIso();
    if (r.exportNativeSidecar && r.triggerType === 'cron') {
      if (r.enabled) exportRoutineToNativeSidecar(r, state);
      else removeRoutineNativeSidecar(r);
    }
    return r;
  });
}

export function rotateWebhookKey(routineId) {
  return mutateState((state) => {
    const r = state.routines.find((x) => x.id === routineId);
    if (!r) throw new Error(`Routine not found: ${routineId}`);
    r.webhookKey = newWebhookKey();
    r.updatedAt = nowIso();
    return r;
  });
}

export function startRunRecord(routineId, { trigger, conversationId = null }) {
  return mutateState((state) => {
    const r = state.routines.find((x) => x.id === routineId);
    if (!r) return null;
    const ts = nowIso();
    const run = {
      id: shortId('run'),
      timestamp: ts,
      finishedAt: null,
      status: 'running',
      trigger,
      conversationId,
      summary: '',
      error: ''
    };
    r.history.unshift(run);
    if (r.history.length > MAX_RUN_HISTORY) r.history.length = MAX_RUN_HISTORY;
    r.lastRunAt = ts;
    r.lastRunStatus = 'running';
    r.runCount = (Number(r.runCount) || 0) + 1;
    return run;
  });
}

export function finishRunRecord(
  state,
  routineId,
  runId,
  { status, summary = '', error = '', conversationId, needsInputQuestion = '' } = {}
) {
  const r = state.routines.find((x) => x.id === routineId);
  if (!r) return null;
  const run = r.history.find((h) => h.id === runId);
  if (!run || run.status !== 'running') return run || null;
  run.status = status;
  run.finishedAt = nowIso();
  run.summary = String(summary || '').slice(0, 300);
  run.error = String(error || '').slice(0, 300);
  if (conversationId) run.conversationId = conversationId;
  r.lastRunStatus = status;
  if (run.conversationId) r.lastConversationId = run.conversationId;

  if (status === 'failed') {
    r.consecutiveFailures = (Number(r.consecutiveFailures) || 0) + 1;
    if (r.consecutiveFailures >= 10) {
      r.enabled = false;
      r.health = 'auto_paused';
      r.pausedReason = 'Auto-paused after 10 consecutive failures';
      removeRoutineNativeSidecar(r);
    }
  } else if (status === 'succeeded' || status === 'succeeded_quiet') {
    r.consecutiveFailures = 0;
    if (status === 'succeeded_quiet') {
      r.skippedSilentCount = (Number(r.skippedSilentCount) || 0) + 1;
    } else if (summary) {
      r.lastOutputSummary = String(summary).slice(0, 1500);
    }
    if (needsInputQuestion) {
      r.health = 'needs_input';
      r.needsInputQuestion = String(needsInputQuestion).slice(0, 300);
    } else if (r.health === 'needs_input') {
      r.health = 'ok';
      r.needsInputQuestion = '';
    }
    if (r.triggerType === 'once') {
      r.enabled = false;
      r.health = 'completed';
      removeRoutineNativeSidecar(r);
    }
  }
  return run;
}

export function projectUpcomingRuns(state = loadState(), { days = 7, from = new Date(), maxPerRoutine = 24 } = {}) {
  const startMs = from.getTime();
  const horizonMs = startMs + Math.max(1, Math.min(14, Number(days) || 7)) * 86400_000;
  const occurrences = [];

  for (const r of state.routines || []) {
    if (!r.enabled || r.triggerType === 'webhook') continue;
    const bot = findBot(state, r.botId);
    const tz = routineTimezone(r, state.settings);

    if (r.triggerType === 'once') {
      const ms = r.runAt ? Date.parse(r.runAt) : NaN;
      if (Number.isFinite(ms) && ms >= startMs - 60_000 && ms <= horizonMs) {
        occurrences.push({
          routineId: r.id,
          routineName: r.name,
          botId: r.botId,
          botName: bot?.name || 'Bot',
          botMascot: bot?.mascot || 'gemini',
          botColor: bot?.color || '#3B82F6',
          triggerType: r.triggerType,
          accessMode: r.accessMode || 'standard',
          quietWhenIdle: Boolean(r.quietWhenIdle),
          at: new Date(ms).toISOString()
        });
      }
      continue;
    }

    if (r.triggerType === 'interval') {
      const stepMs = Math.max(5, Number(r.intervalMinutes) || 60) * 60_000;
      const baseMs = r.lastRunAt ? Date.parse(r.lastRunAt) : Date.parse(r.createdAt || from.toISOString());
      let cursor = baseMs + stepMs;
      if (cursor < startMs) {
        const missedSteps = Math.ceil((startMs - cursor) / stepMs);
        cursor += missedSteps * stepMs;
      }
      let count = 0;
      while (cursor <= horizonMs && count < maxPerRoutine) {
        occurrences.push({
          routineId: r.id,
          routineName: r.name,
          botId: r.botId,
          botName: bot?.name || 'Bot',
          botMascot: bot?.mascot || 'gemini',
          botColor: bot?.color || '#3B82F6',
          triggerType: r.triggerType,
          accessMode: r.accessMode || 'standard',
          quietWhenIdle: Boolean(r.quietWhenIdle),
          at: new Date(cursor).toISOString()
        });
        cursor += stepMs;
        count++;
      }
      continue;
    }

    // cron
    let cursorDate = new Date(startMs);
    let count = 0;
    while (count < maxPerRoutine) {
      const nextIso = nextRunAt(r.cronExpression, tz, cursorDate);
      if (!nextIso) break;
      const nextMs = Date.parse(nextIso);
      if (!Number.isFinite(nextMs) || nextMs > horizonMs) break;
      occurrences.push({
        routineId: r.id,
        routineName: r.name,
        botId: r.botId,
        botName: bot?.name || 'Bot',
        botMascot: bot?.mascot || 'gemini',
        botColor: bot?.color || '#3B82F6',
        triggerType: r.triggerType,
        accessMode: r.accessMode || 'standard',
        quietWhenIdle: Boolean(r.quietWhenIdle),
        at: nextIso
      });
      cursorDate = new Date(nextMs + 1000);
      count++;
    }
  }

  occurrences.sort((a, b) => a.at.localeCompare(b.at));
  const byDay = new Map();
  for (const item of occurrences) {
    const dayKey = item.at.slice(0, 10);
    if (!byDay.has(dayKey)) byDay.set(dayKey, []);
    byDay.get(dayKey).push(item);
  }

  return {
    totalCount: occurrences.length,
    days: [...byDay.entries()].map(([date, items]) => ({ date, items }))
  };
}

export function removeRoutineNativeSidecar(routine) {
  if (!routine) return;
  const slug = slugify(`gravitybot-${routine.name || routine.id}`);
  const sidecarDir = join(homedir(), '.gemini', 'config', 'sidecars', slug);
  try {
    if (existsSync(sidecarDir)) rmSync(sidecarDir, { recursive: true, force: true });
  } catch {
    // ignore cleanup failures
  }
}

export function exportRoutineToNativeSidecar(routine, state = loadState()) {
  const bot = findBot(state, routine.botId);
  const slug = slugify(`gravitybot-${routine.name || routine.id}`);
  const sidecarDir = join(homedir(), '.gemini', 'config', 'sidecars', slug);
  mkdirSync(sidecarDir, { recursive: true });
  const tz = routineTimezone(routine, state.settings);
  const model = resolveModel(bot);
  const section = bot?.sectionId ? (state.sections || []).find((s) => s.id === bot.sectionId) || null : null;
  const promptText = buildBotRunPrompt(bot, routine.prompt, {
    routineName: routine.name,
    routineAccess: routine.accessMode || 'standard',
    doneWhen: routine.doneWhen || '',
    quietWhenIdle: Boolean(routine.quietWhenIdle),
    skillSlug: routine.skillSlug,
    sharedMemory: state.sharedMemory,
    allBots: state.bots,
    section,
    everyBotRules: state.settings?.everyBotRules || '',
    routines: state.routines || [],
    groups: state.groups || [],
    timezone: tz,
    mode: 'routine'
  });
  const manifest = {
    builtin: 'schedule',
    args: [
      `CRON_TZ=${tz} ${routine.cronExpression}`,
      'agentapi',
      'new-conversation',
      `--model=${model}`,
      `--profile=${bot?.id || routine.botId}`,
      `--title=[Routine] ${bot?.name || 'Bot'}: ${routine.name}`,
      '--',
      promptText
    ],
    restart_policy: 'always',
    display_name: `${routine.name} (${bot?.name || routine.botId})`,
    description: routine.description || `GravityBot routine for ${bot?.name || routine.botId}`
  };
  const path = join(sidecarDir, 'sidecar.json');
  writeJsonAtomic(path, manifest);
  return { sidecarId: slug, path };
}
