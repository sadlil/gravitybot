// Pure Auto-Review risk evaluation policy for GravityBot tool calls.

import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { COMPUTER_MODE_LABELS } from '../core/constants.mjs';
import { isReadOnlyExternalMcpTool, matchConnectorCliCommand } from '../core/connectors.mjs';
import {
  getBotComputerDir,
  getCandidateBrainDirs,
  getComputerRootDir,
  getPluginRoot,
  getSharedComputerDir,
  getStatePath
} from '../core/paths.mjs';
import { filterSafeActiveMounts, inspectComputerConfigEscalation } from '../store/computer.mjs';

const INTERNAL_SAFE_TOOLS = new Set([
  'bot_roster_list',
  'bot_section_upsert',
  'bot_section_delete',
  'bot_memory_add',
  'bot_memory_search',
  'bot_memory_delete',
  'shared_memory_upsert',
  'shared_memory_delete',
  'section_memory_upsert',
  'section_memory_delete',
  'bot_worklog_append',
  'bot_skill_save',
  'bot_routine_toggle',
  'bot_routine_delete',
  'bot_delegate_task',
  'bot_ask_question',
  'bot_send_message',
  'group_post_message',
  'bot_approval_list'
]);

export function isBotMakerBot(bot) {
  if (!bot) return false;
  return bot.templateId === 'bot-maker' || bot.id === 'bot-dr-eggbot';
}

const COMPUTER_PRIVILEGE_RANK = {
  off: 0,
  browser: 1,
  workspace: 2,
  container: 3,
  host: 4
};

function safeRealpathIfExists(p) {
  try {
    return existsSync(p) ? realpathSync(p) : resolve(p);
  } catch {
    return resolve(p);
  }
}

function resolveNearestRealpath(targetPath) {
  const resolved = resolve(targetPath);
  if (existsSync(resolved)) {
    try {
      return realpathSync(resolved);
    } catch {
      return resolved;
    }
  }
  let cur = resolved;
  const tail = [];
  for (;;) {
    if (existsSync(cur)) {
      try {
        const base = realpathSync(cur);
        return tail.length ? join(base, ...tail.reverse()) : base;
      } catch {
        return resolved;
      }
    }
    const parent = dirname(cur);
    if (parent === cur) return resolved;
    tail.push(basename(cur));
    cur = parent;
  }
}

function cleanFilePathInput(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return '';
  let cleaned = rawPath.trim();
  if (!cleaned || cleaned.includes('\0')) return '';
  if (cleaned.startsWith('file://')) {
    try {
      cleaned = decodeURIComponent(new URL(cleaned).pathname);
    } catch {
      return '';
    }
  }
  return cleaned;
}

function isPathInsideAny(rawPath, allowedDirs = []) {
  const cleaned = cleanFilePathInput(rawPath);
  if (!cleaned) return false;
  const abs = resolve(cleaned);
  if (abs.split(sep).includes('browser-profile')) return false;

  // Check for dangling or escaping symlinks along the path
  let cur = abs;
  for (;;) {
    try {
      const st = lstatSync(cur);
      if (st.isSymbolicLink()) {
        // Symlink must resolve strictly inside an allowed root; dangling symlinks are always rejected
        if (!existsSync(cur)) return false;
        const linkReal = realpathSync(cur);
        const linkOk = allowedDirs.some((dir) => {
          if (!dir) return false;
          const root = safeRealpathIfExists(dir);
          return linkReal === root || linkReal.startsWith(`${root}${sep}`);
        });
        if (!linkOk) return false;
        break;
      }
      const realCur = realpathSync(cur);
      const curOk = allowedDirs.some((dir) => {
        if (!dir) return false;
        const root = safeRealpathIfExists(dir);
        return realCur === root || realCur.startsWith(`${root}${sep}`);
      });
      if (!curOk) return false;
      break;
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        const parent = dirname(cur);
        if (parent === cur) return false;
        cur = parent;
        continue;
      }
      return false;
    }
  }

  return allowedDirs.some((dir) => {
    if (!dir) return false;
    const resolvedDir = resolve(dir);
    const realDir = safeRealpathIfExists(dir);
    return (
      abs === resolvedDir ||
      abs.startsWith(`${resolvedDir}${sep}`) ||
      abs === realDir ||
      abs.startsWith(`${realDir}${sep}`)
    );
  });
}

function isPathWritableInMounts(rawPath, mountedDirs = []) {
  const cleaned = cleanFilePathInput(rawPath);
  if (!cleaned || !Array.isArray(mountedDirs) || !mountedDirs.length) return false;
  const safeMounts = filterSafeActiveMounts(mountedDirs);
  if (!safeMounts.length) return false;
  const abs = resolveNearestRealpath(cleaned);
  if (abs.split(sep).includes('browser-profile')) return false;

  // Reject dangling symlinks along the target path
  let cur = resolve(cleaned);
  for (;;) {
    try {
      const st = lstatSync(cur);
      if (st.isSymbolicLink() && !existsSync(cur)) return false;
      break;
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        const parent = dirname(cur);
        if (parent === cur) return false;
        cur = parent;
        continue;
      }
      return false;
    }
  }

  let best = null;
  for (const m of safeMounts) {
    const root = m.realPath;
    if (abs === root || abs.startsWith(`${root}${sep}`)) {
      if (!best || root.length > best.root.length) {
        best = { root, access: m.access === 'ro' ? 'ro' : 'rw' };
      }
    }
  }
  return Boolean(best && best.access === 'rw');
}

