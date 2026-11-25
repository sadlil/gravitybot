import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import { join } from 'node:path';
import { setupTestEnv } from './helpers.mjs';

const env = setupTestEnv('gb-studio-cfg-');
test.after(() => env.cleanup());

const { default: loadStudioConfig } = await import('../studio.config.mjs');
const { createStudioServer } = await import('../src/studio/server.mjs');

async function getFreePort() {
  const s = createServer();
  await new Promise((resolve) => s.listen(0, '127.0.0.1', resolve));
  const port = s.address().port;
  await new Promise((resolve) => s.close(resolve));
  return port;
}

function rawHttpGet({ port, path, headers = {} }) {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ hostname: '127.0.0.1', port, path, method: 'GET', headers }, (res) => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('studio.config.mjs provides safe defaults, reads env overrides, and loads studio.local.json', () => {
  const defaults = loadStudioConfig({ GRAVITYBOT_DRY_RUN: '1' });
  assert.equal(defaults.host, '127.0.0.1');
  assert.equal(defaults.port, 0);
  assert.equal(defaults.token, '');
  assert.equal(defaults.lanPort, 0);
  assert.equal(defaults.lanToken, '');
  assert.deepEqual(defaults.allowedOrigins, []);

  const fromEnv = loadStudioConfig({
    GRAVITYBOT_DRY_RUN: '1',
    GRAVITYBOT_HOST: '0.0.0.0',
    ANTIGRAVITY_SIDECAR_WEB_PORT: '4517',
    ANTIGRAVITY_SIDECAR_UI_TOKEN: 'env-secret',
    GRAVITYBOT_LAN_HOST: '0.0.0.0',
    GRAVITYBOT_LAN_PORT: '4518',
    GRAVITYBOT_LAN_TOKEN: 'lan-secret',
    GRAVITYBOT_ALLOWED_ORIGINS: 'http://192.168.1.50:4517, https://studio.example.com'
  });
  assert.equal(fromEnv.host, '0.0.0.0');
  assert.equal(fromEnv.port, 4517);
  assert.equal(fromEnv.token, 'env-secret');
  assert.equal(fromEnv.lanHost, '0.0.0.0');
  assert.equal(fromEnv.lanPort, 4518);
  assert.equal(fromEnv.lanToken, 'lan-secret');
  assert.deepEqual(fromEnv.allowedOrigins, ['http://192.168.1.50:4517', 'https://studio.example.com']);

  // studio.local.json loads even when GRAVITYBOT_DATA_DIR is set, and env vars take precedence
  const localFile = join(env.root, 'studio.local.json');
  writeFileSync(
    localFile,
    JSON.stringify({
      lanHost: '0.0.0.0',
      lanPort: 4519,
      lanToken: 'local-tok',
      allowedOrigins: ['http://192.168.1.10:4519']
    }),
    'utf-8'
  );
  const fromLocal = loadStudioConfig({ GRAVITYBOT_DATA_DIR: env.dataDir }, { localConfigPath: localFile });
  assert.equal(fromLocal.lanHost, '0.0.0.0');
  assert.equal(fromLocal.lanPort, 4519);
  assert.equal(fromLocal.lanToken, 'local-tok');
  assert.deepEqual(fromLocal.allowedOrigins, ['http://192.168.1.10:4519']);

  const envOverLocal = loadStudioConfig(
    { GRAVITYBOT_DATA_DIR: env.dataDir, GRAVITYBOT_LAN_TOKEN: 'override-tok' },
    { localConfigPath: localFile }
  );
  assert.equal(envOverLocal.lanToken, 'override-tok');
  assert.equal(envOverLocal.lanPort, 4519);
});

test('createStudioServer refuses non-loopback host without auth token', async () => {
  const studio = createStudioServer({ host: '0.0.0.0', port: 0, token: '', lanPort: 0 });
  try {
    await assert.rejects(() => studio.start(), /Refusing to bind GravityBot Studio to non-loopback host/);
  } finally {
    await studio.stop();
  }
});

