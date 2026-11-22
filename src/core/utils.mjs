// Pure utility functions shared across GravityBot modules.

import { randomBytes } from 'node:crypto';

export function slugify(input, prefix = '') {
  const core = String(input || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const safe = core || 'item';
  return prefix ? (safe.startsWith(prefix) ? safe : `${prefix}${safe}`) : safe;
}

export function nowIso() {
  return new Date().toISOString();
}

export function shortId(prefix = 'gb') {
  return `${prefix}_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`;
}

export function newWebhookKey() {
  return `gbw_${randomBytes(18).toString('base64url')}`;
}

export function toStringList(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.map((v) => String(v || '').trim()).filter(Boolean);
  if (typeof value === 'string') {
    return value
      .split(/\r?\n|,/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

export function cleanReplyText(raw) {
  return String(raw || '')
    .replace(/<thought>[\s\S]*?<\/thought>/gi, '')
    .replace(/<\/?final>/gi, '')
    .trim();
}

export function humanizeSlug(slug) {
  return String(slug || '')
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}
