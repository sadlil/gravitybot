# GravityBot Architecture

How GravityBot stores data, builds prompts, discovers Antigravity connectors, runs Bot Computers safely, enforces Auto-Review rules, and serves Studio—all with zero external runtime dependencies.

---

## 1. Storage, Installation & Persistence

_Files: `src/core/paths.mjs`, `src/core/installer.mjs`, `src/store/persistence.mjs`, `bin/gravitybot.mjs`_

- **Plugin Installer:** Installs through Antigravity's `agy plugin install` (from GitHub or a local folder), or copies runtime files into `~/.gemini/config/plugins/gravitybot` (`--link` creates a live symlink for development). User data lives strictly in `${PLUGIN_DATA}` so updates and uninstalls never erase Bots or chats.
- **Data Layout (`PLUGIN_DATA`):**
  - State file: `${PLUGIN_DATA}/gravitybot_state.json` (migrates legacy `<pluginRoot>/data/gravitybot_state.json` on first read)
  - Saved skills: `${PLUGIN_DATA}/skills/<slug>/SKILL.md`
  - Observed connector accounts: `${PLUGIN_DATA}/connector_accounts.json` (mode `0600`)
  - Private Bot Drives: `${PLUGIN_DATA}/computer/bots/<bot-id>/`
  - Shared Team Drive: `${PLUGIN_DATA}/computer/shared/`
- **Safe Cross-Process Writes:** Updates take a directory lock (`gravitybot_state.json.lock`) with owner verification, preserve existing state if a read hits a transient error, normalize to `SCHEMA_VERSION = 8`, bump `state.version`, and write atomically via temp file + `renameSync`.
- **Bounded History:** Studio trims older entries automatically so state stays fast—messages (`250`/thread), sub-threads (`25`/Bot), memories (`200`/Bot), archived memories (`100`), memory journal (`50`), forgotten hashes (`300`), worklogs (`150`/Bot), library items (`300`/Bot), audit events (`200`), receipts (`100`), questions (`80`), bot revisions (`15`), conversation bindings (`150`), and turns per binding (`40`).

---

## 2. Prompt Compiler, Model Catalog & Conversation Sync

_Files: `src/core/models.mjs`, `src/store/prompts.mjs`, `src/runtime/`_

- **Project Isolation & Dual Runtime (`sidecar` + `cli`):** `resolveRuntimeMode()` automatically uses **App Mode (`sidecar`)** via `execAgentApi` (locked to `gravitybot/studio` via `ANTIGRAVITY_PROJECT_ID`) when running inside the Antigravity Desktop App (`ANTIGRAVITY_LS_ADDRESS` set), and switches to **Server Mode (`cli`)** via `src/runtime/cli_driver.mjs` (`agy --input-format stream-json --output-format stream-json`) when running standalone via `gravitybot serve`. The CLI driver pools warm streaming workers up to `GRAVITYBOT_CLI_MAX_WORKERS`, serializes concurrent per-conversation turns FIFO, throttles streaming transcript syncs, non-blockingly refreshes `agy --version` probes, strips Studio auth tokens from worker environments, and mirrors `bot-*.md` profiles into the installed plugin directory. Both modes share the same prompt compiler, `gravitybot_state.json`, `gravitybot_mcp`, and `PreToolUse` / `Stop` Auto-Review hooks.
- **Model Catalog:** `src/core/models.mjs` serves the grouped Antigravity model catalog (**Gemini 4 Neon / Carbon / Hydrogen**, **Orchestrator**, **Claude Opus 5.5**, **Claude Sonnet 5.5**) via `GET /api/models`, with optional overrides from `GRAVITYBOT_DEFAULT_MODEL` and `GRAVITYBOT_AVAILABLE_MODELS`.
- **XML Prompt Compiler:** `buildBotRunPrompt` and `composeFollowUpPrompt` separate stable persona/boundary XML blocks from dynamic session context (using day-granularity timestamps to keep prompt caches warm). It includes cross-thread `recent_work`, redacted `active_routines`, connected Antigravity services, and a compact memory index. `previewBotPrompt` feeds the **Prompt size** gauge in Library.
- **Three-Tier Memory & Consolidation:** Stores Private Bot memory (`preference`, `rule`, `fact`, optional `topic` and `expiresAt`), Section memory (`person`, `decision`, `convention`, `resource`, `term`), and Workspace Shared memory (`about-you`, `convention`, `architecture`, `preference`, `resource`). Secrets are redacted before saving, BM25 scores memory search results, and Dream consolidation holds unreviewed candidates in **Noticed** until approved.
- **Thread Reuse & Recovery:** Direct chats reuse `bot.activeConversationId` until reset. A SHA-1 `personaDigest` detects edits to instructions, boundaries, skills, or memory and injects `[GravityBot Context Refresh]` on the next turn. The runtime adjusts idle timers (`transcriptIdleMs`), recovers stalled turns, reconciles stopped routines, deduplicates telemetry, and routes subagent results back to the Bot's thread.
- **Group Rooms (2–6 Bots):** Supports `everyone`, `smart` (Best match), `lead`, and `mentions` modes, per-member `pausedBotIds`, per-group Bot conversations in `group.conversations[botId]`, `lastSeenAtByBot` deltas, and `@Bot` handoffs up to `MAX_GROUP_HOPS = 4`.
- **Transcript Hydration:** `parseTranscriptTurns` reads compact `transcript.jsonl`, loads truncated steps from `transcript_full.jsonl` only when needed, records non-secret `list_plugin_accounts` observations, saves host-verified `[BROWSER_HOST_FACTS]` screenshots and visited/blocked origins into a 12-frame `computer.screenHistory`, and triggers **Sign-in / Takeover** cards when human help is needed.
- **CLI Tool Parity:** `src/runtime/transcript.mjs` and `src/approvals/policy.mjs` normalize both Antigravity App tool names (`read_file`, `write_file`, `edit_file`, `invoke_subagent`) and Antigravity CLI tool names (`view_file`, `write_to_file`, `replace_file_content`, `multi_replace_file_content`, `sed_file`, `notebook_edit`, `list_dir`, `find_by_name`, `grep_search`, `browser_subagent`, `open_browser_url`) so read-only confinement, sensitive-file blocks, sandbox boundaries, and `bot_browser` redirects behave identically across both modes.

