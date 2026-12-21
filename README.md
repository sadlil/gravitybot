<div align="center">

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-lockup-dark.svg" />
    <img src="assets/logo-lockup.svg" alt="GravityBot — Persistent AI teammates, built natively for Antigravity" height="72" />
  </picture>
</p>

# GravityBot

**The open-source workspace for [Google Antigravity](https://antigravity.google/product/antigravity-2/): your own team of local AI bots, each with a sandboxed computer.**

[Website](https://sadlil.github.io/gravitybot/) &nbsp;·&nbsp; [Why GravityBot?](#why-gravitybot-instead-of-regular-antigravity-chats) &nbsp;·&nbsp; [Quick Start](#quick-start) &nbsp;·&nbsp; [Features](#what-gravitybot-can-do) &nbsp;·&nbsp; [User Guide](docs/user_guide.md) &nbsp;·&nbsp; [Server Mode](docs/server_mode.md) &nbsp;·&nbsp; [Architecture](docs/architecture.md) &nbsp;·&nbsp; [API &amp; Webhooks](docs/api_and_webhooks.md) &nbsp;·&nbsp; [Playbooks](docs/playbooks/README.md) &nbsp;·&nbsp; [Compare](#how-gravitybot-compares)

<p align="center">
  <a href="https://github.com/sadlil/gravitybot/actions/workflows/ci.yml"><img src="https://github.com/sadlil/gravitybot/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/sadlil/gravitybot/actions/workflows/codeql.yml"><img src="https://github.com/sadlil/gravitybot/actions/workflows/codeql.yml/badge.svg" alt="CodeQL" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License: MIT" /></a>
  <a href="package.json"><img src="https://img.shields.io/badge/Node.js-%3E%3D22.4-339933?logo=node.js&logoColor=white" alt="Node.js >= 22.4" /></a>
  <a href="package.json"><img src="https://img.shields.io/badge/Runtime%20Deps-0-brightgreen" alt="Zero Runtime Dependencies" /></a>
  <a href="https://github.com/sadlil/gravitybot/stargazers"><img src="https://img.shields.io/github/stars/sadlil/gravitybot?style=social" alt="GitHub Stars" /></a>
</p>

Every Bot in your sidebar is a persistent teammate (`Atlas`, `Vera`, `Sentinel`, `Pixel`, or your own) with its own role, 3-tier memory, connected Antigravity OAuth &amp; MCP tools, and OS-sandboxed Computer (`sandbox-exec` / `bwrap` + Chrome CDP).<br />
**Talk to them like contacts. Watch them work. Approve what matters.**

<br />

<p align="center">
  <img src="docs/screenshots/walkthrough.gif" alt="GravityBot Studio walkthrough showing persistent AI teammates, Auto-Review approvals, Model picker, Group Rooms, OS-sandboxed Bot Computers, and Schedules Hub" width="760" />
</p>

<sub><em>GravityBot Studio running natively inside Antigravity 2.0 — 1:1 &amp; Group Rooms, Auto-Review approval cards, live HTML previews, sandboxed Shell &amp; Chrome CDP browser, and scheduled routines.</em></sub>

</div>

---

## Why GravityBot instead of regular Antigravity chats?

Regular Antigravity chats are great for one-off tasks. GravityBot turns Antigravity into a **persistent, multi-agent workspace** so you stop repeating prompts, mixing contexts, or giving every chat unrestricted access to your machine:

| | **Regular Antigravity Chats** | **GravityBot Studio** |
| :--- | :--- | :--- |
| **Continuity** | Disposable threads where you re-explain conventions | Persistent named teammates (`Atlas`, `Vera`, `Sentinel`) organized like contacts in collapsible sections |
| **Memory &amp; Reuse** | Ad-hoc context per conversation | **3-tier memory** (Private, Section, Workspace) with BM25 recall, Dream consolidation, reusable `/skills`, and `.md` Team Playbooks |
| **Collaboration** | One assistant per thread | **2–6 Bot Group Rooms** (`Everyone`, `Best match`, `Lead only`, `@Mentions`) with directional `@Bot` handoff pills |
| **Safety &amp; Sandbox** | Shared workspace access &amp; manual vigilance | Per-Bot **OS-sandboxed Computers** (macOS Seatbelt / Linux `bwrap`), blocked host secrets (`~/.ssh`, `~/.aws`, `~/.gemini`), `"Never do"` rules, and inline **Auto-Review** cards |
| **Browser &amp; Automation** | Manual prompting | **Schedules Hub (`⌘R`)**, read-only quiet monitors, Bearer webhooks, and dedicated **Chrome CDP** browsers with **Sign-in / Payment Takeover** |
| **Credentials &amp; Footprint** | Separate setup per agent tool | **Zero-secret Antigravity OAuth Connectors** (Gmail, Calendar, Docs, GitHub, Figma) &amp; **0 external npm runtime dependencies** |

<p align="center">
  <img src="docs/screenshots/hero.png" alt="GravityBot Studio multi-agent workspace showing pinned AI teammates, collapsible sections, Connectors status badge, directional handoff pills, scheduled receipt card, and inline Auto-Review approval card" width="760" />
</p>

---

## Quick Start

Runs natively inside the **[Antigravity 2.0 Desktop App](https://antigravity.google/product/antigravity-2/)** (`Node.js >= 22.4`, zero npm dependencies) — or standalone anywhere via **Docker / Server Mode**.

### 1. Antigravity 2.0 Plugin (Recommended)

```bash
agy plugin install https://github.com/sadlil/gravitybot
```

Open **Left Sidebar → Plugins → GravityBot** (no restart needed).

### 2. Standalone Server Mode via Docker or Podman (No Desktop App Required)

```bash
docker run -d --name gravitybot --shm-size=1g \
  --cap-drop=ALL --security-opt=no-new-privileges:true \
  -p 127.0.0.1:3456:3456 \
  -v gravitybot-data:/data \
  -v gravitybot-gemini:/home/gravitybot/.gemini \
  ghcr.io/sadlil/gravitybot:latest

# Sign in with your Google account (or pass -e GEMINI_API_KEY=... above):
docker exec -it gravitybot agy login
docker exec gravitybot gravitybot-entrypoint.sh show-token
```

Open `http://127.0.0.1:3456` and paste your token. See the **[Server Mode Guide](docs/server_mode.md)** and **[`docker/README.md`](docker/README.md)** for Compose, TLS, and reverse proxies.

<details>
<summary><strong>Other install options (No <code>agy</code> CLI, Local clone, Headless Node, Uninstall)</strong></summary>

<br />

- **Antigravity 2.0 Desktop App without `agy` in `PATH`:**
  Clone directly into Antigravity's global plugins folder (auto-discovered, no restart needed):
  ```bash
  git clone https://github.com/sadlil/gravitybot.git ~/.gemini/config/plugins/gravitybot
  ```
  Or open any Antigravity 2.0 chat and ask:
  > *"Install the GravityBot plugin by cloning `https://github.com/sadlil/gravitybot` into `~/.gemini/config/plugins/gravitybot`."*
  *(Note: GravityBot is built for the Antigravity 2.0 Desktop App and headless Server Mode; it is not compatible with Antigravity IDE.)*

- **From a local clone (built-in installer / contributor mode):**
  ```bash
  git clone https://github.com/sadlil/gravitybot.git
  cd gravitybot
  node bin/gravitybot.mjs install
  ```

- **Direct Headless Server Mode (local Node.js `>=22.4` + `agy` CLI, no Docker):**
  ```bash
  node bin/gravitybot.mjs doctor
  node bin/gravitybot.mjs serve --install --port=3456 --open
  node bin/gravitybot.mjs healthcheck
  ```

- **Uninstall cleanly (preserves your saved data in `PLUGIN_DATA`):**
  ```bash
  agy plugin uninstall gravitybot
  # or:
  node bin/gravitybot.mjs uninstall
  ```

</details>

### Meet Your First Teammate

<table>
  <tr>
    <td width="52%" valign="top">
      <p>Once installed, open Studio from:</p>
      <ul>
        <li><strong>Left Sidebar &rarr; Plugins &rarr; GravityBot</strong></li>
        <li><strong>Aux Pane (<code>+</code> menu):</strong> <strong>GravityBot</strong></li>
        <li><strong>Any Antigravity chat:</strong> <code>[Open GravityBot Studio](sidecar://gravitybot/studio/)</code></li>
      </ul>
      <p>On first launch, <strong>Atlas</strong> (<em>Chief of Staff</em>) is ready with a read-only daily <strong>Morning Briefing</strong> at 9:00 AM. You can also:</p>
      <ul>
        <li><strong>Create a new Bot (<code>&#8984;N</code>):</strong> Pick an icon, color, and name, then train it in plain chat.</li>
        <li><strong>Start from a template:</strong> Open <strong>Bot Templates</strong> for 9 ready-made specialists, including <strong>Dr Eggbot</strong> (<em>Bot Maker &amp; Auditor</em>).</li>
        <li><strong>Create from any chat:</strong> Tell Antigravity <em>"Create a GravityBot named Vera for code reviews under Engineering"</em>.</li>
      </ul>
    </td>
    <td width="48%" valign="top">
      <img src="docs/screenshots/antigravity-plugin.jpg" alt="GravityBot running natively inside Antigravity 2.0 under Plugins in the Left Sidebar, showing pinned teammates, collapsible sections, Connectors popover, and a live Daily Briefing" width="100%" />
    </td>
  </tr>
</table>

---

## What GravityBot Can Do

### Teammates, Connectors &amp; Workspace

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

### Collaboration &amp; OS-Sandboxed Bot Computers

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

### Memory, Skills, Safety &amp; Automation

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
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/schedules.png" alt="Schedules Hub listing active cron, interval, and webhook routines" width="100%" />
      <p><strong>15. Schedules Hub (<code>&#8984;R</code>) &amp; Webhook Triggers</strong><br />
      Schedule routines in plain English (<em>"every weekday at 9am summarize open PRs"</em>), mark monitors <strong>Read-only</strong> with <strong>Quiet when idle</strong>, or trigger Bots from CI via Bearer-authenticated webhooks with rate limiting and 1-click key rotation.</p>
    </td>
    <td width="50%" valign="top">
      <p><strong>16. Portable <code>.md</code> Playbooks &amp; Optional LAN Access</strong></p>
      <ul>
        <li><strong>Shareable Team Playbooks:</strong> Export Bots, Sections, or full rosters as clean <code>.md</code> files—private chats, personal memories, and webhook keys are stripped automatically, and imported routines start paused.</li>
        <li><strong>Optional LAN &amp; Mobile Browser Access:</strong> Reach Studio from a phone or tablet via <code>studio.local.json</code> or <code>GRAVITYBOT_LAN_*</code> with 32+ char tokens, optional HTTPS TLS, HttpOnly cookies, and local-only locks on host/safety edits.</li>
      </ul>
      <p>See the <a href="docs/user_guide.md">User Guide</a> and <a href="docs/playbooks/README.md">Starter Team Playbooks</a>.</p>
    </td>
  </tr>
</table>

<details>
<summary><strong>Keyboard Shortcuts (press <code>⌘ /</code> anywhere in Studio)</strong></summary>

<br />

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

</details>

---

## Popular Use Cases &amp; Starter Playbooks

Import any ready-made squad in 10 seconds from **[Starter Team Playbooks](docs/playbooks/README.md)**:

- **[PR, QA &amp; Security Review Squad](docs/playbooks/pr-security-squad.md) (`Vera` + `Sentinel` + `Pixel`):** Mount a local repository (`RO` or `RW`), review diffs with project conventions in Section memory, audit secret hygiene, and gate pushes or merges behind Auto-Review cards.
- **[9:00 AM Chief of Staff &amp; Inbox Crew](docs/playbooks/daily-chief-of-staff.md) (`Atlas` + `Miso` + `Quill`):** Connect Gmail and Google Calendar in Antigravity and schedule a **Read-only** weekday morning briefing that stays quiet when nothing changed.
- **[Indie SaaS Launch Crew](docs/playbooks/indie-saas-launch-crew.md) (`Orion` + `Spark` + `Pulse`):** Coordinate architecture, release checklists, live Chrome CDP research/prototyping, and Bearer-authenticated CI incident webhooks in one Group Room.

---

## How GravityBot Compares

Comparing local-first multi-agent workspaces like **OpenMausBot**, **OpenClaw**, or cloud agent platforms?

| Feature | **GravityBot** | **OpenMausBot** | **OpenClaw** | **Standard AI Chat** |
| :--- | :--- | :--- | :--- | :--- |
| **Environment** | Native **Antigravity 2.0** plugin + Docker/CLI Server Mode | Standalone Electron desktop + mobile app | Local gateway for WhatsApp / Telegram / Discord | Single cloud chat window |
| **Default OS Sandbox** | **macOS Seatbelt / Linux `bwrap`**, blocked host credential paths | Workspace / VM (permissive defaults unless tuned) | Optional Docker / Podman containers | None |
| **Approval Guardrails** | Built-in **Auto-Review (`PreToolUse`)**, `"Never do"` blocks, read-only routines | Permission broker &amp; inline approvals | Channel / tool permissions | None |
| **Credentials &amp; OAuth** | **Zero-secret discovery** via Antigravity OAuth + memory scrubbing | Local CLIs, API keys &amp; Composio | BYOM API keys &amp; local config | Manual copy/paste |
| **Browser Automation** | **Chrome CDP + Sign-in / Payment Takeover** + SSRF blocking | Browser / VM computer use | Local browser automation | None / static fetch |
| **Multi-Bot Rooms** | **2–6 Bot Group Rooms** (4 modes + `@Bot` handoffs) | Contact roster + handoffs | Chat-app routing | Single assistant |
| **Memory &amp; Skills** | **3-tier memory** + BM25 + Dream consolidation + `SKILL.md` | Per-bot thread memory | Skills + local files | Flat memory |
| **Runtime Deps** | **0 external npm dependencies** | Electron + TypeScript stack | Node / Docker / adapters | N/A (SaaS) |

> Read the full side-by-side breakdown—including when OpenMausBot or OpenClaw may fit better—in **[How GravityBot Compares](docs/comparison.md)**.

---

## Documentation &amp; Community

| Guide | What's Inside |
| :--- | :--- |
| **[User Guide](docs/user_guide.md)** | Installing, Connectors, training Bots, Group Rooms, Bot Computers, `/skills`, safety rules, backups, and LAN access |
| **[Server Mode (Docker, Podman &amp; Headless)](docs/server_mode.md)** | Running GravityBot in containers or standalone via `agy` CLI without the Desktop App |
| **[Starter Team Playbooks](docs/playbooks/README.md)** | Ready-to-import `.md` squads (*PR &amp; Security*, *Daily Chief of Staff*, *Indie SaaS Launch Crew*) |
| **[Architecture](docs/architecture.md)** | Storage, prompt compilation, connectors, OS sandboxes, Auto-Review, and the Studio sidecar |
| **[MCP, HTTP API &amp; Webhooks](docs/api_and_webhooks.md)** | All 32 MCP tools, Studio HTTP routes, webhook payloads, CLI commands, and env vars |
| **[Security Policy](SECURITY.md)** | Threat model, sandbox boundaries, SSRF &amp; LAN hardening, and vulnerability reporting |
| **[Contributing](CONTRIBUTING.md)** &amp; **[Changelog](CHANGELOG.md)** | Local `--link` dev setup, testing guidelines, and release history |
| **[GitHub Discussions](https://github.com/sadlil/gravitybot/discussions)** | Share `.md` Team Playbooks, ask questions, and propose ideas |

---

## FAQ

<details>
<summary><strong>How is GravityBot different from OpenMausBot or OpenClaw?</strong></summary>

GravityBot is built natively for **Google Antigravity 2.0** (and standalone Docker/CLI Server Mode) with **safe-by-default OS sandboxing** (`sandbox-exec` on macOS, `bwrap` on Linux), **Auto-Review approval gates**, **zero-secret Antigravity OAuth connectors**, **interactive Chrome CDP Sign-in/Payment Takeover**, **2–6 Bot Group Rooms**, and **zero external runtime dependencies**. OpenMausBot targets standalone Electron + external CLI workflows, while OpenClaw focuses on bridging local agents into WhatsApp/Telegram/Discord. Read [docs/comparison.md](docs/comparison.md) for a side-by-side breakdown.

</details>

<details>
<summary><strong>Does GravityBot work without the Antigravity 2.0 Desktop App, or with Antigravity IDE?</strong></summary>

GravityBot runs either as a native **[Antigravity 2.0 Desktop App](https://antigravity.google/product/antigravity-2/)** plugin **or** standalone in **[Server Mode](docs/server_mode.md)** (Docker/Podman or `gravitybot serve` via `agy` CLI). It is not compatible with Antigravity IDE.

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

## Authors &amp; License

- **Sadlil Rhythom Kazi** — [@sadlil](https://github.com/sadlil) *(Creator &amp; maintainer)*
- **Raihat Zaman Neloy** — [@raihatneloy](https://github.com/raihatneloy) *(Co-author &amp; maintainer)*

Released under the [MIT License](LICENSE).

---

<sub><em>Disclaimer: This is a personal project developed on personal time using publicly available knowledge. The views, code, and opinions expressed here are our own and do not represent, and are not endorsed by, our past, current, or future employers.</em></sub>
