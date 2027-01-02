# AGENTS.md

Rules for AI coding agents working in this repository. [CONTRIBUTING.en.md](CONTRIBUTING.en.md) explains where code lives and how to make common changes.

## What Cete is

Cete is a desktop app where people work with several AI agents, one to one or in group chats, on real folders.

**Desktop only.** The DeepSeek Harness (DSH) plugin `dsh-cete` lives on the `dsh-plugin` branch with its own copy of the code, tests and release workflow, and is released on its own. Do not add DSH code or tests here, and do not merge the two branches. Data saved by older versions, including DSH values such as `modelConfig.source: 'dsh'`, must keep loading.

## Standards

### Language

| Text | Language |
| --- | --- |
| Code, comments, commit messages | English |
| Everything only the model reads: system prompts, tool names and descriptions, tool results, context labels | English |
| Interface text and errors a person sees | Complete English source keys with `t()` in the workbench or `tFor(language, ...)` in native desktop surfaces. Add Simplified Chinese in `packages/workbench/src/i18n/zh-*.ts`. Use named placeholders and a `ctx::` prefix only for homonyms. |
| Rules that recognize what a user typed | Every language they support. Keep the Chinese patterns |
| Built-in agents, team templates and starter messages | Chinese and English side by side in `packages/contracts/src`. The interface language picks one |
| Changelog, guides, PR titles and summaries | Chinese and English with the same coverage |

- **Agents reply in the language of the user's request.** The rule is `REPLY_LANGUAGE` and is already part of every turn, so do not restate it in other prompts. A prompt whose output is shown or stored, such as a summary, review plan or memory, says to write it in the language of the conversation or task.
- **The interface follows the system language** until the user picks one in settings. Use `languageOf` to turn a system tag into a language.
- Use the selected interface locale for dates, times and numbers. See [Localization](docs/localization.md) for terminology, catalogs and how to add a language. Extend `test/i18n-coverage.test.ts` when you add a translation entry point. Verify language switching and layout in the isolated desktop app.
- Translate a host template at display time and keep its parameters opaque. Keep `en-host.ts` and `en-contracts.ts` compatible with historical host and built-in values. Store status and reasons in structured fields.
- Display built-in agent/room names, descriptions and avatar letters through `displayRosterName`, `displayBotDescription`, `displayBotName` and `t()` instead of rendering raw stored fields. Keep raw names only where backend routing expects them (such as `@mention` insertion).
- When a label or marker in a prompt changes, code that reads it back must still accept the old one, because it is saved in existing chats.

### Code

- **Keep collaboration decisions separate from execution.** The lead chooses contributors and resolves disagreements. The runtime enforces permissions, task ownership, evidence, leases and publication. Keep room work and studio stages on the shared executor. Use explicit controls for task mutations. Never infer cancellation, approval or acceptance from conversational phrases or rendered messages.
- **Treat task notices as data.** Use `notice()` for new room receipts and translate only the host's template. Keep user and model text opaque. Read task identity, review status and decision reasons from fields. Cover privacy, recovery and delivery across sessions when changing those fields.
- **One rule, one place.** Before adding a constant, parser, prompt or control, look for the existing one and extend it. When you replace something, remove the old version in the same change.
- **Split by responsibility, not by length.** Keep things that change together in one file. Move code out when it does a different job, and never only to make a file shorter.
- **Respect package boundaries.** Import other packages through their explicit exports. Features do not import from `app/`, and shared components do not import from features. Electron imports stay in `apps/desktop`.
- **Learn from other projects without copying them.** Study public behavior and protocols. Write original code in Cete’s style. Do not paste, port or adapt another project's implementation. Check licenses before using assets and preserve required notices. `apps/desktop/licenses.mjs` collects the notices the app ships, and the build fails when a bundled package has no license text. Add a missing one under `apps/desktop/licenses`.

### Interface

Read [DESIGN.md](packages/workbench/DESIGN.md) before you add or change something a person sees. In short:

- Leave out any element that does not help the user.
- Each shared part has one implementation: windows, menus, notices, tabs, buttons and the side panel. Use it, or extend it.
- Colors, font sizes and corners come from the shared scale. General settings are defined once in `packages/contracts/src/settings.ts`.
- Desktop modals and popovers must opt out of `-webkit-app-region: drag` and stay clear of native title-bar buttons (`titleBarOverlay` on Windows/Linux).
- `test/ui-parts.test.ts`, `test/style-scale.test.ts` and `test/palette.test.ts` check this.

## Safety rules

Never weaken these, and add a test when you touch one.

