// Portable Team/Section Markdown packages (.md) and reversible conversational config receipts.

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MAX_RECEIPTS } from '../core/constants.mjs';
import { getSkillsDir } from '../core/paths.mjs';
import { nowIso, shortId, slugify } from '../core/utils.mjs';
import { deleteBot, findBot, findSection, upsertBot, upsertGroup, upsertSection } from './bots.mjs';
import { normalizeBotComputer } from './computer.mjs';
import { deleteBotMemory, deleteCustomRule } from './memory.mjs';
import { pushMessage } from './messages.mjs';
import { loadState, makeMessage, makeRoutine, mutateState } from './persistence.mjs';
import { listSkillsOnDisk, saveSkillToDisk } from './skills.mjs';

const PACKAGE_FENCE_RE = /```gravitybot-package\r?\n([\s\S]*?)\r?\n```/;

export function exportTeamPackage({ sectionId = null, botIds = null, includeSkills = true } = {}, state = loadState()) {
  const section = sectionId ? findSection(state, sectionId) : null;
  if (sectionId && !section) throw new Error(`Section not found: ${sectionId}`);

  const selectedBots =
    Array.isArray(botIds) && botIds.length
      ? botIds.map((id) => findBot(state, id)).filter(Boolean)
      : section
        ? (state.bots || []).filter((b) => b.sectionId === section.id)
        : [...(state.bots || [])];

  if (!selectedBots.length) {
    throw new Error('Select at least one Bot or a non-empty section to export.');
  }

  const selectedIdSet = new Set(selectedBots.map((b) => b.id));
  const groups = (state.groups || []).filter(
    (g) => g.memberIds.length >= 2 && g.memberIds.every((id) => selectedIdSet.has(id))
  );
  const routines = (state.routines || []).filter((r) => selectedIdSet.has(r.botId));

  const skillSlugs = new Set();
  if (includeSkills) {
    for (const b of selectedBots) {
      for (const sk of b.skills || []) skillSlugs.add(sk);
    }
  }
  const allSkills = includeSkills ? listSkillsOnDisk(state).filter((s) => skillSlugs.has(s.slug)) : [];

  const title = section
    ? `${section.name} Team Package`
    : selectedBots.length === 1
      ? `${selectedBots[0].name} Bot Package`
      : 'GravityBot Team Package';

  // Strictly strip private memories, chat messages, worklogs, bindings, and webhookKey secrets
  const manifest = {
    format: 'gravitybot-package',
    version: 1,
    exportedAt: nowIso(),
    title,
    section: section
      ? {
          name: section.name,
          instructions: section.instructions || '',
          leadBotSlug: section.leadBotId ? slugify(findBot(state, section.leadBotId)?.name || '') : null
        }
      : null,
    bots: selectedBots.map((b) => ({
      slug: slugify(b.name),
      name: b.name,
      label: b.label || '',
      mascot: b.mascot,
      color: b.color,
      model: !b.model || b.model === 'auto' ? 'default' : b.model,
      instructions: b.instructions || '',
      antiJobs: [...(b.antiJobs || [])],
      approvalBoundaries: [...(b.approvalBoundaries || [])],
      skills: [...(b.skills || [])]
    })),
    groups: groups.map((g) => ({
      name: g.name,
      memberSlugs: g.memberIds.map((id) => slugify(findBot(state, id)?.name || id))
    })),
    routines: routines.map((r) => ({
      name: r.name,
      description: r.description || '',
      botSlug: slugify(findBot(state, r.botId)?.name || r.botId),
      triggerType: r.triggerType === 'webhook' ? 'webhook' : 'cron',
      cronExpression: r.cronExpression || '0 9 * * 1-5',
      timezone: r.timezone || 'auto',
      skillSlug: r.skillSlug || '',
      prompt: r.prompt,
      enabled: false
    })),
    skills: allSkills.map((s) => ({
      slug: s.slug,
      title: s.title,
      description: s.description,
      rawMarkdown: s.content
    }))
  };

  const mdLines = [
    `# ${title}`,
    '',
    '> Portable GravityBot playbook. Conversations, private memories, and webhook keys are excluded; routines import paused for review.',
    '',
    section?.instructions ? `## Section Context: ${section.name}\n\n${section.instructions}\n` : '',
    '## Bots',
    '',
    ...manifest.bots.flatMap((b) => [
      `### ${b.name}${b.label ? ` — ${b.label}` : ''}`,
      b.instructions || '_Conversational setup_',
      b.antiJobs.length ? `\n- **Never do:** ${b.antiJobs.join('; ')}` : '',
      b.approvalBoundaries.length ? `- **Ask first:** ${b.approvalBoundaries.join('; ')}` : '',
      ''
    ]),
    manifest.routines.length
      ? [
          '## Suggested Routines (Imported Paused)',
          '',
          ...manifest.routines.map((r) => `- **${r.name}** (${r.botSlug} · \`${r.cronExpression}\`): ${r.prompt}`),
          ''
        ].join('\n')
      : '',
    '## Package Manifest',
    '',
    '```gravitybot-package',
    JSON.stringify(manifest, null, 2),
    '```',
    ''
  ].filter((l) => l !== '');

  return {
    title,
    manifest,
    markdown: mdLines.join('\n\n') + '\n'
  };
}

