import test from 'node:test';
import assert from 'node:assert/strict';
import { setupTestEnv } from './helpers.mjs';

const env = setupTestEnv('gb-packages-');
test.after(() => env.cleanup());

const {
  addBotMemory,
  BOT_COLORS,
  BOT_MASCOTS,
  colorFromSeed,
  createBotFromTemplate,
  deleteBot,
  ensureDefaultBotSeeded,
  exportTeamPackage,
  findBot,
  importTeamPackage,
  loadState,
  parseTeamPackage,
  pickNextBotIdentity,
  previewBotReset,
  recordConfigReceipt,
  restoreBotRevision,
  saveSkillToDisk,
  suggestOnboardingOptions,
  undoConfigReceipt,
  upsertBot,
  upsertGroup,
  upsertSection
} = await import('../src/store/index.mjs');
const { upsertRoutine } = await import('../src/routines/service.mjs');

test('expanded mascots, deterministic avatarSeed colors, cozy identity picker, and dynamic onboarding options', () => {
  assert.equal(BOT_MASCOTS.length, 11);
  assert.ok(BOT_MASCOTS.includes('egg'));
  assert.equal(BOT_COLORS.length, 12);

  const c1 = colorFromSeed('bot-atlas');
  const c2 = colorFromSeed('bot-atlas');
  assert.equal(c1, c2);
  assert.ok(BOT_COLORS.includes(c1));

  // Creating a Bot without explicit color derives deterministic color from avatarSeed and preserves it across renames
  const { result: b1 } = upsertBot({
    name: 'Atlas',
    label: 'Coding & PR reviews',
    instructions: 'Review PRs and code'
  });
  const initialColor = b1.color;
  const { result: renamed } = upsertBot({ id: b1.id, name: 'Atlas Prime' });
  assert.equal(renamed.color, initialColor);
  assert.equal(renamed.avatarSeed, 'bot-atlas');

  const nextId = pickNextBotIdentity(loadState().bots);
  assert.notEqual(nextId.name.toLowerCase(), 'atlas prime');

  // Dynamic onboarding options de-prioritize "Coding & PR reviews" since Atlas already covers it
  const opts = suggestOnboardingOptions(loadState());
  assert.equal(opts.length, 4);
  assert.notEqual(opts[0].id, 'coding');
});

test('Ready-Bot template creation, profile revision rollback, and dry-run reset preview', () => {
  const created = createBotFromTemplate('chief-of-staff', { pinned: true });
  assert.equal(created.bot.mascot, 'crown');
  assert.equal(created.bot.pinned, true);
  assert.match(created.bot.messages[0].text, /Morning Briefing/i);
  // Starter routines arrive paused when installed from templates gallery
  assert.equal(created.routines.length, 1);
  assert.equal(created.routines[0].name, 'Morning Briefing');
  assert.equal(created.routines[0].cronExpression, '0 9 * * *');
  assert.equal(created.routines[0].accessMode, 'read_only');
  assert.match(created.routines[0].prompt, /top active needs/i);
  assert.equal(created.routines[0].enabled, false);

  // Editing instructions captures a profile revision snapshot that can be restored
  upsertBot({ id: created.bot.id, instructions: 'Temporary experiment instructions', antiJobs: ['touch billing'] });
  const modified = findBot(loadState(), created.bot.id);
  assert.equal(modified.revisions.length, 1);
  assert.match(modified.revisions[0].instructions, /project coordination/);

  const { result: restored } = restoreBotRevision(created.bot.id, modified.revisions[0].id);
  assert.match(restored.instructions, /project coordination/);

  addBotMemory(created.bot.id, { category: 'fact', content: 'Sprint ends Friday' });
  const resetPlan = previewBotReset(created.bot.id);
  assert.equal(resetPlan.preservedMemories, 1);
  assert.equal(resetPlan.preservedRoutines, 1);
  assert.ok(resetPlan.messageCount >= 1);

  // Dr Eggbot (Bot Maker & Auditor) ready teammate template
  const eggbot = createBotFromTemplate('bot-maker');
  assert.equal(eggbot.bot.name, 'Dr Eggbot');
  assert.equal(eggbot.bot.label, 'Bot Maker & Auditor');
  assert.equal(eggbot.bot.mascot, 'egg');
  assert.equal(eggbot.bot.color, '#EAB308');
  assert.match(eggbot.bot.instructions, /catchy/i);
  assert.match(eggbot.bot.instructions, /audit/i);
  assert.match(eggbot.bot.messages[0].text, /Dr Eggbot/);
  assert.ok(eggbot.bot.antiJobs.length >= 3);
  assert.ok(eggbot.bot.approvalBoundaries.length >= 2);
  assert.equal(eggbot.routines.length, 1);
  assert.equal(eggbot.routines[0].enabled, false);
});

