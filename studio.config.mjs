// GravityBot Studio server configuration.
// Tweak the defaults below or override them via environment variables.

export default function loadStudioConfig(env = process.env) {
  return {
    host: String(env.GRAVITYBOT_HOST || '127.0.0.1').trim() || '127.0.0.1',
    port: Number.parseInt(String(env.ANTIGRAVITY_SIDECAR_WEB_PORT || env.GRAVITYBOT_PORT || '0'), 10) || 0,
    token: String(
      env.ANTIGRAVITY_SIDECAR_UI_TOKEN ||
        env.ANTIGRAVITY_SIDECAR_AUTH_TOKEN ||
        env.ANTIGRAVITY_SIDECAR_WEB_TOKEN ||
        env.GRAVITYBOT_TOKEN ||
        ''
    ).trim(),
    allowedOrigins: String(env.GRAVITYBOT_ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  };
}
