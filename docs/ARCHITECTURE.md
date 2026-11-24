# GravityBot Architecture

GravityBot integrates across five native Antigravity surfaces while keeping zero external runtime dependencies.

## 1. Storage & Persistence (`src/core/paths.mjs`, `src/store/persistence.mjs`)

- **Data Root (`PLUGIN_DATA`):** Runtime state lives at `${PLUGIN_DATA}/gravitybot_state.json`, user-created skills at `${PLUGIN_DATA}/skills/<slug>/SKILL.md`, private Bot drives at `${PLUGIN_DATA}/computer/bots/<bot-id>/`, and the cross-team shared drive at `${PLUGIN_DATA}/computer/shared/` (resolving automatically across `antigravity`, `antigravity-ide`, and `antigravity-cli`). Legacy state in `<pluginRoot>/data/gravitybot_state.json` migrates automatically on first read.
- **Atomic Cross-Process Writes:** State mutations acquire a directory lock (`gravitybot_state.json.lock`), normalize against `SCHEMA_VERSION = 8`, increment `state.version`, and write via temporary file + atomic `renameSync`.
- **Bounded Collections:** Messages (`250`/thread), sub-threads (`25`/Bot), memories (`200`/Bot), archived memories (`100`), memory journal (`50`), forgotten hashes (`300`), worklogs (`150`/Bot), library items (`300`/Bot), audit events (`200`), receipts (`100`), questions (`80`), bot revisions (`15`), conversation bindings (`150`), and turns per binding (`40`) are automatically bounded.

## 2. Prompt Compilation, Memory & Conversation Sync (`src/store/prompts.mjs`, `src/runtime/`)

- **Project Isolation:** `execAgentApi` resolves the `gravitybot/studio` project ID and sets `ANTIGRAVITY_PROJECT_ID` on every `agentapi` call.
- **XML Prompt Compiler (`buildBotRunPrompt` & `composeFollowUpPrompt`):** Partitions stable persona/boundary sections from volatile session context with day-granularity timestamps so prompt caches stay warm, splits bare / volatile-only / stable-changed / 8-turn re-anchor updates, and includes cross-thread `recent_work` briefs, redacted `active_routines`, and a compact memory topic index. `previewBotPrompt` powers the Studio Library **Prompt size** gauge.
- **Three-Tier Memory & Dream Consolidation:** Supports Private Bot memory (`preference`, `rule`, `fact`, optional `topic` and `expiresAt`), Section memory (`person`, `decision`, `convention`, `resource`, `term`), and Workspace Shared memory (`about-you`, `convention`, `architecture`, `preference`, `resource`). Secret redaction prevents credential persistence; BM25 scoring ranks relevant recall; Dream consolidation stages unreviewed candidates until confirmed by the user.
- **Thread Reuse, Async Subagents & Dynamic Persona Refresh:** Direct Bot chats reuse `bot.activeConversationId` (`send-message`) until reset. A SHA-1 `personaDigest` tracks changes to instructions, boundaries, skills, and memories; whenever edited, the next turn injects a `[GravityBot Context Refresh]` delta automatically. The `Stop` hook tracks child subagent completions so async subagent replies propagate back to the parent Bot thread cleanly.
- **Group Chats (2–6 Bots):** Supports `smart` (Best match), `lead`, `mentions`, and `everyone` responder modes, per-member `pausedBotIds`, per-group conversations in `group.conversations[botId]`, `lastSeenAtByBot` deltas, and `@Bot` handoffs chained up to `MAX_GROUP_HOPS = 4`.
- **Cached Transcript Hydration & Live Browser Telemetry:** `parseTranscriptTurns` reads compact `transcript.jsonl` first, hydrates only truncated steps (`truncated_fields`) from `transcript_full.jsonl`, extracts host-verified `[BROWSER_HOST_FACTS]` screenshots, visited tab origins, and blocked sign-in/payment origins into bounded 12-frame `computer.screenHistory`, and surfaces inline **Sign-in / Takeover** cards when human handoff is required.

## 2.5 Bot Computers, Chrome CDP Browser, OS-Sandboxed Shell & Placement Boundaries (`src/computer/`, `src/store/computer.mjs`, `src/approvals/policy.mjs`)