export function parseTeamPackage(markdown) {
  const raw = String(markdown || '').trim();
  if (!raw) throw new Error('Package markdown cannot be empty.');
  let parsed = null;
  const fence = PACKAGE_FENCE_RE.exec(raw);
  if (fence) {
    parsed = JSON.parse(fence[1]);
  } else if (raw.startsWith('{')) {
    parsed = JSON.parse(raw);
  } else {
    throw new Error('No valid `gravitybot-package` manifest block found in markdown.');
  }
  if (!parsed || parsed.format !== 'gravitybot-package' || !Array.isArray(parsed.bots) || parsed.bots.length === 0) {
    throw new Error('Invalid GravityBot package manifest: expected format "gravitybot-package" with at least one Bot.');
  }
  return parsed;
}

export function importTeamPackage(markdown, { dryRun = false, targetSectionId = null, overwriteSkills = false } = {}) {
  const manifest = parseTeamPackage(markdown);
  if (dryRun) {
    return {
      dryRun: true,
      title: manifest.title || 'GravityBot Package',
      section: manifest.section || null,
      botCount: manifest.bots.length,
      bots: manifest.bots.map((b) => ({ name: b.name, label: b.label, mascot: b.mascot })),
      groupCount: (manifest.groups || []).length,
      routineCount: (manifest.routines || []).length,
      skillCount: (manifest.skills || []).length
    };
  }

  const createdBotIds = [];
  const createdGroupIds = [];
  const createdRoutineIds = [];
  const skippedSkills = [];
  let createdSectionId = null;

  try {
    let sectionId = targetSectionId || null;
    if (!sectionId && manifest.section?.name) {
      const existingSec = findSection(loadState(), manifest.section.name);
      const { result: sec } = upsertSection({
        id: existingSec?.id,
        name: manifest.section.name,
        instructions: manifest.section.instructions || existingSec?.instructions || ''
      });
      sectionId = sec.id;
      if (!existingSec) createdSectionId = sec.id;
    }

    for (const sk of manifest.skills || []) {
      if (!sk.slug && !sk.title) continue;
      const skillSlug = slugify(sk.slug || sk.title || 'saved-skill');
      const existingSkillPath = join(getSkillsDir(), skillSlug, 'SKILL.md');
      if (!overwriteSkills && existsSync(existingSkillPath)) {
        skippedSkills.push(skillSlug);
        continue;
      }
      saveSkillToDisk({
        slug: sk.slug,
        name: sk.title || sk.slug,
        description: sk.description,
        rawMarkdown: sk.rawMarkdown
      });
    }

    const slugToBotId = new Map();
    for (const b of manifest.bots) {
      if (!String(b.name || '').trim()) throw new Error('Every Bot in a package requires a name.');
      const { result: created } = upsertBot({
        name: b.name,
        label: b.label || '',
        mascot: b.mascot,
        color: b.color,
        sectionId,
        model: !b.model || b.model === 'auto' ? 'default' : b.model,
        instructions: b.instructions || '',
        antiJobs: b.antiJobs || [],
        approvalBoundaries: b.approvalBoundaries || [],
        skills: b.skills || []
      });
      createdBotIds.push(created.id);
      slugToBotId.set(b.slug || slugify(b.name), created.id);
    }

    if (sectionId && manifest.section?.leadBotSlug && slugToBotId.has(manifest.section.leadBotSlug)) {
      upsertSection({ id: sectionId, leadBotId: slugToBotId.get(manifest.section.leadBotSlug) });
    }

    for (const g of manifest.groups || []) {
      const memberIds = (g.memberSlugs || []).map((s) => slugToBotId.get(s)).filter(Boolean);
      if (memberIds.length >= 2) {
        const { result: grp } = upsertGroup({ name: g.name, memberIds });
        createdGroupIds.push(grp.id);
      }
    }

    if (Array.isArray(manifest.routines) && manifest.routines.length > 0) {
      mutateState((state) => {
        const ts = nowIso();
        for (const r of manifest.routines) {
          const botId = slugToBotId.get(r.botSlug) || createdBotIds[0];
          if (!botId || !String(r.prompt || '').trim()) continue;
          const rt = makeRoutine(
            {
              id: shortId('routine'),
              name: r.name || 'Imported routine',
              description: r.description || '',
              botId,
              skillSlug: r.skillSlug || '',
              prompt: r.prompt,
              triggerType: r.triggerType === 'webhook' ? 'webhook' : 'cron',
              cronExpression: r.cronExpression || '0 9 * * 1-5',
              timezone: r.timezone || 'auto',
              // Imported package routines always start paused for safety
              enabled: false
            },
            ts
          );
          state.routines.push(rt);
          createdRoutineIds.push(rt.id);
        }
      });
    }

    const finalState = loadState();
    return {
      dryRun: false,
      state: finalState,
      sectionId,
      bots: createdBotIds.map((id) => findBot(finalState, id)).filter(Boolean),
      groupIds: createdGroupIds,
      routineIds: createdRoutineIds,
      skippedSkills
    };
  } catch (err) {
    mutateState((s) => {
      if (createdRoutineIds.length) s.routines = (s.routines || []).filter((r) => !createdRoutineIds.includes(r.id));
      if (createdGroupIds.length) s.groups = (s.groups || []).filter((g) => !createdGroupIds.includes(g.id));
      if (createdSectionId) s.sections = (s.sections || []).filter((sec) => sec.id !== createdSectionId);
    });
    for (const bid of createdBotIds) {
      try {
        deleteBot(bid);
      } catch {
        // ignore rollback cleanup
      }
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Inline Reversible Config Receipts (Undo support for conversational changes)
// ---------------------------------------------------------------------------

export function recordConfigReceipt({
  botId,
  threadId = null,
  kind,
  summary,
  detail = '',
  routineId = null,
  undoAction
}) {
  if (!botId || !undoAction) return null;
  return mutateState((state) => {
    const bot = findBot(state, botId);
    if (!bot) return null;
    const ts = nowIso();
    const receipt = {
      id: shortId('rcpt'),
      botId: bot.id,
      threadId: threadId || bot.id,
      kind: String(kind || 'config'),
      summary: String(summary || 'Updated configuration').trim(),
      detail: String(detail || '').trim(),
      routineId: routineId || null,
      undone: false,
      undoAction,
      createdAt: ts
    };
    state.receipts = Array.isArray(state.receipts) ? state.receipts : [];
    state.receipts.unshift(receipt);
    if (state.receipts.length > MAX_RECEIPTS) state.receipts.length = MAX_RECEIPTS;

    const targetBot = findBot(state, receipt.threadId) || bot;
    pushMessage(
      targetBot,
      makeMessage({
        role: 'receipt',
        fromBotId: bot.id,
        receiptId: receipt.id,
        text: receipt.summary,
        timestamp: ts
      })
    );
    return receipt;
  }).result;
}

export function undoConfigReceipt(receiptId) {
  const state = loadState();
  const receipt = (state.receipts || []).find((r) => r.id === receiptId);
  if (!receipt) throw new Error(`Receipt not found: ${receiptId}`);
  if (receipt.undone) return { alreadyUndone: true, receipt };

  const act = receipt.undoAction || {};
  if (act.type === 'restore_bot_fields') {
    upsertBot({ id: receipt.botId, ...act.fields });
  } else if (act.type === 'delete_bot' && act.targetBotId) {
    deleteBot(act.targetBotId);
  } else if (act.type === 'delete_memory' && act.memoryId) {
    deleteBotMemory(receipt.botId, act.memoryId);
  } else if (act.type === 'delete_rule' && act.ruleId) {
    deleteCustomRule(act.ruleId);
  } else if (act.type === 'delete_routine' && act.routineId) {
    mutateState((s) => {
      s.routines = (s.routines || []).filter((r) => r.id !== act.routineId);
    });
  } else if (act.type === 'restore_routine' && act.previous) {
    mutateState((s) => {
      const idx = (s.routines || []).findIndex((r) => r.id === act.previous.id);
      if (idx >= 0) s.routines[idx] = { ...s.routines[idx], ...act.previous, updatedAt: nowIso() };
    });
  } else if (act.type === 'restore_computer' && act.previous) {
    mutateState((s) => {
      const b = findBot(s, receipt.botId);
      if (b) {
        b.computer = normalizeBotComputer({ ...(b.computer || {}), ...act.previous });
        b.updatedAt = nowIso();
      }
    });
  }

  const { state: nextState, result: updated } = mutateState((s) => {
    const r = (s.receipts || []).find((x) => x.id === receiptId);
    if (r) {
      r.undone = true;
      r.undoneAt = nowIso();
    }
    return r;
  });

  return { undone: true, receipt: updated, state: nextState };
}
