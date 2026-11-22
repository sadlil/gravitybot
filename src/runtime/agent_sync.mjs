// Compiles each user-created Bot into a GravityBot Antigravity agent profile (`agents/<bot-id>.md`).

import { readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getAgentsDir } from '../core/paths.mjs';
import { loadState } from '../store/persistence.mjs';

export function renderAgentMarkdown(bot, sharedMemory = [], allBots = [], extra = {}) {
  const label = bot.label || bot.role || 'AI teammate';
  const safeDesc = `${bot.name} (${label}): GravityBot persistent AI teammate.`
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, ' ');

  const section = extra.section || null;
  const everyBotRules = String(extra.everyBotRules || '').trim();
  const peers = (allBots || []).filter((b) => b.id !== bot.id && !b.hidden);
  const peerLines = peers.length
    ? peers.map((p) => `- **${p.name}** (\`${p.id}\`)${p.label ? `: ${p.label}` : ''}`).join('\n')
    : '- None yet.';

  const antiJobLines = (bot.antiJobs || []).length
    ? bot.antiJobs.map((aj) => `- **NEVER**: ${aj}`).join('\n')
    : '- Follow workspace safety guidelines.';

  const boundaryLines = (bot.approvalBoundaries || []).length
    ? bot.approvalBoundaries.map((ab) => `- **ASK FIRST**: \`${ab}\``).join('\n')
    : '- Ask before destructive, external, or irreversible actions.';

  const memoryLines = (bot.memories || []).filter((m) => m.enabled !== false && m.reviewState !== 'unreviewed').length
    ? [...bot.memories]
        .filter((m) => m.enabled !== false && m.reviewState !== 'unreviewed')
        .sort((a, b) => Number(b.pinned) - Number(a.pinned))
        .slice(0, 25)
        .map((m) => `- [${m.category}${m.pinned ? ', pinned' : ''}] ${m.content}`)
        .join('\n')
    : '- Nothing saved yet.';

  const sharedLines = (sharedMemory || []).length
    ? sharedMemory.slice(0, 20).map((sm) => `- ${sm.content}`).join('\n')
    : '- None yet.';

  const blocks = [
    '---',
    `name: ${bot.id}`,
    `description: "${safeDesc}"`,
    'mainAgent: true',
    'subagent: true',
    'commandExecutionPolicy: auto',
    '---',
    '',
    `# ${bot.name}${bot.label ? ` — ${bot.label}` : ''}`,
    '',
    bot.instructions ||
      `You are ${bot.name}, a persistent AI teammate in GravityBot. Learn your role from the user in conversation and keep your profile updated via \`bot_profile_upsert\` (\`id: "${bot.id}"\`).`,
    ''
  ];

  if (section) {
    blocks.push(`## Section: ${section.name}`);
    if (section.instructions) blocks.push(section.instructions);
    blocks.push('');
  }

  if (everyBotRules) {
    blocks.push('## Global rules for every Bot', everyBotRules, '');
  }

  blocks.push(
    '## Teammates',
    peerLines,
    '',
    '## Boundaries',
    '### Never do',
    antiJobLines,
    '',
    '### Ask first',
    boundaryLines,
    '',
    '## Memory',
    '### Private',
    memoryLines,
    '',
    '### Shared across GravityBot',
    sharedLines,
    '',
    '## Working style',
    `- Speak directly and concisely in plain words as **${bot.name}** without exposing internal MCP tool names.`,
    '- Take tool steps directly rather than asking twice in prose before GravityBot Auto-Review approval cards.',
    `- Keep your own setup current via GravityBot MCP tools: \`bot_profile_upsert\` (\`id: "${bot.id}"\`), \`bot_section_upsert\`, \`bot_memory_add\`, \`bot_rule_upsert\`, \`bot_routine_upsert\`, \`bot_skill_save\`, and \`bot_send_message\`.`,
    ''
  );

  return blocks.join('\n');
}

export function syncAllBotAgents(state = loadState()) {
  const agentsDir = getAgentsDir();
  const activeFiles = new Set();

  for (const bot of state.bots || []) {
    const filename = `${bot.id}.md`;
    activeFiles.add(filename);
    const section = bot.sectionId ? (state.sections || []).find((s) => s.id === bot.sectionId) || null : null;
    writeFileSync(
      join(agentsDir, filename),
      renderAgentMarkdown(bot, state.sharedMemory, state.bots, {
        section,
        everyBotRules: state.settings?.everyBotRules || ''
      }),
      'utf-8'
    );
  }

  try {
    for (const entry of readdirSync(agentsDir)) {
      if (entry.startsWith('bot-') && entry.endsWith('.md') && !activeFiles.has(entry)) {
        rmSync(join(agentsDir, entry), { force: true });
      }
    }
  } catch {
    // ignore cleanup issues
  }

  return [...activeFiles];
}
