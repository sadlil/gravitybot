#!/usr/bin/env node
// GravityBot CLI (`serve`, `healthcheck`, `doctor`, `install`, `uninstall`, `sync-agents`, `status`, `run-routine`).

import { spawn } from 'node:child_process';
import { accessSync, constants as fsConstants, existsSync, lstatSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  getDataDir,
  getPluginRoot,
  getSkillsDir,
  loadState,
  mutateState,
  resolveStudioProjectId,
  STUDIO_PROJECT_NAME
} from '../src/store/index.mjs';
import {
  installPlugin,
  resolveAntigravityConfigDir,
  resolvePluginInstallDir,
  uninstallPlugin
} from '../src/core/installer.mjs';
import { findChromeBinary } from '../src/computer/browser_engine.mjs';
import { syncAllBotAgents } from '../src/runtime/agent_sync.mjs';
import { probeAgyAuthState, probeAgyCli, resolveExecutablePath } from '../src/runtime/cli_driver.mjs';
import {
  configureRuntime,
  getRuntimeStatus,
  getRuntimeStatusAsync,
  stopAllCliWorkers,
  waitForTurnCompletion
} from '../src/runtime/executor.mjs';

const args = process.argv.slice(2);
const cmd = args[0] || 'help';

function readFlagValue(flagName) {
  for (let i = 1; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith(`${flagName}=`)) return a.slice(flagName.length + 1).trim();
    if (a === flagName && args[i + 1] && !args[i + 1].startsWith('--')) return String(args[i + 1]).trim();
  }
  return null;
}

const cliDataDir = readFlagValue('--data-dir') || readFlagValue('--data_dir');
if (cliDataDir) {
  process.env.GRAVITYBOT_DATA_DIR = resolve(cliDataDir);
}

function openUrlInBrowser(targetUrl) {
  try {
    let child;
    if (process.platform === 'darwin') {
      child = spawn('open', [targetUrl], { detached: true, stdio: 'ignore' });
    } else if (process.platform === 'win32') {
      child = spawn('cmd', ['/c', 'start', '', targetUrl], { detached: true, stdio: 'ignore', windowsHide: true });
    } else {
      child = spawn('xdg-open', [targetUrl], { detached: true, stdio: 'ignore' });
    }
    child.on('error', () => {});
    child.unref?.();
  } catch {
    // ignore browser launch failures on headless systems
  }
}

function formatServeStartError(err, port, host) {
  const code = err?.code || '';
  if (code === 'EADDRINUSE') {
    const nextPort = port > 0 && port < 65535 ? port + 1 : 3457;
    return [
      `[gravitybot] Port ${port} is already in use on ${host}.`,
      `[gravitybot] Try --port=${nextPort} (or --port=0 for an automatic free port), or stop the existing process using port ${port}.`
    ].join('\n');
  }
  if (code === 'EACCES') {
    return [
      `[gravitybot] Permission denied binding to ${host}:${port}.`,
      `[gravitybot] Use an unprivileged port (>= 1024), e.g. --port=3456.`
    ].join('\n');
  }
  return `[gravitybot] Failed to start server: ${err instanceof Error ? err.message : String(err)}`;
}

function checkNodeVersion() {
  const [major, minor] = process.versions.node.split('.').map((n) => Number.parseInt(n, 10));
  const ok = major > 22 || (major === 22 && minor >= 4);
  return { ok, version: process.version, required: '>=22.4.0' };
}

function checkSandboxSupport() {
  if (process.platform === 'darwin') {
    const bin = process.env.GRAVITYBOT_SANDBOX_EXEC_PATH?.trim() || '/usr/bin/sandbox-exec';
    return { platform: 'darwin', tool: 'sandbox-exec', path: bin, available: existsSync(bin) };
  }
  if (process.platform === 'linux') {
    const raw = process.env.GRAVITYBOT_BWRAP_PATH?.trim() || '/usr/bin/bwrap';
    const resolved = resolveExecutablePath(raw);
    const available = existsSync(resolved) || (resolved === raw && existsSync('/usr/bin/bwrap'));
    return { platform: 'linux', tool: 'bwrap', path: resolved, available };
  }
  return { platform: process.platform, tool: 'restricted-shell', path: '', available: true };
}

