// GravityBot plugin installer & uninstaller CLI logic.
// Prefers Antigravity's native `agy plugin install` / `uninstall` when available,
// and falls back cleanly to a self-contained copy install into `~/.gemini/config/plugins/gravitybot`
// (or a contributor `--link` install) without ever touching user data in `${PLUGIN_DATA}`.

import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveAgyBinary } from './paths.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const PLUGIN_DIR_NAME = 'gravitybot';

// Runtime files & directories copied during a standalone `--copy` / fallback install.
const RUNTIME_ENTRIES = [
  'plugin.json',
  'package.json',
  'README.md',
  'mcp_config.json',
  'hooks.json',
  'studio.config.mjs',
  'agents',
  'assets',
  'bin',
  'hooks',
  'mcp',
  'rules',
  'sidecars',
  'skills',
  'src'
];

const EXECUTABLE_ENTRIES = [
  'bin/gravitybot.mjs',
  'hooks/hook_runner.mjs',
  'mcp/server.mjs',
  'sidecars/studio/server.mjs'
];

export function getDefaultSourceDir() {
  return resolve(__dirname, '..', '..');
}

export function resolveAntigravityConfigDir(explicitConfigDir = null) {
  if (explicitConfigDir && String(explicitConfigDir).trim()) {
    return resolve(String(explicitConfigDir).trim());
  }
  if (process.env.ANTIGRAVITY_CONFIG_DIR?.trim()) {
    return resolve(process.env.ANTIGRAVITY_CONFIG_DIR.trim());
  }
  return join(homedir(), '.gemini', 'config');
}

export function resolvePluginInstallDir(explicitConfigDir = null) {
  return join(resolveAntigravityConfigDir(explicitConfigDir), 'plugins', PLUGIN_DIR_NAME);
}

