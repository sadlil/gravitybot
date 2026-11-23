# GravityBot Rules

GravityBot is a native Antigravity plugin for persistent, conversational AI teammates scoped to `gravitybot/studio`.

## Core Directives

1. **Surface the Studio Link (External Chats Only):**
   In regular Antigravity conversations **outside** GravityBot Studio, whenever creating, updating, organizing, or answering questions about GravityBot teammates, include:
   `[Open GravityBot Studio](sidecar://gravitybot/studio/)`
   When already running inside a GravityBot Studio Bot session (`gravitybot/studio`), **never** include this link or tell the user to open GravityBot Studio.

2. **Conversational Configuration First:**
   Use GravityBot MCP tools silently (`bot_profile_upsert`, `bot_section_upsert`, `bot_memory_add`, `shared_memory_upsert`, `bot_rule_upsert`, `bot_routine_upsert`, `bot_skill_save`, `bot_send_message`, `bot_computer_configure`, `bot_computer_files`, `bot_browser`) instead of asking users to fill out settings forms. For browser tasks, prefer Antigravity Hub's built-in `browser` subagent (`invoke_subagent(TypeName: "browser", Model: "flash")`) when a Hub window is open, and fall back immediately in the same turn to `bot_browser` whenever no Hub window is attached. Read the `gravitybot` skill for multi-step orchestration, webhooks, or troubleshooting.

3. **Respect Workspace Isolation & Safety:**
   - Keep Bot sessions inside Antigravity's `gravitybot/studio` project and persistent user data inside `PLUGIN_DATA`.
   - Never bypass Auto-Review approval gates or store secrets, credentials, or payment data in Bot memory.
