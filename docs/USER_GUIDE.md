# GravityBot User Guide

A practical handbook for everyday workflows in GravityBot Studio—from hatching your first teammate to running Group Rooms, using Bot Computers, managing memory and `/skills`, and keeping actions safe.

---

## 1. Creating & Training Your First Bot

GravityBot starts clean with zero pre-created Bots. Add teammates however feels most natural:

### Start from a Template (or Dr Eggbot)

Click **Bot Templates** at the bottom of the left sidebar to choose from 9 ready-made teammates:

- **Dr Eggbot** (*Bot Maker & Auditor*) — Paste rough notes, a role idea, or a checklist, and Dr Eggbot suggests names, builds standing instructions and guardrails, and audits your existing roster for overlap or missing safety boundaries.
- **Atlas** (*Chief of Staff*) — Priorities, coordination, and weekday morning briefs.
- **Vera** (*Code & PR Reviewer*) — Diff reviews, regressions, edge cases, and test coverage.
- **Sentinel** (*Security & Risk Auditor*) — Auth boundaries, secret hygiene, and risk audits.
- **Pixel** (*Test & QA Verifier*) — Bug reproduction and deterministic test verification.
- **Orion** (*Research & Architecture*), **Quill** (*Docs & Release Notes*), **Pulse** (*Incident & Triage*), and **Miso** (*Workflow & Follow-ups*).

Any starter schedules bundled with a template arrive **paused** so nothing runs until you switch it on.

### Create a Custom Bot (`⌘N`)

1. Press `⌘N` (or click **+** at the top of the sidebar).
2. Name your Bot and add an optional role label (e.g., *Design Partner*).
3. Pick one of 11 icon shapes and 12 accent colors.
4. Add optional instructions—or leave it blank and tell your Bot what you need directly in chat.

### Shape Teammates Through Conversation

Just talk to a Bot like a colleague. Whenever it updates its own profile, memory, safety rules, or schedule, it posts a compact **Config Receipt** card with a one-click **Undo** button:

| What you say in chat | What happens |
| :--- | :--- |
| *"Focus on frontend accessibility and CSS reviews."* | Sets the Bot's role and standing instructions |
| *"Remember that I prefer short bullet summaries."* | Saves a private preference to the Bot's memory |
| *"Never force-push to main."* | Adds a permanent `"Never do"` guardrail |
| *"Always ask me before deploying to staging."* | Adds an `"Ask first"` approval rule |
| *"Every weekday at 9am summarize open PRs."* | Creates a recurring weekday schedule |
| *"Check back on this release in 30 minutes."* | Schedules a one-shot delayed follow-up |

You can also invoke any of your synced teammates from regular Antigravity chats outside Studio.

---

## 2. Organizing Your Studio

- **Pin Priority Chats:** Right-click any Bot or Group Room (or open its Details drawer with `⌘⇧I`) and turn on **Pinned** to highlight it in the 2-column grid at the top of the sidebar.
- **Collapsible Sections:** Group teammates under custom sections (like *Engineering*, *Product & Ops*, or *Personal*) with optional **Shared context** and a **Lead Bot**. Every Bot in a section inherits its shared notes.
- **Manual Drag-and-Drop Order:** Drag Bots into sections or reorder them freely—Studio remembers your exact layout.
- **Hide & Unread Controls:** Right-click any Bot to rename it, mark unread, duplicate it with a fresh chat, reset its conversation, or move it under **Hidden** in the sidebar footer.
- **Topics (`⌘T`):** Start a focused topic sub-thread under any Bot (`⌘T` or composer **+ → New topic**) to keep side investigations separate from the main thread.
- **Themes & Layout:** Choose **Follow System**, **Light**, or **Dark** under **Settings → General**, resize the right Details drawer by dragging its divider, or toggle the left sidebar with `⌘B`.

---

## 3. Chat Ergonomics & Native Antigravity Cards

- **Response Styles:** Bots default to **Default** (balanced speed and quality). Switch per Bot in the Details drawer—or enable **Settings → Advanced → Advanced mode** to switch per message right from the composer (**Default**, **Fast**, **Balanced**, **Deep**, **Pro**, **Light**, **Ultra-light**).
- **Queueing While a Bot Works:** Keep typing and sending follow-ups while a Bot is busy. Queued messages sit neatly above the composer with **Send now** and remove controls.
- **Auto-Saved Drafts:** Unfinished messages, quote-replies, and chosen `/skills` save automatically per thread (previewed as `Draft: …` in the sidebar).
- **Quote-Replies, Reactions & Send Key:** Hover any message to quote-reply or add an emoji reaction. If you prefer `Enter` to insert newlines, enable **Send with `⌘↵`** in **Settings → General**.
- **Interactive Antigravity Cards:** Bot messages natively render clickable file chips, `#BotName` jump links, interactive carousels, callout alerts, checklists, Mermaid/code blocks, embedded interactive widgets, and Marketplace **Plugin Cards** with one-click **Add**, **Enable**, or **Sign in** buttons.
- **Search Anywhere:** Press `⌘K` to jump across Bots, topics, skills, schedules, and messages, or `⌘F` to search inside the current chat.

---

## 4. Collaborating in Group Rooms (`⇧⌘N`)

