#!/usr/bin/env node
// GravityBot CLI (`serve`, `install`, `uninstall`, `sync-agents`, `status`, `run-routine`).

import { resolve } from 'node:path';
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
import {
  configureRuntime,
  getRuntimeStatus,
  stopAllCliWorkers,
  waitForTurnCompletion
} from '../src/runtime/executor.mjs';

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

const cliDataDir = readFlagValue('--data-dir') || readFlagValue('--data_dir');
if (cliDataDir) {
  process.env.GRAVITYBOT_DATA_DIR = resolve(cliDataDir);
}

function printHelp() {
  console.log(`GravityBot CLI

Usage:
  node bin/gravitybot.mjs <command> [options]

Commands:
  serve [--port=<port>] [--host=<host>] [--token=<token>] [--data-dir=<dir>]
        [--runtime=<auto|cli|sidecar>] [--tls-cert=<path>] [--tls-key=<path>]
        [--allowed-origins=<csv>] [--install]
      Start GravityBot Studio in standalone Server mode (headless / VM friendly).
      Defaults to 127.0.0.1:3456 and uses Antigravity CLI ('agy') when the Desktop App is absent.

  install [--copy | --link] [--config-dir=<dir>]
      Install GravityBot into Antigravity's plugins directory.
      Uses 'agy plugin install' when available, or copies the plugin bundle cleanly.
      Pass --copy to force a standalone copy, or --link for live contributor edits.

  uninstall [--config-dir=<dir>]
      Remove GravityBot from Antigravity's plugins directory (preserves your Bots and data).

  status
      Print resolved PLUGIN_DATA paths, runtime status, studio project ID, and roster counts.

  sync-agents
      Sync Bot profiles into agents/bot-*.md.

  run-routine <routineId>
      Trigger a saved routine immediately.`);
}

function printServeHelp() {
  console.log(`GravityBot Server Mode

Usage:
  node bin/gravitybot.mjs serve [options]

Options:
  --port=<port>            HTTP(S) port to listen on (default: GRAVITYBOT_PORT or 3456)
  --host=<host>            Bind host (default: GRAVITYBOT_HOST or 127.0.0.1)
  --token=<token>          Auth token (required for non-loopback hosts; auto-generated on loopback)
  --data-dir=<dir>         Override GravityBot data directory (default: PLUGIN_DATA)
  --runtime=<mode>         Runtime backend: auto (default), cli (server/headless), sidecar (app)
  --tls-cert=<path>        Optional TLS certificate PEM path for HTTPS
  --tls-key=<path>         Optional TLS private key PEM path for HTTPS
  --allowed-origins=<csv>  Comma-separated CORS origins for reverse proxies or remote browsers
  --install                Install GravityBot plugin into Antigravity config if not installed yet
  -h, --help               Show this help message`);
}

