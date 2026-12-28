# AGENTS.md

Guide for AI coding agents working in `dsh-cete`, a native multi-agent workbench plugin for DeepSeek Harness (DSH).

## Project Overview

Cete is a Cordis-based DSH plugin (`dsh-cete`) that provides:
- **1:1 Agent DMs** and **multi-agent Group Chats (`room`)** with shared workspace directories and group notes.
- **Collaboration modes**: `coordinator` (lead delegates & summarizes), `relay` (`@mention` handoffs), `roundtable` (multi-turn with `[PASS]`), and `single_round`, plus private teammate consultation (`cete_dm`) and async task delegation with a persistent Inbox.
- **Unified context, memory & skills**: 3-tier SQLite FTS5 memory (`user`, `bot`, `room`), structured skills (`always` / `auto` / `manual` + `SKILL.md` import/export), long-context compaction, and scheduled tasks (interval / 5-field cron).

Target runtime: Node.js `>=22`, pnpm, DeepSeek Harness `>=0.2.2-rc.5 <0.3.0 || >=0.3.0-rc.2 <0.4.0`.

## Repository Layout

```text
src/
  host/                 # Node ESM plugin bundle -> lib/index.js (+ lib/index.d.ts)
    index.ts            # Cordis plugin entry (apply, inject=['tools']), public exports
    engine.ts           # CeteRuntime: DM/room orchestration, semantic router, streaming, compaction
    routes.ts           # Carrier-neutral /api/cete/* HTTP & SSE endpoints
    store.ts            # Persistent JSON/file state, attachments, workspaces ($DSH_HOME/cete)
    persistence.ts      # Atomic file writes & cross-host locking helpers
    tools.ts            # 8 DSH host tools (cete_status, cete_bot_*, cete_ask*, cete_attachment_*)
    agent-tools.ts      # Scoped tools mounted inside Agent turns (cete_dm, cete_handoff, memory/skill)
    config.ts           # Schemastery config schema & env resolution
    custom-model.ts     # OpenAI-compatible custom endpoint streaming & credential scoping
    schedules.ts        # Cron/interval scheduler with cross-host claim & missed-run coalescing
    guide.ts            # Runtime DSH skill definition registered on ctx.skills
    context/            # Unified turn context builder (builder.ts) & token budgets (budget.ts)
    memory/             # SQLite FTS5 memory service, CJK/trigram retrieval, background extraction
    skills/             # Skill resolution, draft generation, SKILL.md import/export
    tasks/              # Async tasks, progress redaction, delivery checks, reviews & persistent Inbox
  client/               # Browser CJS bundle -> lib/client.js (wrapped for window.__ModuleLoader__)
    index.tsx           # Client plugin entry: registers DSH UI slots (Workbench, Config, ToolCard)
    WorkbenchPanel.tsx  # Main workbench layout & state orchestration
    ProjectDrawer.tsx   # Group panel: group notes, workspace files, members
    BotEditorModal.tsx  # Tabbed agent/group editor
    TasksInboxPanel.tsx # Async task status & inbox panel
    useRunStream.ts     # SSE run streaming client
    api.ts              # Typed client for /api/cete/*
    memory/             # MemoryCenter, inline MemorySuggestion cards, SaveMemoryModal
    skills/             # SkillCenter, SaveSkillModal
  shared/               # Shared types, avatars, themes/, butler prompts, starter templates
test/                   # Node built-in test runner (*.test.mjs, *.test.ts) & Playwright (test/browser/)
evals/                  # Live DeepSeek API evaluation harness (see evals/README.md; reports gitignored)
locale/                 # Plugin i18n JSON (zh.json, en.json)
CHANGELOG.md            # Bilingual release notes
docs/guide{,.en}.md     # Chinese and English user guides
docs/screenshots/       # Demo GIFs/PNGs and market-icon.png (referenced by README & DSH Market)
```

Root contract files (do not move without updating packaging & CI):
- `package.json`: plugin manifest (`icon`, `exports`, `files`, `dsh.bundle`, `dsh.client`).
- `cordis.patch.yml`: DSH bundle patch mounting `dsh-cete` as `cete`.
- `icon.svg`: root plugin icon exported as `./icon` and verified by `.github/workflows/release.yml`.
- `screenshots.json`: screenshot manifest for DSH plugin market indexing.
- `tsdown.config.ts`: dual-target bundler config (host ESM + client CJS wrapped in `window.__ModuleLoader__.load`).

