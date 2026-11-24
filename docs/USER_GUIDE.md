# GravityBot User Guide

This guide walks through everyday workflows in GravityBot Studio—from hatching your first teammate to running Group Rooms, writing reusable `/skills`, tuning Auto-Review rules, and automating schedules.

---

## 1. Creating & Training a Bot

GravityBot starts with an empty roster so you never have to clean up unwanted demo bots. You can add teammates in three ways:

### Option A: Start from a Template (including Dr Eggbot)

Click **Bot Templates** at the bottom of the Studio sidebar to browse 9 starter archetypes:

- **Dr Eggbot** (*Bot Maker & Auditor*) — Paste rough notes, a job description, or a workflow idea, and Dr Eggbot pitches 3 catchy names, defines standing instructions and guardrails, and audits your existing roster for overlap or safety gaps.
- **Atlas** (*Chief of Staff*) — Project coordination, task triage, and weekday morning priority briefs.
- **Vera** (*Code & PR Reviewer*) — Diff audits, regression checks, and test-coverage reviews.
- **Sentinel** (*Security & Risk Auditor*) — Auth boundaries, secret hygiene, and injection checks.
- **Pixel** (*Test & QA Verifier*) — Bug reproduction and deterministic unit/E2E tests.
- **Orion** (*Research & Architecture*), **Quill** (*Docs & Release Notes*), **Pulse** (*Incident & Triage*), and **Miso** (*Workflow & Follow-ups*).

Starter routines attached to templates arrive **paused** so nothing runs automatically until you switch them on.

### Option B: Create a Custom Bot (`⌘N`)

1. Press `⌘N` (or click **+** in the sidebar header).
2. Enter a name and optional role label (e.g., *Chief of Staff*).
3. Pick one of 11 Gemini-inspired avatar shapes (`gemini`, `twin`, `nova`, `bloom`, `hex`, `orb`, `shield`, `spark`, `prism`, `crown`, `egg`) and an accent color.
4. Leave details blank or add a short note—either way, you can shape the Bot directly in chat.

### Option C: Configure Through Conversation

Inside a Bot's chat, plain-English messages configure it directly and post a reversible **Config Receipt** card with an **Undo** button:

| What you say | What GravityBot updates |
| :--- | :--- |
| *"Focus on backend Go services and code reviews."* | Sets role label, standing instructions, and pinned role memory |
| *"Remember that we use pnpm and Vitest in this repo."* | Saves a private Bot memory (or Section/Shared memory when scoped) |
| *"Never force-push to main."* | Adds a hard `"Never do"` (`antiJobs`) block |
| *"Always ask me before running migrations."* | Adds an `"Ask first"` boundary / custom Auto-Review rule |
| *"Every weekday at 9am check open PRs."* | Creates a recurring cron routine |
| *"Check back on this deploy in 30 minutes."* | Schedules a one-shot delayed follow-up |

---

## 2. Organizing Your Roster

### Pinned Highlights & Drag-and-Drop Sections

- **Pinning:** Right-click any Bot or Group Room (or open its Details drawer with `⌘⇧I`) and toggle **Pinned** to keep it in the 2-column grid at the top of the sidebar.
- **Sections:** Create collapsible sections (e.g., *Engineering*, *Product & Ops*, *Personal*) with optional **Shared context** and a **Lead Bot**. Every Bot inside a section automatically inherits that shared context.
- **Manual Ordering:** Drag and drop Bots between sections or reorder them manually inside a section—GravityBot preserves your exact sidebar order.
- **Hide / Unread:** Right-click any thread to mark unread, duplicate, reset conversation context, or hide it cleanly under **Hidden** in the sidebar footer.

### Topic Sub-Threads (`⌘T`)

When you want to investigate a specific issue without cluttering a Bot's main thread, press `⌘T` (or click **+ → New topic**) to open a dedicated topic sub-thread. Bots can also spawn background task sub-threads via `bot_delegate_task`, posting a linked status card back to the origin chat.

---

## 3. Working in Group Rooms (`⇧⌘N`)

Group Rooms let 2 to 6 Bots collaborate inside a single conversation:

