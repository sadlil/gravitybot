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

[Why GravityBot](#why-gravitybot) · [Install](#install) · [Server Mode](docs/server_mode.md) · [Walkthrough](#see-studio-in-action) · [Features](#what-gravitybot-can-do) · [Use Cases](#popular-use-cases) · [Comparison](#how-gravitybot-compares) · [FAQ](#faq) · [User Guide](docs/user_guide.md)

---

> **Disclaimer:** This is a personal project developed on personal time using publicly available knowledge. The views, code, and opinions expressed here are our own and do not represent, and are not endorsed by, our past, current, or future employers.

---

GravityBot turns the [Antigravity 2.0 Desktop App](https://antigravity.google/product/antigravity-2/) into a calm, **local-first multi-agent AI workspace**. Instead of repeating prompts in disposable one-off chats, you build a persistent roster of AI teammates (`Atlas`, `Vera`, `Sentinel`, `Pixel`, or your own custom Bots) that remember your conventions, connect safely to Antigravity OAuth & MCP tools, collaborate in **Group Rooms**, run scheduled monitors and webhooks, and execute tasks inside **OS-sandboxed Bot Computers** (`sandbox-exec` on macOS, `bwrap` on Linux) with zero external runtime dependencies.

<p align="center">
  <img src="docs/screenshots/hero.png" alt="GravityBot Studio multi-agent workspace showing pinned AI teammates, collapsible sections, Connectors status badge, directional handoff pills, scheduled receipt card, and inline Auto-Review approval card" width="740" />
</p>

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

> - **Antigravity 2.0 App or Headless Server Mode:** GravityBot runs natively as an **[Antigravity 2.0](https://antigravity.google/product/antigravity-2/) [Plugin](https://antigravity.google/docs/plugins/)** inside the Desktop App **or** standalone in **[Server Mode](docs/server_mode.md)** via the `agy` CLI (`gravitybot serve`) on any headless host or VM. (It is **not** compatible with [Antigravity IDE](https://antigravity.google/product/antigravity-ide/).)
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

### Option 4: Docker or Podman (Recommended for Headless / Server Mode)

Want the full GravityBot Studio + `agy` CLI + headless Chromium CDP + `bwrap` experience without setting up Node.js or `agy` on the host? Run the prebuilt multi-arch OCI container with Docker or Podman:

```bash
$ docker run -d --name gravitybot --shm-size=1g \
    --cap-drop=ALL --security-opt=no-new-privileges:true \
    -p 127.0.0.1:3456:3456 \
    -v gravitybot-data:/data \
    -v gravitybot-gemini:/home/gravitybot/.gemini \
    ghcr.io/sadlil/gravitybot:latest

# Sign in with your Google account (or pass -e GEMINI_API_KEY=... above):
$ docker exec -it gravitybot agy login
$ docker exec gravitybot gravitybot-entrypoint.sh show-token
```

_(Works identically with `podman run`, `docker compose`, and `podman compose`. See the **[Server Mode Guide](docs/server_mode.md)** and **[`docker/README.md`](docker/README.md)** for Compose config, TLS, reverse proxies, and multi-arch build/push instructions.)_

### Option 5: Direct Headless Server Mode (No Container / Desktop App)

If you already have Node.js (`>=22.4.0`) and `agy` CLI installed locally, you can also run **Server Mode** directly on any port:

```bash
$ node bin/gravitybot.mjs doctor
$ node bin/gravitybot.mjs serve --install --port=3456 --open
$ node bin/gravitybot.mjs healthcheck
```

When the Antigravity Desktop App is running, GravityBot uses App Mode (`sidecar`) as usual; when running standalone without the Desktop App, it runs in Server Mode (`cli`) with the full Studio UI, routines, webhooks, Auto-Review approvals, sandboxes, and Chrome CDP browser. See the **[Server Mode Guide](docs/server_mode.md)** for full flags, TLS, and environment variables.

### Verify, Update & Uninstall

```bash
# Uninstall cleanly (keeps your saved data in PLUGIN_DATA)
$ agy plugin uninstall gravitybot

# or:
$ node bin/gravitybot.mjs uninstall
```

You can also disable or uninstall GravityBot anytime from **Plugins** in the Antigravity 2.0 app (your saved data in `PLUGIN_DATA` is preserved).

### Open Studio & Meet Your First Teammate

<table>
  <tr>
    <td width="52%" valign="top">
      <p>Once installed, GravityBot shows up under <strong>Plugins</strong> in the Antigravity 2.0 Left Sidebar. Open it from:</p>
      <ul>
        <li><strong>Left Sidebar &rarr; Plugins &rarr; GravityBot</strong></li>
        <li><strong>Aux Pane (<code>+</code> menu):</strong> <strong>GravityBot</strong></li>
        <li><strong>Any Antigravity chat:</strong> <code>[Open GravityBot Studio](sidecar://gravitybot/studio/)</code></li>
      </ul>
      <p>On first launch, <strong>Atlas</strong> (<em>Chief of Staff</em>) is ready with a read-only daily <strong>Morning Briefing</strong> at 9:00 AM. When you pin teammates, Studio opens straight to your first pinned Bot. You can also:</p>
      <ul>
        <li><strong>Create a new Bot (<code>&#8984;N</code>):</strong> Pick an icon, color, and name, then describe its job in chat.</li>
        <li><strong>Start from a template:</strong> Open <strong>Bot Templates</strong> for 9 ready-made specialists, including <strong>Dr Eggbot</strong> (<em>Bot Maker &amp; Auditor</em>).</li>
        <li><strong>Ask from any chat:</strong> Tell Antigravity <em>"Create a GravityBot named Vera for code reviews under Engineering"</em> and open Studio.</li>
      </ul>
    </td>
    <td width="48%" valign="top">
      <img src="docs/screenshots/antigravity-plugin.jpg" alt="GravityBot running natively inside Antigravity 2.0 under Plugins in the Left Sidebar, showing pinned teammates, collapsible sections, Connectors popover, and a live Daily Briefing" width="100%" />
    </td>
  </tr>
</table>

---

## See Studio in Action

Take a quick tour through GravityBot inside Antigravity 2.0, 1:1 chats and Auto-Review, the grouped Model picker with effort pills, Marketplace plugin cards and Question Cards, live HTML mockup previews, Light Mode Group Rooms, Bot Computer folder mounts and sandboxed Shell, and the Schedules Hub:

<p align="center">
  <img src="docs/screenshots/walkthrough.gif" alt="GravityBot Studio walkthrough recording" width="700" />
</p>

---

## What GravityBot Can Do

### Teammates, Connectors & Workspace

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/create-bot.png" alt="Create New Bot dialog showing icon shapes, accent colors, name, role, and optional details" width="100%" />
      <p><strong>1. Create &amp; Train Teammates (<code>&#8984;N</code>)</strong><br />
      Pick from <strong>11 vector icons</strong> and <strong>12 accent colors</strong>, then train any Bot in plain chat—every rule, role, or schedule change posts a <strong>Config Receipt</strong> with 1-click <strong>Undo</strong>. All Bots sync automatically so you can call them from regular Antigravity chats too.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/bot-templates.png" alt="Bot Templates gallery with Dr Eggbot and eight ready-made teammates" width="100%" />
      <p><strong>2. 9 Ready-Made Templates &amp; Dr Eggbot</strong><br />
      Start instantly with <strong>Atlas</strong> (<em>Chief of Staff</em>), <strong>Vera</strong> (<em>Code &amp; PR</em>), <strong>Sentinel</strong> (<em>Security</em>), <strong>Pixel</strong> (<em>QA</em>), <strong>Orion</strong> (<em>Architecture</em>), <strong>Quill</strong> (<em>Docs</em>), <strong>Pulse</strong> (<em>Incidents</em>), and <strong>Miso</strong> (<em>Follow-ups</em>)—or paste rough notes into <strong>Dr Eggbot</strong> to design and audit your team.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/connectors.png" alt="Antigravity Connectors popover next to Settings showing connected Gmail, Google Calendar, Figma, GitHub, and Sign in for Google Docs" width="100%" />
      <p><strong>3. Antigravity Connectors (Zero-Secret)</strong><br />
      Share OAuth CLI plugins (<strong>Gmail</strong>, <strong>Google Calendar</strong>, <strong>Google Docs</strong>) and MCP servers (<strong>GitHub</strong>, <strong>Figma</strong>) across every Bot in <strong>all</strong> Computer modes—including <strong>Chat only</strong>. Multi-account ready, Auto-Review gated on sends/deletes, with tokens kept strictly inside Antigravity.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/bot-workspace-dark.png" alt="GravityBot Dark Mode workspace showing Vera Code & PR Reviewer, live Connectors indicator, and resizable 4-tab Details drawer" width="100%" />
      <p><strong>4. Calm Workspace, Sections &amp; Model Picker</strong><br />
      Built with <strong>Google Sans</strong> &amp; <strong>Fira Code</strong> in Light, Dark, and System themes. Pin top tiles in a 2-column grid, group Bots into collapsible sections with a Lead Bot, and pick any Antigravity model with inline effort pills (<code>Low</code>, <code>Med</code>, <code>High</code>, <code>XHigh</code>) across <strong>Gemini 4 Neon / Carbon / Hydrogen</strong>, <strong>Orchestrator</strong>, and <strong>Claude 5.5</strong>.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/quick-search.png" alt="Quick Search palette matching topics, Bots, skills, schedules, and messages" width="100%" />
      <p><strong>5. Quick Search (<code>&#8984;K</code>) &amp; Smooth Messaging</strong><br />
      Press <code>&#8984;K</code> to jump to any Bot, topic, skill, schedule, connector, or message, or <code>&#8984;F</code> inside a chat. Queue follow-ups while a Bot works, switch threads without losing auto-saved drafts, quote-reply, react with emoji, or enable Send with <code>&#8984;&#8629;</code>.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/rich-chat-components.png" alt="Studio chat rendering clickable file chips, task checklists, Tip alert, Marketplace plugin cards, and emoji reactions" width="100%" />
      <p><strong>6. Rich Chat &amp; Full-Pane File / HTML Previews</strong><br />
      Render interactive Marketplace cards, theme-synced HTML widgets, <code>#BotName</code> pills, carousels, and Mermaid/code blocks. Click any file chip to preview live responsive HTML mockups (<strong>Full / Tablet / Mobile</strong>), syntax-highlighted code, CSV/TSV tables, JSON trees, SVGs, PDFs, audio, and video.</p>
    </td>
  </tr>
</table>

---

### Collaboration & Bot Computers

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/group-chat.png" alt="Multi-Bot Group Room with Launch Crew in Everyone mode and Group Details drawer" width="100%" />
      <p><strong>7. Group Rooms (<code>&#8679;&#8984;N</code>), Handoffs &amp; Topics (<code>&#8984;T</code>)</strong><br />
      Bring 2–6 Bots into one Group Room with 4 reply modes (<strong>Everyone</strong>, <strong>Best match</strong>, <strong>Lead only</strong>, <strong>@Mentions</strong>) plus <code>@everyone</code>. Track bot-to-bot handoffs with directional pills, pause members individually, and spin off side Topics with linked task cards.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/computer-drawer.png" alt="Bot Details Computer tab showing Off and Bot Computer selector, Private and Shared Drive browser, and inline file preview" width="100%" />
      <p><strong>8. Bot Computers, Drives &amp; Mounted Folders</strong><br />
      Toggle <strong>Off</strong> (<em>Chat only</em>) or <strong>Bot Computer</strong> per Bot or per chat. Upload/preview files (up to 10 MB) in Private or Shared Team Drives, and mount up to 20 extra host folders (<code>RO</code>/<code>RW</code>)—with sensitive paths (<code>~/.ssh</code>, <code>~/.aws</code>, <code>~/.gemini</code>, <code>/etc</code>, <code>/usr</code>) and symlink escapes strictly blocked.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/computer-browser.png" alt="Expanded Bot Computer window showing live Browser viewport" width="100%" />
      <p><strong>9. Live Chrome CDP Browser &amp; Takeover</strong><br />
      Click <strong>Watch</strong> to inspect a Bot's dedicated headless Chrome CDP browser with multi-tab strip, address bar, and SSRF protection. Whenever a site requires authentication or checkout, Studio pauses with a <strong>Sign-in / Payment Takeover</strong> bar so you finish it and click <strong>Done — Continue</strong>.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/computer-shell.png" alt="Expanded Bot Computer window showing live OS-sandboxed Shell terminal output" width="100%" />
      <p><strong>10. OS-Sandboxed Shell (Seatbelt / <code>bwrap</code>)</strong><br />
      Watch live terminal output inside an OS-level sandbox—<strong>macOS Seatbelt</strong>, <strong>Linux <code>bwrap</code></strong> (with <code>systemd-resolved</code> DNS support), or <strong>Windows</strong> restricted shell—strictly confined to the Bot's Drives and approved mounted folders.</p>
    </td>
  </tr>
</table>

---

### Memory, Skills & Safety

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/memory-panel.png" alt="Bot Details Memory tab showing pinned rules, remembered notes, quick add, and Organize memory" width="100%" />
      <p><strong>11. Three-Tier Memory &amp; Consolidation</strong><br />
      Keep context organized across <strong>Private Bot Memory</strong> (with topic tags &amp; expiry), <strong>Section Knowledge</strong>, and <strong>Workspace Knowledge</strong>. Secrets are scrubbed automatically before saving; review new items in <strong>Noticed</strong> or run <strong>Organize memory</strong> with 1-click Undo.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/library-inspector.png" alt="Bot Details Library tab showing pinned files, saved Skills toggles, and one-click Run buttons" width="100%" />
      <p><strong>12. Reusable <code>/skills</code> &amp; Library Inspector</strong><br />
      Save repeatable checklists as skills (<code>SKILL.md</code>), toggle them per Bot in <strong>Library</strong>, and trigger them via <strong>Run</strong> or <code>/&lt;skill-name&gt;</code>. In <strong>Advanced mode</strong>, inspect live <strong>Prompt size</strong> or roll back to previous Bot revisions.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/approval-and-question.png" alt="Inline Question Card and Auto-Review Approval Card in chat" width="100%" />
      <p><strong>13. Auto-Review &amp; 1-Click Question Cards</strong><br />
      Risky actions (pushes, merges, deploys, mount escalations, external sends/deletes) pause with an <strong>Allow once / Always allow / Don't allow</strong> card; critical commands (<code>rm -rf</code>, force pushes, <code>.env</code>/SSH edits, SQL drops) always ask. Bots also ask for input with clean clickable Question Cards.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/settings-safety.png" alt="Two-column Settings dialog showing Safety toggle and Custom safety rules" width="100%" />
      <p><strong>14. Hard <code>"Never do"</code> &amp; Custom Safety Rules</strong><br />
      Configure permanent <code>"Never do"</code> blocks per Bot, write plain-English <strong>Ask / Allow</strong> rules, and audit every decision in <strong>Settings &rarr; Safety &rarr; Recent safety checks</strong>.</p>
    </td>
  </tr>
</table>

---

### Automation, Team Playbooks & Optional LAN Access

<table>
  <tr>
    <td width="50%" valign="top">
      <p><strong>15. Schedules Hub (<code>&#8984;R</code>) &amp; Webhook Triggers</strong></p>
      <ul>
        <li><strong>Plain-English Scheduling:</strong> Ask any Bot <em>"every weekday at 9am summarize open PRs"</em> or <em>"check back in 30 minutes"</em>, manage routines in <strong>All &amp; Upcoming</strong> views, or run on demand.</li>
        <li><strong>Safe, Quiet Automation:</strong> Mark monitors <strong>Read-only</strong>, enable <strong>Quiet when idle</strong>, and rely on auto-pause after repeated errors.</li>
        <li><strong>Webhook Triggers:</strong> Trigger Bots from CI or scripts via Bearer-authenticated webhooks with rate limiting and 1-click key rotation.</li>
      </ul>
      <p><strong>16. Team Playbooks (<code>.md</code>) &amp; Optional LAN Access</strong></p>
      <ul>
        <li><strong>Portable <code>.md</code> Exports:</strong> Share or back up Bots, Sections, or full rosters from <strong>Settings &rarr; Advanced</strong>—private chats, personal memories, and webhook keys are stripped, and imported schedules start paused.</li>
        <li><strong>Optional LAN Access:</strong> Use Studio from a phone or tablet via <code>studio.local.json</code> or <code>GRAVITYBOT_LAN_*</code> (32+ char token, optional HTTPS TLS, HttpOnly cookies, and local-only locks on host/safety changes—see the <a href="docs/user_guide.md">User Guide</a>).</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/schedules.png" alt="Schedules Hub listing active cron, interval, and webhook routines" width="100%" />
      <p><em>Schedules Hub (<code>&#8984;R</code>) listing active cron, interval, and webhook routines with Read-only and Quiet-when-idle controls.</em></p>
    </td>
  </tr>
</table>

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
- **[Server Mode (Docker, Podman & Headless)](docs/server_mode.md)** — Running GravityBot with Docker/Podman containers or standalone via `agy` CLI without the Desktop App.
- **[Starter Team Playbooks](docs/playbooks/README.md)** — Ready-to-import `.md` squads (*PR & Security*, *Daily Chief of Staff*, *Indie SaaS Launch Crew*).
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
