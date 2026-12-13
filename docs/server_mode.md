# GravityBot Server Mode (Headless / VM)

Run GravityBot as a standalone HTTP(S) web app on any server port—without installing or opening the Antigravity Desktop App.

In **Server Mode**, GravityBot serves the exact same Studio Web UI, REST & SSE API, Routine Scheduler, Webhooks, 3-tier memory, Auto-Review approvals, Bot Computer OS sandbox, and Chrome CDP browser, while executing Bot turns directly through the **Antigravity CLI (`agy`)** using streaming JSON workers (`agy --input-format stream-json --output-format stream-json`).

When the Antigravity Desktop App is installed and open, GravityBot continues to run inside the App in **App Mode (`sidecar`)** with zero configuration changes.

---

## How Runtime Auto-Detection Works

| Environment | Resolved Runtime | How Bot Turns Execute |
| :--- | :--- | :--- |
| Opened inside **Antigravity 2.0 App** (`ANTIGRAVITY_LS_ADDRESS` set) | `sidecar` (App Mode) | `agentapi` inside the `gravitybot/studio` project |
| Standalone **`gravitybot serve`** / headless VM (no Desktop App, `agy` available) | `cli` (Server Mode) | Persistent streaming `agy` CLI worker pool |
| `GRAVITYBOT_DRY_RUN=1` | `dry_run` | Deterministic local simulator (for tests/demos) |

You can override auto-detection anytime via `--runtime=cli|sidecar|auto` or `GRAVITYBOT_RUNTIME=cli|sidecar|auto` (`server`/`headless` are accepted aliases for `cli`; `app` is accepted for `sidecar`).

---

## Prerequisites

1. **Node.js >= 22.4.0**
2. **Antigravity CLI (`agy`)** installed on your `PATH` (or set `GRAVITYBOT_AGY_EXE=/path/to/agy`).
3. **Authentication** (pick one):
   - Run `agy login` (or `agy`) once interactively to sign in with your Google Account, **or**
   - Set `GEMINI_API_KEY` (and configure `modelProvider: "gemini"` in `~/.gemini/antigravity-cli/settings.json`).
4. **Install GravityBot into Antigravity's plugin directory** so `agy` loads GravityBot's `gravitybot_mcp` tools and `PreToolUse`/`Stop` Auto-Review hooks:
   ```bash
   node bin/gravitybot.mjs install
   ```
   _(Or pass `--install` when running `serve`.)_
5. **Verify readiness anytime with `doctor`:**
   ```bash
   node bin/gravitybot.mjs doctor
   ```

---

## Quick Start

### Local Loopback (Default `127.0.0.1:3456`)

```bash
node bin/gravitybot.mjs serve --install
# or via npm:
npm run serve
```

GravityBot prints a local URL with an ephemeral access token (e.g. `http://127.0.0.1:3456/?token=...`).

### Small VM / Remote Access (`0.0.0.0`)

Non-loopback bindings **require** an explicit auth token of at least **32 characters** (`--token` or `GRAVITYBOT_TOKEN`):

```bash
export GRAVITYBOT_TOKEN="$(openssl rand -hex 32)"
node bin/gravitybot.mjs serve \
  --host 0.0.0.0 \
  --port 3456 \
  --data-dir /var/lib/gravitybot \
  --install
```

Open `http://<vm-ip>:3456` in your browser and enter your token once (stored in an `HttpOnly; SameSite=Strict` session cookie).

For direct HTTPS without a reverse proxy, pass `--tls-cert` and `--tls-key`:

```bash
node bin/gravitybot.mjs serve \
  --host 0.0.0.0 \
  --port 3443 \
  --token "$GRAVITYBOT_TOKEN" \
  --tls-cert /etc/letsencrypt/live/example.com/fullchain.pem \
  --tls-key /etc/letsencrypt/live/example.com/privkey.pem
```

If you front GravityBot with Caddy, Nginx, or Tailscale Serve on another hostname, add its public origin via `--allowed-origins=https://bots.example.com` (or `GRAVITYBOT_ALLOWED_ORIGINS`).

---

## CLI Options & Environment Variables

### `gravitybot serve` Flags