test('createStudioServer auto-generates an ephemeral token on loopback when no token is provided', async () => {
  const studio = createStudioServer({ host: '127.0.0.1', port: 0, token: '', lanPort: 0 });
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

test('createStudioServer isolates secondary LAN listener tokens and enforces CORS without Host reflection', async () => {
  const lanPort = await getFreePort();
  const studio = createStudioServer({
    host: '127.0.0.1',
    port: 0,
    token: 'hub-tok',
    lanHost: '0.0.0.0',
    lanPort,
    lanToken: 'lan-tok',
    allowedOrigins: ['http://192.168.1.50:4517']
  });
  try {
    const info = await studio.start();
    assert.ok(info.port > 0);
    assert.equal(info.lanPort, lanPort);

    // Primary Hub port accepts hub-tok and rejects unauthenticated + lan-tok requests
    assert.equal((await fetch(`http://127.0.0.1:${info.port}/api/bootstrap`)).status, 401);
    assert.equal((await fetch(`http://127.0.0.1:${info.port}/api/bootstrap?token=lan-tok`)).status, 401);
    assert.equal((await fetch(`http://127.0.0.1:${info.port}/api/bootstrap?token=hub-tok`)).status, 200);

    // Secondary LAN port accepts lan-tok and rejects missing, wrong, and primary hub-tok
    assert.equal((await fetch(`http://127.0.0.1:${info.lanPort}/api/bootstrap`)).status, 401);
    assert.equal((await fetch(`http://127.0.0.1:${info.lanPort}/api/bootstrap?token=bad`)).status, 401);
    assert.equal((await fetch(`http://127.0.0.1:${info.lanPort}/api/bootstrap?token=hub-tok`)).status, 401);
    assert.equal((await fetch(`http://127.0.0.1:${info.lanPort}/api/bootstrap?token=lan-tok`)).status, 200);

    // CORS admits configured allowedOrigins and rejects unknown origins / spoofed Host reflection
    const allowedCors = await rawHttpGet({
      port: info.lanPort,
      path: '/api/bootstrap?token=lan-tok',
      headers: { Origin: 'http://192.168.1.50:4517' }
    });
    assert.equal(allowedCors.status, 200);
    assert.equal(allowedCors.headers['access-control-allow-origin'], 'http://192.168.1.50:4517');

    const spoofedCors = await rawHttpGet({
      port: info.lanPort,
      path: '/api/bootstrap?token=lan-tok',
      headers: { Host: 'evil.example:4517', Origin: 'http://evil.example:4517' }
    });
    assert.equal(spoofedCors.status, 200);
    assert.equal(spoofedCors.headers['access-control-allow-origin'], undefined);
  } finally {
    await studio.stop();
  }
});

test('createStudioServer skips LAN listener when lanToken is missing or lanPort conflicts', async () => {
  // 1. Missing lanToken skips LAN listener even on loopback lanHost; primary stays up
  const missingTokPort = await getFreePort();
  const studioNoTok = createStudioServer({
    host: '127.0.0.1',
    port: 0,
    token: 'hub-tok',
    lanHost: '127.0.0.1',
    lanPort: missingTokPort,
    lanToken: ''
  });
  try {
    const info = await studioNoTok.start();
    assert.ok(info.port > 0);
    assert.equal(info.lanPort, 0);
    assert.equal((await fetch(`http://127.0.0.1:${info.port}/api/bootstrap?token=hub-tok`)).status, 200);
  } finally {
    await studioNoTok.stop();
  }

  // 2. Port conflict on lanPort logs warning and falls back gracefully while primary stays up
  const blocker = createServer();
  await new Promise((resolve) => blocker.listen(0, '127.0.0.1', resolve));
  const busyPort = blocker.address().port;
  const studioConflict = createStudioServer({
    host: '127.0.0.1',
    port: 0,
    token: 'hub-tok',
    lanHost: '127.0.0.1',
    lanPort: busyPort,
    lanToken: 'lan-tok'
  });
  try {
    const info = await studioConflict.start();
    assert.ok(info.port > 0);
    assert.equal(info.lanPort, 0);
    assert.equal((await fetch(`http://127.0.0.1:${info.port}/api/bootstrap?token=hub-tok`)).status, 200);
  } finally {
    await studioConflict.stop();
    await new Promise((resolve) => blocker.close(resolve));
  }
});