async function runDoctor({ configDir = null } = {}) {
  const { cleanupStaleStudioRuntime } = await import('../src/studio/server.mjs');
  const nodeCheck = checkNodeVersion();
  const dataDir = getDataDir();
  let dataWritable = false;
  let dataError = null;
  try {
    accessSync(dataDir, fsConstants.R_OK | fsConstants.W_OK);
    dataWritable = true;
  } catch (err) {
    dataError = err instanceof Error ? err.message : String(err);
  }

  const statePath = join(dataDir, 'gravitybot_state.json');
  const stateExists = existsSync(statePath);
  const state = loadState();
  const staleCheck = cleanupStaleStudioRuntime();

  configureRuntime({ allowCliInProcess: true });
  const cli = probeAgyCli({ force: true });
  const auth = cli.available
    ? await probeAgyAuthState({ force: true, binary: cli.binary })
    : { state: 'unknown', detail: '' };
  const runtime = await getRuntimeStatusAsync({ force: false, includeAuth: false });
  runtime.agyAuthState = auth.state;
  runtime.agyAuthDetail = auth.detail;

  const antigravityConfigDir = resolveAntigravityConfigDir(configDir);
  const pluginDir = resolvePluginInstallDir(configDir);
  const pluginManifestPath = join(pluginDir, 'plugin.json');
  const pluginInstalled = existsSync(pluginManifestPath);
  let pluginLinked = false;
  let installedVersion = '';
  let pluginEnabled = true;
  let sourceVersion = '';

  try {
    const srcManifest = JSON.parse(readFileSync(join(getPluginRoot(), 'plugin.json'), 'utf-8'));
    sourceVersion = String(srcManifest?.version || '');
  } catch {
    // ignore
  }

  if (pluginInstalled) {
    try {
      pluginLinked = lstatSync(pluginDir).isSymbolicLink();
    } catch {
      // ignore
    }
    try {
      const instManifest = JSON.parse(readFileSync(pluginManifestPath, 'utf-8'));
      installedVersion = String(instManifest?.version || '');
    } catch {
      // ignore
    }
  }
  try {
    const cfgPath = join(antigravityConfigDir, 'config.json');
    if (existsSync(cfgPath)) {
      const cfg = JSON.parse(readFileSync(cfgPath, 'utf-8'));
      if (cfg?.plugins?.gravitybot?.enabled === false) pluginEnabled = false;
    }
  } catch {
    // ignore
  }

  const chromePath = findChromeBinary();
  const sandbox = checkSandboxSupport();
  const serverModeReady = Boolean(
    nodeCheck.ok && dataWritable && cli.available && auth.state !== 'signed_out' && pluginInstalled && pluginEnabled
  );
  const appModeReady = Boolean(nodeCheck.ok && dataWritable && runtime.hostAppAvailable);

  return {
    ready: serverModeReady || appModeReady,
    serverModeReady,
    appModeReady,
    node: nodeCheck,
    runtime,
    agy: {
      available: cli.available,
      version: cli.version,
      path: cli.binary,
      error: cli.error,
      authState: auth.state,
      authDetail: auth.detail
    },
    plugin: {
      installed: pluginInstalled,
      enabled: pluginEnabled,
      linked: pluginLinked,
      installedVersion,
      sourceVersion,
      upToDate: Boolean(pluginInstalled && sourceVersion && installedVersion === sourceVersion),
      targetDir: pluginDir,
      configDir: antigravityConfigDir
    },
    dataDir: {
      path: dataDir,
      writable: dataWritable,
      error: dataError,
      stateExists,
      botsCount: state.bots?.length || 0,
      routinesCount: state.routines?.length || 0,
      studioRuntime: staleCheck
    },
    computer: {
      chromePath: chromePath || null,
      chromeAvailable: Boolean(chromePath),
      sandbox
    }
  };
}

