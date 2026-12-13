# Security Policy

GravityBot is designed **safe by default**. Security boundaries are enforced across OS sandboxes, Chrome CDP networking, Antigravity connector discovery, and Auto-Review tool approval gates.

## Supported Versions

| Version / Branch | Supported |
| :--------------- | :-------- |
| `0.1.x` / `main` | Yes       |

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues or pull requests.**

Report vulnerabilities privately using [GitHub Private Vulnerability Reporting](https://github.com/sadlil/gravitybot/security/advisories/new).

Include as much detail as possible to help reproduce and assess the issue:

- Affected version, commit SHA, or component (e.g., `src/computer/shell_sandbox.mjs`, `src/approvals/policy.mjs`, `src/studio/`, `src/core/connectors.mjs`).
- OS platform and Node.js version.
- Clear reproduction steps or a minimal proof of concept.
- Potential impact (sandbox escape, SSRF, secret exposure, CSRF/auth bypass, or policy bypass).

We aim to acknowledge reports within **48 hours** and coordinate a fix and disclosure timeline with you.

## Security Architecture Highlights

For full implementation details, see [Architecture](docs/architecture.md) and [API & Webhooks](docs/api_and_webhooks.md):

- **OS-Sandboxed Bot Computers (`bot_computer_exec`):**
  - **macOS:** `/usr/bin/sandbox-exec` (Seatbelt SBPL profile with IP-only networking when enabled and Unix sockets blocked).
  - **Linux:** `/usr/bin/bwrap` (mount, PID, and network namespaces; safe `systemd-resolved` DNS bind without exposing `/run`).
  - **Windows:** Restricted shell environment with sanitized `HOME`, `USERPROFILE`, and `TEMP`.
  - **Mounted Folder Guards:** Sensitive system/credential roots (`/`, `$HOME`, `~/.ssh`, `~/.aws`, `~/.gemini`, `/etc`, `/usr`, etc.), symlink escapes, and `.git/hooks` traps are blocked.
- **Chrome CDP Browser Isolation (`bot_browser`):**
  - Isolated per-Bot browser profile outside shell-accessible paths.
  - CDP Fetch interception blocks private, loopback, `.local`/`.lan`/`.home.arpa`, and mapped-IPv6 SSRF targets.
  - Human-in-the-loop **Sign-in / Payment Takeover** pauses automation whenever authentication or checkout is required.
- **Zero-Secret Connectors:**
  - GravityBot never stores API keys, OAuth tokens, or MCP secrets. External OAuth CLIs run through Antigravity's own signed-in session, and stored memories/logs automatically scrub credentials before persisting.
- **Auto-Review Policy Engine (`PreToolUse`):**
  - Critical operations (`rm -rf`, `git push --force`, `.env`/SSH edits, SQL `DROP`/`TRUNCATE`, host mount escalations) always require confirmation; permanent `"Never do"` blocks are denied immediately; read-only schedules block all mutations.
- **Hardened Studio & Optional LAN Listener:**
  - Uses `timingSafeEqual` SHA-256 token verification, `HttpOnly; SameSite=Strict` cookies, Host/CORS/CSRF checks, per-IP rate limiting, and local-only locks on safety relaxations and host mounts.
