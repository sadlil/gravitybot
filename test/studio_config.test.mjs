import test from 'node:test';
import assert from 'node:assert/strict';
import loadStudioConfig from '../studio.config.mjs';
import { createStudioServer } from '../src/studio/server.mjs';

test('studio.config.mjs provides safe defaults and reads environment overrides', () => {
  const defaults = loadStudioConfig({});
  assert.equal(defaults.host, '127.0.0.1');
  assert.equal(defaults.port, 0);
  assert.equal(defaults.token, '');
  assert.deepEqual(defaults.allowedOrigins, []);

  const fromEnv = loadStudioConfig({
    GRAVITYBOT_HOST: '0.0.0.0',
    ANTIGRAVITY_SIDECAR_WEB_PORT: '4517',
    ANTIGRAVITY_SIDECAR_UI_TOKEN: 'env-secret',
    GRAVITYBOT_ALLOWED_ORIGINS: 'http://192.168.1.50:4517, https://studio.example.com'
  });
  assert.equal(fromEnv.host, '0.0.0.0');
  assert.equal(fromEnv.port, 4517);
  assert.equal(fromEnv.token, 'env-secret');
  assert.deepEqual(fromEnv.allowedOrigins, ['http://192.168.1.50:4517', 'https://studio.example.com']);
});

test('createStudioServer refuses non-loopback host without auth token', async () => {
  const studio = createStudioServer({ host: '0.0.0.0', port: 0, token: '' });
  try {
    await assert.rejects(() => studio.start(), /Refusing to bind GravityBot Studio to non-loopback host/);
  } finally {
    await studio.stop();
  }
});

test('createStudioServer auto-generates an ephemeral token on loopback when no token is provided', async () => {
  const studio = createStudioServer({ host: '127.0.0.1', port: 0, token: '' });
  try {
    const info = await studio.start();
    assert.ok(info.token && info.token.length >= 32);
    const unauth = await fetch(`http://127.0.0.1:${info.port}/api/version`);
    assert.equal(unauth.status, 401);
    const authed = await fetch(`http://127.0.0.1:${info.port}/api/version`, {
      headers: { 'X-Sidecar-Token': info.token }
    });
    assert.equal(authed.status, 200);
  } finally {
    await studio.stop();
  }
});