function printDoctorReport(report) {
  const tag = (kind) => (kind === 'ok' ? '[OK]  ' : kind === 'warn' ? '[WARN]' : '[FAIL]');
  console.log('GravityBot Doctor');
  console.log('-----------------');
  console.log(
    `${tag(report.node.ok ? 'ok' : 'fail')} Node.js: ${report.node.version} (requires ${report.node.required})`
  );
  if (report.agy.available) {
    console.log(`${tag('ok')} Antigravity CLI (agy): ${report.agy.version} (${report.agy.path})`);
  } else {
    console.log(`${tag('fail')} Antigravity CLI (agy): not found (${report.agy.error || 'missing'})`);
    console.log('       Fix: Install agy on PATH or set GRAVITYBOT_AGY_EXE=/path/to/agy');
  }

  if (report.agy.available) {
    if (report.agy.authState === 'signed_in') {
      console.log(`${tag('ok')} Antigravity Auth: ${report.agy.authDetail || 'Signed in'}`);
    } else if (report.agy.authState === 'signed_out') {
      console.log(`${tag('fail')} Antigravity Auth: not signed in (${report.agy.authDetail || 'signed out'})`);
      console.log("       Fix: Run 'agy login' (or set GEMINI_API_KEY)");
    } else {
      console.log(`${tag('warn')} Antigravity Auth: unknown (could not verify via 'agy login --status')`);
    }
  }

  if (report.plugin.installed && report.plugin.enabled) {
    const modeLabel = report.plugin.linked ? 'linked' : 'installed';
    const verLabel = report.plugin.installedVersion ? ` v${report.plugin.installedVersion}` : '';
    console.log(`${tag('ok')} GravityBot Plugin: ${modeLabel}${verLabel} at ${report.plugin.targetDir}`);
    if (!report.plugin.upToDate && report.plugin.sourceVersion) {
      console.log(
        `${tag('warn')} Plugin version mismatch (installed ${report.plugin.installedVersion || '?'}, repo ${report.plugin.sourceVersion}) — run 'node bin/gravitybot.mjs install'`
      );
    }
  } else if (report.plugin.installed && !report.plugin.enabled) {
    console.log(
      `${tag('warn')} GravityBot Plugin: installed at ${report.plugin.targetDir}, but disabled in config.json`
    );
    console.log("       Fix: Run 'agy plugin enable gravitybot'");
  } else {
    console.log(`${tag('warn')} GravityBot Plugin: not installed at ${report.plugin.targetDir}`);
    console.log("       Fix: Run 'node bin/gravitybot.mjs install' (or 'gravitybot serve --install')");
  }

  if (report.dataDir.writable) {
    console.log(
      `${tag('ok')} Data Dir: ${report.dataDir.path} (${report.dataDir.botsCount} Bots, ${report.dataDir.routinesCount} routines)`
    );
  } else {
    console.log(`${tag('fail')} Data Dir: ${report.dataDir.path} not writable (${report.dataDir.error || 'error'})`);
  }

  if (report.dataDir.studioRuntime?.cleaned) {
    console.log(
      `${tag('warn')} Studio Runtime: cleaned stale studio_runtime.json (dead PID ${report.dataDir.studioRuntime.stalePid || 'unknown'})`
    );
  } else if (report.dataDir.studioRuntime?.activePid) {
    console.log(
      `${tag('ok')} Studio Runtime: active process PID ${report.dataDir.studioRuntime.activePid} (bridge port ${report.dataDir.studioRuntime.port})`
    );
  }

  console.log(
    `${tag(report.computer.sandbox.available ? 'ok' : 'warn')} Bot Computer Sandbox (${report.computer.sandbox.tool}): ${report.computer.sandbox.available ? report.computer.sandbox.path || 'available' : 'not found'}`
  );
  console.log(
    `${tag(report.computer.chromeAvailable ? 'ok' : 'warn')} Browser Engine (Chrome CDP): ${report.computer.chromeAvailable ? report.computer.chromePath : 'Chrome/Chromium not detected (optional unless using bot_browser)'}`
  );

  console.log('');
  if (report.serverModeReady) {
    console.log("Ready for Server Mode: run 'node bin/gravitybot.mjs serve'");
  } else if (report.appModeReady) {
    console.log('Ready for Antigravity App Mode (sidecar)');
  } else {
    console.log('Not fully ready for Server Mode — address the [FAIL] / [WARN] items above.');
  }
}

function printHelp() {
  console.log(`GravityBot CLI

Usage:
  node bin/gravitybot.mjs <command> [options]

Commands:
  serve [--port=<port>] [--host=<host>] [--token=<token>] [--data-dir=<dir>]
        [--runtime=<auto|cli|sidecar>] [--tls-cert=<path>] [--tls-key=<path>]
        [--allowed-origins=<csv>] [--install] [--open]
      Start GravityBot Studio in standalone Server mode (headless / VM friendly).
      Defaults to 127.0.0.1:3456 and uses Antigravity CLI ('agy') when the Desktop App is absent.

  healthcheck [--port=<port>] [--host=<host>] [--tls] [--timeout=<ms>] [--json] [--quiet]
      Probe GET /healthz on a running GravityBot Studio server and exit 0 when healthy (1 otherwise).

  doctor [--json] [--strict] [--data-dir=<dir>] [--config-dir=<dir>]
      Check Node.js, agy CLI, sign-in/auth state, plugin installation, data dir, and Server Mode readiness.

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
  --open                   Open GravityBot Studio in your default browser after starting
  -h, --help               Show this help message`);
}

