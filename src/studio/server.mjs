// GravityBot Studio HTTP sidecar server.

import { createServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { extname, join } from 'node:path';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  BOT_COLORS,
  BOT_MASCOTS,
  BOT_TEMPLATES,
  COMPUTER_MODE_DETAILS,
  discoverAntigravityConnectors,
  ensureDefaultBotSeeded,
  findBot,
  getDefaultBotModel,
  getPluginRoot,
  getSharedComputerDir,
  isDryRun,
  listAvailableModels,
  listSkillsOnDisk,
  loadState,
  nowIso,
  onStateChange,
  pickNextBotIdentity,
  readComputerFileBuffer,
  readStateVersion,
  resolveAllowedScreenPath,
  resolveStudioProjectId,
  resolveTimezone,
  sanitizeConnectorsForUi,
  STUDIO_PROJECT_NAME,
  suggestOnboardingOptions,
  writeJsonAtomic
} from '../store/index.mjs';
import { getBotBrowserSession, getStudioBridgeRuntimePath, stopAllBotBrowsers } from '../computer/browser_engine.mjs';
import { syncAllBotAgents } from '../runtime/agent_sync.mjs';
import { decorateRoutine } from '../routines/service.mjs';
import { RoutineScheduler } from '../routines/scheduler.mjs';
import {
  configureRuntime,
  flushPendingTurnLaunches,
  getAgentApiHealth,
  getRuntimeStatus,
  normalizeRuntimeMode,
  runRoutineNow,
  stopAllCliWorkers,
  syncPendingTurns
} from '../runtime/executor.mjs';
import { handleArtifactEmbedRequest, handleArtifactInfoRequest } from './artifacts.mjs';
import { bundleStudioJs, loadPreloadJs, readStudioCss, renderStudioHtml } from './assets.mjs';
import loadStudioConfig from '../../studio.config.mjs';
import { listInstalledPlugins } from './plugins.mjs';
import { createStudioRoutes } from './routes.mjs';

const SERVER_BOOT_ID = Date.now().toString(36);
export const MIN_LAN_TOKEN_LENGTH = 32;
const SESSION_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

function isProcessAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

export function cleanupStaleStudioRuntime(rtPath = getStudioBridgeRuntimePath()) {
  if (!rtPath || !existsSync(rtPath)) return { cleaned: false, exists: false };
  try {
    const cur = JSON.parse(readFileSync(rtPath, 'utf-8'));
    if (cur?.pid && isProcessAlive(cur.pid)) {
      return { cleaned: false, exists: true, activePid: cur.pid, port: cur.port || 0 };
    }
    rmSync(rtPath, { force: true });
    return { cleaned: true, exists: false, stalePid: cur?.pid || null };
  } catch {
    try {
      rmSync(rtPath, { force: true });
    } catch {
      // ignore
    }
    return { cleaned: true, exists: false, stalePid: null };
  }
}

function buildSessionCookieHeader(
  cookieName,
  cookieVal,
  { isTls = false, maxAge = SESSION_COOKIE_MAX_AGE_SECONDS } = {}
) {
  return `${cookieName}=${cookieVal}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${isTls ? '; Secure' : ''}`;
}

function safeTokenCompare(a, b) {
  const strA = typeof a === 'string' ? a : '';
  const strB = typeof b === 'string' ? b : '';
  if (!strA || !strB) return false;
  // Compare fixed-size SHA-256 digests so token byte length is never leaked via timing
  const digestA = createHash('sha256').update(strA, 'utf-8').digest();
  const digestB = createHash('sha256').update(strB, 'utf-8').digest();
  return timingSafeEqual(digestA, digestB);
}

const MAX_JSON_BODY_BYTES = 5 * 1024 * 1024;
const MAX_WEBHOOK_BODY_BYTES = 256 * 1024;
const WEBHOOK_FAIL_WINDOW_MS = 60_000;
const WEBHOOK_MAX_FAILS_PER_WINDOW = 10;
const AUTH_FAIL_WINDOW_MS = 60_000;
const AUTH_MAX_FAILS_PER_WINDOW = 15;
const MAX_RATE_LIMIT_BUCKETS = 1024;

function normalizeRateLimitIpKey(remoteAddress) {
  let raw = String(remoteAddress || 'unknown')
    .trim()
    .toLowerCase();
  if (raw.startsWith('::ffff:')) raw = raw.slice('::ffff:'.length);
  // Collapse IPv6 addresses to /64 subnet prefix so LAN IPv6 address rotation cannot evade rate limits
  if (raw.includes(':')) {
    const expanded = raw.split('%')[0];
    const groups = expanded.split(':');
    return `${groups.slice(0, 4).join(':')}::/64`;
  }
  return raw || 'unknown';
}

function getLocalInterfaceAddresses() {
  const out = new Set();
  try {
    const nets = networkInterfaces();
    for (const entries of Object.values(nets || {})) {
      for (const info of entries || []) {
        if (!info?.address) continue;
        const addr = String(info.address).split('%')[0].trim().toLowerCase();
        if (addr) out.add(addr);
      }
    }
  } catch {
    // ignore interface enumeration failures
  }
  return out;
}

function parseCookies(cookieHeader) {
  const map = new Map();
  if (!cookieHeader || typeof cookieHeader !== 'string') return map;
  for (const pair of cookieHeader.split(';')) {
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    const k = pair.slice(0, eq).trim();
    const v = pair.slice(eq + 1).trim();
    if (k) map.set(k, v);
  }
  return map;
}

