// Background cron scheduler and live transcript polling loop.

import { loadState, mutateState, tidyAllBotsMemories } from '../store/index.mjs';
import { matchesCron, routineTimezone } from './cron.mjs';
import { drainPendingDispatches, runRoutineNow, syncPendingTurns } from '../runtime/executor.mjs';

export class RoutineScheduler {
  #cronTimer = null;
  #syncTimer = null;
  #onRun = null;
  #lastTidyDay = '';
  #lastTickMs = 0;

  constructor({ onRun } = {}) {
    this.#onRun = onRun || null;
  }

  start({ cronIntervalMs = 20_000, syncIntervalMs = 1000 } = {}) {
    if (!this.#cronTimer) {
      this.#cronTimer = setInterval(() => {
        this.tick().catch((err) => console.error('[gravitybot scheduler] tick error:', err));
      }, cronIntervalMs);
      this.#cronTimer.unref?.();
    }
    if (!this.#syncTimer) {
      this.#syncTimer = setInterval(() => {
        try {
          syncPendingTurns();
        } catch (err) {
          console.error('[gravitybot scheduler] sync error:', err);
        }
        drainPendingDispatches().catch((err) => {
          console.error('[gravitybot scheduler] dispatch error:', err);
        });
      }, syncIntervalMs);
      this.#syncTimer.unref?.();
    }
    return this;
  }

  stop() {
    if (this.#cronTimer) {
      clearInterval(this.#cronTimer);
      this.#cronTimer = null;
    }
    if (this.#syncTimer) {
      clearInterval(this.#syncTimer);
      this.#syncTimer = null;
    }
  }

  async tick(now = new Date(), { ignoreDowntime = false } = {}) {
    const nowMs = now.getTime();
    const nowIsoStr = now.toISOString();
    const dayKey = nowIsoStr.slice(0, 10);
    if (this.#lastTidyDay !== dayKey) {
      this.#lastTidyDay = dayKey;
      try {
        tidyAllBotsMemories({ todayIso: dayKey });
      } catch (err) {
        console.error('[gravitybot scheduler] memory tidy error:', err);
      }
    }

    const prevTickMs = this.#lastTickMs;
    this.#lastTickMs = nowMs;
    const state = loadState();
    const slot = `${now.getUTCFullYear()}-${now.getUTCMonth() + 1}-${now.getUTCDate()}T${now.getUTCHours()}:${now.getUTCMinutes()}`;

    // Skip catch-up bursts after laptop sleep / process suspension (>5m gap between ticks)
    if (!ignoreDowntime && prevTickMs > 0 && nowMs - prevTickMs > 5 * 60_000) {
      const hasOverdue = (state.routines || []).some((r) => r.enabled && r.triggerType !== 'webhook');
      if (hasOverdue) {
        mutateState((s) => {
          s.schedulerLastTickAt = nowIsoStr;
          for (const r of s.routines || []) {
            if (!r.enabled || r.triggerType === 'webhook') continue;
            r.lastFiredSlot = slot;
            if (r.triggerType === 'once' && r.runAt && Date.parse(r.runAt) < nowMs - 60_000) {
              r.enabled = false;
              r.health = 'auto_paused';
              r.pausedReason = 'Skipped missed window while computer was asleep';
            }
          }
        });
      }
      return [];
    }

    const bindings = Object.values(state.conversationBindings || {});
    const dueItems = [];

    // Reconcile any orphaned 'running' routines that no longer have an active running turn
    const orphanedRoutineIds = [];
    for (const r of state.routines || []) {
      if (r.lastRunStatus !== 'running') continue;
      const hasLiveTurn = bindings.some((b) =>
        (b.turns || []).some((t) => t.status === 'running' && t.routineId === r.id)
      );
      const lastRunMs = r.lastRunAt ? Date.parse(r.lastRunAt) : 0;
      if (!hasLiveTurn && (!lastRunMs || nowMs - lastRunMs > 2 * 60_000)) {
        orphanedRoutineIds.push(r.id);
      }
    }
    if (orphanedRoutineIds.length > 0) {
      mutateState((s) => {
        for (const rid of orphanedRoutineIds) {
          const r = (s.routines || []).find((x) => x.id === rid);
          if (!r || r.lastRunStatus !== 'running') continue;
          r.lastRunStatus = 'failed';
          for (const h of r.history || []) {
            if (h.status === 'running') {
              h.status = 'failed';
              h.finishedAt = nowIsoStr;
              h.error = h.error || 'Recovered interrupted routine run.';
            }
          }
        }
      });
    }

    const freshState = orphanedRoutineIds.length > 0 ? loadState() : state;
    const freshBindings = Object.values(freshState.conversationBindings || {});

    for (const r of freshState.routines || []) {
      if (!r.enabled || r.triggerType === 'webhook' || r.exportNativeSidecar) continue;
      if (r.lastFiredSlot === slot) continue;

      // Prevent overlapping runs of the same routine
      const routineRunning =
        r.lastRunStatus === 'running' ||
        freshBindings.some((b) => (b.turns || []).some((t) => t.status === 'running' && t.routineId === r.id));
      if (routineRunning) continue;

      // Defer routine while owning Bot is busy in an interactive foreground chat
      const botBusyForeground = freshBindings.some(
        (b) => b.botId === r.botId && b.kind !== 'routine' && (b.turns || []).some((t) => t.status === 'running')
      );
      if (botBusyForeground) continue;

      if (r.triggerType === 'cron') {
        const tz = routineTimezone(r, freshState.settings);
        if (matchesCron(r.cronExpression, now, tz)) dueItems.push({ id: r.id, trigger: 'cron' });
      } else if (r.triggerType === 'interval') {
        const stepMs = Math.max(5, Number(r.intervalMinutes) || 60) * 60_000;
        const anchorMs = r.lastRunAt ? Date.parse(r.lastRunAt) : Date.parse(r.createdAt || nowIsoStr);
        if (!Number.isFinite(anchorMs) || nowMs - anchorMs >= stepMs) {
          dueItems.push({ id: r.id, trigger: 'interval' });
        }
      } else if (r.triggerType === 'once') {
        const runMs = r.runAt ? Date.parse(r.runAt) : NaN;
        if (Number.isFinite(runMs) && nowMs >= runMs) {
          dueItems.push({ id: r.id, trigger: 'once' });
        }
      }
    }

    const fired = [];
    for (const item of dueItems) {
      let claimed = false;
      mutateState((s) => {
        s.schedulerLastTickAt = nowIsoStr;
        const r = s.routines.find((x) => x.id === item.id);
        if (r && r.enabled && r.lastFiredSlot !== slot) {
          r.lastFiredSlot = slot;
          if (r.triggerType === 'once') r.enabled = false;
          claimed = true;
        }
      });
      if (!claimed) continue;
      const res = await runRoutineNow(item.id, { trigger: item.trigger });
      fired.push(res);
      if (this.#onRun) this.#onRun(res);
    }
    return fired;
  }
}
