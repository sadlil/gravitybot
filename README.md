# GravityBot

**Persistent AI teammates, built natively for Antigravity.**

Create a Bot, tell it its job in plain language, and collaborate with it over time inside a calm, focused Studio — without forms, templates, or configuration clutter.

## Product Philosophy

- **Conversational configuration:** Instead of burying settings behind multi-tab forms, GravityBot runs on Antigravity's scaled model tier (`pro` by default) so each Bot maintains its own role, memory, custom approval rules, skills, and schedules directly from chat.
- **Clean start, organized roster:** Starts completely clean with zero pre-created Bots or pre-built skills. Group Bots into **collapsible sections**, **pin & highlight** key teammates at the top of the sidebar, and edit or update any Bot in one click.
- **Native Gemini visual identity:** Crisp vector iconography, Google Sans typography throughout, and five Gemini-inspired Bot avatars (`gemini`, `twin`, `nova`, `bloom`, `hex`).
- **Strictly scoped to `gravitybot/studio`:** Every Bot conversation runs inside Antigravity's dedicated `gravitybot/studio` project — one persistent conversation per Bot, cleanly reused across turns, alongside titled Group and Routine threads.
- **Auto-Review safety:** Destructive commands, pushes, deploys, credential edits, and external sends pause automatically with inline **Allow once / Always allow / Deny** approval cards.
- **Workspace & computer-ready:** Every Bot includes an on-demand Workspace drawer to watch live sessions, inspect routines, library items, and saved memory, with schema support ready for dedicated per-Bot computer control.

## Modular Architecture

```text
gravitybot/
├── plugin.json                # Antigravity plugin manifest
├── mcp_config.json            # MCP server registration
├── hooks.json                 # Lifecycle hooks (SessionStart, PreInvocation, PreToolUse, Stop)
├── rules/AGENTS.md            # Antigravity agent rules for GravityBot
├── assets/                    # App logo (logo.svg, logo.png)
├── bin/gravitybot.mjs         # Maintenance CLI (sync-agents, status)
├── hooks/                     # Fail-safe hook runner & entrypoint
├── mcp/server.mjs             # MCP stdio entrypoint
├── src/
│   ├── core/                  # Constants, paths, project scoping, utilities
│   ├── store/                 # Atomic persistence, Bots, Sections, Groups, Messages, Memory, Skills, Prompts
│   ├── routines/              # Cron parser, interval guard, routine CRUD, background scheduler
│   ├── approvals/             # Auto-Review risk policy & approval card service
│   ├── runtime/               # Antigravity executor, transcript parser, agent sync, dry-run engine
│   ├── hooks/                 # Lifecycle hook logic
│   ├── mcp/                   # MCP tool definitions & JSON-RPC dispatcher
│   └── studio/                # Studio HTTP server, API routes, frontend asset bundler
├── sidecars/studio/
│   ├── sidecar.json           # Antigravity sidecar manifest
│   ├── server.mjs             # Sidecar server entrypoint
│   └── public/                # HTML shell, Google Sans stylesheet, and modular JS (js/*.js)
└── test/                      # Modular unit & end-to-end test suite
```

## Development & Verification

Zero external npm dependencies (Node ESM only):

```bash
# Run the full unit and end-to-end test suite
npm test

# Sync user Bot profiles into agents/
npm run sync-agents

# Preview GravityBot Studio locally in isolated dry-run mode
GRAVITYBOT_DRY_RUN=1 GRAVITYBOT_DATA_DIR=/tmp/gb-dev ANTIGRAVITY_SIDECAR_WEB_PORT=4517 node sidecars/studio/server.mjs
```
