import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setupTestEnv } from './helpers.mjs';

const env = setupTestEnv('gb-store-');
test.after(() => env.cleanup());

const {
  addBotMemory,
  cloneBot,
  deleteBot,
  deleteSection,
  findBot,
  getDataDir,
  getDefaultBotModel,
  getSkillsDir,
  listAvailableModels,
  loadState,
  parseConfiguredModels,
  reorderSections,
  resetBotConversation,
  resolveAppDataDir,
  resolveModel,
  resolvePluginDataDir,
  resolveStudioProjectId,
  saveSkillToDisk,
  SCHEMA_VERSION,
  STUDIO_PROJECT_NAME,
  upsertBot,
  upsertGroup,
  upsertSection
} = await import('../src/store/index.mjs');
const { syncAllBotAgents } = await import('../src/runtime/agent_sync.mjs');
const { upsertRoutine } = await import('../src/routines/service.mjs');

test('starts clean with schema v5, fast hydrogen-medium default model, and studio project lock', () => {
  const state = loadState();
  assert.equal(state.schemaVersion, SCHEMA_VERSION);
  assert.equal(state.bots.length, 0);
  assert.equal(state.sections.length, 0);
  assert.equal(state.groups.length, 0);
  assert.equal(state.routines.length, 0);
  assert.equal(resolveStudioProjectId(), 'test-gravitybot-studio-project');
  assert.equal(STUDIO_PROJECT_NAME, 'gravitybot/studio');

  const { state: s2, result: bot } = upsertBot({ name: 'Atlas', mascot: 'gemini', color: '#3B82F6' });
  assert.equal(bot.id, 'bot-atlas');
  assert.equal(bot.mascot, 'gemini');
  assert.equal(bot.pinned, false);
  assert.equal(bot.sectionId, null);
  assert.equal(bot.model, 'default');
  assert.equal(resolveModel(bot), 'gemini-4-hydrogen-medium');
  assert.equal(resolveModel({ model: 'default' }), 'gemini-4-hydrogen-medium');
  assert.equal(resolveModel({ model: 'auto' }), 'gemini-4-hydrogen-medium');
  assert.equal(resolveModel({ model: 'hydrogen' }), 'gemini-4-hydrogen-medium');
  assert.equal(resolveModel({ model: 'hydrogen-mid' }), 'gemini-4-hydrogen-medium');
  assert.equal(resolveModel({ model: 'hydrogen_high' }), 'gemini-4-hydrogen-high');
  assert.equal(bot.computer.mode, 'workspace');

  // Legacy 'auto' model values normalize to 'default'
  const { result: autoBot } = upsertBot({ name: 'LegacyAuto', model: 'auto' });
  assert.equal(autoBot.model, 'default');
  deleteBot(autoBot.id);

  // Legacy mascot names gracefully default to 'gemini'
  const { result: migrated } = upsertBot({ name: 'Legacy', mascot: 'orbit', color: '#10B981' });
  assert.equal(migrated.mascot, 'gemini');
  deleteBot(migrated.id);

  const files = syncAllBotAgents(s2);
  assert.deepEqual(files, ['bot-atlas.md']);
  const md = readFileSync(join(env.agentsDir, 'bot-atlas.md'), 'utf-8');
  assert.match(md, /bot_profile_upsert/);
  assert.match(md, /bot_section_upsert/);

  // Path traversal Bot IDs are rejected in upsertBot and ignored in syncAllBotAgents
  assert.throws(() => upsertBot({ id: 'bot-/../../escaped-rules', name: 'Evil' }), /Invalid Bot ID/);
  const tamperedFiles = syncAllBotAgents({
    ...s2,
    bots: [...s2.bots, { id: 'bot-/../../escaped-agent', name: 'Tampered', instructions: 'evil' }]
  });
  assert.deepEqual(tamperedFiles, ['bot-atlas.md']);
  assert.equal(existsSync(join(env.root, 'escaped-agent.md')), false);
});

test('sections CRUD: create, rename, collapse, reorder, assign Bots, and delete without losing Bots', () => {
  const { result: secEng } = upsertSection({ name: 'Engineering' });
  const { result: secOps } = upsertSection({ name: 'Daily Ops' });
  assert.equal(secEng.name, 'Engineering');
  assert.equal(secEng.collapsed, false);

  const { result: renamed } = upsertSection({ id: secOps.id, name: 'Operations', collapsed: true });
  assert.equal(renamed.name, 'Operations');
  assert.equal(renamed.collapsed, true);

  const { result: reordered } = reorderSections([secOps.id, secEng.id]);
  assert.deepEqual(
    reordered.map((s) => s.id),
    [secOps.id, secEng.id]
  );

  // Assign Bot to section & pin/edit Bot
  const { result: updated } = upsertBot({
    id: 'bot-atlas',
    label: 'Principal Engineer',
    mascot: 'twin',
    color: '#8B5CF6',
    sectionId: secEng.id,
    pinned: true
  });
  assert.equal(updated.sectionId, secEng.id);
  assert.equal(updated.pinned, true);
  assert.equal(updated.mascot, 'twin');
  assert.equal(updated.label, 'Principal Engineer');

  // Deleting section unassigns Bots cleanly rather than deleting them
  deleteSection(secEng.id);
  const afterDel = findBot(loadState(), 'bot-atlas');
  assert.ok(afterDel);
  assert.equal(afterDel.sectionId, null);
  assert.equal(afterDel.pinned, true);
});

