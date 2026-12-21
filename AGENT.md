# AGENT.md — GravityBot Repository Context

This file gives coding agents concise, accurate context for working on **GravityBot** (`github.com/sadlil/gravitybot`).

## 1. What GravityBot Is

GravityBot is an open-source, local-first multi-agent workspace for **Google Antigravity 2.0** (and standalone **Server Mode** via Docker/Podman or `gravitybot serve` + `agy` CLI). It turns Antigravity into a contact-style roster of persistent AI teammates with:

- **Dual Runtime:** Native Antigravity 2.0 plugin (`sidecar` mode via `execAgentApi` locked to `gravitybot/studio`) and standalone Server Mode (`cli` mode via streaming `agy` CLI workers in `src/runtime/cli_driver.mjs`).
- **Bot Computers:** Per-Bot OS-sandboxed shell execution (`sandbox-exec` on macOS, `bwrap` on Linux, restricted shell on Windows) and isolated Chrome CDP browsers with interactive **Sign-in / Payment Takeover** and SSRF blocking.
- **Safety & Guardrails:** Fail-closed `PreToolUse` Auto-Review policy, hard `"Never do"` (`antiJobs`) rules, read-only routines, secret scrubbing, and zero-secret Antigravity OAuth Connector discovery.
- **Collaboration & Persistence:** 2–6 Bot Group Rooms, 3-tier memory (Private, Section, Workspace) with BM25 search and Dream consolidation, reusable `SKILL.md` skills, scheduled routines, Bearer-authenticated webhooks, and portable `.md` Team Playbooks.

---

## 2. Non-Negotiable Invariants

Follow these rules strictly on every change:

1. **Zero external runtime dependencies:** Never add a `dependencies` field to `package.json`. All runtime code (`bin/`, `src/`, `hooks/`, `mcp/`, `sidecars/`) must use Node.js `>=22.4.0` built-in APIs only. (`devDependencies` is strictly for ESLint & Prettier.)
2. **No frontend build step:** Studio UI under `sidecars/studio/public/` is served directly as semantic HTML, CSS, and classic vanilla JS—no bundler, TypeScript compiler, or framework runtime.
3. **Preserve security boundaries:** Never weaken OS sandbox confinement (`src/computer/shell_sandbox.mjs`), mount path denylists (`isBlockedMountPath`), Chrome CDP SSRF blocking (`src/computer/browser_engine.mjs`), `PreToolUse` Auto-Review gates (`src/approvals/policy.mjs`), connector CLI single-command validation (`src/core/connectors.mjs`), or LAN listener restrictions (`src/studio/server.mjs`, `src/studio/routes.mjs`).
4. **Zero-secret architecture:** Never read, log, or persist Antigravity OAuth tokens, API keys, or MCP `env` secrets into GravityBot state, memories, worklogs, or telemetry.
5. **User data isolation:** Persistent user data lives strictly under `${PLUGIN_DATA}` (never inside the plugin directory). Keep `gravitybot_state.json` schema migrations backward-compatible (`SCHEMA_VERSION` in `src/store/persistence.mjs`).
6. **Manifest parity:** Keep `version`, `description`, and `homepage` consistent between `package.json` and `plugin.json` (enforced by CI).
7. **Plugin bundle allowlist:** Only files/directories listed in `RUNTIME_ENTRIES` (`src/core/installer.mjs`) are copied during `gravitybot install --copy`. Update `RUNTIME_ENTRIES` if adding a new top-level runtime file or folder, and keep docs/tests/site assets out of it.

---

## 3. Repository Map

| Path | Purpose |
| :--- | :--- |
| `bin/gravitybot.mjs` | CLI entrypoint (`serve`, `healthcheck`, `doctor`, `install`, `uninstall`, `status`, `sync-agents`, `run-routine`) |
| `plugin.json` / `package.json` | Antigravity plugin manifest & Node package metadata (`type: "module"`, zero runtime deps) |
| `hooks.json` / `hooks/` | Antigravity lifecycle hooks (`SessionStart`, `PreInvocation`, `PreToolUse`, `Stop`) |
| `mcp_config.json` / `mcp/server.mjs` | Stdio MCP server entrypoint (`gravitybot_mcp`) |
| `studio.config.mjs` | Studio server & optional LAN listener configuration loader (`studio.local.json` + `GRAVITYBOT_*` env vars) |
| `src/core/` | Paths (`PLUGIN_DATA`), plugin installer, model catalog, zero-secret Antigravity Connectors discovery, shared constants/utils |
| `src/store/` | Cross-process locked atomic JSON persistence (`gravitybot_state.json`), Bots, threads, messages, 3-tier memory, BM25 recall, skills, templates, prompt compiler, `.md` Team Playbooks, upkeep |
| `src/runtime/` | Dual-mode executor (`sidecar` + `cli`), persistent `agy` streaming worker pool (`cli_driver.mjs`), transcript parser, agent sync (`agents/bot-*.md`), dry-run simulator |
| `src/approvals/` | Auto-Review policy evaluation (`policy.mjs`) and approval card lifecycle (`service.mjs`) |
| `src/computer/` | OS-sandboxed shell runner (`shell_sandbox.mjs`) and Chrome CDP browser engine (`browser_engine.mjs`) |
| `src/hooks/` | Lifecycle hook implementation (`lifecycle.mjs`) |
| `src/mcp/` | MCP server transport (`server.mjs`) and 32 MCP tool handlers (`tools.mjs`) |
| `src/routines/` | Cron parser, routine scheduler, and webhook/routine execution service |
| `src/studio/` | Studio HTTP/HTTPS/SSE server, dual-listener + LAN hardening, REST routes, artifact/HTML preview pipeline, healthcheck, plugin catalog helpers |
| `sidecars/studio/` | Antigravity sidecar entrypoint (`server.mjs`, `sidecar.json`) and zero-build frontend (`public/index.html`, `public/styles.css`, `public/js/*.js`) |
| `rules/AGENTS.md` | Runtime rules injected into Antigravity sessions for GravityBot plugin usage (distinct from this repo contributor guide) |
| `skills/gravitybot/` | Bundled Antigravity skill for GravityBot orchestration and troubleshooting |
| `docker/` | Multi-arch OCI container (`Dockerfile`, `entrypoint.sh`, `chromium-wrapper.sh`, `compose.yml`, `build.sh`) |
| `docs/` | Markdown docs (`architecture.md`, `user_guide.md`, `server_mode.md`, `api_and_webhooks.md`, `comparison.md`, `playbooks/`), screenshots, `social-preview.png`, and GitHub Pages site (`index.html`, `site.css`, `site.js`) |
| `test/` | Built-in Node test suite (`node --test test/*.test.mjs`) covering approvals, CLI driver, computers, connectors, sandboxes, store, routines, runtime, and Studio E2E |
| `.github/workflows/` | `ci.yml` (lint, format, Node 22/24 Linux+macOS tests, manifest/link/bundle checks), `codeql.yml`, `docker.yml`, `pages.yml`, `release.yml` |

