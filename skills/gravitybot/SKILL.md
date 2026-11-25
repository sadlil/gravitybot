---
name: gravitybot
description: >-
  Orchestrate, configure, schedule, and troubleshoot GravityBot persistent AI
  teammates, sections, group chats, Antigravity connectors, Auto-Review rules,
  skills, and webhooks. Use when setting up multi-Bot workflows, configuring
  routines or webhooks, authoring reusable Bot skills, or diagnosing Studio state.
---

# GravityBot Operations & Orchestration Guide

GravityBot turns Antigravity into a persistent team workspace inside the `gravitybot/studio` project, with state and user-taught skills stored in `${PLUGIN_DATA}`.

Whenever replying about teammates outside a GravityBot Studio session, surface `[Open GravityBot Studio](sidecar://gravitybot/studio/)`.

## 1. Inspecting Current Roster & State

Call `bot_roster_list` (`includeMemories: true`) first to see existing Bots, sections, groups, shared memory, custom Auto-Review rules, saved skills, routines, and pending approvals before creating duplicates.

## 2. Creating & Organizing Teammates

1. **Sections:** Group related Bots and Group Rooms with `bot_section_upsert` (`name`, `instructions`, `leadBotId`). Deleting a section via `bot_section_delete` keeps its Bots and Groups and moves them to unsectioned.
2. **Profiles:** Create or update Bots via `bot_profile_upsert`:
   - `mascot`: `"gemini"` | `"twin"` | `"nova"` | `"bloom"` | `"hex"` | `"orb"` | `"shield"` | `"spark"` | `"prism"` | `"crown"` | `"egg"`
   - `model`: `"default"` (resolves to fast `"gemini-4-hydrogen-medium"`), `"gemini-4-hydrogen-medium"`, `"gemini-4-hydrogen-high"`, `"gemini-4-hydrogen-low"`, `"flash_lite"`, `"flash"`, or `"pro"`
   - `pinned`: `true` highlights the Bot at the top of the Studio sidebar
   - `antiJobs`: hard `"Never do"` blocks enforced by Auto-Review
   - `approvalBoundaries`: `"Ask first"` rules that pause with an inline Studio approval card
3. **Cloning:** Duplicate an existing Bot's persona and routines (with fresh chat & memory) via `bot_profile_clone`.

## 3. Memory & Reusable Skills

- **Private, Section & Shared Memory:** Save Bot-specific context via `bot_memory_add` (`preference`, `rule`, `fact`, optional `topic` and `expiresAt`), department facts via `section_memory_upsert`, and cross-team facts via `shared_memory_upsert`. Search across all tiers with `bot_memory_search`. Never store credentials, tokens, or payment info.
- **Skills (`SKILL.md`):** Capture repeatable multi-step runbooks with `bot_skill_save` (`name`, `description`, `steps`, `validation`, `approvalBoundaries`, `assignToBotIds`). Users can invoke saved skills in Studio chat by typing `/<slug>`.

## 4. Routines (Cron, Interval, Follow-ups & Webhooks)

- **Scheduled Check-ins:** Call `bot_routine_upsert` with `triggerType`: `"cron"` (`>= 5` min apart), `"interval"` (`intervalMinutes: 5..1440`), or `"once"` (`runAt`), optional `accessMode: "read_only"`, and `quietWhenIdle: true` (stays silent when output is `NOTHING NEW`). Schedule quick one-shot follow-ups with `bot_followup_schedule`. Pause/resume with `bot_routine_toggle`.
- **Webhook Triggers:** Create with `triggerType: "webhook"`. External callers trigger runs via `POST http://127.0.0.1:<studio-port>/api/webhook/<routineId>` with header `Authorization: Bearer <webhookKey>` and an optional JSON body (`<= 256 KB`) fenced inside `<untrusted_webhook_payload>`.

## 5. Multi-Bot Handoffs, Sub-Threads, Smart Rooms & Question Cards

- **Direct Handoff & Task Sub-threads:** Call `bot_send_message` (`fromBotId`, `toBotId`, `message`, `expectReply: true`) for peer handoffs, or `bot_delegate_task` (`botId`, `title`, `prompt`, `originThreadId`) to run a focused task in a dedicated sub-thread and post a linked progress card back to the origin chat.
- **Interactive Questions & Group Rooms:** Ask structured multiple-choice questions via `bot_ask_question` (`botId`, `question`, `options`). Post updates to group rooms via `group_post_message`, or dispatch background tasks via `bot_dispatch_task`.

## 6. Bot Computers, Live Chrome Browser & Shared Team Drive

- **Computer Placement (`bot_computer_configure`):** Configure where each Bot works: `"off"` (*Chat only*), `"browser"` (*Browser & Drive*), `"workspace"` (*Bot Computer* — default), `"host"` (*This Mac* with explicit consent & optional `allowedPaths`), or `"container"` (*Container / SSH* with `containerTarget` such as `"docker:devbox"` or `"ssh:my-vps"`).
- **Deterministic Bot Computer Browser (`bot_browser`) & Auto-Cleanup:** Inside GravityBot Studio chats and routines, Bots always drive their dedicated Chrome CDP browser via `bot_browser` (`open`, `snapshot`, `click`, `type`, `press`, `scroll`, `tabs`, `close`), enforced deterministically in `PreToolUse` so Studio sessions never hit Antigravity Hub window rejections (while conversations opened directly inside Antigravity Hub continue using Hub's built-in `browser` subagent). Live browser sessions and Studio's Computer Window clean up automatically as soon as the task completes.
- **OS-Sandboxed Shell (`bot_computer_exec`):** In Bot Computer (`workspace`) mode, run shell commands via `bot_computer_exec` (confined via macOS Seatbelt, Linux `bwrap`, or Windows restricted shell to Bot Drive + Shared Team Drive); `PreToolUse` automatically redirects general `run_command` calls in `workspace` mode to `bot_computer_exec`.
- **Private Bot Drive & Shared Team Drive (`bot_computer_files`):** Manage files inside `${PLUGIN_DATA}/computer/bots/<botId>` (`scope: "bot"`) or `${PLUGIN_DATA}/computer/shared` (`scope: "shared"`), and copy deliverables across scopes (`action: "copy"`).
- **Interactive Computer Window & Sign-in Takeovers:** Clicking **Watch** or **Open** in Studio opens the **Bot Computer Window** (and optional `/computer?botId=...` pop-out window) with live viewport streaming, direct mouse/keyboard takeover for OAuth, 2FA, CAPTCHA, or payment, and one-click **Done — Continue** resume.

## 7. Connected Antigravity Services (Connectors)

- **Shared Across All Modes:** OAuth plugin CLIs (e.g., `gmail`, `gcalendar`, `gdocs`) and MCP servers (e.g., `github`, `figma`) configured in Antigravity work automatically across every GravityBot teammate in **all** Computer modes, including **Chat only** (`off`).
- **Invocation Rule:** Always invoke OAuth plugin CLIs using their bare command name via Antigravity's native `run_command` (optionally prefixed with `AGY_ACCOUNT=<account>`), **never** inside `bot_computer_exec` or chained with shell operators (`;`, `&&`, `|`). Call external MCP servers directly via `call_mcp_tool`.
- **Inspect & Enable in Studio:** Users can view connected accounts, sign in to installed OAuth plugins, or enable disabled connectors from the **Connectors** plug menu next to **Settings** in the Studio sidebar footer.