| Flag | Env Equivalent | Default | Description |
| :--- | :--- | :--- | :--- |
| `--port=<port>` | `GRAVITYBOT_PORT` | `3456` | Port to bind (`0` picks an ephemeral free port) |
| `--host=<host>` | `GRAVITYBOT_HOST` | `127.0.0.1` | Host/interface to bind |
| `--token=<token>` | `GRAVITYBOT_TOKEN` | Auto-generated on loopback | Auth token (required on non-loopback hosts) |
| `--data-dir=<dir>` | `GRAVITYBOT_DATA_DIR` | `${PLUGIN_DATA}` | Persistent state, skills, and Bot Drives directory |
| `--runtime=<mode>` | `GRAVITYBOT_RUNTIME` | `auto` | `auto`, `cli` (`server`/`headless`), or `sidecar` (`app`) |
| `--tls-cert=<path>` | `GRAVITYBOT_TLS_CERT` | — | Optional TLS certificate PEM path |
| `--tls-key=<path>` | `GRAVITYBOT_TLS_KEY` | — | Optional TLS private key PEM path |
| `--allowed-origins=<csv>` | `GRAVITYBOT_ALLOWED_ORIGINS` | — | Allowed CORS origins behind a reverse proxy |
| `--install` | — | `false` | Ensure GravityBot plugin is installed before serving |
| `--open` | — | `false` | Open GravityBot Studio in your default browser on start |

### `gravitybot doctor` Diagnostics

```bash
node bin/gravitybot.mjs doctor            # Human-readable checklist
node bin/gravitybot.mjs doctor --json     # JSON diagnostics report
node bin/gravitybot.mjs doctor --strict   # Exit non-zero if Server/App Mode is not ready
```

Checks Node.js (`>= 22.4.0`), `agy` binary path/version, `agy login --status` sign-in state, plugin installation/version, data directory writability, stale `studio_runtime.json` cleanup, OS sandbox support, and Chrome CDP availability.

### CLI Worker Pool Tuning

| Environment Variable | Default | Description |
| :--- | :--- | :--- |
| `GRAVITYBOT_AGY_EXE` | `agy` | Path to the `agy` CLI binary |
| `GRAVITYBOT_CLI_MAX_WORKERS` | `6` | Max warm streaming `agy` processes kept in memory (`1`–`32`) |
| `GRAVITYBOT_CLI_IDLE_MS` | `600000` (10m) | Idle timeout before closing an unused `agy` worker (resumes transparently via `--conversation` on next message) |
| `GRAVITYBOT_CLI_MODE` | `auto` | `agy` execution mode (`auto`, `accept-edits`, `plan`, or `default`) |

---

## Health Check & `systemd` Service (Linux VM)

An unauthenticated health probe is exposed at `GET /healthz` (and `HEAD /healthz`), while detailed authenticated runtime diagnostics are available at `GET /api/runtime` (pass `?refresh=1` to force a fresh CLI/auth probe):

```json
{
  "ok": true,
  "mode": "cli",
  "bootId": "...",
  "uptimeSeconds": 42,
  "agyAvailable": true,
  "cliWorkers": {
    "activeWorkers": 1,
    "busyWorkers": 0,
    "idleWorkers": 1,
    "maxWorkers": 6
  }
}
```

Example `/etc/systemd/system/gravitybot.service`:

```ini
[Unit]
Description=GravityBot Studio (Server Mode)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=gravitybot
WorkingDirectory=/opt/gravitybot
Environment=GRAVITYBOT_HOST=127.0.0.1
Environment=GRAVITYBOT_PORT=3456
Environment=GRAVITYBOT_RUNTIME=cli
Environment=GRAVITYBOT_DATA_DIR=/var/lib/gravitybot
EnvironmentFile=-/etc/gravitybot/env
ExecStart=/usr/bin/node /opt/gravitybot/bin/gravitybot.mjs serve
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Put `GRAVITYBOT_TOKEN=...` inside `/etc/gravitybot/env` (`chmod 600`) if binding to `0.0.0.0`, or keep `127.0.0.1` and expose it via SSH port forwarding (`ssh -L 3456:127.0.0.1:3456 vm`), Tailscale, or a TLS reverse proxy.

---

## Security Notes

- **Bot Computer Sandbox on Linux VMs:** Install `bubblewrap` (`bwrap`) so `bot_computer_exec` runs shell commands inside isolated mount/PID/network namespaces.
- **Auto-Review Still Applies:** Even in Server Mode, `PreToolUse` still blocks `antiJobs`, enforces read-only routine locks, and pauses risky actions on inline Studio Approval Cards.
- **Keep Tokens Out of Logs:** Never pass secrets in public shell history on shared machines; prefer `GRAVITYBOT_TOKEN` in a `0600` env file or `studio.local.json`.
