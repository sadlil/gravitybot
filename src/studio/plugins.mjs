// Antigravity plugin discovery and safe install/enable helpers for Studio <plugin-card> UI.

import { execFile, execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { humanizeSlug } from '../core/utils.mjs';
import { isDryRun, resolveAgyBinary } from '../core/paths.mjs';

const SAFE_SEGMENT_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
const SAFE_PLUGIN_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;

const KNOWN_PLUGIN_NAMES = {
  gdocs: 'Google Docs',
  gsheets: 'Google Sheets',
  gslides: 'Google Slides',
  gcalendar: 'Google Calendar',
  gmail: 'Gmail',
  gdrive: 'Google Drive',
  'gemini-api': 'Gemini API',
  'android-cli-plugin': 'Android CLI',
  'chrome-devtools-plugin': 'Chrome DevTools',
  'modern-web-guidance-plugin': 'Modern Web Guidance',
  'atlassian-twg-cli': 'Atlassian Teamwork Graph',
  'zoho-bigin': 'Zoho Bigin',
  'arize-skills': 'Arize AX',
  'n8n-skills': 'n8n',
  auth0: 'Auth0',
  canva: 'Canva',
  clickup: 'ClickUp',
  cloudflare: 'Cloudflare',
  databricks: 'Databricks',
  docusign: 'Docusign',
  figma: 'Figma',
  firebase: 'Firebase',
  gravitybot: 'GravityBot',
  invideo: 'invideo',
  looker: 'Looker',
  netlify: 'Netlify',
  browse: 'Browse'
};

let pluginListCache = { at: 0, items: [] };
let pluginRefreshInFlight = false;
const PLUGIN_CACHE_TTL_MS = 60_000;
const dryRunInstalledPlugins = new Map();

export function parseCatalogId(rawId) {
  const catalogId = String(rawId || '').trim();
  if (!catalogId || catalogId.includes('..')) return null;
  const parts = catalogId.split('/');
  if (parts.length < 1 || parts.length > 3) return null;
  if (!parts.every((p) => SAFE_SEGMENT_RE.test(p) && !p.includes('..'))) return null;
  let marketplace = '';
  let kind = 'plugin';
  let name = catalogId;
  if (parts.length === 3) {
    [marketplace, kind, name] = parts;
  } else if (parts.length === 2) {
    [marketplace, name] = parts;
  }
  const displayName = KNOWN_PLUGIN_NAMES[name.toLowerCase()] || humanizeSlug(name);
  const publisher = marketplace.includes('official')
    ? 'Official'
    : marketplace.includes('partners')
      ? 'Partner'
      : marketplace
        ? humanizeSlug(marketplace)
        : 'Marketplace';
  const installTarget = marketplace ? `${name}@${marketplace}` : name;
  return {
    catalogId,
    marketplace,
    kind: kind === 'skill' ? 'skill' : 'plugin',
    name,
    displayName,
    publisher,
    installTarget
  };
}

function readPluginDescription(pluginPath) {
  if (!pluginPath) return '';
  for (const rel of ['.claude-plugin/plugin.json', 'plugin.json']) {
    const full = join(pluginPath, rel);
    if (!existsSync(full)) continue;
    try {
      const parsed = JSON.parse(readFileSync(full, 'utf-8'));
      if (parsed?.description) return String(parsed.description);
    } catch {
      // ignore malformed manifest
    }
  }
  return '';
}

function mapInstalledPlugins(rawJson) {
  const parsed = JSON.parse(rawJson || '[]');
  return Array.isArray(parsed)
    ? parsed.map((p) => ({
        name: String(p.name || ''),
        enabled: Boolean(p.enabled),
        version: String(p.version || ''),
        source: String(p.source || ''),
        description: readPluginDescription(p.path),
        skills: Array.isArray(p.skills) ? p.skills : []
      }))
    : [];
}

function refreshInstalledPluginsAsync() {
  if (pluginRefreshInFlight || isDryRun()) return;
  pluginRefreshInFlight = true;
  execFile(resolveAgyBinary(), ['plugin', 'list', '--json'], { encoding: 'utf-8', timeout: 5000 }, (err, stdout) => {
    pluginRefreshInFlight = false;
    if (err) {
      pluginListCache = { at: Date.now(), items: pluginListCache.items || [] };
      return;
    }
    try {
      pluginListCache = { at: Date.now(), items: mapInstalledPlugins(stdout) };
    } catch {
      pluginListCache = { at: Date.now(), items: pluginListCache.items || [] };
    }
  });
}

export function listInstalledPlugins({ force = false } = {}) {
  if (isDryRun()) {
    return Array.from(dryRunInstalledPlugins.values());
  }
  const now = Date.now();
  if (!force && pluginListCache.at > 0) {
    if (now - pluginListCache.at >= PLUGIN_CACHE_TTL_MS) {
      refreshInstalledPluginsAsync();
    }
    return pluginListCache.items;
  }
  if (!force && pluginListCache.at === 0) {
    refreshInstalledPluginsAsync();
    return pluginListCache.items;
  }
  try {
    const out = execFileSync(resolveAgyBinary(), ['plugin', 'list', '--json'], {
      encoding: 'utf-8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    const items = mapInstalledPlugins(out);
    pluginListCache = { at: now, items };
    return items;
  } catch {
    pluginListCache = { at: now, items: pluginListCache.items || [] };
    return pluginListCache.items || [];
  }
}

export function invalidatePluginCache() {
  pluginListCache = { at: 0, items: [] };
}

export function installPluginFromCatalog(catalogId) {
  const info = parseCatalogId(catalogId);
  if (!info) throw new Error('Invalid plugin catalog ID');

  if (isDryRun()) {
    const rec = {
      name: info.name,
      enabled: true,
      version: '1.0.0',
      source: info.marketplace || 'marketplace',
      description: `${info.displayName} (${info.publisher})`,
      skills: []
    };
    dryRunInstalledPlugins.set(info.name, rec);
    return { plugin: rec, info };
  }

  try {
    execFileSync(resolveAgyBinary(), ['plugin', 'install', info.installTarget], {
      encoding: 'utf-8',
      timeout: 60_000,
      stdio: ['ignore', 'pipe', 'pipe']
    });
  } catch (err) {
    const detail = String(err?.stderr || err?.message || 'Install failed').trim();
    throw new Error(detail.slice(0, 220) || `Could not install ${info.displayName}`, { cause: err });
  }
  invalidatePluginCache();
  const list = listInstalledPlugins({ force: true });
  const installed = list.find((p) => p.name === info.name) || {
    name: info.name,
    enabled: true,
    source: info.marketplace
  };
  return { plugin: installed, info };
}

export function enableInstalledPlugin(name) {
  const cleanName = String(name || '').trim();
  if (!cleanName || cleanName.includes('..') || !SAFE_PLUGIN_NAME_RE.test(cleanName))
    throw new Error('Invalid plugin name');

  if (isDryRun()) {
    const existing = dryRunInstalledPlugins.get(cleanName) || {
      name: cleanName,
      enabled: true,
      version: '1.0.0',
      source: 'marketplace',
      skills: []
    };
    existing.enabled = true;
    dryRunInstalledPlugins.set(cleanName, existing);
    return { plugin: existing };
  }

  try {
    execFileSync(resolveAgyBinary(), ['plugin', 'enable', cleanName], {
      encoding: 'utf-8',
      timeout: 15_000,
      stdio: ['ignore', 'pipe', 'pipe']
    });
  } catch (err) {
    const detail = String(err?.stderr || err?.message || 'Enable failed').trim();
    throw new Error(detail.slice(0, 220) || `Could not enable ${cleanName}`, { cause: err });
  }
  invalidatePluginCache();
  const list = listInstalledPlugins({ force: true });
  const enabled = list.find((p) => p.name === cleanName) || { name: cleanName, enabled: true };
  return { plugin: enabled };
}
