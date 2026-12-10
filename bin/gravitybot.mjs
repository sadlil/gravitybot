#!/usr/bin/env node
// GravityBot CLI (`install`, `uninstall`, `sync-agents`, `status`, `run-routine`).

import {
  getDataDir,
  getSkillsDir,
  loadState,
  mutateState,
  resolveStudioProjectId,
  STUDIO_PROJECT_NAME
} from '../src/store/index.mjs';
import { installPlugin, uninstallPlugin } from '../src/core/installer.mjs';
import { syncAllBotAgents } from '../src/runtime/agent_sync.mjs';

const args = process.argv.slice(2);
const cmd = args[0] || 'help';

function readFlagValue(flagName) {
  for (let i = 1; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith(`${flagName}=`)) return a.slice(flagName.length + 1).trim();
    if (a === flagName && args[i + 1]) return String(args[i + 1]).trim();
  }
  return null;
}

function printHelp() {
  console.log(`GravityBot CLI

Usage:
  node bin/gravitybot.mjs <command> [options]

Commands:
  install [--copy | --link] [--config-dir=<dir>]
      Install GravityBot into Antigravity's plugins directory.
      Uses 'agy plugin install' when available, or copies the plugin bundle cleanly.
      Pass --copy to force a standalone copy, or --link for live contributor edits.

  uninstall [--config-dir=<dir>]
      Remove GravityBot from Antigravity's plugins directory (preserves your Bots and data).

  status
      Print resolved PLUGIN_DATA paths, studio project ID, and roster counts.

  sync-agents
      Sync Bot profiles into agents/bot-*.md.

  run-routine <routineId>
      Trigger a saved routine immediately.`);
}

if (cmd === 'help' || cmd === '--help' || cmd === '-h') {
  printHelp();
} else if (cmd === 'install') {
  const mode = args.includes('--link')
    ? 'link'
    : args.includes('--copy')
      ? 'copy'
      : args.includes('--agy')
        ? 'agy'
        : 'auto';
  const configDir = readFlagValue('--config-dir');
  try {
    const res = installPlugin({ mode, configDir });
    if (res.output) {
      console.log(res.output);
    } else if (res.alreadyInPlace) {
      console.log(`[gravitybot] Already installed in place at ${res.targetDir}`);
    } else {
      const verb = res.method === 'link' ? 'Linked' : res.replaced ? 'Updated' : 'Installed';
      console.log(
        `[gravitybot] ${verb} GravityBot${res.version ? ` v${res.version}` : ''} -> ${res.targetDir} (${res.method})`
      );
    }
    console.log('[gravitybot] Antigravity loads it automatically — open GravityBot from the sidebar or Aux Pane (+).');
  } catch (err) {
    console.error(`[gravitybot] Install failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
} else if (cmd === 'uninstall') {
  const configDir = readFlagValue('--config-dir');
  try {
    const res = uninstallPlugin({ configDir });
    if (res.output) {
      console.log(res.output);
    } else if (res.removed) {
      console.log(`[gravitybot] Removed GravityBot from ${res.targetDir}`);
    } else {
      console.log(`[gravitybot] GravityBot is not installed at ${res.targetDir}`);
    }
    console.log('[gravitybot] Your Bots, memory, skills, and Bot Drives in PLUGIN_DATA were kept intact.');
  } catch (err) {
    console.error(`[gravitybot] Uninstall failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
} else if (cmd === 'sync-agents') {
  const { state } = mutateState(() => {});
  const files = syncAllBotAgents(state);
  console.log(`[gravitybot] Synced ${files.length} agent profile(s):`, files.join(', ') || '(none)');
} else if (cmd === 'run-routine') {
  const routineId = String(args[1] || '').trim();
  if (!routineId || !/^[a-zA-Z0-9_-]{1,128}$/.test(routineId)) {
    console.error('[gravitybot] Invalid routineId');
    process.exit(1);
  }
  const { runRoutineNow } = await import('../src/runtime/executor.mjs');
  const res = await runRoutineNow(routineId, { trigger: 'native_sidecar' });
  console.log(JSON.stringify(res));
} else if (cmd === 'status') {
  const state = loadState();
  console.log(
    JSON.stringify(
      {
        schemaVersion: state.schemaVersion,
        dataDir: getDataDir(),
        skillsDir: getSkillsDir(),
        studioProject: { name: STUDIO_PROJECT_NAME, projectId: resolveStudioProjectId() },
        sections: (state.sections || []).map((s) => ({ id: s.id, name: s.name })),
        bots: state.bots.map((b) => ({
          id: b.id,
          name: b.name,
          label: b.label,
          pinned: b.pinned,
          sectionId: b.sectionId,
          memories: b.memories?.length || 0
        })),
        groups: state.groups.map((g) => ({ id: g.id, name: g.name, members: g.memberIds.length })),
        routinesCount: state.routines?.length || 0,
        pendingApprovals: state.approvals.filter((a) => a.status === 'pending').length
      },
      null,
      2
    )
  );
} else {
  console.error(`[gravitybot] Unknown command: ${cmd}`);
  printHelp();
  process.exit(1);
}