---

## 3. Bot Computers, Chrome CDP Browser & Sandboxed Shell

_Files: `src/computer/`, `src/store/computer.mjs`_

- **Placement Modes:** Studio's **Computer** tab shows **Off** (`off`) and **Bot Computer** (`workspace`), while `browser`, `host`, and `container` remain supported via MCP and per-chat overrides.
- **OS-Sandboxed Shell (`bot_computer_exec`):**
  - **macOS:** `/usr/bin/sandbox-exec` (Seatbelt SBPL profile allowing IP-only networking when enabled and blocking Unix sockets).
  - **Linux:** `/usr/bin/bwrap` (mount, PID, and network namespaces; when networking is on, resolves `/etc/resolv.conf` via `realpath` and binds only that target file read-only so `systemd-resolved` DNS works without exposing `/run`).
  - **Windows:** Restricted PowerShell / `cmd.exe` runner with isolated `HOME`/`USERPROFILE`/`TEMP` and sanitized environment variables.
  - Commands are confined to Private Bot Drive, Shared Team Drive, and explicitly mounted host directories (`O_NOFOLLOW` + dangling-symlink checks). `PreToolUse` redirects raw `run_command` calls in `workspace` mode to `bot_computer_exec`.
- **Per-Bot Mounted Directories (`mountedDirs`):** Bots can mount up to 20 extra host folders (`rw` or `ro`) with their `bin/` directories added to `PATH`. `isBlockedMountPath` rejects `/` or drive roots, `$HOME` root and hidden dot-folders (`~/.ssh`, `~/.aws`, `~/.gemini`, etc.), OS system roots (`/etc`, `/usr`, `/bin`, `/var`, etc.), `PLUGIN_DATA`, and computer roots. Symlink-swap escapes, dangling symlinks, and `.git/hooks` traps are blocked.
- **Dedicated Chrome CDP Browser (`bot_browser`):** Studio turns always drive `src/computer/browser_engine.mjs` using an isolated Chrome profile at `${PLUGIN_DATA}/computer/bots/<botId>/browser-profile`, synced live to Studio via atomic `studio_runtime.json`. `PreToolUse` redirects `invoke_subagent(TypeName: "browser")` to `bot_browser` inside Studio sessions while letting Hub chats use Hub's native browser subagent. CDP Fetch interception blocks private/loopback/mapped-IPv6 SSRF targets, disables extensions, filters child targets, auto-dismisses JS dialogs, and cleans up browser processes and temp frames when a turn finishes without a pending takeover.

---

## 4. Antigravity Connectors Discovery & Policy Bridge

_Files: `src/core/connectors.mjs`, `src/approvals/policy.mjs`_

