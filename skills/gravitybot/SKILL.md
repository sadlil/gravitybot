---
name: gravitybot
description: >-
  Orchestrate, configure, schedule, and troubleshoot GravityBot persistent AI
  teammates, sections, group chats, Auto-Review rules, skills, and webhooks.
  Use when setting up multi-Bot workflows, configuring routines or webhooks,
  authoring reusable Bot skills, or diagnosing Studio state.
---

# GravityBot Operations & Orchestration Guide

GravityBot turns Antigravity into a persistent team workspace inside the `gravitybot/studio` project, with state and user-taught skills stored in `${PLUGIN_DATA}`.

Whenever replying about teammates, surface `[Open GravityBot Studio](sidecar://gravitybot/studio/)`.

## 1. Inspecting Current Roster & State

Call `bot_roster_list` (`includeMemories: true`) first to see existing Bots, sections, groups, shared memory, custom Auto-Review rules, saved skills, routines, and pending approvals before creating duplicates.

## 2. Creating & Organizing Teammates

1. **Sections:** Group related Bots with `bot_section_upsert` (`name: "Engineering"`). Deleting a section via `bot_section_delete` keeps its Bots and moves them to unsectioned.
2. **Profiles:** Create or update Bots via `bot_profile_upsert`:
   - `mascot`: `"gemini"` | `"twin"` | `"nova"` | `"bloom"` | `"hex"`
   - `model`: `"auto"` (defaults to scaled `pro`), `"pro"`, `"flash"`, or `"flash_lite"`
   - `pinned`: `true` highlights the Bot at the top of the Studio sidebar
   - `antiJobs`: hard `"Never do"` blocks enforced by Auto-Review
   - `approvalBoundaries`: `"Ask first"` rules that pause with an inline Studio approval card
3. **Cloning:** Duplicate an existing Bot's persona and routines (with fresh chat & memory) via `bot_profile_clone`.

## 3. Memory & Reusable Skills

- **Private vs. Shared Memory:** Save Bot-specific context via `bot_memory_add` (`preference`, `rule`, `fact`) and cross-team facts (user role, repo conventions, preferred style) via `shared_memory_upsert`. Never store credentials, tokens, or payment info.
- **Skills (`SKILL.md`):** Capture repeatable multi-step runbooks with `bot_skill_save` (`name`, `description`, `steps`, `validation`, `approvalBoundaries`, `assignToBotIds`). Users can invoke saved skills in Studio chat by typing `/<slug>`.

## 4. Routines (Cron & Webhooks)

- **Cron Schedules:** Translate natural-language requests into 5-field cron expressions (`>= 5` minutes apart) and call `bot_routine_upsert` (`triggerType: "cron"`, `cronExpression`, `timezone`). Pause/resume with `bot_routine_toggle`.
- **Webhook Triggers:** Create with `triggerType: "webhook"`. External callers trigger runs via `POST http://127.0.0.1:<studio-port>/api/webhook/<routineId>` with header `Authorization: Bearer <webhookKey>` and an optional JSON body injected into the routine prompt.

## 5. Multi-Bot Handoffs & Group Chats

- **Direct Handoff:** Call `bot_send_message` (`fromBotId`, `toBotId`, `message`, `expectReply: true`) to delegate a subtask and wake the recipient Bot.
- **Group Chats:** Post updates to 2–6 Bot group threads via `group_post_message`, or dispatch background tasks via `bot_dispatch_task`.
