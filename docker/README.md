# Running GravityBot with Docker or Podman

Run the full **GravityBot Studio + Antigravity CLI (`agy`) + headless Chromium CDP** experience in a single optimized container—no host Node.js setup, `agy` install scripts, or service managers required. See also the full **[Server Mode Guide](../docs/server_mode.md)**.

---

## Quick Start (One Command)

### Option A: Instant Headless Start with `GEMINI_API_KEY`

**Docker:**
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

**Podman (rootless friendly):**
```bash
podman run -d \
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

> **Tip:** If you omit `GRAVITYBOT_TOKEN`, the container generates a secure 64-character token on first start, saves it in `/data/studio.local.json` (`chmod 600`, blocked from Bot file reads by GravityBot's safety policy), and never prints it to container logs. Retrieve it anytime with:
> ```bash
> docker exec gravitybot gravitybot-entrypoint.sh show-token
> ```
> For Docker/Podman/Kubernetes secret mounts, you can also pass `GRAVITYBOT_TOKEN_FILE` and `GEMINI_API_KEY_FILE` instead of inline environment variables.

Open **http://127.0.0.1:3456** in your browser and enter your token once.

---

### Option B: Sign In with Your Google Account (`agy login`)

Start the container without `GEMINI_API_KEY`, then run `agy login` inside it—credentials persist in the `gravitybot-gemini` volume across upgrades and restarts:

```bash
# 1. Start the container
docker run -d \
  --name gravitybot \
  --cap-drop=ALL \
  --security-opt=no-new-privileges:true \
  --shm-size=1g \
  -p 127.0.0.1:3456:3456 \
  -v gravitybot-data:/data \
  -v gravitybot-gemini:/home/gravitybot/.gemini \
  ghcr.io/sadlil/gravitybot:latest

# 2. Authenticate Antigravity CLI interactively
docker exec -it gravitybot agy login

# 3. Verify everything is green
docker exec gravitybot gravitybot doctor
```

_(Replace `docker` with `podman` if using Podman.)_

---

## Docker Compose / Podman Compose

```bash
cp docker/.env.example docker/.env
chmod 600 docker/.env
# Edit docker/.env to add GRAVITYBOT_TOKEN and/or GEMINI_API_KEY

# Docker Compose:
docker compose --env-file docker/.env -f docker/compose.yml up -d

# Podman Compose:
podman compose --env-file docker/.env -f docker/compose.yml up -d
```

Check health and logs:
```bash
docker compose -f docker/compose.yml logs -f
docker compose -f docker/compose.yml exec gravitybot gravitybot doctor
```

---

## Building & Pushing Images Yourself

Use [`docker/build.sh`](build.sh) to build locally or publish multi-arch (`linux/amd64`, `linux/arm64`) images to GHCR or any OCI registry using **Docker** or **Podman** (works even on hosts without Node.js installed):

```bash
# Local build for your current architecture (auto-detects docker or podman)
./docker/build.sh

# Build & push multi-arch images to GHCR (login first with `docker login ghcr.io`)
./docker/build.sh --push

# Force Podman multi-arch manifest build & push
./docker/build.sh --engine podman --push

# Pin agy install.sh checksum for strict supply-chain verification
./docker/build.sh --agy-sha256 "<sha256-hex>" --push

# Push to a custom registry (Docker Hub, Quay, self-hosted, etc.)
./docker/build.sh --registry docker.io/youruser/gravitybot --tag latest --push
```

GitHub Actions ([`.github/workflows/docker.yml`](../.github/workflows/docker.yml)) also automatically builds, smoke-tests, and pushes multi-arch images (with OCI SBOMs) to `ghcr.io/sadlil/gravitybot` on every `v*.*.*` release tag and `main` push.

---

## Volumes & Persistence

| Container Path | Purpose |
| :--- | :--- |
| `/data` | GravityBot state (`gravitybot_state.json`), `studio.local.json`, synced Bot agent profiles (`/data/agents`), Bot Drives, Shared Drive, saved skills, and routines |
| `/home/gravitybot/.gemini` | Antigravity CLI (`agy`) auth tokens, `settings.json`, conversation brain, and linked GravityBot plugin |

When using host bind mounts on SELinux-enabled Linux hosts (Fedora / RHEL / CentOS) with Podman, append `:Z` to the volume mounts and ensure directories are writable by UID `1000`:
```bash
-v ./gravitybot-data:/data:Z \
-v ./gravitybot-gemini:/home/gravitybot/.gemini:Z
```

---

## Container CLI Shortcuts

When running commands inside a running container (`docker exec` / `podman exec`):

```bash
docker exec gravitybot gravitybot healthcheck                  # Built-in /healthz probe (exits 0/1)
docker exec gravitybot gravitybot doctor                       # Full readiness checklist
docker exec gravitybot gravitybot status                       # JSON runtime & roster status
docker exec gravitybot gravitybot-entrypoint.sh show-token     # Print configured or generated Studio token
docker exec -it gravitybot agy login                           # Interactive Google Account sign-in
docker exec gravitybot agy --version                           # Check bundled Antigravity CLI version
```

For one-off `docker run --rm` invocations (which go through `ENTRYPOINT`), you can also pass `healthcheck`, `doctor`, `status`, `agy`, or `show-token` directly as the container command.

---

## Security, Bot Computer Sandbox (`bwrap`), Browser CDP & TLS

- **Immutable App & Least Privilege:** `/opt/gravitybot`, `/opt/agy`, and `/opt/chromium` are root-owned (read-only to the non-root `gravitybot` UID `1000` user), and [`compose.yml`](compose.yml) drops all Linux capabilities (`cap_drop: [ALL]`) with `no-new-privileges:true`.
- **Chrome CDP (`bot_browser`):** Always included via stripped `chromium-headless-shell` at `/opt/chromium/chromium-headless-shell` wrapped by `/usr/local/bin/chromium-wrapper` (`--disable-dev-shm-usage`, `--disable-gpu`, `--no-sandbox`). Pass `--shm-size=1g` (already set in [`compose.yml`](compose.yml)) for smooth rendering.
- **Bot Computer Shell Sandbox (`bwrap`):** `bubblewrap` is pre-installed in the image. Because default container profiles block nested `unshare(CLONE_NEWUSER)` and mask `/proc` subpaths, pass `--security-opt seccomp=unconfined --security-opt systempaths=unconfined` in Docker (or `--security-opt seccomp=unconfined --security-opt unmask=/proc/*` in Podman; plus `--security-opt apparmor=unconfined` on Ubuntu) so Bots can run sandboxed shell commands via `bot_computer_exec` while keeping `--cap-drop=ALL` and `no-new-privileges:true`.
- **Reverse Proxy / HTTPS:** Keep `-p 127.0.0.1:3456:3456` and front with Caddy, Nginx, Traefik, or Tailscale Serve, setting `GRAVITYBOT_ALLOWED_ORIGINS=https://bots.example.com`. For direct TLS inside the container, mount your cert/key and set `GRAVITYBOT_TLS_CERT` and `GRAVITYBOT_TLS_KEY`.
