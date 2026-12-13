// Shared isolated test environment setup for GravityBot unit & E2E tests.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function setupTestEnv(prefix = 'gravitybot-test-') {
  const root = mkdtempSync(join(tmpdir(), prefix));
  const dataDir = join(root, 'data');
  const agentsDir = join(root, 'agents');
  const skillsDir = join(root, 'skills');
  const brainDir = join(root, 'brain');

  process.env.GRAVITYBOT_DATA_DIR = dataDir;
  process.env.GRAVITYBOT_AGENTS_DIR = agentsDir;
  process.env.GRAVITYBOT_SKILLS_DIR = skillsDir;
  process.env.GRAVITYBOT_BRAIN_DIR = brainDir;
  process.env.GRAVITYBOT_PROJECT_ID = 'test-gravitybot-studio-project';
  process.env.GRAVITYBOT_DRY_RUN = '1';
  process.env.GRAVITYBOT_DRY_RUN_FAST = '1';

  return {
    root,
    dataDir,
    agentsDir,
    skillsDir,
    brainDir,
    cleanup() {
      rmSync(root, { recursive: true, force: true });
    }
  };
}

export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function waitFor(fn, { timeoutMs = 4000, intervalMs = 20, message = 'Condition timed out' } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const val = await fn();
    if (val) return val;
    await wait(intervalMs);
  }
  const finalVal = await fn();
  if (finalVal) return finalVal;
  throw new Error(`${message} after ${timeoutMs}ms`);
}