---

## 4. Coding & Architecture Gotchas

- **ESM vs. Classic Browser Scripts:**
  - All backend, CLI, hook, MCP, and test files use **ESM (`.mjs`)**.
  - Studio frontend files in `sidecars/studio/public/js/` are **classic browser scripts** (`sourceType: "script"`), **not** ES modules. Do **not** use `import`/`export` there. Their load order and cross-file globals are declared in `STUDIO_JS_FILES` inside `eslint.config.mjs`:
    `icons.js` → `highlight.js` → `markdown.js` → `api.js` → `sidebar.js` → `chat.js` → `drawer.js` → `dialogs.js` → `main.js`.
  - If you add a new Studio JS file, register it in both `sidecars/studio/public/index.html` (or `src/studio/assets.mjs`) and `eslint.config.mjs`.
- **App vs. CLI Tool-Name Parity:**
  - Antigravity Desktop App and `agy` CLI emit different tool names (e.g., `read_file` vs. `view_file`, `write_file` vs. `write_to_file`, `edit_file` vs. `replace_file_content`/`multi_replace_file_content`, `invoke_subagent` vs. `browser_subagent`).
  - Whenever updating tool handling, transcript parsing, read-only locks, or approval rules, maintain full parity in both `src/runtime/transcript.mjs` and `src/approvals/policy.mjs`.
- **Cross-Process State Locking:**
  - Studio, MCP server, CLI workers, and hook subprocesses all read/write `${PLUGIN_DATA}/gravitybot_state.json`. Always go through `src/store/persistence.mjs` helpers so directory locking, version bumping, and atomic temp-file renames are preserved.
- **CI Relative Markdown Link Check:**
  - `.github/workflows/ci.yml` verifies every relative link and `src`/`srcset` image path across `README.md`, `docs/*.md`, `CONTRIBUTING.md`, `SECURITY.md`, and `CHANGELOG.md`. Ensure any renamed or added docs/images resolve cleanly.
- **Docker Build Context:**
  - `.dockerignore` excludes `docs/`, `test/`, `node_modules/`, and non-build files in `docker/`. Keep container runtime files lean and avoid referencing excluded paths from `docker/Dockerfile`.

---

## 5. Development & Verification Commands

Run these before finishing any code or docs change:

```bash
# Run full zero-dependency unit, sandbox, CLI driver, and Studio E2E test suite
npm test

# Lint all .mjs files and Studio frontend .js files
npm run lint

# Verify Prettier formatting (run `npm run format` to auto-fix)
npm run format:check

# Optional: strict Antigravity plugin validation (requires `agy` CLI)
npm run validate
```

Useful local dev commands:

```bash
node bin/gravitybot.mjs install --link   # Symlink repo into Antigravity plugins dir
node bin/gravitybot.mjs status           # Inspect PLUGIN_DATA paths & runtime state
node bin/gravitybot.mjs doctor           # Diagnose Node, agy CLI, auth, & Server Mode readiness
node bin/gravitybot.mjs serve --port=3456 --open  # Run standalone Server Mode locally
```

---

## 6. Git & PR Conventions

- Use **Conventional Commits** (`feat:`, `fix:`, `docs:`, `test:`, `security:`, `style:`, `chore:`, `ci:`).
- Keep commits small, focused, and self-contained.
- Add or update tests in `test/*.test.mjs` for every bug fix or behavior change.
- Never commit secrets, tokens, `studio.local.json`, `.env` files, or personal `data/` / `PLUGIN_DATA` contents.

---

## 7. Deeper Reference Docs

- [docs/architecture.md](docs/architecture.md) — Storage locking, XML prompt compiler, Bot Computers, Connectors, Auto-Review order, Studio sidecar & LAN hardening
- [docs/api_and_webhooks.md](docs/api_and_webhooks.md) — All 32 MCP tools, HTTP/SSE routes, webhook payloads, CLI flags, env vars
- [docs/server_mode.md](docs/server_mode.md) — Docker/Podman & headless CLI Server Mode
- [SECURITY.md](SECURITY.md) — Threat model and sandbox boundaries
- [CONTRIBUTING.md](CONTRIBUTING.md) — Contributor workflow and checklist
