# GravityBot MCP, HTTP API & Webhooks Reference

Quick reference for all 32 MCP tools, webhook triggers, Studio HTTP endpoints, CLI scripts, and environment variables.

---

## 1. MCP Tools (`gravitybot_mcp`)

All 32 tools are registered in `mcp_config.json` over JSON-RPC 2.0 stdio and run concurrently so slow calls never block other tools.

| Tool                                                               | What it does                                                                                                                                                                                                                        |
| :----------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bot_roster_list`                                                  | Lists Bots, sections, groups, shared memory, custom rules, skills, routines, computer state, and pending approvals.                                                                                                                 |
| `bot_profile_upsert`                                               | Creates or updates a Bot (`name`, `label`, `instructions`, `mascot`, `color`, `sectionId`, `pinned`, `model`, `antiJobs`, `approvalBoundaries`, `notifications`, `skills`, `tools`).                                                |
| `bot_profile_clone`                                                | Clones a Bot's setup and routines into a new Bot with a fresh chat and memory.                                                                                                                                                      |
| `bot_delete`                                                       | Deletes a Bot and cleans up its routines, approvals, takeovers, and bindings (checked by Auto-Review).                                                                                                                              |
| `bot_computer_configure`                                           | Sets a Bot's Computer mode (`off`, `browser`, `workspace`, `host`, `container`), `mountedDirs` (`rw`/`ro` host folders), `allowedPaths`, or `containerTarget`. Privilege or mount escalations pause for Auto-Review.                |
| `bot_computer_files`                                               | Lists, reads, writes, deletes, copies, or stages browser-upload files across Private Bot Drive (`scope: "bot"`) and Shared Team Drive (`scope: "shared"`).                                                                          |
| `bot_computer_exec`                                                | Runs shell commands inside the Bot's OS sandbox (macOS Seatbelt, Linux `bwrap`, Windows restricted shell), accepting `cwd` inside Bot Drive, Shared Drive, or mounted folders.                                                      |
| `bot_browser`                                                      | Controls the Bot's dedicated Chrome CDP browser (`open`, `snapshot`, `click`, `dblclick`, `type`, `press`, `scroll`, `back`, `forward`, `reload`, `tabs`, `new_tab`, `switch_tab`, `status`, `close`) and streams frames to Studio. |
| `bot_section_upsert` / `bot_section_delete`                        | Creates, updates (shared instructions, lead Bot, collapsed state), or deletes sidebar sections.                                                                                                                                     |
| `bot_memory_add` / `bot_memory_search` / `bot_memory_delete`       | Adds, searches (BM25 across all tiers), or removes private Bot memories (`preference`, `rule`, `fact`, optional `topic` and `expiresAt`).                                                                                           |
| `section_memory_upsert` / `section_memory_delete`                  | Manages shared facts (`person`, `decision`, `convention`, `resource`, `term`) for a sidebar Section.                                                                                                                                |
| `shared_memory_upsert` / `shared_memory_delete`                    | Manages workspace facts (`about-you`, `convention`, `architecture`, `preference`, `resource`) shared across all Bots.                                                                                                               |
| `bot_rule_upsert` / `bot_rule_delete`                              | Adds or removes custom Auto-Review rules (`ask` or `allow`; adding `allow` rules and deleting rules require user approval).                                                                                                         |
| `bot_skill_save`                                                   | Saves a reusable `SKILL.md` file in `${PLUGIN_DATA}/skills/<slug>/SKILL.md` and assigns it to Bots.                                                                                                                                 |
| `bot_routine_upsert` / `bot_routine_toggle` / `bot_routine_delete` | Creates, updates, pauses/resumes, or deletes cron (`>= 5m`), interval, one-time, or webhook routines (`read_only`, `quietWhenIdle`, `continuity`).                                                                                  |
| `bot_followup_schedule`                                            | Schedules a one-time delayed check-in (`delayMinutes` or `runAt`) that finishes after running once.                                                                                                                                 |
| `bot_send_message`                                                 | Sends a handoff message from one Bot to another and wakes the recipient.                                                                                                                                                            |
| `bot_delegate_task`                                                | Starts a focused task sub-thread for a Bot and posts a linked progress card in the origin chat.                                                                                                                                     |
| `bot_ask_question`                                                 | Posts a multiple-choice **Question Card** (`options`, `context`) in chat for 1-click user answers.                                                                                                                                  |
| `group_post_message`                                               | Posts a Bot message into a Group Room thread.                                                                                                                                                                                       |
| `bot_chat_delete`                                                  | Deletes one message or clears a Bot's chat history.                                                                                                                                                                                 |
| `bot_worklog_append`                                               | Adds a structured task, routine, or delegation entry to a Bot's worklog.                                                                                                                                                            |
| `bot_activate_in_conversation`                                     | Binds an Antigravity conversation to a Bot and returns its compiled prompt.                                                                                                                                                         |
| `bot_dispatch_task`                                                | Starts a Bot turn inside `gravitybot/studio` or triggers a routine by ID.                                                                                                                                                           |

---

## 2. Webhook Routines (`POST /api/webhook/:routineId`)

Trigger webhook routines from CI or external scripts using the routine's `Bearer` key (no Studio UI token needed). Payloads are capped at `256 KB` and failed auth attempts are rate-limited. By default, webhooks only run on the local loopback listener unless `allowLanWebhooks` is enabled.

### Example Request

```bash
$ curl -X POST "http://127.0.0.1:<studio-port>/api/webhook/<routineId>" \
  -H "Authorization: Bearer gbw_<your_webhook_key>" \
  -H "Content-Type: application/json" \
  -d '{"event": "release_tagged", "tag": "v0.1.0"}'
