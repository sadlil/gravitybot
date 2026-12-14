// Built-in HTTP(S) health probe for GravityBot Studio (`GET /healthz`).
// Used by `gravitybot healthcheck`, container HEALTHCHECK probes, and process supervisors.

import http from 'node:http';
import https from 'node:https';
import loadStudioConfig from '../../studio.config.mjs';

const DEFAULT_HEALTH_PORT = 3456;
const DEFAULT_TIMEOUT_MS = 4000;
const MIN_TIMEOUT_MS = 250;
const MAX_TIMEOUT_MS = 60_000;
const MAX_BODY_BYTES = 16 * 1024;

function normalizeProbeHost(rawHost) {
  const cleaned = String(rawHost || '')
    .trim()
    .replace(/^\[|\]$/g, '');
  if (!cleaned || cleaned === '0.0.0.0' || cleaned === '::' || cleaned === '::0' || cleaned === '*') {
    return '127.0.0.1';
  }
  return cleaned;
}

function isLoopbackHost(host) {
  const lower = String(host || '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  return lower === '127.0.0.1' || lower === 'localhost' || lower === '::1';
}

export function resolveHealthcheckTarget({
  host = null,
  port = null,
  tls = null,
  timeoutMs = null,
  env = process.env
} = {}) {
  const cfg = loadStudioConfig(env);
  const resolvedHost = normalizeProbeHost(host ?? cfg.host);

  const hasExplicitPort = port !== null && port !== undefined && port !== '';
  const rawPort = hasExplicitPort ? Number.parseInt(String(port), 10) : cfg.port || DEFAULT_HEALTH_PORT;
  const resolvedPort = Number.isInteger(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : DEFAULT_HEALTH_PORT;

  const resolvedTls = typeof tls === 'boolean' ? tls : Boolean(cfg.tlsCert && cfg.tlsKey);

  const parsedTimeout = Number.parseInt(String(timeoutMs ?? DEFAULT_TIMEOUT_MS), 10);
  const resolvedTimeout = Number.isFinite(parsedTimeout)
    ? Math.max(MIN_TIMEOUT_MS, Math.min(MAX_TIMEOUT_MS, parsedTimeout))
    : DEFAULT_TIMEOUT_MS;

  const proto = resolvedTls ? 'https' : 'http';
  const hostForUrl = resolvedHost.includes(':') ? `[${resolvedHost}]` : resolvedHost;
  return {
    host: resolvedHost,
    port: resolvedPort,
    tls: resolvedTls,
    timeoutMs: resolvedTimeout,
    url: `${proto}://${hostForUrl}:${resolvedPort}/healthz`
  };
}

export function checkStudioHealth(options = {}) {
  const target = resolveHealthcheckTarget(options);
  const client = target.tls ? https : http;
  const startedAt = Date.now();

  return new Promise((resolvePromise) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolvePromise({
        url: target.url,
        latencyMs: Math.max(0, Date.now() - startedAt),
        ...result
      });
    };

    const reqOptions = {
      hostname: target.host,
      port: target.port,
      path: '/healthz',
      method: 'GET',
      timeout: target.timeoutMs,
      ...(target.tls && isLoopbackHost(target.host) ? { rejectUnauthorized: false } : {})
    };

    const req = client.request(reqOptions, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        if (body.length < MAX_BODY_BYTES) body += chunk;
      });
      res.on('end', () => {
        let payload = null;
        try {
          payload = JSON.parse(body);
        } catch {
          // non-JSON response
        }
        const statusCode = res.statusCode || 0;
        const ok = statusCode === 200 && payload?.ok === true;
        finish({
          ok,
          statusCode,
          payload,
          error: ok ? null : statusCode !== 200 ? `HTTP ${statusCode}` : 'Invalid /healthz JSON payload'
        });
      });
    });

    req.on('timeout', () => {
      req.destroy();
      finish({
        ok: false,
        statusCode: 0,
        payload: null,
        error: `Timed out after ${target.timeoutMs}ms`
      });
    });

    req.on('error', (err) => {
      finish({
        ok: false,
        statusCode: 0,
        payload: null,
        error: err instanceof Error ? err.message : String(err)
      });
    });

    req.end();
  });
}
