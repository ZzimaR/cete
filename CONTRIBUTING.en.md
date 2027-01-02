# Developing Cete

[简体中文](CONTRIBUTING.md) · [Desktop setup](apps/desktop/README.md) · [Extensions and permissions](apps/desktop/EXTENSIONS.md)

Develop with Node.js 24 and pnpm 11 or later.

Run these commands at the repository root. Install the whole workspace at once, because installing a single package leaves local modules missing.

```sh
git submodule update --init apps/desktop/official
pnpm install --frozen-lockfile
pnpm run desktop:dev
```

## Desktop plugins

The Git submodule at `apps/desktop/official` pins [cete-plugins](https://github.com/ZzimaR/cete-plugins). After switching branches, update the checkout with the command above. Submit template and adapter changes to that repository. After changing manifests, run `pnpm run market:build` and `pnpm run market:check` in the plugin repository. Its main branch serves the official catalog.

The submodule provides integration fixtures only. A desktop build includes the publisher public key and generic runtime. It does not include an index, plan backend or view. On Marketplace refresh, Cete checks the signed release list. On Install, it downloads the selected content hash and verifies the size and SHA-256 before bounded decompression. Every restart rechecks the stored signature and payload offline. Keep signing keys out of the checkout. See the [SDK and release guide](https://github.com/ZzimaR/cete-plugins/tree/main/plans).

Browser views get an opaque sandbox and a private channel for display data. UI-only packages cannot include Node modules. A native backend is reviewed publisher code with local program privileges. Each runs in a dedicated Node worker. Worker isolation limits accidental sharing and does not contain malicious native code. Never accept native releases from custom sources or local folders.

## Repository layout

| Folder | Contents |
| --- | --- |
| `packages/contracts` | Shared types, settings, request definitions and built-in agents |
| `packages/core` | Runtime: agents, rooms, tasks, memory and storage |
| `packages/workbench` | React interface |
| `apps/desktop` | Electron app, with its own build and tests. Interface tests are in `test/ui/` |
| `test` | Unit tests for the packages, with slow tests in `long/` |
| `evals` | Paid evaluations with a live model |
| `docs` | User guides, topic pages and screenshots |

The root `package.json` is private and only holds the workspace commands.

The DeepSeek Harness (DSH) plugin lives on the [`dsh-plugin` branch](https://github.com/ZzimaR/cete/tree/dsh-plugin), with its own copy of the packages, tests and release workflow. Its changes and `v*` tags go to that branch. The DSH Market reads `icon.svg` and `screenshots.json` at the root of `main`, so both files stay here.

The Windows beta workflow uses the version in `apps/desktop/package.json`. After the version change is merged into `main`, push a tag such as `desktop-v0.1.0-beta.1` for that commit. GitHub Actions builds and tests the installer and attaches it to a draft pre-release. Review the draft and the exact installer before publishing. Running the workflow manually only builds and tests an installer.

## Where to start

| Change | Entry point |
| --- | --- |
| Windows, tray, IPC or computer control | [Desktop](apps/desktop/src) under `main/`, `preload/`, `worker/` and `extensions/` |
| Messages, sessions, teams, agents, tasks, memory or skills | [Workbench map](packages/workbench/README.md) and [features](packages/workbench/src/features) |
| Shared data, request types, permissions or providers | [Contracts](packages/contracts/src) |
| Room orchestration, background delivery, storage or authorization | [Core map](packages/core/README.md) |

Desktop uses the interface through `@cete/workbench` and the runtime through `@cete/core/host`. The UI and runtime communicate through [shared contracts](packages/contracts/src). Only `apps/desktop` touches Electron. Use explicit package exports across package boundaries and relative paths internally. Adding an internal file requires no new package export.

## How a message flows

Cete assembles context for each speaker. Memory brings in relevant information, skills supply reusable instructions, and Agent mode uses tools.

```mermaid
flowchart TD
    Entry["Cete Workbench<br/>Direct messages · Rooms · Tasks"]
    Routing["Collaboration<br/>Speaker selection · Handoffs · Private consultation"]
    Memory["Memory recall<br/>User · Role · Room"]
    Standing["Standing context<br/>Agent instructions · Room notes"]
    Skills["Skill selection<br/>Always enabled · Smart match · Manual invocation"]
    Context["Per-turn context"]
    Run["Chat or Agent execution"]
    Tools["Tools<br/>Workspace files · Commands · Approvals"]
    Replies["Conversation reply<br/>Loaded memories and skills"]
    Inbox["Background task result<br/>Task Center · Inbox"]
    Entry --> Routing --> Context
    Memory --> Context
    Standing --> Context
    Skills --> Context
    Context --> Run
    Run --> Replies
    Run -->|"Agent mode"| Tools
    Run -->|"Delegate"| Tasks["Background tasks<br/>Dependencies · Worker attempts"]
    Tasks -->|"Issue or decision"| Routing
    Tasks -->|"Optional"| Review["Independent review<br/>Draft and evidence"]
    Review -->|"Revision"| Tasks
    Review -->|"Accepted"| Delivery["Delivery receipt"]
    Tasks -->|"Without review"| Delivery
    Delivery --> Inbox
    Delivery -->|"Notify lead"| Routing
    Delivery -.->|"Eligible public review"| Memory
```

The workbench calls the Runtime in the worker process through `/api/cete/*` and receives run events over SSE. Direct messages, rooms and scheduled runs share one context builder. SQLite FTS5 retrieves structured memory by scope. The task service manages background delegation, and the scheduler manages recurring runs.

Room tasks and studio stages share an executor. A run records the lead, cancellation and pending notifications. The task records determine progress. Keep publication separate from execution so restarting the app can deliver a saved result without running a command again. The [runtime map](packages/core/README.md) links each decision, review, delivery and memory boundary.

## Common changes

- **Add a palette** by creating one file in [themes](packages/workbench/src/themes) and registering it in the adjacent `index.ts`. Settings, content, diagrams and tray share this list. Warning, success and code colors live in [shared.ts](packages/workbench/src/themes/shared.ts), and a theme may replace any of them. Style sheets use the variables, and a test fails on a hard-coded color. Update the Desktop [initial HTML](apps/desktop/src/renderer/index.html) only when changing the default palette’s first-paint background or foreground.
- **Add a choice to an existing preference** such as [recentSessionLimits](packages/workbench/src/preferences/workbenchPreferences.ts). Settings, the sidebar and stored-value validation use that same list. For a new settings section, put the title, search terms and renderer in [settingsSections](packages/workbench/src/features/settings/ConfigPage.tsx).
- **Add a general setting** by writing its default and its limits or choices in [settings.ts](packages/contracts/src/settings.ts) and its control in [AgentOptions](packages/workbench/src/features/settings/AgentOptions.tsx). Types, validation and saving follow from that definition.
- **Add an API** by naming its path in [route.ts](packages/contracts/src/route.ts) and defining any request type in [requests.ts](packages/contracts/src/requests.ts). Implement the matching [server](packages/core/src/routes) and [client](packages/workbench/src/api) modules. Validate inputs, authority and session scope on the server. Routes in an existing domain need no extra registration.
- **Add providers or tools**. Start with [providers.ts](packages/contracts/src/providers.ts) for compatible providers. See [reasoning.ts](packages/contracts/src/reasoning.ts) for model capabilities. Keep credentials in the host. See the [Core map](packages/core/README.md) for collaboration tools and [Desktop extensions](apps/desktop/EXTENSIONS.md) for external MCP tools.

## How the interface looks

[DESIGN.md](packages/workbench/DESIGN.md) covers buttons, sizes, spacing, states and wording. Read it before you change the interface.

## Test the interface

The interface tests open the built desktop app with a temporary profile and scripted replies. They need no key and never touch your own data. Run all of them, or name the ones you need after a build.

```sh
pnpm run desktop:test:ui
node apps/desktop/test/ui/run.mjs wizard memory
```

The [live model evaluations](evals/README.md) make paid API calls and are not part of `pnpm run verify`.

## Topic documents

| Topic | Document |
| --- | --- |
| How sessions are stored and locked | [Session storage](docs/session-storage.md) (English) |
| Cete Coda retrieval, permissions and rollback | [Implementation](docs/coda.md) · [Offline checks](evals/coda.md) |
| Team templates, guided research and data reports, internal API | [Studio](docs/studios.en.md) |
| Check task results with your own program | [Host integration](docs/delivery.en.md#host-integration) |

## Before opening a PR

Run `pnpm run verify` for boundaries, type checks, the build and tests, then `pnpm run desktop:test:ui` when the interface changed. Run `pnpm run test:long` after changes to recovery, heartbeats or expiry. [AGENTS.md](AGENTS.md#checks) lists the checks for each area, and the [Desktop guide](apps/desktop/README.md) covers the packaged tests.

Write workbench interface copy using English source keys (`t("...")`, with an optional `ctx::` prefix for homonyms), add Simplified Chinese translations in `packages/workbench/src/i18n/zh-*.ts`, and keep `test/i18n-coverage.test.ts` passing. Runtime, backend and persisted Chinese messages remain compatible through `en-host.ts` and `en-contracts.ts`. Write prompts, tool descriptions and tool results in English. [AGENTS.md](AGENTS.md#standards) lists the full standards.

Use a short title like `feat(sessions): export chats / 导出会话`. Start with a [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) type (`feat`, `fix`, `refactor`, `test`, `docs`, `ci` or `chore`) and a focused scope. Summarize behavior, compatibility and verification in English then Chinese. List skipped checks and include screenshots for UI changes. You can omit design inspiration lists. Keep required credits and license notices. Keep credentials, personal profiles and generated test workspaces out of commits.
