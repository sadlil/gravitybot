import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isLoopbackHost, loadStudioConfig } from '../src/studio/config.mjs';
import { createStudioServer } from '../src/studio/server.mjs';

test('loadStudioConfig resolves overrides > env > studio.config.json > defaults', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gb-studio-config-'));
  const configPath = join(dir, 'studio.config.json');
  try {
    // 1. Defaults when config file does not exist
    const defaults = loadStudioConfig({}, { GRAVITYBOT_CONFIG_PATH: configPath });
    assert.equal(defaults.host, '127.0.0.1');
    assert.equal(defaults.port, 0);
    assert.equal(defaults.token, '');
    assert.deepEqual(defaults.allowedOrigins, []);

    // 2. Reads studio.config.json
    writeFileSync(
      configPath,
      JSON.stringify({
        host: '0.0.0.0',
        port: 4517,
        token: 'file-secret',
        allowedOrigins: ['http://192.168.1.50:4517']
      }),
      'utf-8'
    );
    const fromFile = loadStudioConfig({}, { GRAVITYBOT_CONFIG_PATH: configPath });
    assert.equal(fromFile.host, '0.0.0.0');
    assert.equal(fromFile.port, 4517);
    assert.equal(fromFile.token, 'file-secret');
    assert.deepEqual(fromFile.allowedOrigins, ['http://192.168.1.50:4517']);

    // 3. Env vars override config file
    const fromEnv = loadStudioConfig(
      {},
      {
        GRAVITYBOT_CONFIG_PATH: configPath,
        GRAVITYBOT_HOST: '127.0.0.1',
        ANTIGRAVITY_SIDECAR_WEB_PORT: '4600',
        ANTIGRAVITY_SIDECAR_UI_TOKEN: 'env-secret',
        GRAVITYBOT_ALLOWED_ORIGINS: 'https://studio.example.com'
      }
    );
    assert.equal(fromEnv.host, '127.0.0.1');
    assert.equal(fromEnv.port, 4600);
    assert.equal(fromEnv.token, 'env-secret');
    assert.deepEqual(fromEnv.allowedOrigins, ['http://192.168.1.50:4517', 'https://studio.example.com']);

    // 4. Explicit overrides win over env and file
    const fromOverrides = loadStudioConfig(
      { host: 'localhost', port: 4700, token: 'arg-secret' },
      {
        GRAVITYBOT_CONFIG_PATH: configPath,
        GRAVITYBOT_HOST: '0.0.0.0',
        ANTIGRAVITY_SIDECAR_WEB_PORT: '4600',
        ANTIGRAVITY_SIDECAR_UI_TOKEN: 'env-secret'
      }
    );
    assert.equal(fromOverrides.host, 'localhost');
    assert.equal(fromOverrides.port, 4700);
    assert.equal(fromOverrides.token, 'arg-secret');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('createStudioServer refuses non-loopback host without auth token', async () => {
  assert.equal(isLoopbackHost('127.0.0.1'), true);
  assert.equal(isLoopbackHost('localhost'), true);
  assert.equal(isLoopbackHost('::1'), true);
  assert.equal(isLoopbackHost('0.0.0.0'), false);

  const studio = createStudioServer({ host: '0.0.0.0', port: 0, token: '' });
  try {
    await assert.rejects(() => studio.start(), /Refusing to bind GravityBot Studio to non-loopback host/);
  } finally {
    await studio.stop();
  }
});
