// Background cron scheduler and live transcript polling loop.

import { loadState, mutateState, tidyAllBotsMemories } from '../store/index.mjs';
import { matchesCron, routineTimezone } from './cron.mjs';
import { runRoutineNow, syncPendingTurns } from '../runtime/executor.mjs';

export class RoutineScheduler {
  #cronTimer = null;
  #syncTimer = null;
  #onRun = null;
  #lastTidyDay = '';

  constructor({ onRun } = {}) {
    this.#onRun = onRun || null;
  }

  start({ cronIntervalMs = 20_000, syncIntervalMs = 2000 } = {}) {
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

  async tick(now = new Date()) {
    const dayKey = now.toISOString().slice(0, 10);
    if (this.#lastTidyDay !== dayKey) {
      this.#lastTidyDay = dayKey;
      try {
        tidyAllBotsMemories({ todayIso: dayKey });
      } catch (err) {
        console.error('[gravitybot scheduler] memory tidy error:', err);
      }
    }
    const state = loadState();
    const slot = `${now.getUTCFullYear()}-${now.getUTCMonth() + 1}-${now.getUTCDate()}T${now.getUTCHours()}:${now.getUTCMinutes()}`;
    const dueIds = [];

    for (const r of state.routines || []) {
      if (!r.enabled || r.triggerType !== 'cron' || r.exportNativeSidecar) continue;
      if (r.lastFiredSlot === slot) continue;
      const tz = routineTimezone(r, state.settings);
      if (matchesCron(r.cronExpression, now, tz)) dueIds.push(r.id);
    }

    const fired = [];
    for (const id of dueIds) {
      let claimed = false;
      mutateState((s) => {
        const r = s.routines.find((x) => x.id === id);
        if (r && r.enabled && r.lastFiredSlot !== slot) {
          r.lastFiredSlot = slot;
          claimed = true;
        }
      });
      if (!claimed) continue;
      const res = await runRoutineNow(id, { trigger: 'cron' });
      fired.push(res);
      if (this.#onRun) this.#onRun(res);
    }
    return fired;
  }
}
