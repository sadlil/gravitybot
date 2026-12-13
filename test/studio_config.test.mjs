import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { join } from 'node:path';
import { setupTestEnv } from './helpers.mjs';

const env = setupTestEnv('gb-studio-cfg-');
test.after(() => env.cleanup());

const { default: loadStudioConfig } = await import('../studio.config.mjs');
const { cleanupStaleStudioRuntime, createStudioServer } = await import('../src/studio/server.mjs');
const { upsertBot } = await import('../src/store/index.mjs');
const { upsertRoutine } = await import('../src/routines/service.mjs');

const STRONG_LAN_TOK = 'lan-secret-token-0123456789abcdef0123456789';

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
  assert.equal(defaults.runtime, 'auto');
  assert.equal(defaults.host, '127.0.0.1');
  assert.equal(defaults.port, 0);
  assert.equal(defaults.token, '');
  assert.equal(defaults.tlsCert, '');
  assert.equal(defaults.tlsKey, '');
  assert.equal(defaults.lanPort, 0);
  assert.equal(defaults.lanToken, '');
  assert.deepEqual(defaults.allowedOrigins, []);

  const fromEnv = loadStudioConfig({
    GRAVITYBOT_DRY_RUN: '1',
    GRAVITYBOT_RUNTIME: 'headless',
    GRAVITYBOT_HOST: '0.0.0.0',
    ANTIGRAVITY_SIDECAR_WEB_PORT: '4517',
    ANTIGRAVITY_SIDECAR_UI_TOKEN: 'env-secret',
    GRAVITYBOT_TLS_CERT: '/tmp/cert.pem',
    GRAVITYBOT_TLS_KEY: '/tmp/key.pem',
    GRAVITYBOT_LAN_HOST: '0.0.0.0',
    GRAVITYBOT_LAN_PORT: '4518',
    GRAVITYBOT_LAN_TOKEN: 'lan-secret',
    GRAVITYBOT_ALLOWED_ORIGINS: 'http://192.168.1.50:4517, https://studio.example.com'
  });
  assert.equal(fromEnv.runtime, 'cli');
  assert.equal(fromEnv.host, '0.0.0.0');
  assert.equal(fromEnv.port, 4517);
  assert.equal(fromEnv.token, 'env-secret');
  assert.equal(fromEnv.tlsCert, '/tmp/cert.pem');
  assert.equal(fromEnv.tlsKey, '/tmp/key.pem');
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

  // Default GRAVITYBOT_DATA_DIR resolution reads <dataDir>/studio.local.json and tightens permissions to 0o600
  mkdirSync(env.dataDir, { recursive: true });
  const dataDirCfg = join(env.dataDir, 'studio.local.json');
  writeFileSync(dataDirCfg, JSON.stringify({ lanPort: 4520, lanToken: STRONG_LAN_TOK }), { mode: 0o644 });
  if (process.platform !== 'win32') chmodSync(dataDirCfg, 0o644);
  const fromDataDir = loadStudioConfig({ GRAVITYBOT_DATA_DIR: env.dataDir });
  assert.equal(fromDataDir.lanPort, 4520);
  assert.equal(fromDataDir.lanToken, STRONG_LAN_TOK);
  if (process.platform !== 'win32') {
    assert.equal(
      statSync(dataDirCfg).mode & 0o077,
      0,
      'Expected studio.local.json permissions to be tightened to 0600'
    );
  }
  rmSync(dataDirCfg, { force: true });
});

test('createStudioServer refuses non-loopback host without auth token or with short token', async () => {
  const studio = createStudioServer({ host: '0.0.0.0', port: 0, token: '', lanPort: 0 });
  try {
    await assert.rejects(() => studio.start(), /Refusing to bind GravityBot Studio to non-loopback host/);
  } finally {
    await studio.stop();
  }

  const weakStudio = createStudioServer({ host: '0.0.0.0', port: 0, token: 'too-short-token', lanPort: 0 });
  try {
    await assert.rejects(() => weakStudio.start(), /minimum 32 characters/);
  } finally {
    await weakStudio.stop();
  }
});