## Commands & Verification

```bash
pnpm install --frozen-lockfile
pnpm run verify          # typecheck + build + unit/integration tests (run before committing)
pnpm run typecheck       # tsc --noEmit
pnpm run build           # tsdown -> lib/index.js, lib/index.d.ts, lib/client.js
pnpm run test            # node --experimental-strip-types --test test/*.test.mjs test/*.test.ts
```

Important: Several tests import the built artifacts (`lib/index.js`, `lib/client.js`). Always run `pnpm run build` (or `pnpm run verify`) after editing `src/` before running `pnpm run test`.

Additional suites:
- **Browser tests**: `CETE_WEB_URL="..." pnpm run test:browser` (and `test:browser:live` with a live model). Requires Playwright Chromium (`pnpm exec playwright install chromium`) and a disposable DSH Web host.
- **Butler wizard**: `CETE_WEB_URL="..." node test/browser/wizard.mjs` against the same disposable host.
- **Live model evals**: `DEEPSEEK_API_KEY=... pnpm eval:smoke` or `pnpm eval:full` (hits DeepSeek API, incurs cost; outputs to gitignored `evals/reports/`).

## Architecture & Invariants

1. **Dual-bundle externals (`tsdown.config.ts`)**:
   - Host keeps `@deepseek-ai/*` and `node:*` external.
   - Client keeps `react`, `react/jsx-runtime`, `react-dom`, `zod`, and `@deepseek-ai/*` external, and wraps output in `window.__ModuleLoader__.load({ id: "dsh-cete", ... })`. Never bundle React or Cordis into `lib/client.js`.
2. **Packaging contract**:
   - `.github/workflows/release.yml` packs the tarball and asserts `package.json`, `cordis.patch.yml`, `lib/index.js`, `lib/client.js`, `icon.svg`, and `LICENSE` exist inside `dsh-cete.tgz`.
   - Keep `docs/screenshots/market-icon.png` path stable (external DSH Market entries reference it via raw GitHub URL).
3. **Security & isolation**:
   - **Workspace paths**: Always validate via `normalizeAndValidateCwd`; never delete external user directories when cleaning up bots/rooms (only managed workspaces under Cete's data dir).
   - **Secrets**: Redact secrets (`redactSecrets` / `containsSecretPattern`) before sending text to background memory/skill extraction models.
   - **Custom model credentials**: API keys and `CETE_MODEL_ENV_BINDINGS` are strictly scoped to the configured endpoint URL, and custom requests reject redirects.
   - **Memory scoping**: Enforce strict isolation across `user`, `bot`, and `room` scopes; respect `useRoleMemory` and `memoryWritePolicy`.
4. **Concurrency & lifecycle**:
   - Same-target concurrent `ask` requests are rejected (`409`); distinct targets run concurrently.
   - Schedules only start after DSH execution services (`agentLoop`, `agentPresets`, `llm`) are injected (`src/host/index.ts`), and must release active claims on `runtime.dispose()`.
5. **Shared interface parts**: each one has a single implementation, and `test/ui-parts.test.ts` fails when a second appears.
   - Windows use `Dialog.tsx`, panels beside a button use `Popover.tsx`, and menus use `Menu.tsx`. Dropdowns are native selects (`CeteSelect` in `ui.tsx` adds a picture or second line).
   - Tabs and short choices use `Tabs.tsx`, empty pages use `Empty` in `ui.tsx`, and relative times use `relativeTime` in `workbench/display.tsx`.
   - A theme is one file in `src/shared/themes/`, listed in its `index.ts`. Never write a theme's name or colors anywhere else.
6. **Conventions**:
   - Keep code identifiers, comments, and commit messages in **English**.
   - Keep user-facing UI source strings in **Simplified Chinese** and add the English in `src/client/en-strings.ts`. The workbench follows DSH's language. `README.md` is Simplified Chinese and `README.en.md` is English.
   - Write release notes, entries in `CHANGELOG.md`, and user-facing release announcements in **Simplified Chinese and English**. Give both languages the same coverage of changes, compatibility, upgrade steps, and known issues. Keep version numbers and links consistent.
   - GitHub generates the release changelog from PR titles. Use a concise bilingual PR title and provide Chinese and English summaries in the description. When publishing, review the generated notes and add a bilingual summary if the PR list alone does not explain the changes in both languages.
