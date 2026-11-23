<p align="left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-lockup-dark.svg" />
    <img src="assets/logo-lockup.svg" alt="GravityBot — Persistent AI teammates, built natively for Antigravity" height="84" />
  </picture>
</p>

# GravityBot

**Persistent AI teammates, built natively for Antigravity.**

Create a Bot, tell it its job in plain language, and collaborate with it over time inside a calm, focused Studio — without forms, templates, or configuration clutter.

## Key Capabilities

- **Conversational configuration + transparent inspection:** Bots run on Antigravity's fast, lightweight **Gemini 4 Hydrogen (Low)** (`gemini-4-hydrogen-low`) model by default and maintain their own role, memory, custom approval rules, skills, and schedules directly from chat — while every instruction, model tier, boundary, memory, skill, worklog entry, and audit event stays inspectable and editable in Studio.
- **Organized roster:** Starts clean with zero pre-created Bots. Group teammates into **collapsible, reorderable sections**, **pin & highlight** priority Bots and Group chats (2–6 members), and search across Bots, skills, routines, and messages via `⌘K`.
- **Native Gemini visual identity:** Crisp vector iconography, **Google Sans** UI typography paired with **Fira Code** for code blocks and command targets, and five Gemini-inspired Bot avatars (`gemini`, `twin`, `nova`, `bloom`, `hex`).
- **Scoped to `gravitybot/studio` & persisted in `PLUGIN_DATA`:** Every Bot conversation runs inside Antigravity's dedicated `gravitybot/studio` project, while runtime state (`gravitybot_state.json`) and user-taught skills persist safely in Antigravity's `${PLUGIN_DATA}` directory across plugin updates.
- **Auto-Review safety:** Destructive commands, force pushes, deploys, credential edits, external sends, and rule-relaxing actions pause automatically with inline **Allow once / Always allow / Deny** approval cards in both 1:1 and Group chats.
- **Cron & Webhook routines:** Schedule recurring tasks (`>= 5m` cadence, DST-safe IANA timezones) or trigger Bots from external webhooks with `Bearer` token authentication and key rotation.

## Installation & Usage

Link or install the plugin into your global Antigravity plugins directory:

```bash
ln -s /path/to/gravitybot ~/.gemini/config/plugins/gravitybot
```

Antigravity automatically discovers `plugin.json`, `mcp_config.json`, `hooks.json`, `rules/AGENTS.md`, `skills/gravitybot/SKILL.md`, and `sidecars/studio/sidecar.json` without a restart.

Open Studio from:
- **Chat pill:** `[Open GravityBot Studio](sidecar://gravitybot/studio/)`
- **Aux Pane (`+` menu):** **GravityBot** (`/`)
- **Left Sidebar:** **GravityBot** (`/sidebar`)

## Modular Architecture

```text
gravitybot/
├── plugin.json                # Antigravity plugin manifest & starter prompts
├── mcp_config.json            # MCP stdio server registration
├── hooks.json                 # Lifecycle hooks (SessionStart, PreInvocation, PreToolUse, Stop)
├── rules/AGENTS.md            # Concise always-on Antigravity directives
├── skills/gravitybot/SKILL.md # On-demand orchestration & troubleshooting guide
├── assets/                    # Brand logo, lockups, favicon.svg, PNG app icons (16–1024px), & GravityBot.icns
├── bin/gravitybot.mjs         # Maintenance CLI (sync-agents, status)
├── hooks/                     # Fail-safe hook runner & entrypoint
├── mcp/server.mjs             # MCP stdio entrypoint
├── src/
│   ├── core/                  # Constants, PLUGIN_DATA paths, project scoping, utilities
│   ├── store/                 # Atomic persistence, Bots, Sections, Groups, Messages, Memory, Skills, Prompts
│   ├── routines/              # DST-safe cron parser, interval guard, routine CRUD, scheduler
│   ├── approvals/             # Auto-Review risk policy & approval card service
│   ├── runtime/               # Antigravity executor, cached transcript parser, agent sync, dry-run engine
│   ├── hooks/                 # Lifecycle hook logic & dynamic persona refresh
│   ├── mcp/                   # 20 MCP tool definitions & JSON-RPC dispatcher
│   └── studio/                # Authenticated HTTP server, API routes, inline asset bundler
├── sidecars/studio/
│   ├── sidecar.json           # Antigravity sidecar manifest (Aux Pane & Sidebar)
│   ├── server.mjs             # Sidecar server entrypoint
│   └── public/                # Accessible HTML shell, Google Sans + Fira Code CSS, modular JS (js/*.js)
├── docs/                      # Deep-dive Architecture & API/Webhook references
└── test/                      # Hermetic unit & end-to-end test suite
```

See [ARCHITECTURE.md](docs/ARCHITECTURE.md) for data flow, storage, transcript sync, and Auto-Review precedence, and [API_AND_WEBHOOKS.md](docs/API_AND_WEBHOOKS.md) for MCP tools, HTTP endpoints, and webhook integration.

## CLI & Development

Zero external npm dependencies (Node.js ESM only):

```bash
# Run the full unit and end-to-end test suite
npm test

# Inspect resolved PLUGIN_DATA paths, Studio project ID, and roster counts
npm run status

# Sync user Bot profiles into agents/bot-*.md
npm run sync-agents

# Preview GravityBot Studio locally in isolated dry-run mode
GRAVITYBOT_DRY_RUN=1 GRAVITYBOT_DATA_DIR=/tmp/gb-dev ANTIGRAVITY_SIDECAR_WEB_PORT=4517 node sidecars/studio/server.mjs
```

## Environment Variables

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `PLUGIN_DATA` | `~/.gemini/<product>/plugin_data/gravitybot` | Persistent directory for `gravitybot_state.json` and user `skills/` |
| `GRAVITYBOT_DATA_DIR` | `${PLUGIN_DATA}` | Explicit override for state directory (tests & isolated dev) |
| `GRAVITYBOT_SKILLS_DIR` | `${GRAVITYBOT_DATA_DIR}/skills` | Explicit override for user-taught `SKILL.md` files |
| `GRAVITYBOT_AGENTS_DIR` | `<pluginRoot>/agents` | Output directory for synced `bot-*.md` subagent profiles |
| `GRAVITYBOT_BRAIN_DIR` | `~/.gemini/<product>/brain` | Override for Antigravity conversation transcript directory |
| `GRAVITYBOT_PROJECT_ID` | Auto-resolved `gravitybot/studio` | Explicit Antigravity project ID lock |
| `GRAVITYBOT_DEFAULT_MODEL` | `gemini-4-hydrogen-low` | Default model when a Bot is set to `auto` |
| `GRAVITYBOT_APPROVAL_TTL_MS` | `1740000` (29m) | Expiration window for pending Auto-Review approval cards |
| `GRAVITYBOT_APPROVAL_WAIT_MS` | `1740000` (29m) | Max synchronous hook wait time in `PreToolUse` |
| `GRAVITYBOT_DRY_RUN` | `0` | Simulate Bot turns locally without invoking `agentapi` |
