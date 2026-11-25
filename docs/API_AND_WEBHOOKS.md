# GravityBot MCP, HTTP API & Webhooks Reference

## 1. MCP Tools (`gravitybot_mcp`)

All 32 tools are registered via `mcp_config.json` over JSON-RPC 2.0 stdio (dispatched concurrently so long-running calls never block other tools):

| Tool | Purpose |
| :--- | :--- |
| `bot_roster_list` | Lists Bots, sections, groups, shared memory, custom rules, skills, routines, computer state, and pending approvals. |
| `bot_profile_upsert` | Creates or updates a Bot (`name`, `label`, `instructions`, `mascot`, `color`, `sectionId`, `pinned`, `model`, `antiJobs`, `approvalBoundaries`, `notifications`, `skills`, `tools`). |
| `bot_profile_clone` | Duplicates an existing Bot's persona and routines into a new Bot with a fresh chat and memory. |
| `bot_delete` | Deletes a Bot and cleans up its routines, approvals, takeovers, and bindings (gated by Auto-Review). |
| `bot_computer_configure` | Configures a Bot's `"Works on"` computer mode (`off`, `browser`, `workspace`, `host`, `container`), `allowedPaths`, or `containerTarget` with reversible Undo receipts (privilege escalations pause for Auto-Review). |
| `bot_computer_files` | Lists, reads, writes, deletes, copies, or stages browser-upload files across a Bot's Private Drive (`scope: "bot"`) and the Shared Team Drive (`scope: "shared"`). |
| `bot_computer_exec` | Executes a shell command inside the Bot's OS-sandboxed environment (macOS Seatbelt, Linux `bwrap`, or Windows restricted shell) confined to Bot Drive and Shared Team Drive. |
| `bot_browser` | Drives the Bot's dedicated Chrome CDP browser (`open`, `snapshot`, `click`, `dblclick`, `type`, `press`, `scroll`, `back`, `forward`, `reload`, `tabs`, `new_tab`, `switch_tab`, `status`, `close`) headless without requiring an Antigravity Hub window, sharing the live viewport with Studio's Computer Window. |
| `bot_section_upsert` / `bot_section_delete` | Creates, renames, sets shared instructions/lead Bot, collapses, or removes sidebar sections. |
| `bot_memory_add` / `bot_memory_search` / `bot_memory_delete` | Manages per-Bot durable memories (`preference`, `rule`, `fact`, optional `topic` and `expiresAt`) and searches across all tiers using BM25 ranking. |
| `section_memory_upsert` / `section_memory_delete` | Manages shared facts (`person`, `decision`, `convention`, `resource`, `term`) scoped to a sidebar Section. |
| `shared_memory_upsert` / `shared_memory_delete` | Manages workspace facts (`about-you`, `convention`, `architecture`, `preference`, `resource`) shared across every Bot. |
| `bot_rule_upsert` / `bot_rule_delete` | Manages Auto-Review rules (`ask` or `allow`; adding `allow` rules and deleting rules require user approval). |
| `bot_skill_save` | Writes a reusable `SKILL.md` workflow to `${PLUGIN_DATA}/skills/<slug>/SKILL.md` and assigns it to Bots. |
| `bot_routine_upsert` / `bot_routine_toggle` / `bot_routine_delete` | Creates, updates, pauses/resumes, or deletes cron (`>= 5m`), interval, once, or webhook routines (with `read_only`, `quietWhenIdle`, and `continuity` options). |
| `bot_followup_schedule` | Schedules a one-time delayed follow-up check-in (`delayMinutes` or `runAt`) that auto-completes after running once. |
| `bot_send_message` | Hands off work from one Bot to another and wakes the recipient. |
| `bot_delegate_task` | Spawns a dedicated task sub-thread for a Bot and posts a linked progress card in the origin chat. |
| `bot_ask_question` | Posts an interactive multiple-choice Question Card (`options`, `context`) in chat for 1-click user replies. |
| `group_post_message` | Posts a message from a Bot into a group thread. |
| `bot_chat_delete` | Deletes a single message or clears a Bot's chat history. |
| `bot_worklog_append` | Logs a structured task/routine/delegation entry on a Bot's worklog. |
| `bot_activate_in_conversation` | Binds an active Antigravity conversation to a Bot and returns its compiled persona prompt. |
| `bot_dispatch_task` | Launches a Bot turn inside `gravitybot/studio` or triggers a routine by ID. |

