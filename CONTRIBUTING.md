# Contributing to GravityBot

Thank you for contributing to **GravityBot**! Contributions of bug fixes, sandbox hardening, documentation, tests, and shareable Team Playbooks are always welcome.

## Prerequisites

- **Node.js `>= 22.4.0`** (`node -v`)
- **[Antigravity 2.0 Desktop App](https://antigravity.google/product/antigravity-2/)** (for live in-app Studio testing)
- Optional: `npm` (only needed to run `eslint` and `prettier` devDependencies — GravityBot itself has **zero runtime dependencies**)

## Local Development Setup

Clone the repository and link it directly into Antigravity's plugins directory so edits take effect immediately without reinstalling:

```bash
git clone https://github.com/sadlil/gravitybot.git
cd gravitybot
node bin/gravitybot.mjs install --link
```

Check your installation status and resolved `PLUGIN_DATA` paths anytime:

```bash
node bin/gravitybot.mjs status
```

## Running Tests, Lint & Format Checks

The test suite runs directly with Node's built-in test runner (`node --test`) and requires **no `node_modules` installation**:

```bash
# Run all unit, sandbox, browser CDP, and Studio E2E tests
npm test
```

If you install devDependencies (`npm ci`) for linting and formatting:

```bash
npm run lint          # ESLint checks across .mjs and Studio .js files
npm run format:check  # Prettier formatting check
npm run format        # Auto-format JS/MJS files
npm run validate      # Strict Antigravity plugin validation (requires `agy` CLI)
```

## Architectural Principles

Please keep these core constraints in mind when opening a PR:

1. **Zero external runtime dependencies:** Never add `dependencies` to [package.json](package.json). All runtime code in `src/`, `bin/`, `hooks/`, `mcp/`, and `sidecars/` uses built-in Node.js APIs only.
2. **No frontend build step:** Studio UI files in `sidecars/studio/public/` are served directly as semantic HTML, modern CSS, and vanilla JS (`Google Sans` + `Fira Code`).
3. **Security first:** Never weaken OS sandbox boundaries (`src/computer/shell_sandbox.mjs`), SSRF protections (`src/computer/browser_engine.mjs`), Auto-Review gates (`src/approvals/policy.mjs`), or LAN listener restrictions (`src/studio/`).
4. **Tests required:** Every bug fix or feature change should include or update tests under `test/*.test.mjs`.
5. **Preserve user data:** Persistent user data lives in `${PLUGIN_DATA}`; plugin runtime changes must keep schema migrations backward-compatible.

## Commit & PR Guidelines

- Follow **Conventional Commits** (`feat:`, `fix:`, `docs:`, `test:`, `security:`, `chore:`, `ci:`).
- Keep PRs focused and small.
- Confirm `npm test`, `npm run lint`, and `npm run format:check` pass before requesting review.
- Never include secrets, tokens, or personal `PLUGIN_DATA` files in commits.

## Sharing Team Playbooks

Want to share a useful multi-Bot setup (`.md` Team Playbook exported from **Settings → Advanced → Share or import team (.md)**)? Open a **Team Playbook** issue or start a **Show & Tell** thread in [GitHub Discussions](https://github.com/sadlil/gravitybot/discussions)!