function readJsonBody(req, maxBytes = MAX_JSON_BODY_BYTES) {
  return new Promise((resolvePromise, rejectPromise) => {
    const chunks = [];
    let totalBytes = 0;
    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      rejectPromise(err);
    };
    req.on('data', (chunk) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf-8');
      totalBytes += buf.length;
      if (totalBytes > maxBytes) {
        req.destroy();
        fail(new Error('Payload too large'));
        return;
      }
      chunks.push(buf);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      const trimmed = Buffer.concat(chunks).toString('utf-8').trim();
      if (!trimmed) return resolvePromise({});
      try {
        resolvePromise(JSON.parse(trimmed));
      } catch {
        rejectPromise(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', fail);
  });
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}

let lastSyncPendingAt = 0;

export function maybeSyncPendingTurns(minIntervalMs = 750) {
  const now = Date.now();
  if (now - lastSyncPendingAt < minIntervalMs) return;
  lastSyncPendingAt = now;
  try {
    syncPendingTurns();
  } catch {
    // ignore background sync hiccups on read
  }
}

export function buildBootstrapSnapshot({ forceSync = false, redactSecretsForLan = false } = {}) {
  const seed = ensureDefaultBotSeeded();
  if (seed.seeded && seed.state) {
    try {
      syncAllBotAgents(seed.state);
    } catch (err) {
      console.error('[gravitybot studio] default bot agent sync warning:', err);
    }
  }
  maybeSyncPendingTurns(forceSync ? 0 : 750);
  const state = loadState();
  return {
    bootId: SERVER_BOOT_ID,
    version: state.version,
    updatedAt: state.updatedAt,
    studioProject: { name: STUDIO_PROJECT_NAME, projectId: resolveStudioProjectId() },
    settings: state.settings,
    timezoneResolved: resolveTimezone(state.settings),
    sections: state.sections || [],
    bots: state.bots || [],
    groups: state.groups || [],
    sharedMemory: state.sharedMemory || [],
    routines: (state.routines || []).map((r) => {
      const decorated = decorateRoutine(r, state.settings, state.bots);
      if (redactSecretsForLan) {
        const { webhookKey: _redacted, ...safeRoutine } = decorated;
        return safeRoutine;
      }
      return decorated;
    }),
    approvals: state.approvals || [],
    takeovers: (state.takeovers || []).slice(0, 60),
    questions: (state.questions || []).slice(0, 60),
    receipts: (state.receipts || []).slice(0, 60),
    auditLog: (state.auditLog || []).slice(0, 40),
    skills: listSkillsOnDisk(state),
    availableModels: listAvailableModels(),
    defaultModel: getDefaultBotModel(),
    installedPlugins: listInstalledPlugins(),
    connectors: sanitizeConnectorsForUi(discoverAntigravityConnectors()),
    computerModes: COMPUTER_MODE_DETAILS,
    sharedComputerDir: getSharedComputerDir(),
    templates: BOT_TEMPLATES,
    nextIdentity: pickNextBotIdentity(state.bots),
    onboardingOptions: suggestOnboardingOptions(state),
    mascots: BOT_MASCOTS,
    colors: BOT_COLORS,
    dryRun: isDryRun(),
    agentApiHealth: getAgentApiHealth(),
    runtime: getRuntimeStatus()
  };
}

function isLoopbackHost(host) {
  const normalized = String(host || '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  return normalized === '127.0.0.1' || normalized === 'localhost' || normalized === '::1';
}

function isWildcardHost(host) {
  const normalized = String(host || '')
    .trim()
    .toLowerCase();
  return normalized === '0.0.0.0' || normalized === '::' || normalized === '*';
}

function extractHostHeaderName(hostHeader) {
  const raw = String(hostHeader || '')
    .trim()
    .toLowerCase();
  if (!raw) return '';
  if (raw.startsWith('[')) {
    const end = raw.indexOf(']');
    return end > 0 ? raw.slice(1, end) : raw;
  }
  const colon = raw.lastIndexOf(':');
  return colon > 0 ? raw.slice(0, colon) : raw;
}

export function createStudioServer({
  port,
  token,
  host,
  runtime,
  tlsCert,
  tlsKey,
  serverMode = false,
  lanPort,
  lanHost,
  lanToken,
  lanTlsCert,
  lanTlsKey,
  allowLanWebhooks,
  allowedOrigins
} = {}) {
  const studioConfig = loadStudioConfig();
  const resolvedRuntime = normalizeRuntimeMode(runtime ?? studioConfig.runtime);
  const isStandaloneServer = Boolean(
    serverMode ||
      resolvedRuntime === 'cli' ||
      (!process.env.ANTIGRAVITY_LS_ADDRESS?.trim() && !process.env.ANTIGRAVITY_SIDECAR_WEB_PORT?.trim())
  );
  configureRuntime({
    mode: resolvedRuntime,
    allowCliInProcess: Boolean(serverMode || resolvedRuntime === 'cli' || !process.env.ANTIGRAVITY_LS_ADDRESS?.trim())
  });
  const resolvedPort = port ?? studioConfig.port;
  const resolvedHost = String(host ?? studioConfig.host).trim() || '127.0.0.1';
  const explicitToken = String(token ?? studioConfig.token ?? '').trim();
  const resolvedToken = explicitToken || randomBytes(24).toString('hex');
  const resolvedTlsCert = String(tlsCert ?? studioConfig.tlsCert ?? '').trim();
  const resolvedTlsKey = String(tlsKey ?? studioConfig.tlsKey ?? '').trim();
  const resolvedLanPort = lanPort ?? studioConfig.lanPort;
  const resolvedLanHost = String(lanHost ?? studioConfig.lanHost ?? '').trim() || '0.0.0.0';
  const resolvedLanToken = String(lanToken ?? studioConfig.lanToken ?? '').trim();
  const resolvedLanTlsCert = String(lanTlsCert ?? studioConfig.lanTlsCert ?? '').trim();
  const resolvedLanTlsKey = String(lanTlsKey ?? studioConfig.lanTlsKey ?? '').trim();
  const resolvedAllowLanWebhooks = Boolean(allowLanWebhooks ?? studioConfig.allowLanWebhooks);
  const configuredOrigins = allowedOrigins ?? studioConfig.allowedOrigins;
  let activeHost = resolvedHost;
  let lanServer = null;
  let internalBridgeServer = null;
  let usePrimaryTls = false;
  let primaryTlsOpts = null;
  if (resolvedTlsCert && resolvedTlsKey) {
    primaryTlsOpts = {
      cert: readFileSync(resolvedTlsCert),
      key: readFileSync(resolvedTlsKey)
    };
    usePrimaryTls = true;
  } else if (resolvedTlsCert || resolvedTlsKey) {
    throw new Error('Both tlsCert and tlsKey must be provided together to enable HTTPS.');
  }
  const internalBridgeToken = randomBytes(18).toString('hex');
  const embedReadToken = randomBytes(18).toString('hex');
  const sessionCookieKey = randomBytes(32);

  function deriveSessionCookieValue(portNum, listenerTag, matchedToken) {
    return createHmac('sha256', sessionCookieKey)
      .update(`${SERVER_BOOT_ID}:${listenerTag}:${portNum}:${matchedToken}`)
      .digest('hex');
  }

  try {
    syncAllBotAgents(loadState());
  } catch (err) {
    console.error('[gravitybot studio] initial agent sync warning:', err);
  }

  const sseClients = new Set();
  const webhookFailures = new Map();
  const authFailures = new Map();

  function checkWindowRateLimit(bucketMap, rawIp, windowMs, maxFails) {
    const ipKey = normalizeRateLimitIpKey(rawIp);
    const now = Date.now();
    const list = (bucketMap.get(ipKey) || []).filter((ts) => now - ts < windowMs);
    if (list.length) bucketMap.set(ipKey, list);
    else bucketMap.delete(ipKey);
    return list.length >= maxFails;
  }

  function recordWindowFailure(bucketMap, rawIp, windowMs) {
    const ipKey = normalizeRateLimitIpKey(rawIp);
    const now = Date.now();
    if (!bucketMap.has(ipKey) && bucketMap.size >= MAX_RATE_LIMIT_BUCKETS) {
      // Evict oldest bucket rather than clearing all rate limits globally
      const oldestKey = bucketMap.keys().next().value;
      if (oldestKey !== undefined) bucketMap.delete(oldestKey);
    }
    const list = (bucketMap.get(ipKey) || []).filter((ts) => now - ts < windowMs);
    list.push(now);
    bucketMap.delete(ipKey);
    bucketMap.set(ipKey, list);
  }

  function isWebhookRateLimited(rawIp) {
    return checkWindowRateLimit(webhookFailures, rawIp, WEBHOOK_FAIL_WINDOW_MS, WEBHOOK_MAX_FAILS_PER_WINDOW);
  }

  function recordWebhookFailure(rawIp) {
    recordWindowFailure(webhookFailures, rawIp, WEBHOOK_FAIL_WINDOW_MS);
  }

  function isAuthRateLimited(rawIp) {
    return checkWindowRateLimit(authFailures, rawIp, AUTH_FAIL_WINDOW_MS, AUTH_MAX_FAILS_PER_WINDOW);
  }

  function recordAuthFailure(rawIp) {
    recordWindowFailure(authFailures, rawIp, AUTH_FAIL_WINDOW_MS);
  }
  let lastBroadcastVersion = readStateVersion();
  const broadcastVersion = (version = readStateVersion()) => {
    lastBroadcastVersion = version;
    if (sseClients.size === 0) return;
    const msg = `event: version\ndata: ${JSON.stringify({ version, bootId: SERVER_BOOT_ID })}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(msg);
      } catch {
        sseClients.delete(client);
      }
    }
  };
  const unsubscribeState = onStateChange((version) => broadcastVersion(version));
  // Detect out-of-process state updates written by lifecycle hooks (`PreInvocation`, `PreToolUse`, `Stop`) or MCP tools
  const externalStateWatcher = setInterval(() => {
    const diskVer = readStateVersion();
    if (diskVer > 0 && diskVer !== lastBroadcastVersion) {
      broadcastVersion(diskVer);
    }
  }, 1000);
  externalStateWatcher.unref?.();
  const sseHeartbeat = setInterval(() => {
    for (const client of sseClients) {
      try {
        client.write(': keepalive\n\n');
      } catch {
        sseClients.delete(client);
      }
    }
  }, 15_000);
  sseHeartbeat.unref?.();

  const scheduler = new RoutineScheduler({ onRun: () => broadcastVersion() });
  scheduler.start();
  let serverStartedAtMs = Date.now();
  const getUptimeSeconds = () => Math.max(0, Math.floor((Date.now() - serverStartedAtMs) / 1000));
  const preloadContent = loadPreloadJs({ standalone: isStandaloneServer });
  const routes = createStudioRoutes({
    bootId: SERVER_BOOT_ID,
    buildSnapshot: buildBootstrapSnapshot,
    syncPending: maybeSyncPendingTurns,
    getUptimeSeconds
  });

  const ICON_PNG_FILES = new Set([
    'icon-16.png',
    'icon-32.png',
    'icon-64.png',
    'icon-128.png',
    'icon-192.png',
    'icon-256.png',
    'icon-512.png',
    'icon-1024.png'
  ]);

  function isPublicAsset(pathname) {
    if (pathname.startsWith('/icons/')) {
      return ICON_PNG_FILES.has(pathname.slice('/icons/'.length));
    }
    return (
      pathname === '/preload.js' ||
      pathname === '/logo.svg' ||
      pathname === '/logo-mark.svg' ||
      pathname === '/favicon.svg' ||
      pathname === '/logo.png' ||
      pathname === '/apple-touch-icon.png' ||
      pathname === '/site.webmanifest' ||
      pathname === '/styles.css' ||
      pathname === '/app.js'
    );
  }

  function buildAllowedOriginSet(portNum, boundHost) {
    const allowed = new Set([
      `http://127.0.0.1:${portNum}`,
      `http://localhost:${portNum}`,
      `http://[::1]:${portNum}`,
      `https://127.0.0.1:${portNum}`,
      `https://localhost:${portNum}`,
      `https://[::1]:${portNum}`,
      ...configuredOrigins
    ]);
    if (boundHost && !isLoopbackHost(boundHost)) {
      if (!isWildcardHost(boundHost)) {
        const bracketed = boundHost.includes(':') && !boundHost.startsWith('[') ? `[${boundHost}]` : boundHost;
        allowed.add(`http://${bracketed}:${portNum}`);
        allowed.add(`https://${bracketed}:${portNum}`);
      }
      for (const addr of getLocalInterfaceAddresses()) {
        const hostFmt = addr.includes(':') ? `[${addr}]` : addr;
        allowed.add(`http://${hostFmt}:${portNum}`);
        allowed.add(`https://${hostFmt}:${portNum}`);
      }
    }
    return allowed;
  }

  function isValidHostHeader(req, boundHost) {
    const rawHost = String(req.headers.host || '').trim();
    if (!rawHost) return true;
    const hostname = extractHostHeaderName(rawHost);
    if (isLoopbackHost(hostname)) return true;
    for (const orig of configuredOrigins) {
      try {
        if (new URL(orig).hostname.toLowerCase().replace(/^\[|\]$/g, '') === hostname) return true;
      } catch {
        // ignore invalid configured origin
      }
    }
    if (!isLoopbackHost(boundHost)) {
      const cleanBound = String(boundHost || '')
        .trim()
        .toLowerCase()
        .replace(/^\[|\]$/g, '');
      if (cleanBound && !isWildcardHost(cleanBound) && hostname === cleanBound) return true;
      if (getLocalInterfaceAddresses().has(hostname)) return true;
    }
    return false;
  }

  function extractHeaderToken(req) {
    const sidecarHeader =
      typeof req.headers['x-sidecar-token'] === 'string' ? req.headers['x-sidecar-token'].trim() : '';
    if (sidecarHeader) return sidecarHeader;
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
    if (/^Bearer\s+/i.test(authHeader)) {
      return authHeader.slice(7).trim();
    }
    return '';
  }

  function isSecureCookieRequest(req, isTls) {
    if (isTls) return true;
    if (!configuredOrigins.length) return false;
    const fwdProto = String(req.headers['x-forwarded-proto'] || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    if (fwdProto !== 'https') return false;
    const reqOrigin = String(req.headers.origin || '').trim();
    const reqHost = extractHostHeaderName(req.headers.host);
    return configuredOrigins.some((orig) => {
      try {
        const u = new URL(orig);
        if (u.protocol !== 'https:') return false;
        if (reqOrigin && u.origin === reqOrigin) return true;
        return Boolean(reqHost && u.hostname.toLowerCase().replace(/^\[|\]$/g, '') === reqHost);
      } catch {
        return false;
      }
    });
  }

  function validateRequestToken(
    req,
    urlObj,
    method = 'GET',
    { validTokens = [], allowInternalBridge = true, boundPort = 0, listenerTag = 'hub' } = {}
  ) {
    if (urlObj.pathname.startsWith('/api/webhook/')) return { ok: true, matchedToken: '', attemptedAuth: false };
    const headerToken = extractHeaderToken(req);
    if (allowInternalBridge && safeTokenCompare(headerToken, internalBridgeToken)) {
      return { ok: true, matchedToken: internalBridgeToken, attemptedAuth: true };
    }
    for (const candidate of validTokens) {
      if (!candidate) continue;
      if (safeTokenCompare(headerToken, candidate)) {
        return { ok: true, matchedToken: candidate, attemptedAuth: true };
      }
    }

    // Never accept query-string or cookie-only tokens on mutating POST endpoints (prevents CSRF & token-in-URL replay).
    if (method !== 'GET') {
      return { ok: false, matchedToken: '', attemptedAuth: Boolean(headerToken) };
    }

    const queryToken = urlObj.searchParams.get('token')?.trim() || '';
    for (const candidate of validTokens) {
      if (!candidate) continue;
      if (safeTokenCompare(queryToken, candidate)) {
        return { ok: true, matchedToken: candidate, attemptedAuth: true };
      }
    }

    // Accept listener-scoped HttpOnly session cookie for GET requests, SSE, and file downloads so tokens stay out of URLs
    const cookieName = `gb_studio_s_${listenerTag}_${boundPort}`;
    const cookies = parseCookies(req.headers.cookie);
    const cookieVal = cookies.get(cookieName) || '';
    if (cookieVal) {
      for (const candidate of validTokens) {
        if (!candidate) continue;
        const expectedSession = deriveSessionCookieValue(boundPort, listenerTag, candidate);
        if (safeTokenCompare(cookieVal, expectedSession)) {
          return { ok: true, matchedToken: candidate, attemptedAuth: true, viaCookie: true };
        }
      }
    }

    // Scoped read-only embed token is ONLY accepted by /api/artifact-embed.
    const embedParam =
      urlObj.pathname === '/api/artifact-embed' ? urlObj.searchParams.get('embedToken')?.trim() || '' : '';
    if (embedParam && safeTokenCompare(embedParam, embedReadToken)) {
      return { ok: true, matchedToken: '', attemptedAuth: true };
    }

    return {
      ok: false,
      matchedToken: '',
      attemptedAuth: Boolean(headerToken || queryToken || cookieVal || embedParam)
    };
  }

  function applyCors(req, res, portNum, boundHost) {
    const origin = String(req.headers.origin || '').trim();
    if (!origin) return;
    const allowed = buildAllowedOriginSet(portNum, boundHost);
    if (allowed.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Sidecar-Token, Authorization');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    }
  }

  function checkLanRoutePolicy(method, pathname, body = {}) {
    if (pathname.startsWith('/_sidecar/')) {
      return 'Internal sidecar SDK routes are disabled on the LAN listener.';
    }
    if (pathname === '/api/plugins/install' || pathname === '/api/plugins/enable') {
      return 'Installing or enabling host plugins requires local Studio access.';
    }
    if (method === 'POST' && pathname === '/api/computer/configure') {
      const reqMode = body?.mode !== undefined ? String(body.mode).trim().toLowerCase() : '';
      if (
        reqMode === 'host' ||
        reqMode === 'container' ||
        body?.grantHostConsent === true ||
        body?.hostConsentGrantedAt !== undefined ||
        body?.allowedPaths !== undefined ||
        body?.mountedDirs !== undefined ||
        body?.containerTarget !== undefined
      ) {
        return 'Modifying host computer access, container targets, or mounted directories requires local Studio access.';
      }
    }
    if (method === 'POST' && pathname === '/api/computer/thread-override') {
      const reqMode = String(body?.mode || '')
        .trim()
        .toLowerCase();
      if (reqMode === 'host' || reqMode === 'container') {
        return 'Switching a chat to host or container execution requires local Studio access.';
      }
    }
    if (method === 'POST' && pathname === '/api/settings/update') {
      const patch = body?.patch || body || {};
      if (patch.autoReview === false) {
        return 'Disabling Auto-review requires local Studio access.';
      }
    }
    if (method === 'POST' && pathname === '/api/rules/upsert' && body?.action === 'allow') {
      return 'Adding automatic allow rules requires local Studio access.';
    }
    if (method === 'POST' && pathname === '/api/rules/delete') {
      return 'Removing Auto-review safety rules requires local Studio access.';
    }
    if (method === 'POST' && pathname === '/api/approvals/decide' && body?.decision && body.decision !== 'deny') {
      const targetApr = (loadState().approvals || []).find((a) => a.id === body.approvalId);
      if (targetApr?.grantsHostConsent || targetApr?.toolName === 'bot_computer_configure') {
        return 'Approving host or folder access escalations requires local Studio access.';
      }
    }
    return null;
  }

  async function handleRequest(
    req,
    res,
    { fallbackPort, boundHost, validTokens = [], allowInternalBridge = true, isLanListener = false, isTls = false } = {}
  ) {
    try {
      const boundPort = req.socket?.localPort || fallbackPort || 8000;
      const listenerTag = isLanListener ? 'lan' : 'hub';
      const urlObj = new URL(req.url || '/', `${isTls ? 'https' : 'http'}://127.0.0.1:${boundPort}`);
      const method = (req.method || 'GET').toUpperCase();
      const remoteIp = String(req.socket?.remoteAddress || 'unknown');

      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');

      if (!isValidHostHeader(req, boundHost)) {
        return sendJson(res, 403, { error: 'Forbidden Host header' });
      }

      applyCors(req, res, boundPort, boundHost);

      if (method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      if ((method === 'GET' || method === 'HEAD') && urlObj.pathname === '/healthz') {
        const runtimeStatus = getRuntimeStatus();
        const healthPayload = {
          ok: true,
          mode: runtimeStatus.mode,
          bootId: SERVER_BOOT_ID,
          uptimeSeconds: getUptimeSeconds(),
          agyAvailable: runtimeStatus.agyAvailable,
          cliWorkers: runtimeStatus.cliWorkers
        };
        if (method === 'HEAD') {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end();
          return;
        }
        return sendJson(res, 200, healthPayload);
      }

      if (method === 'POST' && urlObj.pathname.startsWith('/api/webhook/')) {
        if (isLanListener && !resolvedAllowLanWebhooks) {
          return sendJson(res, 403, { error: 'Webhooks are disabled on the LAN listener.' });
        }
        if (isWebhookRateLimited(remoteIp)) {
          return sendJson(res, 429, { error: 'Too many failed webhook attempts. Try again shortly.' });
        }
        let routineId = '';
        try {
          routineId = decodeURIComponent(urlObj.pathname.slice('/api/webhook/'.length)).trim();
        } catch {
          return sendJson(res, 400, { error: 'Invalid webhook routine ID.' });
        }
        const routine = loadState().routines.find((r) => r.id === routineId);
        const auth = String(req.headers.authorization || '');
        const key = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
        // Uniform 401 prevents unauthenticated routine ID enumeration
        if (!routine || !safeTokenCompare(key, routine.webhookKey)) {
          recordWebhookFailure(remoteIp);
          return sendJson(res, 401, { error: 'Unauthorized webhook request.' });
        }
        if (!routine.enabled) return sendJson(res, 409, { error: 'Routine is paused.' });
        const activeRuns = (routine.history || []).filter((h) => h.status === 'running').length;
        if (activeRuns >= 3) return sendJson(res, 429, { error: 'Too many concurrent webhook runs.' });
        const payload = await readJsonBody(req, MAX_WEBHOOK_BODY_BYTES);
        const run = await runRoutineNow(routine.id, { trigger: 'webhook', payload });
        return sendJson(res, 200, { ok: true, routineId: routine.id, runId: run.run?.id || null });
      }

      if (isAuthRateLimited(remoteIp)) {
        return sendJson(res, 429, { error: 'Too many failed authentication attempts. Try again shortly.' });
      }

      if (method === 'POST') {
        const origin = String(req.headers.origin || '').trim();
        if (origin && !buildAllowedOriginSet(boundPort, boundHost).has(origin)) {
          return sendJson(res, 403, { error: 'Forbidden cross-origin request' });
        }
        const fetchSite = String(req.headers['sec-fetch-site'] || '')
          .trim()
          .toLowerCase();
        if (fetchSite === 'cross-site') {
          return sendJson(res, 403, { error: 'Cross-site request blocked' });
        }
        const ct = String(req.headers['content-type'] || '')
          .trim()
          .toLowerCase();
        const contentLen = Number(req.headers['content-length'] || 0);
        if ((contentLen > 0 || ct) && !ct.startsWith('application/json')) {
          return sendJson(res, 415, { error: 'Content-Type must be application/json' });
        }
      }

      if (method === 'POST' && urlObj.pathname === '/api/auth/login') {
        const body = await readJsonBody(req, 4096);
        const candidateToken = String(body?.token || '').trim();
        const matched = validTokens.find((candidate) => candidate && safeTokenCompare(candidateToken, candidate)) || '';
        if (!matched) {
          recordAuthFailure(remoteIp);
          return sendJson(res, 401, { error: 'Invalid access token.' });
        }
        const cookieName = `gb_studio_s_${listenerTag}_${boundPort}`;
        const cookieVal = deriveSessionCookieValue(boundPort, listenerTag, matched);
        res.setHeader(
          'Set-Cookie',
          buildSessionCookieHeader(cookieName, cookieVal, { isTls: isSecureCookieRequest(req, isTls) })
        );
        return sendJson(res, 200, { ok: true });
      }

      if (method === 'POST' && urlObj.pathname === '/api/auth/logout') {
        const cookieName = `gb_studio_s_${listenerTag}_${boundPort}`;
        res.setHeader(
          'Set-Cookie',
          buildSessionCookieHeader(cookieName, '', { isTls: isSecureCookieRequest(req, isTls), maxAge: 0 })
        );
        return sendJson(res, 200, { ok: true });
      }

      const authRes = validateRequestToken(req, urlObj, method, {
        validTokens,
        allowInternalBridge,
        boundPort,
        listenerTag
      });
      const isAuthed = authRes.ok;
      if (!isAuthed && authRes.attemptedAuth) {
        recordAuthFailure(remoteIp);
      }

      if (method === 'GET') {
        if (
          urlObj.pathname === '/' ||
          urlObj.pathname === '/index.html' ||
          urlObj.pathname === '/sidebar' ||
          urlObj.pathname === '/computer'
        ) {
          const headerToken = extractHeaderToken(req);
          const verifiedToken = isAuthed
            ? authRes.matchedToken || urlObj.searchParams.get('token')?.trim() || headerToken || ''
            : '';
          const snapshot = isAuthed ? buildBootstrapSnapshot({ redactSecretsForLan: isLanListener }) : null;
          if (snapshot?.runtime) {
            snapshot.runtime.uptimeSeconds = getUptimeSeconds();
          }
          const html = renderStudioHtml({
            activeToken: verifiedToken,
            embedToken: isAuthed ? embedReadToken : '',
            cookieAuth: Boolean(isAuthed && (isLanListener || serverMode || authRes.viaCookie)),
            initialSnapshot: snapshot,
            preloadContent
          });
          const headers = {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'Content-Security-Policy':
              "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src 'self'; frame-src 'self'; object-src 'none'; base-uri 'self';"
          };
          if (isAuthed && verifiedToken) {
            const cookieName = `gb_studio_s_${listenerTag}_${boundPort}`;
            const cookieVal = deriveSessionCookieValue(boundPort, listenerTag, verifiedToken);
            headers['Set-Cookie'] = buildSessionCookieHeader(cookieName, cookieVal, {
              isTls: isSecureCookieRequest(req, isTls)
            });
          }
          res.writeHead(200, headers);
          res.end(html);
          return;
        }
        if (isPublicAsset(urlObj.pathname)) {
          if (urlObj.pathname === '/styles.css') {
            res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(readStudioCss());
            return;
          }
          if (urlObj.pathname === '/app.js') {
            res.writeHead(200, {
              'Content-Type': 'application/javascript; charset=utf-8',
              'Cache-Control': 'no-store'
            });
            res.end(bundleStudioJs());
            return;
          }
          if (urlObj.pathname === '/preload.js') {
            res.writeHead(200, {
              'Content-Type': 'application/javascript; charset=utf-8',
              'Cache-Control': 'no-store'
            });
            res.end(preloadContent);
            return;
          }
          if (urlObj.pathname === '/logo.svg') {
            res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(readFileSync(join(getPluginRoot(), 'assets', 'logo.svg'), 'utf-8'));
            return;
          }
          if (urlObj.pathname === '/logo-mark.svg') {
            res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(readFileSync(join(getPluginRoot(), 'assets', 'logo-mark.svg'), 'utf-8'));
            return;
          }
          if (urlObj.pathname === '/favicon.svg') {
            res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(readFileSync(join(getPluginRoot(), 'assets', 'favicon.svg'), 'utf-8'));
            return;
          }
          if (urlObj.pathname === '/logo.png') {
            res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
            res.end(readFileSync(join(getPluginRoot(), 'assets', 'logo.png')));
            return;
          }
          if (urlObj.pathname === '/apple-touch-icon.png') {
            res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
            res.end(readFileSync(join(getPluginRoot(), 'assets', 'icons', 'apple-touch-icon.png')));
            return;
          }
          if (urlObj.pathname === '/site.webmanifest') {
            res.writeHead(200, {
              'Content-Type': 'application/manifest+json; charset=utf-8',
              'Cache-Control': 'no-store'
            });
            res.end(readFileSync(join(getPluginRoot(), 'sidecars', 'studio', 'public', 'site.webmanifest'), 'utf-8'));
            return;
          }
          if (urlObj.pathname.startsWith('/icons/')) {
            const iconName = urlObj.pathname.slice('/icons/'.length);
            res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
            res.end(readFileSync(join(getPluginRoot(), 'assets', 'icons', iconName)));
            return;
          }
        }
      }

      if (!isAuthed) {
        if (isLanListener && !authRes.attemptedAuth) {
          recordAuthFailure(remoteIp);
        }
        return sendJson(res, 401, { error: 'unauthorized' });
      }

      if (method === 'GET' && urlObj.pathname === '/api/events') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-store',
          Connection: 'keep-alive'
        });
        res.write(
          `event: version\ndata: ${JSON.stringify({ version: readStateVersion(), bootId: SERVER_BOOT_ID })}\n\n`
        );
        sseClients.add(res);
        req.on('close', () => sseClients.delete(res));
        return;
      }

      // Safe artifact info & embed endpoints for Studio direct file & live mockup preview
      if (method === 'GET' && urlObj.pathname === '/api/artifact-info') {
        return handleArtifactInfoRequest(res, urlObj, sendJson);
      }

      if (method === 'GET' && urlObj.pathname === '/api/artifact-embed') {
        return handleArtifactEmbedRequest(req, res, urlObj, { boundPort, isTls, sendJson });
      }

      if (method === 'GET' && urlObj.pathname === '/api/computer/live-frame') {
        const botId = String(urlObj.searchParams.get('botId') || '').trim();
        const fresh = urlObj.searchParams.get('fresh') === '1';
        const state = loadState();
        const bot = findBot(state, botId);
        if (!bot) return sendJson(res, 404, { error: 'Bot not found' });
        const session = getBotBrowserSession(bot.id);
        const st = session.getStatus();
        if (st.running && (fresh || !session.lastFrameBuffer)) {
          try {
            await session.captureAndPersist({ saveToDisk: false });
          } catch {
            // fall through to cached frame
          }
        }
        if (session.lastFrameBuffer) {
          res.writeHead(200, {
            'Content-Type': session.lastFrameMime || 'image/jpeg',
            'Cache-Control': 'no-store',
            'Content-Security-Policy':
              "default-src 'none'; script-src 'none'; object-src 'none'; style-src 'unsafe-inline'; sandbox;"
          });
          res.end(session.lastFrameBuffer);
          return;
        }
        const safeDiskPath = resolveAllowedScreenPath(bot.id, bot.computer?.lastScreenPath);
        if (safeDiskPath) {
          const ext = extname(safeDiskPath).toLowerCase();
          const mime = ext === '.png' ? 'image/png' : ext === '.svg' ? 'image/svg+xml; charset=utf-8' : 'image/jpeg';
          res.writeHead(200, {
            'Content-Type': mime,
            'Cache-Control': 'no-store',
            'Content-Security-Policy':
              "default-src 'none'; script-src 'none'; object-src 'none'; style-src 'unsafe-inline'; sandbox;"
          });
          res.end(readFileSync(safeDiskPath));
          return;
        }
        res.writeHead(204);
        res.end();
        return;
      }

      if (method === 'GET' && urlObj.pathname === '/api/computer/download') {
        const botId = String(urlObj.searchParams.get('botId') || '').trim();
        const scope = urlObj.searchParams.get('scope') === 'shared' ? 'shared' : 'bot';
        const relPath = String(urlObj.searchParams.get('path') || '').trim();
        if (!relPath) return sendJson(res, 400, { error: 'path is required' });
        const safe = readComputerFileBuffer({ botId, scope, relPath });
        const dlName =
          safe.relPath
            .split('/')
            .pop()
            ?.replace(/["\\;\r\n]/g, '_') || 'download';
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': `attachment; filename="${dlName}"`,
          'Cache-Control': 'no-store'
        });
        res.end(safe.buffer);
        return;
      }

      const handler = routes.get(`${method}:${urlObj.pathname}`);
      if (handler) {
        const query = Object.fromEntries(urlObj.searchParams.entries());
        const body = method === 'POST' ? await readJsonBody(req) : {};
        if (isLanListener) {
          const lanPolicyBlock = checkLanRoutePolicy(method, urlObj.pathname, body);
          if (lanPolicyBlock) {
            return sendJson(res, 403, { error: lanPolicyBlock });
          }
          if (method === 'GET' && urlObj.pathname === '/api/bootstrap') {
            return sendJson(
              res,
              200,
              buildBootstrapSnapshot({ forceSync: query?.sync === '1', redactSecretsForLan: true })
            );
          }
        }
        const routeOut = await handler({ query, body, req, res });
        if (isLanListener && routeOut && typeof routeOut === 'object' && Array.isArray(routeOut.snapshot?.routines)) {
          routeOut.snapshot = {
            ...routeOut.snapshot,
            routines: routeOut.snapshot.routines.map(({ webhookKey: _redacted, ...safeR }) => safeR)
          };
        }
        return sendJson(res, 200, routeOut);
      }
      sendJson(res, 404, { error: `Not Found: ${urlObj.pathname}` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const status = /payload too large/i.test(msg)
        ? 413
        : /not found/i.test(msg)
          ? 404
          : /invalid|required|cannot be empty|at least|already owns|needs 2 to 6|up to/i.test(msg)
            ? 400
            : 500;
      sendJson(res, status, { error: msg });
    }
  }

  const onPrimaryReq = (req, res) =>
    handleRequest(req, res, {
      fallbackPort: resolvedPort,
      boundHost: activeHost,
      validTokens: resolvedToken ? [resolvedToken] : [],
      requireToken: Boolean(resolvedToken),
      isTls: usePrimaryTls
    });
  const server = usePrimaryTls ? createHttpsServer(primaryTlsOpts, onPrimaryReq) : createServer(onPrimaryReq);

  const cleanupOwnRuntimeFile = () => {
    try {
      const rtPath = getStudioBridgeRuntimePath();
      if (existsSync(rtPath)) {
        const cur = JSON.parse(readFileSync(rtPath, 'utf-8'));
        if (cur?.pid === process.pid) rmSync(rtPath, { force: true });
      }
    } catch {
      // ignore runtime file cleanup errors
    }
  };

  return {
    server,
    scheduler,
    start(listenPort = resolvedPort, listenHost = resolvedHost) {
      const targetHost = String(listenHost || '127.0.0.1').trim() || '127.0.0.1';
      if (!isLoopbackHost(targetHost) && !explicitToken) {
        return Promise.reject(
          new Error(
            `Refusing to bind GravityBot Studio to non-loopback host "${targetHost}" without an auth token. Set GRAVITYBOT_TOKEN (or ANTIGRAVITY_SIDECAR_UI_TOKEN).`
          )
        );
      }
      if (!isLoopbackHost(targetHost) && explicitToken.length < MIN_LAN_TOKEN_LENGTH) {
        return Promise.reject(
          new Error(
            `Refusing to bind GravityBot Studio to non-loopback host "${targetHost}" with a short auth token (minimum ${MIN_LAN_TOKEN_LENGTH} characters).`
          )
        );
      }
      activeHost = targetHost;
      serverStartedAtMs = Date.now();
      cleanupStaleStudioRuntime();
      return new Promise((resolvePromise, rejectPromise) => {
        const onStartError = (err) => rejectPromise(err);
        server.once('error', onStartError);
        server.listen(listenPort, targetHost, async () => {
          server.off('error', onStartError);
          server.on('error', (err) => {
            console.warn('[gravitybot studio] primary server runtime error:', err?.message || err);
          });
          const actualPort = server.address()?.port || listenPort;
          let bridgePort = actualPort;
          const needsLoopbackBridge = usePrimaryTls || (targetHost !== '127.0.0.1' && targetHost !== 'localhost');
          if (needsLoopbackBridge) {
            try {
              internalBridgeServer = createServer(async (bReq, bRes) => {
                try {
                  const tok =
                    typeof bReq.headers['x-sidecar-token'] === 'string' ? bReq.headers['x-sidecar-token'].trim() : '';
                  if (!safeTokenCompare(tok, internalBridgeToken)) {
                    return sendJson(bRes, 401, { error: 'unauthorized' });
                  }
                  const bUrl = new URL(bReq.url || '/', 'http://127.0.0.1');
                  if ((bReq.method || 'GET').toUpperCase() !== 'POST' || bUrl.pathname !== '/api/computer/browser') {
                    return sendJson(bRes, 404, { error: 'Not Found' });
                  }
                  const body = await readJsonBody(bReq);
                  const browserHandler = routes.get('POST:/api/computer/browser');
                  const out = await browserHandler({ query: {}, body, req: bReq, res: bRes });
                  return sendJson(bRes, 200, out);
                } catch (err) {
                  return sendJson(bRes, 500, { error: err instanceof Error ? err.message : String(err) });
                }
              });
              bridgePort = await new Promise((resBridge, rejBridge) => {
                internalBridgeServer.once('error', rejBridge);
                internalBridgeServer.listen(0, '127.0.0.1', () => {
                  resBridge(internalBridgeServer.address()?.port || actualPort);
                });
              });
            } catch {
              internalBridgeServer = null;
            }
          }
          try {
            writeJsonAtomic(getStudioBridgeRuntimePath(), {
              pid: process.pid,
              port: bridgePort,
              token: internalBridgeToken,
              startedAt: nowIso()
            });
            process.once('exit', cleanupOwnRuntimeFile);
          } catch {
            // ignore best-effort runtime file write
          }
          const runtimeStatus = getRuntimeStatus();
          const proto = usePrimaryTls ? 'https' : 'http';
          const urlHint = !explicitToken
            ? `${proto}://${targetHost}:${actualPort}/?token=${resolvedToken}`
            : `${proto}://${targetHost}:${actualPort}`;
          const modeLabel = isDryRun()
            ? ' (DRY RUN)'
            : runtimeStatus.mode === 'cli'
              ? ' (Server mode · Antigravity CLI)'
              : runtimeStatus.mode === 'sidecar'
                ? ' (Antigravity App)'
                : ' (Antigravity connection unavailable)';
          console.log(`[gravitybot studio] listening on ${urlHint}${modeLabel}`);

          const buildStartResult = (extra = {}) => ({
            server,
            port: actualPort,
            host: targetHost,
            token: resolvedToken,
            tls: usePrimaryTls,
            bridgePort,
            mode: runtimeStatus.mode,
            lanServer: null,
            lanPort: 0,
            ...extra
          });

          const shouldStartLan =
            resolvedLanPort > 0 && !(targetHost === resolvedLanHost && actualPort === resolvedLanPort);
          if (!shouldStartLan) {
            resolvePromise(buildStartResult());
            return;
          }
          if (!resolvedLanToken) {
            console.warn(
              `[gravitybot studio] skipping LAN listener on ${resolvedLanHost}:${resolvedLanPort} without lanToken.`
            );
            resolvePromise(buildStartResult());
            return;
          }
          if (resolvedLanToken.length < MIN_LAN_TOKEN_LENGTH) {
            console.warn(
              `[gravitybot studio] skipping LAN listener on ${resolvedLanHost}:${resolvedLanPort}: lanToken must be at least ${MIN_LAN_TOKEN_LENGTH} characters.`
            );
            resolvePromise(buildStartResult());
            return;
          }

          let useLanTls = false;
          let lanTlsOpts = null;
          if (resolvedLanTlsCert && resolvedLanTlsKey) {
            try {
              lanTlsOpts = {
                cert: readFileSync(resolvedLanTlsCert),
                key: readFileSync(resolvedLanTlsKey)
              };
              useLanTls = true;
            } catch (tlsErr) {
              console.warn(
                `[gravitybot studio] skipping LAN listener on ${resolvedLanHost}:${resolvedLanPort}: failed to read TLS cert/key:`,
                tlsErr?.message || tlsErr
              );
              resolvePromise(buildStartResult());
              return;
            }
          }

          const onLanReq = (req, res) =>
            handleRequest(req, res, {
              fallbackPort: resolvedLanPort,
              boundHost: resolvedLanHost,
              validTokens: [resolvedLanToken],
              allowInternalBridge: false,
              isLanListener: true,
              isTls: useLanTls
            });
          lanServer = useLanTls ? createHttpsServer(lanTlsOpts, onLanReq) : createServer(onLanReq);
          let lanSettled = false;
          const onLanBindError = (err) => {
            if (lanSettled) return;
            lanSettled = true;
            console.warn(
              `[gravitybot studio] LAN listener warning (${resolvedLanHost}:${resolvedLanPort}):`,
              err?.message || err
            );
            lanServer = null;
            resolvePromise(buildStartResult());
          };
          lanServer.once('error', onLanBindError);
          try {
            lanServer.listen(resolvedLanPort, resolvedLanHost, () => {
              if (lanSettled) return;
              lanSettled = true;
              lanServer.off('error', onLanBindError);
              lanServer.on('error', (err) => {
                console.warn(
                  `[gravitybot studio] LAN listener runtime error (${resolvedLanHost}:${resolvedLanPort}):`,
                  err?.message || err
                );
              });
              const actualLanPort = lanServer.address()?.port || resolvedLanPort;
              const lanProto = useLanTls ? 'https' : 'http';
              console.log(
                `[gravitybot studio] LAN listener active on ${lanProto}://${resolvedLanHost}:${actualLanPort}${isDryRun() ? ' (DRY RUN)' : ''}`
              );
              resolvePromise(
                buildStartResult({
                  lanServer,
                  lanPort: actualLanPort,
                  lanTls: useLanTls
                })
              );
            });
          } catch (err) {
            onLanBindError(err);
          }
        });
      });
    },
    async stop() {
      unsubscribeState();
      clearInterval(externalStateWatcher);
      clearInterval(sseHeartbeat);
      process.off('exit', cleanupOwnRuntimeFile);
      cleanupOwnRuntimeFile();
      stopAllBotBrowsers().catch(() => {});
      await flushPendingTurnLaunches(1500).catch(() => {});
      await stopAllCliWorkers({ failActiveTurns: true }).catch(() => {});
      for (const client of sseClients) {
        try {
          client.end();
          client.destroy?.();
        } catch {
          // ignore socket close errors
        }
      }
      sseClients.clear();
      scheduler.stop();
      server.closeAllConnections?.();
      const closes = [new Promise((resolvePromise) => server.close(() => resolvePromise()))];
      if (lanServer) {
        const ls = lanServer;
        lanServer = null;
        ls.closeAllConnections?.();
        closes.push(new Promise((resolvePromise) => ls.close(() => resolvePromise())));
      }
      if (internalBridgeServer) {
        const bs = internalBridgeServer;
        internalBridgeServer = null;
        bs.closeAllConnections?.();
        closes.push(new Promise((resolvePromise) => bs.close(() => resolvePromise())));
      }
      return Promise.all(closes);
    }
  };
}
