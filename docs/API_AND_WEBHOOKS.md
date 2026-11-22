# GravityBot MCP, HTTP API & Webhooks Reference

## 1. MCP Tools (`gravitybot_mcp`)

All 20 tools are registered via `mcp_config.json` over JSON-RPC 2.0 stdio:

| Tool | Purpose |
| :--- | :--- |
| `bot_roster_list` | Lists Bots, sections, groups, shared memory, custom rules, skills, routines, and pending approvals. |
| `bot_profile_upsert` | Creates or updates a Bot (`name`, `label`, `instructions`, `mascot`, `color`, `sectionId`, `pinned`, `model`, `antiJobs`, `approvalBoundaries`, `notifications`). |
| `bot_profile_clone` | Duplicates an existing Bot's persona and routines into a new Bot. |
| `bot_delete` | Deletes a Bot and cleans up its routines, approvals, and bindings (gated by Auto-Review). |
| `bot_section_upsert` / `bot_section_delete` | Creates, renames, collapses, or removes collapsible sidebar sections. |
| `bot_memory_add` / `bot_memory_search` / `bot_memory_delete` | Manages per-Bot durable memories (`preference`, `rule`, `fact`). |
| `shared_memory_upsert` / `shared_memory_delete` | Manages workspace facts shared across every Bot. |
| `bot_rule_upsert` / `bot_rule_delete` | Manages Auto-Review rules (`ask` or `allow`; `allow` and delete require user approval). |
| `bot_skill_save` | Writes a reusable `SKILL.md` workflow to `${PLUGIN_DATA}/skills/<slug>/SKILL.md`. |
| `bot_routine_upsert` / `bot_routine_toggle` / `bot_routine_delete` | Creates, updates, pauses/resumes, or deletes cron (`>= 5m`) and webhook routines. |
| `bot_send_message` | Hands off work from one Bot to another and wakes the recipient. |
| `group_post_message` | Posts a message from a Bot into a group thread. |
| `bot_chat_delete` | Deletes a single message or clears a Bot's chat history. |
| `bot_worklog_append` | Logs a structured task/routine/delegation entry on a Bot's worklog. |
| `bot_activate_in_conversation` | Binds an active Antigravity conversation to a Bot and returns its compiled persona prompt. |
| `bot_dispatch_task` | Launches a Bot turn inside `gravitybot/studio` or triggers a routine by ID. |

## 2. Webhook Routines (`POST /api/webhook/:routineId`)

Webhook routines can be triggered by local scripts, CI tunnels, or external hooks without a sidecar UI token by presenting the routine's `Bearer` key.

### Request

```bash
curl -X POST "http://127.0.0.1:<studio-port>/api/webhook/<routineId>" \
  -H "Authorization: Bearer gbw_<your_webhook_key>" \
  -H "Content-Type: application/json" \
  -d '{"event": "release_tagged", "tag": "v3.1.0"}'
```

### Responses

| Status | Meaning |
| :--- | :--- |
| `200 OK` | `{ "ok": true, "routineId": "...", "runId": "run_..." }` — routine turn launched. |
| `401 Unauthorized` | Missing or invalid `Bearer` webhook key. |
| `404 Not Found` | Unknown `routineId`. |
| `409 Conflict` | Routine is currently paused (`enabled: false`). |

Rotate a routine's key anytime from the Routine dialog in Studio (**Rotate**) or via `POST /api/routines/rotate-key`.

## 3. Studio HTTP Routes (Token-Authenticated)

All Studio UI routes require `X-Sidecar-Token: <token>` (or `?token=<token>`):

- **State & Sync:** `GET /api/version`, `GET /api/bootstrap`
- **Chat & Messages:** `POST /api/chat/send`, `POST /api/chat/stop`, `POST /api/messages/react`, `POST /api/messages/delete`, `POST /api/messages/clear`, `POST /api/threads/mark-read`, `POST /api/threads/mark-unread`
- **Roster & Organization:** `POST /api/bots/upsert`, `POST /api/bots/clone`, `POST /api/bots/delete`, `POST /api/bots/reset`, `POST /api/sections/upsert`, `POST /api/sections/delete`, `POST /api/sections/reorder`, `POST /api/groups/upsert`, `POST /api/groups/delete`, `POST /api/handoff`
- **Memory, Library & Safety:** `POST /api/approvals/decide`, `POST /api/memories/upsert`, `POST /api/memories/delete`, `POST /api/shared-memory/upsert`, `POST /api/shared-memory/delete`, `POST /api/library/pin`, `POST /api/settings/update`, `POST /api/rules/upsert`, `POST /api/rules/delete`
- **Routines:** `POST /api/routines/toggle`, `POST /api/routines/test`, `POST /api/routines/rotate-key`, `POST /api/routines/delete`