## 2. Webhook Routines (`POST /api/webhook/:routineId`)

Webhook routines can be triggered by local scripts, CI tunnels, or external hooks without a sidecar UI token by presenting the routine's `Bearer` key. Payloads are capped at `256 KB` and failed auth attempts are rate-limited.

### Request

```bash
curl -X POST "http://127.0.0.1:<studio-port>/api/webhook/<routineId>" \
  -H "Authorization: Bearer gbw_<your_webhook_key>" \
  -H "Content-Type: application/json" \
  -d '{"event": "release_tagged", "tag": "v0.1.0"}'
```

### Responses

| Status | Meaning |
| :--- | :--- |
| `200 OK` | `{ "ok": true, "routineId": "...", "runId": "run_..." }` — routine turn launched. |
| `401 Unauthorized` | Missing/invalid `Bearer` webhook key or unknown `routineId` (uniform response). |
| `409 Conflict` | Routine is currently paused (`enabled: false`). |
| `413 Payload Too Large` | Request body exceeded `256 KB`. |
| `429 Too Many Requests` | Too many concurrent webhook runs (`>= 3` active) or repeated auth failures. |

Rotate a routine's key anytime from the Routine dialog in Studio (**Rotate**) or via `POST /api/routines/rotate-key`.

## 3. Studio HTTP Routes (Token-Authenticated)

All Studio UI routes require `X-Sidecar-Token: <token>` (`GET` endpoints also accept `?token=<token>`):

- **State & Sync:** `GET /api/version`, `GET /api/bootstrap`, `GET /api/events` (SSE)
- **Chat, Sub-threads & Questions:** `POST /api/chat/send`, `POST /api/chat/stop`, `POST /api/messages/react`, `POST /api/messages/delete`, `POST /api/messages/clear`, `POST /api/threads/mark-read`, `POST /api/threads/mark-unread`, `POST /api/threads/reorder`, `POST /api/subthreads/create`, `POST /api/subthreads/rename`, `POST /api/subthreads/delete`, `POST /api/subthreads/delegate`, `POST /api/questions/ask`, `POST /api/questions/answer`
- **Bot Computer, Interactive Browser & Takeovers:** `GET /computer`, `POST /api/computer/browser`, `GET /api/computer/live-frame`, `POST /api/computer/configure`, `POST /api/computer/thread-override`, `GET /api/computer/files`, `GET /api/computer/read`, `POST /api/computer/write`, `POST /api/computer/delete`, `POST /api/computer/copy`, `POST /api/computer/stage-browser`, `GET /api/computer/download`, `POST /api/computer/capture-screen`, `POST /api/takeovers/resolve`
- **Roster, Templates, Playbooks & Revisions:** `GET /api/templates`, `GET /api/bots/prompt-preview`, `GET /api/bots/reset-preview`, `POST /api/bots/from-template`, `POST /api/bots/restore-revision`, `POST /api/bots/upsert`, `POST /api/bots/clone`, `POST /api/bots/delete`, `POST /api/bots/reset`, `POST /api/sections/upsert`, `POST /api/sections/delete`, `POST /api/sections/reorder`, `POST /api/groups/upsert`, `POST /api/groups/delete`, `POST /api/handoff`, `POST /api/packages/export`, `POST /api/packages/import`, `POST /api/receipts/undo`
- **Memory, Library & Safety:** `GET /api/memories/search`, `POST /api/approvals/decide`, `POST /api/memories/upsert`, `POST /api/memories/confirm`, `POST /api/memories/revert`, `POST /api/memories/tidy`, `POST /api/bots/dream`, `POST /api/bots/dismiss-idea`, `POST /api/memories/delete`, `POST /api/section-memory/upsert`, `POST /api/section-memory/delete`, `POST /api/shared-memory/upsert`, `POST /api/shared-memory/delete`, `POST /api/library/pin`, `POST /api/settings/update`, `POST /api/rules/upsert`, `POST /api/rules/delete`
- **Routines:** `GET /api/routines/timeline`, `POST /api/routines/upsert`, `POST /api/routines/toggle`, `POST /api/routines/test`, `POST /api/routines/rotate-key`, `POST /api/routines/delete`
- **Antigravity Plugins & Connectors:** `GET /api/plugins/list`, `POST /api/plugins/install`, `POST /api/plugins/enable`, `GET /api/connectors/list`, `POST /api/connectors/toggle`

