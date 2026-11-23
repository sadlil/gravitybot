// Studio server configuration loader (explicit args > env vars > studio.config.json > defaults).

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { getDataDir, getPluginRoot } from '../core/paths.mjs';

export function isLoopbackHost(host) {
  const normalized = String(host || '').trim().toLowerCase();
  return normalized === '127.0.0.1' || normalized === 'localhost' || normalized === '::1';
}

export function getStudioConfigPath(env = process.env) {
  const explicit = String(env.GRAVITYBOT_CONFIG_PATH || '').trim();
  if (explicit) return resolve(explicit);
  const dataConfig = join(getDataDir(), 'studio.config.json');
  if (existsSync(dataConfig)) return dataConfig;
  if (!String(env.GRAVITYBOT_DATA_DIR || '').trim()) {
    const rootConfig = join(getPluginRoot(), 'studio.config.json');
    if (existsSync(rootConfig)) return rootConfig;
  }
  return dataConfig;
}

function readConfigFile(configPath) {
  if (!configPath || !existsSync(configPath)) return {};
  try {
    const parsed = JSON.parse(readFileSync(configPath, 'utf-8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (err) {
    console.warn(`[gravitybot studio] failed to parse config file ${configPath}:`, err instanceof Error ? err.message : err);
    return {};
  }
}

function parsePort(value) {
  if (value === undefined || value === null || value === '') return null;
  const num = Number.parseInt(String(value).trim(), 10);
  return Number.isFinite(num) && num >= 0 && num <= 65535 ? num : null;
}

function parseOrigins(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item || '').trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

/**
 * Resolves Studio server configuration with precedence:
 *   explicit overrides > environment variables > studio.config.json > defaults
 */
export function loadStudioConfig(overrides = {}, env = process.env) {
  const configPath = getStudioConfigPath(env);
  const fileConfig = readConfigFile(configPath);

  const envPort = parsePort(env.ANTIGRAVITY_SIDECAR_WEB_PORT ?? env.GRAVITYBOT_PORT);
  const filePort = parsePort(fileConfig.port);
  const overridePort = parsePort(overrides.port);
  const port = overridePort ?? envPort ?? filePort ?? 0;

  const envHost = String(env.GRAVITYBOT_HOST || '').trim();
  const fileHost = String(fileConfig.host || '').trim();
  const overrideHost = String(overrides.host || '').trim();
  const host = overrideHost || envHost || fileHost || '127.0.0.1';

  const envToken = String(
    env.ANTIGRAVITY_SIDECAR_UI_TOKEN ??
      env.ANTIGRAVITY_SIDECAR_AUTH_TOKEN ??
      env.ANTIGRAVITY_SIDECAR_WEB_TOKEN ??
      env.GRAVITYBOT_TOKEN ??
      ''
  ).trim();
  const fileToken = String(fileConfig.token || '').trim();
  const overrideToken = overrides.token !== undefined && overrides.token !== null ? String(overrides.token).trim() : null;
  const token = overrideToken !== null ? overrideToken : envToken || fileToken || '';

  const allowedOrigins = Array.from(
    new Set([
      ...parseOrigins(fileConfig.allowedOrigins),
      ...parseOrigins(env.GRAVITYBOT_ALLOWED_ORIGINS),
      ...parseOrigins(overrides.allowedOrigins)
    ])
  );

  return {
    port,
    host,
    token,
    allowedOrigins,
    configPath
  };
}