- **Zero-Secret Discovery:** Reads only public plugin manifests (`plugin.json`, `auth.json`, `mcp_config.json`), enabled flags in `~/.gemini/config/config.json`, CLI shims under `~/.gemini/<product>/bin`, and non-secret email labels cached in `${PLUGIN_DATA}/connector_accounts.json`. Tokens, API keys, and MCP `env` values are never read.
- **Strict Single-Command CLI Matcher:** `matchConnectorCliCommand` lets Bots run enabled OAuth plugin CLIs (such as `gmail`, `gcalendar`, `gdocs`, optionally prefixed with `AGY_ACCOUNT=...` or `AGY_UNATTENDED=...`) via Antigravity's native `run_command` in **all** modes—including **Chat only** (`off`)—so Antigravity supplies the user's OAuth session. Shell chaining (`;`, `&`, `|`, `` ` ``, `$(`, `>`, `<`, newlines) is rejected, and sends/deletes/local file transfers are tagged for Auto-Review.
- **Studio Connectors Controls:** `GET /api/connectors/list` and `POST /api/connectors/toggle` call `agy plugin enable|disable` and `agy mcp enable|disable`.

---

## 5. Auto-Review Safety Policy

_Files: `src/approvals/`, `src/hooks/lifecycle.mjs`, `src/mcp/server.mjs`_

Every bound `PreToolUse` hook call (including inherited child subagents, failing closed if a binding is missing) runs through these checks in order:

1. **Read-Only Routine Lock** (`binding.routineAccess === 'read_only'`): Allows only `read_file`, `search_web`, read-safe external MCP tools, read-only connector CLIs without local file writes, and read-only shell commands (`ls`, `cat`, `git status/log/diff/show/branch`). Denies all writes.
2. **Safe Internal MCP Tools:** Auto-approves safe `gravitybot_mcp` reads and edits. `bot_delete`, `bot_rule_delete`, `bot_rule_upsert` (`action: "allow"`), and removing `antiJobs` always ask. **Dr Eggbot** is granted cross-bot build/edit permission for crafting and auditing teammates while still gated on deletes and safety relaxations.
3. **Bot `antiJobs` ("Never do"):** Denies immediately and writes to `auditLog`.
4. **Custom `"ask"` Rules:** Pauses for approval (`canAlwaysAllow: false`).
5. **Always-Ask Critical Checks:** Pauses on `rm -rf`, `find -delete`, `git push --force`, `.env`/SSH edits, SQL `DROP`/`TRUNCATE`, and adding or upgrading `mountedDirs` (`canAlwaysAllow: false`).
6. **Custom `"allow"` Rules:** Allows matching calls (including saved `"Always allow"` decisions).
7. **Bot `approvalBoundaries` ("Ask first"):** Pauses for approval (`canAlwaysAllow: true`).
8. **Built-in Auto-Review Checks:** When `settings.autoReview` is on, pauses on `git push`, `git reset --hard`, `gh pr merge`, deploys/publishes, external `POST` calls, and mutating connector sends/deletes.

In Studio turns, `ask` posts an Approval Card (to both the Bot chat and active Group room) and waits synchronously via `Atomics.wait` until the user decides. The stdio MCP server runs tool calls concurrently so waiting approvals never block other tools.

---

## 6. Studio Sidecar, Hardened LAN Listener & File Preview Pipeline

_Files: `studio.config.mjs`, `src/studio/`, `sidecars/studio/public/`_

- **Dual-Listener Server, TLS Bridge & Security:** Loaded via `studio.config.mjs` (defaulting to loopback `127.0.0.1`), Studio binds a primary HTTP(S) listener (requiring a >= 32-char token on non-loopback hosts, plus an internal `127.0.0.1` HTTP browser bridge when primary TLS is enabled) alongside an optional secondary `lanServer` (`lanHost`, `lanPort`, `lanToken` >= 32 chars, optional `lanTlsCert`/`lanTlsKey`), and exposes an unauthenticated `GET /healthz` probe.
  - Validates `X-Sidecar-Token`, `GET`-only `?token=`, or listener-scoped `HttpOnly; SameSite=Strict` session cookies using `timingSafeEqual` over SHA-256 digests.
  - Enforces Host header checks, CORS origin checks, `Sec-Fetch-Site` CSRF checks, strict `application/json` content types on `POST`, and per-IP rate limiting (collapsing IPv6 to `/64`).
  - On the LAN listener, redacts `webhookKey` values, blocks `/_sidecar/*` and plugin installs, blocks LAN webhooks unless `allowLanWebhooks` is true, and restricts host/container mode switches, folder mounting, Auto-Review disabling, `allow` rules, and host/mount approval grants to local Studio only.
- **File & Live HTML Preview Pipeline:** `GET /api/artifact-info` and `GET /api/artifact-embed` validate that requested paths resolve inside allowed Antigravity brain dirs, Bot/Shared drives, or configured `mountedDirs` (never `browser-profile`), rewrite relative local refs inside HTML mockups to scoped `embedToken` URLs, and enforce strict sandboxing and CSP.
- **Single-Bundle Frontend:** Served with zero build steps using semantic HTML (`<search>`, `<nav>`, `<main>`, `<aside>`, `<dialog>`, `popover="auto"`), `@container` responsive rules, resilient SSE reconnect with version checks, **Google Sans** + **Fira Code** fonts, syntax highlighting (`highlight.js`), the **Connectors** popover, and the **Bot Computer Window** (`/computer`).

---

**More Docs:** [README](../README.md) · [Server Mode](server_mode.md) · [User Guide](user_guide.md) · [MCP, HTTP API & Webhooks](api_and_webhooks.md)
