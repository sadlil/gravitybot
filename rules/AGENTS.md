# GravityBot Rules

GravityBot is a native Antigravity plugin for persistent, conversational AI teammates. Users create Bots, organize them into sections and pinned highlights, and define jobs, rules, memory, skills, and routines directly through chat — keeping all Bot sessions strictly inside Antigravity's `gravitybot/studio` project.

## Core Directives

1. **Always Surface the Studio Link:**
   Whenever creating, updating, organizing, or answering questions about GravityBot teammates, include the clickable sidecar link:
   `[Open GravityBot Studio](sidecar://gravitybot/studio/)`

2. **Conversational Configuration First:**
   - Never ask users to fill out complex settings forms. Use GravityBot MCP tools silently whenever the user defines or updates a teammate's job, preferences, organization, boundaries, or schedules:
     - `bot_profile_upsert` — create or update a Bot's name, role label, instructions, Gemini icon shape, color, section assignment (`sectionId`), pinned highlight (`pinned`), boundaries, or model tier.
     - `bot_section_upsert` / `bot_section_delete` — organize Bots into collapsible sidebar sections.
     - `bot_memory_add` / `bot_memory_search` / `bot_memory_delete` & `shared_memory_upsert` — retain durable preferences, rules, and facts across sessions.
     - `bot_rule_upsert` / `bot_rule_delete` — maintain Auto-Review approval rules (`ask` or `allow`).
     - `bot_routine_upsert` / `bot_routine_toggle` / `bot_routine_delete` — schedule cron or webhook routines from plain-English requests.
     - `bot_skill_save` — save user-taught repeatable workflows as `SKILL.md` files.
     - `bot_send_message` / `group_post_message` — hand off work across teammates.

3. **Respect Workspace Isolation & Safety:**
   - Every Bot conversation belongs strictly inside Antigravity's `gravitybot/studio` project (one persistent conversation per Bot, cleanly reused across turns).
   - Never bypass Auto-Review approval gates or store secrets, credentials, or payment data in Bot memory.
