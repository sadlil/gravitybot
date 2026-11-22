// Environment, filesystem paths, model selection, and Antigravity project scoping.

import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STUDIO_PROJECT_NAME } from './constants.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));

export function getPluginRoot() {
  const rawRoot = resolve(__dirname, '..', '..');
  try {
    return realpathSync(rawRoot);
  } catch {
    return rawRoot;
  }
}

export function getDataDir() {
  const dir = process.env.GRAVITYBOT_DATA_DIR
    ? resolve(process.env.GRAVITYBOT_DATA_DIR)
    : join(getPluginRoot(), 'data');
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function getStatePath() {
  return join(getDataDir(), 'gravitybot_state.json');
}

export function getBrainDir() {
  if (process.env.GRAVITYBOT_BRAIN_DIR) return resolve(process.env.GRAVITYBOT_BRAIN_DIR);
  if (isDryRun()) return join(getDataDir(), 'dry-run-brain');
  return join(homedir(), '.gemini', 'antigravity', 'brain');
}

export function getSkillsDir() {
  const dir = process.env.GRAVITYBOT_SKILLS_DIR
    ? resolve(process.env.GRAVITYBOT_SKILLS_DIR)
    : join(getPluginRoot(), 'skills');
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function getAgentsDir() {
  const dir = process.env.GRAVITYBOT_AGENTS_DIR
    ? resolve(process.env.GRAVITYBOT_AGENTS_DIR)
    : join(getPluginRoot(), 'agents');
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function isDryRun() {
  return /^(1|true|yes)$/i.test(String(process.env.GRAVITYBOT_DRY_RUN || ''));
}

/**
 * Resolves the dedicated Antigravity project ID for `gravitybot/studio` so
 * Bot conversations stay organized strictly inside that project.
 */
export function resolveStudioProjectId() {
  if (process.env.GRAVITYBOT_PROJECT_ID?.trim()) {
    return process.env.GRAVITYBOT_PROJECT_ID.trim();
  }
  const configDir = join(homedir(), '.gemini', 'config');

  try {
    const cfgPath = join(configDir, 'config.json');
    if (existsSync(cfgPath)) {
      const cfg = JSON.parse(readFileSync(cfgPath, 'utf-8'));
      const pid = cfg?.sidecars?.[STUDIO_PROJECT_NAME]?.projectId;
      if (pid && typeof pid === 'string') return pid.trim();
    }
  } catch {
    // fall through to projects directory scan
  }

  try {
    const projectsDir = join(configDir, 'projects');
    if (existsSync(projectsDir)) {
      for (const file of readdirSync(projectsDir)) {
        if (!file.endsWith('.json')) continue;
        try {
          const p = JSON.parse(readFileSync(join(projectsDir, file), 'utf-8'));
          if (p?.name === STUDIO_PROJECT_NAME || p?.sidecar?.sidecarId === STUDIO_PROJECT_NAME) {
            if (p.id) return String(p.id).trim();
          }
        } catch {
          // ignore malformed project files
        }
      }
    }
  } catch {
    // ignore
  }

  return process.env.ANTIGRAVITY_PROJECT_ID?.trim() || null;
}

/**
 * Resolves the model tier passed to `agentapi`. Defaults to Antigravity's
 * scaled `pro` tier so conversational configuration stays reliable.
 */
export function resolveModel(bot) {
  const override = process.env.GRAVITYBOT_DEFAULT_MODEL?.trim();
  const raw = String(bot?.model || 'auto').trim();
  if (!raw || raw === 'auto' || raw === 'default') return override || 'pro';
  return raw;
}

export function resolveTimezone(settings = {}) {
  const tz = settings?.timezone;
  if (tz && tz !== 'auto') {
    try {
      Intl.DateTimeFormat('en-US', { timeZone: tz });
      return tz;
    } catch {
      // fall through to system timezone
    }
  }
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}
