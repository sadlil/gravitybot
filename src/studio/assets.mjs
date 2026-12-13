// Bundles modular Studio frontend scripts & styles cleanly with zero external build step.

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { getPluginRoot } from '../core/paths.mjs';

export const FRONTEND_MODULES = [
  'icons.js',
  'highlight.js',
  'markdown.js',
  'api.js',
  'sidebar.js',
  'chat.js',
  'drawer.js',
  'dialogs.js',
  'main.js'
];

export function getStudioPublicDir() {
  return join(getPluginRoot(), 'sidecars', 'studio', 'public');
}

export function loadPreloadJs({ standalone = false } = {}) {
  if (!standalone) {
    const candidates = [
      join(homedir(), '.gemini', 'config', 'node_modules', 'sidecar_sdk', 'preload.js'),
      join(homedir(), '.gemini', 'antigravity', 'lib', 'node_modules', 'sidecar_sdk', 'preload.js')
    ];
    for (const p of candidates) {
      if (existsSync(p)) {
        try {
          return readFileSync(p, 'utf-8');
        } catch {
          // try next fallback
        }
      }
    }
  }
  return `(function() {
  const params = new URLSearchParams(window.location.search);
  const token = params.get('token') || window.__SIDECAR_TOKEN__ || '';
  function withTokenUrl(rawUrl) {
    if (window.__STUDIO_COOKIE_AUTH__ || !token) return rawUrl;
    return rawUrl + (rawUrl.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(token);
  }
  function secureFetch(url, options = {}) {
    const headers = new Headers(options.headers || {});
    if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    if (token) headers.set('X-Sidecar-Token', token);
    const method = String(options.method || 'GET').toUpperCase();
    return fetch(method === 'GET' ? withTokenUrl(url) : url, { credentials: 'same-origin', ...options, headers });
  }
  window.sidecar = {
    standalone: ${Boolean(standalone)},
    fetch: secureFetch,
    ui: {
      toggleConversation: (conversationId, opts) => window.parent?.postMessage({ type: 'toggle-conversation', payload: { conversationId, ...(opts || {}) } }, '*')
    }
  };
})();`;
}

export function bundleStudioJs() {
  const jsDir = join(getStudioPublicDir(), 'js');
  const parts = FRONTEND_MODULES.map((file) => {
    const src = readFileSync(join(jsDir, file), 'utf-8');
    return `// --- ${file} ---\n${src}`;
  });
  return `(function () {\n  'use strict';\n${parts.join('\n\n')}\n})();\n`;
}

export function readStudioCss() {
  return readFileSync(join(getStudioPublicDir(), 'styles.css'), 'utf-8');
}

export function renderStudioHtml({
  activeToken,
  embedToken = '',
  cookieAuth = false,
  initialSnapshot,
  preloadContent
}) {
  let rawHtml = readFileSync(join(getStudioPublicDir(), 'index.html'), 'utf-8');
  const css = readStudioCss();
  const appJs = bundleStudioJs();

  rawHtml = rawHtml
    .replace(/<link\s+[^>]*href=["']\/styles\.css["'][^>]*\/?>/gi, '')
    .replace(/<script\s+[^>]*src=["']\/preload\.js["'][^>]*><\/script>/gi, '')
    .replace(/<script\s+[^>]*src=["']\/app\.js["'][^>]*><\/script>/gi, '');

  const safeJson = (obj) => JSON.stringify(obj).replace(/</g, '\\u003c').replace(/-->/g, '--\\>');
  const inlineBundle = [
    `<style id="gravitybot-inline-styles">\n${css}\n</style>`,
    `<script id="gravitybot-inline-config">`,
    `window.__SIDECAR_TOKEN__ = ${safeJson(activeToken)};`,
    `window.__EMBED_TOKEN__ = ${safeJson(embedToken)};`,
    `window.__STUDIO_COOKIE_AUTH__ = ${safeJson(Boolean(cookieAuth))};`,
    `window.__INITIAL_BOOTSTRAP__ = ${safeJson(initialSnapshot)};`,
    `try { if (window.location.search.includes('token=') && window.history?.replaceState) { const u = new URL(window.location.href); u.searchParams.delete('token'); window.history.replaceState(null, '', u.pathname + u.search + u.hash); } } catch {}`,
    `</script>`,
    `<script id="gravitybot-inline-preload">\n${preloadContent}\n</script>`,
    `<script id="gravitybot-inline-app">\n${appJs}\n</script>`
  ].join('\n');

  return rawHtml.includes('<!-- __GRAVITYBOT_INLINE_BUNDLE__ -->')
    ? rawHtml.replace('<!-- __GRAVITYBOT_INLINE_BUNDLE__ -->', () => inlineBundle)
    : rawHtml.replace('</body>', () => `${inlineBundle}\n</body>`);
}
