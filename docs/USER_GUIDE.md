# GravityBot User Guide

A practical handbook for installing and using GravityBot Studio—from hatching your first teammate and connecting Antigravity services to running Group Rooms, Bot Computers, memory, `/skills`, schedules, and safety guardrails.

---

## 1. Installing, Updating & Uninstalling

GravityBot requires only Node.js and Antigravity (zero extra npm dependencies).

### Recommended: Antigravity CLI (`agy plugin install`)

```bash
# Install directly from GitHub
agy plugin install https://github.com/sadlil/gravitybot

# Or install from a local clone
git clone https://github.com/sadlil/gravitybot.git
agy plugin install ./gravitybot
```

Inside an interactive `agy` session, you can also run `/plugin install ./gravitybot` and manage it anytime via `/plugin`.

### Without the `agy` CLI (or Contributor Live Mode)

Clone the repository and run the built-in installer:

```bash
git clone https://github.com/sadlil/gravitybot.git
cd gravitybot
npm run install-plugin
```

- By default, `npm run install-plugin` uses `agy plugin install` when `agy` is available in `PATH`, or copies a clean, self-contained plugin bundle into `~/.gemini/config/plugins/gravitybot`.
- **Contributors:** Pass `--link` (`npm run install-plugin -- --link`) so Antigravity loads directly from your working checkout while you edit code.
- **Force a standalone copy:** `npm run install-plugin -- --copy`.

### Updating & Uninstalling

All user state—your Bots, chats, memories, saved `/skills`, and Bot Drives—lives in `${PLUGIN_DATA}`, completely separate from the installed plugin directory.

- **Update:** Re-run `agy plugin install https://github.com/sadlil/gravitybot` (or `git pull && npm run install-plugin`).
- **Verify:** Run `agy plugin list` or `npm run status`.
- **Uninstall:** Run `agy plugin uninstall gravitybot` (or `npm run uninstall-plugin`), or remove GravityBot from **Customizations → Installed** in Antigravity. Your data in `${PLUGIN_DATA}` is preserved automatically.

Once enabled, GravityBot shows up in Antigravity's **Customizations → Installed** list and runs natively inside Antigravity's Left Sidebar and Aux Pane:

![GravityBot installed under Antigravity Customizations and running live inside the Aux Pane](screenshots/antigravity-plugin.png)

---

## 2. Creating & Training Your Teammates

