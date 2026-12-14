// Zero-dependency Chrome DevTools Protocol (CDP) browser engine per Bot.
// Launches an isolated Chromium/Chrome profile inside `${PLUGIN_DATA}/computer/bots/<botId>/browser-profile`,
// drives navigation, DOM ref snapshots, clicks, typing, scrolling, and interactive human takeover
// over loopback WebSocket without requiring an Antigravity Hub window or external npm packages.

import { spawn } from 'node:child_process';
import { lookup as dnsLookup } from 'node:dns/promises';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { join } from 'node:path';
import { getBotComputerDir, getDataDir, isDryRun } from '../core/paths.mjs';
import {
  clearBotComputerTransientState,
  createTakeoverCard,
  ensureBotComputerDirs,
  findBot,
  loadState,
  recordBotComputerTelemetry
} from '../store/index.mjs';

export const VIEWPORT_WIDTH = 1280;
export const VIEWPORT_HEIGHT = 800;
const IDLE_CLOSE_MS = 15 * 60 * 1000;
const MAX_SAVED_SCREENS = 16;

const AUTH_WALL_HOST_RE =
  /(?:^|\.)(?:accounts\.google\.com|myaccount\.google\.com|login\.microsoftonline\.com|appleid\.apple\.com|okta\.com|auth0\.com)(?:$|:|\/)/i;
const PAYMENT_WALL_HOST_RE = /(?:^|\.)(?:checkout\.stripe\.com|paypal\.com|pay\.google\.com|adyen\.com)(?:$|:|\/)/i;

const CHROME_CANDIDATES = {
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
  ],
  linux: [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
    '/usr/bin/brave-browser'
  ],
  win32: [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
  ]
};

export function findChromeBinary() {
  const envPath = process.env.GRAVITYBOT_CHROME_PATH?.trim();
  if (envPath && existsSync(envPath)) return envPath;
  const list = CHROME_CANDIDATES[process.platform] || CHROME_CANDIDATES.linux;
  for (const cand of list) {
    if (existsSync(cand)) return cand;
  }
  return null;
}

const BLOCKED_METADATA_HOSTS = new Set(['metadata.google.internal', 'metadata.goog', 'metadata', 'instance-data']);

function isBlockedIpv4(ip, { allowLoopback = false } = {}) {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8 unspecified
  if (a === 127) return !allowLoopback; // 127.0.0.0/8 loopback
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT / Alibaba metadata
  if (a >= 224) return true; // multicast & reserved
  return false;
}

