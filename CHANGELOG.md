# Changelog

All notable changes to **GravityBot** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.2] - 2026-12-15

### Added

- **Standalone Server Mode & Dual-Runtime Engine:** Run GravityBot outside the Antigravity desktop app via `gravitybot serve` and a dual-runtime executor powered by the Antigravity CLI (`agy`) streaming driver, with headless routine execution, auth gate, `/healthz` endpoint, TLS browser bridge, and the built-in `gravitybot healthcheck` command ([docs/server_mode.md](docs/server_mode.md)).
- **Docker & Podman Container Packaging:** Multi-stage hardened container image (`docker/Dockerfile`), Compose setup (`docker/compose.yml`), build script (`docker/build.sh`), non-root read-only runtime with bundled `agy` CLI, `bubblewrap`, and Chromium CDP, plus an automated multi-arch (`linux/amd64`, `linux/arm64`) GHCR smoke-test and publish workflow ([docker/README.md](docker/README.md)).
- **Studio UI Refinements:** Inline runtime status indicator next to Settings with full runtime diagnostics in the Settings modal, collapsible Bot Computer directory mounts behind an expandable **Mount** button with empty mounted-folders state, and compact 2-column screenshot grids in [README.md](README.md).
- **Starter Team Playbooks:** 3 ready-to-import Team Playbooks (`daily-chief-of-staff.md`, `indie-saas-launch-crew.md`, `pr-security-squad.md`) with automated import validation tests ([docs/playbooks/README.md](docs/playbooks/README.md)).
- **Changelog-Driven Release Publishing:** Automated GitHub Release workflow extracts curated release notes directly from [CHANGELOG.md](CHANGELOG.md) with rewritten repository links.

### Fixed

- **Server Mode & Security Parity:** Enforced Auto-Review and OS-sandbox policy parity for `agy` CLI tool names, hardened Server Mode workers/diagnostics/auth, auto-refreshed stale `agy` auth state after login, and allowed Bots to create new Bots without spurious approval prompts.
- **CI & Tooling Reliability:** Replaced fixed sleeps in tests with `waitFor` polling to eliminate CI flakiness, and updated lint/formatting compliance for ESLint 10 and Prettier 3.10.

## [0.1.1] - 2026-12-13

### Added

- **Native Antigravity 2.0 Plugin & Studio UI:** Zero-dependency contact-style workspace with Light, Dark, and System themes, pinned tiles, collapsible sections, Quick Search (`⌘K`), and full-pane previews for Markdown, code, CSV/TSV, JSON, images/SVGs, live responsive HTML mockups, PDFs, audio, and video.
- **Teammate Roster & Group Rooms:** 9 ready-made Bot templates (including **Atlas** and **Dr Eggbot**), conversational config with Config Receipts + 1-click Undo, and 2–6 Bot Group Rooms with `Everyone`, `Best match`, `Lead only`, and `@Mentions` modes plus directional handoff pills.
- **Bot Computers:** Dedicated Chrome CDP browser (`bot_browser`) with SSRF protection and interactive **Sign-in / Payment Takeover** cards, OS-sandboxed shell (`sandbox-exec` on macOS, `bwrap` on Linux, restricted shell on Windows), Private/Shared Drives, and up to 20 per-Bot mounted host folders (`RO`/`RW`).
- **Auto-Review Safety & Connectors:** `PreToolUse` approval gates, permanent `"Never do"` rules, 1-click Question Cards, and zero-secret Antigravity OAuth CLI & MCP connector discovery.
- **Three-Tier Memory, `/skills` & Routines:** Private, Section, and Workspace memory with BM25 recall, secret scrubbing, and Dream consolidation; reusable `SKILL.md` library; natural-language schedules, read-only monitors, and Bearer-authenticated webhooks.
- **Team Playbooks & Hardened LAN Access:** Portable `.md` team export/import (stripping private chats, memories, and webhook keys) and an optional token/TLS-protected LAN listener with persistent `HttpOnly` session cookies and browser unlock screen.
- **CI, Security & Documentation:** GitHub Actions CI matrix (`ubuntu-latest` with `bubblewrap` and `macos-latest` on Node 22 & 24), CodeQL static analysis, Dependabot configuration, automated tagged release packaging, community health docs ([SECURITY.md](SECURITY.md), [CONTRIBUTING.md](CONTRIBUTING.md), [docs/comparison.md](docs/comparison.md)), enriched discovery metadata in [package.json](package.json) and [plugin.json](plugin.json), and an SEO-optimized [README.md](README.md) with comparison tables, use cases, and FAQ.

### Fixed

- Regenerated [package-lock.json](package-lock.json) from the public npm registry (`https://registry.npmjs.org/`) and pinned registry settings in `.npmrc` for clean `npm ci` runs in CI.
