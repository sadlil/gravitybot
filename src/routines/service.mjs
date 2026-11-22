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

export function decorateRoutine(routine, settings) {
  const tz = routineTimezone(routine, settings);
  return {
    ...routine,
    resolvedTimezone: tz,
    scheduleText: routine.triggerType === 'webhook' ? 'When the webhook is called' : `${humanizeCron(routine.cronExpression)} (${tz})`,
    nextRunAt: routine.enabled && routine.triggerType === 'cron' ? nextRunAt(routine.cronExpression, tz) : null,
    webhookPath: `/api/webhook/${routine.id}`
  };
}

export function upsertRoutine(input = {}) {
  return mutateState((state) => {
    const ts = nowIso();
    let routine = input.id ? state.routines.find((r) => r.id === input.id) : null;
    const triggerType =
      input.triggerType === 'webhook' || input.triggerType === 'event'
        ? 'webhook'
        : input.triggerType === 'cron'
          ? 'cron'
          : undefined;
    const cron = input.cronExpression !== undefined ? String(input.cronExpression).trim() : undefined;
    if (cron !== undefined && (triggerType || routine?.triggerType || 'cron') === 'cron') validateSchedule(cron);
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
        { ...input, botId: bot.id, triggerType: triggerType || 'cron', cronExpression: cron || '0 9 * * 1-5' },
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
      if (input.timezone !== undefined) routine.timezone = String(input.timezone || 'auto');
      if (input.enabled !== undefined) routine.enabled = Boolean(input.enabled);
      if (input.exportNativeSidecar !== undefined) routine.exportNativeSidecar = Boolean(input.exportNativeSidecar);
      routine.updatedAt = ts;
    }
    if (routine.exportNativeSidecar && routine.enabled) exportRoutineToNativeSidecar(routine, state);
    else removeRoutineNativeSidecar(routine);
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
    r.updatedAt = nowIso();
    if (r.exportNativeSidecar) {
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

export function finishRunRecord(state, routineId, runId, { status, summary = '', error = '', conversationId } = {}) {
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
  return run;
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
  const promptText = buildBotRunPrompt(bot, routine.prompt, {
    routineName: routine.name,
    skillSlug: routine.skillSlug,
    sharedMemory: state.sharedMemory,
    allBots: state.bots,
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