export function isBlockedIpAddress(rawIp, { allowLoopback = false } = {}) {
  const cleaned = String(rawIp || '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .split('%')[0];
  if (!cleaned) return true;

  const ver = isIP(cleaned);
  if (ver === 4) return isBlockedIpv4(cleaned, { allowLoopback });
  if (ver !== 6) return false;

  if (cleaned === '::' || cleaned === '0:0:0:0:0:0:0:0') return true;
  if (cleaned === '::1' || cleaned === '0:0:0:0:0:0:0:1') return !allowLoopback;

  // IPv4-mapped IPv6 dotted form: ::ffff:169.254.169.254
  const v4Dotted = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(cleaned);
  if (v4Dotted) return isBlockedIpv4(v4Dotted[1], { allowLoopback });

  // IPv4-mapped IPv6 hex form (as normalized by WHATWG URL): ::ffff:a9fe:a9fe
  const v4Hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(cleaned);
  if (v4Hex) {
    const hi = parseInt(v4Hex[1], 16);
    const lo = parseInt(v4Hex[2], 16);
    const dotted = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    return isBlockedIpv4(dotted, { allowLoopback });
  }

  // First 16-bit group for ULA (fc00::/7, incl. AWS fd00:ec2::254), link-local (fe80::/10), multicast (ff00::/8)
  const firstGroup = cleaned.split(':')[0] || '0';
  const firstNum = parseInt(firstGroup, 16);
  if (Number.isFinite(firstNum)) {
    if ((firstNum & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
    if ((firstNum & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    if ((firstNum & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  }
  return false;
}

function getBlockedLoopbackPorts(extraPorts = []) {
  const blocked = new Set(extraPorts.map((p) => Number(p)).filter((p) => Number.isFinite(p) && p > 0));
  try {
    const rtPath = getStudioBridgeRuntimePath();
    if (existsSync(rtPath)) {
      const info = JSON.parse(readFileSync(rtPath, 'utf-8'));
      if (info?.port) blocked.add(Number(info.port));
    }
  } catch {
    // ignore runtime file read error
  }
  return blocked;
}

function isLoopbackHost(host) {
  const h = String(host || '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .split('%')[0];
  if (!h) return false;
  if (h === 'localhost' || h.endsWith('.localhost')) return true;
  if (h.startsWith('127.')) return true;
  if (h === '::1' || h === '0:0:0:0:0:0:0:1') return true;
  const v4Dotted = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(h);
  if (v4Dotted) return v4Dotted[1].startsWith('127.');
  const v4Hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(h);
  if (v4Hex) return ((parseInt(v4Hex[1], 16) >> 8) & 0xff) === 127;
  return false;
}

const BLOCKED_INTERNAL_SUFFIXES = ['.internal', '.local', '.lan', '.home.arpa', '.localdomain'];

export function validateBrowserUrl(rawUrl, { allowLoopback = false, blockedPorts = [] } = {}) {
  const effectiveAllowLoopback =
    Boolean(allowLoopback) || /^(1|true|yes)$/i.test(String(process.env.GRAVITYBOT_BROWSER_ALLOW_LOOPBACK || ''));
  let target = String(rawUrl || '').trim();
  if (!target) throw new Error('URL is required.');
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(target)) {
    // Support plain search phrases or domain shorthand like "duckduckgo.com"
    if (/^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+(\/.*)?$/.test(target) && !target.includes(' ')) {
      target = `https://${target}`;
    } else {
      target = `https://duckduckgo.com/?q=${encodeURIComponent(target)}`;
    }
  }
  let parsed;
  try {
    parsed = new URL(target);
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported URL scheme "${parsed.protocol}" — only http:// and https:// are allowed.`);
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) throw new Error(`Invalid URL host: ${rawUrl}`);

  if (BLOCKED_METADATA_HOSTS.has(host) || BLOCKED_INTERNAL_SUFFIXES.some((sfx) => host.endsWith(sfx))) {
    throw new Error('Access to cloud metadata or internal endpoints is blocked.');
  }

  const isLocalhostName = host === 'localhost' || host.endsWith('.localhost');
  if (isLocalhostName && !effectiveAllowLoopback) {
    throw new Error('Access to loopback/localhost addresses is blocked.');
  }

  if (isIP(host)) {
    if (isBlockedIpAddress(host, { allowLoopback: effectiveAllowLoopback })) {
      throw new Error(`Access to private, loopback, or metadata IP "${host}" is blocked.`);
    }
  }

  if (isLoopbackHost(host)) {
    const portNum = parsed.port ? Number(parsed.port) : parsed.protocol === 'https:' ? 443 : 80;
    const forbiddenPorts = getBlockedLoopbackPorts(blockedPorts);
    if (forbiddenPorts.has(portNum)) {
      throw new Error(`Access to internal GravityBot/CDP port ${portNum} is blocked.`);
    }
  }

  return parsed.toString();
}

const DNS_CACHE_TTL_MS = 20_000;
const DNS_CACHE_MAX_ENTRIES = 256;
const DNS_LOOKUP_TIMEOUT_MS = 2500;
const safeDnsCache = new Map();

function lookupWithTimeout(lookupFn, host, timeoutMs = DNS_LOOKUP_TIMEOUT_MS) {
  let timer = null;
  return Promise.race([
    Promise.resolve(lookupFn(host, { all: true })),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('DNS lookup timed out')), timeoutMs);
      timer.unref?.();
    })
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export async function assertSafeResolvedHost(
  urlStr,
  { allowLoopback = false, blockedPorts = [], lookupFn = dnsLookup, failOpenOnDnsError = false } = {}
) {
  const checked = validateBrowserUrl(urlStr, { allowLoopback, blockedPorts });
  const effectiveAllowLoopback =
    Boolean(allowLoopback) || /^(1|true|yes)$/i.test(String(process.env.GRAVITYBOT_BROWSER_ALLOW_LOOPBACK || ''));
  const parsed = new URL(checked);
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (isIP(host) || host === 'localhost' || host.endsWith('.localhost')) return checked;

  const cacheKey = `${host}|${effectiveAllowLoopback ? '1' : '0'}`;
  const now = Date.now();
  const cachedUntil = lookupFn === dnsLookup ? safeDnsCache.get(cacheKey) : undefined;
  if (cachedUntil && cachedUntil > now) {
    return checked;
  }

  let records;
  try {
    records = await lookupWithTimeout(lookupFn, host);
  } catch {
    safeDnsCache.delete(cacheKey);
    if (failOpenOnDnsError) return checked;
    throw new Error(`Could not safely resolve host "${host}".`);
  }
  if (!Array.isArray(records) || records.length === 0) {
    safeDnsCache.delete(cacheKey);
    if (failOpenOnDnsError) return checked;
    throw new Error(`Could not safely resolve host "${host}".`);
  }
  for (const rec of records) {
    if (isBlockedIpAddress(rec.address, { allowLoopback: effectiveAllowLoopback })) {
      safeDnsCache.delete(cacheKey);
      throw new Error(
        `Resolved address "${rec.address}" for "${host}" is in a blocked private/loopback/metadata range.`
      );
    }
  }

  if (lookupFn === dnsLookup) {
    if (safeDnsCache.size >= DNS_CACHE_MAX_ENTRIES) {
      for (const [k, exp] of safeDnsCache) {
        if (exp <= now || safeDnsCache.size >= DNS_CACHE_MAX_ENTRIES) safeDnsCache.delete(k);
        if (safeDnsCache.size < DNS_CACHE_MAX_ENTRIES) break;
      }
    }
    safeDnsCache.set(cacheKey, now + DNS_CACHE_TTL_MS);
  }
  return checked;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

const INSPECT_PAGE_SCRIPT = `(() => {
  const MAX_ELS = 55;
  const clean = (s, max = 120) => String(s || '').replace(/\\s+/g, ' ').trim().slice(0, max);
  const isVisible = (el) => {
    if (!el || typeof el.getBoundingClientRect !== 'function') return false;
    const st = window.getComputedStyle(el);
    if (!st || st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 4 && r.height >= 4 && r.bottom > 0 && r.right > 0 && r.top < window.innerHeight * 2.2;
  };

  document.querySelectorAll('[data-gb-ref]').forEach((el) => el.removeAttribute('data-gb-ref'));

  const selector = [
    'a[href]',
    'button',
    'input:not([type="hidden"])',
    'textarea',
    'select',
    '[role="button"]',
    '[role="link"]',
    '[role="textbox"]',
    '[role="searchbox"]',
    '[role="combobox"]',
    '[role="tab"]',
    '[contenteditable="true"]'
  ].join(',');

  const elements = [];
  let refSeq = 0;
  for (const el of document.querySelectorAll(selector)) {
    if (refSeq >= MAX_ELS) break;
    if (!isVisible(el)) continue;
    const r = el.getBoundingClientRect();
    const ref = ++refSeq;
    el.setAttribute('data-gb-ref', String(ref));
    const tag = el.tagName.toLowerCase();
    const type = clean(el.getAttribute('type') || '', 24);
    const role = clean(el.getAttribute('role') || '', 24);
    const label = clean(
      el.getAttribute('aria-label') ||
        el.innerText ||
        el.getAttribute('placeholder') ||
        el.getAttribute('title') ||
        el.getAttribute('name') ||
        el.value ||
        '',
      96
    );
    const href = tag === 'a' && el.href ? String(el.href).slice(0, 220) : '';
    elements.push({
      ref,
      tag,
      type,
      role,
      label,
      href,
      x: Math.round(r.left + r.width / 2),
      y: Math.round(r.top + r.height / 2),
      w: Math.round(r.width),
      h: Math.round(r.height)
    });
  }

  const root = document.querySelector('main, article, [role="main"]') || document.body;
  const rawText = root ? root.innerText || '' : '';
  const text = rawText
    .split(/\\n+/)
    .map((l) => l.replace(/\\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\\n')
    .slice(0, 4500);

  const hasPasswordField = Boolean(document.querySelector('input[type="password"]'));
  const hasCaptcha = Boolean(
    document.querySelector('iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], [class*="cf-turnstile"]')
  );

  return {
    url: location.href,
    title: clean(document.title, 180),
    text,
    elements,
    hasPasswordField,
    hasCaptcha
  };
})()`;

class CdpConnection {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.seq = 0;
    this.pending = new Map();
    this.eventHandlers = new Map();
  }

  onEvent(method, handler) {
    if (!this.eventHandlers.has(method)) this.eventHandlers.set(method, new Set());
    this.eventHandlers.get(method).add(handler);
    return () => this.eventHandlers.get(method)?.delete(handler);
  }

  async connect(timeoutMs = 8000) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return;
    await new Promise((resolvePromise, rejectPromise) => {
      const ws = new WebSocket(this.wsUrl);
      const timer = setTimeout(() => {
        try {
          ws.close();
        } catch {}
        rejectPromise(new Error('Timed out connecting to Chrome DevTools WebSocket.'));
      }, timeoutMs);

      ws.addEventListener('open', () => {
        clearTimeout(timer);
        this.ws = ws;
        resolvePromise();
      });
      ws.addEventListener('error', (ev) => {
        clearTimeout(timer);
        rejectPromise(new Error(ev?.message || 'Chrome DevTools WebSocket connection error.'));
      });
      ws.addEventListener('message', (ev) => {
        try {
          const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data));
          if (msg.id && this.pending.has(msg.id)) {
            const entry = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            clearTimeout(entry.timer);
            if (msg.error) entry.reject(new Error(msg.error.message || 'CDP error'));
            else entry.resolve(msg.result || {});
          } else if (msg.method && this.eventHandlers.has(msg.method)) {
            for (const fn of this.eventHandlers.get(msg.method)) {
              try {
                fn(msg.params || {}, msg.sessionId || null);
              } catch {}
            }
          }
        } catch {
          // ignore malformed CDP event
        }
      });
      ws.addEventListener('close', () => {
        for (const [, entry] of this.pending) {
          clearTimeout(entry.timer);
          entry.reject(new Error('Chrome DevTools connection closed.'));
        }
        this.pending.clear();
        this.ws = null;
      });
    });
  }

  send(method, params = {}, timeoutMs = 12000, sessionId = null) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('Chrome DevTools connection is not open.'));
    }
    const id = ++this.seq;
    return new Promise((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rejectPromise(new Error(`CDP command timed out: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolvePromise, reject: rejectPromise, timer });
      const payload = sessionId ? { id, method, params, sessionId } : { id, method, params };
      this.ws.send(JSON.stringify(payload));
    });
  }

  close() {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
      this.ws = null;
    }
  }
}

function pruneOldScreenshots(outputsDir) {
  try {
    const files = readdirSync(outputsDir)
      .filter((n) => /^browser-\d+\.(?:jpg|png|svg)$/.test(n))
      .map((n) => {
        const full = join(outputsDir, n);
        return { full, mtime: statSync(full).mtimeMs };
      })
      .sort((a, b) => b.mtime - a.mtime);
    for (const old of files.slice(MAX_SAVED_SCREENS)) {
      rmSync(old.full, { force: true });
    }
  } catch {
    // ignore cleanup issues
  }
}

class BotBrowserSession {
  constructor(botId, { forceRealChrome = false, allowLoopback = false } = {}) {
    this.botId = botId;
    this.forceRealChrome = Boolean(forceRealChrome);
    this.allowLoopback = Boolean(allowLoopback);
    this.proc = null;
    this.port = 0;
    this.browserWsUrl = '';
    this.activeTargetId = '';
    this.cdp = null;
    this.lastFrameBuffer = null;
    this.lastFrameMime = 'image/jpeg';
    this.lastFramePath = null;
    this.lastUrl = 'about:blank';
    this.lastTitle = '';
    this.lastDialogMessage = '';
    this.lastActiveAt = Date.now();
    this.idleTimer = null;
    this.startingPromise = null;
    // Dry-run state
    this.dryHistory = ['about:blank'];
    this.dryIdx = 0;
    this.dryInputs = {};
  }

  _isProcAlive() {
    return Boolean(this.proc && !this.proc.killed && this.proc.exitCode === null && this.proc.signalCode === null);
  }

  touch() {
    this.lastActiveAt = Date.now();
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      this.stop().catch(() => {});
    }, IDLE_CLOSE_MS);
    this.idleTimer.unref?.();
  }

  isDry() {
    return !this.forceRealChrome && isDryRun();
  }

  async ensureStarted() {
    this.touch();
    if (this.isDry()) return;
    if (this._isProcAlive() && this.port > 0 && this.cdp?.ws?.readyState === WebSocket.OPEN) return;
    if (this.startingPromise) return this.startingPromise;
    this.startingPromise = this._startChrome().finally(() => {
      this.startingPromise = null;
    });
    return this.startingPromise;
  }

  async _startChrome() {
    await this.stop();
    const binary = findChromeBinary();
    if (!binary) {
      throw new Error(
        'Google Chrome or Chromium was not found on this machine. Install Chrome or set GRAVITYBOT_CHROME_PATH.'
      );
    }

    const { botRoot } = ensureBotComputerDirs(this.botId);
    const profileDir = join(botRoot, 'browser-profile');
    const downloadsDir = join(botRoot, 'downloads');
    mkdirSync(profileDir, { recursive: true });
    mkdirSync(downloadsDir, { recursive: true });
    // Remove stale SingletonLock if a previous process crashed
    for (const lockName of ['SingletonLock', 'SingletonCookie', 'SingletonSocket']) {
      try {
        rmSync(join(profileDir, lockName), { force: true });
      } catch {}
    }

    const cleanUa =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36';

    const args = [
      '--headless=new',
      '--remote-debugging-address=127.0.0.1',
      '--remote-debugging-port=0',
      `--user-data-dir=${profileDir}`,
      `--window-size=${VIEWPORT_WIDTH},${VIEWPORT_HEIGHT}`,
      `--user-agent=${cleanUa}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-default-apps',
      '--disable-component-extensions-with-background-pages',
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
      '--disable-blink-features=AutomationControlled',
      '--disable-sync',
      'about:blank'
    ];

    const wsUrl = await new Promise((resolvePromise, rejectPromise) => {
      const child = spawn(binary, args, { stdio: ['ignore', 'ignore', 'pipe'] });
      this.proc = child;
      let stderr = '';
      let settled = false;
      const cleanupStderr = () => {
        try {
          child.stderr?.off('data', onStderr);
          child.stderr?.resume();
        } catch {}
      };
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanupStderr();
        try {
          child.kill('SIGKILL');
        } catch {}
        if (this.proc === child) {
          this.proc = null;
          this.port = 0;
        }
        rejectPromise(new Error(`Timed out starting Chrome browser (${stderr.slice(0, 180) || 'no DevTools port'}).`));
      }, 10000);

      child.once('error', (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        cleanupStderr();
        if (this.proc === child) {
          this.proc = null;
          this.port = 0;
        }
        rejectPromise(err);
      });
      child.once('exit', (code) => {
        if (this.proc === child) {
          this.proc = null;
          this.port = 0;
          this.browserWsUrl = '';
          if (this.cdp) {
            try {
              this.cdp.close();
            } catch {}
            this.cdp = null;
          }
        }
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          cleanupStderr();
          rejectPromise(new Error(`Chrome exited early (code ${code}): ${stderr.slice(0, 200)}`));
        }
      });
      const onStderr = (chunk) => {
        if (settled) return;
        if (stderr.length < 4096) stderr += chunk.toString();
        const m = /DevTools listening on (ws:\/\/127\.0\.0\.1:(\d+)\/[^\s]+)/.exec(stderr);
        if (m) {
          settled = true;
          clearTimeout(timer);
          cleanupStderr();
          this.port = Number(m[2]);
          resolvePromise(m[1]);
        }
      };
      child.stderr.on('data', onStderr);
    });

    this.browserWsUrl = wsUrl;
    try {
      await this._attachActivePage(downloadsDir);
    } catch (err) {
      await this.stop().catch(() => {});
      throw err;
    }
  }

  async _listPages() {
    if (!this.port) return [];
    const res = await fetch(`http://127.0.0.1:${this.port}/json/list`);
    const targets = await res.json();
    return (Array.isArray(targets) ? targets : []).filter((t) => t.type === 'page' && t.webSocketDebuggerUrl);
  }

  async _attachActivePage(downloadsDir = null) {
    let pages = await this._listPages();
    if (!pages.length) {
      const created = await fetch(`http://127.0.0.1:${this.port}/json/new?about:blank`, { method: 'PUT' }).then((r) =>
        r.json()
      );
      pages = created?.webSocketDebuggerUrl ? [created] : await this._listPages();
    }
    const chosen = pages.find((p) => p.id === this.activeTargetId) || pages[0];
    if (!chosen) throw new Error('No browser page target available.');

    if (this.cdp) this.cdp.close();
    this.activeTargetId = chosen.id;
    this.cdp = new CdpConnection(chosen.webSocketDebuggerUrl);
    await this.cdp.connect();

    await this.cdp.send('Page.enable');
    await this.cdp.send('Runtime.enable');
    // Auto-handle JS modal dialogs (alert/confirm/prompt/beforeunload) so they never permanently freeze CDP
    this.cdp.onEvent('Page.javascriptDialogOpening', async (params, sessionId) => {
      const msg = String(params?.message || '').trim();
      const dtype = String(params?.type || 'alert').toLowerCase();
      if (msg) this.lastDialogMessage = `[${dtype}] ${msg.slice(0, 200)}`;
      const accept = dtype === 'alert' || dtype === 'beforeunload';
      await this.cdp?.send('Page.handleJavaScriptDialog', { accept }, 5000, sessionId).catch(() => {});
    });
    // Intercept HTTP(S) navigations and redirects at the network layer (including child/popup/worker targets)
    // to block SSRF to internal/metadata/Studio/CDP endpoints without stalling browser-internal frames (about:srcdoc, data:, blob:).
    const HTTP_FETCH_PATTERNS = [{ urlPattern: 'http://*' }, { urlPattern: 'https://*' }];
    const PASSIVE_SUBRESOURCE_TYPES = new Set(['Image', 'Font', 'Stylesheet', 'Media', 'Ping', 'Manifest', 'Other']);
    this.cdp.onEvent('Fetch.requestPaused', async (params, sessionId) => {
      const requestId = params?.requestId;
      const reqUrl = String(params?.request?.url || '');
      const resourceType = String(params?.resourceType || '');
      if (!requestId) return;
      try {
        if (!/^https?:\/\//i.test(reqUrl)) {
          await this.cdp?.send('Fetch.continueRequest', { requestId }, 12000, sessionId).catch(() => {});
          return;
        }
        await assertSafeResolvedHost(reqUrl, {
          allowLoopback: this.allowLoopback,
          blockedPorts: this.port ? [this.port] : [],
          failOpenOnDnsError: PASSIVE_SUBRESOURCE_TYPES.has(resourceType)
        });
        await this.cdp?.send('Fetch.continueRequest', { requestId }, 12000, sessionId).catch(() => {});
      } catch {
        await this.cdp
          ?.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }, 12000, sessionId)
          .catch(() => {});
      }
    });
    this.cdp.onEvent('Target.attachedToTarget', async (params) => {
      const childSessionId = params?.sessionId;
      if (!childSessionId) return;
      try {
        await this.cdp?.send('Fetch.enable', { patterns: HTTP_FETCH_PATTERNS }, 12000, childSessionId);
      } catch {
        // ignore if child target does not support Fetch
      }
    });
    try {
      await this.cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
    } catch {
      // ignore if Target.setAutoAttach unavailable
    }
    try {
      await this.cdp.send('Fetch.enable', { patterns: HTTP_FETCH_PATTERNS });
    } catch {
      // ignore if Fetch domain unavailable on target
    }
    await this.cdp.send('Emulation.setDeviceMetricsOverride', {
      width: VIEWPORT_WIDTH,
      height: VIEWPORT_HEIGHT,
      deviceScaleFactor: 1,
      mobile: false
    });
    const dlPath = downloadsDir || join(getBotComputerDir(this.botId), 'downloads');
    try {
      await this.cdp.send('Browser.setDownloadBehavior', {
        behavior: 'allow',
        downloadPath: dlPath
      });
    } catch {
      // fallback on older targets
    }
  }

  async captureAndPersist({ saveToDisk = true, label = '' } = {}) {
    this.touch();
    const { botRoot } = ensureBotComputerDirs(this.botId);
    const outputsDir = join(botRoot, 'outputs');
    mkdirSync(outputsDir, { recursive: true });

    if (this.isDry()) {
      const curUrl = this.dryHistory[this.dryIdx] || 'about:blank';
      this.lastUrl = curUrl;
      this.lastTitle = curUrl === 'about:blank' ? 'New Tab' : `Preview · ${curUrl}`;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${VIEWPORT_WIDTH}" height="${VIEWPORT_HEIGHT}" viewBox="0 0 ${VIEWPORT_WIDTH} ${VIEWPORT_HEIGHT}">
  <rect width="${VIEWPORT_WIDTH}" height="${VIEWPORT_HEIGHT}" fill="#0f172a"/>
  <rect x="32" y="28" width="${VIEWPORT_WIDTH - 64}" height="48" rx="12" fill="#1e293b"/>
  <text x="56" y="58" fill="#e2e8f0" font-family="sans-serif" font-size="18">${curUrl.replace(/[<>&"]/g, '')}</text>
  <rect x="32" y="96" width="${VIEWPORT_WIDTH - 64}" height="${VIEWPORT_HEIGHT - 128}" rx="16" fill="#ffffff"/>
  <text x="68" y="156" fill="#0f172a" font-family="sans-serif" font-size="26" font-weight="bold">${this.lastTitle.replace(/[<>&"]/g, '')}</text>
  <text x="68" y="204" fill="#475569" font-family="sans-serif" font-size="18">${label ? label.replace(/[<>&"]/g, '') : 'Simulated dry-run browser viewport'}</text>
</svg>`;
      this.lastFrameBuffer = Buffer.from(svg, 'utf-8');
      this.lastFrameMime = 'image/svg+xml; charset=utf-8';
      if (saveToDisk) {
        const outPath = join(outputsDir, `browser-${Date.now()}.svg`);
        writeFileSync(outPath, this.lastFrameBuffer);
        pruneOldScreenshots(outputsDir);
        this.lastFramePath = outPath;
        recordBotComputerTelemetry(this.botId, {
          currentUrl: curUrl !== 'about:blank' ? curUrl : undefined,
          screenshotPath: outPath,
          screenLabel: label || curUrl,
          visitedOrigins: curUrl.startsWith('http') ? [curUrl] : []
        });
      }
      return { buffer: this.lastFrameBuffer, mime: this.lastFrameMime, path: this.lastFramePath };
    }

    await this.ensureStarted();
    const shot = await this.cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
    const buf = Buffer.from(shot.data || '', 'base64');
    this.lastFrameBuffer = buf;
    this.lastFrameMime = 'image/jpeg';

    if (saveToDisk && buf.length > 0) {
      const outPath = join(outputsDir, `browser-${Date.now()}.jpg`);
      writeFileSync(outPath, buf);
      pruneOldScreenshots(outputsDir);
      this.lastFramePath = outPath;
      recordBotComputerTelemetry(this.botId, {
        currentUrl: this.lastUrl && this.lastUrl !== 'about:blank' ? this.lastUrl : undefined,
        screenshotPath: outPath,
        screenLabel: label || this.lastTitle || this.lastUrl,
        visitedOrigins: this.lastUrl?.startsWith('http') ? [this.lastUrl] : []
      });
    }
    return { buffer: buf, mime: 'image/jpeg', path: this.lastFramePath };
  }

  async inspectPage({ saveScreenshot = true, label = '', conversationId = null, threadId = null } = {}) {
    this.touch();
    if (this.isDry()) {
      const curUrl = this.dryHistory[this.dryIdx] || 'about:blank';
      const frame = await this.captureAndPersist({ saveToDisk: saveScreenshot, label });
      return {
        ok: true,
        url: curUrl,
        title: this.lastTitle || 'Dry Run Page',
        text: `Dry-run page content for ${curUrl}`,
        elements: [
          {
            ref: 1,
            tag: 'input',
            type: 'search',
            role: 'searchbox',
            label: 'Search',
            href: '',
            x: 320,
            y: 180,
            w: 280,
            h: 38
          },
          {
            ref: 2,
            tag: 'a',
            type: '',
            role: 'link',
            label: 'Example Result',
            href: 'https://example.com/result',
            x: 220,
            y: 260,
            w: 180,
            h: 26
          }
        ],
        screenshotPath: frame.path,
        takeoverNeeded: false
      };
    }

    await this.ensureStarted();
    const evalRes = await this.cdp.send('Runtime.evaluate', {
      expression: INSPECT_PAGE_SCRIPT,
      returnByValue: true
    });
    const info = evalRes?.result?.value || {
      url: this.lastUrl || 'about:blank',
      title: '',
      text: '',
      elements: [],
      hasPasswordField: false,
      hasCaptcha: false
    };
    this.lastUrl = info.url || this.lastUrl;
    this.lastTitle = info.title || '';

    const frame = await this.captureAndPersist({ saveToDisk: saveScreenshot, label: label || info.title || info.url });

    let takeoverKind = null;
    if (PAYMENT_WALL_HOST_RE.test(info.url)) takeoverKind = 'payment';
    else if (info.hasCaptcha) takeoverKind = 'captcha';
    else if (
      AUTH_WALL_HOST_RE.test(info.url) ||
      (info.hasPasswordField && /\b(?:login|signin|sign-in|auth|sso)\b/i.test(info.url))
    ) {
      takeoverKind = 'signin';
    }

    let takeoverCard = null;
    if (takeoverKind) {
      let origin = info.url;
      try {
        origin = new URL(info.url).origin;
      } catch {}
      takeoverCard = createTakeoverCard({
        botId: this.botId,
        threadId: threadId || null,
        conversationId,
        kind: takeoverKind,
        origin,
        url: info.url,
        screenshotPath: frame.path
      }).result;
    }

    return {
      ok: true,
      url: info.url,
      title: info.title,
      text: info.text,
      elements: info.elements,
      screenshotPath: frame.path,
      takeoverNeeded: Boolean(takeoverKind),
      takeoverKind,
      takeoverId: takeoverCard?.id || null
    };
  }

  async _waitForSettle(maxWaitMs = 2800) {
    if (this.isDry()) return;
    const deadline = Date.now() + maxWaitMs;
    await sleep(250);
    while (Date.now() < deadline) {
      try {
        const rs = await this.cdp.send('Runtime.evaluate', {
          expression: 'document.readyState',
          returnByValue: true
        });
        if (rs?.result?.value === 'complete') {
          await sleep(220);
          return;
        }
      } catch {
        // page may be swapping execution context mid-navigation
      }
      await sleep(180);
    }
  }

  async navigate(rawUrl, ctx = {}) {
    const ssrfOpts = {
      allowLoopback: this.allowLoopback,
      blockedPorts: this.port ? [this.port] : []
    };
    const url = this.isDry() ? validateBrowserUrl(rawUrl, ssrfOpts) : await assertSafeResolvedHost(rawUrl, ssrfOpts);
    if (this.isDry()) {
      this.dryHistory = this.dryHistory.slice(0, this.dryIdx + 1);
      this.dryHistory.push(url);
      this.dryIdx = this.dryHistory.length - 1;
      return this.inspectPage({ saveScreenshot: true, label: `Opened ${url}`, ...ctx });
    }
    await this.ensureStarted();
    await this.cdp.send('Page.navigate', { url });
    this.lastUrl = url;
    await this._waitForSettle(3500);
    return this.inspectPage({ saveScreenshot: true, label: `Opened ${url}`, ...ctx });
  }

  async _resolveTargetCenter({ ref, selector, x, y }) {
    if (typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y)) {
      return { x: Math.round(x), y: Math.round(y), label: `(${Math.round(x)}, ${Math.round(y)})` };
    }
    const sel =
      ref !== undefined && ref !== null
        ? `[data-gb-ref="${String(ref).replace(/"/g, '')}"]`
        : String(selector || '').trim();
    if (!sel) throw new Error('Provide ref, selector, or x/y coordinates.');

    const res = await this.cdp.send('Runtime.evaluate', {
      expression: `(() => {
        const el = document.querySelector(${JSON.stringify(sel)});
        if (!el) return null;
        el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
        const r = el.getBoundingClientRect();
        return {
          x: Math.round(r.left + r.width / 2),
          y: Math.round(r.top + r.height / 2),
          label: (el.innerText || el.getAttribute('aria-label') || el.tagName || '').replace(/\\s+/g, ' ').trim().slice(0, 64)
        };
      })()`,
      returnByValue: true
    });
    const val = res?.result?.value;
    if (!val) throw new Error(`Element not found on page (${sel}). Call action: "snapshot" to refresh refs.`);
    return val;
  }

  async click({ ref, selector, x, y, doubleClick = false } = {}, ctx = {}) {
    if (this.isDry()) {
      return this.inspectPage({
        saveScreenshot: true,
        label: `Clicked ${ref ? `ref=${ref}` : selector || `${x},${y}`}`,
        ...ctx
      });
    }
    await this.ensureStarted();
    const pt = await this._resolveTargetCenter({ ref, selector, x, y });
    await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y });
    await this.cdp.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: pt.x,
      y: pt.y,
      button: 'left',
      buttons: 1,
      clickCount: 1
    });
    await this.cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: pt.x,
      y: pt.y,
      button: 'left',
      buttons: 0,
      clickCount: 1
    });
    if (doubleClick) {
      await this.cdp.send('Input.dispatchMouseEvent', {
        type: 'mousePressed',
        x: pt.x,
        y: pt.y,
        button: 'left',
        clickCount: 2
      });
      await this.cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        x: pt.x,
        y: pt.y,
        button: 'left',
        clickCount: 2
      });
    }
    await this._waitForSettle(1800);
    return this.inspectPage({ saveScreenshot: true, label: `Clicked ${pt.label || ''}`.trim(), ...ctx });
  }

  async type({ ref, selector, text = '', clear = true, submit = false } = {}, ctx = {}) {
    if (this.isDry()) {
      this.dryInputs[ref || selector || 'active'] = String(text);
      return this.inspectPage({ saveScreenshot: true, label: `Typed "${String(text).slice(0, 32)}"`, ...ctx });
    }
    await this.ensureStarted();
    if (ref !== undefined || selector) {
      const pt = await this._resolveTargetCenter({ ref, selector });
      await this.cdp.send('Input.dispatchMouseEvent', {
        type: 'mousePressed',
        x: pt.x,
        y: pt.y,
        button: 'left',
        clickCount: 1
      });
      await this.cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        x: pt.x,
        y: pt.y,
        button: 'left',
        clickCount: 1
      });
      if (clear) {
        const sel =
          ref !== undefined && ref !== null ? `[data-gb-ref="${String(ref).replace(/"/g, '')}"]` : String(selector);
        await this.cdp.send('Runtime.evaluate', {
          expression: `(() => {
            const el = document.querySelector(${JSON.stringify(sel)});
            if (el && 'value' in el) { el.focus(); el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); }
          })()`
        });
      }
    }
    if (text) {
      await this.cdp.send('Input.insertText', { text: String(text) });
    }
    if (submit) {
      await this.pressKey('Enter', { skipInspect: true });
      await this._waitForSettle(2200);
    } else {
      await sleep(180);
    }
    return this.inspectPage({ saveScreenshot: true, label: submit ? 'Submitted input' : 'Typed text', ...ctx });
  }

  async pressKey(key = 'Enter', { skipInspect = false, ...ctx } = {}) {
    if (this.isDry()) {
      return skipInspect ? { ok: true } : this.inspectPage({ saveScreenshot: true, label: `Pressed ${key}`, ...ctx });
    }
    await this.ensureStarted();
    const KEY_MAP = {
      Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
      Tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 },
      Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 },
      Backspace: { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 },
      ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 },
      ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 },
      ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 },
      ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 },
      PageDown: { key: 'PageDown', code: 'PageDown', windowsVirtualKeyCode: 34 },
      PageUp: { key: 'PageUp', code: 'PageUp', windowsVirtualKeyCode: 33 },
      Space: { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' }
    };
    const spec = KEY_MAP[key] || {
      key: String(key),
      code: String(key).length === 1 ? `Key${String(key).toUpperCase()}` : String(key),
      windowsVirtualKeyCode: String(key).length === 1 ? String(key).toUpperCase().charCodeAt(0) : 0,
      text: String(key).length === 1 ? String(key) : undefined
    };
    await this.cdp.send('Input.dispatchKeyEvent', { type: spec.text ? 'rawKeyDown' : 'keyDown', ...spec });
    if (spec.text) {
      await this.cdp.send('Input.dispatchKeyEvent', { type: 'char', text: spec.text, key: spec.key });
    }
    await this.cdp.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: spec.key,
      code: spec.code,
      windowsVirtualKeyCode: spec.windowsVirtualKeyCode
    });
    if (skipInspect) return { ok: true };
    await this._waitForSettle(1000);
    return this.inspectPage({ saveScreenshot: true, label: `Pressed ${key}`, ...ctx });
  }

  async scroll({ direction = 'down', amount = 520 } = {}, ctx = {}) {
    if (this.isDry()) {
      return this.inspectPage({ saveScreenshot: true, label: `Scrolled ${direction}`, ...ctx });
    }
    await this.ensureStarted();
    const dy = direction === 'up' ? -Math.abs(Number(amount) || 520) : Math.abs(Number(amount) || 520);
    await this.cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x: Math.round(VIEWPORT_WIDTH / 2),
      y: Math.round(VIEWPORT_HEIGHT / 2),
      deltaX: 0,
      deltaY: dy
    });
    await sleep(250);
    return this.inspectPage({ saveScreenshot: true, label: `Scrolled ${direction}`, ...ctx });
  }

  async historyNav(kind = 'back', ctx = {}) {
    if (this.isDry()) {
      if (kind === 'back' && this.dryIdx > 0) this.dryIdx--;
      if (kind === 'forward' && this.dryIdx < this.dryHistory.length - 1) this.dryIdx++;
      return this.inspectPage({ saveScreenshot: true, label: `Navigated ${kind}`, ...ctx });
    }
    await this.ensureStarted();
    if (kind === 'reload') {
      await this.cdp.send('Page.reload', {});
    } else {
      const hist = await this.cdp.send('Page.getNavigationHistory');
      const idx = Number(hist?.currentIndex ?? 0);
      const entries = hist?.entries || [];
      const targetEntry = kind === 'back' ? entries[idx - 1] : entries[idx + 1];
      if (targetEntry) {
        await this.cdp.send('Page.navigateToHistoryEntry', { entryId: targetEntry.id });
      }
    }
    await this._waitForSettle(1800);
    return this.inspectPage({ saveScreenshot: true, label: `${kind[0].toUpperCase()}${kind.slice(1)}`, ...ctx });
  }

  // Interactive human takeover controls from GravityBot Studio Computer Window
  async dispatchHumanInput(input = {}) {
    this.touch();
    if (this.isDry()) {
      const frame = await this.captureAndPersist({ saveToDisk: false, label: 'Interactive control' });
      return { ok: true, url: this.lastUrl, title: this.lastTitle, screenshotPath: frame.path };
    }
    await this.ensureStarted();
    const kind = String(input.kind || 'click');

    if (kind === 'click' || kind === 'dblclick') {
      const x = Math.max(0, Math.min(VIEWPORT_WIDTH - 1, Math.round(Number(input.x) || 0)));
      const y = Math.max(0, Math.min(VIEWPORT_HEIGHT - 1, Math.round(Number(input.y) || 0)));
      await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      await this.cdp.send('Input.dispatchMouseEvent', {
        type: 'mousePressed',
        x,
        y,
        button: 'left',
        buttons: 1,
        clickCount: 1
      });
      await this.cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        x,
        y,
        button: 'left',
        buttons: 0,
        clickCount: 1
      });
      if (kind === 'dblclick') {
        await this.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 2 });
        await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 2 });
      }
      await sleep(220);
    } else if (kind === 'wheel') {
      const x = Math.max(0, Math.min(VIEWPORT_WIDTH - 1, Math.round(Number(input.x) || VIEWPORT_WIDTH / 2)));
      const y = Math.max(0, Math.min(VIEWPORT_HEIGHT - 1, Math.round(Number(input.y) || VIEWPORT_HEIGHT / 2)));
      await this.cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x,
        y,
        deltaX: Math.round(Number(input.deltaX) || 0),
        deltaY: Math.round(Number(input.deltaY) || 240)
      });
      await sleep(120);
    } else if (kind === 'text' && input.text) {
      // Never log input.text so human-typed passwords/2FA codes stay strictly ephemeral
      await this.cdp.send('Input.insertText', { text: String(input.text) });
      if (input.submit) await this.pressKey('Enter', { skipInspect: true });
      await sleep(180);
    } else if (kind === 'key' && input.key) {
      await this.pressKey(String(input.key), { skipInspect: true });
      await sleep(140);
    }

    // Refresh current URL/title lightly and capture fresh frame
    try {
      const meta = await this.cdp.send('Runtime.evaluate', {
        expression: '({ url: location.href, title: document.title })',
        returnByValue: true
      });
      if (meta?.result?.value?.url) this.lastUrl = meta.result.value.url;
      if (meta?.result?.value?.title !== undefined) this.lastTitle = meta.result.value.title;
    } catch {}

    const frame = await this.captureAndPersist({
      saveToDisk: Boolean(input.persistFrame),
      label: 'Interactive session'
    });
    return {
      ok: true,
      url: this.lastUrl,
      title: this.lastTitle,
      screenshotPath: frame.path
    };
  }

  async listTabs() {
    if (this.isDry()) {
      return [{ id: 'dry_tab_1', url: this.lastUrl, title: this.lastTitle || 'New Tab', active: true }];
    }
    if (!this._isProcAlive() || !this.port) return [];
    const pages = await this._listPages();
    return pages.map((p) => ({
      id: p.id,
      url: p.url,
      title: p.title,
      active: p.id === this.activeTargetId
    }));
  }

  async newTab(rawUrl = 'about:blank', ctx = {}) {
    const ssrfOpts = {
      allowLoopback: this.allowLoopback,
      blockedPorts: this.port ? [this.port] : []
    };
    const url =
      rawUrl && rawUrl !== 'about:blank'
        ? this.isDry()
          ? validateBrowserUrl(rawUrl, ssrfOpts)
          : await assertSafeResolvedHost(rawUrl, ssrfOpts)
        : 'about:blank';
    if (this.isDry()) {
      return url === 'about:blank' ? this.inspectPage(ctx) : this.navigate(url, ctx);
    }
    await this.ensureStarted();
    const created = await fetch(`http://127.0.0.1:${this.port}/json/new?${encodeURIComponent(url)}`, {
      method: 'PUT'
    }).then((r) => r.json());
    if (created?.id) {
      this.activeTargetId = created.id;
      await this._attachActivePage();
      await this._waitForSettle(2500);
    }
    return this.inspectPage({ saveScreenshot: true, label: `New tab: ${url}`, ...ctx });
  }

  async switchTab(targetId, ctx = {}) {
    if (this.isDry()) return this.inspectPage(ctx);
    await this.ensureStarted();
    const pages = await this._listPages();
    const found = pages.find((p) => p.id === targetId);
    if (!found) throw new Error(`Tab not found: ${targetId}`);
    this.activeTargetId = found.id;
    await this._attachActivePage();
    return this.inspectPage({ saveScreenshot: true, label: `Switched tab`, ...ctx });
  }

  getStatus() {
    const running = this.isDry() ? this.dryHistory.length > 1 : Boolean(this._isProcAlive() && this.port > 0);
    return {
      botId: this.botId,
      running,
      url: this.lastUrl || 'about:blank',
      title: this.lastTitle || '',
      screenshotPath: this.lastFramePath || null,
      viewport: { width: VIEWPORT_WIDTH, height: VIEWPORT_HEIGHT },
      chromeAvailable: Boolean(findChromeBinary())
    };
  }

  async stop() {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (this.cdp) {
      this.cdp.close();
      this.cdp = null;
    }
    if (this._isProcAlive()) {
      const p = this.proc;
      this.proc = null;
      this.port = 0;
      this.browserWsUrl = '';
      try {
        p.kill('SIGTERM');
      } catch {}
      await new Promise((resolvePromise) => {
        const t = setTimeout(() => {
          try {
            p.kill('SIGKILL');
          } catch {}
          resolvePromise();
        }, 1200);
        p.once('exit', () => {
          clearTimeout(t);
          resolvePromise();
        });
      });
    } else {
      this.proc = null;
    }
    this.port = 0;
    this.browserWsUrl = '';
  }

  resetEphemeralState() {
    this.lastFrameBuffer = null;
    this.lastFramePath = null;
    this.lastUrl = 'about:blank';
    this.lastTitle = '';
    this.dryHistory = ['about:blank'];
    this.dryIdx = 0;
    this.dryInputs = {};
  }
}

