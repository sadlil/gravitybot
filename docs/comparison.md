# How GravityBot Compares

Choosing the right multi-agent workspace depends on where you work, how much autonomy you want to give your bots, and how strictly you want local files and credentials isolated.

This guide compares **GravityBot** with **OpenMausBot**, **OpenClaw**, **cloud multi-agent platforms** (such as Manus or Grok Bot), and **standard single-thread AI chats**.

---

## Quick Comparison Matrix

| Capability | **GravityBot** | **OpenMausBot** | **OpenClaw** | **Cloud Agent Platforms** | **Standard AI Chat** |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Where It Lives** | Native inside **Antigravity 2.0** (Desktop App + Sidecar) | Standalone Electron desktop app + mobile companion | Local gateway bridged to WhatsApp, Telegram, Discord, iMessage | Hosted cloud web app | Web / desktop single chat |
| **Data Residency** | **Local-first** (`PLUGIN_DATA` on your machine) | Local-first (`~/.openmausbot`) | Local-first / self-hosted VPS | Cloud servers | Cloud servers |
| **Default OS Sandbox** | **Safe by default:** macOS Seatbelt (`sandbox-exec`), Linux `bwrap`, restricted Windows shell | Local workspace or VM/cloud desktop; reviewers note permissive defaults unless tuned | Optional Docker / Podman container isolation | Cloud container / VM | None (no local tools) |
| **Approval Guardrails** | Built-in **Auto-Review (`PreToolUse`)**, permanent `"Never do"` blocks, read-only routines | Permission broker & inline approvals | Tool/channel permissions per setup | Platform-controlled | None |
| **Secret & OAuth Handling** | **Zero-secret discovery** — uses Antigravity OAuth sessions; scrubs secrets from memory & logs | Uses local CLIs, API keys, and Composio OAuth | BYOM API keys & local config | Hosted OAuth / API keys | Manual copy/paste |
| **Interactive Browser** | **Chrome CDP + Sign-in / Payment Takeover** + SSRF Fetch blocking | Browser / VM computer use | Local browser automation | Cloud browser | None / read-only fetch |
| **Multi-Bot Collaboration** | **Group Rooms (2–6 Bots)** with 4 reply modes + directional `@Bot` handoffs | Contact roster + task handoffs | Multi-agent routing in chat apps | Platform workflows | Single assistant |
| **Memory Architecture** | **3-tier memory** (Private, Section, Workspace) + BM25 recall + Dream consolidation | Per-bot thread memory | Skills & local memory files | Account-level memory | Flat / ad-hoc memory |
| **Runtime Dependencies** | **Zero external npm dependencies** (pure Node.js `>=22.4`) | Electron + TypeScript + CLI dependencies | Node / Docker / messaging adapters | N/A (SaaS) | N/A (SaaS) |
| **License** | MIT | Apache 2.0 | Open source | Proprietary | Proprietary |

---

## Detailed Breakdown by Alternative

### GravityBot vs. OpenMausBot

Both **GravityBot** and **OpenMausBot** share the intuitive "AI teammates organized like contacts" mental model—moving away from disposable prompt windows toward persistent teammates with roles, memories, and schedules.

**Where GravityBot is stronger:**
- **Safer out-of-the-box execution:** Every Bot Computer shell call runs inside an OS sandbox (`sandbox-exec` on macOS, `bwrap` on Linux) confined to the Bot's Drive, Shared Team Drive, and explicitly approved `mountedDirs` (`RO`/`RW`), with sensitive host paths (`~/.ssh`, `~/.aws`, `~/.gemini`, `/etc`) hard-blocked.
- **Zero-secret Antigravity Connectors:** Bots use your existing Antigravity OAuth CLIs (`gmail`, `gcalendar`, `gdocs`) and MCP servers (`github`, `figma`) without GravityBot ever reading or storing tokens.
- **Human-in-the-loop Browser Takeover:** When a dedicated Chrome CDP session reaches a login wall or checkout form, GravityBot pauses and surfaces an interactive **Sign-in / Payment Takeover** bar so you complete sensitive steps yourself and resume the turn.
- **Group Rooms & Structured Memory:** Built-in 2–6 Bot Group Rooms (`Everyone`, `Best match`, `Lead only`, `@Mentions`) plus Private, Section, and Workspace memory tiers with BM25 search and Dream consolidation.
- **Zero runtime dependencies:** No `node_modules` bloat at runtime, no Electron wrapper overhead inside Antigravity 2.0, and instant previewing of live HTML mockups, Markdown, CSV/TSV, JSON, PDFs, and media.

**Where OpenMausBot may fit better:**
- If you do **not** use Google Antigravity 2.0 and want a standalone Electron app driving third-party CLIs like Claude Code or Codex directly.
- If you need native iOS/Android push-notification companion apps or live voice calls today (GravityBot currently offers an optional hardened LAN listener for mobile/tablet browsers).

---

### GravityBot vs. OpenClaw

**OpenClaw** focuses on turning an always-on local daemon or VPS into an assistant inside consumer messaging apps (WhatsApp, Telegram, Discord, iMessage).

**Where GravityBot is stronger:**
- **Rich visual Studio UI:** Interactive Config Receipts with 1-click Undo, Auto-Review approval cards, 1-click Question Cards, live Browser/Shell Computer windows, responsive HTML mockup previews, and a Schedules Hub (`⌘R`)—things plain text messaging apps cannot render natively.
- **Strict per-Bot boundaries:** Each Bot has isolated storage, its own `antiJobs` (`"Never do"`), per-Bot mounted folder permissions, and scoped MCP access.

**Where OpenClaw may fit better:**
- If your primary requirement is chatting with an always-on home-server agent directly inside **WhatsApp, Telegram, or Discord** while away from your workstation.

---

### GravityBot vs. Cloud Multi-Agent Platforms (Manus / Grok Bot)

**Where GravityBot is stronger:**
- **Data sovereignty & cost control:** Chats, memories, `/skills`, and files stay on your machine under `${PLUGIN_DATA}`, running on your existing Antigravity 2.0 models and subscriptions with no extra SaaS meter.
- **Direct local workflow integration:** Safely mount specific local project folders (`RO` or `RW`) into a Bot's sandbox, inspect diffs, and trigger routines from local scripts or CI webhooks.

**Where cloud platforms may fit better:**
- If you need 24/7 cloud-hosted execution when your laptop is closed without running your own server.

---

## Summary: When to Choose GravityBot

Choose **GravityBot** if you use **[Antigravity 2.0](https://antigravity.google/product/antigravity-2/)** and want:

1. **Persistent AI teammates** with clear roles, reusable `/skills`, and portable `.md` Team Playbooks.
2. **Real security boundaries**—OS sandboxing, SSRF-protected Chrome CDP, zero-secret connectors, and inline Auto-Review approval gates.
3. **Collaborative Group Rooms** and **scheduled read-only monitors** that stay quiet when nothing changed.
4. **Zero runtime dependency overhead**—a clean, inspectable Node.js plugin you can install in seconds.

---

**Next:** [README](../README.md) · [User Guide](user_guide.md) · [Architecture](architecture.md) · [Security Policy](../SECURITY.md)
