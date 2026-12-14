# GravityBot User Guide

A simple, practical guide to installing and using GravityBot Studio—from creating your first teammate to using Connectors, Group Rooms, Bot Computers, `/skills`, schedules, safety rules, and optional LAN access.

---

## 1. Installing, Updating & Uninstalling

> - **Antigravity 2.0 App & Server Mode:** GravityBot runs inside the **[Antigravity 2.0](https://antigravity.google/product/antigravity-2/) Desktop App** or standalone in **[Server Mode](server_mode.md)** via the `agy` CLI (`node bin/gravitybot.mjs serve`) on a server or VM. (It is **not** compatible with [Antigravity IDE](https://antigravity.google/product/antigravity-ide/).)
> - **Node.js Required at Runtime:** You need **[Node.js](https://nodejs.org/)** (`node` on `PATH`) to run GravityBot's MCP server, Studio server, and hooks.
> - GravityBot has **zero external npm dependencies**, so `npm` is not required to install or run the plugin.

### Option 1: Antigravity CLI (`agy`)

```bash
# Install directly from GitHub
$ agy plugin install https://github.com/sadlil/gravitybot

# Or install from a local clone
$ git clone https://github.com/sadlil/gravitybot.git
$ agy plugin install ./gravitybot
```

Inside an interactive `agy` session, you can also run `/plugin install ./gravitybot` and manage it anytime with `/plugin`.

### Option 2: Antigravity 2.0 App Only (No `agy` CLI Needed)

If you only have the Antigravity 2.0 Desktop App without `agy` in your `PATH`, install GravityBot directly into `~/.gemini/config/plugins/gravitybot`:

- **Clone directly into the plugins folder:**

  ```bash
  $ git clone https://github.com/sadlil/gravitybot.git ~/.gemini/config/plugins/gravitybot
  ```

- **Or ask Antigravity 2.0 in chat:** Open a new chat and ask:
  > _"Install the GravityBot plugin by cloning `https://github.com/sadlil/gravitybot` into `~/.gemini/config/plugins/gravitybot`."_
- **Or install from a ZIP download:** Download the GitHub ZIP and extract it into `~/.gemini/config/plugins/gravitybot` (so `plugin.json` lives at `~/.gemini/config/plugins/gravitybot/plugin.json`).

### Option 3: Built-in Installer & Contributor Live Mode

Clone the repository and run the built-in installer (`npm run install-plugin` works as an optional alias):

```bash
$ git clone https://github.com/sadlil/gravitybot.git
$ cd gravitybot
$ node bin/gravitybot.mjs install
```

- `node bin/gravitybot.mjs install` delegates to `agy plugin install` when available, or copies a clean bundle into `~/.gemini/config/plugins/gravitybot`.
- **Contributors:** Run `node bin/gravitybot.mjs install --link` (or `npm run install-plugin -- --link`) so Antigravity loads directly from your local repo while you edit code.
- **Force a standalone copy:** Run `node bin/gravitybot.mjs install --copy`.

### Verify, Updating & Uninstalling

Your Bots, chats, memories, saved `/skills`, and Bot Drives live in `${PLUGIN_DATA}`, separate from the plugin code.

```bash
# Verify install and see resolved data paths / roster counts
$ agy plugin list
$ node bin/gravitybot.mjs status

# Update to the latest version (data in PLUGIN_DATA stays safe)
$ agy plugin install https://github.com/sadlil/gravitybot

# or if cloned directly into ~/.gemini/config/plugins/gravitybot:
$ git -C ~/.gemini/config/plugins/gravitybot pull

# or from a local clone:
$ git pull && node bin/gravitybot.mjs install

# Uninstall cleanly (keeps saved data in PLUGIN_DATA)
$ agy plugin uninstall gravitybot

# or:
$ node bin/gravitybot.mjs uninstall
```

You can also disable or remove GravityBot anytime from **Plugins** in Antigravity 2.0 (your data in `${PLUGIN_DATA}` stays safe).

Once enabled, GravityBot appears under **Plugins** in the Antigravity 2.0 Left Sidebar and opens natively inside the app:

![GravityBot running natively inside Antigravity 2.0 under Plugins in the Left Sidebar](screenshots/antigravity-plugin.jpg)

---

## 2. Creating & Training Your Teammates

On first launch, GravityBot creates **Atlas** (_Chief of Staff_) with a read-only daily **Morning Briefing** at 9:00 AM. (If you delete Atlas, GravityBot will not recreate it.) Once you pin teammates, Studio opens straight to your first pinned Bot.

### Start from a Template (or Dr Eggbot)

Click **Bot Templates** at the bottom of the left sidebar to add any of 9 ready-made teammates:

- **Dr Eggbot** (_Bot Maker & Auditor_) — Paste rough notes or a workflow idea, and Dr Eggbot suggests names, builds standing rules, creates Bots across your roster, and audits existing teammates for gaps or overlap.
- **Atlas** (_Chief of Staff_) — Priorities, coordination, and daily morning briefings.
- **Vera** (_Code & PR Reviewer_) — Diff reviews, regressions, edge cases, and test checks.
- **Sentinel** (_Security & Risk Auditor_) — Auth checks, secret hygiene, and risk audits.
- **Pixel** (_Test & QA Verifier_) — Bug reproduction and reliable test runs.
- **Orion** (_Research & Architecture_), **Quill** (_Docs & Release Notes_), **Pulse** (_Incident & Triage_), and **Miso** (_Workflow & Follow-ups_).

Starter schedules included in manually added templates start **paused** so nothing runs until you turn them on.

### Create a Custom Bot (`⌘N`)

1. Press `⌘N` (or click **+** at the top of the sidebar).
2. Enter a name and an optional role label (for example, _Design Partner_).
3. Pick one of 11 icon shapes and 12 accent colors.
4. Add instructions—or leave them blank and tell the Bot its job in chat.

### Train Bots Through Normal Chat

Talk to a Bot like a teammate. Whenever it changes its own profile, memory, rules, or schedule, it posts a **Config Receipt** card with a 1-click **Undo** button:

| What you say in chat                                 | What happens                                     |
| :--------------------------------------------------- | :----------------------------------------------- |
| _"Focus on frontend accessibility and CSS reviews."_ | Updates the Bot's role and standing instructions |
| _"Remember that I prefer short bullet summaries."_   | Saves a private preference to the Bot's memory   |
| _"Never force-push to main."_                        | Adds a permanent `"Never do"` rule               |
| _"Always ask me before deploying to staging."_       | Adds an `"Ask first"` approval rule              |
| _"Every weekday at 9am summarize open PRs."_         | Creates a recurring weekday schedule             |
| _"Check back on this release in 30 minutes."_        | Schedules a one-time follow-up check-in          |

Every teammate also syncs to Antigravity so you can call them from regular Antigravity chats outside Studio.

---

## 3. Antigravity Connectors (Gmail, Calendar, GitHub & MCP)

Every OAuth plugin CLI (**Gmail**, **Google Calendar**, **Google Docs**) and MCP server (**GitHub**, **Figma**) you set up in Antigravity works automatically for every GravityBot teammate—even when a Bot's Computer mode is **Off** (_Chat only_).

- **Check Ready Services:** Click the **Connectors** plug icon next to **Settings** in the sidebar footer (or search **Connectors** in `⌘K`). A green badge shows how many services are ready.
- **Sign In or Enable:**
  - **Connected** services show the active account (for example, `alex@acme.dev`) or MCP transport.
  - **Installed · Needs sign-in** plugins show a **Sign in** button to run OAuth in Antigravity.
  - **Disabled** plugins or MCP servers show an **Enable** button so you can turn them on without leaving Studio.
- **Multiple Accounts:** If you have more than one account for a service (like personal and work Gmail), tell your Bot which one to use. Antigravity selects it via `AGY_ACCOUNT`.
- **Safe Defaults:** Read-only lookups (searching mail, checking free/busy, listing PRs) run without extra prompts. External sends (`send`, `reply`, `share`, `invite`), deletes (`trash`, `delete`, `cancel`), and local file moves pause for Auto-Review approval.

---

## 4. Organizing Your Studio

- **Pin Priority Chats:** Right-click any Bot or Group Room (or open Details with `⌘⇧I`) and turn on **Pinned** to place it in the 2-column grid at the top of the sidebar. Studio opens straight to your first pinned Bot.
- **Collapsible Sections:** Group teammates into custom sections (such as _Engineering_ or _Personal_) with optional **Shared context** and a **Lead Bot**. Every Bot in a section reads its shared notes.
- **Drag-and-Drop Order:** Drag Bots into sections or reorder them manually. Studio saves your layout.
- **Hide & Unread Controls:** Right-click a Bot to rename it, mark unread, duplicate it with a fresh chat, reset its conversation, or move it under **Hidden** in the sidebar footer.
- **Topics (`⌘T`):** Start a side topic under any Bot (`⌘T` or composer **+ → New topic**) to keep focused tasks separate from the main chat.
- **Themes & Layout:** Choose **Follow System**, **Light**, or **Dark** in **Settings → General**. Drag the Details drawer border to resize it, or toggle the sidebar with `⌘B`.

---

## 5. Chat Flow, Model Picker & Live Previews

- **Antigravity Model Picker:** Pick **Default** or choose a specific model grouped with inline effort pills (`Low`, `Med`, `High`, `XHigh`)—including **Gemini 4 Neon**, **Gemini 4 Carbon**, **Gemini 4 Hydrogen**, **Orchestrator**, **Claude Opus 5.5**, and **Claude Sonnet 5.5**. Set the model per Bot in Details, or enable **Settings → Advanced → Advanced mode** to switch per message from the composer.
- **Queue Messages While Busy:** Keep sending follow-up messages while a Bot is working. Queued messages wait above the composer with **Send now** and remove buttons.
- **Auto-Saved Drafts:** Unsent text, quote-replies, and picked `/skills` stay saved per thread (shown as `Draft: …` in the sidebar).
- **Quote-Replies, Reactions & Send Key:** Hover any message to quote-reply or react with an emoji. Prefer `Enter` for newlines? Turn on **Send with `⌘↵`** in **Settings → General**.
- **Rich Chat Cards:** Bot replies show clickable file chips, `#BotName` links, carousels, alerts, checklists, Mermaid/code blocks, embedded interactive widgets, and Marketplace **Plugin Cards** with 1-click **Add**, **Enable**, or **Sign in** buttons.
- **Full-Pane File & Live HTML Preview:** Click any file chip in chat to open a full-pane preview dialog with Back navigation:
  - **HTML Mockups:** View live rendered pages in **Full**, **Tablet**, or **Mobile** widths, reload, or switch to **Code**.
  - **Code:** Syntax highlighting, in-file search, line wrap toggle, line-range highlighting, and copy/download.
  - **Markdown, CSV, JSON & Media:** Rendered Markdown, searchable CSV/TSV tables, collapsible JSON/JSONL trees, zoomable images and SVGs (with pixel grid), PDFs, audio, and video.
- **Quick Search (`⌘K` & `⌘F`):** Press `⌘K` to jump across Bots, topics, skills, schedules, connectors, and messages, or `⌘F` to search inside the active chat.

---

## 6. Collaborating in Group Rooms (`⇧⌘N`)

1. Press `⇧⌘N` and pick 2 to 6 Bots.
2. Click the room header (or press `⌘⇧I`) to open **Group details** and set **Who replies**:
   - **Everyone** _(default)_ — All active Bots in the room reply together.
   - **Best match** — Picks the Bot whose role fits best, falling back to the **Lead**.
   - **Lead only** — Only the Lead Bot replies unless another Bot is `@mentioned`.
   - **@Mentions** — Bots reply only when tagged with `@Name` (or `@everyone` to wake all active Bots together).
3. **Handoffs & Pausing:** Bot-to-bot handoffs appear as clean pills (`Message sent to …` / `Message received from …`). Click **Pause / Resume** next to any member in Group Details to mute them without removing them.

---

## 7. Using Bot Computers (Browser, Shell, Drives & Mounts)

Open a Bot's Details drawer (`⌘⇧I`) and click **Computer**:

- **Off vs. Bot Computer:** Pick **Off** (_Chat only_ — chat, memory, and Antigravity Connectors) or **Bot Computer** (dedicated browser, sandboxed shell, and file storage). You can also override this for one thread via the composer **+** menu.
- **Watch Live (`Browser` & `Shell`):** When a Bot uses its computer, a live chip and **Watch** button appear in chat. Click **Watch** (or **Open** in the Computer tab) to view or pop out the Computer Window:
  - **Browser:** Watch pages load live, use Back/Forward/Reload or the URL bar, switch tabs, and click or type directly on the page.
  - **Shell:** Watch commands run inside an OS sandbox locked strictly to the Bot's workspace.
- **Sign-in & Payment Takeover:** When a site asks for login or payment, Studio pauses with a **Sign-in / Payment Takeover** bar (including a masked password input). Finish the step yourself and click **Done — Continue**. Once the task finishes, browsers and temp frames clean up automatically.
- **Private & Shared Drives:** Switch between the Bot's private drive and **Shared** to upload files (**+ Add**, up to 10 MB each), preview text or images, share outputs across teammates (**Share**), or download files.
- **Mount Local Directories:** In the **Mount directories** card, attach up to 20 extra host folders as **Read-write (`RW`)** or **Read-only (`RO`)** so a Bot can work directly on a local project. You can flip `RW`/`RO` or unmount anytime. Sensitive system and credential folders (`/etc`, `/usr`, `~/.ssh`, `~/.aws`, `~/.gemini`, etc.) are always blocked, and adding or upgrading mounts asks for Auto-Review approval.

---

## 8. Three-Tier Memory, `/skills` & Library

### Memory Tab

- **Noticed:** Candidate preferences your Bot picked up in chat wait here until you click **Remember** or **Skip**.
- **Remembered:** Confirmed private notes. Pin key rules so they stay active, or add notes directly.
- **Section & Workspace Knowledge:** Add shared section notes in the Memory tab, or open **Settings → Knowledge** for facts shared across every Bot.
- **Organize Memory:** Expand **Organize memory** to spot preferences, merge or tidy stale notes, or **Undo** recent memory edits. Credentials and secrets are automatically scrubbed before saving.

### Library Tab & Reusable `/skills`

- **Files:** Files created or edited in chat appear in **Library** for quick access and pinning.
- **Skills:** Ask any Bot to save a multi-step checklist as a skill (`SKILL.md`). Toggle skills per Bot in **Library**, click **Run**, pick them from the composer **+** menu, or type `/<skill-name>` in chat.
- **Advanced Mode (`Settings → Advanced`):** Shows the **Prompt size** gauge (KB, estimated tokens, stable vs. dynamic share) and **Previous versions** rollback inside **Library**.

---

## 9. Safety, Auto-Review & Question Cards

Open **Settings → Safety** (`⌘,`) to review and adjust guardrails:

- **Ask before risky actions:** Pauses git pushes, hard resets, PR merges, deploys, folder mount escalations, and external connector sends/deletes with an inline **Allow once / Always allow / Don't allow** card.
- **Always-ask critical protections:** Destructive deletes (`rm -rf`), force pushes, `.env` and SSH key edits, and database drops always ask every time.
- **Custom Safety Rules:** Add plain-English **Ask** or **Allow** rules (workspace-wide or per Bot) and inspect **Recent safety checks**.
- **Question Cards:** When a Bot offers choices, click an option button directly on the card or type your own reply.

---

## 10. Schedules, Follow-Ups, Webhooks & Backups

### Schedules Hub (`⌘R`)

- Switch between **All** schedules and the **Upcoming** 7-day timeline, toggle schedules on or off, click **+ New schedule**, or test-run any schedule immediately.
- Turn on **Read-only** for check-ins that should never edit files, and **Quiet when idle** so silent checks do not clutter chat.
- For webhook triggers, copy the routine's URL and Bearer key from its detail dialog—and click **Rotate** anytime to issue a new key.

### Sharing & Backing Up Teams

- **Export a Team Playbook (`.md`):** Open **Settings → Advanced → Share or import team (.md)** (or click **Share** in a Bot's Details drawer) to export one Bot, a Section, or your full roster as Markdown. Private chats, personal memories, and webhook keys are stripped automatically.
- **Import a Playbook:** Paste or upload a `.md` file to preview Bots, groups, skills, and paused starter schedules before importing.
- **Check Local Storage:** Run `npm run status` anytime to see where your local state, skills, and Bot Drives live.

---

## 11. Optional LAN Access (Phone or Tablet)

GravityBot can open a secondary LAN listener alongside Antigravity's local loopback listener so you can check Studio from a phone or tablet on your local network.

1. Create `studio.local.json` in your `PLUGIN_DATA` folder (or repo root during local runs), or set `GRAVITYBOT_LAN_*` environment variables:

   ```json
   {
     "lanHost": "0.0.0.0",
     "lanPort": 4518,
     "lanToken": "replace-with-a-random-token-at-least-32-chars"
   }
   ```

2. Restart Studio (or reload the plugin). Open `http://<your-mac-ip>:4518/?token=<lanToken>` from your device. Studio sets a scoped `HttpOnly; SameSite=Strict` session cookie so the token does not stay in the URL.
3. **Optional HTTPS:** Add `"lanTlsCert"` and `"lanTlsKey"` paths in `studio.local.json` (or `GRAVITYBOT_LAN_TLS_CERT` / `GRAVITYBOT_LAN_TLS_KEY`).
4. **Built-in LAN Safety:** Tokens shorter than 32 characters are ignored. Over LAN, webhook keys are hidden, and sensitive host actions (enabling `host`/`container` modes, mounting folders, installing plugins, disabling Auto-Review, adding `allow` rules, or approving host/mount escalations) stay locked to local Studio access.

---

## 12. Headless Server Mode (Docker, Podman & Standalone)

Want to run GravityBot continuously on a server or without opening the Antigravity Desktop App? Run the all-in-one container with Docker or Podman (bundling Node.js, `agy`, headless Chromium CDP, and `bwrap`):

```bash
$ docker run -d --name gravitybot --shm-size=1g \
    --cap-drop=ALL --security-opt=no-new-privileges:true \
    -p 127.0.0.1:3456:3456 \
    -v gravitybot-data:/data \
    -v gravitybot-gemini:/home/gravitybot/.gemini \
    ghcr.io/sadlil/gravitybot:latest
$ docker exec -it gravitybot agy login
```

Or run directly on a host with Node.js + `agy` installed:

```bash
$ node bin/gravitybot.mjs serve --install --port=3456
```

- When the **Antigravity Desktop App** is open, GravityBot uses **App Mode (`sidecar`)** automatically.
- When running in Docker/Podman or standalone without the Desktop App, **Server Mode (`cli`)** executes Bots directly through the Antigravity CLI (`agy`) while serving the exact same Studio UI, REST/SSE API, Routine Scheduler, Webhooks, Auto-Review approvals, OS sandboxes, and Chrome CDP browser.
- See the **[Server Mode Guide](server_mode.md)** for Compose setup, `gravitybot healthcheck`, remote binding (`--host 0.0.0.0 --token ...`), and HTTPS/reverse-proxy configuration.

---

**More Docs:** [README](../README.md) · [Server Mode](server_mode.md) · [Architecture](architecture.md) · [MCP, HTTP API & Webhooks](api_and_webhooks.md)