```

### Responses

| Status                  | Meaning                                                                     |
| :---------------------- | :-------------------------------------------------------------------------- |
| `200 OK`                | `{ "ok": true, "routineId": "...", "runId": "run_..." }` — routine started. |
| `401 Unauthorized`      | Missing/invalid `Bearer` key or unknown `routineId` (uniform response).     |
| `403 Forbidden`         | Webhook sent to the LAN listener while `allowLanWebhooks` is off.           |
| `409 Conflict`          | Routine is currently paused (`enabled: false`).                             |
| `413 Payload Too Large` | Request body exceeded `256 KB`.                                             |
| `429 Too Many Requests` | Too many concurrent runs (`>= 3` active) or too many failed auth attempts.  |

Rotate a routine's key anytime in Studio (**Rotate**) or via `POST /api/routines/rotate-key`.

---

## 3. Studio HTTP Routes (Token-Authenticated)

All Studio routes require `X-Sidecar-Token: <token>` or `Authorization: Bearer <token>` (`GET` endpoints also accept `?token=<token>` or the listener-scoped `HttpOnly` session cookie):

- **Health, State, Sync & Models:** `GET /healthz` (unauthenticated health & runtime probe; also probed via `node bin/gravitybot.mjs healthcheck`), `GET /api/runtime` (supports `?refresh=1`), `GET /api/version`, `GET /api/bootstrap`, `GET /api/events` (SSE), `GET /api/models`
- **File & HTML Mockup Previews:** `GET /api/artifact-info`, `GET /api/artifact-embed`
- **Chat, Topics & Questions:** `POST /api/chat/send`, `POST /api/chat/stop`, `POST /api/messages/react`, `POST /api/messages/delete`, `POST /api/messages/clear`, `POST /api/threads/mark-read`, `POST /api/threads/mark-unread`, `POST /api/threads/reorder`, `POST /api/subthreads/create`, `POST /api/subthreads/rename`, `POST /api/subthreads/delete`, `POST /api/subthreads/delegate`, `POST /api/questions/ask`, `POST /api/questions/answer`
- **Bot Computer, Browser & Takeovers:** `GET /computer`, `POST /api/computer/browser`, `GET /api/computer/live-frame`, `POST /api/computer/configure`, `POST /api/computer/thread-override`, `GET /api/computer/files`, `GET /api/computer/read`, `POST /api/computer/write`, `POST /api/computer/delete`, `POST /api/computer/copy`, `POST /api/computer/stage-browser`, `GET /api/computer/download`, `POST /api/computer/capture-screen`, `POST /api/takeovers/resolve`
- **Roster, Templates, Playbooks & Revisions:** `GET /api/templates`, `GET /api/bots/prompt-preview`, `GET /api/bots/reset-preview`, `POST /api/bots/from-template`, `POST /api/bots/restore-revision`, `POST /api/bots/upsert`, `POST /api/bots/clone`, `POST /api/bots/delete`, `POST /api/bots/reset`, `POST /api/sections/upsert`, `POST /api/sections/delete`, `POST /api/sections/reorder`, `POST /api/groups/upsert`, `POST /api/groups/delete`, `POST /api/handoff`, `POST /api/packages/export`, `POST /api/packages/import`, `POST /api/receipts/undo`
- **Memory, Library & Safety:** `GET /api/memories/search`, `POST /api/approvals/decide`, `POST /api/memories/upsert`, `POST /api/memories/confirm`, `POST /api/memories/revert`, `POST /api/memories/tidy`, `POST /api/bots/dream`, `POST /api/bots/dismiss-idea`, `POST /api/memories/delete`, `POST /api/section-memory/upsert`, `POST /api/section-memory/delete`, `POST /api/shared-memory/upsert`, `POST /api/shared-memory/delete`, `POST /api/library/pin`, `POST /api/settings/update`, `POST /api/rules/upsert`, `POST /api/rules/delete`
- **Routines:** `GET /api/routines/timeline`, `POST /api/routines/upsert`, `POST /api/routines/toggle`, `POST /api/routines/test`, `POST /api/routines/rotate-key`, `POST /api/routines/delete`
- **Antigravity Plugins & Connectors:** `GET /api/plugins/list`, `POST /api/plugins/install`, `POST /api/plugins/enable`, `GET /api/connectors/list`, `POST /api/connectors/toggle`

---

## 4. Developer CLI, `studio.local.json` & Environment Variables

```bash
$ npm run serve                        # Start standalone Server Mode on 127.0.0.1:3456
$ npm run install-plugin               # Install into Antigravity (via agy CLI or clean copy)
$ npm run install-plugin -- --link     # Contributor mode: link live working tree
$ npm run install-plugin -- --copy     # Force standalone copy install
$ npm run uninstall-plugin             # Uninstall plugin (keeps PLUGIN_DATA)
$ npm run validate                     # Run `agy plugin validate --strict .`
$ npm test                             # Run all unit, security, and Studio E2E tests
$ npm run status                       # Print PLUGIN_DATA paths, project ID, and roster counts
$ npm run sync-agents                  # Sync Bot profiles into agents/bot-*.md

