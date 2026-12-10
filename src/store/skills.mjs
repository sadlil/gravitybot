// User-taught reusable skills persisted as SKILL.md files on disk.

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getSkillsDir } from '../core/paths.mjs';
import { humanizeSlug, slugify, toStringList } from '../core/utils.mjs';
import { loadState, mutateState } from './persistence.mjs';
import { findBot } from './bots.mjs';

export function parseSkillFrontmatter(markdown) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(String(markdown || ''));
  if (!match) return { name: '', description: '', body: String(markdown || '') };
  const yamlBlock = match[1];
  const body = match[2];
  const nameMatch = /^name:\s*(.+)$/m.exec(yamlBlock);
  const descMatch = /^description:\s*(?:[>|]-?\s*\n((?:[ \t]+.+\n?)+)|(.+))$/m.exec(yamlBlock);
  const name = nameMatch ? nameMatch[1].trim().replace(/^["']|["']$/g, '') : '';
  const rawDesc = descMatch ? descMatch[1] || descMatch[2] || '' : '';
  const description = rawDesc
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join(' ')
    .replace(/^["']|["']$/g, '');
  return { name, description, body };
}

export function listSkillsOnDisk(state = null) {
  const skillsDir = getSkillsDir();
  const st = state || loadState();
  let entries = [];
  try {
    entries = readdirSync(skillsDir, { withFileTypes: true }).filter((d) => d.isDirectory());
  } catch {
    return [];
  }
  return entries
    .map((dir) => {
      const slug = dir.name;
      const skillPath = join(skillsDir, slug, 'SKILL.md');
      if (!existsSync(skillPath)) return null;
      const content = readFileSync(skillPath, 'utf-8');
      const parsed = parseSkillFrontmatter(content);
      const headingMatch = /^#\s+(.+)$/m.exec(parsed.body || '');
      return {
        slug,
        name: parsed.name || slug,
        title: headingMatch ? headingMatch[1].trim() : humanizeSlug(parsed.name || slug),
        description: parsed.description || 'User-taught skill.',
        content,
        path: skillPath,
        updatedAt: new Date(statSync(skillPath).mtimeMs).toISOString(),
        assignedBots: st.bots.filter((b) => (b.skills || []).includes(slug)).map((b) => b.id)
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.title.localeCompare(b.title));
}

export function saveSkillToDisk({
  slug,
  name,
  description,
  whenToUse,
  inputs,
  steps,
  validation,
  output,
  approvalBoundaries,
  rawMarkdown,
  assignToBotIds = []
} = {}) {
  const skillSlug = slugify(slug || name || 'saved-skill');
  const skillDir = join(getSkillsDir(), skillSlug);
  mkdirSync(skillDir, { recursive: true });
  const skillPath = join(skillDir, 'SKILL.md');

  let finalMarkdown = rawMarkdown ? String(rawMarkdown).trim() + '\n' : '';
  if (!finalMarkdown) {
    const descText = String(description || whenToUse || `Repeatable workflow: ${name || skillSlug}.`)
      .replace(/\r?\n/g, ' ')
      .trim();
    const stepList = toStringList(steps);
    const stepLines = stepList.length
      ? stepList.map((s, i) => `${i + 1}. ${s.replace(/^\d+[.)]\s*/, '')}`).join('\n')
      : '1. Confirm what is needed.\n2. Complete the work.\n3. Report back clearly.';
    const boundaries = toStringList(approvalBoundaries);
    const boundaryLines = boundaries.length
      ? boundaries.map((b) => `- ${b}`).join('\n')
      : '- Ask before deleting, publishing, spending money, or messaging externally.';
    finalMarkdown = [
      '---',
      `name: ${skillSlug}`,
      'description: >-',
      `  ${descText}`,
      '---',
      '',
      `# ${name || humanizeSlug(skillSlug)}`,
      '',
      '## When to use',
      String(whenToUse || descText),
      '',
      '## Required inputs',
      String(inputs || '- Context from the current conversation and workspace.'),
      '',
      '## Steps',
      stepLines,
      '',
      '## Validation & output',
      String(validation || output || '- Verify results against primary sources and reply concisely.'),
      '',
      '## Requires approval',
      boundaryLines,
      ''
    ].join('\n');
  }
  writeFileSync(skillPath, finalMarkdown, 'utf-8');

  const ids = toStringList(assignToBotIds);
  if (ids.length) {
    mutateState((state) => {
      for (const botId of ids) {
        const bot = findBot(state, botId);
        if (bot) bot.skills = Array.from(new Set([...(bot.skills || []), skillSlug]));
      }
    });
  }
  return listSkillsOnDisk().find((s) => s.slug === skillSlug);
}