1. Press `⇧⌘N` and select 2 to 6 teammates.
2. Open **Group details** (`⌘⇧I`) to pick **Who replies**:
   - **Best match** — Routes un-mentioned messages to the Bot whose role fits best, falling back to the room's **Lead**.
   - **Lead only** — Only the designated Lead Bot answers unless another Bot is explicitly `@mentioned`.
   - **@Mentions** — Bots reply only when tagged with `@Name` (or type `@everyone` from the mention picker to wake all active Bots in parallel).
   - **Everyone** — Every active member responds in parallel.
3. **Peer Handoffs & Pausing:** Bots can `@mention` each other (waking mentioned teammates and chaining up to 4 hops per turn), and you can click **Pause / Resume** next to any member in Group Details to mute them temporarily without removing them from the room.

---

## 4. Three-Tier Memory & Reusable `/skills`

### Memory Tiers & Dream Review

Open the **Memory** tab in a Bot's Details drawer (`⌘⇧I`):

- **Remembered:** Confirmed private memories (`preference`, `rule`, `fact`). Pin critical rules so they stay prioritized, or add notes with optional topic slugs and `until YYYY-MM-DD` expiries.
- **Noticed (Dream Consolidation):** When GravityBot distills candidate preferences from your conversations, it holds them in **Noticed** until you click **Remember** or **Skip**—unreviewed candidates are never injected into prompts.
- **Shared in Section & Workspace Knowledge:** Section memories (`person`, `decision`, `convention`, `resource`, `term`) apply to every Bot in that section; **Settings → Knowledge** stores facts and standing guidelines shared across every Bot in your workspace.
- **Secret Scrubbing:** Credentials, API keys, and tokens are automatically redacted and never stored in Bot memory.

### Authoring & Running `/skills`

Ask any Bot to turn a repeatable checklist into a reusable skill, or inspect saved skills in `${PLUGIN_DATA}/skills/<slug>/SKILL.md`:

- Toggle any skill on or off for a specific Bot under **Bot Details → Library → Skills**.
- Run a skill immediately from **Library → Run**, from the composer **+** menu, or by typing `/<slug>` in chat.

### Advanced Mode Inspector

Enable **Settings → Advanced → Advanced mode** to unlock:
- A per-message **Response style** selector right inside the chat composer (`Default`, `Fast`, `Balanced`, `Deep`, `Pro`, `Light`, `Ultra-light`).
- The **Prompt size** gauge in **Library** showing compiled KB, estimated tokens, and the stable vs. volatile XML cache ratio.
- **Previous versions** rollback buttons whenever you want to restore an earlier Bot profile.

---

## 5. Safety, Auto-Review & Question Cards

Open **Settings → Safety** (`⌘,`) to configure how GravityBot guards tool execution:

- **Ask before risky actions:** Pauses commands like `git push`, `git reset --hard`, `gh pr merge`, deploys, and external POST/email sends with an inline card (**Allow once**, **Always allow**, **Don't allow**).
- **Critical built-in checks:** Destructive deletes (`rm -rf`), force pushes (`git push --force`), credential/SSH file edits (`.env`, `id_rsa`, `credentials.json`), and SQL `DROP`/`TRUNCATE` always require per-action approval (`Always allow` is disabled).
- **Hard `"Never do"` (`antiJobs`):** Configured per Bot; blocked immediately with zero bypasses.
- **Custom Safety Rules:** Add workspace-wide or per-Bot `Ask` or `Allow` rules in plain English, and inspect recent decisions in **Recent safety checks**.

---

## 6. Schedules, Read-Only Watchdogs & Webhooks

Press `⌘R` to open the **Schedules Hub** and switch between **All** and the **Next 7 days** schedule timeline.

### Safe Unattended Check-Ins

When creating recurring monitoring routines, two options keep noise and risk near zero:
- **Read-only (`accessMode: "read_only"`):** Confines the Bot to reading files, web search, and read-only shell checks (`ls`, `cat`, `git status/log/diff`).
- **Quiet when idle (`quietWhenIdle: true`):** Suppresses chat notifications whenever the Bot replies `NOTHING NEW`.

### Webhook Triggers

For CI pipelines or local scripts, create a `webhook` routine and trigger it with its per-routine `Bearer` key:

```bash
curl -X POST "http://127.0.0.1:<studio-port>/api/webhook/<routineId>" \
  -H "Authorization: Bearer gbw_<your_webhook_key>" \
  -H "Content-Type: application/json" \
  -d '{"event": "build_failed", "branch": "main"}'
```

- Rotate a webhook key anytime from the routine's detail dialog (**Rotate**).
- Incoming JSON payloads are automatically fenced inside `<untrusted_webhook_payload>` tags before reaching the Bot.

---

## 7. Bot Computers, Live Browser, Takeovers & Sandboxed Shell

Open the **Computer** tab in any Bot's Details drawer (`⌘⇧I`) to manage where it works and inspect its files:

- **Off vs. Bot Computer:** Choose **Off** for chat-and-memory-only teammates, or **Bot Computer** (default) for a dedicated headless Chrome CDP browser, OS-sandboxed workspace shell (`macOS sandbox-exec`, `Linux bwrap`, or `Windows restricted shell`), Private Bot Drive, and Shared Team Drive. You can also override Computer mode for a single thread from the composer **+** menu.
- **Interactive Computer Window (`Browser` & `Shell`):** Click **Open** in the Computer tab—or **Watch** in the chat header / live mini viewport while a task runs (or open `/computer?botId=<id>` in its own pop-out window)—to watch or interact with the Bot's live browser (URL bar, tabs, direct click/scroll/type forwarding) or inspect live **Shell** terminal output (`~ $ command`, stdout/stderr, exit status).
- **Sign-in & Payment Takeover:** Whenever a Bot hits an OAuth/SSO login wall or payment checkout, Studio pauses with a **Sign-in / Payment Takeover** card and reveals a masked password/text bar at the bottom of the Computer Window. Complete sign-in directly and click **Done — Continue** to resume the Bot.
- **Private & Shared Drive:** Switch between the Bot's private drive and **Shared** to upload inputs (**+ Add**, up to 10 MB per file), preview text/images inline, share deliverables across teammates (**Share**), or download outputs. Browser profiles remain hidden from Drive listings, and temporary preview frames clean up automatically when tasks finish.

---

## 8. Rich Chat, Queues, Drafts & Native Antigravity Cards

- **Queueing & Auto-Saved Drafts:** Send follow-up messages while a Bot is still working—Studio queues them below the composer with **Send now** and remove buttons, and automatically preserves unfinished drafts per thread (shown as `Draft: …` in the sidebar).
- **Quote Replies, Reactions & Send Key:** Hover any message to quote-reply or react with emoji. Toggle **Send with `⌘↵`** under **Settings → General** if you prefer `Enter` to insert newlines.
- **Native Antigravity Cards & Links:** Studio natively renders `<plugin-card>` Marketplace plugin cards (with one-click **Add / Enable / Sign in**), `<agent-embed>` interactive HTML widgets, clickable `file://` line links, `conversation://` links, `sidecar://` plugin pills, `#BotName` thread quick-jumps, carousels, Alerts, task lists, and Mermaid/code blocks.
- **Synced Antigravity Subagents:** Every Bot profile syncs automatically into `agents/bot-*.md` (or on demand via `npm run sync-agents`), so you can also invoke your teammates from regular Antigravity chats outside Studio.

---

## 9. Sharing, Remote Config & Backing Up Teams

- **Export a Team Playbook (`.md`):** Open **Settings → Advanced → Share or import team (.md)** (or click **Share** in a Bot's Details drawer) to export a single Bot, a Section, or your entire roster as a readable Markdown file with an embedded `gravitybot-package` manifest. Conversations, private memories, and webhook keys are never included.
- **Import a Playbook:** Paste or upload a `.md` playbook in the same dialog to preview the Bots, groups, skills, and paused starter routines before importing.
- **Custom Host / Port (`studio.config.mjs`):** Studio binds to `127.0.0.1` by default. Set `GRAVITYBOT_HOST`, `GRAVITYBOT_PORT`, `GRAVITYBOT_TOKEN`, and `GRAVITYBOT_ALLOWED_ORIGINS` (or edit `studio.config.mjs`) if you need a fixed port or authenticated LAN/reverse-proxy access (non-loopback hosts refuse to start without a token).
- **Backing up `${PLUGIN_DATA}`:** Run `npm run status` to print your exact `dataDir` (`gravitybot_state.json`), `skillsDir`, and Bot Computer directories. Backing up `${PLUGIN_DATA}` preserves all Bots, memories, rules, skills, drives, and schedules across plugin updates or machine transfers.