const pendingCleanupPromises = new Set();

export function flushPendingBrowserCleanups(timeoutMs = 1500) {
  if (pendingCleanupPromises.size === 0) return Promise.resolve();
  return Promise.race([Promise.allSettled([...pendingCleanupPromises]), new Promise((r) => setTimeout(r, timeoutMs))]);
}

export function trackBrowserCleanup(promise) {
  if (!promise || typeof promise.finally !== 'function') return promise;
  pendingCleanupPromises.add(promise);
  promise.finally(() => pendingCleanupPromises.delete(promise)).catch(() => {});
  return promise;
}
const sessions = new Map();

export function getBotBrowserSession(botId, options = {}) {
  const state = loadState();
  const bot = findBot(state, botId);
  const resolvedId = bot?.id || String(botId || '').trim();
  if (!resolvedId) throw new Error('botId is required.');
  if (!sessions.has(resolvedId)) {
    sessions.set(resolvedId, new BotBrowserSession(resolvedId, options));
  } else if (options.allowLoopback !== undefined) {
    sessions.get(resolvedId).allowLoopback = Boolean(options.allowLoopback);
  }
  return sessions.get(resolvedId);
}

export async function runBotBrowserAction(args = {}, options = {}) {
  const state = loadState();
  const bot = findBot(state, args.botId);
  if (!bot) throw new Error(`Bot not found: ${args.botId || ''}`);
  if (bot.computer?.mode === 'off') {
    throw new Error(
      `${bot.name}'s computer is turned off ("Chat only"). Switch "Works on" to Bot Computer or Browser & Drive first.`
    );
  }

  const session = getBotBrowserSession(bot.id, options);
  const action = String(args.action || 'snapshot')
    .trim()
    .toLowerCase();
  const ctx = {
    conversationId: args.conversationId || options.conversationId || bot.activeConversationId || null,
    threadId: args.threadId || bot.id
  };

  if (action === 'open' || action === 'navigate' || action === 'goto') {
    return session.navigate(args.url || args.query, ctx);
  }
  if (action === 'click' || action === 'dblclick') {
    return session.click(
      {
        ref: args.ref,
        selector: args.selector,
        x: args.x,
        y: args.y,
        doubleClick: action === 'dblclick' || Boolean(args.doubleClick)
      },
      ctx
    );
  }
  if (action === 'type' || action === 'fill') {
    return session.type(
      {
        ref: args.ref,
        selector: args.selector,
        text: args.text ?? '',
        clear: args.clear !== false,
        submit: Boolean(args.submit)
      },
      ctx
    );
  }
  if (action === 'press' || action === 'key') {
    return session.pressKey(args.key || 'Enter', ctx);
  }
  if (action === 'scroll') {
    return session.scroll({ direction: args.direction || 'down', amount: args.amount || 520 }, ctx);
  }
  if (action === 'back' || action === 'forward' || action === 'reload') {
    return session.historyNav(action, ctx);
  }
  if (action === 'tabs') {
    return { ok: true, tabs: await session.listTabs(), ...session.getStatus() };
  }
  if (action === 'new_tab') {
    return session.newTab(args.url || 'about:blank', ctx);
  }
  if (action === 'switch_tab') {
    return session.switchTab(args.tabId || args.targetId, ctx);
  }
  if (action === 'status') {
    return { ok: true, ...session.getStatus(), tabs: await session.listTabs() };
  }
  if (action === 'close' || action === 'stop') {
    await session.stop();
    session.resetEphemeralState();
    return { ok: true, stopped: true, botId: bot.id };
  }
  if (action === 'cleanup') {
    await session.stop();
    session.resetEphemeralState();
    clearBotComputerTransientState(bot.id, { force: Boolean(args.force) });
    return { ok: true, cleaned: true, stopped: true, botId: bot.id };
  }
  if (action === 'human_input') {
    return session.dispatchHumanInput(args);
  }
  // Default: 'snapshot'
  return session.inspectPage({ saveScreenshot: args.saveScreenshot !== false, label: 'Page snapshot', ...ctx });
}

