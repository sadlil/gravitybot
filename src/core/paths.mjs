// Environment, filesystem paths, model selection, and Antigravity project scoping.

import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_BOT_MODEL, STUDIO_PROJECT_NAME } from './constants.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const BUNDLED_SKILL_SLUGS = new Set(['gravitybot']);

function cliDataDirArg() {
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith('--data-dir=')) return arg.slice('--data-dir='.length).trim();
    if (arg.startsWith('--data_dir=')) return arg.slice('--data_dir='.length).trim();
  }
  return '';
}

export function getPluginRoot() {
  const envRoot = process.env.PLUGIN_ROOT?.trim();
  const rawRoot = envRoot ? resolve(envRoot) : resolve(__dirname, '..', '..');
  try {
    return realpathSync(rawRoot);
  } catch {
    return rawRoot;
  }
}

export function resolveAgyBinary() {
  return process.env.GRAVITYBOT_AGY_EXE?.trim() || 'agy';
}

/**
 * Resolves the active Antigravity product data directory across App (`antigravity`),
 * IDE (`antigravity-ide`), and CLI (`antigravity-cli`).
 */
export function resolveAppDataDir() {
  const pluginData = process.env.PLUGIN_DATA?.trim();
  if (pluginData && pluginData.includes('plugin_data')) {
    // ~/.gemini/<product>/plugin_data/<plugin> -> ~/.gemini/<product>
    return resolve(pluginData, '..', '..');
  }
  if (process.env.ANTIGRAVITY_APP_DATA_DIR?.trim()) {
    return resolve(process.env.ANTIGRAVITY_APP_DATA_DIR.trim());
  }
  if (pluginData) {
    return resolve(pluginData, '..', '..');
  }
  const sidecarData = process.env.ANTIGRAVITY_SIDECAR_DATA_DIR?.trim();
  if (sidecarData && sidecarData.includes('sidecar_data')) {
    const idx = sidecarData.indexOf('sidecar_data');
    return resolve(sidecarData.slice(0, idx));
  }
  const geminiRoot = join(homedir(), '.gemini');
  for (const product of ['antigravity', 'antigravity-ide', 'antigravity-cli']) {
    const candidate = join(geminiRoot, product);
    if (existsSync(candidate)) return candidate;
  }
  return join(geminiRoot, 'antigravity');
}

export function resolvePluginDataDir() {
  const cliDir = cliDataDirArg();
  if (cliDir) return resolve(cliDir);
  if (process.env.PLUGIN_DATA?.trim()) {
    return resolve(process.env.PLUGIN_DATA.trim());
  }
  return join(resolveAppDataDir(), 'plugin_data', 'gravitybot');
}

function migrateLegacyStateIfNeeded(targetDataDir) {
  const targetState = join(targetDataDir, 'gravitybot_state.json');
  if (existsSync(targetState)) return;
  const legacyRoot = resolve(__dirname, '..', '..');
  let resolvedLegacyRoot = legacyRoot;
  try {
    resolvedLegacyRoot = realpathSync(legacyRoot);
  } catch {
    // keep raw
  }
  const legacyState = join(resolvedLegacyRoot, 'data', 'gravitybot_state.json');
  if (legacyState === targetState || !existsSync(legacyState)) return;
  try {
    mkdirSync(targetDataDir, { recursive: true, mode: 0o700 });
    copyFileSync(legacyState, targetState);
    try {
      chmodSync(targetState, 0o600);
    } catch {
      // ignore on platforms without POSIX chmod
    }
  } catch {
    // ignore best-effort migration failure
  }
}

function migrateLegacySkillsIfNeeded(targetSkillsDir) {
  const legacySkillsDir = join(resolve(__dirname, '..', '..'), 'skills');
  if (resolve(legacySkillsDir) === resolve(targetSkillsDir) || !existsSync(legacySkillsDir)) return;
  try {
    for (const entry of readdirSync(legacySkillsDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || BUNDLED_SKILL_SLUGS.has(entry.name)) continue;
      const src = join(legacySkillsDir, entry.name);
      const dest = join(targetSkillsDir, entry.name);
      if (!existsSync(dest) && existsSync(join(src, 'SKILL.md'))) {
        mkdirSync(targetSkillsDir, { recursive: true });
        cpSync(src, dest, { recursive: true });
      }
    }
  } catch {
    // ignore best-effort migration failure
  }
}

