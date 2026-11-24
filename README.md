<p align="left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-lockup-dark.svg" />
    <img src="assets/logo-lockup.svg" alt="GravityBot — Persistent AI teammates, built natively for Antigravity" height="76" />
  </picture>
</p>

# GravityBot

**Persistent AI teammates, built natively for Antigravity — with zero external runtime dependencies.**

[Quick Start](#quick-start) · [User Guide](docs/USER_GUIDE.md) · [Walkthrough](#studio-walkthrough) · [Capabilities](#what-gravitybot-gives-you) · [Engineering](#engineering-highlights) · [Architecture](docs/ARCHITECTURE.md) · [API & Webhooks](docs/API_AND_WEBHOOKS.md)

---

GravityBot turns Antigravity into a calm, persistent workspace of AI teammates scoped to `gravitybot/studio`. Instead of re-explaining your conventions in disposable chats, you create a roster of Bots—each with its own role, model tier, multi-tier memory, reusable `/skills`, schedules, and Auto-Review boundaries—and collaborate with them in 1:1 threads or multi-Bot rooms.

![GravityBot Studio workspace showing pinned teammates, collapsible sections, scheduled receipt card, and inline Auto-Review approval card](docs/screenshots/hero.png)

---

## Quick Start

### 1. Link the Plugin

GravityBot runs pure Node.js ESM (`Node 20+`) with **zero** third-party `npm` dependencies. Link your checkout into Antigravity's global plugins directory:

```bash
ln -s /path/to/gravitybot ~/.gemini/config/plugins/gravitybot
```

Or from inside your repository directory:

```bash
ln -s "$(pwd)" ~/.gemini/config/plugins/gravitybot
```

Antigravity automatically discovers `plugin.json`, `mcp_config.json`, `hooks.json`, `rules/AGENTS.md`, `skills/gravitybot/SKILL.md`, and `sidecars/studio/sidecar.json` without restarting.

Verify resolved paths and project binding anytime:

```bash
npm run status
```

### 2. Open GravityBot Studio

Launch Studio from any of three native Antigravity surfaces:

- **Aux Pane (`+` menu):** **GravityBot** (`/`)
- **Left Sidebar:** **GravityBot** (`/sidebar`)
- **Any Antigravity chat:** `[Open GravityBot Studio](sidecar://gravitybot/studio/)`

### 3. Hatch Your First Teammate

1. **Start from a blank Bot (`⌘N`):** Pick one of 11 vector mascots and 12 accent colors, give it a name, and tell it its job right in chat.
2. **Use a Template:** Open **Bot Templates** to add one of 9 curated archetypes—including **Dr Eggbot** (who designs new Bots from rough notes and audits your roster), **Atlas** (Chief of Staff), **Vera** (Code & PR Reviewer), **Sentinel** (Security & Risk Auditor), **Pixel** (Test & QA Verifier), **Orion**, **Quill**, **Pulse**, or **Miso**.
3. **Configure via Antigravity chat:** Ask Antigravity directly (e.g., *"Create a GravityBot named Vera for PR reviews under an Engineering section"*), and GravityBot configures the teammate silently via MCP.

### 4. Local Sandbox Preview (Optional)

Preview Studio locally without connecting to Antigravity or touching your `${PLUGIN_DATA}` state:

```bash
GRAVITYBOT_DRY_RUN=1 \
GRAVITYBOT_DATA_DIR=/tmp/gb-preview \
ANTIGRAVITY_SIDECAR_WEB_PORT=4517 \
node sidecars/studio/server.mjs
```

---

## Studio Walkthrough

A live recording of GravityBot Studio in action—navigating 1:1 priority briefs, answering a 1-click Question Card, reviewing Bot memory, switching into a multi-Bot Group Room, browsing Bot Templates, opening the Schedules Hub, and toggling Dark Mode:

![GravityBot Studio walkthrough recording](docs/screenshots/walkthrough.gif)

---

## What GravityBot Gives You

### 1. Conversational Setup with Transparent Inspection

Bots start clean with no cluttered setup wizards. Tell a Bot what you want in plain language—*"focus on security reviews"*, *"remember I prefer concise diffs"*, *"always ask before deploying"*, or *"every weekday at 9am summarize open PRs"*—and it updates its own profile, rules, memories, and schedules. Every change posts an inline **Config Receipt** card with one-click **Undo**, and every field remains inspectable in the resizable Bot Details drawer.

![GravityBot Templates dialog with Dr Eggbot and eight specialist archetypes](docs/screenshots/bot-templates.png)

### 2. Calm Studio Interface (Light, Dark & Quick Search)

Built with **Google Sans** for interface clarity and **Fira Code** for code blocks and command targets, Studio organizes your workspace without visual noise:

- **Pinned 2-Column Grid & Collapsible Sections:** Pin priority Bots or Group Rooms to the top, drag-and-drop teammates into custom sections (with shared section instructions and an optional Lead Bot), and collapse what you aren't using.
- **Per-Bot Response Styles:** Bots use `Default` (`gemini-4-hydrogen-medium`), or you can switch between `Fast`, `Balanced`, `Deep`, `Pro`, `Light`, and `Ultra-light` per Bot or mid-conversation.
- **Instant Search (`⌘K`) & Find-in-Chat (`⌘F`):** Jump across Bots, topic sub-threads, saved `/skills`, schedules, and full message history in a single keystroke.

![GravityBot Dark Mode workspace showing Vera Code & PR Reviewer and Bot Details drawer](docs/screenshots/bot-workspace-dark.png)

![GravityBot Quick Search palette matching topics, skills, schedules, and messages](docs/screenshots/quick-search.png)

### 3. Group Rooms, `@Mentions` & Topic Sub-Threads

Bring 2 to 6 Bots together in a **Group Room** to collaborate in one shared transcript:

- **Four Routing Modes:** Choose **Best match** (routes automatically by expertise), **Lead only**, **@Mentions**, or **Everyone**.
- **Peer Handoffs, Grouped Pills & RoomHold:** Bots hand off tasks via `bot_send_message` and `@mention` peers (chaining up to 4 hops), rendered as centered directional handoff pills (`Message sent to …` / `Message received from …`). You can pause or resume individual members inside a room without removing them.
- **Topic Sub-Threads (`⌘T`) & Task Delegation:** Spin off focused side tasks that stay organized under the parent Bot and post linked status cards back to the main chat.

![Multi-Bot Group Room with Launch Crew collaborating and Group Details drawer](docs/screenshots/group-chat.png)

### 4. Three-Tier Memory, Reusable `/skills` & Prompt Gauge

GravityBot separates memory by scope so context stays accurate without bloating every prompt:

| Tier | Scope | Highlights |
| :--- | :--- | :--- |
| **Private Memory** | Single Bot | `preference`, `rule`, `fact` with optional topic tags, `until YYYY-MM-DD` expiries, pinning, and *Remember / Skip* review for Dream candidates |
| **Section Memory** | All Bots in a Section | Shared `person`, `decision`, `convention`, `resource`, and `term` notes |
| **Shared Memory** | Entire Workspace | Cross-team facts (`about-you`, `convention`, `architecture`, `preference`, `resource`) plus global standing guidelines |

- **Automatic Hygiene:** Built-in secret/token scrubbing blocks credentials from entering memory, BM25 relevance ranking (`bot_memory_search`) recalls the right notes on demand, and reversible Memory Journal tidy passes keep lists lean.
- **Skills (`SKILL.md`) & Library Inspector:** Save multi-step workflows as reusable `/skills` in `${PLUGIN_DATA}/skills/<slug>/SKILL.md`, toggle them per Bot, inspect files created in chat, and view compiled **Prompt size** (`KB` + estimated tokens, stable vs. volatile split) and **Previous versions** in Advanced mode.

![Bot Details Memory tab showing unreviewed noticed preferences and pinned rules](docs/screenshots/memory-panel.png)

![Bot Details Library tab showing Skills toggles, Run buttons, and Prompt size gauge](docs/screenshots/library-inspector.png)

### 5. Synchronous Auto-Review & Interactive Question Cards

GravityBot enforces safety inside Antigravity's `PreToolUse` lifecycle hook before a risky tool call executes:

1. **Read-Only Routine Confinement:** Check-in routines marked `read_only` are restricted to file reads, web search, and read-only shell inspection (`ls`, `cat`, `git status/log/diff`).
2. **Hard `"Never do"` Blocks (`antiJobs`):** Denied immediately and recorded in the audit log; removing an existing `antiJob` requires explicit approval.
3. **Critical Built-in Checks & Custom `"Ask"` Rules:** `rm -rf`, `git push --force`, `.env`/SSH key edits, and SQL `DROP`/`TRUNCATE` always pause (`Always allow` is disabled for critical checks).
4. **Bot `"Ask first"` Boundaries & Standard Auto-Review:** `git push`, `git reset --hard`, `gh pr merge`, deploys, and external sends pause synchronously (`Atomics.wait`, 29-minute TTL) with an inline **Allow once / Always allow / Don't allow** card in both 1:1 and Group chats.

When a Bot needs clarification rather than permission, it can post a 1-click **Question Card** (`bot_ask_question`) directly in the stream.

![Inline Question Card and Auto-Review Approval Card in chat](docs/screenshots/approval-and-question.png)

![Two-column Settings dialog showing Safety toggle, Custom safety rules, and Audit checks](docs/screenshots/settings-safety.png)

### 6. DST-Safe Schedules, Follow-Ups & Webhooks

Open the **Schedules Hub (`⌘R`)** or ask any Bot in plain English to automate recurring work:

- **Cron & Interval Triggers (`>= 5m`):** Evaluated in DST-safe IANA timezones with a 7-day upcoming timeline, `quietWhenIdle` (`NOTHING NEW` stays silent), continuity carryover, and auto-pause protection if a routine repeatedly fails or needs input.
- **One-Shot Follow-Ups:** Delayed check-ins (`bot_followup_schedule`) that run once and auto-complete.
- **Authenticated Webhooks:** Trigger any Bot from CI or scripts via `POST /api/webhook/<routineId>` with `Authorization: Bearer gbw_<key>`. Payloads are fenced inside `<untrusted_webhook_payload>` tags, and keys can be rotated anytime.

![Schedules Hub listing active cron, interval, and webhook routines](docs/screenshots/schedules.png)

### 7. Bot Computers, Live Browser, OS-Sandboxed Shell & Shared Drive

Every Bot gets its own dedicated Computer in Studio with a live Chrome browser, an OS-sandboxed shell terminal, and confined file storage—without needing an external Antigravity Hub window:

- **Clean Studio Control (`Off` · `Bot Computer`):** Toggle **Off** (chat & memory only) or **Bot Computer** (dedicated browser, sandboxed workspace shell, Private Bot Drive, and Shared Team Drive) right in the **Computer** drawer tab, or override per chat from the `+` composer menu (`browser`, `host`, and `container` modes remain available via MCP).
- **Interactive Computer Window (`Browser` & `Shell`) + Live Mini Viewports:** Active task chips show a live mini preview; click **Watch** (or **Open**) to launch the resizable Computer Window and switch between **Browser** (live Chrome CDP viewport, URL bar, multi-tab strip, click/scroll/type forwarding, and masked Sign-in / Payment Takeover bars) and **Shell** (live terminal stream with working directory, command output, and exit badges). Browser sessions and transient frames clean up automatically once tasks finish.
- **Cross-Platform OS-Sandboxed Shell (`bot_computer_exec`):** Shell commands in `workspace` mode run inside OS-level confinement—**macOS Seatbelt** (`sandbox-exec`), **Linux namespaces** (`bwrap`), or **Windows restricted PowerShell/cmd**—strictly scoped to the Bot's Drive and Shared Team Drive, with host secrets stripped from `env`. `PreToolUse` automatically redirects `run_command` to `bot_computer_exec`.
- **Private Bot Drive & Shared Team Drive:** Browse, upload, preview text/images, share files across Bots, and download outputs between `${PLUGIN_DATA}/computer/bots/<bot-id>/` and `${PLUGIN_DATA}/computer/shared/` directly from the **Computer** drawer tab.

![Bot Details Computer tab showing Off/Bot Computer selector, Private/Shared Drive browser, and inline file preview](docs/screenshots/computer-drawer.png)

![Expanded Bot Computer window showing live Browser viewport](docs/screenshots/computer-browser.png)

![Expanded Bot Computer window showing OS-sandboxed Shell terminal output](docs/screenshots/computer-shell.png)

### 8. Portable Team Playbooks (`.md`)

Export any single Bot, Section, or full roster from **Settings → Advanced → Share or import team (.md)** (or a Bot's **Share** button). GravityBot generates a clean Markdown playbook with an embedded `gravitybot-package` manifest—automatically stripping private conversations, memories, worklogs, and webhook secrets, and importing routines paused so you can review them before enabling.

---

## Engineering Highlights

Every subsystem in GravityBot was built from scratch in modular Node.js ESM (`src/`) to keep latency low, state durable, and runtime security strict:

- **Zero External Runtime Dependencies:** No `node_modules` required in production—HTTP server, SSE broadcasting, JSON-RPC MCP stdio server, Chrome CDP WebSocket driver, DST-safe cron parser, BM25 memory scorer, XML prompt compiler, and frontend asset bundler all run on standard Node.js built-ins.
- **OS-Sandboxed Shell & Dedicated CDP Browser (`src/computer/`):** Enforces macOS Seatbelt / Linux `bwrap` / Windows restricted execution around Bot Drives (`shell_sandbox.mjs`) and drives isolated per-Bot Chromium profiles over loopback CDP (`browser_engine.mjs`).
- **Atomic Cross-Process Persistence (`SCHEMA_VERSION = 8`):** State mutations acquire a lock directory (`gravitybot_state.json.lock`), normalize schemas, bump monotonic `state.version`, and swap via temp file + `renameSync` inside `${PLUGIN_DATA}`.
- **XML Prompt Compiler & Cache Warmth:** `src/store/prompts.mjs` partitions stable persona/boundary XML from volatile session context with day-granularity timestamps to keep prompt caches warm, while SHA-1 `personaDigest` tracking injects `[GravityBot Context Refresh]` deltas whenever a Bot is updated mid-conversation.
- **Cached Transcript Hydration & Cross-Process SSE:** `src/runtime/transcript.mjs` parses compact `transcript.jsonl` first, hydrates only `truncated_fields` from `transcript_full.jsonl`, caches by `mtimeMs:size`, and `src/studio/server.mjs` broadcasts external state changes live over SSE.
- **Configurable Authenticated Studio Server (`studio.config.mjs`):** Binds to `127.0.0.1` by default (refusing non-loopback `GRAVITYBOT_HOST` unless an auth token is configured), validates `X-Sidecar-Token` / `?token=` via `timingSafeEqual`, supports `GRAVITYBOT_ALLOWED_ORIGINS`, and restricts `/_sidecar/*` bridge calls to bound `gravitybot/studio` conversations.
- **Automated Verification:** Covered by 55 unit and end-to-end tests across 12 suites in `test/*.test.mjs` (`store`, `memory`, `prompts`, `approvals`, `routines`, `packages`, `runtime`, `computer`, `shell_sandbox`, `studio_config`, and `studio.e2e`).

---

## Keyboard Shortcuts & CLI

<details>
<summary><strong>Keyboard Shortcuts (press <code>⌘ /</code> in Studio)</strong></summary>

| Shortcut | Action |
| :--- | :--- |
| `⌘ K` | Quick Search across Bots, sections, topics, skills, schedules, and messages |
| `⌘ F` | Find in current chat |
| `⌘ N` | Create New Bot |
| `⌘ T` | New topic sub-thread |
| `⇧ ⌘ N` | New Group chat |
| `⌘ B` | Toggle left sidebar |
| `⌘ R` | Open Schedules Hub |
| `⌘ ⇧ I` | Toggle Bot Details drawer |
| `⌘ ,` | Open Settings |
| `⌘ [` / `⌘ ]` | Previous / next conversation |

</details>

<details>
<summary><strong>CLI Commands & Environment Variables</strong></summary>

```bash
npm test              # Run all 55 unit and E2E tests
npm run status        # Print PLUGIN_DATA paths, studio project ID, and roster counts
npm run sync-agents   # Sync Bot profiles into agents/bot-*.md
```

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `PLUGIN_DATA` | `~/.gemini/<product>/plugin_data/gravitybot` | Persistent directory for `gravitybot_state.json`, `skills/`, and `computer/` |
| `GRAVITYBOT_DATA_DIR` | `${PLUGIN_DATA}` | Override state directory for tests or isolated previews |
| `GRAVITYBOT_SKILLS_DIR` | `${GRAVITYBOT_DATA_DIR}/skills` | Override directory for user-taught `SKILL.md` files |
| `GRAVITYBOT_AGENTS_DIR` | `<pluginRoot>/agents` | Output directory for synced `bot-*.md` profiles |
| `GRAVITYBOT_BRAIN_DIR` | `~/.gemini/<product>/brain` | Override Antigravity conversation transcript root |
| `GRAVITYBOT_PROJECT_ID` | Auto-resolved `gravitybot/studio` | Explicit Antigravity project ID lock |
| `GRAVITYBOT_HOST` | `127.0.0.1` | Studio HTTP listen host (non-loopback requires a token) |
| `GRAVITYBOT_PORT` | `0` (ephemeral) | Studio HTTP listen port (falls back from `ANTIGRAVITY_SIDECAR_WEB_PORT`) |
| `GRAVITYBOT_ALLOWED_ORIGINS` | `""` | Comma-separated extra CORS origins allowed alongside loopback |
| `GRAVITYBOT_DEFAULT_MODEL` | `gemini-4-hydrogen-medium` | Default model when a Bot is set to `default` |
| `GRAVITYBOT_APPROVAL_TTL_MS` | `1740000` (29m) | Expiration window for pending Auto-Review approval cards |
| `GRAVITYBOT_APPROVAL_WAIT_MS` | `1740000` (29m) | Max synchronous hook wait time in `PreToolUse` |
| `GRAVITYBOT_DRY_RUN` | `0` | Simulate Bot turns locally without invoking `agentapi` |

</details>

---

## Documentation

- **[User Guide](docs/USER_GUIDE.md)** — Step-by-step workflows for training Bots, using Bot Computers & Drives, running Group Rooms, authoring `/skills`, managing Auto-Review rules, setting up webhooks, and backing up `${PLUGIN_DATA}`.
- **[Architecture](docs/ARCHITECTURE.md)** — Storage layout, Bot Computer sandbox & browser engine, XML prompt compilation, transcript caching, group routing, and Auto-Review policy precedence.
- **[MCP, HTTP API & Webhooks](docs/API_AND_WEBHOOKS.md)** — All 32 `gravitybot_mcp` tools, Studio HTTP routes, and authenticated webhook integration.
