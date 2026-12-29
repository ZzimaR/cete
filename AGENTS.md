# AGENTS.md

Guide for AI coding agents working in the Cete workspace.

## Project Overview

Cete Desktop and the Cordis-based DSH plugin (`dsh-cete`) share a multi-agent workbench with these features.
- **1:1 Agent DMs** and **multi-agent Group Chats (`room`)** with shared workspace directories and group notes.
- **Collaboration modes**: `coordinator` (lead delegates & summarizes), `relay` (`@mention` handoffs), `roundtable` (multi-turn with `[PASS]`), and `once`, plus private teammate consultation (`cete_dm`) and async task delegation with a persistent Inbox.
- **Unified context, memory & skills**: 3-tier SQLite FTS5 memory (`user`, `bot`, `room`), structured skills (`always` / `auto` / `manual` + `SKILL.md` import/export), long-context compaction, and scheduled tasks (interval / 5-field cron).

Develop with Node.js 24 and pnpm `>=11`. The plugin supports Node.js `>=22`. Only the plugin targets DeepSeek Harness `>=0.2.2-rc.5 <0.3.0 || >=0.3.0-rc.2 <0.4.0`.

## Repository Layout

```text
packages/
  core/src/              # Runtime shared by the DSH plugin and standalone Desktop
    host.ts              # Shared entry point for Desktop and the plugin
    engine.ts            # Service lifetimes and foreground runs
    collaboration/       # DM/room runs, speaker routing, tool access, schemas and live consultations
    routes/              # Domain handlers, composed once in routes.ts
    store.ts             # Session catalog, cross-domain writes and managed workspaces
    storage/             # Roster, projects, directory grants and attachments
    persistence.ts       # Atomic file writes and cross-host locking
    tools.ts             # Host tools (cete_status, cete_bot_*, cete_ask*, cete_attachment_*)
    agent-tools.ts       # Scoped tools mounted inside agent turns
    custom-model.ts      # OpenAI-compatible streaming and credential scoping
    schedules.ts         # Cron/interval scheduling with cross-host claims
    runtime/             # Model streams, cancellation, agent loop and tool execution
    tools/               # Tool schemas, validation and per-turn registry
    turns/               # Shared chat and agent turns bound through host services
    execution/           # Run queue, directory locks, file writes, text edit rules and change history
    messages/            # Outgoing queue and replay
    sessions/            # Message history for each work session
    context/             # Context builder and token budgets
    memory/              # SQLite FTS5 memory: scoped reads, sources, agreements and extraction
    skills/              # Skill resolution, drafting and SKILL.md import/export
    tasks/               # Async tasks: runs, background execution, delivery checks and Inbox
    studios/             # Research and data studios (API only, in development)
  workbench/src/         # Shared React workbench
    index.ts             # React entry for host adapters
    app/                 # WorkbenchPanel, page navigation and layout
    features/            # Conversation, agents, sessions, settings, teams and other domains
    components/          # UI controls, avatars, diagram and Markdown rendering
    preferences/         # Persisted choices, defaults and parsing
    api/                 # Typed clients matching core routes by domain
    themes/              # Palettes, colors shared by every theme, and their registry
    styles/              # CSS modules in cascade order
    i18n/                # Locale bridge and English strings
  contracts/src/         # Shared types, general settings, protocol, session catalog, avatars and Butler prompts
  dsh-plugin/            # Published dsh-cete package
    src/index.ts         # Cordis plugin entry and public exports
    src/client.tsx       # DSH workbench, config and tool card slot registration
    src/adapter.ts       # DSH host adapter
    src/config.ts        # Schemastery plugin configuration
    src/guide.ts         # Runtime skill registered with ctx.skills
    locale/              # Plugin i18n JSON (zh.json, en.json)
    lib/                 # Built host ESM, declarations and browser CJS
apps/desktop/           # Standalone Electron host, build and tests
  src/extensions/        # Opt-in MCP stdio, browser and Windows accessibility adapters
  src/runtime/           # Desktop model providers, file and search tools, and workspace policy
  src/main/              # Electron main process and isolated document reader
  src/worker/            # Host service composition and IPC
  EXTENSIONS.md          # Profile configuration and trust boundaries
test/                   # Node tests and Playwright (test/browser/)
evals/                  # Live DeepSeek API evaluations (see evals/README.md)
CHANGELOG.md            # Bilingual release notes
docs/guide{,.en}.md     # Chinese and English user guides
docs/{memory,delivery,workspace}{,.en}.md  # Details linked from the guides
docs/screenshots/       # README demos and DSH Market assets
```

The root `package.json` defines the private pnpm workspace. The manifest for the published `dsh-cete` package lives in `packages/dsh-plugin/package.json`. Its `cordis.patch.yml` mounts the plugin as `cete`, and `tsdown.config.ts` builds both bundles. The repository root keeps `icon.svg` and `screenshots.json` for the DSH Market.

## Commands & Verification

```bash
pnpm install --frozen-lockfile
pnpm run verify          # package boundaries, typecheck, plugin build and tests
pnpm run verify:all      # also typecheck, build and test Desktop before committing
pnpm run typecheck       # tsc --noEmit
pnpm run build           # Build the host and client into packages/dsh-plugin/lib/
pnpm run test            # node --experimental-strip-types --test test/*.test.mjs test/*.test.ts
pnpm run plugin:pack     # Write dsh-cete-<version>.tgz at the workspace root
```