test('portable Team Markdown package export strips secrets/memories and imports transactionally', async () => {
  const { result: sec } = upsertSection({
    name: 'Core Platform',
    instructions: 'Follow zero-dependency Node ESM conventions.'
  });
  saveSkillToDisk({
    name: 'Release Audit',
    description: 'Verify changelog and tests',
    steps: ['Run npm test', 'Check git diff']
  });
  const { result: lead } = upsertBot({
    name: 'Koda',
    label: 'Lead Architect',
    mascot: 'shield',
    sectionId: sec.id,
    instructions: 'Coordinate platform releases.',
    skills: ['release-audit']
  });
  const { result: qa } = upsertBot({
    name: 'Nori',
    label: 'QA Verifier',
    mascot: 'hex',
    sectionId: sec.id,
    instructions: 'Verify test coverage.'
  });
  upsertSection({ id: sec.id, leadBotId: lead.id });
  upsertGroup({ name: 'Platform Room', memberIds: [lead.id, qa.id] });
  addBotMemory(lead.id, { category: 'fact', content: 'PRIVATE_NOTE_NEVER_EXPORTED' });
  const { result: whRoutine } = upsertRoutine({
    name: 'CI Failure Hook',
    botId: lead.id,
    prompt: 'Triage CI failure',
    triggerType: 'webhook',
    enabled: true
  });

  const exported = exportTeamPackage({ sectionId: sec.id });
  assert.match(exported.markdown, /gravitybot-package/);
  assert.doesNotMatch(exported.markdown, /PRIVATE_NOTE_NEVER_EXPORTED/);
  assert.doesNotMatch(exported.markdown, new RegExp(whRoutine.webhookKey));
  assert.equal(exported.manifest.routines[0].enabled, false);

  // Dry-run import preview
  const preview = importTeamPackage(exported.markdown, { dryRun: true });
  assert.equal(preview.dryRun, true);
  assert.equal(preview.botCount, 2);
  assert.equal(preview.groupCount, 1);
  assert.equal(preview.routineCount, 1);

  // Import into a clean section target (existing user skill "release-audit" must NOT be overwritten silently)
  const { readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { getSkillsDir } = await import('../src/store/index.mjs');
  const origSkillPath = join(getSkillsDir(), 'release-audit', 'SKILL.md');
  const origSkillContent = readFileSync(origSkillPath, 'utf-8');

  const { result: importedSec } = upsertSection({ name: 'Imported Squad' });
  const imported = importTeamPackage(exported.markdown, { targetSectionId: importedSec.id });
  assert.equal(imported.bots.length, 2);
  assert.ok(Array.isArray(imported.skippedSkills) && imported.skippedSkills.includes('release-audit'));
  assert.equal(readFileSync(origSkillPath, 'utf-8'), origSkillContent);
  const importedRoutine = loadState().routines.find((r) => r.id === imported.routineIds[0]);
  assert.equal(importedRoutine.enabled, false);
  assert.notEqual(importedRoutine.webhookKey, whRoutine.webhookKey);
});

test('inline config receipts append to thread and undo cleanly', () => {
  const { result: bot } = upsertBot({ name: 'Juno', label: 'Initial', instructions: 'Initial instructions' });
  const prev = { label: bot.label, instructions: bot.instructions };
  upsertBot({ id: bot.id, label: 'Updated Role', instructions: 'Updated instructions' });

  const rcpt = recordConfigReceipt({
    botId: bot.id,
    kind: 'profile',
    summary: 'Updated Juno role',
    undoAction: { type: 'restore_bot_fields', fields: prev }
  });
  assert.ok(rcpt.id);
  assert.ok(findBot(loadState(), bot.id).messages.some((m) => m.role === 'receipt' && m.receiptId === rcpt.id));

  const undone = undoConfigReceipt(rcpt.id);
  assert.equal(undone.undone, true);
  assert.equal(findBot(loadState(), bot.id).label, 'Initial');
  assert.equal(findBot(loadState(), bot.id).instructions, 'Initial instructions');
});

test('ensureDefaultBotSeeded seeds Atlas once with enabled daily Morning Briefing and respects deletion', () => {
  const prevEnv = {
    GRAVITYBOT_DATA_DIR: process.env.GRAVITYBOT_DATA_DIR,
    GRAVITYBOT_AGENTS_DIR: process.env.GRAVITYBOT_AGENTS_DIR,
    GRAVITYBOT_SKILLS_DIR: process.env.GRAVITYBOT_SKILLS_DIR,
    GRAVITYBOT_BRAIN_DIR: process.env.GRAVITYBOT_BRAIN_DIR
  };
  const fresh = setupTestEnv('gb-seed-atlas-');
  try {
    const first = ensureDefaultBotSeeded();
    assert.equal(first.seeded, true);
    assert.equal(first.bot.id, 'bot-atlas');
    assert.equal(first.bot.name, 'Atlas');
    assert.equal(first.bot.label, 'Chief of Staff');
    assert.equal(first.routines.length, 1);
    assert.equal(first.routines[0].name, 'Morning Briefing');
    assert.equal(first.routines[0].cronExpression, '0 9 * * *');
    assert.equal(first.routines[0].accessMode, 'read_only');
    assert.equal(first.routines[0].enabled, true);
    assert.match(first.routines[0].prompt, /top active needs/i);

    // Calling again is a no-op
    const second = ensureDefaultBotSeeded();
    assert.equal(second.seeded, false);
    assert.equal(loadState().bots.length, 1);

    // Deleting Atlas keeps defaultBotSeeded = true so Atlas is not forced back
    deleteBot('bot-atlas');
    const afterDelete = ensureDefaultBotSeeded();
    assert.equal(afterDelete.seeded, false);
    assert.equal(loadState().bots.length, 0);
  } finally {
    fresh.cleanup();
    Object.assign(process.env, prevEnv);
  }
});

test('starter Team Playbooks under docs/playbooks parse, validate, and import cleanly', async () => {
  const { readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const prevEnv = {
    GRAVITYBOT_DATA_DIR: process.env.GRAVITYBOT_DATA_DIR,
    GRAVITYBOT_AGENTS_DIR: process.env.GRAVITYBOT_AGENTS_DIR,
    GRAVITYBOT_SKILLS_DIR: process.env.GRAVITYBOT_SKILLS_DIR,
    GRAVITYBOT_BRAIN_DIR: process.env.GRAVITYBOT_BRAIN_DIR
  };
  const playbooks = ['pr-security-squad.md', 'daily-chief-of-staff.md', 'indie-saas-launch-crew.md'];
  for (const file of playbooks) {
    const fresh = setupTestEnv(`gb-playbook-${file.replace(/[^a-z0-9]/gi, '-')}-`);
    try {
      const md = readFileSync(join(process.cwd(), 'docs', 'playbooks', file), 'utf-8');
      const manifest = parseTeamPackage(md);
      assert.equal(manifest.bots.length, 3, `${file} should define 3 Bots`);
      assert.equal(manifest.groups.length, 1, `${file} should define 1 Group Room`);
      assert.equal(manifest.routines.length, 2, `${file} should define 2 paused starter routines`);
      assert.equal(manifest.skills.length, 1, `${file} should define 1 reusable skill`);
      for (const b of manifest.bots) {
        assert.ok(BOT_MASCOTS.includes(b.mascot), `${file}: invalid mascot ${b.mascot}`);
        assert.ok(BOT_COLORS.includes(b.color), `${file}: invalid color ${b.color}`);
      }
      for (const r of manifest.routines) {
        assert.equal(r.enabled, false, `${file}: routine ${r.name} must default to paused`);
      }

      const preview = importTeamPackage(md, { dryRun: true });
      assert.equal(preview.dryRun, true);
      assert.equal(preview.botCount, 3);
      assert.equal(preview.groupCount, 1);
      assert.equal(preview.routineCount, 2);
      assert.equal(preview.skillCount, 1);

      const imported = importTeamPackage(md);
      assert.equal(imported.bots.length, 3);
      assert.equal(imported.groupIds.length, 1);
      assert.equal(imported.routineIds.length, 2);
      const state = loadState();
      for (const rid of imported.routineIds) {
        const rt = state.routines.find((r) => r.id === rid);
        assert.equal(rt.enabled, false);
        assert.ok(!md.includes(rt.webhookKey || '__none__'));
      }
    } finally {
      fresh.cleanup();
      Object.assign(process.env, prevEnv);
    }
  }
});
