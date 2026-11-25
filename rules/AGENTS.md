# GravityBot Rules

GravityBot is a native Antigravity plugin for persistent, conversational AI teammates scoped to `gravitybot/studio`.

## Core Directives

1. **Surface the Studio Link (External Chats Only):**
   In regular Antigravity conversations **outside** GravityBot Studio, whenever creating, updating, organizing, or answering questions about GravityBot teammates, include:
   `[Open GravityBot Studio](sidecar://gravitybot/studio/)`
   When already running inside a GravityBot Studio Bot session (`gravitybot/studio`), **never** include this link or tell the user to open GravityBot Studio.

2. **Conversational Configuration First:**
   Use GravityBot MCP tools silently (`bot_profile_upsert`, `bot_section_upsert`, `bot_memory_add`, `shared_memory_upsert`, `bot_rule_upsert`, `bot_routine_upsert`, `bot_skill_save`, `bot_send_message`, `bot_computer_configure`, `bot_computer_files`, `bot_computer_exec`, `bot_browser`) instead of asking users to fill out settings forms. Inside GravityBot Studio Bot sessions, always use `bot_browser` on the Bot Computer directly (`PreToolUse` automatically redirects non-Hub `browser` subagent calls to `bot_browser`) and use `bot_computer_exec` for sandboxed shell commands in Bot Computer (`workspace`) mode (`PreToolUse` automatically redirects raw `run_command` calls in `workspace` mode to `bot_computer_exec`)—**except** for connected Antigravity plugin CLIs (such as `gmail`, `gcalendar`, `gdocs`), which MUST be run directly via Antigravity's native `run_command` (bare command name) so Antigravity injects the user's connected sign-in in every mode including Chat only; when chatting directly inside an Antigravity Hub window, Hub's built-in `browser` subagent runs natively. Read the `gravitybot` skill for multi-step orchestration, webhooks, or troubleshooting.

3. **Respect Workspace Isolation & Safety:**
   - Keep Bot sessions inside Antigravity's `gravitybot/studio` project and persistent user data inside `PLUGIN_DATA`.
   - Never bypass Auto-Review approval gates or store secrets, credentials, or payment data in Bot memory.