export async function stopAllBotBrowsers() {
  const all = [...sessions.values()];
  sessions.clear();
  await Promise.allSettled(all.map((s) => s.stop()));
}

/**
 * Cleans up a Bot's live browser session and transient preview screenshots once a task finishes,
 * unless a pending Sign-in / Takeover card or another running turn requires keeping it alive.
 */
export async function cleanupBotBrowserSession(botId, { force = false } = {}) {
  const state = loadState();
  const bot = findBot(state, botId);
  const resolvedId = bot?.id || String(botId || '').trim();
  if (!resolvedId) return { ok: false };

  if (!force) {
    const hasPendingTakeover = (state.takeovers || []).some((tk) => tk.botId === resolvedId && tk.status === 'pending');
    const hasRunningTurn = Object.values(state.conversationBindings || {}).some(
      (b) => b?.botId === resolvedId && (b.turns || []).some((t) => t.status === 'running')
    );
    if (hasPendingTakeover || hasRunningTurn) {
      return { ok: true, preserved: true, botId: resolvedId };
    }
  }

  const localSession = sessions.get(resolvedId);
  if (localSession) {
    await localSession.stop();
    localSession.resetEphemeralState();
    sessions.delete(resolvedId);
  }

  const runtimePath = getStudioBridgeRuntimePath();
  if (existsSync(runtimePath)) {
    try {
      const info = JSON.parse(readFileSync(runtimePath, 'utf-8'));
      if (info?.port && info.pid && info.pid !== process.pid) {
        await fetch(`http://127.0.0.1:${info.port}/api/computer/browser`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Connection: 'close',
            ...(info.token ? { 'X-Sidecar-Token': info.token } : {})
          },
          body: JSON.stringify({ botId: resolvedId, action: 'cleanup', force }),
          signal: AbortSignal.timeout(1500)
        }).catch(() => {});
      }
    } catch {
      // ignore runtime descriptor read errors
    }
  }

  clearBotComputerTransientState(resolvedId, { force });
  return { ok: true, cleaned: true, botId: resolvedId };
}