# Run an isolated local preview without Antigravity
$ GRAVITYBOT_DRY_RUN=1 GRAVITYBOT_DATA_DIR=/tmp/gb-preview ANTIGRAVITY_SIDECAR_WEB_PORT=4517 node sidecars/studio/server.mjs
```

### Optional `studio.local.json` (for Secondary LAN Access)

Save at `${PLUGIN_DATA}/studio.local.json` (or repo root for local runs) to override server defaults without editing tracked files:

```json
{
  "runtime": "auto",
  "tlsCert": "",
  "tlsKey": "",
  "lanHost": "0.0.0.0",
  "lanPort": 4518,
  "lanToken": "replace-with-a-random-token-at-least-32-chars",
  "lanTlsCert": "",
  "lanTlsKey": "",
  "allowLanWebhooks": false
}
```

### Environment Variables

| Variable                          | Default                                      | Purpose                                                                                              |
| :-------------------------------- | :------------------------------------------- | :--------------------------------------------------------------------------------------------------- |
| `PLUGIN_DATA`                     | `~/.gemini/<product>/plugin_data/gravitybot` | Persistent folder for `gravitybot_state.json`, `connector_accounts.json`, `skills/`, and `computer/` |
| `ANTIGRAVITY_CONFIG_DIR`          | `~/.gemini/config`                           | Override Antigravity config root for connector discovery and installer                               |
| `GRAVITYBOT_DATA_DIR`             | `${PLUGIN_DATA}`                             | Override data directory for tests or local previews                                                  |
| `GRAVITYBOT_SKILLS_DIR`           | `${GRAVITYBOT_DATA_DIR}/skills`              | Override directory for user-created `SKILL.md` files                                                 |
| `GRAVITYBOT_COMPUTER_DIR`         | `${GRAVITYBOT_DATA_DIR}/computer`            | Override root directory for Bot Drives and Shared Team Drive                                         |
| `GRAVITYBOT_AGENTS_DIR`           | `<pluginRoot>/agents`                        | Output directory for synced `bot-*.md` profiles                                                      |
| `GRAVITYBOT_BRAIN_DIR`            | `~/.gemini/<product>/brain`                  | Override Antigravity conversation transcript root                                                    |
| `GRAVITYBOT_PROJECT_ID`           | Auto-resolved `gravitybot/studio`            | Explicit Antigravity project ID lock                                                                 |
| `GRAVITYBOT_HOST`                 | `127.0.0.1`                                  | Primary Studio listen host (non-loopback requires >= 32-char token)                                  |
| `GRAVITYBOT_PORT`                 | `0` (ephemeral; `3456` in `serve`)           | Primary Studio listen port (falls back from `ANTIGRAVITY_SIDECAR_WEB_PORT`)                          |
| `GRAVITYBOT_TOKEN`                | `""`                                         | Explicit primary Studio auth token (also reads `ANTIGRAVITY_SIDECAR_*_TOKEN`)                        |
| `GRAVITYBOT_RUNTIME`              | `auto`                                       | Runtime backend: `auto`, `cli` (`server`/`headless`), or `sidecar` (`app`)                           |
| `GRAVITYBOT_TLS_CERT`             | `""`                                         | Optional TLS certificate PEM path for HTTPS on the primary listener                                  |
| `GRAVITYBOT_TLS_KEY`              | `""`                                         | Optional TLS private key PEM path for HTTPS on the primary listener                                  |
| `GRAVITYBOT_AGY_EXE`              | `agy`                                        | Override Antigravity CLI binary path                                                                 |
| `GRAVITYBOT_CLI_MAX_WORKERS`      | `6`                                          | Max warm `agy` streaming workers in Server Mode (`1`–`32`)                                           |
| `GRAVITYBOT_CLI_IDLE_MS`          | `600000` (10m)                               | Idle timeout before closing an unused `agy` worker                                                   |
| `GRAVITYBOT_CLI_MODE`             | `auto`                                       | Execution mode passed to `agy --mode` (`auto`, `accept-edits`, `default`)                            |
| `GRAVITYBOT_LAN_HOST`             | `""`                                         | Optional secondary LAN listener host                                                                 |
| `GRAVITYBOT_LAN_PORT`             | `0`                                          | Optional secondary LAN listener port                                                                 |
| `GRAVITYBOT_LAN_TOKEN`            | `""`                                         | Required token (>= 32 chars) for the secondary LAN listener                                          |
| `GRAVITYBOT_LAN_TLS_CERT`         | `""`                                         | Optional TLS certificate path for HTTPS on the LAN listener                                          |
| `GRAVITYBOT_LAN_TLS_KEY`          | `""`                                         | Optional TLS private key path for HTTPS on the LAN listener                                          |
| `GRAVITYBOT_ALLOW_LAN_WEBHOOKS`   | `0`                                          | Set `1`/`true` to allow `POST /api/webhook/:id` on the LAN listener                                  |
| `GRAVITYBOT_ALLOWED_ORIGINS`      | `""`                                         | Comma-separated extra CORS origins allowed alongside loopback                                        |
| `GRAVITYBOT_DISABLE_LOCAL_CONFIG` | `0`                                          | Set `1` to ignore `studio.local.json`                                                                |
| `GRAVITYBOT_CHROME_PATH`          | Auto-detected Chrome/Chromium/Edge           | Explicit browser binary path for `bot_browser`                                                       |
| `GRAVITYBOT_SANDBOX_EXEC_PATH`    | `/usr/bin/sandbox-exec` (macOS)              | Override Seatbelt sandbox binary path for `bot_computer_exec`                                        |
| `GRAVITYBOT_BWRAP_PATH`           | `/usr/bin/bwrap` (Linux)                     | Override bubblewrap binary path for `bot_computer_exec`                                              |
| `GRAVITYBOT_WIN_SANDBOX_EXE`      | PowerShell / `cmd.exe` (Windows)             | Override sandboxed shell executable on Windows                                                       |
| `GRAVITYBOT_DEFAULT_MODEL`        | `gemini-4-hydrogen-medium`                   | Default model used when a Bot is set to `default`                                                    |
| `GRAVITYBOT_AVAILABLE_MODELS`     | Built-in Antigravity catalog                 | Override available models (JSON array or comma-separated `id` / `id=label`)                          |
| `GRAVITYBOT_APPROVAL_TTL_MS`      | `1740000` (29m)                              | Expiration window for pending Auto-Review approval cards                                             |
| `GRAVITYBOT_APPROVAL_WAIT_MS`     | `1740000` (29m)                              | Max synchronous wait time in `PreToolUse`                                                            |
| `GRAVITYBOT_DRY_RUN`              | `0`                                          | Simulate Bot turns locally without calling `agentapi`                                                |
| `GRAVITYBOT_REAL_CONNECTORS`      | `0`                                          | Enable real connector discovery during `GRAVITYBOT_DRY_RUN=1`                                        |

---

**More Docs:** [README](../README.md) · [Server Mode](server_mode.md) · [User Guide](user_guide.md) · [Architecture](architecture.md)
