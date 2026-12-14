# GravityBot Server Mode (Docker, Podman & Headless)

Run GravityBot as a standalone HTTP(S) web app on any machine or server—without installing or opening the Antigravity Desktop App.

In **Server Mode**, GravityBot serves the exact same Studio Web UI, REST & SSE API, Routine Scheduler, Webhooks, 3-tier memory, Auto-Review approvals, Bot Computer OS sandbox (`bwrap`), and headless Chromium CDP browser (`bot_browser`), while executing Bot turns directly through the **Antigravity CLI (`agy`)** using persistent streaming JSON workers (`agy --input-format stream-json --output-format stream-json`).

When the Antigravity Desktop App is installed and open, GravityBot continues to run inside the App in **App Mode (`sidecar`)** with zero configuration changes.

---

## Recommended: Docker or Podman (All-in-One Container)

The fastest way to run Server Mode is the multi-arch (`linux/amd64`, `linux/arm64`) OCI image (`ghcr.io/sadlil/gravitybot:latest`). It bundles **Node.js 22**, **GravityBot Studio**, **Antigravity CLI (`agy`)**, stripped **`chromium-headless-shell` (CDP)**, **`bubblewrap` (`bwrap`)**, and **`tini`**—no host Node.js setup, `agy` install scripts, or service managers needed.

### Option A: Google Account Sign-In (`agy login`)

```bash
# 1. Start the hardened container (works identically with `podman run`)
docker run -d \
  --name gravitybot \
  --restart unless-stopped \
  --cap-drop=ALL \
  --security-opt=no-new-privileges:true \
  --shm-size=1g \
  -p 127.0.0.1:3456:3456 \
  -v gravitybot-data:/data \
  -v gravitybot-gemini:/home/gravitybot/.gemini \
  ghcr.io/sadlil/gravitybot:latest

# 2. Authenticate Antigravity CLI interactively (persisted in gravitybot-gemini volume)
docker exec -it gravitybot agy login

# 3. Retrieve your auto-generated Studio login token
docker exec gravitybot gravitybot-entrypoint.sh show-token
```

Open **http://127.0.0.1:3456** and enter your token once (stored in an `HttpOnly; SameSite=Strict` session cookie). Studio automatically detects your `agy login` sign-in within seconds (or click **Re-check** on the status banner).

### Option B: Headless Start with `GEMINI_API_KEY`

Supply `GEMINI_API_KEY` (or a mounted secret file via `GEMINI_API_KEY_FILE`) and the container automatically configures `modelProvider: "gemini"` in `~/.gemini/antigravity-cli/settings.json`:

```bash
docker run -d \
  --name gravitybot \
  --restart unless-stopped \
  --cap-drop=ALL \
  --security-opt=no-new-privileges:true \
  --shm-size=1g \
  -p 127.0.0.1:3456:3456 \
  -e GEMINI_API_KEY="your-gemini-api-key" \
  -e GRAVITYBOT_TOKEN="$(openssl rand -hex 32)" \
  -v gravitybot-data:/data \
  -v gravitybot-gemini:/home/gravitybot/.gemini \
  ghcr.io/sadlil/gravitybot:latest
```

### Docker Compose / Podman Compose

```bash
cp docker/.env.example docker/.env
chmod 600 docker/.env
# Edit docker/.env to configure GRAVITYBOT_TOKEN and/or GEMINI_API_KEY

# Docker Compose:
docker compose --env-file docker/.env -f docker/compose.yml up -d

# Podman Compose:
podman compose --env-file docker/.env -f docker/compose.yml up -d
```

See **[`docker/README.md`](../docker/README.md)** for multi-arch building & pushing (`./docker/build.sh`), rootless Podman SELinux `:Z` mounts, and secret file (`*_FILE`) configuration.

---

## Container Volumes, Bot Computer Sandbox & Remote Access

