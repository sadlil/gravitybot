# Changelog

All notable changes to **GravityBot** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.1] - 2026-12-13

### Added

- GitHub Actions CI matrix (`ubuntu-latest` with `bubblewrap` and `macos-latest` on Node 22 & 24), CodeQL static analysis, Dependabot configuration, and automated tagged release packaging.
- Community & repository health documentation ([SECURITY.md](SECURITY.md), [CONTRIBUTING.md](CONTRIBUTING.md), [docs/comparison.md](docs/comparison.md), and issue/PR templates).
- Enriched discovery metadata in [package.json](package.json) and [plugin.json](plugin.json), plus an SEO-optimized [README.md](README.md) with comparison tables, use cases, and FAQ.

### Fixed

- Regenerated [package-lock.json](package-lock.json) from the public npm registry (`https://registry.npmjs.org/`) and pinned registry settings in `.npmrc` for clean `npm ci` runs in CI.

## [0.1.0] - 2026-12-11

### Added

- **Native Antigravity 2.0 Plugin & Studio UI:** Zero-dependency contact-style workspace with Light, Dark, and System themes, pinned tiles, collapsible sections, Quick Search (`⌘K`), and full-pane previews for Markdown, code, CSV/TSV, JSON, images/SVGs, live responsive HTML mockups, PDFs, audio, and video.
- **Teammate Roster & Group Rooms:** 9 ready-made Bot templates (including **Atlas** and **Dr Eggbot**), conversational config with Config Receipts + 1-click Undo, and 2–6 Bot Group Rooms with `Everyone`, `Best match`, `Lead only`, and `@Mentions` modes plus directional handoff pills.
- **Bot Computers:** Dedicated Chrome CDP browser (`bot_browser`) with SSRF protection and interactive **Sign-in / Payment Takeover** cards, OS-sandboxed shell (`sandbox-exec` on macOS, `bwrap` on Linux, restricted shell on Windows), Private/Shared Drives, and up to 20 per-Bot mounted host folders (`RO`/`RW`).
- **Auto-Review Safety & Connectors:** `PreToolUse` approval gates, permanent `"Never do"` rules, 1-click Question Cards, and zero-secret Antigravity OAuth CLI & MCP connector discovery.
- **Three-Tier Memory, `/skills` & Routines:** Private, Section, and Workspace memory with BM25 recall, secret scrubbing, and Dream consolidation; reusable `SKILL.md` library; natural-language schedules, read-only monitors, and Bearer-authenticated webhooks.
- **Team Playbooks & Hardened LAN Access:** Portable `.md` team export/import (stripping private chats, memories, and webhook keys) and an optional token/TLS-protected LAN listener with persistent HttpOnly session cookies.
