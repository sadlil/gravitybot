<p align="left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-lockup-dark.svg" />
    <img src="assets/logo-lockup.svg" alt="GravityBot — Persistent AI teammates, built natively for Antigravity" height="76" />
  </picture>
</p>

# GravityBot

**Persistent AI teammates inside Antigravity — organized like contacts, built for real work.**

[Get Started](#get-started) · [Walkthrough](#see-studio-in-action) · [Features](#everything-you-can-do) · [Shortcuts](#keyboard-shortcuts) · [User Guide](docs/USER_GUIDE.md)

---

GravityBot turns Antigravity into a calm, persistent team studio. Instead of repeating your preferences in disposable chats, you build a roster of teammates—each with its own role, response style, memory, reusable `/skills`, schedules, safety guardrails, and dedicated Bot Computer—and collaborate with them in 1:1 chats or multi-Bot Group Rooms.

![GravityBot Studio workspace showing pinned teammates, collapsible sections, directional handoff pills, scheduled receipt card, and inline Auto-Review approval card](docs/screenshots/hero.png)

---

## Get Started

### 1. Install the Plugin

Link GravityBot into Antigravity's global plugins directory (zero extra packages to install):

```bash
ln -s /path/to/gravitybot ~/.gemini/config/plugins/gravitybot
```

Antigravity picks it up automatically—no restart needed.

### 2. Open GravityBot Studio

Launch Studio from any Antigravity surface:

- **Aux Pane (`+` menu):** **GravityBot**
- **Left Sidebar:** **GravityBot**
- **Any Antigravity chat:** `[Open GravityBot Studio](sidecar://gravitybot/studio/)`

### 3. Hatch Your First Teammate

- **Start fresh (`⌘N`):** Pick an icon and accent color, name your Bot, and tell it its job right in chat.
- **Pick a template:** Open **Bot Templates** to add one of 9 ready-made specialists—or add **Dr Eggbot** and paste rough notes to design a custom Bot for you.
- **Ask from any chat:** Tell Antigravity *"Create a GravityBot named Vera for code reviews under Engineering"* and open Studio.

---

## See Studio in Action

A quick tour through 1:1 chats, native Marketplace plugin cards, 1-click Question Cards, multi-Bot Group Rooms, the Bot Computer Shell & Browser window, and Dark Mode:

![GravityBot Studio walkthrough recording](docs/screenshots/walkthrough.gif)

---

## Everything You Can Do

### 1. Create & Shape Teammates in Seconds

GravityBot starts with a clean slate—no pre-filled clutter. Click **+** (`⌘N`) to pick from 11 vector icons and 12 accent colors, or open **Bot Templates** for 9 ready-made archetypes:

- **Dr Eggbot** (*Bot Maker & Auditor*) — Paste rough notes or a workflow idea to hatch a well-scoped Bot with guardrails, or ask it to audit your existing roster.
- **Atlas** (*Chief of Staff*), **Vera** (*Code & PR Reviewer*), **Sentinel** (*Security & Risk Auditor*), **Pixel** (*Test & QA Verifier*), **Orion** (*Research & Architecture*), **Quill** (*Docs & Release Notes*), **Pulse** (*Incident & Triage*), and **Miso** (*Workflow & Follow-ups*).

You never have to wrestle with long settings forms: just tell a Bot its focus, preferences, rules, or schedule in chat. Every change made from chat posts a compact **Config Receipt** card with a one-click **Undo** button, and every teammate also syncs automatically so you can invoke them from regular Antigravity chats outside Studio.

![Create New Bot dialog showing icon shapes, accent colors, name, role, and optional details](docs/screenshots/create-bot.png)

![Bot Templates gallery with Dr Eggbot and eight ready-made teammates](docs/screenshots/bot-templates.png)

---

### 2. A Calm Workspace Built for Everyday Flow

Designed with **Google Sans** typography and **Fira Code** code blocks, Studio stays fast and readable in Light Mode, Dark Mode, or System Theme:

- **Pinned Tiles & Collapsible Sections:** Pin priority Bots or Group Rooms into a 2-column grid at the top, drag and drop teammates into custom sections (with shared section notes and an optional Lead Bot), keep your exact manual order, and hide quieter Bots neatly under **Hidden**.
- **Per-Bot & Mid-Chat Response Styles:** Bots run on **Default** for balanced speed and quality, or switch anytime between **Fast**, **Balanced**, **Deep**, **Pro**, **Light**, and **Ultra-light**.
- **Smooth Messaging Ergonomics:** Queue follow-up messages while a Bot is still working (with **Send now** or remove controls), switch threads without losing unfinished thoughts thanks to auto-saved drafts (`Draft: …` in the sidebar), quote-reply or react with emoji on any message, toggle **Send with `⌘↵`** in Settings, and work comfortably in narrow panes or mobile viewports.
- **Instant Search (`⌘K`) & Find-in-Chat (`⌘F`):** Jump directly to any Bot, topic, saved skill, schedule, or past message in a single keystroke.

![GravityBot Dark Mode workspace showing Vera Code & PR Reviewer and resizable 4-tab Details drawer](docs/screenshots/bot-workspace-dark.png)

![Quick Search palette matching topics, Bots, skills, schedules, and messages](docs/screenshots/quick-search.png)

---

### 3. Native Antigravity Cards & Rich Chat

Bot replies render rich, interactive Antigravity elements right inside the conversation:

- **Marketplace Plugin Cards:** When a Bot recommends a plugin (like Google Docs, Google Calendar, GitHub, or Figma), click **Add**, **Enable**, or **Sign in** directly on the card.
- **Interactive Embedded Widgets:** View sandboxed HTML visualizations and interactive outputs inline with automatic Light/Dark theme syncing.
- **Actionable Links & Rich Markdown:** Click file chips (`README.md`) to open files, jump to other teammates with `#BotName` pills, step through multi-slide carousels, and read GitHub-style callout alerts, task checklists, tables, and copyable Mermaid/code blocks.

![Studio chat rendering clickable file chips, task checklists, Tip alert, Marketplace plugin cards, and emoji reactions](docs/screenshots/rich-chat-components.png)

---

### 4. Group Rooms, Teammate Handoffs & Topics

Bring 2 to 6 teammates into a shared **Group Room** (`⇧⌘N`) to tackle work together:

- **Flexible Reply Routing:** Group Rooms default to **Everyone** so every active teammate chimes in together—or switch in Group Details to **Best match**, **Lead only**, or **@Mentions**. Type `@everyone` from the mention picker anytime to wake all active Bots in parallel.
- **Clean Handoffs & Room Controls:** When teammates pass work to each other, Studio summarizes it in centered directional pills (`Message sent to …` / `Message received from …`). Pause or resume individual members in a room without removing them.
- **Topics (`⌘T`) & Background Tasks:** Spin off focused side topics under any Bot so main conversations stay uncluttered, with linked progress cards connecting delegated tasks back to the origin thread.

![Multi-Bot Group Room with Launch Crew in Everyone mode and Group Details drawer](docs/screenshots/group-chat.png)

---

### 5. Bot Computers: Live Browser, Sandboxed Shell & Shared Drive

Every Bot includes its own dedicated **Bot Computer** right inside Studio—giving it a live browser, an isolated shell terminal, and private + team file storage:

- **Simple Off / Bot Computer Control:** Switch between **Off** (chat & memory only) and **Bot Computer** (dedicated browser, isolated shell, and files) in the **Computer** drawer tab, or override for a single chat from the composer `+` menu.
- **Watch Live — Browser & Shell:** When a Bot actively uses its computer, a live mini preview and **Watch** button appear right in chat. Open the resizable **Computer Window** (or pop it out into its own window) to switch between:
  - **Browser:** Live viewport with navigation controls, URL bar, multi-tab strip, and direct click/scroll/type interaction. When a site asks for login or payment, Studio pauses automatically with a **Sign-in / Payment Takeover** bar (including a masked password toggle) so you can finish sign-in and click **Done — Continue**. Once the task finishes, browser sessions and temporary frames clean up automatically.
  - **Shell:** Live terminal view showing commands and output running inside an OS-level sandbox confined strictly to the Bot's workspace.
- **Private Bot Drive & Shared Team Drive:** Browse each Bot's own drive or switch to **Shared** to upload files (up to 10 MB), preview text or images inline, share outputs across teammates with one click, and download results.

![Bot Details Computer tab showing Off and Bot Computer selector, Private and Shared Drive browser, and inline file preview](docs/screenshots/computer-drawer.png)

![Expanded Bot Computer window showing live Browser viewport](docs/screenshots/computer-browser.png)

![Expanded Bot Computer window showing live OS-sandboxed Shell terminal output](docs/screenshots/computer-shell.png)

---

### 6. Three-Tier Memory, Reusable `/skills` & Library

GravityBot remembers context at the right scope without cluttering prompts:

- **Private Bot Memory:** Pin key preferences and rules, organize notes with topics or expiration dates, and review preferences your Bot spotted in **Noticed** (*Remember* or *Skip*—nothing unreviewed is used until you approve).
- **Section & Workspace Knowledge:** Store team decisions and conventions per Section, or workspace-wide facts and standing guidelines in **Settings → Knowledge**.
- **Automatic Privacy & Hygiene:** Sensitive tokens and credentials are automatically scrubbed before saving. Use **Organize memory** to extract preferences, tidy stale notes, or undo memory changes anytime.
- **Reusable `/skills` & Library:** Turn repeatable checklists into saved skills—toggle them per Bot in **Library**, run them with one click (**Run**), pick them from the composer `+` menu, or invoke `/<skill-name>` in chat. Enable **Advanced mode** in Settings to also inspect a Bot's compiled **Prompt size** and restore **Previous versions** of a Bot's profile.

![Bot Details Memory tab showing unreviewed noticed preferences and pinned rules](docs/screenshots/memory-panel.png)

![Bot Details Library tab showing saved Skills toggles, Run buttons, and Prompt size gauge](docs/screenshots/library-inspector.png)

---

### 7. Safety, Auto-Review & 1-Click Question Cards

You stay in control of every impactful action without slowing down routine work:

- **Inline Auto-Review Approvals:** Destructive deletes, force pushes, deploys, credential edits, and external sends pause automatically with an inline **Allow once / Always allow / Don't allow** card in both 1:1 and Group rooms (critical checks like force pushes, `rm -rf`, and `.env` edits always ask per action).
- **Hard `"Never do"` & Custom Rules:** Set permanent `"Never do"` guardrails per Bot, tell any Bot *"always ask before X"*, or manage workspace-wide and per-Bot **Ask / Allow** rules and inspect recent safety checks under **Settings → Safety**.
- **1-Click Question Cards:** When a Bot needs a decision, it surfaces a structured **Question Card** with clickable options plus a quick free-text reply box.

![Inline Question Card and Auto-Review Approval Card in chat](docs/screenshots/approval-and-question.png)

![Two-column Settings dialog showing Safety toggle and Custom safety rules](docs/screenshots/settings-safety.png)

---

### 8. Schedules, Follow-Ups & Webhooks

Open the **Schedules Hub (`⌘R`)** or ask any Bot in plain language (*"every weekday at 9am summarize open PRs"* or *"check back in 30 minutes"*):

- **All & Upcoming Views:** Toggle schedules on or off, inspect the **Upcoming** 7-day timeline, and test-run any schedule on demand.
- **Quiet, Safe Check-Ins:** Mark recurring monitors as **Read-only** so they inspect without making edits, enable **Quiet when idle** so silent checks don't spam chat, and rely on automatic pause if a schedule hits repeated errors or needs your input.
- **Webhook Triggers:** Kick off any Bot from CI or external scripts using an authenticated webhook link with one-click key rotation.

![Schedules Hub listing active cron, interval, and webhook routines](docs/screenshots/schedules.png)

---

### 9. Share or Import Team Playbooks (`.md`)

Export any Bot, Section, or your full roster from **Settings → Advanced → Share or import team (.md)** (or a Bot's **Share** button). GravityBot produces a clean Markdown playbook you can share with teammates or commit to a repo:

- Private conversations, personal memories, and webhook keys are **never** exported.
- Imported schedules always arrive **paused** so you can review them before turning them on.

---

## Keyboard Shortcuts

Press `⌘ /` anywhere in Studio to view the shortcuts panel:

| Shortcut | Action |
| :--- | :--- |
| `⌘ K` | Quick Search across Bots, topics, skills, schedules, and messages |
| `⌘ F` | Find in current conversation |
| `⌘ N` | Create New Bot |
| `⌘ T` | Start a new topic |
| `⇧ ⌘ N` | Create a new Group chat |
| `⌘ B` | Toggle left sidebar |
| `⌘ R` | Open Schedules Hub |
| `⌘ ⇧ I` | Toggle Bot Details drawer |
| `⌘ ,` | Open Settings |
| `⌘ [` / `⌘ ]` | Switch to previous / next chat |

---

## Learn More

- **[User Guide](docs/USER_GUIDE.md)** — Practical recipes for training teammates, running Group Rooms, using Bot Computers & Drives, authoring `/skills`, managing safety rules, and backing up your team.
- **[Architecture](docs/ARCHITECTURE.md)** — Storage, prompt compilation, sandbox boundaries, and Auto-Review policy precedence (for contributors).
- **[MCP, HTTP API & Webhooks](docs/API_AND_WEBHOOKS.md)** — Complete MCP tool reference, Studio HTTP routes, webhook payloads, and developer environment options.
