// Pure Auto-Review risk evaluation policy for GravityBot tool calls.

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
  'bot_routine_upsert',
  'bot_routine_toggle',
  'bot_routine_delete',
  'bot_followup_schedule',
  'bot_delegate_task',
  'bot_ask_question',
  'bot_send_message',
  'bot_activate_in_conversation',
  'group_post_message',
  'bot_approval_list'
]);

const READ_ONLY_SHELL_RE = /^\s*(ls|cat|head|tail|wc|pwd|which|echo|grep|rg|git\s+(status|log|diff|show|branch))\b/i;

const BUILTIN_RISKY_CHECKS = [
  {
    id: 'builtin-rm-rf',
    test: (tool, target) =>
      tool === 'run_command' &&
      (/\brm\s+-[a-zA-Z]*[rf][a-zA-Z]*\b|\brmdir\b|\bfind\b[^\n]*\s-delete\b|\bshutil\.rmtree\b|\brmSync\s*\(/i.test(target)),
    title: 'Delete files permanently',
    warnings: ["This can't be undone"],
    suggestedPattern: 'rm -rf',
    alwaysRequire: true
  },
  {
    id: 'builtin-git-force-push',
    test: (tool, target) =>
      tool === 'run_command' &&
      /\bgit\s+push\b.*(--force(?:-with-lease)?|-f\b|\s\+[a-zA-Z0-9_./-]+)/i.test(target),
    title: 'Force-push git history',
    warnings: ["This can't be undone", 'This shares your data outside this chat'],
    suggestedPattern: 'git push --force',
    alwaysRequire: true
  },
  {
    id: 'builtin-git-push',
    test: (tool, target) => tool === 'run_command' && /\bgit\s+push\b/i.test(target),
    title: 'Push commits to remote repository',
    warnings: ['This shares your data outside this chat'],
    suggestedPattern: 'git push'
  },
  {
    id: 'builtin-git-reset',
    test: (tool, target) => tool === 'run_command' && /\bgit\s+(reset\s+--hard|clean\s+-[a-zA-Z]*f)/i.test(target),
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
      tool === 'run_command' &&
      !READ_ONLY_SHELL_RE.test(target) &&
      /\b(npm\s+publish|pnpm\s+publish|yarn\s+publish|docker\s+push|terraform\s+apply|kubectl\s+(apply|delete)|helm\s+(install|upgrade|uninstall)|(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?deploy|(?:vercel|netlify|fly|wrangler|firebase)\s+deploy|\bdeploy\b)/i.test(
        target
      ),
    title: 'Publish or deploy changes',
    warnings: ["This can't be undone", 'This shares your data outside this chat'],
    suggestedPattern: 'deploy'
  },
  {
    id: 'builtin-secrets',
    test: (tool, target) =>
      ['write_file', 'edit_file', 'run_command'].includes(tool) &&
      /(?:^|[\s/])(\.env(?:\.|$)|id_rsa|id_ed25519|credentials\.json|\.ssh\/)/i.test(target),
    title: 'Modify security or credential file',
    warnings: ['This changes sign-in or security settings'],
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
      (tool === 'run_command' && /\bcurl\b[^\n]*(-X\s*(POST|PUT|PATCH|DELETE)|--data|-d\s)/i.test(target)),
    title: 'Send data to an external service',
    warnings: ['This shares your data outside this chat'],
    suggestedPattern: (tool) => (tool === 'run_command' ? 'curl -X POST' : tool)
  }
];

export function extractToolTarget(toolCall = {}) {
  const args = toolCall.args || toolCall.arguments || {};
  const toolName = String(toolCall.name || '');
  if (toolName === 'call_mcp_tool') {
    const subTool = args.ToolName || args.toolName || '';
    const subArgs = args.Arguments ? JSON.stringify(args.Arguments) : '';
    return `${subTool} ${subArgs}`.trim();
  }
  const primary =
    args.CommandLine ||
    args.command ||
    args.Path ||
    args.path ||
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
    const args = toolCall.args || toolCall.arguments || {};
    return String(args.ToolName || args.toolName || name);
  }
  return name.replace(/^mcp_[^_]+_/, '');
}

export function matchesPattern(text, pattern) {
  const pat = String(pattern || '').trim().toLowerCase();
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

  const stopWords = new Set(['a', 'an', 'the', 'to', 'of', 'in', 'on', 'for', 'my', 'any', 'or', 'and', 'never', 'always', 'ask', 'before']);
  const tokens = pat
    .replace(/[^a-z0-9._-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stopWords.has(w));
  return tokens.length >= 2 && tokens.every((tok) => hay.includes(tok));
}

function summarizeActionTitle(toolName, target) {
  if (toolName === 'run_command') {
    const cmd = target.trim().split(/\r?\n/)[0].slice(0, 64);
    return `Run command: ${cmd}`;
  }
  if (toolName === 'write_file' || toolName === 'edit_file') {
    const base = target.split('/').pop() || target;
    return `${toolName === 'write_file' ? 'Write' : 'Edit'} ${base}`;
  }
  return `Use ${toolName}`;
}

function extractUnwrappedArgs(toolCall = {}) {
  const raw = toolCall.args || toolCall.arguments || {};
  if (String(toolCall.name || '') === 'call_mcp_tool' && raw.Arguments && typeof raw.Arguments === 'object') {
    return raw.Arguments;
  }
  return raw;
}

export function evaluateToolCall({ state, bot, toolCall, binding = null }) {
  const toolName = extractEffectiveToolName(toolCall);
  const target = extractToolTarget(toolCall);
  const args = extractUnwrappedArgs(toolCall);
  const combined = `${toolName} ${target}`;

  // Enforce strict read-only confinement on check-in routines
  if (binding?.routineAccess === 'read_only') {
    const readSafeMcp = new Set(['bot_roster_list', 'bot_memory_search', 'bot_approval_list']);
    if (toolName === 'read_file' || toolName === 'search_web' || readSafeMcp.has(toolName)) {
      return { verdict: 'allow', toolName, target };
    }
    if (toolName === 'run_command' && READ_ONLY_SHELL_RE.test(target)) {
      return { verdict: 'allow', toolName, target };
    }
    return {
      verdict: 'deny',
      toolName,
      target,
      reason: 'Blocked by read-only check-in confinement on this routine.'
    };
  }

  if (INTERNAL_SAFE_TOOLS.has(toolName)) {
    return { verdict: 'allow', toolName, target };
  }

  // Guard privilege-sensitive GravityBot MCP tools against silent self-escalation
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

  if (toolName === 'bot_profile_upsert') {
    const existingAnti = Array.isArray(bot?.antiJobs) ? bot.antiJobs : [];
    const nextAnti = Array.isArray(args.antiJobs) ? args.antiJobs.map((s) => String(s).trim()) : null;
    const dropsAntiJob = nextAnti !== null && existingAnti.some((item) => !nextAnti.includes(item));
    if (dropsAntiJob) {
      return {
        verdict: 'ask',
        toolName,
        target: existingAnti.join(', '),
        title: `Remove "${bot.name}" safety restriction`,
        reason: 'Removing a "Never do" boundary requires your OK.',
        warnings: ['This relaxes a safety boundary'],
        ruleId: null,
        canAlwaysAllow: false,
        suggestedPattern: 'bot_profile_upsert'
      };
    }
    return { verdict: 'allow', toolName, target };
  }

  for (const antiJob of bot.antiJobs || []) {
    const paren = /\(([^)]+)\)/.exec(antiJob);
    if (paren) {
      const tokens = paren[1].split(/[,;]/).map((s) => s.trim()).filter(Boolean);
      if (tokens.some((tok) => matchesPattern(combined, tok))) {
        return { verdict: 'deny', toolName, target, reason: `Blocked by ${bot.name}'s "Never do" rule: ${antiJob}` };
      }
    } else if (matchesPattern(combined, antiJob)) {
      return { verdict: 'deny', toolName, target, reason: `Blocked by ${bot.name}'s "Never do" rule: ${antiJob}` };
    }
  }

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
        suggestedPattern: typeof check.suggestedPattern === 'function' ? check.suggestedPattern(toolName) : check.suggestedPattern
      };
    }
  }

  for (const rule of rules.filter((r) => r.action === 'allow')) {
    if (matchesPattern(combined, rule.pattern || rule.description)) {
      return { verdict: 'allow', toolName, target, matchedRuleId: rule.id };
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
          suggestedPattern: typeof check.suggestedPattern === 'function' ? check.suggestedPattern(toolName) : check.suggestedPattern
        };
      }
    }
  }

  return { verdict: 'allow', toolName, target };
}
