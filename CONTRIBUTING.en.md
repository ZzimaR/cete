# Developing Cete

[简体中文](CONTRIBUTING.md) · [Desktop setup](apps/desktop/README.md) · [Extensions and permissions](apps/desktop/EXTENSIONS.md)

Develop with Node.js 24 and pnpm 11 or later. The plugin supports Node.js 22 and up, and CI runs both versions.

Run these commands at the repository root. Install the whole workspace at once, because installing a single package leaves local modules missing.

```sh
pnpm install --frozen-lockfile
pnpm run desktop:dev
```

## Repository layout

| Folder | Contents |
| --- | --- |
| `packages/contracts` | Shared types, settings, request definitions and built-in agents |
| `packages/core` | Runtime shared by Desktop and the plugin |
| `packages/workbench` | React interface shared by both |
| `packages/dsh-plugin` | The published `dsh-cete` package |
| `apps/desktop` | Electron app, with its own build and tests |
| `test` | Unit tests, with browser tests in `browser/` and slow tests in `long/` |
| `evals` | Paid evaluations with a live model |
| `docs` | User guides, topic pages and screenshots |

The root `package.json` is private and only holds the workspace commands. The published manifest is `packages/dsh-plugin/package.json`. The DSH Market reads `icon.svg` and `screenshots.json` at the root.

## Where to start

| Change | Entry point |
| --- | --- |
| Windows, tray, IPC or computer control | [Desktop](apps/desktop/src) under `main/`, `preload/`, `worker/` and `extensions/` |
| DSH injection, tool cards or plugin builds | [dsh-plugin](packages/dsh-plugin) under `src/adapter.ts`, `src/ToolCard.tsx` and `tsdown.config.ts` |
| Messages, sessions, teams, agents, tasks, memory or skills | [Workbench map](packages/workbench/README.md) and [features](packages/workbench/src/features) |
| Shared data, request types, permissions or providers | [Contracts](packages/contracts/src) |
| Room orchestration, background delivery, storage or authorization | [Core map](packages/core/README.md) |

Both hosts use the same React interface and runtime through `@cete/workbench` and `@cete/core/host`. The UI and runtime communicate through [shared contracts](packages/contracts/src). Host adapters own Electron and DSH integrations. Use explicit package exports across package boundaries and relative paths internally. Adding an internal file requires no new package export.

## How a message flows

Cete assembles context for each speaker. Memory brings in relevant information, skills supply reusable instructions, and Agent mode connects to DSH tools.

```mermaid
flowchart TD
    Entry["Cete Workbench<br/>Direct messages · Rooms · Tasks"]
    Routing["Collaboration<br/>Speaker selection · Handoffs · Private consultation"]
    Memory["Memory recall<br/>User · Role · Room"]
    Standing["Standing context<br/>Agent instructions · Room notes"]
    Skills["Skill selection<br/>Always enabled · Smart match · Manual invocation"]
    Context["Per-turn context"]
    Run["Chat or Agent execution"]
    Tools["DSH tools<br/>Workspace files · Commands · Approvals"]
    Replies["Conversation reply<br/>Loaded memories and skills"]
    Inbox["Background task result<br/>Task Center · Inbox"]
    Entry --> Routing --> Context
    Memory --> Context
    Standing --> Context
    Skills --> Context
    Context --> Run
    Run --> Replies
    Run -->|"Agent mode"| Tools
    Run -->|"Background task"| Inbox
```

The workbench calls the host-side Runtime through `/api/cete/*` and receives run events over SSE. Direct messages, rooms and scheduled runs share one context builder. SQLite FTS5 retrieves structured memory by scope. The task service manages background delegation, and the scheduler manages recurring runs.

## Common changes