## 4. Developer CLI, Installer, Dry-Run & Environment Overrides

```bash
npm run install-plugin               # Install into Antigravity (uses `agy plugin install` or clean copy)
npm run install-plugin -- --link     # Contributor mode: link live working tree
npm run install-plugin -- --copy     # Force standalone copy install
npm run uninstall-plugin             # Uninstall plugin (preserves PLUGIN_DATA)
npm run validate                     # Run `agy plugin validate --strict .`
npm test                             # Run unit, security, and Studio E2E tests
npm run status                       # Print resolved PLUGIN_DATA paths, project ID, and roster counts
npm run sync-agents                  # Sync Bot profiles into agents/bot-*.md

# Isolated local preview without Antigravity
GRAVITYBOT_DRY_RUN=1 GRAVITYBOT_DATA_DIR=/tmp/gb-preview ANTIGRAVITY_SIDECAR_WEB_PORT=4517 node sidecars/studio/server.mjs
```

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `PLUGIN_DATA` | `~/.gemini/<product>/plugin_data/gravitybot` | Persistent directory for `gravitybot_state.json`, `connector_accounts.json`, `skills/`, and `computer/` |
| `ANTIGRAVITY_CONFIG_DIR` | `~/.gemini/config` | Override Antigravity config root for connector discovery and installer testing |
| `GRAVITYBOT_DATA_DIR` | `${PLUGIN_DATA}` | Override state directory for tests or isolated previews |
| `GRAVITYBOT_SKILLS_DIR` | `${GRAVITYBOT_DATA_DIR}/skills` | Override directory for user-taught `SKILL.md` files |
| `GRAVITYBOT_COMPUTER_DIR` | `${GRAVITYBOT_DATA_DIR}/computer` | Override root directory for Bot Drives and Shared Team Drive |
| `GRAVITYBOT_AGENTS_DIR` | `<pluginRoot>/agents` | Output directory for synced `bot-*.md` profiles |
| `GRAVITYBOT_BRAIN_DIR` | `~/.gemini/<product>/brain` | Override Antigravity conversation transcript root |
| `GRAVITYBOT_PROJECT_ID` | Auto-resolved `gravitybot/studio` | Explicit Antigravity project ID lock |
| `GRAVITYBOT_HOST` | `127.0.0.1` | Studio HTTP listen host (`studio.config.mjs`; non-loopback requires a token) |
| `GRAVITYBOT_PORT` | `0` (ephemeral) | Studio HTTP listen port (falls back from `ANTIGRAVITY_SIDECAR_WEB_PORT`) |
| `GRAVITYBOT_TOKEN` | `""` | Explicit Studio auth token (also reads `ANTIGRAVITY_SIDECAR_*_TOKEN`) |
| `GRAVITYBOT_ALLOWED_ORIGINS` | `""` | Comma-separated extra CORS origins allowed alongside loopback |
| `GRAVITYBOT_CHROME_PATH` | Auto-detected Chrome/Chromium/Edge | Explicit browser binary path for `bot_browser` CDP engine |
| `GRAVITYBOT_SANDBOX_EXEC_PATH` | `/usr/bin/sandbox-exec` (macOS) | Override Seatbelt sandbox binary path for `bot_computer_exec` |
| `GRAVITYBOT_BWRAP_PATH` | `/usr/bin/bwrap` (Linux) | Override bubblewrap binary path for `bot_computer_exec` |
| `GRAVITYBOT_WIN_SANDBOX_EXE` | PowerShell / `cmd.exe` (Windows) | Override sandboxed shell wrapper executable on Windows |
| `GRAVITYBOT_DEFAULT_MODEL` | `gemini-4-hydrogen-medium` | Default model when a Bot is set to `default` |
| `GRAVITYBOT_APPROVAL_TTL_MS` | `1740000` (29m) | Expiration window for pending Auto-Review approval cards |
| `GRAVITYBOT_APPROVAL_WAIT_MS` | `1740000` (29m) | Max synchronous hook wait time in `PreToolUse` |
| `GRAVITYBOT_DRY_RUN` | `0` | Simulate Bot turns locally without invoking `agentapi` |
| `GRAVITYBOT_REAL_CONNECTORS` | `0` | Allow real connector discovery during `GRAVITYBOT_DRY_RUN=1` previews |