if (cmd === 'help' || cmd === '--help' || cmd === '-h') {
  printHelp();
} else if (cmd === 'healthcheck' || cmd === 'health') {
  const { checkStudioHealth } = await import('../src/studio/healthcheck.mjs');
  const hostArg = readFlagValue('--host');
  const portArg = readFlagValue('--port');
  const timeoutArg = readFlagValue('--timeout');
  const tlsFlag = args.includes('--tls') || args.includes('--https') ? true : args.includes('--http') ? false : null;
  const jsonOut = args.includes('--json');
  const quiet = args.includes('--quiet') || args.includes('-q');
  const result = await checkStudioHealth({
    host: hostArg,
    port: portArg,
    tls: tlsFlag,
    timeoutMs: timeoutArg
  });
  if (jsonOut) {
    console.log(JSON.stringify(result, null, 2));
  } else if (!quiet) {
    if (result.ok) {
      const mode = result.payload?.mode || 'unknown';
      console.log(`[gravitybot] Healthy (${result.url}, mode=${mode}, ${result.latencyMs}ms)`);
    } else {
      console.error(`[gravitybot] Unhealthy (${result.url}): ${result.error || 'health check failed'}`);
    }
  }
  if (!result.ok) {
    process.exit(1);
  }
} else if (cmd === 'doctor') {
  const configDir = readFlagValue('--config-dir');
  const jsonOut = args.includes('--json');
  const strict = args.includes('--strict');
  const report = await runDoctor({ configDir });
  if (jsonOut) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    printDoctorReport(report);
  }
  if ((strict && !report.ready) || !report.node.ok || !report.dataDir.writable) {
    process.exit(1);
  }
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
  const shouldOpenBrowser = args.includes('--open');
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
    const openUrl = !targetToken ? `${baseUrl}/?token=${info.token}` : baseUrl;
    const runtimeLabel =
      status.mode === 'dry_run'
        ? 'Dry Run'
        : status.mode === 'cli'
          ? `Server Mode (Antigravity CLI ${status.agyVersion || ''})`.trim()
          : status.mode === 'sidecar'
            ? 'App Mode (Antigravity Sidecar)'
            : 'Unavailable (no Antigravity App or agy CLI detected)';

    console.log(`[gravitybot] Runtime: ${runtimeLabel}`);
    if (status.agyPath && status.agyAvailable) {
      console.log(`[gravitybot] CLI path: ${status.agyPath}`);
    }
    console.log(`[gravitybot] Data dir: ${getDataDir()}`);
    if (!targetToken) {
      console.log(`[gravitybot] Open UI: ${baseUrl}/?token=${info.token}`);
    } else {
      console.log(`[gravitybot] Open UI: ${baseUrl} (sign in with your configured token)`);
    }
    console.log(`[gravitybot] Health:  ${baseUrl}/healthz (Ctrl+C to stop)`);

    if (status.mode === 'unavailable') {
      console.warn(
        `[gravitybot] Warning: Neither Antigravity Desktop App nor 'agy' CLI is available (${status.agyError || 'not found'}). Install 'agy' and sign in to run Bots.`
      );
    } else if (status.mode === 'cli' && !status.pluginInstalled) {
      console.warn(
        "[gravitybot] Tip: Run 'node bin/gravitybot.mjs install' (or pass --install) so Antigravity CLI loads GravityBot's MCP tools and Auto-Review hooks."
      );
    }

    if (status.mode === 'cli' && status.agyAvailable) {
      probeAgyAuthState({ binary: status.agyPath })
        .then((authRes) => {
          if (authRes?.state === 'signed_out') {
            console.warn(
              "[gravitybot] Warning: Antigravity CLI is not signed in. Run 'agy login' (or set GEMINI_API_KEY) before messaging Bots."
            );
          }
        })
        .catch(() => {});
    }

    if (shouldOpenBrowser) {
      openUrlInBrowser(openUrl);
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
    console.error(formatServeStartError(err, parsedPort, targetHost));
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
  const { cleanupStaleStudioRuntime } = await import('../src/studio/server.mjs');
  cleanupStaleStudioRuntime();
  const state = loadState();
  configureRuntime({ allowCliInProcess: true });
  const runtime = await getRuntimeStatusAsync({ force: true, includeAuth: true });
  console.log(
    JSON.stringify(
      {
        schemaVersion: state.schemaVersion,
        dataDir: getDataDir(),
        skillsDir: getSkillsDir(),
        runtime,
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