export function getDataDir() {
  if (process.env.GRAVITYBOT_DATA_DIR?.trim()) {
    const explicit = resolve(process.env.GRAVITYBOT_DATA_DIR.trim());
    mkdirSync(explicit, { recursive: true });
    return explicit;
  }
  const dir = resolvePluginDataDir();
  mkdirSync(dir, { recursive: true });
  migrateLegacyStateIfNeeded(dir);
  return dir;
}

export function getStatePath() {
  return join(getDataDir(), 'gravitybot_state.json');
}

export function getBrainDir() {
  if (process.env.GRAVITYBOT_BRAIN_DIR?.trim()) return resolve(process.env.GRAVITYBOT_BRAIN_DIR.trim());
  if (isDryRun()) return join(getDataDir(), 'dry-run-brain');
  return join(resolveAppDataDir(), 'brain');
}

export function getCandidateBrainDirs() {
  if (process.env.GRAVITYBOT_BRAIN_DIR?.trim()) return [resolve(process.env.GRAVITYBOT_BRAIN_DIR.trim())];
  if (isDryRun()) return [join(getDataDir(), 'dry-run-brain')];
  const geminiRoot = join(homedir(), '.gemini');
  const primary = getBrainDir();
  const others = ['antigravity', 'antigravity-ide', 'antigravity-cli'].map((p) => join(geminiRoot, p, 'brain'));
  return Array.from(new Set([primary, ...others]));
}

export function getSkillsDir() {
  if (process.env.GRAVITYBOT_SKILLS_DIR?.trim()) {
    const explicit = resolve(process.env.GRAVITYBOT_SKILLS_DIR.trim());
    mkdirSync(explicit, { recursive: true });
    return explicit;
  }
  const dir = join(getDataDir(), 'skills');
  mkdirSync(dir, { recursive: true });
  migrateLegacySkillsIfNeeded(dir);
  return dir;
}

export function getComputerRootDir() {
  if (process.env.GRAVITYBOT_COMPUTER_DIR?.trim()) {
    const explicit = resolve(process.env.GRAVITYBOT_COMPUTER_DIR.trim());
    mkdirSync(explicit, { recursive: true });
    return explicit;
  }
  const dir = join(getDataDir(), 'computer');
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function getSharedComputerDir() {
  const dir = join(getComputerRootDir(), 'shared');
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function getBotComputerDir(botId) {
  const safeId =
    String(botId || 'bot')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'bot';
  const dir = join(getComputerRootDir(), 'bots', safeId);
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function getConversationBrowserSandboxDirs(conversationId) {
  if (!conversationId || String(conversationId).startsWith('dry_')) {
    const dryBase = join(getBrainDir(), String(conversationId || 'dry'), 'browser_sandbox');
    return {
      baseDir: dryBase,
      uploadsDir: join(dryBase, 'uploads'),
      referencesDir: join(dryBase, 'references')
    };
  }
  const candidates = getCandidateBrainDirs();
  const existingConvDir = candidates.map((b) => join(b, conversationId)).find((p) => existsSync(p));
  const convRoot = existingConvDir || join(getBrainDir(), conversationId);
  const baseDir = join(convRoot, 'browser_sandbox');
  return {
    baseDir,
    uploadsDir: join(baseDir, 'uploads'),
    referencesDir: join(baseDir, 'references')
  };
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

const MODEL_ALIASES = {
  hydrogen: 'gemini-4-hydrogen-medium',
  'hydrogen-mid': 'gemini-4-hydrogen-medium',
  hydrogen_mid: 'gemini-4-hydrogen-medium',
  'hydrogen-medium': 'gemini-4-hydrogen-medium',
  hydrogen_medium: 'gemini-4-hydrogen-medium',
  'hydrogen-high': 'gemini-4-hydrogen-high',
  hydrogen_high: 'gemini-4-hydrogen-high',
  'hydrogen-xhigh': 'gemini-4-hydrogen-xhigh',
  hydrogen_xhigh: 'gemini-4-hydrogen-xhigh',
  'hydrogen-low': 'gemini-4-hydrogen-low',
  hydrogen_low: 'gemini-4-hydrogen-low'
};

/**
 * Resolves the model passed to `agentapi`. Defaults to Antigravity's fast
 * Gemini 4 Hydrogen (Medium) model (`gemini-4-hydrogen-medium`).
 */
export function resolveModel(bot) {
  const override = process.env.GRAVITYBOT_DEFAULT_MODEL?.trim();
  const raw = String(bot?.model || 'default').trim();
  if (!raw || raw === 'default' || raw === 'auto') return override || DEFAULT_BOT_MODEL;
  return MODEL_ALIASES[raw.toLowerCase()] || raw;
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