- **Add a palette** by creating one file in [themes](packages/workbench/src/themes) and registering it in the adjacent `index.ts`. Settings, content, diagrams and tray share this list. Warning, success and code colors live in [shared.ts](packages/workbench/src/themes/shared.ts), and a theme may replace any of them. Style sheets use the variables, and a test fails on a hard-coded color. Update the Desktop [initial HTML](apps/desktop/src/renderer/index.html) only when changing the default palette’s first-paint background or foreground.
- **Add a choice to an existing preference** such as [recentSessionLimits](packages/workbench/src/preferences/workbenchPreferences.ts). Settings, the sidebar and stored-value validation use that same list. For a new settings section, put the title, search terms and renderer in [settingsSections](packages/workbench/src/features/settings/ConfigPage.tsx).
- **Add a general setting** by writing its default and its limits or choices in [settings.ts](packages/contracts/src/settings.ts), its description in the [plugin configuration](packages/dsh-plugin/src/config.ts) and its control in [AgentOptions](packages/workbench/src/features/settings/AgentOptions.tsx). Types, validation and saving on Desktop follow from that definition.
- **Add an API** by naming its path in [route.ts](packages/contracts/src/route.ts) and defining any request type in [requests.ts](packages/contracts/src/requests.ts). Implement the matching [server](packages/core/src/routes) and [client](packages/workbench/src/api) modules. Validate inputs, authority and session scope on the server. Routes in an existing domain need no per-host registration. Wire up both composition points when creating a new domain.
- **Add providers or tools**. Start with [providers.ts](packages/contracts/src/providers.ts) for compatible providers. See [reasoning.ts](packages/contracts/src/reasoning.ts) for model capabilities. Keep credentials in the host. See the [Core map](packages/core/README.md) for collaboration tools and [Desktop extensions](apps/desktop/EXTENSIONS.md) for external MCP tools.

## Debug the DSH plugin

Build first, then link the plugin into a separate DSH Web environment. Rebuild and restart DSH after each change.

```bash
pnpm run build
dsh plugin --profile web add "link:$(pwd)/packages/dsh-plugin"
dsh web
```

Browser tests need a disposable environment, never your everyday data. Install Chromium once, then use the local address DSH prints when it starts.

```bash
pnpm exec playwright install chromium
CETE_WEB_URL="..." pnpm run test:browser
CETE_WEB_URL="..." node test/browser/wizard.mjs
```

The [live model evaluations](evals/README.md) make paid API calls and are not part of `pnpm run verify`.

## Topic documents

| Topic | Document |
| --- | --- |
| How sessions are stored and locked | [Session storage](docs/session-storage.md) (English) |
| Design, limits and test records of Atlas quote memory | [Atlas Value](docs/atlas-value.md) (Chinese) |
| Team goal API, in development, no entry in the interface yet | [Goal](docs/goals.md) (Chinese) |
| Research and data studio API, in development, no entry in the interface yet | [Studio](docs/studios.md) (Chinese) |
| Check task results with your own program | [Host integration](docs/delivery.en.md#host-integration) |

## Before opening a PR

Run `pnpm run verify:all` for boundaries, type checks, builds and tests for both targets. Run `pnpm run test:long` after changes to recovery, heartbeats or expiry. Plugin tests load the built artifacts, so build first when running them separately. See [AGENTS.md](AGENTS.md#checks) and the [Desktop guide](apps/desktop/README.md) for browser and Windows fixtures.

Write interface copy in Simplified Chinese and place English translations in the appropriate [i18n](packages/workbench/src/i18n) dictionary. Write prompts, tool descriptions and tool results in English. [AGENTS.md](AGENTS.md#standards) lists the full standards.

Use a short title like `feat(sessions): export chats / 导出会话`. Start with a [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) type (`feat`, `fix`, `refactor`, `test`, `docs`, `ci` or `chore`) and a focused scope. Summarize behavior, compatibility and verification in English then Chinese. List skipped checks and include screenshots for UI changes. You can omit design inspiration lists. Keep required credits and license notices. Keep credentials, personal profiles and generated test workspaces out of commits.