test('createStudioServer serves HTTPS with ; Secure cookies and loopback browser bridge when tlsCert/tlsKey are set', async (t) => {
  const certPath = join(env.root, 'server-cert.pem');
  const keyPath = join(env.root, 'server-key.pem');
  try {
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-keyout',
        keyPath,
        '-out',
        certPath,
        '-days',
        '1',
        '-subj',
        '/CN=127.0.0.1'
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );
  } catch {
    t.skip('openssl not available in PATH');
    return;
  }

  const studio = createStudioServer({
    serverMode: true,
    host: '127.0.0.1',
    port: 0,
    token: STRONG_LAN_TOK,
    tlsCert: certPath,
    tlsKey: keyPath,
    lanPort: 0
  });
  try {
    const info = await studio.start();
    assert.equal(info.tls, true);
    assert.ok(info.bridgePort > 0 && info.bridgePort !== info.port);

    const httpsGet = (path) =>
      new Promise((resolve, reject) => {
        const req = httpsRequest(
          { hostname: '127.0.0.1', port: info.port, path, method: 'GET', rejectUnauthorized: false },
          (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () =>
              resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf-8') })
            );
          }
        );
        req.on('error', reject);
        req.end();
      });

    const health = await httpsGet('/healthz');
    assert.equal(health.status, 200);
    assert.equal(JSON.parse(health.body).ok, true);

    const htmlRes = await httpsGet(`/?token=${STRONG_LAN_TOK}`);
    assert.equal(htmlRes.status, 200);
    assert.match(htmlRes.headers['set-cookie']?.[0] || '', /;\s*Secure\b/i);

    const bridgeRuntime = JSON.parse(readFileSync(join(env.dataDir, 'studio_runtime.json'), 'utf-8'));
    assert.equal(bridgeRuntime.port, info.bridgePort);

    // Loopback HTTP bridge rejects bad token and non-browser routes
    const unauthBridge = await fetch(`http://127.0.0.1:${info.bridgePort}/api/computer/browser`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': 'wrong-token' },
      body: JSON.stringify({ botId: 'bot-atlas', action: 'status' })
    });
    assert.equal(unauthBridge.status, 401);

    const otherRouteBridge = await fetch(`http://127.0.0.1:${info.bridgePort}/api/bootstrap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': bridgeRuntime.token },
      body: '{}'
    });
    assert.equal(otherRouteBridge.status, 404);
  } finally {
    await studio.stop();
  }
});

test('createStudioServer auto-generates an ephemeral token on loopback when no token is provided', async () => {
  const studio = createStudioServer({ host: '127.0.0.1', port: 0, token: '', lanPort: 0 });
  try {
    const info = await studio.start();
    assert.ok(info.token && info.token.length >= 32);
    const health = await fetch(`http://127.0.0.1:${info.port}/healthz`);
    assert.equal(health.status, 200);
    const healthJson = await health.json();
    assert.equal(healthJson.ok, true);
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

test('createStudioServer isolates secondary LAN listener tokens, enforces Host/CORS, cookies, scopes, and rate limits', async () => {
  const { result: bot } = upsertBot({ name: 'LanAuditBot' });
  const { result: routine } = upsertRoutine({
    name: 'LanSecretRoutine',
    botId: bot.id,
    prompt: 'Check status',
    triggerType: 'webhook'
  });

  const lanPort = await getFreePort();
  const studio = createStudioServer({
    host: '127.0.0.1',
    port: 0,
    token: 'hub-tok',
    lanHost: '0.0.0.0',
    lanPort,
    lanToken: STRONG_LAN_TOK,
    allowedOrigins: ['http://192.168.1.50:4517']
  });
  try {
    const info = await studio.start();
    assert.ok(info.port > 0);
    assert.equal(info.lanPort, lanPort);

    // Primary Hub port accepts hub-tok and rejects unauthenticated + lanToken requests
    assert.equal((await fetch(`http://127.0.0.1:${info.port}/api/bootstrap`)).status, 401);
    assert.equal((await fetch(`http://127.0.0.1:${info.port}/api/bootstrap?token=${STRONG_LAN_TOK}`)).status, 401);
    const hubBoot = await fetch(`http://127.0.0.1:${info.port}/api/bootstrap?token=hub-tok`);
    assert.equal(hubBoot.status, 200);
    const hubJson = await hubBoot.json();
    assert.ok(hubJson.routines.find((r) => r.id === routine.id)?.webhookKey, 'Local Hub retains routine webhookKey');

    // Secondary LAN port accepts STRONG_LAN_TOK, redacts webhookKey, and rejects missing, wrong, and primary hub-tok
    assert.equal((await fetch(`http://127.0.0.1:${info.lanPort}/api/bootstrap`)).status, 401);
    assert.equal((await fetch(`http://127.0.0.1:${info.lanPort}/api/bootstrap?token=bad`)).status, 401);
    assert.equal((await fetch(`http://127.0.0.1:${info.lanPort}/api/bootstrap?token=hub-tok`)).status, 401);
    const lanBoot = await fetch(`http://127.0.0.1:${info.lanPort}/api/bootstrap?token=${STRONG_LAN_TOK}`);
    assert.equal(lanBoot.status, 200);
    const lanJson = await lanBoot.json();
    assert.equal(
      lanJson.routines.find((r) => r.id === routine.id)?.webhookKey,
      undefined,
      'LAN bootstrap strips webhookKey'
    );

    // GET /?token=... issues persistent HttpOnly; SameSite=Strict cookie + URL scrubber, allowing cookie-only GETs without token in URL
    const htmlRes = await fetch(`http://127.0.0.1:${info.lanPort}/?token=${STRONG_LAN_TOK}`);
    assert.equal(htmlRes.status, 200);
    const setCookie = htmlRes.headers.get('set-cookie') || '';
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Strict/i);
    assert.match(setCookie, /Max-Age=2592000/i);
    const htmlBody = await htmlRes.text();
    assert.match(htmlBody, /window\.__STUDIO_COOKIE_AUTH__\s*=\s*true/);
    assert.match(htmlBody, /history\.replaceState/);
    const cookiePair = setCookie.split(';')[0];
    const cookieAuthedGet = await fetch(`http://127.0.0.1:${info.lanPort}/api/version`, {
      headers: { Cookie: cookiePair }
    });
    assert.equal(cookieAuthedGet.status, 200);
    // Hub port must NOT accept LAN session cookie
    assert.equal(
      (await fetch(`http://127.0.0.1:${info.port}/api/version`, { headers: { Cookie: cookiePair } })).status,
      401
    );

    // POST /api/auth/login validates token, issues persistent session cookie for subsequent cookie-only GET /, and POST /api/auth/logout clears it
    const badLogin = await fetch(`http://127.0.0.1:${info.lanPort}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'wrong-token' })
    });
    assert.equal(badLogin.status, 401);
    assert.equal(badLogin.headers.get('set-cookie'), null);

    const goodLogin = await fetch(`http://127.0.0.1:${info.lanPort}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: STRONG_LAN_TOK })
    });
    assert.equal(goodLogin.status, 200);
    const loginSetCookie = goodLogin.headers.get('set-cookie') || '';
    assert.match(loginSetCookie, /HttpOnly/i);
    assert.match(loginSetCookie, /SameSite=Strict/i);
    assert.match(loginSetCookie, /Max-Age=2592000/i);
    const loginCookiePair = loginSetCookie.split(';')[0];

    const unlockedHtmlRes = await fetch(`http://127.0.0.1:${info.lanPort}/`, {
      headers: { Cookie: loginCookiePair }
    });
    assert.equal(unlockedHtmlRes.status, 200);
    const unlockedHtml = await unlockedHtmlRes.text();
    assert.match(unlockedHtml, /window\.__STUDIO_COOKIE_AUTH__\s*=\s*true/);
    assert.doesNotMatch(unlockedHtml, /window\.__INITIAL_BOOTSTRAP__\s*=\s*null;/);

    const logoutRes = await fetch(`http://127.0.0.1:${info.lanPort}/api/auth/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: loginCookiePair },
      body: '{}'
    });
    assert.equal(logoutRes.status, 200);
    const logoutSetCookie = logoutRes.headers.get('set-cookie') || '';
    assert.match(logoutSetCookie, /Max-Age=0/i);

    // CORS admits configured allowedOrigins, blocks DNS-rebinding Host headers with 403, and omits CORS on unknown Origins
    const allowedCors = await rawHttpGet({
      port: info.lanPort,
      path: `/api/bootstrap?token=${STRONG_LAN_TOK}`,
      headers: { Origin: 'http://192.168.1.50:4517' }
    });
    assert.equal(allowedCors.status, 200);
    assert.equal(allowedCors.headers['access-control-allow-origin'], 'http://192.168.1.50:4517');

    const dnsRebindAttempt = await rawHttpGet({
      port: info.lanPort,
      path: `/api/bootstrap?token=${STRONG_LAN_TOK}`,
      headers: { Host: 'evil.example:4517', Origin: 'http://evil.example:4517' }
    });
    assert.equal(dnsRebindAttempt.status, 403);
    assert.equal(dnsRebindAttempt.headers['access-control-allow-origin'], undefined);

    const unknownOrigin = await rawHttpGet({
      port: info.lanPort,
      path: `/api/bootstrap?token=${STRONG_LAN_TOK}`,
      headers: { Origin: 'http://evil.example:4517' }
    });
    assert.equal(unknownOrigin.status, 200);
    assert.equal(unknownOrigin.headers['access-control-allow-origin'], undefined);

    // LAN listener blocks host-escalation mutations, sidecar SDK routes, and default LAN webhooks
    const lanPost = (path, body) =>
      fetch(`http://127.0.0.1:${info.lanPort}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': STRONG_LAN_TOK },
        body: JSON.stringify(body)
      });
    assert.equal(
      (await lanPost('/api/computer/configure', { botId: bot.id, mode: 'host', grantHostConsent: true })).status,
      403
    );
    assert.equal((await lanPost('/api/computer/configure', { botId: bot.id, mountedDirs: [] })).status, 403);
    assert.equal((await lanPost('/api/settings/update', { autoReview: false })).status, 403);
    assert.equal((await lanPost('/api/rules/upsert', { description: 'all', action: 'allow' })).status, 403);
    assert.equal((await lanPost('/api/plugins/install', { catalogId: 'x/plugin/y' })).status, 403);
    assert.equal((await lanPost('/_sidecar/new-conversation', { message: 'hi' })).status, 403);
    assert.equal((await lanPost(`/api/webhook/${routine.id}`, {})).status, 403);
    // Safe non-escalating mode switch (workspace <-> off) still works on LAN
    assert.equal((await lanPost('/api/computer/configure', { botId: bot.id, mode: 'off' })).status, 200);

    // Repeated failed auth attempts on LAN trigger 429 rate limiting
    let lastStatus = 0;
    for (let i = 0; i < 16; i += 1) {
      const r = await fetch(`http://127.0.0.1:${info.lanPort}/api/version?token=wrong-${i}`);
      lastStatus = r.status;
    }
    assert.equal(lastStatus, 429);
  } finally {
    await studio.stop();
  }
});

