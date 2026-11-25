// GravityBot Studio server configuration.
// Tweak the defaults below or override them via environment variables (or gitignored studio.local.json).

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = dirname(fileURLToPath(import.meta.url));

function readLocalConfig(env, localConfigPath = '') {
  if (
    !localConfigPath &&
    (String(env.GRAVITYBOT_DISABLE_LOCAL_CONFIG || '').trim() === '1' ||
      String(env.GRAVITYBOT_DRY_RUN || '').trim() === '1' ||
      String(env.NODE_ENV || '').trim().toLowerCase() === 'test')
  ) {
    return {};
  }
  const localPath = localConfigPath || join(ROOT_DIR, 'studio.local.json');
  if (!existsSync(localPath)) return {};
  try {
    const parsed = JSON.parse(readFileSync(localPath, 'utf-8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export default function loadStudioConfig(env = process.env, { localConfigPath = '' } = {}) {
  const local = readLocalConfig(env, localConfigPath);
  return {
    host: String(env.GRAVITYBOT_HOST || local.host || '127.0.0.1').trim() || '127.0.0.1',
    port: Number.parseInt(String(env.ANTIGRAVITY_SIDECAR_WEB_PORT || env.GRAVITYBOT_PORT || local.port || '0'), 10) || 0,
    token: String(
      env.ANTIGRAVITY_SIDECAR_UI_TOKEN ||
        env.ANTIGRAVITY_SIDECAR_AUTH_TOKEN ||
        env.ANTIGRAVITY_SIDECAR_WEB_TOKEN ||
        env.GRAVITYBOT_TOKEN ||
        local.token ||
        ''
    ).trim(),
    lanHost: String(env.GRAVITYBOT_LAN_HOST || local.lanHost || '').trim(),
    lanPort: Number.parseInt(String(env.GRAVITYBOT_LAN_PORT || local.lanPort || '0'), 10) || 0,
    lanToken: String(env.GRAVITYBOT_LAN_TOKEN || local.lanToken || '').trim(),
    allowedOrigins: [
      ...(Array.isArray(local.allowedOrigins) ? local.allowedOrigins : []),
      ...String(env.GRAVITYBOT_ALLOWED_ORIGINS || '').split(',')
    ]
      .map((s) => String(s || '').trim())
      .filter(Boolean)
  };
}
