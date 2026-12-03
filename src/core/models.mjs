// Antigravity model catalog with optional env override (no `agy` CLI dependency).

import { DEFAULT_BOT_MODEL } from './constants.mjs';

const SAFE_MODEL_ID_RE = /^[a-z0-9][a-z0-9._-]{0,95}$/i;

export const ANTIGRAVITY_MODELS = [
  { id: 'gemini-4-neon-low', label: 'Gemini 4 Neon (Low)' },
  { id: 'gemini-4-neon-medium', label: 'Gemini 4 Neon (Medium)' },
  { id: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)' },
  { id: 'gemini-4-neon-xhigh', label: 'Gemini 4 Neon (XHigh)' },
  { id: 'gemini-4-carbon-low', label: 'Gemini 4 Carbon (Low)' },
  { id: 'gemini-4-carbon-medium', label: 'Gemini 4 Carbon (Medium)' },
  { id: 'gemini-4-carbon-high', label: 'Gemini 4 Carbon (High)' },
  { id: 'gemini-4-hydrogen-low', label: 'Gemini 4 Hydrogen (Low)' },
  { id: 'gemini-4-hydrogen-medium', label: 'Gemini 4 Hydrogen (Medium)' },
  { id: 'gemini-4-hydrogen-high', label: 'Gemini 4 Hydrogen (High)' },
  { id: 'gemini-4-hydrogen-xhigh', label: 'Gemini 4 Hydrogen (XHigh)' },
  { id: 'gemini-pro-orchestrator-neon', label: 'Orchestrator (Neon)' },
  { id: 'gemini-pro-orchestrator', label: 'Orchestrator (Carbon)' },
  { id: 'gemini-pro-orchestrator-argon', label: 'Orchestrator (Argon)' },
  { id: 'claude-opus-5-5-low', label: 'Claude Opus 5.5 (Low)' },
  { id: 'claude-opus-5-5-medium', label: 'Claude Opus 5.5 (Medium)' },
  { id: 'claude-opus-5-5-high', label: 'Claude Opus 5.5 (High)' },
  { id: 'claude-sonnet-5-5-low', label: 'Claude Sonnet 5.5 (Low)' },
  { id: 'claude-sonnet-5-5-medium', label: 'Claude Sonnet 5.5 (Medium)' },
  { id: 'claude-sonnet-5-5-high', label: 'Claude Sonnet 5.5 (High)' }
];

export function getDefaultBotModel() {
  return process.env.GRAVITYBOT_DEFAULT_MODEL?.trim() || DEFAULT_BOT_MODEL;
}

/**
 * Parses an optional GRAVITYBOT_AVAILABLE_MODELS env override (either JSON
 * array of `{ id, label }` / strings, or comma-separated `id` / `id=label`).
 */
export function parseConfiguredModels(raw) {
  const text = String(raw || '').trim();
  if (!text) return [];
  const seen = new Set();
  const out = [];
  const push = (rawId, rawLabel) => {
    const id = String(rawId || '').trim();
    if (!id || !SAFE_MODEL_ID_RE.test(id) || seen.has(id)) return;
    seen.add(id);
    const label = String(rawLabel || '').trim() || id;
    out.push({ id, label });
  };

  if (text.startsWith('[')) {
    try {
      const arr = JSON.parse(text);
      if (Array.isArray(arr)) {
        for (const item of arr) {
          if (typeof item === 'string') push(item, item);
          else if (item && typeof item === 'object') push(item.id, item.label || item.name);
        }
        return out;
      }
    } catch {
      // fall through to comma-separated parsing
    }
  }

  for (const part of text.split(',')) {
    const seg = part.trim();
    if (!seg) continue;
    const eq = seg.indexOf('=');
    if (eq > 0) push(seg.slice(0, eq), seg.slice(eq + 1));
    else push(seg, seg);
  }
  return out;
}

export function listAvailableModels() {
  const configured = parseConfiguredModels(process.env.GRAVITYBOT_AVAILABLE_MODELS);
  if (configured.length) return configured;
  return ANTIGRAVITY_MODELS.map((m) => ({ ...m }));
}
