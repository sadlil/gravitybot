<p align="left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-lockup-dark.svg" />
    <img src="assets/logo-lockup.svg" alt="GravityBot — Persistent AI teammates, built natively for Antigravity" height="76" />
  </picture>
</p>

# GravityBot

**Open-source, local-first AI teammates for [Google Antigravity 2.0](https://antigravity.google/product/antigravity-2/) — organized like contacts, protected by OS sandboxes & Auto-Review, and equipped with Chrome CDP browsers, 3-tier memory, Group Rooms, MCP tools, and scheduled routines.**

[![CI](https://github.com/sadlil/gravitybot/actions/workflows/ci.yml/badge.svg)](https://github.com/sadlil/gravitybot/actions/workflows/ci.yml)
[![CodeQL](https://github.com/sadlil/gravitybot/actions/workflows/codeql.yml/badge.svg)](https://github.com/sadlil/gravitybot/actions/workflows/codeql.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js >= 22.4](https://img.shields.io/badge/Node.js-%3E%3D22.4-339933?logo=node.js&logoColor=white)](package.json)
[![Runtime Dependencies: 0](https://img.shields.io/badge/Runtime%20Deps-0-brightgreen)](package.json)
[![GitHub Stars](https://img.shields.io/github/stars/sadlil/gravitybot?style=social)](https://github.com/sadlil/gravitybot/stargazers)

[Why GravityBot](#why-gravitybot) · [Install](#install) · [Walkthrough](#see-studio-in-action) · [Features](#what-gravitybot-can-do) · [Use Cases](#popular-use-cases) · [Comparison](#how-gravitybot-compares) · [FAQ](#faq) · [User Guide](docs/user_guide.md)

---

> **Disclaimer:** This is a personal project developed on personal time using publicly available knowledge. The views, code, and opinions expressed here are our own and do not represent, and are not endorsed by, our past, current, or future employers.

---

GravityBot turns the [Antigravity 2.0 Desktop App](https://antigravity.google/product/antigravity-2/) into a calm, **local-first multi-agent AI workspace**. Instead of repeating prompts in disposable one-off chats, you build a persistent roster of AI teammates (`Atlas`, `Vera`, `Sentinel`, `Pixel`, or your own custom Bots) that remember your conventions, connect safely to Antigravity OAuth & MCP tools, collaborate in **Group Rooms**, run scheduled monitors and webhooks, and execute tasks inside **OS-sandboxed Bot Computers** (`sandbox-exec` on macOS, `bwrap` on Linux) with zero external runtime dependencies.

![GravityBot Studio multi-agent workspace showing pinned AI teammates, collapsible sections, Connectors status badge, directional handoff pills, scheduled receipt card, and inline Auto-Review approval card](docs/screenshots/hero.png)

---

## Why GravityBot?

| Pillar | What GravityBot Gives You |
| :--- | :--- |
| **Safe by Default** | Every Bot Computer shell command runs in an OS-level sandbox (macOS Seatbelt / Linux `bwrap`), sensitive host directories (`~/.ssh`, `~/.aws`, `~/.gemini`, `/etc`) are blocked, and risky actions pause for **Auto-Review** approval. |
| **Zero-Secret Connectors** | Bots reuse the Gmail, Google Calendar, Google Docs, GitHub, and Figma integrations already signed into Antigravity—tokens and API keys stay in Antigravity, never in Bot state or memory. |
| **Interactive Browser Takeover** | Dedicated Chrome CDP sessions enforce SSRF protection and automatically pause with a **Sign-in / Payment Takeover** bar whenever a website needs human login or checkout. |
| **True Multi-Agent Group Rooms** | Bring 2–6 specialized Bots into one room (`Everyone`, `Best match`, `Lead only`, or `@Mentions`) with directional `@Bot` handoff pills and per-member pause controls. |
| **3-Tier Memory & `/skills`** | Structured Private, Section, and Workspace memory with BM25 search, automatic secret scrubbing, Dream consolidation, reusable `SKILL.md` playbooks, and portable `.md` Team exports. |
| **Zero Runtime Dependencies** | Built purely on Node.js (`>=22.4.0`) with zero external `npm` runtime dependencies and no frontend build step—easy to audit, fast to install, and private on your machine. |

---

## Install

> - **Antigravity 2.0 Plugin Only:** GravityBot is built as an **[Antigravity 2.0](https://antigravity.google/product/antigravity-2/) [Plugin](https://antigravity.google/docs/plugins/)** (Desktop App). It is **not** compatible with [Antigravity IDE](https://antigravity.google/product/antigravity-ide/).
> - **Node.js Required at Runtime:** You must have **[Node.js](https://nodejs.org/)** installed with `node` available on your `PATH`.
> - GravityBot has **zero external npm dependencies**, so `npm` is not needed to install or run the plugin.

### Option 1: Antigravity CLI (`agy`) (Recommended if Installed)

Install directly from GitHub:

```bash
$ agy plugin install https://github.com/sadlil/gravitybot
```

Or install from a local clone (you can also run `/plugin install ./gravitybot` inside an interactive `agy` session):

```bash
$ git clone https://github.com/sadlil/gravitybot.git
$ agy plugin install ./gravitybot
```

Antigravity checks the plugin, installs its files, and loads GravityBot right away. No restart needed.

### Option 2: Antigravity 2.0 App Only (No `agy` CLI Needed)

If you only have the [Antigravity 2.0](https://antigravity.google/product/antigravity-2/) Desktop App installed (without `agy` in your `PATH`), install GravityBot directly into Antigravity's global plugins directory (`~/.gemini/config/plugins/gravitybot`) using any of these methods:

- **Clone directly into the plugins folder:**

  ```bash
  $ git clone https://github.com/sadlil/gravitybot.git ~/.gemini/config/plugins/gravitybot
  ```

- **Or ask Antigravity 2.0 in chat:** Open a new chat in Antigravity 2.0 and ask:
  > "Install the GravityBot plugin by cloning `https://github.com/sadlil/gravitybot` into `~/.gemini/config/plugins/gravitybot`."

<br>
Antigravity 2.0 automatically discovers the plugin under **Plugins** — no restart needed.

### Option 3: Built-in Installer & Contributor Mode

From a local clone, you can also run the built-in Node installer (`npm run install-plugin` works as an optional alias):

```bash
$ git clone https://github.com/sadlil/gravitybot.git
$ cd gravitybot
$ node bin/gravitybot.mjs install
```

### Verify, Update & Uninstall

```bash
# Uninstall cleanly (keeps your saved data in PLUGIN_DATA)
$ agy plugin uninstall gravitybot

# or:
$ node bin/gravitybot.mjs uninstall
```

You can also disable or uninstall GravityBot anytime from **Plugins** in the Antigravity 2.0 app (your saved data in `PLUGIN_DATA` is preserved).

### Open Studio & Meet Your First Teammate

Once installed, GravityBot shows up under **Plugins** in the Antigravity 2.0 Left Sidebar. Open it from:

- **Left Sidebar → Plugins → GravityBot**
- **Aux Pane (`+` menu):** **GravityBot**
- **Any Antigravity chat:** `[Open GravityBot Studio](sidecar://gravitybot/studio/)`

![GravityBot running natively inside Antigravity 2.0 under Plugins in the Left Sidebar, showing pinned teammates, collapsible sections, Connectors popover, and a live Daily Briefing](docs/screenshots/antigravity-plugin.jpg)

On first launch, **Atlas** (_Chief of Staff_) is ready with a read-only daily **Morning Briefing** at 9:00 AM. When you pin teammates, Studio opens straight to your first pinned Bot. You can also:

- **Create a new Bot (`⌘N`):** Pick an icon, color, and name, then describe its job in chat.
- **Start from a template:** Open **Bot Templates** for 9 ready-made specialists, including **Dr Eggbot** (_Bot Maker & Auditor_).
- **Ask from any chat:** Tell Antigravity _"Create a GravityBot named Vera for code reviews under Engineering"_ and open Studio.

---

## See Studio in Action

Take a quick tour through GravityBot inside Antigravity 2.0, 1:1 chats and Auto-Review, the grouped Model picker with effort pills, Marketplace plugin cards and Question Cards, live HTML mockup previews, Light Mode Group Rooms, Bot Computer folder mounts and sandboxed Shell, and the Schedules Hub:

![GravityBot Studio walkthrough recording](docs/screenshots/walkthrough.gif)

---

## What GravityBot Can Do

### 1. Create & Shape Teammates in Chat

Build your roster in seconds without filling out long forms:

- **9 Ready-Made Templates:** Add **Atlas** (_Chief of Staff_), **Vera** (_Code & PR Reviewer_), **Sentinel** (_Security & Risk Auditor_), **Pixel** (_Test & QA Verifier_), **Orion** (_Research & Architecture_), **Quill** (_Docs & Release Notes_), **Pulse** (_Incident & Triage_), **Miso** (_Workflow & Follow-ups_), or **Dr Eggbot** (_Bot Maker & Auditor_).
- **Design Bots with Dr Eggbot:** Paste rough notes into **Dr Eggbot** to design, name, build, or audit Bots across your team.
- **Custom Style (`⌘N`):** Choose from 11 vector icons and 12 accent colors.
- **Train in Plain Chat:** Tell a Bot its focus, rules, or schedule right in chat. Every update posts a **Config Receipt** card with a 1-click **Undo** button.
- **Works Everywhere:** Every Bot syncs automatically so you can also call them from regular Antigravity chats outside Studio.

![Create New Bot dialog showing icon shapes, accent colors, name, role, and optional details](docs/screenshots/create-bot.png)

![Bot Templates gallery with Dr Eggbot and eight ready-made teammates](docs/screenshots/bot-templates.png)

---

### 2. Antigravity Connectors — Shared Across Every Bot

Every tool you connect in Antigravity—OAuth CLI plugins (**Gmail**, **Google Calendar**, **Google Docs**) and MCP servers (**GitHub**, **Figma**)—works for every Bot in **all** Computer modes, including **Chat only**:

- **Live Connectors Menu:** Click the plug icon next to **Settings** in the sidebar footer to see ready services, click **Sign in** for OAuth plugins, or click **Enable** on disabled connectors.
- **Multi-Account Ready:** Connect work and personal accounts in Antigravity and tell your Bot which one to use.
- **Safe by Default:** Read-only lookups run smoothly in any mode. External sends, deletes, and local file moves pause for Auto-Review approval.
- **Zero Secret Storage:** GravityBot reads only public plugin metadata and non-secret connection status. Tokens and keys stay inside Antigravity.

![Antigravity Connectors popover next to Settings showing connected Gmail, Google Calendar, Figma, GitHub, and Sign in for Google Docs](docs/screenshots/connectors.png)

---

### 3. A Calm Workspace Built for Flow

Studio uses **Google Sans** for UI text and **Fira Code** for code, with **Light**, **Dark**, and **Follow System** themes:

- **Pinned Tiles & Sections:** Pin top Bots or Group Rooms into a 2-column grid at the top. Drag and drop teammates into collapsible sections (with shared notes and a Lead Bot), keep your manual order, or tuck quiet Bots under **Hidden**.
- **Antigravity Model Picker:** Pick **Default** or choose any Antigravity model—grouped with inline effort pills (`Low`, `Med`, `High`, `XHigh`) across **Gemini 4 Neon**, **Gemini 4 Carbon**, **Gemini 4 Hydrogen**, **Orchestrator**, **Claude Opus 5.5**, and **Claude Sonnet 5.5**. Set it per Bot, or switch per message in Advanced mode.
- **Smooth Messaging:** Queue follow-up messages while a Bot works, switch threads without losing auto-saved drafts (`Draft: …`), quote-reply or add emoji reactions, and optionally toggle **Send with `⌘↵`** in Settings.
- **Fast Search:** Press `⌘K` to jump to any Bot, topic, skill, schedule, connector, or message, or `⌘F` to search inside the current chat.

![GravityBot Dark Mode workspace showing Vera Code & PR Reviewer, live Connectors indicator, and resizable 4-tab Details drawer](docs/screenshots/bot-workspace-dark.png)

![Quick Search palette matching topics, Bots, skills, schedules, and messages](docs/screenshots/quick-search.png)

---

### 4. Rich Chat & Full-Pane File Previews

Bot messages render rich interactive cards and previews right in Studio:

- **Marketplace Plugin Cards:** Click **Add**, **Enable**, or **Sign in** directly on a recommended plugin card.
- **Interactive Widgets & Markdown:** View embedded HTML widgets synced to your theme, click `#BotName` pills, step through carousels, and read callouts, checklists, tables, and Mermaid/code blocks.
- **Full-Pane File & HTML Mockup Preview:** Click any file chip (`README.md`, `index.html`, etc.) to open a full-pane viewer with navigation history:
  - **Live HTML Mockups:** Test responsive layouts with **Full**, **Tablet**, and **Mobile** viewports, reload, or switch to **Code**.
  - **Syntax-Highlighted Code:** Search inside files, toggle line wrapping, copy, or jump straight to highlighted line ranges.
  - **Markdown, Data & Media:** View rendered Markdown, searchable CSV/TSV tables, collapsible JSON/JSONL trees, zoomable images and SVGs (with pixel grid), PDFs, audio, and video.

![Studio chat rendering clickable file chips, task checklists, Tip alert, Marketplace plugin cards, and emoji reactions](docs/screenshots/rich-chat-components.png)

---

### 5. Group Rooms, Handoffs & Topics

Bring 2 to 6 teammates into one **Group Room** (`⇧⌘N`) to solve work together:

- **Four Reply Modes:** Start in **Everyone** (all active Bots reply) or switch in Group Details to **Best match**, **Lead only**, or **@Mentions**. Type `@everyone` anytime to wake all active Bots together.
- **Handoffs & Member Pause:** See bot-to-bot handoffs as clean directional pills (`Message sent to …` / `Message received from …`), and pause or resume individual members without removing them.
- **Topics (`⌘T`) & Background Tasks:** Spin off side topics under any Bot to keep main chats clean, with linked progress cards connecting delegated tasks back to the origin thread.

![Multi-Bot Group Room with Launch Crew in Everyone mode and Group Details drawer](docs/screenshots/group-chat.png)

---

### 6. Bot Computers: Browser, Shell, Drives & Mounted Folders

Every Bot comes with its own **Bot Computer** inside Studio:

- **Simple On / Off Switch:** Pick **Off** (_Chat only_) or **Bot Computer** (_browser, sandboxed shell, and files_) in the **Computer** tab, or override per chat from the composer `+` menu.
- **Watch Live (`Browser` & `Shell`):** Click **Watch** in chat (or **Open** in the Computer tab) to open or pop out the Computer Window:
  - **Browser:** Dedicated headless Chrome CDP browser with multi-tab strip, address bar, click/scroll/type control, and SSRF protection. If a site needs a login or payment, Studio pauses with a **Sign-in / Payment Takeover** bar so you can finish it and click **Done — Continue**. Browsers and temp frames clean up when done.
  - **Shell:** OS-level sandbox (**macOS Seatbelt**, **Linux `bwrap`** with `systemd-resolved` DNS support, or **Windows** restricted shell) confined to the Bot's allowed workspace.
- **Private & Shared Drives:** Browse the Bot's private drive or **Shared** team drive to upload files (up to 10 MB), preview text or images, share across teammates, and download outputs.
- **Per-Bot Mounted Folders:** Mount up to 20 extra local host folders into a Bot's sandbox as **Read-write (`RW`)** or **Read-only (`RO`)**. Sensitive system and credential folders (`~/.ssh`, `~/.aws`, `~/.gemini`, `/etc`, `/usr`, etc.) stay strictly blocked, symlink escapes are prevented, and adding or upgrading mounts asks for your approval.

![Bot Details Computer tab showing Off and Bot Computer selector, Private and Shared Drive browser, and inline file preview](docs/screenshots/computer-drawer.png)

![Expanded Bot Computer window showing live Browser viewport](docs/screenshots/computer-browser.png)

![Expanded Bot Computer window showing live OS-sandboxed Shell terminal output](docs/screenshots/computer-shell.png)

---

### 7. Three-Tier Memory, `/skills` & Library

Keep context organized without bloating every prompt:

- **Private Bot Memory:** Pin core preferences and rules, tag notes by topic or expiration date, and review new items your Bot spotted in **Noticed** (_Remember_ or _Skip_).
- **Section & Workspace Knowledge:** Save team notes per Section, or workspace-wide facts in **Settings → Knowledge**.
- **Privacy & Tidy Tools:** Secrets and tokens are scrubbed before saving. Use **Organize memory** to extract preferences, clean duplicates, or **Undo** changes.
- **Reusable `/skills` & Library:** Save repeatable checklists as skills (`SKILL.md`), toggle them per Bot in **Library**, run them with **Run** or `/<skill-name>`, and—in **Advanced mode**—inspect **Prompt size** or restore **Previous versions** of a Bot.

![Bot Details Memory tab showing pinned rules, remembered notes, quick add, and Organize memory](docs/screenshots/memory-panel.png)

![Bot Details Library tab showing pinned files, saved Skills toggles, and one-click Run buttons](docs/screenshots/library-inspector.png)

---

### 8. Safety, Auto-Review & 1-Click Question Cards

Stay in charge of risky actions without slowing down daily work:

- **Inline Approval Cards:** Risky actions (pushes, merges, deploys, folder mount escalations, external connector sends or deletes) pause with an **Allow once / Always allow / Don't allow** card. Critical actions like `rm -rf`, force pushes, `.env`/SSH edits, and database drops always ask every time.
- **Hard `"Never do"` & Custom Rules:** Set permanent `"Never do"` blocks per Bot, add plain-English **Ask / Allow** rules, and review **Recent safety checks** under **Settings → Safety**.
- **1-Click Question Cards:** When a Bot needs input, it renders a clean card with clickable choices and a quick custom reply box.

![Inline Question Card and Auto-Review Approval Card in chat](docs/screenshots/approval-and-question.png)

![Two-column Settings dialog showing Safety toggle and Custom safety rules](docs/screenshots/settings-safety.png)

---

### 9. Schedules, Follow-Ups & Webhooks

Open the **Schedules Hub (`⌘R`)** or ask any Bot in plain English (_"every weekday at 9am summarize open PRs"_ or _"check back in 30 minutes"_):

- **All & Upcoming Views:** Toggle routines on or off, check the **Upcoming** 7-day timeline, or run a schedule on demand.
- **Safe, Quiet Automation:** Mark monitors **Read-only** so they inspect without editing, enable **Quiet when idle** to stay silent when nothing changed, and rely on automatic pause if repeated errors happen.
- **Webhook Triggers:** Start any Bot from CI or external scripts using a Bearer-authenticated webhook URL with rate limiting and 1-click key rotation.

![Schedules Hub listing active cron, interval, and webhook routines](docs/screenshots/schedules.png)

---

### 10. Team Playbooks (`.md`) & Optional LAN Access

- **Share or Back Up Teams (`.md`):** Export a Bot, Section, or full roster from **Settings → Advanced → Share or import team (.md)** (or a Bot's **Share** button). Private chats, personal memories, and webhook keys are never exported, and imported schedules start paused.
- **Optional LAN Access:** Need Studio on a phone or tablet on your home network? Configure a secondary LAN listener via `studio.local.json` or `GRAVITYBOT_LAN_*` variables (with a 32+ character token, optional HTTPS TLS, HttpOnly session cookies, and local-only locks on host access and safety rule changes). See the [User Guide](docs/user_guide.md) for setup.

---

## Keyboard Shortcuts

Press `⌘ /` anywhere in Studio to see all shortcuts:

| Shortcut      | Action                                                                        |
| :------------ | :---------------------------------------------------------------------------- |
| `⌘ K`         | Quick Search across Bots, topics, skills, schedules, connectors, and messages |
| `⌘ F`         | Find in current conversation                                                  |
| `⌘ N`         | Create New Bot                                                                |
| `⌘ T`         | Start a new topic                                                             |
| `⇧ ⌘ N`       | Create a new Group chat                                                       |
| `⌘ B`         | Toggle left sidebar                                                           |
| `⌘ R`         | Open Schedules Hub                                                            |
| `⌘ ⇧ I`       | Toggle Bot Details drawer                                                     |
| `⌘ ,`         | Open Settings                                                                 |
| `⌘ [` / `⌘ ]` | Switch to previous / next chat                                                |

---

## Popular Use Cases

- **PR, QA & Security Review Squad (`Vera` + `Sentinel` + `Pixel`):** Mount a local repository (`RO` or `RW`), review diffs with project conventions saved in Section memory, audit auth/secret hygiene, and gate pushes or merges behind Auto-Review approval cards.
- **9:00 AM Executive Briefing & Inbox Triage (`Atlas`):** Connect Gmail and Google Calendar in Antigravity and schedule a **Read-only** weekday morning briefing that summarizes priorities and stays quiet when nothing changed.
- **Live Web Research & HTML Mockup Prototyping:** Let a Bot drive its isolated Chrome CDP browser, hand off login walls via **Sign-in Takeover**, and render interactive, responsive HTML mockups (Full / Tablet / Mobile) directly inside Studio.
- **CI & Webhook Incident Triage (`Pulse`):** Trigger an on-call triage Bot from GitHub Actions or monitoring alerts using Bearer-authenticated webhooks with untrusted payload fencing and rate limiting.

---

## How GravityBot Compares

Searching for an open-source, local-first multi-agent workspace such as **OpenMausBot**, **OpenClaw**, or a safer local alternative to cloud agent platforms? Here is how GravityBot compares at a glance:

| Feature | **GravityBot** | **OpenMausBot** | **OpenClaw** | **Standard AI Chat** |
| :--- | :--- | :--- | :--- | :--- |
| **Environment** | Native **Antigravity 2.0** plugin + Studio UI | Standalone Electron desktop + mobile app | Local gateway for WhatsApp / Telegram / Discord | Single cloud chat window |
| **Default OS Sandbox** | **macOS Seatbelt / Linux `bwrap`**, blocked host credential paths | Workspace / VM (permissive defaults unless tuned) | Optional Docker / Podman containers | None |
| **Approval Guardrails** | Built-in **Auto-Review (`PreToolUse`)**, `"Never do"` blocks, read-only routines | Permission broker & inline approvals | Channel / tool permissions | None |
| **Credentials & OAuth** | **Zero-secret discovery** via Antigravity OAuth + memory scrubbing | Local CLIs, API keys & Composio | BYOM API keys & local config | Manual copy/paste |
| **Browser Automation** | **Chrome CDP + Sign-in / Payment Takeover** + SSRF blocking | Browser / VM computer use | Local browser automation | None / static fetch |
| **Multi-Bot Rooms** | **2–6 Bot Group Rooms** (4 modes + `@Bot` handoffs) | Contact roster + handoffs | Chat-app routing | Single assistant |
| **Memory & Skills** | **3-tier memory** + BM25 + Dream consolidation + `SKILL.md` | Per-bot thread memory | Skills + local files | Flat memory |
| **Runtime Deps** | **0 external npm dependencies** | Electron + TypeScript stack | Node / Docker / adapters | N/A (SaaS) |

> See the full breakdown—including when OpenMausBot or OpenClaw may fit better—in **[How GravityBot Compares](docs/comparison.md)**.

---

## FAQ

<details>
<summary><strong>How is GravityBot different from OpenMausBot or OpenClaw?</strong></summary>

GravityBot is built natively for **Google Antigravity 2.0** with **safe-by-default OS sandboxing** (`sandbox-exec` on macOS, `bwrap` on Linux), **Auto-Review approval gates**, **zero-secret Antigravity OAuth connectors**, **interactive Chrome CDP Sign-in/Payment Takeover**, **2–6 Bot Group Rooms**, and **zero external runtime dependencies**. OpenMausBot targets standalone Electron + external CLI workflows, while OpenClaw focuses on bridging local agents into WhatsApp/Telegram/Discord. Read [docs/comparison.md](docs/comparison.md) for a side-by-side breakdown.

</details>

<details>
<summary><strong>Does GravityBot work with Antigravity IDE, or only Antigravity 2.0 Desktop App?</strong></summary>

GravityBot is built specifically as an **[Antigravity 2.0 Desktop App](https://antigravity.google/product/antigravity-2/) Plugin** and is not compatible with Antigravity IDE.

</details>

<details>
<summary><strong>Does GravityBot store my API keys, Gmail/Calendar tokens, or secrets?</strong></summary>

No. GravityBot reads only public plugin metadata and non-secret account labels. OAuth tokens and API keys remain inside Antigravity, and GravityBot automatically scrubs secrets before saving memories, worklogs, or telemetry under `${PLUGIN_DATA}`. See [SECURITY.md](SECURITY.md) for full details.

</details>

<details>
<summary><strong>How safe is the Bot Computer shell and browser sandbox?</strong></summary>

In **Bot Computer** mode, shell commands run inside macOS Seatbelt (`sandbox-exec`), Linux `bubblewrap` (`bwrap`), or a restricted Windows environment confined to the Bot's Private Drive, Shared Team Drive, and explicitly approved `mountedDirs`. Sensitive paths (`~/.ssh`, `~/.aws`, `~/.gemini`, `/etc`, `/usr`), symlink escapes, `.git/hooks` traps, and private/loopback Chrome CDP SSRF targets are blocked by default.

</details>

<details>
<summary><strong>Can I share or back up my AI team without leaking private chats?</strong></summary>

Yes. Exporting a Bot, Section, or full roster from **Settings → Advanced → Share or import team (.md)** creates a portable Team Playbook that excludes private chat histories, personal memories, and webhook keys, and imports all schedules paused by default.

</details>

---

## Learn More & Community

- **[User Guide](docs/user_guide.md)** — Step-by-step guide to installing, Connectors, training Bots, Group Rooms, Bot Computers, `/skills`, safety rules, backups, and LAN access.
- **[How GravityBot Compares](docs/comparison.md)** — Detailed comparison with OpenMausBot, OpenClaw, cloud multi-agent platforms, and standard chat.
- **[Architecture](docs/architecture.md)** — How storage, prompt compilation, connectors, sandboxes, Auto-Review, and the Studio sidecar work under the hood.
- **[MCP, HTTP API & Webhooks](docs/api_and_webhooks.md)** — All 32 MCP tools, Studio HTTP routes, webhook payloads, CLI commands, and environment variables.
- **[Security Policy](SECURITY.md)** — Threat model, OS sandbox boundaries, SSRF & LAN hardening, and private vulnerability reporting.
- **[Contributing](CONTRIBUTING.md)** & **[Changelog](CHANGELOG.md)** — Local `--link` dev setup, testing guidelines, and release history.
- **[GitHub Discussions](https://github.com/sadlil/gravitybot/discussions)** — Share `.md` Team Playbooks, ask questions, and propose new ideas.

---

## Authors

**Sadlil Rhythom Kazi** — [@sadlil](https://github.com/sadlil)  
Creator and maintainer of GravityBot.

**Raihat Zaman Neloy** — [@raihatneloy](https://github.com/raihatneloy)  
Co-author and maintainer of GravityBot.

---

## License

GravityBot is released under the [MIT License](LICENSE).
