// GravityBot Studio HTTP sidecar server.

import { createServer } from 'node:http';
import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import {
  BOT_COLORS,
  BOT_MASCOTS,
  BOT_TEMPLATES,
  COMPUTER_MODE_DETAILS,
  findBot,
  getCandidateBrainDirs,
  getComputerRootDir,
  getPluginRoot,
  getSharedComputerDir,
  isDryRun,
  listSkillsOnDisk,
  loadState,
  nowIso,
  onStateChange,
  pickNextBotIdentity,
  readStateVersion,
  resolveSafeDrivePath,
  resolveStudioProjectId,
  resolveTimezone,
  STUDIO_PROJECT_NAME,
  suggestOnboardingOptions
} from '../store/index.mjs';
import { getBotBrowserSession, getStudioBridgeRuntimePath, stopAllBotBrowsers } from '../computer/browser_engine.mjs';
import { syncAllBotAgents } from '../runtime/agent_sync.mjs';
import { decorateRoutine } from '../routines/service.mjs';
import { RoutineScheduler } from '../routines/scheduler.mjs';
import { runRoutineNow, syncPendingTurns } from '../runtime/executor.mjs';
import { bundleStudioJs, loadPreloadJs, readStudioCss, renderStudioHtml } from './assets.mjs';
import loadStudioConfig from '../../studio.config.mjs';
import { listInstalledPlugins } from './plugins.mjs';
import { createStudioRoutes } from './routes.mjs';

const SERVER_BOOT_ID = Date.now().toString(36);

function safeTokenCompare(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf-8');
  const bufB = Buffer.from(String(b || ''), 'utf-8');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return timingSafeEqual(bufA, bufB);
}

