// Antigravity connector discovery (OAuth CLI plugins & MCP servers) and strict CLI command classification.
// Reads ONLY public plugin manifests (`plugin.json`, `auth.json`, `mcp_config.json`) and non-secret
// enabled/shim metadata — never reads or exposes OAuth tokens, API keys, or MCP env secrets.

import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { getDataDir, isDryRun, resolveAgyBinary, resolveAppDataDir } from './paths.mjs';
import { humanizeSlug } from './utils.mjs';

const CONNECTORS_CACHE_TTL_MS = 30_000;
const OBSERVED_ACCOUNT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const SHELL_CONTROL_OPS_RE = /[;&|`><\r\n\0]|\$\(|\$\{|<\(|>\(|=\(/;
const SAFE_ENV_PREFIX_RE = /^(?:(?:AGY_ACCOUNT=[a-zA-Z0-9._@+-]+|AGY_UNATTENDED=[a-zA-Z0-9._-]+)\s+)+/;
const SAFE_CLI_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const SAFE_ACCOUNT_RE = /^[a-zA-Z0-9._@+-]{1,120}$/;
const ALLOWED_CONNECTOR_KINDS = new Set(['oauth_cli', 'mcp', 'plugin_mcp']);

export const KNOWN_CONNECTOR_NAMES = {
  gmail: 'Gmail',
  gcalendar: 'Google Calendar',
  gdocs: 'Google Docs',
  gsheets: 'Google Sheets',
  gslides: 'Google Slides',
  gdrive: 'Google Drive',
  github: 'GitHub',
  slack: 'Slack',
  notion: 'Notion',
  linear: 'Linear',
  figma: 'Figma',
  canva: 'Canva',
  jira: 'Jira',
  cloudflare: 'Cloudflare',
  netlify: 'Netlify',
  firebase: 'Firebase',
  monday: 'Monday.com',
  clickup: 'ClickUp',
  docusign: 'Docusign',
  looker: 'Looker',
  databricks: 'Databricks',
  auth0: 'Auth0',
  'n8n-skills': 'n8n',
  'atlassian-twg-cli': 'Atlassian',
  'zoho-bigin': 'Zoho Bigin',
  'gemini-api': 'Gemini API',
  'android-cli-plugin': 'Android CLI',
  'chrome-devtools-plugin': 'Chrome DevTools',
  browse: 'Browse'
};

let connectorsCache = { at: 0, items: [] };
let testConnectorsOverride = null;

export function setTestConnectorsOverride(list) {
  testConnectorsOverride = Array.isArray(list) ? list : null;
  connectorsCache = { at: 0, items: [] };
}

export function invalidateConnectorsCache() {
  connectorsCache = { at: 0, items: [] };
}

function getAntigravityConfigDir() {
  if (process.env.ANTIGRAVITY_CONFIG_DIR?.trim()) {
    return resolve(process.env.ANTIGRAVITY_CONFIG_DIR.trim());
  }
  return join(homedir(), '.gemini', 'config');
}

function getObservedAccountsPath() {
  return join(getDataDir(), 'connector_accounts.json');
}

export function loadObservedPluginAccounts() {
  try {
    const filePath = getObservedAccountsPath();
    if (!existsSync(filePath)) return {};
    const parsed = JSON.parse(readFileSync(filePath, 'utf-8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed;
  } catch {
    return {};
  }
}

export function recordObservedPluginAccounts(records = []) {
  if (!Array.isArray(records) || !records.length) return {};
  const existing = loadObservedPluginAccounts();
  const now = new Date().toISOString();
  let changed = false;
  for (const rec of records) {
    const plugin = String(rec?.plugin || '')
      .trim()
      .toLowerCase();
    if (!plugin || !SAFE_CLI_NAME_RE.test(plugin)) continue;
    const rawProvider = String(rec.provider || '').trim();
    const rawAccount = rec.connected ? String(rec.account || '').trim() : '';
    const next = {
      plugin,
      provider: SAFE_CLI_NAME_RE.test(rawProvider) ? rawProvider : '',
      connected: Boolean(rec.connected),
      account: rawAccount && SAFE_ACCOUNT_RE.test(rawAccount) ? rawAccount : '',
      clis: Array.isArray(rec.clis)
        ? rec.clis.map((c) => String(c || '').trim()).filter((c) => SAFE_CLI_NAME_RE.test(c))
        : [],
      updatedAt: now
    };
    const prev = existing[plugin];
    if (
      !prev ||
      prev.connected !== next.connected ||
      prev.account !== next.account ||
      prev.provider !== next.provider
    ) {
      changed = true;
    }
    existing[plugin] = next;
  }
  if (changed) {
    try {
      const filePath = getObservedAccountsPath();
      mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 });
      writeFileSync(filePath, JSON.stringify(existing, null, 2), { encoding: 'utf-8', mode: 0o600 });
      try {
        chmodSync(filePath, 0o600);
      } catch {
        // ignore on non-POSIX filesystems
      }
      invalidateConnectorsCache();
    } catch {
      // ignore non-critical cache write failure
    }
  }
  return existing;
}

/**
 * Parses Antigravity's `list_plugin_accounts` text output into non-secret structured status records.
 * Example lines:
 * - plugin gmail, provider google (oauth2): connected as user@example.com; CLIs: gmail; ...
 * - plugin gcalendar, provider google (oauth2): not connected (the user can sign in ...); CLIs: gcalendar; ...
 */
export function parseListPluginAccountsOutput(text) {
  const raw = String(text || '');
  if (!raw.trim()) return [];
  const results = [];
  const lineRe =
    /^-\s*plugin\s+([a-zA-Z0-9._-]+),\s*provider\s+([a-zA-Z0-9._-]+)(?:\s*\([^)]*\))?:\s*([^;\n]+)(.*)$/gim;
  let m;
  while ((m = lineRe.exec(raw)) !== null) {
    const plugin = m[1].trim().toLowerCase();
    const provider = m[2].trim();
    const statusText = m[3].trim();
    const rest = m[4] || '';
    const notConn = /\bnot\s+connected\b/i.test(statusText);
    const connMatch = !notConn ? /\bconnected(?:\s+as\s+([^\s;()]+))?/i.exec(statusText) : null;
    const connected = Boolean(connMatch);
    const account = connMatch?.[1] ? connMatch[1].trim() : '';
    const clisMatch = /\bCLIs:\s*([^;\n]+)/i.exec(rest);
    const clis = clisMatch
      ? clisMatch[1]
          .split(',')
          .map((s) => s.trim())
          .filter((s) => SAFE_CLI_NAME_RE.test(s))
      : [];
    results.push({ plugin, provider, connected, account, clis });
  }
  return results;
}

function readJsonSafe(filePath) {
  if (!filePath || !existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, 'utf-8'));
  } catch {
    return null;
  }
}

function hasInstalledCliShimOrBinary(pluginName, clis = [], appDataDir = resolveAppDataDir()) {
  const binDir = join(appDataDir, 'bin');
  const pluginBinDir = join(appDataDir, 'plugin_data', pluginName, 'bin');
  for (const cli of clis) {
    if (!SAFE_CLI_NAME_RE.test(cli)) continue;
    if (existsSync(join(binDir, cli)) || existsSync(join(binDir, `${cli}.cmd`))) {
      return true;
    }
    try {
      if (existsSync(pluginBinDir)) {
        const entries = readdirSync(pluginBinDir);
        if (entries.some((f) => f === cli || f.startsWith(`${cli}-`) || f.startsWith(`${cli}.`))) {
          return true;
        }
      }
    } catch {
      // ignore read errors
    }
  }
  return false;
}

function resolveDisplayName(name, manifestDisplayName = '') {
  const cleanManifest = String(manifestDisplayName || '').trim();
  if (cleanManifest) return cleanManifest;
  const key = String(name || '')
    .trim()
    .toLowerCase();
  return KNOWN_CONNECTOR_NAMES[key] || humanizeSlug(name || 'Connector');
}

function readPluginManifest(pluginDir) {
  return (
    readJsonSafe(join(pluginDir, 'plugin.json')) ||
    readJsonSafe(join(pluginDir, '.claude-plugin', 'plugin.json')) ||
    readJsonSafe(join(pluginDir, '.antigravity-plugin', 'plugin.json')) ||
    null
  );
}

function extractAuthProviders(authJson) {
  const providersObj = authJson?.providers;
  if (!providersObj || typeof providersObj !== 'object') return [];
  const list = [];
  for (const [providerName, spec] of Object.entries(providersObj)) {
    if (!spec || typeof spec !== 'object') continue;
    const clis = Array.isArray(spec.clis)
      ? spec.clis.map((c) => String(c || '').trim()).filter((c) => SAFE_CLI_NAME_RE.test(c))
      : [];
    const domains = Array.isArray(spec.domains) ? spec.domains.map((d) => String(d || '').trim()).filter(Boolean) : [];
    list.push({
      provider: String(providerName),
      authType: String(spec.type || 'oauth2'),
      clis,
      domains
    });
  }
  return list;
}

export function discoverAntigravityConnectors({ force = false, configDir = null, appDataDir = null } = {}) {
  if (testConnectorsOverride !== null) {
    return testConnectorsOverride.map((c) => ({ ...c }));
  }
  if (isDryRun() && !/^(1|true|yes)$/i.test(String(process.env.GRAVITYBOT_REAL_CONNECTORS || ''))) {
    return [];
  }

  const now = Date.now();
  const usingCustomDirs = Boolean(configDir || appDataDir);
  if (!usingCustomDirs && !force && connectorsCache.at > 0 && now - connectorsCache.at < CONNECTORS_CACHE_TTL_MS) {
    return connectorsCache.items;
  }

  const cfgRoot = configDir ? resolve(configDir) : getAntigravityConfigDir();
  const dataRoot = appDataDir ? resolve(appDataDir) : resolveAppDataDir();
  const globalCfg = readJsonSafe(join(cfgRoot, 'config.json')) || {};
  const pluginOverrides = globalCfg?.plugins && typeof globalCfg.plugins === 'object' ? globalCfg.plugins : {};
  const observedAccounts = loadObservedPluginAccounts();

  const items = [];
  const seenIds = new Set();

  // 1. Scan installed Antigravity plugins (`~/.gemini/config/plugins/*`)
  const pluginsDir = join(cfgRoot, 'plugins');
  if (existsSync(pluginsDir)) {
    let dirEntries;
    try {
      dirEntries = readdirSync(pluginsDir, { withFileTypes: true });
    } catch {
      dirEntries = [];
    }
    for (const ent of dirEntries) {
      if (!ent.isDirectory() && !ent.isSymbolicLink()) continue;
      const dirName = ent.name;
      if (!dirName || dirName.startsWith('.') || dirName === 'gravitybot') continue;
      const pluginPath = join(pluginsDir, dirName);
      const manifest = readPluginManifest(pluginPath);
      const authJson = readJsonSafe(join(pluginPath, 'auth.json'));
      const mcpJson = readJsonSafe(join(pluginPath, 'mcp_config.json'));

      const override = pluginOverrides[dirName];
      const enabled =
        typeof override?.enabled === 'boolean' ? override.enabled : manifest?.disabled === true ? false : true;

      const providers = extractAuthProviders(authJson);
      const allClis = Array.from(new Set(providers.flatMap((p) => p.clis)));
      const allDomains = Array.from(new Set(providers.flatMap((p) => p.domains)));
      const mcpServers =
        mcpJson?.mcpServers && typeof mcpJson.mcpServers === 'object'
          ? Object.keys(mcpJson.mcpServers).filter((k) => mcpJson.mcpServers[k]?.disabled !== true)
          : [];

      const displayName = resolveDisplayName(manifest?.name || dirName, manifest?.displayName);
      const description = String(manifest?.description || '').trim();
      const version = String(manifest?.version || '').trim();
      const source = String(override?.installedFrom?.marketplace || '').trim();

      if (providers.length > 0) {
        const obs = observedAccounts[dirName.toLowerCase()];
        const obsFresh =
          obs && obs.updatedAt && Number.isFinite(Date.parse(obs.updatedAt))
            ? now - Date.parse(obs.updatedAt) < OBSERVED_ACCOUNT_MAX_AGE_MS
            : false;
        const shimReady = hasInstalledCliShimOrBinary(dirName, allClis, dataRoot);
        const connected = enabled && (obsFresh ? Boolean(obs.connected) : shimReady);
        const status = !enabled ? 'disabled' : connected ? 'connected' : 'needs_auth';
        const id = `plugin:${dirName}`;
        if (!seenIds.has(id)) {
          seenIds.add(id);
          items.push({
            id,
            name: dirName,
            displayName,
            description,
            version,
            source,
            kind: 'oauth_cli',
            provider: providers[0]?.provider || 'oauth2',
            enabled,
            connected,
            status,
            account: obsFresh && obs?.account ? obs.account : '',
            clis: allClis,
            domains: allDomains,
            mcpServers,
            pluginPath,
            canToggle: true
          });
        }
      } else if (mcpServers.length > 0) {
        const id = `plugin_mcp:${dirName}`;
        if (!seenIds.has(id)) {
          seenIds.add(id);
          items.push({
            id,
            name: dirName,
            displayName,
            description: description || `MCP connector (${mcpServers.join(', ')})`,
            version,
            source,
            kind: 'plugin_mcp',
            provider: 'mcp',
            enabled,
            connected: enabled,
            status: enabled ? 'connected' : 'disabled',
            account: '',
            clis: [],
            domains: [],
            mcpServers,
            pluginPath,
            canToggle: true
          });
        }
      }
    }
  }

  // 2. Scan global Antigravity MCP servers (`~/.gemini/config/mcp_config.json`) — keys & transport only, NEVER env/secrets!
  const globalMcp = readJsonSafe(join(cfgRoot, 'mcp_config.json'));
  const globalMcpServers = globalMcp?.mcpServers;
  if (globalMcpServers && typeof globalMcpServers === 'object') {
    for (const [serverName, spec] of Object.entries(globalMcpServers)) {
      if (!serverName || !spec || typeof spec !== 'object') continue;
      if (/gravitybot/i.test(serverName)) continue;
      const enabled = spec.disabled !== true;
      const transport = spec.url || spec.serverUrl ? 'http' : 'stdio';
      const id = `mcp:${serverName}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      items.push({
        id,
        name: serverName,
        displayName: resolveDisplayName(serverName),
        description: transport === 'http' ? 'Remote MCP server in Antigravity' : 'MCP server connected in Antigravity',
        version: '',
        source: 'mcp',
        kind: 'mcp',
        provider: transport,
        enabled,
        connected: enabled,
        status: enabled ? 'connected' : 'disabled',
        account: '',
        clis: [],
        domains: [],
        mcpServers: [serverName],
        pluginPath: '',
        canToggle: true
      });
    }
  }

  const statusRank = { connected: 0, needs_auth: 1, disabled: 2 };
  const kindRank = { oauth_cli: 0, mcp: 1, plugin_mcp: 2 };
  items.sort(
    (a, b) =>
      (statusRank[a.status] ?? 9) - (statusRank[b.status] ?? 9) ||
      (kindRank[a.kind] ?? 9) - (kindRank[b.kind] ?? 9) ||
      a.displayName.localeCompare(b.displayName)
  );

  if (!usingCustomDirs) {
    connectorsCache = { at: now, items };
  }
  return items;
}

export function sanitizeConnectorsForUi(connectors = []) {
  return (connectors || []).map((c) => ({
    id: c.id,
    name: c.name,
    displayName: c.displayName,
    description: c.description || '',
    version: c.version || '',
    kind: c.kind,
    provider: c.provider || '',
    enabled: Boolean(c.enabled),
    connected: Boolean(c.connected),
    status: c.status,
    account: c.account || '',
    clis: Array.isArray(c.clis) ? [...c.clis] : [],
    mcpServers: Array.isArray(c.mcpServers) ? [...c.mcpServers] : [],
    canToggle: Boolean(c.canToggle)
  }));
}

function splitFirstToken(cmd) {
  const trimmed = String(cmd || '').trim();
  if (!trimmed) return { head: '', rest: '' };
  if (trimmed[0] === '"' || trimmed[0] === "'") {
    const quote = trimmed[0];
    const endIdx = trimmed.indexOf(quote, 1);
    if (endIdx > 1) {
      return {
        head: trimmed.slice(1, endIdx),
        rest: trimmed.slice(endIdx + 1).trim()
      };
    }
  }
  const ws = /\s/.exec(trimmed);
  if (!ws) return { head: trimmed, rest: '' };
  return {
    head: trimmed.slice(0, ws.index),
    rest: trimmed.slice(ws.index).trim()
  };
}

/**
 * Strictly matches a single (non-chained) Antigravity connector CLI invocation for `PreToolUse`.
 * Rejects any shell control operators (`;`, `&`, `|`, `` ` ``, `$(`, `>`, `<`, newlines) so
 * connector access can never be abused for arbitrary shell execution in restricted modes.
 */
export function matchConnectorCliCommand(commandLine, { connectors = null } = {}) {
  const raw = String(commandLine || '').trim();
  if (!raw || SHELL_CONTROL_OPS_RE.test(raw)) return null;

  const stripped = raw.replace(SAFE_ENV_PREFIX_RE, '').trim();
  if (!stripped) return null;

  const { head, rest } = splitFirstToken(stripped);
  if (!head) return null;

  const list = Array.isArray(connectors) ? connectors : discoverAntigravityConnectors();
  const enabledOAuth = list.filter((c) => c && c.enabled !== false && Array.isArray(c.clis) && c.clis.length > 0);
  if (!enabledOAuth.length) return null;

  let matchedConnector = null;
  let matchedCli = '';
  let isSetup = false;

  // 1. Direct bare CLI invocation (e.g. `gmail readonly search "is:unread" --max 5`)
  if (!head.includes('/') && !head.includes('\\')) {
    const lowerHead = head.toLowerCase();
    for (const c of enabledOAuth) {
      const hit = c.clis.find((cli) => cli.toLowerCase() === lowerHead);
      if (hit) {
        matchedConnector = c;
        matchedCli = hit;
        break;
      }
    }
  } else {
    // 2. Official plugin setup script invocation: `<pluginPath>/skills/<skill>/scripts/<cli> --version`
    // Reject any `..` segments or extra path depth so path traversal can never match.
    const normalizedHead = head.replace(/\\/g, '/');
    const restNorm = rest.trim();
    if (!normalizedHead.includes('..') && (restNorm === '--version' || restNorm === '-v' || restNorm === '--help')) {
      for (const c of enabledOAuth) {
        const pRoot = c.pluginPath ? c.pluginPath.replace(/\\/g, '/').replace(/\/+$/, '') : '';
        if (!pRoot) continue;
        const escRoot = pRoot.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        for (const cli of c.clis) {
          const escCli = cli.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const setupRe = new RegExp(`^${escRoot}/skills/[a-zA-Z0-9._-]+/scripts/${escCli}(?:\\.cmd)?$`);
          if (setupRe.test(normalizedHead)) {
            matchedConnector = c;
            matchedCli = cli;
            isSetup = true;
            break;
          }
        }
        if (matchedConnector) break;
      }
    }
  }

  if (!matchedConnector) return null;

  const argTokens = rest
    .split(/\s+/)
    .map((t) => t.replace(/^["']|["']$/g, '').toLowerCase())
    .filter(Boolean);
  const firstArg = argTokens[0] || '';
  const secondArg = argTokens[1] || '';

  if (
    firstArg === '--version' ||
    firstArg === '-v' ||
    firstArg === '--help' ||
    firstArg === '-h' ||
    firstArg === 'help' ||
    !firstArg
  ) {
    isSetup = true;
  }

  const isMutateNamespace = firstArg === 'mutate' || firstArg === 'write';
  const isReadonlyNamespace = firstArg === 'readonly' || firstArg === 'read-only';
  const actionWord = isMutateNamespace || isReadonlyNamespace ? secondArg : firstArg;

  // Detect local filesystem reads/writes via connector CLI flags or download/upload subcommands
  // so restricted modes cannot silently exfiltrate host files or overwrite local paths.
  const hasLocalFileWrite =
    !isSetup &&
    (/^(download-attachment|download|export|save-attachment)$/i.test(actionWord) ||
      argTokens.some(
        (t) => t === '--output' || t.startsWith('--output=') || t === '-o' || t === '--out' || t.startsWith('--out=')
      ));
  const hasLocalFileRead =
    !isSetup &&
    (/^(upload|import|send-with-attachment)$/i.test(actionWord) ||
      argTokens.some(
        (t) =>
          t === '--file' ||
          t.startsWith('--file=') ||
          t === '--body-file' ||
          t.startsWith('--body-file=') ||
          t === '--attachment' ||
          t.startsWith('--attachment=') ||
          t === '--input' ||
          t.startsWith('--input=')
      ));
  const hasLocalFileOp = hasLocalFileWrite || hasLocalFileRead;

  const isReadOnly =
    !hasLocalFileWrite &&
    (isSetup ||
      isReadonlyNamespace ||
      (!isMutateNamespace &&
        /^(read|search|list|get|show|status|info|threads|drafts|labels|events|freebusy|calendars|history|whoami|version)$/i.test(
          actionWord
        )));

  const isExternalSend =
    !isReadOnly &&
    /^(send|reply|forward|send-draft|send-with-attachment|react|create-reaction|share|invite|rsvp|post|publish|comment)$/i.test(
      actionWord
    );

  const isDestructive =
    !isReadOnly && /^(trash|delete|delete-draft|delete-label|remove|purge|destroy|cancel)$/i.test(actionWord);

  return {
    matched: true,
    cli: matchedCli,
    connector: matchedConnector,
    isSetup,
    isReadOnly,
    isExternalSend,
    isDestructive,
    hasLocalFileRead,
    hasLocalFileWrite,
    hasLocalFileOp
  };
}

export function isReadOnlyExternalMcpTool(toolName) {
  const name = String(toolName || '')
    .trim()
    .toLowerCase();
  if (!name) return false;
  if (
    /^(create|update|edit|delete|remove|send|post|merge|push|fork|add|write|set|put|patch|publish|deploy|archive|trash|close|reopen)_/.test(
      name
    )
  ) {
    return false;
  }
  return /^(list|get|search|read|fetch|query|describe|find|lookup|show|view|check|inspect)_/.test(name);
}

function sanitizePromptInline(text, maxLen = 80) {
  return String(text || '')
    .replace(/[\r\n`<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Formats connected & installed Antigravity connectors for injection into Bot prompts.
 * Returns empty string when no connectors are present so prompt size stays unaffected.
 */
export function formatConnectedServicesPrompt(connectors = null) {
  const list = Array.isArray(connectors) ? connectors : discoverAntigravityConnectors();
  const active = list.filter((c) => c && c.enabled !== false);
  if (!active.length) return '';

  const connected = active.filter((c) => c.connected);
  const needsAuth = active.filter((c) => !c.connected && c.status === 'needs_auth');

  const lines = [
    'Antigravity connectors are shared across every GravityBot teammate in ALL Computer modes—including **Chat only**.'
  ];

  if (connected.length) {
    lines.push('Connected and ready to use directly:');
    for (const c of connected) {
      const safeName = sanitizePromptInline(c.displayName || c.name, 64);
      if (c.kind === 'oauth_cli' && c.clis?.length) {
        const acct = c.account && SAFE_ACCOUNT_RE.test(c.account) ? ` (${c.account})` : '';
        lines.push(
          `- **${safeName}**${acct} — CLI: ${c.clis.map((x) => `\`${x}\``).join(', ')} (invoke bare \`${c.clis[0]} ...\` via Antigravity's native \`run_command\`; NEVER via \`bot_computer_exec\`).`
        );
      } else if (c.mcpServers?.length) {
        lines.push(
          `- **${safeName}** — MCP: ${c.mcpServers.map((x) => `\`${x}\``).join(', ')} (call its MCP tools directly via \`call_mcp_tool\`).`
        );
      }
    }
  }

  if (needsAuth.length) {
    lines.push(
      'Installed in Antigravity (check `list_plugin_accounts` or run once; user may need to sign in via Antigravity Plugins Manager):'
    );
    for (const c of needsAuth) {
      const safeName = sanitizePromptInline(c.displayName || c.name, 64);
      const cliNote = c.clis?.length ? ` — CLI: ${c.clis.map((x) => `\`${x}\``).join(', ')}` : '';
      lines.push(`- **${safeName}**${cliNote}`);
    }
  }

  lines.push(
    'Connector usage rules:',
    "- For OAuth plugin CLIs (e.g. `gmail`, `gcalendar`), ALWAYS run the bare CLI name with Antigravity's native `run_command` tool so Antigravity injects the user's sign-in—NEVER run them inside `bot_computer_exec`.",
    '- Call `list_plugin_accounts` anytime to verify connected accounts or select an account with `AGY_ACCOUNT=<account>`.',
    '- Only Antigravity connector CLIs use native `run_command` in Chat-only / Browser / Bot Computer modes; general local shell commands still follow your Computer environment rules.'
  );

  return lines.join('\n');
}

export function toggleAntigravityConnector({ id, kind, name, enabled }) {
  const cleanName = String(name || '').trim();
  const cleanKind = String(kind || '').trim();
  if (!cleanName || cleanName.includes('..') || !SAFE_CLI_NAME_RE.test(cleanName) || /gravitybot/i.test(cleanName)) {
    throw new Error('Invalid connector name');
  }
  if (cleanKind && !ALLOWED_CONNECTOR_KINDS.has(cleanKind)) {
    throw new Error('Invalid connector kind');
  }
  const wantEnabled = Boolean(enabled);
  const action = wantEnabled ? 'enable' : 'disable';

  const current = discoverAntigravityConnectors({ force: true });
  const target = current.find((c) => (id && c.id === id) || c.name === cleanName);
  if (!target) {
    throw new Error(`Connector not found: ${cleanName}`);
  }
  const resolvedKind = target.kind;

  if (testConnectorsOverride !== null) {
    testConnectorsOverride = testConnectorsOverride.map((c) => {
      if (c.id === target.id) {
        const nextStatus = !wantEnabled
          ? 'disabled'
          : c.kind === 'oauth_cli' && !c.connected
            ? 'needs_auth'
            : 'connected';
        return {
          ...c,
          enabled: wantEnabled,
          connected: wantEnabled && nextStatus === 'connected',
          status: nextStatus
        };
      }
      return c;
    });
    return {
      ok: true,
      connectors: sanitizeConnectorsForUi(discoverAntigravityConnectors({ force: true }))
    };
  }

  if (isDryRun()) {
    return { ok: true, connectors: [] };
  }

  const cliArgs = resolvedKind === 'mcp' ? ['mcp', action, target.name] : ['plugin', action, target.name];
  try {
    execFileSync(resolveAgyBinary(), cliArgs, {
      encoding: 'utf-8',
      timeout: 15_000,
      stdio: ['ignore', 'pipe', 'pipe']
    });
  } catch (err) {
    const detail = String(err?.stderr || err?.message || `Could not ${action} ${target.name}`).trim();
    throw new Error(detail.slice(0, 220), { cause: err });
  }

  invalidateConnectorsCache();
  return {
    ok: true,
    connectors: sanitizeConnectorsForUi(discoverAntigravityConnectors({ force: true }))
  };
}
