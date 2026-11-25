<p align="left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-lockup-dark.svg" />
    <img src="assets/logo-lockup.svg" alt="GravityBot — Persistent AI teammates, built natively for Antigravity" height="76" />
  </picture>
</p>

# GravityBot

**Persistent AI teammates inside Antigravity — organized like contacts, connected to your tools, built for real work.**

[Install](#install) · [Walkthrough](#see-studio-in-action) · [Features](#everything-you-can-do) · [Shortcuts](#keyboard-shortcuts) · [User Guide](docs/USER_GUIDE.md)

---

GravityBot turns Antigravity into a calm, persistent team studio. Instead of repeating your preferences in disposable chats, you build a roster of teammates—each with its own role, response style, memory, reusable `/skills`, schedules, safety guardrails, and dedicated Bot Computer—while sharing your connected Antigravity services (Gmail, Google Calendar, GitHub, Figma, and MCP servers) across 1:1 chats and multi-Bot Group Rooms.

![GravityBot Studio workspace showing pinned teammates, collapsible sections, Connectors status badge, directional handoff pills, scheduled receipt card, and inline Auto-Review approval card](docs/screenshots/hero.png)

---

## Install

GravityBot has zero external runtime dependencies—just Node.js and Antigravity.

### Option 1: Antigravity CLI (Recommended)

Install directly from GitHub in one command:

```bash
agy plugin install https://github.com/sadlil/gravitybot
```

Already cloned the repo locally? Install from the directory (or run `/plugin install ./gravitybot` inside an interactive `agy` session):

```bash
agy plugin install ./gravitybot
```

Antigravity validates the manifest, installs all components, and loads GravityBot automatically—no restart needed.

### Option 2: Built-in Installer (No `agy` CLI Required)

If you use the Antigravity App or IDE without the `agy` CLI in your `PATH`, clone the repository and run the built-in installer:

```bash
git clone https://github.com/sadlil/gravitybot.git
cd gravitybot
npm run install-plugin
```

`npm run install-plugin` delegates to `agy plugin install` when available and otherwise copies a clean, self-contained plugin bundle into `~/.gemini/config/plugins/gravitybot`.

> [!TIP]
> **Contributing or hacking on GravityBot?** Run `npm run install-plugin -- --link` so Antigravity loads directly from your working tree without copying files on each edit.

### Verify, Update & Uninstall

```bash
# Verify the plugin is installed and enabled
agy plugin list

# Update to the latest version (your Bots, memories, skills, and Drives stay intact in PLUGIN_DATA)
agy plugin install https://github.com/sadlil/gravitybot
# or, from a local clone:
git pull && npm run install-plugin

# Uninstall cleanly (preserves your team data in PLUGIN_DATA)
agy plugin uninstall gravitybot
# or:
npm run uninstall-plugin
```

### Open GravityBot Studio & Hatch Your First Teammate

Once installed, GravityBot appears under **Customizations → Installed** in Antigravity and runs natively inside the Antigravity App from any surface:

- **Aux Pane (`+` menu):** **GravityBot**
- **Left Sidebar:** **GravityBot**
- **Any Antigravity chat:** `[Open GravityBot Studio](sidecar://gravitybot/studio/)`

![GravityBot installed as a native Antigravity plugin under Customizations > Installed and running live inside the Antigravity Aux Pane](docs/screenshots/antigravity-plugin.png)

Then start right away with your built-in **Atlas** (*Chief of Staff*) teammate—or grow your roster however feels most natural:

- **Chat with Atlas right away:** On first open, **Atlas** is ready to help prioritize work and comes with a read-only daily **Morning Briefing** schedule (9:00 AM).
- **Start fresh (`⌘N`):** Pick an icon and accent color, name a new Bot, and tell it its job right in chat.
- **Pick a template:** Open **Bot Templates** to add one of 9 ready-made specialists—or add **Dr Eggbot** and paste rough notes to design a custom Bot for you.
- **Ask from any chat:** Tell Antigravity *"Create a GravityBot named Vera for code reviews under Engineering"* and open Studio.

---

## See Studio in Action

A quick tour through 1:1 chats, the Antigravity Connectors menu, native Marketplace plugin cards, 1-click Question Cards, multi-Bot Group Rooms, the Bot Computer Browser & Shell window, and Dark Mode:

![GravityBot Studio walkthrough recording](docs/screenshots/walkthrough.gif)

---

## Everything You Can Do

### 1. Create & Shape Teammates in Seconds

GravityBot opens with **Atlas** (*Chief of Staff*) ready to go—including a daily read-only **Morning Briefing**—so you can start chatting immediately without boilerplate setup. When you're ready to grow your team, click **+** (`⌘N`) to choose from 11 vector icons and 12 accent colors, or open **Bot Templates** for 9 ready-made specialists:

- **Dr Eggbot** (*Bot Maker & Auditor*) — Paste rough notes or a workflow idea to hatch a well-scoped Bot with guardrails, or ask it to audit your existing roster.
- **Atlas** (*Chief of Staff*), **Vera** (*Code & PR Reviewer*), **Sentinel** (*Security & Risk Auditor*), **Pixel** (*Test & QA Verifier*), **Orion** (*Research & Architecture*), **Quill** (*Docs & Release Notes*), **Pulse** (*Incident & Triage*), and **Miso** (*Workflow & Follow-ups*).

You never have to wrestle with long settings forms: just tell a Bot its focus, preferences, rules, or schedule in chat. Every change made from chat posts a compact **Config Receipt** card with a one-click **Undo** button, and every teammate syncs automatically so you can also invoke them from regular Antigravity chats outside Studio.

![Create New Bot dialog showing icon shapes, accent colors, name, role, and optional details](docs/screenshots/create-bot.png)

![Bot Templates gallery with Dr Eggbot and eight ready-made teammates](docs/screenshots/bot-templates.png)

---

### 2. Antigravity Connectors — Shared Across Every Bot

Every service you connect in Antigravity—OAuth CLI plugins like **Gmail**, **Google Calendar**, and **Google Docs**, plus MCP servers like **GitHub** and **Figma**—works automatically for every GravityBot teammate in **all** Computer modes, including **Chat only**:

- **Live Connectors Menu:** Click the plug button next to **Settings** in the sidebar footer (with a live green badge showing how many services are ready) to inspect connected accounts, trigger **Sign in** for installed plugins awaiting OAuth, or click **Enable** on disabled connectors without leaving Studio.
- **Built-in Safety Guards:** Read-only lookups (searching mail, checking calendar free/busy, listing PRs) run smoothly without switching Computer modes, while external sends, deletes, and local file transfers remain protected by Auto-Review and strict single-command verification.
- **Zero Secret Storage:** GravityBot reads only public plugin manifests and non-secret connection status—OAuth tokens and API keys stay strictly inside Antigravity.

![Antigravity Connectors popover next to Settings showing connected Gmail, Google Calendar, Figma, GitHub, and Sign in for Google Docs](docs/screenshots/connectors.png)

---

### 3. A Calm Workspace Built for Everyday Flow

Designed with **Google Sans** typography and **Fira Code** code blocks, Studio stays fast and readable in Light Mode, Dark Mode, or System Theme:

- **Pinned Tiles & Collapsible Sections:** Pin priority Bots or Group Rooms into a 2-column grid at the top, drag and drop teammates into custom sections (with shared section notes and an optional Lead Bot), keep your exact manual order, and tuck quieter Bots under **Hidden**.
- **Per-Bot & Mid-Chat Response Styles:** Bots run on **Default** for balanced speed and quality, or switch anytime between **Fast**, **Balanced**, **Deep**, **Pro**, **Light**, and **Ultra-light**.
- **Smooth Messaging Ergonomics:** Queue follow-up messages while a Bot is working (with **Send now** or remove controls), switch threads without losing unfinished thoughts thanks to auto-saved drafts (`Draft: …` in the sidebar), quote-reply or react with emoji on any message, toggle **Send with `⌘↵`** in Settings, and work comfortably in narrow panes or mobile viewports.
- **Instant Search (`⌘K`) & Find-in-Chat (`⌘F`):** Jump directly to any Bot, topic, saved skill, schedule, connector menu, or past message in a single keystroke.

![GravityBot Dark Mode workspace showing Vera Code & PR Reviewer, live Connectors indicator, and resizable 4-tab Details drawer](docs/screenshots/bot-workspace-dark.png)

![Quick Search palette matching topics, Bots, skills, schedules, and messages](docs/screenshots/quick-search.png)

---

### 4. Native Antigravity Cards & Rich Chat

Bot replies render rich, interactive Antigravity elements right inside the conversation:

- **Marketplace Plugin Cards:** When a Bot recommends a plugin (like Google Docs, Google Calendar, GitHub, or Figma), click **Add**, **Enable**, or **Sign in** directly on the card.
- **Interactive Embedded Widgets:** View sandboxed HTML visualizations and interactive outputs inline with automatic Light/Dark theme syncing.
- **Actionable Links & Rich Markdown:** Click file chips (`README.md`) to open files, jump to other teammates with `#BotName` pills, step through multi-slide carousels, and read GitHub-style callout alerts, task checklists, tables, and copyable Mermaid/code blocks.

![Studio chat rendering clickable file chips, task checklists, Tip alert, Marketplace plugin cards, and emoji reactions](docs/screenshots/rich-chat-components.png)

---

### 5. Group Rooms, Teammate Handoffs & Topics

Bring 2 to 6 teammates into a shared **Group Room** (`⇧⌘N`) to tackle work together:

- **Flexible Reply Routing:** Group Rooms default to **Everyone** so every active teammate chimes in together—or switch in Group Details to **Best match**, **Lead only**, or **@Mentions**. Type `@everyone` from the mention picker anytime to wake all active Bots in parallel.
- **Clean Handoffs & Room Controls:** When teammates pass work to each other, Studio summarizes it in centered directional pills (`Message sent to …` / `Message received from …`). Pause or resume individual members in a room without removing them.
- **Topics (`⌘T`) & Background Tasks:** Spin off focused side topics under any Bot so main conversations stay uncluttered, with linked progress cards connecting delegated tasks back to the origin thread.

![Multi-Bot Group Room with Launch Crew in Everyone mode and Group Details drawer](docs/screenshots/group-chat.png)

---

### 6. Bot Computers: Live Browser, Sandboxed Shell & Shared Drive

Every Bot includes its own dedicated **Bot Computer** right inside Studio—giving it a live browser, an isolated shell terminal, and private + team file storage:

- **Simple Off / Bot Computer Control:** Switch between **Off** (chat, memory, and Antigravity Connectors only) and **Bot Computer** (dedicated browser, isolated shell, and files) in the **Computer** drawer tab, or override for a single chat from the composer `+` menu.
- **Watch Live — Browser & Shell:** When a Bot actively uses its computer, a live mini preview and **Watch** button appear right in chat. Open the resizable **Computer Window** (or pop it out into its own window) to switch between:
  - **Browser:** Live viewport with navigation controls, URL bar, multi-tab strip, SSRF protection, and direct click/scroll/type interaction. When a site asks for login or payment, Studio pauses automatically with a **Sign-in / Payment Takeover** bar (including a masked password toggle) so you can finish sign-in and click **Done — Continue**. Once the task finishes, browser sessions and temporary frames clean up automatically.
  - **Shell:** Live terminal view showing commands and output running inside an OS-level sandbox (macOS Seatbelt, Linux `bwrap`, or Windows restricted shell) confined strictly to the Bot's workspace.
- **Private Bot Drive & Shared Team Drive:** Browse each Bot's own drive or switch to **Shared** to upload files (up to 10 MB), preview text or images inline, share outputs across teammates with one click, and download results.

![Bot Details Computer tab showing Off and Bot Computer selector, Private and Shared Drive browser, and inline file preview](docs/screenshots/computer-drawer.png)

![Expanded Bot Computer window showing live Browser viewport](docs/screenshots/computer-browser.png)

![Expanded Bot Computer window showing live OS-sandboxed Shell terminal output](docs/screenshots/computer-shell.png)

---

### 7. Three-Tier Memory, Reusable `/skills` & Library

GravityBot remembers context at the right scope without cluttering prompts:

- **Private Bot Memory:** Pin key preferences and rules, organize notes with topics or expiration dates, and review preferences your Bot spotted in **Noticed** (*Remember* or *Skip*—nothing unreviewed is used until you approve).
- **Section & Workspace Knowledge:** Store team decisions and conventions per Section, or workspace-wide facts and standing guidelines in **Settings → Knowledge**.
- **Automatic Privacy & Hygiene:** Sensitive tokens and credentials are automatically scrubbed before saving. Use **Organize memory** to extract preferences, tidy stale notes, or undo memory changes anytime.
- **Reusable `/skills` & Library:** Turn repeatable checklists into saved skills—toggle them per Bot in **Library**, run them with one click (**Run**), pick them from the composer `+` menu, or invoke `/<skill-name>` in chat. Enable **Advanced mode** in Settings to also inspect a Bot's compiled **Prompt size** and restore **Previous versions** of a Bot's profile.

![Bot Details Memory tab showing pinned rules, remembered notes, quick add, and Organize memory](docs/screenshots/memory-panel.png)

![Bot Details Library tab showing pinned files, saved Skills toggles, and one-click Run buttons](docs/screenshots/library-inspector.png)

---

### 8. Safety, Auto-Review & 1-Click Question Cards

You stay in control of every impactful action without slowing down routine work:

- **Inline Auto-Review Approvals:** Destructive deletes, force pushes, deploys, credential edits, and external sends pause automatically with an inline **Allow once / Always allow / Don't allow** card in both 1:1 and Group rooms (critical checks like force pushes, `rm -rf`, and `.env` edits always ask per action).
- **Hard `"Never do"` & Custom Rules:** Set permanent `"Never do"` guardrails per Bot, tell any Bot *"always ask before X"*, or manage workspace-wide and per-Bot **Ask / Allow** rules and inspect recent safety checks under **Settings → Safety**.
- **1-Click Question Cards:** When a Bot needs a decision, it surfaces a structured **Question Card** with clickable options plus a quick free-text reply box.

![Inline Question Card and Auto-Review Approval Card in chat](docs/screenshots/approval-and-question.png)

![Two-column Settings dialog showing Safety toggle and Custom safety rules](docs/screenshots/settings-safety.png)

---

### 9. Schedules, Follow-Ups & Webhooks

Open the **Schedules Hub (`⌘R`)** or ask any Bot in plain language (*"every weekday at 9am summarize open PRs"* or *"check back in 30 minutes"*):

- **All & Upcoming Views:** Toggle schedules on or off, inspect the **Upcoming** 7-day timeline, and test-run any schedule on demand.
- **Quiet, Safe Check-Ins:** Mark recurring monitors as **Read-only** so they inspect without making edits, enable **Quiet when idle** so silent checks don't spam chat, and rely on automatic pause if a schedule hits repeated errors or needs your input.
- **Webhook Triggers:** Kick off any Bot from CI or external scripts using an authenticated webhook link with rate limiting and one-click key rotation.

![Schedules Hub listing active cron, interval, and webhook routines](docs/screenshots/schedules.png)

---

### 10. Share or Import Team Playbooks (`.md`)

Export any Bot, Section, or your full roster from **Settings → Advanced → Share or import team (.md)** (or a Bot's **Share** button). GravityBot produces a clean Markdown playbook you can share with teammates or commit to a repo:

- Private conversations, personal memories, and webhook keys are **never** exported.
- Imported schedules always arrive **paused** so you can review them before turning them on.

---

## Keyboard Shortcuts

Press `⌘ /` anywhere in Studio to view the shortcuts panel:

| Shortcut | Action |
| :--- | :--- |
| `⌘ K` | Quick Search across Bots, topics, skills, schedules, connectors, and messages |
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

- **[User Guide](docs/USER_GUIDE.md)** — Installation, Antigravity Connectors, training teammates, Group Rooms, Bot Computers & Drives, `/skills`, safety rules, and team backups.
- **[Architecture](docs/ARCHITECTURE.md)** — Storage, prompt compilation, connector discovery, sandbox boundaries, and Auto-Review policy precedence (for contributors).
- **[MCP, HTTP API & Webhooks](docs/API_AND_WEBHOOKS.md)** — Complete MCP tool reference, Studio HTTP routes, webhook payloads, CLI commands, and environment variables.
