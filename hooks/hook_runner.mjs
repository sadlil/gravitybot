#!/usr/bin/env node
// Security-hardened Antigravity hook runner.
// PreToolUse fails closed (deny) on unexpected runtime or parsing errors so a
// fault can never silently bypass Auto-Review, anti-jobs, or sandbox boundaries.

import { readFileSync } from 'node:fs';

const eventType = process.argv[2] || 'PreInvocation';
const fallback =
  eventType === 'PreToolUse'
    ? { decision: 'deny', reason: 'GravityBot safety policy check failed; action blocked.' }
    : eventType === 'Stop'
      ? { decision: 'stop' }
      : {};

let payload = {};
let parseFailed = false;
try {
  const raw = readFileSync(0, 'utf-8').trim();
  if (raw) payload = JSON.parse(raw);
} catch (err) {
  parseFailed = true;
  console.error('[gravitybot hook_runner] stdin JSON parse error:', err?.message || err);
}

let output = fallback;
if (!parseFailed || eventType !== 'PreToolUse') {
  try {
    const { runHook } = await import('./hook_impl.mjs');
    const res = await runHook(eventType, payload);
    if (res && typeof res === 'object') {
      if (eventType === 'PreToolUse' && !res.decision) {
        output = fallback;
      } else {
        output = res;
      }
    }
    if (eventType === 'Stop' || eventType === 'PreInvocation') {
      const [{ flushPendingBrowserCleanups }, { flushPendingTurnLaunches }] = await Promise.all([
        import('../src/computer/browser_engine.mjs'),
        import('../src/runtime/executor.mjs')
      ]);
      await Promise.all([
        eventType === 'Stop' ? flushPendingBrowserCleanups(1500) : Promise.resolve(),
        flushPendingTurnLaunches(6000)
      ]);
    }
  } catch (err) {
    console.error(`[gravitybot hook_runner] ${eventType} error:`, err?.message || err);
    output = fallback;
  }
}

process.stdout.write(JSON.stringify(output) + '\n', () => {
  process.exit(0);
});
