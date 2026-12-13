// GravityBot Studio server configuration.
// Tweak the defaults below or override them via environment variables (or gitignored studio.local.json).

import { chmodSync, existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = dirname(fileURLToPath(import.meta.url));

function resolveDefaultDataConfigPath(env) {
  if (String(env.GRAVITYBOT_DATA_DIR || '').trim()) {
    return join(resolve(String(env.GRAVITYBOT_DATA_DIR).trim()), 'studio.local.json');
  }
  if (String(env.PLUGIN_DATA || '').trim()) {
    return join(resolve(String(env.PLUGIN_DATA).trim()), 'studio.local.json');
  }
  const appData = String(env.ANTIGRAVITY_APP_DATA_DIR || '').trim()
    ? resolve(String(env.ANTIGRAVITY_APP_DATA_DIR).trim())
    : join(homedir(), '.gemini', 'antigravity');
  return join(appData, 'plugin_data', 'gravitybot', 'studio.local.json');
}

function tightenConfigPermissions(filePath) {
  if (process.platform === 'win32') return;
  try {
    const mode = statSync(filePath).mode & 0o777;
    if ((mode & 0o077) !== 0) {
      chmodSync(filePath, 0o600);
    }
  } catch {
    // ignore best-effort chmod
  }
}

function readLocalConfig(env, localConfigPath = '') {
  if (
    !localConfigPath &&
    (String(env.GRAVITYBOT_DISABLE_LOCAL_CONFIG || '').trim() === '1' ||
      String(env.GRAVITYBOT_DRY_RUN || '').trim() === '1' ||
      String(env.NODE_ENV || '')
        .trim()
        .toLowerCase() === 'test')
  ) {
    return {};
  }
  const candidates = localConfigPath
    ? [localConfigPath]
    : String(env.GRAVITYBOT_DATA_DIR || '').trim()
      ? [resolveDefaultDataConfigPath(env)]
      : [resolveDefaultDataConfigPath(env), join(ROOT_DIR, 'studio.local.json')];

  const chosen = candidates.find((p) => p && existsSync(p));
  if (!chosen) return {};
  tightenConfigPermissions(chosen);
  try {
    const parsed = JSON.parse(readFileSync(chosen, 'utf-8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function normalizeConfigRuntimeMode(raw) {
  const val = String(raw || '')
    .trim()
    .toLowerCase();
  if (val === 'app' || val === 'sidecar') return 'sidecar';
  if (val === 'server' || val === 'headless' || val === 'cli') return 'cli';
  return 'auto';
}

export default function loadStudioConfig(env = process.env, { localConfigPath = '' } = {}) {
  const local = readLocalConfig(env, localConfigPath);
  return {
    runtime: normalizeConfigRuntimeMode(env.GRAVITYBOT_RUNTIME || env.GRAVITYBOT_MODE || local.runtime || 'auto'),
    host: String(env.GRAVITYBOT_HOST || local.host || '127.0.0.1').trim() || '127.0.0.1',
    port:
      Number.parseInt(String(env.ANTIGRAVITY_SIDECAR_WEB_PORT || env.GRAVITYBOT_PORT || local.port || '0'), 10) || 0,
    token: String(
      env.ANTIGRAVITY_SIDECAR_UI_TOKEN ||
        env.ANTIGRAVITY_SIDECAR_AUTH_TOKEN ||
        env.ANTIGRAVITY_SIDECAR_WEB_TOKEN ||
        env.GRAVITYBOT_TOKEN ||
        local.token ||
        ''
    ).trim(),
    tlsCert: String(env.GRAVITYBOT_TLS_CERT || local.tlsCert || '').trim(),
    tlsKey: String(env.GRAVITYBOT_TLS_KEY || local.tlsKey || '').trim(),
    lanHost: String(env.GRAVITYBOT_LAN_HOST || local.lanHost || '').trim(),
    lanPort: Number.parseInt(String(env.GRAVITYBOT_LAN_PORT || local.lanPort || '0'), 10) || 0,
    lanToken: String(env.GRAVITYBOT_LAN_TOKEN || local.lanToken || '').trim(),
    lanTlsCert: String(env.GRAVITYBOT_LAN_TLS_CERT || local.lanTlsCert || '').trim(),
    lanTlsKey: String(env.GRAVITYBOT_LAN_TLS_KEY || local.lanTlsKey || '').trim(),
    allowLanWebhooks:
      /^(1|true|yes)$/i.test(String(env.GRAVITYBOT_ALLOW_LAN_WEBHOOKS || '')) || local.allowLanWebhooks === true,
    allowedOrigins: [
      ...(Array.isArray(local.allowedOrigins) ? local.allowedOrigins : []),
      ...String(env.GRAVITYBOT_ALLOWED_ORIGINS || '').split(',')
    ]
      .map((s) => String(s || '').trim())
      .filter(Boolean)
  };
}