On first launch, GravityBot introduces **Atlas** (*Chief of Staff*) with a read-only daily **Morning Briefing** (9:00 AM) so you can start working right away (if you delete Atlas, GravityBot respects your choice and won't recreate it). Add more teammates however feels most natural:

### Start from a Template (or Dr Eggbot)

Click **Bot Templates** at the bottom of the left sidebar to choose from 9 ready-made teammates:

- **Dr Eggbot** (*Bot Maker & Auditor*) — Paste rough notes, a role idea, or a checklist, and Dr Eggbot suggests names, builds standing instructions and guardrails, and audits your existing roster for overlap or missing safety boundaries.
- **Atlas** (*Chief of Staff*) — Priorities, coordination, and daily morning briefings.
- **Vera** (*Code & PR Reviewer*) — Diff reviews, regressions, edge cases, and test coverage.
- **Sentinel** (*Security & Risk Auditor*) — Auth boundaries, secret hygiene, and risk audits.
- **Pixel** (*Test & QA Verifier*) — Bug reproduction and deterministic test verification.
- **Orion** (*Research & Architecture*), **Quill** (*Docs & Release Notes*), **Pulse** (*Incident & Triage*), and **Miso** (*Workflow & Follow-ups*).

Starter schedules bundled with templates you add manually arrive **paused** so nothing runs until you switch it on.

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

## 3. Antigravity Connectors (Gmail, Calendar, GitHub & MCP)

Every OAuth plugin CLI (like **Gmail**, **Google Calendar**, and **Google Docs**) and MCP server (like **GitHub** and **Figma**) connected in Antigravity is automatically shared across **all** your GravityBot teammates—even when a Bot's Computer mode is set to **Off** (*Chat only*).

- **Check Connected Services:** Click the **Connectors** plug icon next to **Settings** at the bottom of the left sidebar (or search **Connectors** in `⌘K`). A green dot and counter show how many services are ready right now.
- **Sign In or Enable in One Click:**
  - **Connected** services display their active account (for example, `alex@acme.dev`) or MCP transport.
  - **Installed · Needs sign-in** plugins show a **Sign in** button to complete OAuth in Antigravity.
  - **Disabled** plugins or MCP servers show an **Enable** button to turn them on immediately without leaving Studio.
- **Multiple Accounts:** If you have more than one account connected for a plugin (such as personal and work Gmail), simply tell your Bot which one to use—Antigravity handles account selection cleanly via `AGY_ACCOUNT`.
- **Safe by Default:** Read-only connector commands (searching emails, checking free/busy, listing issues) run smoothly in any mode, while external sends (`send`, `reply`, `share`, `invite`), deletes (`trash`, `delete`, `cancel`), and local file transfers still pause for Auto-Review approval.

---

## 4. Organizing Your Studio

- **Pin Priority Chats:** Right-click any Bot or Group Room (or open its Details drawer with `⌘⇧I`) and turn on **Pinned** to highlight it in the 2-column grid at the top of the sidebar.
- **Collapsible Sections:** Group teammates under custom sections (like *Engineering*, *Product & Ops*, or *Personal*) with optional **Shared context** and a **Lead Bot**. Every Bot in a section inherits its shared notes.
- **Manual Drag-and-Drop Order:** Drag Bots into sections or reorder them freely—Studio remembers your exact layout.
- **Hide & Unread Controls:** Right-click any Bot to rename it, mark unread, duplicate it with a fresh chat, reset its conversation, or move it under **Hidden** in the sidebar footer.
- **Topics (`⌘T`):** Start a focused topic sub-thread under any Bot (`⌘T` or composer **+ → New topic**) to keep side investigations separate from the main thread.
- **Themes & Layout:** Choose **Follow System**, **Light**, or **Dark** under **Settings → General**, resize the right Details drawer by dragging its divider, or toggle the left sidebar with `⌘B`.

---

## 5. Chat Ergonomics & Native Antigravity Cards

- **Response Styles:** Bots default to **Default** (balanced speed and quality). Switch per Bot in the Details drawer—or enable **Settings → Advanced → Advanced mode** to switch per message right from the composer (**Default**, **Fast**, **Balanced**, **Deep**, **Pro**, **Light**, **Ultra-light**).
- **Queueing While a Bot Works:** Keep typing and sending follow-ups while a Bot is busy. Queued messages sit neatly above the composer with **Send now** and remove controls.
- **Auto-Saved Drafts:** Unfinished messages, quote-replies, and chosen `/skills` save automatically per thread (previewed as `Draft: …` in the sidebar).
- **Quote-Replies, Reactions & Send Key:** Hover any message to quote-reply or add an emoji reaction. If you prefer `Enter` to insert newlines, enable **Send with `⌘↵`** in **Settings → General**.
- **Interactive Antigravity Cards:** Bot messages natively render clickable file chips, `#BotName` jump links, interactive carousels, callout alerts, checklists, Mermaid/code blocks, embedded interactive widgets, and Marketplace **Plugin Cards** with one-click **Add**, **Enable**, or **Sign in** buttons.
- **Search Anywhere:** Press `⌘K` to jump across Bots, topics, skills, schedules, connectors, and messages, or `⌘F` to search inside the current chat.

---

## 6. Collaborating in Group Rooms (`⇧⌘N`)

1. Press `⇧⌘N` and select 2 to 6 Bots.
2. Click the room header (or press `⌘⇧I`) to open **Group details** and choose **Who replies**:
   - **Everyone** *(default)* — All active Bots in the room respond together in parallel.
   - **Best match** — Routes un-mentioned messages to the teammate whose role fits best, falling back to the **Lead**.
   - **Lead only** — Only the Lead Bot replies unless another teammate is `@mentioned`.
   - **@Mentions** — Bots reply only when tagged with `@Name` (or `@everyone` from the mention picker to wake all active Bots at once).
3. **Teammate Handoffs & Pausing:** Bots can hand off tasks to each other (displayed as clean directional pills like `Message sent to …` / `Message received from …`), and you can click **Pause / Resume** next to any member in Group Details to mute them temporarily without removing them.

---

## 7. Using Bot Computers (Browser, Shell & Drive)

Open any Bot's Details drawer (`⌘⇧I`) and switch to the **Computer** tab:

- **Off vs. Bot Computer:** Pick **Off** for chat, memory, and Antigravity Connectors only, or **Bot Computer** (default) to give the Bot its own dedicated browser, isolated shell workspace, and file storage. You can also override Computer mode for a single thread from the composer **+** menu.
- **Watching Live (`Browser` & `Shell`):** Whenever a Bot actively uses its computer, a live preview chip and **Watch** button appear in chat. Click **Watch** (or **Open** in the Computer tab) to launch the Computer Window and switch between:
  - **Browser:** Watch pages load live, navigate with Back/Forward/Reload or the address bar, switch tabs, and click or type directly inside the page.
  - **Shell:** Watch commands and terminal output run inside an OS-confined sandbox restricted strictly to the Bot's workspace.
- **Sign-in & Payment Takeover:** If a Bot reaches a login or payment screen, Studio pauses with a **Sign-in / Payment Takeover** card and shows a masked input bar at the bottom of the Computer Window. Sign in directly and click **Done — Continue** so the Bot can pick up right where it paused. When the task finishes, browser sessions and temporary preview frames clean up automatically.
- **Private & Shared Drive:** Switch between the Bot's private drive and **Shared** to upload inputs (**+ Add**, up to 10 MB per file), preview text or images inline, share outputs with all other Bots (**Share**), or download files.

---

## 8. Three-Tier Memory, `/skills` & Library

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

## 9. Safety, Auto-Review & Question Cards

Open **Settings → Safety** (`⌘,`) to review and tune guardrails:

- **Ask before risky actions:** Pauses actions like pushing commits, resetting git state, merging PRs, deploying, or sending external data (including connector sends and deletes) with an inline **Allow once / Always allow / Don't allow** card.
- **Always-ask critical protections:** Destructive file deletes (`rm -rf`), force pushes, credential/SSH edits (`.env`, keys), and database drops always require per-action approval.
- **Custom Safety Rules:** Add plain-English **Ask** or **Allow** rules (workspace-wide or per Bot), and review **Recent safety checks** anytime.
- **Question Cards:** When a Bot needs a quick choice, click an option button directly on its inline Question Card or type a custom reply.

---

## 10. Schedules, Follow-Ups, Webhooks & Backups

### Schedules Hub (`⌘R`)

- Switch between **All** schedules and the **Upcoming** 7-day timeline, toggle schedules on/off, click **+ New schedule**, or open any routine to test-run or edit it.
- Use **Read-only** mode for monitoring routines that should only inspect, and **Quiet when idle** so check-ins stay silent when there is nothing new to report.
- For webhook-triggered routines, copy the routine's endpoint and Bearer key from its detail dialog—and click **Rotate** anytime to issue a fresh key.

### Sharing & Backing Up Teams

- **Export a Team Playbook (`.md`):** Open **Settings → Advanced → Share or import team (.md)** (or click **Share** in a Bot's Details drawer) to export a single Bot, a Section, or your entire team as a readable Markdown playbook. Private chats, personal memories, and webhook keys are stripped automatically.
- **Import a Playbook:** Paste or upload a `.md` playbook in the same dialog to preview the teammates, groups, skills, and paused starter schedules before adding them.
- **Inspect Local Storage:** Run `npm run status` anytime to see where your local team data, skills, and Bot Drives are stored for backups.