- **Folders.** Validate every path with `normalizeAndValidateCwd`. Never delete a folder the user chose. Cleanup only removes managed workspaces under Cete's data directory.
- **Secrets.** Run `redactSecrets` or `containsSecretPattern` before text goes to a background model. API keys and `CETE_MODEL_ENV_BINDINGS` belong to one endpoint URL, and custom requests reject redirects.
- **Memory.** Keep `user`, `bot` and `room` memories apart, and respect `useRoleMemory` and `memoryWritePolicy`.
- **Desktop extensions.** Their settings stay in the desktop profile, outside agent workspaces. They need an explicit role grant, current permissions and one approval per operation.
- **Commands, web and subagents (Desktop).** Shell commands run without a sandbox. A command may skip the prompt only when `inspection.ts` recognizes every part of it as looking at the workspace. It is then answered by the file tools and the isolated Git runner, never by the user's shell. Never trust a command prefix to establish read-only access. A repository that names its own filter or signature program has to ask. Agents without a saved choice follow the default permission, which is Auto and can be set to always ask, never to full access. Read-only and plan mode forbid writes and commands. Auto allows permitted file writes and web access but still asks about all other commands. Only explicitly confirmed full access may skip command prompts. A remembered command approval is limited to the same agent, session, directory and shell and covers only what `rememberFor` names: a kind from the list in `command-grants.ts`, or else the exact command. Deleting, publishing, rewriting Git history and inline code are never remembered. Always enforce file-tool roots, protected files, denied tools and per-operation approval for roster changes and extensions. Web tools refuse local addresses on the connection itself. A subagent never gets more than the agent that started it.
- **Terminal and pages (Desktop).** The terminal and browser in the side panel belong to the user. No agent, tool, prompt or export reads or controls them. Pages are untrusted: they open only `http` and `https`, keep their own storage, get no device permissions and never reach the preload bridge. `main/pages.ts` and `main/terminals.ts` check this in the main process.
- **Runs.** A second `ask` to the same target returns `409`. Different targets run at the same time. Schedules start only after the model and agent services are injected, and release their claims in `runtime.dispose()`.
- **Paid calls.** Live model evaluations spend the user's money. Ask first.

## Checks

Use Node.js 24 and pnpm 11 or later. Initialize the pinned plugin sources with `git submodule update --init apps/desktop/official`. Install once at the root with `pnpm install --frozen-lockfile`.

| When | Run |
| --- | --- |
| While working | `pnpm run typecheck`, `pnpm run test`, `pnpm run desktop:check` and `pnpm run desktop:test` |
| Before every commit | `pnpm run verify`: boundaries, types, the build and all unit tests |
| Desktop windows, extensions or file tools changed | `pnpm run desktop:pack`, then `pnpm run desktop:smoke` and `pnpm run desktop:test:extensions` |
| Desktop conversation status, scrolling, files or side questions changed | After packing, run `pnpm run desktop:test:conversation` |
| Task recovery, heartbeats or expiry changed | `pnpm run test:long` |
| Desktop usage, account screens, imports, help, sidebar preferences or capture changed | After packing, run `pnpm run desktop:test:utilities` |
| A build for the user to try is wanted | `pnpm run desktop:release`, which replaces `release/Cete` |
| Interface changed | `pnpm run desktop:test:ui`, which opens the built app with a temporary profile and scripted replies. Look at the changed pages in light, dark and English |

Set `CETE_TEST_PACKAGE=1` for packaging and desktop tests when the regular build is in use. Tests then use `apps/desktop/out/test` and leave the open app intact.

Report what you ran and what you could not run.

## Commits, PRs and releases

- Use a short bilingual PR title, e.g. `feat(sessions): export chats / 导出会话`. Pick one type and a focused scope. Follow [CONTRIBUTING.en.md](CONTRIBUTING.en.md). Describe behavior, compatibility and checks in English then Chinese. GitHub builds release notes from these titles.
- Add user-visible changes to `CHANGELOG.md` in both languages. When publishing, add a bilingual summary if the PR list alone does not explain the changes.
- Keep `README.md` and `README.zh-CN.md` in sync. Guides cover everyday steps, topic pages hold the details, and developer notes go into `CONTRIBUTING`.
- Do not commit keys, personal profiles or generated workspaces.

## Fixed contracts

- **DSH Market.** Keep `icon.svg` and `screenshots.json` at the root, and keep the path `docs/screenshots/market-icon.png`, which outside entries link to. They serve the plugin, but the market reads them from `main`.

## Where to look

- [CONTRIBUTING.en.md](CONTRIBUTING.en.md): folders, how a message flows, common changes and plugin debugging
- [packages/core/README.md](packages/core/README.md): runtime, tasks, memory and storage
- [packages/workbench/README.md](packages/workbench/README.md): interface
- [packages/workbench/DESIGN.md](packages/workbench/DESIGN.md): buttons, sizes, states and wording
- [apps/desktop/README.md](apps/desktop/README.md) and [EXTENSIONS.md](apps/desktop/EXTENSIONS.md): Desktop setup, permissions and tests
- [evals/README.md](evals/README.md): live model evaluations