- **Placement Modes (`Works on`):** Studio's **Computer** drawer tab exposes a streamlined **Off** vs **Bot Computer** (`workspace`) selector (while `off`, `browser`, `workspace`, `host`, and `container` placement modes remain available via MCP and per-chat `computerOverride`).
- **OS-Sandboxed Shell (`src/computer/shell_sandbox.mjs`, `bot_computer_exec`):** Commands run inside OS-level confinement—macOS Seatbelt (`sandbox-exec`), Linux `bwrap` namespaces, or Windows restricted PowerShell/cmd—confined strictly to Private Bot Drive + Shared Team Drive with sanitized environment variables. `PreToolUse` automatically redirects `run_command` in `workspace` mode to `bot_computer_exec`.
- **Deterministic Bot Computer Browser (`bot_browser`):** Studio-managed turns always drive `src/computer/browser_engine.mjs` (an isolated headless Chrome/Chromium profile inside `${PLUGIN_DATA}/computer/bots/<botId>/browser-profile` bridged live to Studio via `studio_runtime.json`), enforced deterministically by `PreToolUse` so `invoke_subagent(TypeName: "browser")` is redirected to `bot_browser` before any subagent spawns (while foreground Antigravity Hub conversations continue using Hub's built-in `browser` subagent). Once a turn finishes without a pending Sign-in Takeover, `cleanupBotBrowserSession` closes the browser process and removes temporary preview screenshots while preserving saved deliverables.
- **Browser Sandbox Staging:** Files staged in Studio or via `bot_computer_files` (`action: "stage_browser"`) are also synced into `<brainDir>/<conversationId>/browser_sandbox/{uploads,references}` for external Hub-based conversations.

## 3. Auto-Review Safety Policy (`src/approvals/`, `src/hooks/lifecycle.mjs`)

Every bound `PreToolUse` event is evaluated in strict precedence order:

1. **Read-Only Routine Confinement** (`binding.routineAccess === 'read_only'`) -> allows only `read_file`, `search_web`, read-safe MCP lookups, and read-only shell inspection (`ls`, `cat`, `git status/log/diff/show/branch`); denies everything else.
2. **Internal Read/Config Safe Tools** -> `allow` (returned as `auto_approve` for vetted `gravitybot_mcp` calls under Antigravity's Default preset; note that `bot_delete`, `bot_rule_delete`, `bot_rule_upsert` with `action: "allow"`, and removing existing `antiJobs` still require explicit approval).
3. **Bot `antiJobs` ("Never do")** -> `deny` immediately and log to `auditLog`.
4. **Custom `"ask"` Rules** -> `ask` (`canAlwaysAllow: false`).
5. **Always-Require Built-in Checks** (`rm -rf` / `find -delete`, `git push --force` / `+branch`, `.env` / SSH keys, SQL `DROP` / `TRUNCATE`) -> `ask` (`canAlwaysAllow: false`).
6. **Custom `"allow"` Rules** (including saved `"Always allow"` decisions) -> `allow`.
7. **Bot `approvalBoundaries` ("Ask first")** -> `ask` (`canAlwaysAllow: true`).
8. **Standard Built-in Auto-Review Checks** (`git push`, `git reset --hard`, `gh pr merge`, `deploy` / `publish`, external sends / `curl -X POST`) -> `ask` when `settings.autoReview` is enabled.

In Studio-managed turns, `ask` posts an inline Approval Card (to both the Bot's 1:1 thread and active Group thread) and waits synchronously via `Atomics.wait` until the user clicks **Allow once**, **Always allow**, **Don't allow**, or **Stop**.

## 4. Studio Sidecar Server & UI (`studio.config.mjs`, `src/studio/`, `sidecars/studio/public/`)

- **Security & Configuration:** Configured via `studio.config.mjs` (defaulting to `127.0.0.1`, refusing non-loopback `GRAVITYBOT_HOST` without an auth token), validates `X-Sidecar-Token` / `?token=` with `timingSafeEqual` on all `/api/*` and `/_sidecar/*` routes, enforces loopback + `GRAVITYBOT_ALLOWED_ORIGINS` CORS, and restricts `/_sidecar/*` bridge calls to bound conversations.
- **Frontend:** Single-request inline bundle combining accessible landmarks (`<search>`, `<nav>`, `<main>`, `<aside>`, `<dialog closedby="any">`, `popover="auto"`), container queries (`@container`), **Google Sans** UI typography, **Fira Code** code/command blocks, and a dual-tab **Bot Computer** window (**Browser** + **Shell**) plus `/computer` pop-out view.