if (cmd === 'help' || cmd === '--help' || cmd === '-h') {
  printHelp();
} else if (cmd === 'serve' || cmd === 'server') {
  if (args.includes('--help') || args.includes('-h')) {
    printServeHelp();
    process.exit(0);
  }
  const { default: loadStudioConfig } = await import('../studio.config.mjs');
  const { createStudioServer } = await import('../src/studio/server.mjs');
  const studioConfig = loadStudioConfig();

  const portArg = readFlagValue('--port');
  const parsedPort = portArg !== null ? Number.parseInt(portArg, 10) : studioConfig.port || 3456;
  if (!Number.isInteger(parsedPort) || parsedPort < 0 || parsedPort > 65535) {
    console.error(`[gravitybot] Invalid --port: ${portArg}`);
    process.exit(1);
  }
  const hostArg = readFlagValue('--host');
  const targetHost = hostArg || studioConfig.host || '127.0.0.1';
  const tokenArg = readFlagValue('--token');
  const targetToken = tokenArg !== null ? tokenArg : studioConfig.token;
  const runtimeArg = readFlagValue('--runtime') || readFlagValue('--mode') || studioConfig.runtime || 'auto';
  const tlsCertArg = readFlagValue('--tls-cert') ?? studioConfig.tlsCert;
  const tlsKeyArg = readFlagValue('--tls-key') ?? studioConfig.tlsKey;
  const originsArg = readFlagValue('--allowed-origins');
  const allowedOrigins = originsArg
    ? originsArg
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : studioConfig.allowedOrigins;

  if (args.includes('--install')) {
    try {
      const installRes = installPlugin({ mode: 'auto' });
      console.log(
        `[gravitybot] Plugin ready at ${installRes.targetDir} (${installRes.method}${installRes.alreadyInPlace ? ', already in place' : ''})`
      );
    } catch (err) {
      console.warn(`[gravitybot] Plugin auto-install warning: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  try {
    const studio = createStudioServer({
      port: parsedPort,
      host: targetHost,
      token: targetToken,
      runtime: runtimeArg,
      tlsCert: tlsCertArg,
      tlsKey: tlsKeyArg,
      allowedOrigins,
      serverMode: true
    });
    const info = await studio.start();
    const status = getRuntimeStatus();
    const proto = info.tls ? 'https' : 'http';
    const displayHost = info.host === '0.0.0.0' || info.host === '::' ? '127.0.0.1' : info.host;
    const baseUrl = `${proto}://${displayHost}:${info.port}`;
    const runtimeLabel =
      status.mode === 'dry_run'
        ? 'Dry Run'
        : status.mode === 'cli'
          ? `Server Mode (Antigravity CLI ${status.agyVersion || ''})`.trim()
          : status.mode === 'sidecar'
            ? 'App Mode (Antigravity Sidecar)'
            : 'Unavailable (no Antigravity App or agy CLI detected)';

    console.log(`[gravitybot] Runtime: ${runtimeLabel}`);
    console.log(`[gravitybot] Data dir: ${getDataDir()}`);
    if (!targetToken) {
      console.log(`[gravitybot] Open UI: ${baseUrl}/?token=${info.token}`);
    } else {
      console.log(`[gravitybot] Open UI: ${baseUrl} (sign in with your configured token)`);
    }
    if (status.mode === 'unavailable') {
      console.warn(
        `[gravitybot] Warning: Neither Antigravity Desktop App nor 'agy' CLI is available (${status.agyError || 'not found'}). Install 'agy' and sign in to run Bots.`
      );
    } else if (status.mode === 'cli' && !status.pluginInstalled) {
      console.warn(
        "[gravitybot] Tip: Run 'node bin/gravitybot.mjs install' (or pass --install) so Antigravity CLI loads GravityBot's MCP tools and Auto-Review hooks."
      );
    }

    let stopping = false;
    const shutdown = async (signal) => {
      if (stopping) return;
      stopping = true;
      console.log(`\n[gravitybot] Received ${signal}, shutting down...`);
      try {
        await studio.stop();
      } catch (err) {
        console.error('[gravitybot] Shutdown warning:', err instanceof Error ? err.message : String(err));
      }
      process.exit(0);
    };
    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  } catch (err) {
    console.error(`[gravitybot] Failed to start server: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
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
  configureRuntime({ allowCliInProcess: true });
  const { runRoutineNow } = await import('../src/runtime/executor.mjs');
  const res = await runRoutineNow(routineId, { trigger: 'native_sidecar' });
  if (res?.launch?.runtime === 'cli' && res.launch.conversationId && res.launch.turnId) {
    await waitForTurnCompletion(res.launch.conversationId, res.launch.turnId);
    await stopAllCliWorkers();
  }
  console.log(JSON.stringify(res));
} else if (cmd === 'status') {
  const state = loadState();
  configureRuntime({ allowCliInProcess: true });
  console.log(
    JSON.stringify(
      {
        schemaVersion: state.schemaVersion,
        dataDir: getDataDir(),
        skillsDir: getSkillsDir(),
        runtime: getRuntimeStatus(),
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