export function getStudioBridgeRuntimePath() {
  return join(getDataDir(), 'studio_runtime.json');
}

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

/**
 * Executes a `bot_browser` action via the running Studio sidecar server when available
 * so the Bot and the Studio Computer Window share the exact live Chrome session & frame buffer,
 * falling back transparently to in-process execution only when Studio is not running.
 */
export async function executeBotBrowserViaStudioOrLocal(args = {}, options = {}) {
  const runtimePath = getStudioBridgeRuntimePath();
  if (!options.forceLocal && existsSync(runtimePath)) {
    let info;
    try {
      info = JSON.parse(readFileSync(runtimePath, 'utf-8'));
    } catch {
      info = null;
    }
    if (info?.port && info.pid && info.pid !== process.pid && isProcessAlive(info.pid)) {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), 25_000);
      let res;
      try {
        res = await fetch(`http://127.0.0.1:${info.port}/api/computer/browser`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(info.token ? { 'X-Sidecar-Token': info.token } : {})
          },
          body: JSON.stringify(args),
          signal: ac.signal
        });
      } catch (err) {
        clearTimeout(timer);
        if (err?.name === 'AbortError' || isProcessAlive(info.pid)) {
          // Do NOT fall through and spawn a competing Chrome against Studio's active browser-profile!
          throw new Error(
            err?.name === 'AbortError'
              ? 'Bot browser action timed out waiting for Studio.'
              : `Could not reach Studio browser bridge: ${err?.message || err}`,
            { cause: err }
          );
        }
        // Studio exited right as we connected; fall through to local execution
        res = null;
      }
      clearTimeout(timer);
      if (res) {
        const payload = await res.json().catch(() => ({}));
        if (!res.ok || payload?.error) {
          throw new Error(payload?.error || `Bot browser request failed (${res.status}).`);
        }
        const { snapshot: _snap, ...clean } = payload;
        return clean;
      }
    }
  }
  return runBotBrowserAction(args, options);
}

process.once('exit', () => {
  for (const s of sessions.values()) {
    if (s.proc && !s.proc.killed) {
      try {
        s.proc.kill('SIGTERM');
      } catch {}
    }
  }
});