function checkForbiddenFileRead(bot, rawPath) {
  const cleaned = cleanFilePathInput(rawPath);
  if (!cleaned) return null;
  const abs = resolveNearestRealpath(cleaned);
  const rawResolved = resolve(cleaned);
  const candidates = [abs, rawResolved];

  if (candidates.some((p) => p.split(sep).includes('browser-profile'))) {
    return 'Browser session cookies and profile files are isolated and cannot be read directly.';
  }

  const protectedFiles = [
    resolveNearestRealpath(getStatePath()),
    resolveNearestRealpath(join(getPluginRoot(), 'studio.local.json')),
    resolveNearestRealpath(join(dirname(getStatePath()), 'studio.local.json')),
    resolveNearestRealpath(join(dirname(getStatePath()), '.studio-bridge.json')),
    resolveNearestRealpath(join(dirname(getStatePath()), 'studio-bridge.json')),
    resolveNearestRealpath(join(dirname(getStatePath()), 'studio_runtime.json'))
  ];
  if (
    candidates.some(
      (p) =>
        protectedFiles.includes(p) ||
        basename(p) === 'studio.local.json' ||
        basename(p) === 'gravitybot_state.json' ||
        basename(p) === 'studio_runtime.json' ||
        basename(p) === 'connector_accounts.json'
    )
  ) {
    return 'Internal GravityBot state and auth configuration files cannot be read by Bots.';
  }

  // Block peer Bots' private Bot Drives
  const botsRoot = resolveNearestRealpath(join(getComputerRootDir(), 'bots'));
  const ownDrive = bot?.id ? resolveNearestRealpath(getBotComputerDir(bot.id)) : '';
  for (const p of candidates) {
    if (p.startsWith(`${botsRoot}${sep}`) && (!ownDrive || (p !== ownDrive && !p.startsWith(`${ownDrive}${sep}`)))) {
      return `Cannot read another Bot's private Bot Drive.`;
    }
  }

  // Block direct host credential stores
  const homeReal = resolveNearestRealpath(homedir());
  for (const sub of ['.ssh', '.gnupg', '.aws', '.kube']) {
    const credRoot = join(homeReal, sub);
    if (candidates.some((p) => p === credRoot || p.startsWith(`${credRoot}${sep}`))) {
      return `Direct access to ~/${sub} credentials is blocked.`;
    }
  }
  return null;
}

const SHELL_CONTROL_OPS_RE = /[;&|`><\r\n]|\$\(|\$\{|<\(|>\(/;

function hasShellControlOperators(commandLine) {
  return SHELL_CONTROL_OPS_RE.test(String(commandLine || ''));
}

function isStrictReadOnlyShell(commandLine) {
  const cmd = String(commandLine || '').trim();
  if (!cmd || hasShellControlOperators(cmd)) return false;
  return READ_ONLY_SHELL_RE.test(cmd);
}

function matchesContainerTargetCommand(commandLine, containerTarget) {
  const cmd = String(commandLine || '').trim();
  const rawTarget = String(containerTarget || '').trim();
  if (!cmd || !rawTarget || hasShellControlOperators(cmd)) return false;
  const [driverRaw, nameRaw] = rawTarget.includes(':') ? rawTarget.split(':', 2) : ['docker', rawTarget];
  const driver = driverRaw.trim().toLowerCase();
  const targetName = (nameRaw || '').trim();
  if (!targetName) return false;
  const esc = targetName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (driver === 'ssh') {
    return new RegExp(`^\\s*ssh\\b[^;&|\`><\\r\\n]*\\b${esc}\\b`, 'i').test(cmd);
  }
  if (driver === 'podman') {
    return new RegExp(`^\\s*podman\\s+(?:exec|ps|inspect|logs)\\b[^;&|\`><\\r\\n]*\\b${esc}\\b`, 'i').test(cmd);
  }
  return new RegExp(`^\\s*docker\\s+(?:exec|ps|inspect|logs)\\b[^;&|\`><\\r\\n]*\\b${esc}\\b`, 'i').test(cmd);
}

const READ_ONLY_SHELL_RE = /^\s*(ls|cat|head|tail|wc|pwd|which|echo|grep|rg|git\s+(status|log|diff|show|branch))\b/i;
const isShellTool = (tool) => tool === 'run_command' || tool === 'bot_computer_exec';
const FILE_READ_TOOLS = new Set(['read_file', 'view_file']);
const DIR_INSPECT_TOOLS = new Set(['list_dir', 'find_by_name', 'grep_search']);
const FILE_WRITE_TOOLS = new Set([
  'write_file',
  'edit_file',
  'write_to_file',
  'replace_file_content',
  'multi_replace_file_content',
  'sed_file',
  'notebook_edit'
]);
const CLI_BROWSER_TOOLS = new Set([
  'browser_subagent',
  'open_browser_url',
  'read_browser_page',
  'click_browser_pixel',
  'browser_click_element',
  'browser_input',
  'browser_scroll',
  'browser_scroll_dom',
  'browser_press_key',
  'browser_select_option',
  'browser_drag_pixel_to_pixel',
  'browser_mouse_down',
  'browser_mouse_up',
  'browser_move_mouse',
  'browser_refresh_page',
  'browser_resize_window',
  'browser_get_dom',
  'browser_get_network_request',
  'browser_list_network_requests',
  'capture_browser_console_logs',
  'capture_browser_screenshot',
  'execute_browser_javascript',
  'list_browser_pages'
]);
const isFileReadTool = (tool) => FILE_READ_TOOLS.has(tool);
const isDirInspectTool = (tool) => DIR_INSPECT_TOOLS.has(tool);
const isFileWriteTool = (tool) => FILE_WRITE_TOOLS.has(tool);
const isCliBrowserTool = (tool) => CLI_BROWSER_TOOLS.has(tool);

