#!/usr/bin/env node
// Fail-safe Antigravity hook runner.
// Dynamically imports hook_impl.mjs inside try/catch so a code error in the
// plugin can never crash a hook or block Antigravity tool calls.

import { readFileSync } from 'node:fs';

const eventType = process.argv[2] || 'PreInvocation';
const fallback = eventType === 'PreToolUse' ? { decision: 'allow' } : eventType === 'Stop' ? { decision: 'stop' } : {};

let payload = {};
try {
  const raw = readFileSync(0, 'utf-8').trim();
  if (raw) payload = JSON.parse(raw);
} catch {
  payload = {};
}

let output = fallback;
try {
  const { runHook } = await import('./hook_impl.mjs');
  const res = await runHook(eventType, payload);
  if (res && typeof res === 'object') {
    if (eventType === 'PreToolUse' && !res.decision) {
      output = { decision: 'allow' };
    } else {
      output = res;
    }
  }
  if (eventType === 'Stop') {
    const [{ flushPendingBrowserCleanups }, { flushPendingTurnLaunches }] = await Promise.all([
      import('../src/computer/browser_engine.mjs'),
      import('../src/runtime/executor.mjs')
    ]);
    await Promise.all([flushPendingBrowserCleanups(1500), flushPendingTurnLaunches(6000)]);
  }
} catch {
  output = fallback;
}

process.stdout.write(JSON.stringify(output) + '\n', () => {
  process.exit(0);
});
