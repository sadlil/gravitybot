// Pure utility functions shared across GravityBot modules.

import { randomBytes } from 'node:crypto';
import { BOT_COLORS, BOT_MASCOTS, STARTER_BOT_NAMES } from './constants.mjs';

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

export function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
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

export function stripSelfStudioLinks(raw) {
  return (
    String(raw || '')
      // Remove standalone lines whose only content is a self-referential GravityBot Studio link (with optional short lead-in like "Open:" / "Manage in:")
      .replace(
        /^[ \t]*(?:(?:[-*•]\s*)?(?:open|view|manage|see)?[^.\n]{0,42}?[:\-–—]\s*)?\[[^\]]*\]\(sidecar:\/\/gravitybot\/studio\/?[^)]*\)[ \t.!]*$/gim,
        ''
      )
      // Remove inline occurrences of the self-referential Studio link
      .replace(/[ \t]*\[[^\]]*\]\(sidecar:\/\/gravitybot\/studio\/?[^)]*\)/gi, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}

export function cleanReplyText(raw) {
  const withoutTags = String(raw || '')
    .replace(/<thought>[\s\S]*?<\/thought>/gi, '')
    .replace(/<\/?final>/gi, '')
    .trim();
  return stripSelfStudioLinks(withoutTags);
}

export function humanizeSlug(slug) {
  return String(slug || '')
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function fnv1aHash(value) {
  const str = String(value || '');
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function colorFromSeed(seed) {
  const idx = fnv1aHash(seed || 'gravitybot') % BOT_COLORS.length;
  return BOT_COLORS[idx];
}

export function pickNextBotIdentity(existingBots = []) {
  const usedNames = new Set((existingBots || []).map((b) => String(b.name || '').toLowerCase()));
  const usedColors = new Set((existingBots || []).map((b) => String(b.color || '').toUpperCase()));
  const usedMascots = new Set((existingBots || []).map((b) => b.mascot));

  const name =
    STARTER_BOT_NAMES.find((n) => !usedNames.has(n.toLowerCase())) || `Bot ${(existingBots || []).length + 1}`;
  const mascot =
    BOT_MASCOTS.find((m) => m !== 'crown' && m !== 'egg' && !usedMascots.has(m)) ||
    BOT_MASCOTS[(existingBots || []).length % BOT_MASCOTS.length];
  const color =
    BOT_COLORS.find((c) => !usedColors.has(c.toUpperCase())) ||
    colorFromSeed(`bot-${slugify(name)}-${(existingBots || []).length}`);

  return { name, mascot, color };
}