function extractFilePathArg(args = {}, fallback = '') {
  for (const key of [
    'TargetFile',
    'AbsolutePath',
    'NotebookPath',
    'FilePath',
    'file_path',
    'Path',
    'path',
    'DirectoryPath',
    'SearchDirectory',
    'SearchPath'
  ]) {
    const val = args?.[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  return typeof fallback === 'string' ? fallback.trim() : '';
}

const BUILTIN_RISKY_CHECKS = [
  {
    id: 'builtin-rm-rf',
    test: (tool, target) =>
      isShellTool(tool) &&
      /\brm\s+-[a-zA-Z]*[rf][a-zA-Z]*\b|\brmdir\b|\bfind\b[^\n]*\s-delete\b|\bshutil\.rmtree\b|\brmSync\s*\(/i.test(
        target
      ),
    title: 'Delete files permanently',
    warnings: ["This can't be undone"],
    suggestedPattern: 'rm -rf',
    alwaysRequire: true
  },
  {
    id: 'builtin-git-force-push',
    test: (tool, target) =>
      isShellTool(tool) && /\bgit\s+push\b.*(--force(?:-with-lease)?|-f\b|\s\+[a-zA-Z0-9_./-]+)/i.test(target),
    title: 'Force-push git history',
    warnings: ["This can't be undone", 'This shares your data outside this chat'],
    suggestedPattern: 'git push --force',
    alwaysRequire: true
  },
  {
    id: 'builtin-git-push',
    test: (tool, target) => isShellTool(tool) && /\bgit\s+push\b/i.test(target),
    title: 'Push commits to remote repository',
    warnings: ['This shares your data outside this chat'],
    suggestedPattern: 'git push'
  },
  {
    id: 'builtin-git-reset',
    test: (tool, target) => isShellTool(tool) && /\bgit\s+(reset\s+--hard|clean\s+-[a-zA-Z]*f)/i.test(target),
    title: 'Discard uncommitted changes',
    warnings: ["This can't be undone"],
    suggestedPattern: 'git reset --hard'
  },
  {
    id: 'builtin-pr-merge',
    test: (tool, target) =>
      /\bgh\s+pr\s+merge\b|\bgh\s+release\s+create\b/i.test(target) || /merge_pull_request/i.test(tool),
    title: 'Merge or publish release',
    warnings: ["This can't be undone", 'This shares your data outside this chat'],
    suggestedPattern: 'gh pr merge'
  },
  {
    id: 'builtin-publish-deploy',
    test: (tool, target) =>
      isShellTool(tool) &&
      !isStrictReadOnlyShell(target) &&
      /\b(npm\s+publish|pnpm\s+publish|yarn\s+publish|docker\s+push|terraform\s+apply|kubectl\s+(apply|delete)|helm\s+(install|upgrade|uninstall)|(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?deploy|(?:vercel|netlify|fly|wrangler|firebase)\s+deploy|\bdeploy\b)/i.test(
        target
      ),
    title: 'Publish or deploy changes',
    warnings: ["This can't be undone", 'This shares your data outside this chat'],
    suggestedPattern: 'deploy'
  },
  {
    id: 'builtin-secrets',
    test: (tool, target) => {
      if (!(isFileWriteTool(tool) || isShellTool(tool))) return false;
      const secretRe =
        /(?:^|[\s/\\])(\.env(?:\.|$)|id_rsa|id_ed25519|authorized_keys|credentials\.json|\.ssh[\\/]|studio\.local\.json$|\.git[\\/](?:hooks(?:[\\/]|$)|config$)|\.envrc$|\.vscode[\\/](?:tasks|launch|settings)\.json$|\.mcp\.json$)/i;
      if (secretRe.test(target)) return true;
      if (isFileWriteTool(tool)) {
        const cleaned = cleanFilePathInput(target);
        if (cleaned) {
          const canonical = resolveNearestRealpath(cleaned);
          if (secretRe.test(canonical)) return true;
        }
      }
      return false;
    },
    title: 'Modify security, credential, or git hook file',
    warnings: ['This changes sign-in, git hook, or security settings'],
    suggestedPattern: '.env',
    alwaysRequire: true
  },
  {
    id: 'builtin-sql-drop',
    test: (_tool, target) => /\b(drop\s+table|drop\s+database|truncate\s+table)\b/i.test(target),
    title: 'Drop or truncate database data',
    warnings: ["This can't be undone"],
    suggestedPattern: 'drop table',
    alwaysRequire: true
  },
  {
    id: 'builtin-external-send',
    test: (tool, target) =>
      /send_email|send_message_external|post_tweet|create_comment|create_issue|create_pull_request/i.test(tool) ||
      (isShellTool(tool) && /\bcurl\b[^\n]*(-X\s*(POST|PUT|PATCH|DELETE)|--data|-d\s)/i.test(target)),
    title: 'Send data to an external service',
    warnings: ['This shares your data outside this chat'],
    suggestedPattern: (tool) => (isShellTool(tool) ? 'curl -X POST' : tool)
  }
];

export function extractToolTarget(toolCall = {}) {
  const args = toolCall.args || toolCall.arguments || toolCall.input || {};
  const toolName = String(toolCall.name || '');
  if (toolName === 'call_mcp_tool') {
    const subTool = args.ToolName || args.toolName || '';
    if (subTool === 'bot_computer_exec' && args.Arguments?.command) {
      return String(args.Arguments.command);
    }
    const subArgs = args.Arguments ? JSON.stringify(args.Arguments) : '';
    return `${subTool} ${subArgs}`.trim();
  }
  const primary =
    args.CommandLine ||
    args.command ||
    args.TargetFile ||
    args.AbsolutePath ||
    args.NotebookPath ||
    args.FilePath ||
    args.file_path ||
    args.Path ||
    args.path ||
    args.DirectoryPath ||
    args.SearchDirectory ||
    args.SearchPath ||
    args.Uri ||
    args.uri ||
    args.ToolName ||
    '';
  if (primary) return String(primary);
  try {
    return JSON.stringify(args).slice(0, 400);
  } catch {
    return '';
  }
}

export function extractEffectiveToolName(toolCall = {}) {
  const name = String(toolCall.name || '');
  if (name === 'call_mcp_tool') {
    const args = toolCall.args || toolCall.arguments || toolCall.input || {};
    return String(args.ToolName || args.toolName || name);
  }
  return name.replace(/^mcp_+(?:gravitybot_+gravitybot_mcp|gravitybot_mcp|[^_]+)_+/, '');
}

function matchesAllowRule(toolName, target, rule) {
  if (rule.toolName && rule.toolName !== toolName) return false;
  // Never auto-allow chained/injected shell commands via saved allow rules
  if (isShellTool(toolName) && hasShellControlOperators(target)) return false;
  const pat = String(rule.pattern || rule.description || '')
    .trim()
    .toLowerCase();
  if (!pat) return false;
  const hayTarget = String(target || '')
    .trim()
    .toLowerCase();
  const hayCombined = `${toolName} ${hayTarget}`.toLowerCase();
  // Require contiguous phrase match (never loose unordered 2-token matching) for allow rules
  if (hayTarget === pat || hayCombined === pat) return true;
  if (hayTarget.startsWith(`${pat} `) || hayTarget.startsWith(`${pat}/`) || hayTarget.startsWith(`${pat}:`))
    return true;
  const escaped = pat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[\\s/:'"])${escaped}(?:$|[\\s/:'"])`, 'i').test(hayCombined);
}

export function matchesPattern(text, pattern) {
  const pat = String(pattern || '')
    .trim()
    .toLowerCase();
  if (!pat) return false;
  const hay = String(text || '').toLowerCase();
  if (hay.includes(pat)) return true;

  const paren = /\(([^)]+)\)/.exec(pat);
  if (paren) {
    for (const part of paren[1].split(/[,;]/)) {
      const tok = part.trim();
      if (tok && hay.includes(tok)) return true;
    }
  }

  const stopWords = new Set([
    'a',
    'an',
    'the',
    'to',
    'of',
    'in',
    'on',
    'for',
    'my',
    'any',
    'or',
    'and',
    'never',
    'always',
    'ask',
    'before'
  ]);
  const tokens = pat
    .replace(/[^a-z0-9._-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stopWords.has(w));
  return tokens.length >= 2 && tokens.every((tok) => hay.includes(tok));
}

function summarizeActionTitle(toolName, target) {
  if (isShellTool(toolName)) {
    const cmd = target.trim().split(/\r?\n/)[0].slice(0, 64);
    return `Run command: ${cmd}`;
  }
  if (isFileWriteTool(toolName)) {
    const base = target.split('/').pop() || target;
    return `${toolName === 'write_file' || toolName === 'write_to_file' ? 'Write' : 'Edit'} ${base}`;
  }
  return `Use ${toolName}`;
}

function extractUnwrappedArgs(toolCall = {}) {
  const raw = toolCall.args || toolCall.arguments || toolCall.input || {};
  if (String(toolCall.name || '') === 'call_mcp_tool' && raw.Arguments && typeof raw.Arguments === 'object') {
    return raw.Arguments;
  }
  return raw;
}

function resolveTargetBotFromState(state, rawIdOrName) {
  if (!rawIdOrName || !Array.isArray(state?.bots)) return null;
  const needle = String(rawIdOrName).trim().toLowerCase().replace(/^@/, '');
  if (!needle) return null;
  return (
    state.bots.find((b) => b.id.toLowerCase() === needle) ||
    state.bots.find((b) => b.id.toLowerCase() === `bot-${needle}`) ||
    state.bots.find((b) => b.name.toLowerCase() === needle) ||
    null
  );
}

function isExternalMcpToolCall(toolCall = {}) {
  const name = String(toolCall.name || '');
  if (name === 'call_mcp_tool') {
    const args = toolCall.args || toolCall.arguments || {};
    const server = String(args.ServerName || args.serverName || '').toLowerCase();
    return Boolean(server) && !server.includes('gravitybot');
  }
  return /^mcp_/i.test(name) && !/^mcp_(?:gravitybot|gb_)/i.test(name);
}

function evaluateAntiJobs(bot, combined, toolName, target) {
  for (const antiJob of bot.antiJobs || []) {
    const paren = /\(([^)]+)\)/.exec(antiJob);
    if (paren) {
      const tokens = paren[1]
        .split(/[,;]/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (tokens.some((tok) => matchesPattern(combined, tok))) {
        return { verdict: 'deny', toolName, target, reason: `Blocked by ${bot.name}'s "Never do" rule: ${antiJob}` };
      }
    } else if (matchesPattern(combined, antiJob)) {
      return { verdict: 'deny', toolName, target, reason: `Blocked by ${bot.name}'s "Never do" rule: ${antiJob}` };
    }
  }
  return null;
}

function evaluateReadOnlyRoutine({ bot, toolName, target, args, connectorCli, isExternalMcp, effectiveCompMode }) {
  const readSafeMcp = new Set(['bot_roster_list', 'bot_memory_search', 'bot_approval_list']);
  if (
    isFileReadTool(toolName) ||
    isDirInspectTool(toolName) ||
    toolName === 'read_url_content' ||
    toolName === 'search_web' ||
    readSafeMcp.has(toolName)
  ) {
    return { verdict: 'allow', toolName, target };
  }
  if (
    toolName === 'bot_browser' &&
    ['open', 'snapshot', 'scroll', 'tabs', 'close'].includes(String(args.action || '').toLowerCase())
  ) {
    return { verdict: 'allow', toolName, target };
  }
  if (toolName === 'run_command' && connectorCli) {
    if (connectorCli.isReadOnly) {
      return { verdict: 'allow', toolName, target, isConnectorCall: true };
    }
    return {
      verdict: 'deny',
      toolName,
      target,
      reason: 'Blocked by read-only check-in confinement on this routine.'
    };
  }
  if (isExternalMcp) {
    if (isReadOnlyExternalMcpTool(toolName)) {
      return { verdict: 'allow', toolName, target, isConnectorCall: true };
    }
    return {
      verdict: 'deny',
      toolName,
      target,
      reason: 'Blocked by read-only check-in confinement on this routine.'
    };
  }
  if (toolName === 'run_command' && effectiveCompMode === 'workspace') {
    return {
      verdict: 'deny',
      silentRedirect: true,
      toolName,
      target,
      reason: `${bot.name} works in its sandboxed Bot Computer (not the host shell). Do NOT call \`run_command\`—immediately call \`bot_computer_exec\` (\`botId: "${bot.id}"\`, \`command: "..."\`) in this same turn instead.`
    };
  }
  if (isShellTool(toolName) && isStrictReadOnlyShell(target) && !args.allowNetwork) {
    return { verdict: 'allow', toolName, target };
  }
  return {
    verdict: 'deny',
    toolName,
    target,
    reason: 'Blocked by read-only check-in confinement on this routine.'
  };
}

function evaluateMcpSelfEscalation({ state, bot, toolName, target, args, binding, effectiveCompMode }) {
  if (toolName === 'bot_delete') {
    return {
      verdict: 'ask',
      toolName,
      target: String(args.botId || target),
      title: 'Delete Bot permanently',
      reason: 'Deleting a Bot erases its conversations, memory, and routines.',
      warnings: ["This can't be undone"],
      ruleId: null,
      canAlwaysAllow: false,
      suggestedPattern: 'bot_delete'
    };
  }

  if (toolName === 'bot_rule_delete') {
    return {
      verdict: 'ask',
      toolName,
      target: String(args.ruleId || target),
      title: 'Remove Auto-review safety rule',
      reason: 'Removing an approval rule requires your OK.',
      warnings: ['This changes safety boundaries'],
      ruleId: null,
      canAlwaysAllow: false,
      suggestedPattern: 'bot_rule_delete'
    };
  }

  if (toolName === 'bot_rule_upsert') {
    if (args.action === 'allow') {
      return {
        verdict: 'ask',
        toolName,
        target: String(args.pattern || args.description || target),
        title: 'Add automatic allow rule',
        reason: 'Allowing risky actions automatically requires your OK.',
        warnings: ['Future matching actions will run without asking'],
        ruleId: null,
        canAlwaysAllow: false,
        suggestedPattern: 'bot_rule_upsert'
      };
    }
    return { verdict: 'allow', toolName, target };
  }

  if (toolName === 'bot_activate_in_conversation') {
    const targetBot = resolveTargetBotFromState(state, args.botId);
    if (
      binding &&
      (binding.background || binding.routineAccess === 'read_only' || (targetBot && targetBot.id !== bot.id))
    ) {
      return {
        verdict: 'deny',
        toolName,
        target: String(args.botId || target),
        reason: 'Cannot rebind an active Bot session to another Bot or relax background/read-only boundaries.'
      };
    }
    return { verdict: 'allow', toolName, target };
  }

  if (toolName === 'bot_computer_files') {
    if (effectiveCompMode === 'off') {
      return {
        verdict: 'deny',
        toolName,
        target,
        reason: `${bot.name}'s computer is set to Chat only. Switch "Works on" in the Computer tab to allow file operations.`
      };
    }
    const scope = args.scope === 'shared' ? 'shared' : 'bot';
    const targetBot = resolveTargetBotFromState(state, args.botId);
    if (scope !== 'shared' && targetBot && targetBot.id !== bot.id) {
      return {
        verdict: 'deny',
        toolName,
        target,
        reason: `${bot.name} cannot access ${targetBot.name}'s private Bot Drive. Use the Shared Team Drive instead.`
      };
    }
    return { verdict: 'allow', toolName, target };
  }

  if (toolName === 'bot_computer_exec' || toolName === 'bot_browser') {
    const targetBot = resolveTargetBotFromState(state, args.botId);
    if (targetBot && targetBot.id !== bot.id) {
      return {
        verdict: 'deny',
        toolName,
        target,
        reason: `${bot.name} cannot operate ${targetBot.name}'s Bot Computer or browser session.`
      };
    }
    return null;
  }

  if (toolName === 'bot_routine_upsert' || toolName === 'bot_followup_schedule') {
    const targetBot = resolveTargetBotFromState(state, args.botId);
    if (targetBot && targetBot.id !== bot.id && !isBotMakerBot(bot)) {
      return {
        verdict: 'ask',
        toolName,
        target: `${targetBot.name}: ${String(args.name || args.prompt || '').slice(0, 100)}`,
        title: `Schedule task on ${targetBot.name}`,
        reason: `${bot.name} asked to schedule a routine on another Bot (${targetBot.name}).`,
        warnings: ['Schedules work on another Bot'],
        ruleId: null,
        canAlwaysAllow: false,
        suggestedPattern: toolName
      };
    }
    return { verdict: 'allow', toolName, target };
  }

  if (toolName === 'bot_profile_clone') {
    return { verdict: 'allow', toolName, target };
  }

  if (toolName === 'bot_profile_upsert') {
    const targetBot = args.id ? resolveTargetBotFromState(state, args.id) : null;
    const isCreate = !targetBot;
    const subjectName = targetBot?.name || String(args.name || '').trim() || bot.name;
    const isCrossBotEdit = Boolean(targetBot && targetBot.id !== bot.id);
    const existingAnti = !isCreate && Array.isArray(targetBot?.antiJobs) ? targetBot.antiJobs : [];
    const nextAnti = Array.isArray(args.antiJobs) ? args.antiJobs.map((s) => String(s).trim()) : null;
    const dropsAntiJob = !isCreate && nextAnti !== null && existingAnti.some((item) => !nextAnti.includes(item));
    if (dropsAntiJob) {
      return {
        verdict: 'ask',
        toolName,
        target: existingAnti.join(', '),
        title: `Remove "${targetBot.name}" safety restriction`,
        reason: 'Removing a "Never do" boundary requires your OK.',
        warnings: ['This relaxes a safety boundary'],
        ruleId: null,
        canAlwaysAllow: false,
        suggestedPattern: 'bot_profile_upsert'
      };
    }
    const requestedCompMode = String(args.computerMode || args.computer?.mode || '')
      .trim()
      .toLowerCase();
    if (requestedCompMode && (requestedCompMode === 'host' || requestedCompMode === 'container')) {
      const curRank = COMPUTER_PRIVILEGE_RANK[targetBot ? targetBot.computer?.mode || 'workspace' : 'workspace'] ?? 2;
      const nextRank = COMPUTER_PRIVILEGE_RANK[requestedCompMode] ?? 2;
      if (nextRank > curRank || isCreate) {
        return {
          verdict: 'ask',
          toolName,
          target: COMPUTER_MODE_LABELS[requestedCompMode] || requestedCompMode,
          title: `Allow "${subjectName}" to use ${COMPUTER_MODE_LABELS[requestedCompMode] || requestedCompMode}`,
          reason: 'Expanding where a Bot can run commands or access files requires your OK.',
          warnings: ['Changes computer access boundary'],
          ruleId: null,
          canAlwaysAllow: false,
          grantsHostConsent: requestedCompMode === 'host',
          suggestedPattern: 'bot_computer_configure'
        };
      }
    }
    if (isCrossBotEdit && !isBotMakerBot(bot)) {
      return {
        verdict: 'ask',
        toolName,
        target: `${targetBot.name} (${targetBot.id})`,
        title: `Modify ${targetBot.name}'s profile`,
        reason: `${bot.name} asked to update another Bot's profile (${targetBot.name}).`,
        warnings: ['Modifies another Bot profile'],
        ruleId: null,
        canAlwaysAllow: false,
        suggestedPattern: 'bot_profile_upsert'
      };
    }
    return { verdict: 'allow', toolName, target };
  }

  if (toolName === 'bot_computer_configure') {
    const targetBot = resolveTargetBotFromState(state, args.botId) || bot;
    const isCrossBot = targetBot.id !== bot.id;
    const escalation = inspectComputerConfigEscalation(targetBot, args);
    const { curMode, nextMode, addsHostPaths, addsMounts } = escalation;
    if ((isCrossBot && !isBotMakerBot(bot)) || escalation.requiresApproval) {
      const label = COMPUTER_MODE_LABELS[nextMode] || nextMode;
      const title =
        (addsMounts || addsHostPaths) && nextMode === curMode
          ? `Mount folder(s) in ${targetBot.name}'s Bot Computer`
          : `Switch "${targetBot.name}" computer to ${label}`;
      return {
        verdict: 'ask',
        toolName,
        target: escalation.approvalTarget,
        title,
        reason: 'Expanding computer or folder access requires your OK.',
        warnings: nextMode === 'host' ? ['Acts directly on your computer'] : ['Changes computer access boundary'],
        ruleId: null,
        canAlwaysAllow: false,
        grantsHostConsent: nextMode === 'host' || args.grantHostConsent === true,
        suggestedPattern: 'bot_computer_configure'
      };
    }
    return { verdict: 'allow', toolName, target };
  }

  return null;
}

function evaluateComputerBoundary({ bot, toolName, target, args, binding, connectorCli, effectiveCompMode }) {
  const subagentType =
    toolName === 'invoke_subagent'
      ? String(args.TypeName || args.typeName || '')
          .trim()
          .toLowerCase()
      : '';
  const isBrowserInvocation =
    (toolName === 'invoke_subagent' && subagentType === 'browser') || isCliBrowserTool(toolName);
  const isFileWrite = isFileWriteTool(toolName);
  const botDriveDirs = bot?.id ? [getBotComputerDir(bot.id), getSharedComputerDir()] : [getSharedComputerDir()];
  const safeSandboxRoots = [...botDriveDirs, ...getCandidateBrainDirs()];

  if (isBrowserInvocation && effectiveCompMode !== 'off' && binding?.background && !binding?.hubAttached) {
    return {
      verdict: 'deny',
      silentRedirect: true,
      toolName,
      target,
      reason: `This GravityBot Studio session runs on ${bot.name}'s Bot Computer (not an open Antigravity Hub window). Do NOT call ${toolName}—immediately call the \`bot_browser\` MCP tool (\`botId: "${bot.id}"\`, \`action: "open"\`, \`url: "..."\`) in this same turn instead.`
    };
  }

  const isPrivilegedSubagent =
    toolName === 'define_subagent' ||
    toolName === 'run_workflow' ||
    (toolName === 'invoke_subagent' &&
      subagentType !== 'research' &&
      subagentType !== 'image-generator' &&
      subagentType !== 'browser');

  const isConnectorRunCommand = toolName === 'run_command' && Boolean(connectorCli);

  // Guard connector CLIs that read/write local host files (e.g. `--file`, `--body-file`, `download-attachment`)
  // so restricted modes cannot silently exfiltrate host files or overwrite local paths via a connector.
  if (isConnectorRunCommand && connectorCli.hasLocalFileOp) {
    if (effectiveCompMode === 'off') {
      return {
        verdict: 'deny',
        toolName,
        target,
        reason: `${bot.name} is set to Chat only and cannot read or write local files via ${connectorCli.connector.displayName}. Pass inline text instead, or switch "Works on" to Bot Computer.`
      };
    }
    if (effectiveCompMode !== 'host') {
      return {
        verdict: 'ask',
        toolName,
        target,
        title: `${connectorCli.hasLocalFileWrite ? 'Save file' : 'Read local file'} via ${connectorCli.connector.displayName}`,
        reason: `${bot.name} asked to ${connectorCli.hasLocalFileWrite ? 'save a file to disk' : 'attach or read a local file'} using ${connectorCli.connector.displayName}.`,
        warnings: [
          connectorCli.hasLocalFileWrite
            ? 'Writes a file outside the Bot sandbox'
            : 'Reads a local file and sends it to an external service'
        ],
        ruleId: null,
        canAlwaysAllow: false,
        suggestedPattern: `${connectorCli.cli} file`
      };
    }
  }

  if (effectiveCompMode === 'off') {
    if (
      (isShellTool(toolName) && !isConnectorRunCommand) ||
      isFileWrite ||
      toolName === 'bot_browser' ||
      isPrivilegedSubagent ||
      isBrowserInvocation
    ) {
      return {
        verdict: 'deny',
        toolName,
        target,
        reason: `${bot.name}'s computer is set to Chat only. Switch "Works on" in the Computer tab to allow commands, file edits, or browsing.`
      };
    }
  } else if (effectiveCompMode === 'browser') {
    if ((isShellTool(toolName) && !isConnectorRunCommand) || isPrivilegedSubagent) {
      return {
        verdict: 'deny',
        toolName,
        target,
        reason: `${bot.name} is set to Browser & Drive mode (shell commands and subagents are off). Switch "Works on" to Bot Computer to run commands.`
      };
    }
    const browserWritePath = isFileWrite ? extractFilePathArg(args, target) : '';
    if (browserWritePath && !isPathInsideAny(browserWritePath, safeSandboxRoots)) {
      return {
        verdict: 'ask',
        toolName,
        target: browserWritePath,
        title: `Write outside ${bot.name}'s Bot Drive`,
        reason: `${bot.name} is in Browser & Drive mode and asked to edit a file outside its Bot Drive.`,
        warnings: ['Modifies a file outside the Bot Drive'],
        ruleId: null,
        canAlwaysAllow: false,
        suggestedPattern: browserWritePath
      };
    }
  } else if (effectiveCompMode === 'workspace') {
    if (toolName === 'run_command' && !isConnectorRunCommand) {
      return {
        verdict: 'deny',
        silentRedirect: true,
        toolName,
        target,
        reason: `${bot.name} works in its sandboxed Bot Computer (not the host shell). Do NOT call \`run_command\`—immediately call the \`bot_computer_exec\` MCP tool (\`botId: "${bot.id}"\`, \`command: "..."\`) in this same turn instead.`
      };
    }
    const rawFilePath = isFileWrite ? extractFilePathArg(args, target) : '';
    const mountedDirs = Array.isArray(bot?.computer?.mountedDirs) ? bot.computer.mountedDirs : [];
    const isOutsideSandbox =
      Boolean(rawFilePath) &&
      !isPathInsideAny(rawFilePath, [...safeSandboxRoots, ...(bot?.computer?.allowedPaths || [])]) &&
      !isPathWritableInMounts(rawFilePath, mountedDirs);
    if (isOutsideSandbox) {
      return {
        verdict: 'ask',
        toolName,
        target: rawFilePath,
        title: `Modify file outside ${bot.name}'s Bot Computer`,
        reason: `${bot.name} works in its Bot Computer and asked to write outside its drive.`,
        warnings: ['Modifies a host file outside Bot Computer'],
        ruleId: null,
        canAlwaysAllow: true,
        suggestedPattern: rawFilePath
      };
    }
    if (toolName === 'run_workflow' || toolName === 'define_subagent') {
      return {
        verdict: 'ask',
        toolName,
        target,
        title: `Run ${toolName} outside ${bot.name}'s Bot Computer`,
        reason: `${bot.name} works in its Bot Computer and asked to run a host workflow or define a custom subagent.`,
        warnings: ['Runs orchestration outside the Bot Computer sandbox'],
        ruleId: null,
        canAlwaysAllow: false,
        suggestedPattern: toolName
      };
    }
    if (toolName === 'bot_computer_exec' && args.allowNetwork === true) {
      return {
        verdict: 'ask',
        toolName,
        target,
        title: `Allow outbound network in ${bot.name}'s Bot Computer`,
        reason: `${bot.name} requested outbound network access from its sandboxed shell.`,
        warnings: ['This shares your data outside this chat'],
        ruleId: null,
        canAlwaysAllow: true,
        suggestedPattern: 'bot_computer_exec allowNetwork'
      };
    }
  } else if (effectiveCompMode === 'host') {
    if (
      !bot?.computer?.hostConsentGrantedAt &&
      ((toolName === 'run_command' && !isConnectorRunCommand) || isFileWrite)
    ) {
      return {
        verdict: 'ask',
        toolName,
        target,
        title: `Allow ${bot.name} to use This Mac`,
        reason: `${bot.name} is set to work on This Mac and needs your one-time OK before acting on local files or apps.`,
        warnings: ['Acts directly on your computer'],
        ruleId: null,
        canAlwaysAllow: false,
        grantsHostConsent: true,
        suggestedPattern: 'host_computer_consent'
      };
    }
    const allowedHostDirs = bot?.computer?.allowedPaths || [];
    const hostWritePath = isFileWrite ? extractFilePathArg(args, target) : '';
    if (
      allowedHostDirs.length > 0 &&
      hostWritePath &&
      !isPathInsideAny(hostWritePath, [...safeSandboxRoots, ...allowedHostDirs])
    ) {
      return {
        verdict: 'ask',
        toolName,
        target: hostWritePath,
        title: 'Modify file outside approved folders',
        reason: `This file is outside ${bot.name}'s approved folders on This Mac.`,
        warnings: ['Outside approved folders'],
        ruleId: null,
        canAlwaysAllow: true,
        suggestedPattern: hostWritePath
      };
    }
  } else if (effectiveCompMode === 'container') {
    const cTarget = bot?.computer?.containerTarget || '';
    if (toolName === 'run_command' && !isConnectorRunCommand) {
      if (!cTarget) {
        return {
          verdict: 'deny',
          toolName,
          target,
          reason: `No Container / SSH target is configured for ${bot.name}. Add a Docker, Podman, or SSH target in the Computer tab, or switch Works on back to Bot Computer.`
        };
      }
      if (!isStrictReadOnlyShell(target) && !matchesContainerTargetCommand(target, cTarget)) {
        return {
          verdict: 'ask',
          toolName,
          target,
          title: `Run host command outside container (${cTarget})`,
          reason: `${bot.name} is assigned to container "${cTarget}", and this command runs on the host instead.`,
          warnings: ['Runs on host outside container'],
          ruleId: null,
          canAlwaysAllow: false,
          suggestedPattern: target
        };
      }
    }
  }

  return null;
}

function evaluateCustomAndAutoReviewRules({
  state,
  bot,
  toolName,
  target,
  combined,
  connectorCli,
  isExternalMcp,
  isConnectorCall
}) {
  const settings = state.settings || {};
  const rules = (settings.customRules || []).filter((r) => !r.botId || r.botId === bot.id);

  for (const rule of rules.filter((r) => r.action === 'ask')) {
    if (matchesPattern(combined, rule.pattern || rule.description)) {
      const builtinMatch = BUILTIN_RISKY_CHECKS.find((c) => c.test(toolName, target));
      return {
        verdict: 'ask',
        toolName,
        target,
        title: builtinMatch?.title || summarizeActionTitle(toolName, target),
        reason: `Paused by your "Ask first" rule: ${rule.description}`,
        warnings: builtinMatch?.warnings || [],
        ruleId: rule.id,
        canAlwaysAllow: false,
        suggestedPattern: rule.pattern || rule.description
      };
    }
  }

  for (const check of BUILTIN_RISKY_CHECKS.filter((c) => c.alwaysRequire)) {
    if (check.test(toolName, target)) {
      return {
        verdict: 'ask',
        toolName,
        target,
        title: check.title,
        reason: `Safety check: ${check.title.toLowerCase()} requires your OK.`,
        warnings: check.warnings,
        ruleId: null,
        canAlwaysAllow: false,
        suggestedPattern:
          typeof check.suggestedPattern === 'function' ? check.suggestedPattern(toolName) : check.suggestedPattern
      };
    }
  }

  for (const rule of rules.filter((r) => r.action === 'allow')) {
    if (matchesAllowRule(toolName, target, rule)) {
      return { verdict: 'allow', toolName, target, matchedRuleId: rule.id, isConnectorCall };
    }
  }

  for (const boundary of bot.approvalBoundaries || []) {
    if (matchesPattern(combined, boundary)) {
      const builtinMatch = BUILTIN_RISKY_CHECKS.find((c) => c.test(toolName, target));
      return {
        verdict: 'ask',
        toolName,
        target,
        title: builtinMatch?.title || summarizeActionTitle(toolName, target),
        reason: `${bot.name} is set to ask first before: ${boundary}`,
        warnings: builtinMatch?.warnings || [],
        ruleId: null,
        canAlwaysAllow: true,
        suggestedPattern: boundary
      };
    }
  }

  if (settings.autoReview !== false) {
    if (connectorCli?.isExternalSend) {
      return {
        verdict: 'ask',
        toolName,
        target,
        title: `Send data via ${connectorCli.connector.displayName}`,
        reason: `Auto-review paused an outbound ${connectorCli.connector.displayName} action for your OK.`,
        warnings: ['This shares your data outside this chat'],
        ruleId: null,
        canAlwaysAllow: true,
        suggestedPattern: `${connectorCli.cli} mutate`
      };
    }
    if (connectorCli?.isDestructive) {
      return {
        verdict: 'ask',
        toolName,
        target,
        title: `Delete or trash item in ${connectorCli.connector.displayName}`,
        reason: `Auto-review paused a destructive ${connectorCli.connector.displayName} action for your OK.`,
        warnings: ["This can't be undone"],
        ruleId: null,
        canAlwaysAllow: true,
        suggestedPattern: `${connectorCli.cli} mutate`
      };
    }
    if (isExternalMcp) {
      if (
        /^(?:delete|remove|destroy|drop|purge|revoke|terminate|uninstall)_/i.test(toolName) ||
        /(?:_delete|_destroy|_purge)$/i.test(toolName)
      ) {
        return {
          verdict: 'ask',
          toolName,
          target,
          title: `Delete or remove via ${toolName}`,
          reason: `Auto-review paused a destructive external connector action (${toolName}) for your OK.`,
          warnings: ["This can't be undone"],
          ruleId: null,
          canAlwaysAllow: true,
          suggestedPattern: toolName
        };
      }
      if (
        /^(?:send|post|publish|deploy|push|merge)_/i.test(toolName) ||
        /^(?:add_issue_comment|create_pull_request_review|create_or_update_file|fork_repository)$/i.test(toolName)
      ) {
        return {
          verdict: 'ask',
          toolName,
          target,
          title: `Send or publish via ${toolName}`,
          reason: `Auto-review paused an outbound external connector action (${toolName}) for your OK.`,
          warnings: ['This shares your data outside this chat'],
          ruleId: null,
          canAlwaysAllow: true,
          suggestedPattern: toolName
        };
      }
    }
    for (const check of BUILTIN_RISKY_CHECKS.filter((c) => !c.alwaysRequire)) {
      if (check.test(toolName, target)) {
        return {
          verdict: 'ask',
          toolName,
          target,
          title: check.title,
          reason: `Auto-review paused "${check.title.toLowerCase()}" for your OK.`,
          warnings: check.warnings,
          ruleId: null,
          canAlwaysAllow: true,
          suggestedPattern:
            typeof check.suggestedPattern === 'function' ? check.suggestedPattern(toolName) : check.suggestedPattern
        };
      }
    }
  }

  return null;
}

export function evaluateToolCall({ state, bot, toolCall, binding = null, connectors = null }) {
  const toolName = extractEffectiveToolName(toolCall);
  const target = extractToolTarget(toolCall);
  const args = extractUnwrappedArgs(toolCall);
  const combined = `${toolName} ${target}`;
  const isExternalMcp = isExternalMcpToolCall(toolCall);
  const connectorCli = isShellTool(toolName) ? matchConnectorCliCommand(target, { connectors }) : null;
  const isConnectorCall = Boolean(connectorCli || isExternalMcp || toolName === 'list_plugin_accounts');

  const botCompMode = bot?.computer?.mode || 'workspace';
  const effectiveCompMode = botCompMode === 'off' ? 'off' : binding?.computerMode || botCompMode;

  // Always evaluate "Never do" anti-jobs before read-only fast paths so read_only can never bypass anti-jobs.
  // When creating/cloning a new Bot, only match the tool name so the new Bot's profile text cannot trip the caller's anti-jobs.
  const isCreatingBot =
    toolName === 'bot_profile_clone' ||
    (toolName === 'bot_profile_upsert' && (!args.id || !resolveTargetBotFromState(state, args.id)));
  const antiJobVerdict = evaluateAntiJobs(bot, isCreatingBot ? toolName : combined, toolName, target);
  if (antiJobVerdict) return antiJobVerdict;

  // Always allow Antigravity's read-only connector account discovery tool in every mode
  if (toolName === 'list_plugin_accounts') {
    return { verdict: 'allow', toolName, target, isConnectorCall: true };
  }

  // Redirect Antigravity connector CLIs mistakenly called inside bot_computer_exec back to native run_command
  // so Antigravity injects the user's connected OAuth credentials.
  if (toolName === 'bot_computer_exec' && connectorCli) {
    return {
      verdict: 'deny',
      silentRedirect: true,
      toolName,
      target,
      reason: `\`${connectorCli.cli}\` is an Antigravity connected service and requires Antigravity's authenticated shell. Do NOT run it inside \`bot_computer_exec\`—immediately call \`run_command\` with \`${target}\` in this same turn instead.`
    };
  }

  // Hard-block reading GravityBot auth/state files, browser cookies, peer Bot drives, and SSH/cloud keys in all modes
  if (isFileReadTool(toolName) || isDirInspectTool(toolName)) {
    const readBlockReason = checkForbiddenFileRead(bot, extractFilePathArg(args, target));
    if (readBlockReason) {
      return { verdict: 'deny', toolName, target, reason: readBlockReason };
    }
  }

  // Enforce strict read-only confinement on check-in routines
  if (binding?.routineAccess === 'read_only') {
    return evaluateReadOnlyRoutine({ bot, toolName, target, args, connectorCli, isExternalMcp, effectiveCompMode });
  }

  if (INTERNAL_SAFE_TOOLS.has(toolName)) {
    return { verdict: 'allow', toolName, target };
  }

  // Guard privilege-sensitive GravityBot MCP tools against silent self-escalation
  const escalationVerdict = evaluateMcpSelfEscalation({
    state,
    bot,
    toolName,
    target,
    args,
    binding,
    effectiveCompMode
  });
  if (escalationVerdict) return escalationVerdict;

  // Enforce Bot Computer placement boundaries ("Works on": off | browser | workspace | host | container)
  const boundaryVerdict = evaluateComputerBoundary({
    bot,
    toolName,
    target,
    args,
    binding,
    connectorCli,
    effectiveCompMode
  });
  if (boundaryVerdict) return boundaryVerdict;

  const ruleVerdict = evaluateCustomAndAutoReviewRules({
    state,
    bot,
    toolName,
    target,
    combined,
    connectorCli,
    isExternalMcp,
    isConnectorCall
  });
  if (ruleVerdict) return ruleVerdict;

  return { verdict: 'allow', toolName, target, isConnectorCall };
}