Several tests import `packages/dsh-plugin/lib/index.js` or `packages/dsh-plugin/lib/client.js`. Run `pnpm run build` before `pnpm run test` after editing workspace packages, or run `pnpm run verify` to build and test together.

Additional suites:
- **Browser tests**: `CETE_WEB_URL="..." pnpm run test:browser` (and `test:browser:live` with a live model). Requires Playwright Chromium (`pnpm exec playwright install chromium`) and a disposable DSH Web host.
- **Butler wizard**: `CETE_WEB_URL="..." node test/browser/wizard.mjs` against the same disposable host.
- **Standalone Desktop**: Run `pnpm run desktop:check`, `pnpm run desktop:build` and `pnpm run desktop:test` from the workspace root.
- **Live model evals**: `DEEPSEEK_API_KEY=... pnpm eval:smoke` or `pnpm eval:full` (hits DeepSeek API, incurs cost; outputs to gitignored `evals/reports/`).

## Architecture & Invariants

Use the code map in [CONTRIBUTING.en.md](CONTRIBUTING.en.md). Import workspace packages through explicit exports. Keep features independent of `app/` and keep shared components free of feature imports.

1. **Dual-bundle externals (`packages/dsh-plugin/tsdown.config.ts`)**:
   - Host keeps `@deepseek-ai/*` and `node:*` external.
   - Client keeps `react`, `react/jsx-runtime`, `react-dom`, `zod`, and `@deepseek-ai/*` (including Cordis) external, and wraps output in `window.__ModuleLoader__.load({ id: "dsh-cete", ... })`.
2. **Packaging contract**:
   - `.github/workflows/release.yml` checks the release tag against the plugin manifest version and checks the packed `package.json`, `cordis.patch.yml`, `lib/index.js`, `lib/client.js`, `icon.svg`, and `LICENSE`. GitHub Releases and npm use the same archive.
   - Keep `docs/screenshots/market-icon.png` path stable (external DSH Market entries reference it via raw GitHub URL).
3. **Security & isolation**:
   - **Workspace paths**: Always validate via `normalizeAndValidateCwd`; never delete external user directories when cleaning up bots/rooms (only managed workspaces under Cete's data dir).
   - **Secrets**: Redact secrets (`redactSecrets` / `containsSecretPattern`) before sending text to background memory/skill extraction models.
   - **Custom model credentials**: API keys and `CETE_MODEL_ENV_BINDINGS` are strictly scoped to the configured endpoint URL, and custom requests reject redirects.
   - **Memory scoping**: Enforce strict isolation across `user`, `bot`, and `room` scopes; respect `useRoleMemory` and `memoryWritePolicy`.
   - **Desktop extensions**: Keep configuration in the desktop profile outside agent workspaces. Require explicit role grants, current permissions and one approval per operation. Test with `pnpm run desktop:test:extensions` after Windows packaging.
4. **Concurrency & lifecycle**:
   - Same-target concurrent `ask` requests are rejected (`409`); distinct targets run concurrently.
   - Schedules only start after DSH execution services (`agentLoop`, `agentPresets`, `llm`) are injected (`packages/dsh-plugin/src/index.ts`), and must release active claims on `runtime.dispose()`.
5. **Shared interface parts**: each one has a single implementation, and `test/ui-parts.test.ts` fails when a second appears.
   - Windows use `Dialog.tsx`, panels beside a button use `Popover.tsx`, and menus use `Menu.tsx`. Dropdowns are native selects (`CeteSelect` in `ui.tsx` adds a picture or second line).
   - Errors, warnings and confirmations use `Notice.tsx`. Only its icon carries the color, and buttons go into `actions`.
   - Tabs and short choices use `Tabs.tsx`, empty pages use `Empty` in `ui.tsx`, and relative times use `relativeTime` in `components/ui/time.ts`.
   - Each theme defines its name and colors in a single file in `packages/workbench/src/themes/` and is listed in that directory's `index.ts`. Colors with a meaning (warning, success, code) start in `shared.ts`. Style sheets use the variables, and `test/palette.test.ts` fails on a hard-coded hue.
   - General settings are defined once in `packages/contracts/src/settings.ts`. The plugin form, validation, Desktop saving and input limits follow from it.
6. **Conventions**:
   - Keep code identifiers, comments, and commit messages in **English**.
   - Keep user-facing UI source strings in **Simplified Chinese** and add the English in `packages/workbench/src/i18n/en-*.ts`. The workbench follows DSH's language. `README.md` is the English homepage. Keep `README.zh-CN.md` in sync and link both languages at the top. Keep the guide to everyday steps. Put details in the topic pages and developer notes in `CONTRIBUTING`, in both languages.
   - Write release notes, entries in `CHANGELOG.md`, and user-facing release announcements in **Simplified Chinese and English**. Give both languages the same coverage of changes, compatibility, upgrade steps, and known issues. Keep version numbers and links consistent.
   - GitHub generates the release changelog from PR titles. Use a concise bilingual PR title and provide Chinese and English summaries in the description. When publishing, review the generated notes and add a bilingual summary if the PR list alone does not explain the changes in both languages.