test('createStudioServer skips LAN listener when lanToken is missing, too short, or lanPort conflicts', async () => {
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

  // 1b. Weak/short lanToken (< 32 chars) skips LAN listener safely
  const weakTokPort = await getFreePort();
  const studioWeakTok = createStudioServer({
    host: '127.0.0.1',
    port: 0,
    token: 'hub-tok',
    lanHost: '0.0.0.0',
    lanPort: weakTokPort,
    lanToken: 'too-short-token'
  });
  try {
    const info = await studioWeakTok.start();
    assert.ok(info.port > 0);
    assert.equal(info.lanPort, 0);
  } finally {
    await studioWeakTok.stop();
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
    lanToken: STRONG_LAN_TOK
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

test('createStudioServer honors X-Forwarded-Proto: https for allowedOrigins cookies, Bearer auth, and cleans stale studio_runtime.json', async () => {
  const studio = createStudioServer({
    host: '127.0.0.1',
    port: 0,
    token: STRONG_LAN_TOK,
    lanPort: 0,
    allowedOrigins: ['https://bots.example.com']
  });
  const rtPath = join(env.dataDir, 'studio_runtime.json');
  writeFileSync(rtPath, JSON.stringify({ pid: 99999999, port: 41111, token: 'dead' }));
  try {
    const info = await studio.start();
    // Stale runtime file from dead PID is replaced with current process PID
    const curRuntime = JSON.parse(readFileSync(rtPath, 'utf-8'));
    assert.equal(curRuntime.pid, process.pid);

    // Bearer token auth works on API routes
    const bearerRes = await fetch(`http://127.0.0.1:${info.port}/api/runtime`, {
      headers: { Authorization: `Bearer ${STRONG_LAN_TOK}` }
    });
    assert.equal(bearerRes.status, 200);

    // Reverse proxy X-Forwarded-Proto: https with configured https allowedOrigin sets ; Secure cookie
    const proxiedLogin = await fetch(`http://127.0.0.1:${info.port}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://bots.example.com',
        'X-Forwarded-Proto': 'https'
      },
      body: JSON.stringify({ token: STRONG_LAN_TOK })
    });
    assert.equal(proxiedLogin.status, 200);
    assert.match(proxiedLogin.headers.get('set-cookie') || '', /;\s*Secure\b/i);

    // Unconfigured Origin with X-Forwarded-Proto: https does NOT emit ; Secure on loopback HTTP
    const localLogin = await fetch(`http://127.0.0.1:${info.port}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-Proto': 'https'
      },
      body: JSON.stringify({ token: STRONG_LAN_TOK })
    });
    assert.equal(localLogin.status, 200);
    assert.doesNotMatch(localLogin.headers.get('set-cookie') || '', /;\s*Secure\b/i);

    // cleanupStaleStudioRuntime preserves live PID file
    assert.equal(cleanupStaleStudioRuntime(rtPath).cleaned, false);
  } finally {
    await studio.stop();
  }
  assert.equal(existsSync(rtPath), false, 'studio.stop() removes studio_runtime.json');
  writeFileSync(rtPath, '{not-json');
  assert.equal(cleanupStaleStudioRuntime(rtPath).cleaned, true);
  assert.equal(existsSync(rtPath), false);
});
