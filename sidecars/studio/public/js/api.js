// DOM helpers, local preferences, clipboard, toast, and token-aware API client.

let toastTimer = null;

function $(id) {
  return document.getElementById(id);
}

function loadPref(k, fallback) {
  try {
    const v = localStorage.getItem(`gb4:${k}`);
    return v === null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
}

function savePref(k, v) {
  try {
    localStorage.setItem(`gb4:${k}`, JSON.stringify(v));
  } catch {
    // ignore storage limits
  }
}

function showToast(msg) {
  const el = $('gbToast');
  if (!el) return;
  el.textContent = String(msg || '');
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 2400);
}

function fallbackCopy(text, label) {
  const ta = document.createElement('textarea');
  ta.value = String(text || '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
    showToast(label);
  } catch {
    showToast(t('common.copyFailed'));
  }
  ta.remove();
}

function copyText(text, label = t('common.copied')) {
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(String(text || '')).then(
      () => showToast(label),
      () => fallbackCopy(text, label)
    );
  } else {
    fallbackCopy(text, label);
  }
}

function withTokenUrl(path) {
  if (window.__STUDIO_COOKIE_AUTH__) return path;
  const token = window.__SIDECAR_TOKEN__ || '';
  if (!token || path.includes('token=')) return path;
  return `${path}${path.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`;
}

function withEmbedTokenUrl(path) {
  const embedTok = window.__EMBED_TOKEN__ || '';
  if (embedTok) {
    if (path.includes('embedToken=')) return path;
    return `${path}${path.includes('?') ? '&' : '?'}embedToken=${encodeURIComponent(embedTok)}`;
  }
  return withTokenUrl(path);
}

async function api(path, body = null) {
  const method = body === null ? 'GET' : 'POST';
  const fetcher = window.sidecar?.fetch || window.fetch.bind(window);
  const ac = typeof AbortController === 'function' ? new AbortController() : null;
  const timeoutMs = method === 'GET' ? 15000 : 35000;
  const timer = ac ? setTimeout(() => ac.abort(), timeoutMs) : null;
  const opts = { method, credentials: 'same-origin', headers: {} };
  if (ac) opts.signal = ac.signal;
  if (window.__SIDECAR_TOKEN__) opts.headers['X-Sidecar-Token'] = window.__SIDECAR_TOKEN__;
  if (body !== null) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  try {
    const targetUrl = method === 'GET' ? withTokenUrl(path) : path;
    const res = await fetcher(targetUrl, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      const err = new Error(data.error || t('common.requestFailed', { status: res.status }));
      err.status = res.status;
      throw err;
    }
    if (data.snapshot) applySnapshot(data.snapshot);
    return data;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