| Container Path | Purpose |
| :--- | :--- |
| `/data` | GravityBot state (`gravitybot_state.json`), `studio.local.json`, synced Bot profiles (`/data/agents`), Bot Drives, Shared Drive, skills, and routines |
| `/home/gravitybot/.gemini` | Antigravity CLI (`agy`) OAuth credentials, `settings.json`, conversation brain, and linked GravityBot plugin |

- **Bot Computer Shell Sandbox (`bwrap`):** `bubblewrap` is pre-installed in the image. Because default container profiles block nested `unshare(CLONE_NEWUSER)` and mask `/proc` subpaths, pass `--security-opt seccomp=unconfined --security-opt systempaths=unconfined` in Docker (or `--security-opt seccomp=unconfined --security-opt unmask=/proc/*` in Podman; plus `--security-opt apparmor=unconfined` on Ubuntu) when Bots run sandboxed shell commands via `bot_computer_exec` while keeping `--cap-drop=ALL` and `no-new-privileges:true`.
- **Reverse Proxy (Recommended for Remote Access):** Keep `-p 127.0.0.1:3456:3456` and front with Caddy, Nginx, Traefik, or Tailscale Serve, setting `GRAVITYBOT_ALLOWED_ORIGINS=https://bots.example.com`.
- **Direct HTTPS Inside Container:** Mount your PEM certificate and key and set `GRAVITYBOT_TLS_CERT` and `GRAVITYBOT_TLS_KEY` (with a >= 32-char `GRAVITYBOT_TOKEN`).

---

## Built-in Health Check & Diagnostics

GravityBot ships with both an unauthenticated `GET /healthz` (and `HEAD /healthz`) endpoint and a built-in **`gravitybot healthcheck`** CLI command (used directly by the container `HEALTHCHECK` and any external probe):

```bash
# Inside Docker / Podman:
docker exec gravitybot gravitybot healthcheck
docker exec gravitybot gravitybot healthcheck --json
docker exec gravitybot gravitybot doctor

# Directly on a host:
node bin/gravitybot.mjs healthcheck [--port=3456] [--host=127.0.0.1] [--tls] [--json] [--quiet]
node bin/gravitybot.mjs doctor [--json] [--strict]
```

`gravitybot healthcheck` automatically reads `GRAVITYBOT_HOST`, `GRAVITYBOT_PORT`, `GRAVITYBOT_TLS_CERT`/`GRAVITYBOT_TLS_KEY`, or `studio.local.json`, normalizes wildcard bind hosts (`0.0.0.0` / `::`) to `127.0.0.1`, verifies HTTP `200` + `{"ok": true}`, and exits `0` when healthy (`1` otherwise).

Sample `GET /healthz` response (detailed authenticated diagnostics are available at `GET /api/runtime?refresh=1`):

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

---

## Running Directly Without Containers (Optional)

If you prefer running Server Mode directly on your machine or VM without Docker/Podman:

1. Install **Node.js >= 22.4.0** and **Antigravity CLI (`agy`)** (`curl -fsSL https://antigravity.google/cli/install.sh | bash`).
2. Authenticate via `agy login` (or set `GEMINI_API_KEY` with `"modelProvider": "gemini"` in `~/.gemini/antigravity-cli/settings.json`).
3. Start Server Mode:
   ```bash
   node bin/gravitybot.mjs doctor
   node bin/gravitybot.mjs serve --install --port=3456 --open
   ```

For remote binding outside loopback (`--host 0.0.0.0`), an explicit >= 32-character auth token (`--token` or `GRAVITYBOT_TOKEN`) is required:

```bash
export GRAVITYBOT_TOKEN="$(openssl rand -hex 32)"
node bin/gravitybot.mjs serve \
  --host 0.0.0.0 \
  --port 3456 \
  --data-dir /var/lib/gravitybot \
  --install
```

---

## How Runtime Auto-Detection Works