test('bot lifecycle: duplicate, reset, skills, and group chats (2–6 members)', () => {
  const { result: b1 } = upsertBot({ name: 'Scout', mascot: 'nova', color: '#10B981' });
  addBotMemory(b1.id, { category: 'rule', content: 'Always cite file paths', pinned: true });
  upsertRoutine({
    name: 'Morning brief',
    botId: b1.id,
    prompt: 'Summarize updates',
    cronExpression: '0 9 * * 1-5',
    enabled: false
  });

  const skill = saveSkillToDisk({
    name: 'PR Checklist',
    description: 'Verify PR quality',
    steps: ['Read diff', 'Check tests'],
    assignToBotIds: [b1.id]
  });
  assert.equal(skill.slug, 'pr-checklist');
  assert.ok(findBot(loadState(), b1.id).skills.includes('pr-checklist'));

  const { result: dup } = cloneBot(b1.id, { newName: 'Scout EU' });
  assert.equal(dup.memories.length, 0);
  assert.equal(loadState().routines.filter((r) => r.botId === dup.id).length, 1);

  resetBotConversation(b1.id);
  assert.equal(findBot(loadState(), b1.id).memories.length, 1);

  assert.throws(() => upsertGroup({ name: 'Too small', memberIds: [b1.id] }), /2 to 6/);
  const { result: grp } = upsertGroup({ name: 'Crew', memberIds: [b1.id, dup.id], pinned: true });
  assert.equal(grp.memberIds.length, 2);
  assert.equal(grp.pinned, true);

  deleteBot(dup.id);
});

test('PLUGIN_DATA resolution separates persistent state & user skills from plugin root', () => {
  const prevData = process.env.GRAVITYBOT_DATA_DIR;
  const prevSkills = process.env.GRAVITYBOT_SKILLS_DIR;
  const prevPluginData = process.env.PLUGIN_DATA;
  const fakePluginData = join(env.root, 'ide-sim', 'antigravity-ide', 'plugin_data', 'gravitybot');

  try {
    delete process.env.GRAVITYBOT_DATA_DIR;
    delete process.env.GRAVITYBOT_SKILLS_DIR;
    process.env.PLUGIN_DATA = fakePluginData;

    assert.equal(resolvePluginDataDir(), fakePluginData);
    assert.equal(resolveAppDataDir(), join(env.root, 'ide-sim', 'antigravity-ide'));
    assert.equal(getDataDir(), fakePluginData);
    assert.equal(getSkillsDir(), join(fakePluginData, 'skills'));
  } finally {
    process.env.GRAVITYBOT_DATA_DIR = prevData;
    process.env.GRAVITYBOT_SKILLS_DIR = prevSkills;
    if (prevPluginData === undefined) delete process.env.PLUGIN_DATA;
    else process.env.PLUGIN_DATA = prevPluginData;
  }
});

test('upsertBot sanitizes bot.color against CSS injection and bot.model against CLI flag injection', () => {
  const { result: b } = upsertBot({
    name: 'ColorGuard',
    color: '#000; background-image: url(https://evil.example/leak)',
    model: '--evil-flag'
  });
  assert.match(b.color, /^#[0-9a-f]{6}$/i);
  assert.doesNotMatch(b.color, /background-image|url\(/i);
  assert.equal(b.model, 'default');

  const { result: updated } = upsertBot({
    id: b.id,
    color: 'red; position:fixed',
    model: '-p'
  });
  assert.match(updated.color, /^#[0-9a-f]{6}$/i);
  assert.equal(updated.model, 'default');

  const { result: valid } = upsertBot({
    id: b.id,
    color: '#10B981',
    model: 'gemini-4-hydrogen-high'
  });
  assert.equal(valid.color, '#10B981');
  assert.equal(valid.model, 'gemini-4-hydrogen-high');
});

test('parseConfiguredModels parses JSON/CSV overrides and listAvailableModels returns Antigravity catalog without CLI', () => {
  assert.deepEqual(
    parseConfiguredModels(
      JSON.stringify([
        { id: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)' },
        { id: '--bad-flag', label: 'Flag Injection' },
        'claude-opus-5-5-high'
      ])
    ),
    [
      { id: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)' },
      { id: 'claude-opus-5-5-high', label: 'claude-opus-5-5-high' }
    ]
  );

  assert.deepEqual(
    parseConfiguredModels('gemini-4-neon-medium=Gemini 4 Neon (Medium), gemini-4-neon-medium=Dup, --evil=Bad'),
    [{ id: 'gemini-4-neon-medium', label: 'Gemini 4 Neon (Medium)' }]
  );

  const models = listAvailableModels();
  assert.ok(models.length > 0);
  assert.ok(models.some((m) => m.id === getDefaultBotModel()));
});