1. Press `⇧⌘N` and select 2 to 6 Bots.
2. Click the room header (or press `⌘⇧I`) to open **Group details** and choose **Who replies**:
   - **Everyone** *(default)* — All active Bots in the room respond together in parallel.
   - **Best match** — Routes un-mentioned messages to the teammate whose role fits best, falling back to the **Lead**.
   - **Lead only** — Only the Lead Bot replies unless another teammate is `@mentioned`.
   - **@Mentions** — Bots reply only when tagged with `@Name` (or `@everyone` from the mention picker to wake all active Bots at once).
3. **Teammate Handoffs & Pausing:** Bots can hand off tasks to each other (displayed as clean directional pills like `Message sent to …` / `Message received from …`), and you can click **Pause / Resume** next to any member in Group Details to mute them temporarily without removing them.

---

## 5. Using Bot Computers (Browser, Shell & Drive)

Open any Bot's Details drawer (`⌘⇧I`) and switch to the **Computer** tab:

- **Off vs. Bot Computer:** Pick **Off** for chat-and-memory-only teammates, or **Bot Computer** (default) to give the Bot its own dedicated browser, isolated shell workspace, and file storage. You can also override Computer mode for a single thread from the composer **+** menu.
- **Watching Live (`Browser` & `Shell`):** Whenever a Bot actively uses its computer, a live preview chip and **Watch** button appear in chat. Click **Watch** (or **Open** in the Computer tab) to launch the Computer Window and switch between:
  - **Browser:** Watch pages load live, navigate with Back/Forward/Reload or the address bar, switch tabs, and click or type directly inside the page.
  - **Shell:** Watch commands and terminal output run inside an OS-confined sandbox restricted strictly to the Bot's workspace.
- **Sign-in & Payment Takeover:** If a Bot reaches a login or payment screen, Studio pauses with a **Sign-in / Payment Takeover** card and shows a masked input bar at the bottom of the Computer Window. Sign in directly and click **Done — Continue** so the Bot can pick up right where it paused. When the task finishes, browser sessions and temporary preview frames clean up automatically.
- **Private & Shared Drive:** Switch between the Bot's private drive and **Shared** to upload inputs (**+ Add**, up to 10 MB per file), preview text or images inline, share outputs with all other Bots (**Share**), or download files.

---

## 6. Three-Tier Memory, `/skills` & Library

### Memory Tab

- **Noticed:** Candidate preferences your Bot picked up from conversation wait here until you click **Remember** or **Skip**.
- **Remembered:** Confirmed private notes. Pin important rules so they stay top-of-mind, or add new notes directly.
- **Shared in Section & Workspace Knowledge:** Add section-wide notes right in the Memory tab, or open **Settings → Knowledge** for facts and standing guidelines shared across every Bot.
- **Organize Memory:** Expand **Organize memory** to discover preferences, tidy duplicates, or **Undo** recent memory changes. Credentials and secrets are automatically redacted and never stored.

### Library Tab & Reusable `/skills`

- **Files:** Files your Bot creates or edits in chat appear under **Library** for quick access and pinning.
- **Skills:** Ask any Bot to save a multi-step checklist as a reusable skill. Toggle skills per Bot in **Library**, click **Run**, choose them from the composer **+** menu, or type `/<skill-name>` in chat.
- **Advanced Mode (`Settings → Advanced`):** Reveals the **Prompt size** gauge (KB, estimated tokens, and stable vs. dynamic balance) and **Previous versions** rollback right inside **Library**.

---

## 7. Safety, Auto-Review & Question Cards

Open **Settings → Safety** (`⌘,`) to review and tune guardrails:

- **Ask before risky actions:** Pauses actions like pushing commits, resetting git state, merging PRs, deploying, or sending external data with an inline **Allow once / Always allow / Don't allow** card.
- **Always-ask critical protections:** Destructive file deletes (`rm -rf`), force pushes, credential/SSH edits (`.env`, keys), and database drops always require per-action approval.
- **Custom Safety Rules:** Add plain-English **Ask** or **Allow** rules (workspace-wide or per Bot), and review **Recent safety checks** anytime.
- **Question Cards:** When a Bot needs a quick choice, click an option button directly on its inline Question Card or type a custom reply.

---

## 8. Schedules, Follow-Ups & Webhooks

Press `⌘R` to open the **Schedules Hub**:

- Switch between **All** schedules and the **Upcoming** 7-day timeline, toggle schedules on/off, click **+ New schedule**, or open any routine to test-run or edit it.
- Use **Read-only** mode for monitoring routines that should only inspect, and **Quiet when idle** so check-ins stay silent when there is nothing new to report.
- For webhook-triggered routines, copy the routine's endpoint and Bearer key from its detail dialog—and click **Rotate** anytime to issue a fresh key.

---

## 9. Sharing & Backing Up Teams

- **Export a Team Playbook (`.md`):** Open **Settings → Advanced → Share or import team (.md)** (or click **Share** in a Bot's Details drawer) to export a single Bot, a Section, or your entire team as a readable Markdown playbook. Private chats, personal memories, and webhook keys are stripped automatically.
- **Import a Playbook:** Paste or upload a `.md` playbook in the same dialog to preview the teammates, groups, skills, and paused starter schedules before adding them.
- **Check Local Storage:** Run `npm run status` in the plugin folder anytime to see where your local team data, skills, and Bot Drives are stored for backups.