function readJsonBody(req) {
  return new Promise((resolvePromise, rejectPromise) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 5 * 1024 * 1024) rejectPromise(new Error('Payload too large'));
    });
    req.on('end', () => {
      const trimmed = body.trim();
      if (!trimmed) return resolvePromise({});
      try {
        resolvePromise(JSON.parse(trimmed));
      } catch {
        rejectPromise(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', rejectPromise);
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

export function buildBootstrapSnapshot({ forceSync = false } = {}) {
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
    routines: (state.routines || []).map((r) => decorateRoutine(r, state.settings, state.bots)),
    approvals: state.approvals || [],
    takeovers: (state.takeovers || []).slice(0, 60),
    questions: (state.questions || []).slice(0, 60),
    receipts: (state.receipts || []).slice(0, 60),
    auditLog: (state.auditLog || []).slice(0, 40),
    skills: listSkillsOnDisk(state),
    installedPlugins: listInstalledPlugins(),
    computerModes: COMPUTER_MODE_DETAILS,
    sharedComputerDir: getSharedComputerDir(),
    templates: BOT_TEMPLATES,
    nextIdentity: pickNextBotIdentity(state.bots),
    onboardingOptions: suggestOnboardingOptions(state),
    mascots: BOT_MASCOTS,
    colors: BOT_COLORS,
    dryRun: isDryRun()
  };
}

function isLoopbackHost(host) {
  const normalized = String(host || '').trim().toLowerCase();
  return normalized === '127.0.0.1' || normalized === 'localhost' || normalized === '::1';
}

export function createStudioServer({ port, token, host, allowedOrigins } = {}) {
  const studioConfig = loadStudioConfig();
  const resolvedPort = port ?? studioConfig.port;
  const resolvedHost = String(host ?? studioConfig.host).trim() || '127.0.0.1';
  const resolvedToken = token ?? studioConfig.token;
  const configuredOrigins = allowedOrigins ?? studioConfig.allowedOrigins;
  let activeHost = resolvedHost;
  const internalBridgeToken = randomBytes(18).toString('hex');

  try {
    syncAllBotAgents(loadState());
  } catch (err) {
    console.error('[gravitybot studio] initial agent sync warning:', err);
  }

  const sseClients = new Set();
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
  const preloadContent = loadPreloadJs();
  const routes = createStudioRoutes({
    bootId: SERVER_BOOT_ID,
    buildSnapshot: buildBootstrapSnapshot,
    syncPending: maybeSyncPendingTurns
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

  function validateToken(req, urlObj) {
    if (!resolvedToken) return true;
    if (urlObj.pathname.startsWith('/api/webhook/')) return true;
    const headerToken = typeof req.headers['x-sidecar-token'] === 'string' ? req.headers['x-sidecar-token'].trim() : '';
    const queryToken = urlObj.searchParams.get('token')?.trim() || '';
    if (safeTokenCompare(headerToken, internalBridgeToken)) return true;
    return safeTokenCompare(headerToken, resolvedToken) || safeTokenCompare(queryToken, resolvedToken);
  }

  function applyLoopbackCors(req, res, portNum) {
    const origin = String(req.headers.origin || '').trim();
    if (!origin) return;
    const allowed = new Set([`http://127.0.0.1:${portNum}`, `http://localhost:${portNum}`, ...configuredOrigins]);
    const reqHost = String(req.headers.host || '').trim();
    if (!isLoopbackHost(activeHost) && reqHost) {
      allowed.add(`http://${reqHost}`);
      allowed.add(`https://${reqHost}`);
    }
    if (allowed.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Sidecar-Token, Authorization');
    }
  }

  const server = createServer(async (req, res) => {
    try {
      const boundPort = server.address()?.port || resolvedPort || 8000;
      const urlObj = new URL(req.url || '/', `http://127.0.0.1:${boundPort}`);
      const method = (req.method || 'GET').toUpperCase();

      applyLoopbackCors(req, res, boundPort);
      res.setHeader('X-Content-Type-Options', 'nosniff');

      if (method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      if (method === 'POST' && urlObj.pathname.startsWith('/api/webhook/')) {
        const routineId = decodeURIComponent(urlObj.pathname.slice('/api/webhook/'.length)).trim();
        const routine = loadState().routines.find((r) => r.id === routineId);
        if (!routine) return sendJson(res, 404, { error: `Routine not found: ${routineId}` });
        const auth = String(req.headers.authorization || '');
        const key = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
        if (!safeTokenCompare(key, routine.webhookKey)) return sendJson(res, 401, { error: 'Invalid Bearer key.' });
        if (!routine.enabled) return sendJson(res, 409, { error: 'Routine is paused.' });
        const activeRuns = (routine.history || []).filter((h) => h.status === 'running').length;
        if (activeRuns >= 3) return sendJson(res, 429, { error: 'Too many concurrent webhook runs.' });
        const payload = await readJsonBody(req);
        const run = await runRoutineNow(routine.id, { trigger: 'webhook', payload });
        return sendJson(res, 200, { ok: true, routineId: routine.id, runId: run.run?.id || null });
      }

      const isAuthed = validateToken(req, urlObj);

      if (method === 'GET') {
        if (
          urlObj.pathname === '/' ||
          urlObj.pathname === '/index.html' ||
          urlObj.pathname === '/sidebar' ||
          urlObj.pathname === '/computer'
        ) {
          const headerToken = typeof req.headers['x-sidecar-token'] === 'string' ? req.headers['x-sidecar-token'].trim() : '';
          const verifiedToken = isAuthed ? urlObj.searchParams.get('token')?.trim() || headerToken || '' : '';
          const html = renderStudioHtml({
            activeToken: verifiedToken,
            initialSnapshot: isAuthed ? buildBootstrapSnapshot() : null,
            preloadContent
          });
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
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
            res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(bundleStudioJs());
            return;
          }
          if (urlObj.pathname === '/preload.js') {
            res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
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
            res.writeHead(200, { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'no-store' });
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
        return sendJson(res, 401, { error: 'unauthorized' });
      }

      if (method === 'GET' && urlObj.pathname === '/api/events') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-store',
          Connection: 'keep-alive'
        });
        res.write(`event: version\ndata: ${JSON.stringify({ version: readStateVersion(), bootId: SERVER_BOOT_ID })}\n\n`);
        sseClients.add(res);
        req.on('close', () => sseClients.delete(res));
        return;
      }

      // Safe brain-scoped artifact embed endpoint for Antigravity <agent-embed> HTML widgets & artifact images
      if (method === 'GET' && urlObj.pathname === '/api/artifact-embed') {
        const rawPath = String(urlObj.searchParams.get('path') || '').trim();
        const themeParam = urlObj.searchParams.get('theme') === 'light' ? 'light' : 'dark';
        const embedId = String(urlObj.searchParams.get('embedId') || '').replace(/[^a-zA-Z0-9_-]/g, '');
        if (!rawPath) return sendJson(res, 400, { error: 'path is required' });
        let fsPath = rawPath;
        if (fsPath.startsWith('file://')) {
          try { fsPath = decodeURIComponent(new URL(fsPath).pathname); } catch { return sendJson(res, 400, { error: 'invalid file URI' }); }
        }
        const resolved = resolve(fsPath);
        if (!existsSync(resolved)) return sendJson(res, 404, { error: 'Artifact not found' });
        let realTarget = resolved;
        try { realTarget = realpathSync(resolved); } catch { return sendJson(res, 404, { error: 'Artifact not found' }); }
        const allowedRoots = [...getCandidateBrainDirs(), getComputerRootDir()]
          .map((d) => {
            try { return existsSync(d) ? realpathSync(d) : resolve(d); } catch { return resolve(d); }
          });
        const inAllowed = allowedRoots.some((root) => realTarget === root || realTarget.startsWith(`${root}/`));
        if (!inAllowed) return sendJson(res, 403, { error: 'Artifact outside allowed brain or computer directory' });

        const ext = extname(realTarget).toLowerCase();
        const IMAGE_MIMES = {
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.webp': 'image/webp',
          '.gif': 'image/gif',
          '.svg': 'image/svg+xml; charset=utf-8'
        };
        if (IMAGE_MIMES[ext]) {
          res.writeHead(200, { 'Content-Type': IMAGE_MIMES[ext], 'Cache-Control': 'no-store' });
          res.end(readFileSync(realTarget));
          return;
        }
        if (ext === '.html' || ext === '.htm') {
          let htmlContent = readFileSync(realTarget, 'utf-8');
          const tokenShim = `<style id="gb-embed-tokens">
:root{color-scheme:${themeParam};--background:${themeParam === 'light' ? '#ffffff' : '#111113'};--content:${themeParam === 'light' ? '#ffffff' : '#111113'};--card:${themeParam === 'light' ? '#f7f7f9' : '#1c1c20'};--sidebar:${themeParam === 'light' ? '#f7f7f8' : '#0d0d0f'};--border:${themeParam === 'light' ? 'rgba(17,24,39,0.1)' : 'rgba(255,255,255,0.09)'};--card-border:${themeParam === 'light' ? 'rgba(17,24,39,0.1)' : 'rgba(255,255,255,0.09)'};--foreground:${themeParam === 'light' ? '#111827' : '#ececf1'};--muted-foreground:${themeParam === 'light' ? '#4b5563' : '#9ca3af'};--placeholder:${themeParam === 'light' ? '#9ca3af' : '#6b7280'};--code-foreground:${themeParam === 'light' ? '#1f2937' : '#e5e7eb'};--primary:#3b82f6;--primary-foreground:#ffffff;--secondary:${themeParam === 'light' ? '#eef0f4' : '#26262c'};--secondary-foreground:${themeParam === 'light' ? '#111827' : '#ececf1'};--accent:#3b82f6;--link:${themeParam === 'light' ? '#2563eb' : '#60a5fa'};--success:#10b981;--warning:#f59e0b;--error:#ef4444;--chart-1:#3b82f6;--chart-2:#8b5cf6;--chart-3:#10b981;--chart-4:#f59e0b;--chart-5:#ec4899;--chart-6:#06b6d4;}
html,body{margin:0;padding:0;background:transparent;color:var(--foreground);font:14px/1.5 "Google Sans",system-ui,sans-serif;}
</style>
<script>
(function(){
  var eid=${JSON.stringify(embedId)};
  function report(){
    try{
      var h=Math.max(document.documentElement.scrollHeight,document.body?document.body.scrollHeight:0);
      window.parent&&window.parent.postMessage({type:'gb-embed-resize',embedId:eid,height:Math.min(Math.max(h,60),520)},'*');
    }catch(e){}
  }
  window.addEventListener('load',report);
  if(typeof ResizeObserver==='function'){new ResizeObserver(report).observe(document.documentElement);}
  setTimeout(report,120);setTimeout(report,400);
})();
</script>`;
          htmlContent = /<head[^>]*>/i.test(htmlContent)
            ? htmlContent.replace(/<head[^>]*>/i, (m) => `${m}\n${tokenShim}`)
            : `${tokenShim}\n${htmlContent}`;
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline' https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; frame-ancestors 'self';"
          });
          res.end(htmlContent);
          return;
        }
        return sendJson(res, 415, { error: 'Unsupported artifact type for inline embed' });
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
          res.writeHead(200, { 'Content-Type': session.lastFrameMime || 'image/jpeg', 'Cache-Control': 'no-store' });
          res.end(session.lastFrameBuffer);
          return;
        }
        const diskPath = bot.computer?.lastScreenPath;
        if (diskPath && existsSync(diskPath)) {
          const ext = extname(diskPath).toLowerCase();
          const mime = ext === '.png' ? 'image/png' : ext === '.svg' ? 'image/svg+xml; charset=utf-8' : 'image/jpeg';
          res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-store' });
          res.end(readFileSync(diskPath));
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
        const safe = resolveSafeDrivePath({ botId, scope, relPath });
        if (!existsSync(safe.targetPath)) return sendJson(res, 404, { error: 'File not found' });
        const fileBuf = readFileSync(safe.targetPath);
        const dlName = safe.relPath.split('/').pop()?.replace(/["\r\n]/g, '_') || 'download';
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': `attachment; filename="${dlName}"`,
          'Cache-Control': 'no-store'
        });
        res.end(fileBuf);
        return;
      }

      const handler = routes.get(`${method}:${urlObj.pathname}`);
      if (handler) {
        const query = Object.fromEntries(urlObj.searchParams.entries());
        const body = method === 'POST' ? await readJsonBody(req) : {};
        return sendJson(res, 200, await handler({ query, body, req, res }));
      }
      sendJson(res, 404, { error: `Not Found: ${urlObj.pathname}` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const status = /not found/i.test(msg)
        ? 404
        : /invalid|required|cannot be empty|at least|already owns|needs 2 to 6|up to/i.test(msg)
          ? 400
          : 500;
      sendJson(res, status, { error: msg });
    }
  });

  return {
    server,
    scheduler,
    start(listenPort = resolvedPort, listenHost = resolvedHost) {
      const targetHost = String(listenHost || '127.0.0.1').trim() || '127.0.0.1';
      if (!isLoopbackHost(targetHost) && !resolvedToken) {
        return Promise.reject(
          new Error(
            `Refusing to bind GravityBot Studio to non-loopback host "${targetHost}" without an auth token. Set ANTIGRAVITY_SIDECAR_UI_TOKEN.`
          )
        );
      }
      activeHost = targetHost;
      return new Promise((resolvePromise, rejectPromise) => {
        server.once('error', rejectPromise);
        server.listen(listenPort, targetHost, () => {
          const actualPort = server.address()?.port || listenPort;
          try {
            writeFileSync(
              getStudioBridgeRuntimePath(),
              JSON.stringify({ pid: process.pid, port: actualPort, token: internalBridgeToken, startedAt: nowIso() }, null, 2),
              { encoding: 'utf-8', mode: 0o600 }
            );
          } catch {
            // ignore best-effort runtime file write
          }
          console.log(`[gravitybot studio] listening on http://${targetHost}:${actualPort}${isDryRun() ? ' (DRY RUN)' : ''}`);
          resolvePromise({ server, port: actualPort, host: targetHost });
        });
      });
    },
    stop() {
      unsubscribeState();
      clearInterval(externalStateWatcher);
      clearInterval(sseHeartbeat);
      try {
        const rtPath = getStudioBridgeRuntimePath();
        if (existsSync(rtPath)) {
          const cur = JSON.parse(readFileSync(rtPath, 'utf-8'));
          if (cur?.pid === process.pid) rmSync(rtPath, { force: true });
        }
      } catch {
        // ignore runtime file cleanup errors
      }
      stopAllBotBrowsers().catch(() => {});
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
      return new Promise((resolvePromise) => server.close(() => resolvePromise()));
    }
  };
}