export function isAgyCliAvailable(agyPath = resolveAgyBinary()) {
  try {
    execFileSync(agyPath, ['--version'], {
      encoding: 'utf-8',
      timeout: 5_000,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    return true;
  } catch {
    return false;
  }
}

function readManifest(sourceDir) {
  const manifestPath = join(sourceDir, 'plugin.json');
  if (!existsSync(manifestPath)) {
    throw new Error(`plugin.json not found in ${sourceDir}`);
  }
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
  } catch (err) {
    throw new Error(`Invalid plugin.json: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
  }
  if (!manifest || manifest.name !== PLUGIN_DIR_NAME) {
    throw new Error(`Expected plugin.json name "${PLUGIN_DIR_NAME}", got "${manifest?.name || ''}"`);
  }
  return manifest;
}

function removeExistingPath(targetPath) {
  let stat;
  try {
    stat = lstatSync(targetPath);
  } catch {
    return false;
  }
  if (stat.isSymbolicLink() || stat.isFile()) {
    unlinkSync(targetPath);
  } else {
    rmSync(targetPath, { recursive: true, force: true });
  }
  return true;
}

function isSameRealPath(a, b) {
  try {
    return realpathSync(a) === realpathSync(b);
  } catch {
    return resolve(a) === resolve(b);
  }
}

function copyPluginBundle(sourceDir, targetDir) {
  const pluginsRoot = dirname(targetDir);
  mkdirSync(pluginsRoot, { recursive: true });

  // Avoid wiping source if invoked directly from an already-installed plugin directory.
  if (existsSync(targetDir) && !lstatSync(targetDir).isSymbolicLink() && isSameRealPath(sourceDir, targetDir)) {
    return { replaced: false, alreadyInPlace: true };
  }

  const stageDir = join(pluginsRoot, `.${PLUGIN_DIR_NAME}.install-${process.pid}-${Date.now()}`);
  mkdirSync(stageDir, { recursive: true });

  try {
    for (const entry of RUNTIME_ENTRIES) {
      const src = join(sourceDir, entry);
      if (!existsSync(src)) continue;
      cpSync(src, join(stageDir, entry), {
        recursive: true,
        filter: (p) => !p.endsWith('.DS_Store') && !p.includes('/.git/') && !p.endsWith('/.git')
      });
    }

    for (const rel of EXECUTABLE_ENTRIES) {
      const p = join(stageDir, rel);
      if (existsSync(p)) {
        try {
          chmodSync(p, 0o755);
        } catch {
          // ignore on platforms without POSIX chmod
        }
      }
    }

    const replaced = removeExistingPath(targetDir);
    renameSync(stageDir, targetDir);
    return { replaced, alreadyInPlace: false };
  } catch (err) {
    rmSync(stageDir, { recursive: true, force: true });
    throw err;
  }
}

function linkPluginBundle(sourceDir, targetDir) {
  const pluginsRoot = dirname(targetDir);
  mkdirSync(pluginsRoot, { recursive: true });

  if (existsSync(targetDir)) {
    const st = lstatSync(targetDir);
    if (!st.isSymbolicLink() && isSameRealPath(sourceDir, targetDir)) {
      return { replaced: false, alreadyInPlace: true };
    }
  }

  const replaced = removeExistingPath(targetDir);
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  symlinkSync(resolve(sourceDir), targetDir, linkType);
  return { replaced, alreadyInPlace: false };
}

/**
 * Installs GravityBot into Antigravity's global plugins directory.
 *
 * @param {object} [options]
 * @param {'auto'|'agy'|'copy'|'link'} [options.mode='auto']
 * @param {string|null} [options.configDir=null]
 * @param {string|null} [options.sourceDir=null]
 * @param {string} [options.agyPath='agy']
 */
export function installPlugin({
  mode = 'auto',
  configDir = null,
  sourceDir = null,
  agyPath = resolveAgyBinary()
} = {}) {
  const src = resolve(sourceDir || getDefaultSourceDir());
  const manifest = readManifest(src);
  const targetDir = resolvePluginInstallDir(configDir);
  const usingCustomConfigDir = Boolean(
    (configDir && String(configDir).trim()) || process.env.ANTIGRAVITY_CONFIG_DIR?.trim()
  );

  if (mode === 'link') {
    const res = linkPluginBundle(src, targetDir);
    return {
      ok: true,
      method: 'link',
      name: manifest.name,
      version: manifest.version || '',
      sourceDir: src,
      targetDir,
      ...res
    };
  }

  if (mode === 'agy' || (mode === 'auto' && !usingCustomConfigDir && isAgyCliAvailable(agyPath))) {
    try {
      const output = execFileSync(agyPath, ['plugin', 'install', src], {
        encoding: 'utf-8',
        timeout: 30_000,
        stdio: ['ignore', 'pipe', 'pipe']
      });
      return {
        ok: true,
        method: 'agy',
        name: manifest.name,
        version: manifest.version || '',
        sourceDir: src,
        targetDir,
        replaced: /replaced existing/i.test(output),
        output: output.trim()
      };
    } catch (err) {
      if (mode === 'agy') {
        const detail = String(err?.stderr || err?.message || 'agy plugin install failed').trim();
        throw new Error(detail, { cause: err });
      }
      // In 'auto' mode, fall back cleanly to copy install if `agy` errored unexpectedly.
    }
  }

  const res = copyPluginBundle(src, targetDir);
  return {
    ok: true,
    method: 'copy',
    name: manifest.name,
    version: manifest.version || '',
    sourceDir: src,
    targetDir,
    ...res
  };
}

/**
 * Uninstalls GravityBot from Antigravity's global plugins directory while preserving `${PLUGIN_DATA}`.
 */
export function uninstallPlugin({ configDir = null, agyPath = resolveAgyBinary(), useAgy = true } = {}) {
  const targetDir = resolvePluginInstallDir(configDir);
  const usingCustomConfigDir = Boolean(
    (configDir && String(configDir).trim()) || process.env.ANTIGRAVITY_CONFIG_DIR?.trim()
  );

  if (useAgy && !usingCustomConfigDir && isAgyCliAvailable(agyPath)) {
    try {
      const output = execFileSync(agyPath, ['plugin', 'uninstall', PLUGIN_DIR_NAME], {
        encoding: 'utf-8',
        timeout: 15_000,
        stdio: ['ignore', 'pipe', 'pipe']
      });
      return {
        ok: true,
        method: 'agy',
        removed: true,
        targetDir,
        output: output.trim()
      };
    } catch {
      // Fall through to filesystem cleanup (e.g., if installed via symlink/copy or not tracked in config.json)
    }
  }

  const removed = removeExistingPath(targetDir);
  return {
    ok: true,
    method: 'fs',
    removed,
    targetDir
  };
}