| Environment | Resolved Runtime | How Bot Turns Execute |
| :--- | :--- | :--- |
| Opened inside **Antigravity 2.0 App** (`ANTIGRAVITY_LS_ADDRESS` set) | `sidecar` (App Mode) | `agentapi` inside the `gravitybot/studio` project |
| Docker / Podman container or standalone **`gravitybot serve`** (`agy` available) | `cli` (Server Mode) | Persistent streaming `agy` CLI worker pool |
| `GRAVITYBOT_DRY_RUN=1` | `dry_run` | Deterministic local simulator (for tests/demos) |

Override auto-detection anytime via `--runtime=cli|sidecar|auto` or `GRAVITYBOT_RUNTIME=cli|sidecar|auto` (`server`/`headless` alias `cli`; `app` aliases `sidecar`).

---

## CLI Options & Environment Variables

### `gravitybot serve` Flags

| Flag | Env Equivalent | Default | Description |
| :--- | :--- | :--- | :--- |
| `--port=<port>` | `GRAVITYBOT_PORT` | `3456` | Port to bind (`0` picks an ephemeral free port) |
| `--host=<host>` | `GRAVITYBOT_HOST` | `127.0.0.1` (`0.0.0.0` in Docker) | Host/interface to bind |
| `--token=<token>` | `GRAVITYBOT_TOKEN` | Auto-generated on loopback (or `studio.local.json` in Docker) | Auth token (>= 32 chars required on non-loopback hosts) |
| `--data-dir=<dir>` | `GRAVITYBOT_DATA_DIR` | `${PLUGIN_DATA}` (`/data` in Docker) | Persistent state, skills, synced agents, and Bot Drives directory |
| `--runtime=<mode>` | `GRAVITYBOT_RUNTIME` | `auto` (`cli` in Docker) | `auto`, `cli` (`server`/`headless`), or `sidecar` (`app`) |
| `--tls-cert=<path>` | `GRAVITYBOT_TLS_CERT` | — | Optional TLS certificate PEM path |
| `--tls-key=<path>` | `GRAVITYBOT_TLS_KEY` | — | Optional TLS private key PEM path |
| `--allowed-origins=<csv>` | `GRAVITYBOT_ALLOWED_ORIGINS` | — | Allowed CORS origins behind a reverse proxy |
| `--install` | — | `false` | Ensure GravityBot plugin is installed before serving |
| `--open` | — | `false` | Open GravityBot Studio in your default browser on start |

### CLI Worker Pool Tuning

| Environment Variable | Default | Description |
| :--- | :--- | :--- |
| `GRAVITYBOT_AGY_EXE` | `agy` | Path to the `agy` CLI binary |
| `GRAVITYBOT_CLI_MAX_WORKERS` | `6` | Max warm streaming `agy` processes kept in memory (`1`–`32`) |
| `GRAVITYBOT_CLI_IDLE_MS` | `600000` (10m) | Idle timeout before closing an unused `agy` worker (resumes transparently via `--conversation` on next message) |
| `GRAVITYBOT_CLI_MODE` | `auto` | `agy` execution mode (`auto`, `accept-edits`, `plan`, or `default`) |

---

## Security Notes

- **Immutable Container Runtime:** In Docker/Podman, `/opt/gravitybot`, `/opt/agy`, and `/opt/chromium` are root-owned (read-only to the UID `1000` `gravitybot` user), and Compose runs with `cap_drop: [ALL]` and `no-new-privileges:true`.
- **Auto-Review Still Applies:** Even in Server Mode, `PreToolUse` still blocks `antiJobs`, enforces read-only routine locks, blocks Bot reads of `studio.local.json` / state files, and pauses risky actions on inline Studio Approval Cards.
- **Keep Tokens Out of Logs:** Never pass secrets in public shell history on shared machines; prefer `GRAVITYBOT_TOKEN_FILE` / `GEMINI_API_KEY_FILE` secret mounts, a `0600` `.env` file, or `/data/studio.local.json`.
