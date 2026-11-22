import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setupTestEnv } from './helpers.mjs';

const env = setupTestEnv('gb-runtime-');
test.after(() => env.cleanup());

const { parseTranscriptTurns } = await import('../src/runtime/transcript.mjs');
const { findMentionedBots } = await import('../src/runtime/executor.mjs');

test('transcript parser extracts tool steps, final reply, and library files/links', () => {
  const convId = 'conv-transcript-sample';
  const logsDir = join(env.brainDir, convId, '.system_generated', 'logs');
  mkdirSync(logsDir, { recursive: true });
  const lines = [
    { step_index: 0, type: 'USER_INPUT', created_at: '2026-11-22T10:00:00Z', content: 'Check status' },
    { step_index: 1, type: 'PLANNER_RESPONSE', source: 'MODEL', status: 'DONE', tool_calls: [{ name: 'write_file', args: { Path: '/tmp/report.md' } }] },
    { step_index: 2, type: 'PLANNER_RESPONSE', source: 'MODEL', status: 'DONE', content: 'Created report.md — see https://antigravity.google/docs' }
  ];
  writeFileSync(join(logsDir, 'transcript_full.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n') + '\n');

  const turns = parseTranscriptTurns(convId);
  assert.equal(turns.length, 1);
  assert.equal(turns[0].steps[0].label, 'Created report.md');
  assert.match(turns[0].finalReply, /Created report\.md/);
  assert.equal(turns[0].libraryItems.length, 2);
});

test('mention detection finds @name and @id while excluding sender', () => {
  const bots = [
    { id: 'bot-atlas', name: 'Atlas' },
    { id: 'bot-scout', name: 'Scout' }
  ];
  const found = findMentionedBots(bots, 'Hey @Scout please review @bot-atlas notes', 'bot-atlas');
  assert.deepEqual(found.map((b) => b.id), ['bot-scout']);
});

test('transcript parser resolves explicit hook transcriptPath outside default brain dir', () => {
  const customDir = join(env.root, 'antigravity-ide', 'brain', 'conv-ide-1', '.system_generated', 'logs');
  mkdirSync(customDir, { recursive: true });
  const explicit = join(customDir, 'transcript.jsonl');
  const lines = [
    { step_index: 0, type: 'USER_INPUT', created_at: '2026-11-22T11:00:00Z', content: 'Run IDE check' },
    { step_index: 1, type: 'PLANNER_RESPONSE', source: 'MODEL', status: 'DONE', content: 'IDE check passed.' }
  ];
  writeFileSync(explicit, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');

  const turns = parseTranscriptTurns('conv-ide-1', { transcriptPath: explicit });
  assert.equal(turns.length, 1);
  assert.equal(turns[0].finalReply, 'IDE check passed.');
});
