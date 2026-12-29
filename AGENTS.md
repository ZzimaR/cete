# AGENTS.md

Rules for AI coding agents working in this repository. [CONTRIBUTING.en.md](CONTRIBUTING.en.md) explains where code lives and how to make common changes.

## What Cete is

Cete is a desktop app where people work with several AI agents, one to one or in group chats, on real folders. The same interface and runtime also ship as `dsh-cete`, a plugin for DeepSeek Harness (DSH).

**Desktop only for now.** Plugin development is paused since December 2026, and the plugin will be released again on its own later. Do not add plugin features or test on a DSH host. Its code stays until it is moved out, so keep it building, and do not add new DSH-only branches to shared code.

## Standards

### Language

| Text | Language |
| --- | --- |
| Code, comments, commit messages | English |
| Everything only the model reads: system prompts, tool names and descriptions, tool results, context labels | English |
| Interface text and errors a person sees | Simplified Chinese in the source, with English in `packages/workbench/src/i18n/en-*.ts` |
| Rules that recognize what a user typed | Every language they support. Keep the Chinese patterns |
| Built-in agents, team templates and starter messages | Chinese and English side by side in `packages/contracts/src`. The interface language picks one |
| Changelog, guides, PR titles and summaries | Chinese and English with the same coverage |

- **Agents reply in the language of the user's request.** The rule is `REPLY_LANGUAGE` and is already part of every turn, so do not restate it in other prompts. A prompt whose output is shown or stored, such as a summary, review plan or memory, says to write it in the language of the conversation or task.
- **The interface follows the system language** until the user picks one in settings. Use `languageOf` to turn a system tag into a language.
- When a label or marker in a prompt changes, code that reads it back must still accept the old one, because it is saved in existing chats.

### Code

- **One rule, one place.** Before adding a constant, parser, prompt or control, look for the existing one and extend it. When you replace something, remove the old version in the same change.
- **Split by responsibility, not by length.** Keep things that change together in one file. Move code out when it does a different job, and never only to make a file shorter.
- **Respect package boundaries.** Import other packages through their explicit exports. Features do not import from `app/`, and shared components do not import from features. Electron and DSH imports stay in the host adapters.
- **Learn from other projects without copying them.** Study public behavior and protocols. Write original code in Cete’s style. Do not paste, port or adapt another project's implementation. Check licenses before using assets and preserve required notices.

### Interface

Leave out any element that does not help the user. Each shared part has a single implementation, and `test/ui-parts.test.ts` fails when a second one appears.

| Need | Use |
| --- | --- |
| Window | `Dialog.tsx` |
| Panel beside a button | `Popover.tsx` |
| Menu | `Menu.tsx` |
| Dropdown | Native select, or `CeteSelect` in `ui.tsx` for a picture or second line |
| Error, warning or confirmation | `Notice.tsx`. Only the icon carries color, and buttons go into `actions` |
| Tabs and short choices | `Tabs.tsx` |
| Empty page | `Empty` in `ui.tsx` |
| Relative time | `relativeTime` in `components/ui/time.ts` |

Colors come from theme variables. `test/palette.test.ts` fails on a hard-coded hue, and `test/style-scale.test.ts` on a font size or corner outside the shared scale. General settings are defined once in `packages/contracts/src/settings.ts`.

## Safety rules

Never weaken these, and add a test when you touch one.

- **Folders.** Validate every path with `normalizeAndValidateCwd`. Never delete a folder the user chose. Cleanup only removes managed workspaces under Cete's data directory.
- **Secrets.** Run `redactSecrets` or `containsSecretPattern` before text goes to a background model. API keys and `CETE_MODEL_ENV_BINDINGS` belong to one endpoint URL, and custom requests reject redirects.
- **Memory.** Keep `user`, `bot` and `room` memories apart, and respect `useRoleMemory` and `memoryWritePolicy`.
- **Desktop extensions.** Their settings stay in the desktop profile, outside agent workspaces. They need an explicit role grant, current permissions and one approval per operation.
- **Commands, web and subagents (Desktop).** Shell commands run without a sandbox. A command may skip the prompt only when `inspection.ts` recognizes every part of it as looking at the workspace. It is then answered by the file tools and the isolated Git runner, never by the user's shell. Never trust a command prefix to establish read-only access. A repository that names its own filter or signature program has to ask. Agents without a saved choice follow the default permission, which is Auto and can be set to always ask, never to full access. Read-only and plan mode forbid writes and commands. Auto allows permitted file writes and web access but still asks about all other commands. Only explicitly confirmed full access may skip command prompts. A remembered command approval is limited to the same agent, session, directory and shell and covers only what `rememberFor` names: a kind from the list in `command-grants.ts`, or else the exact command. Deleting, publishing, rewriting Git history and inline code are never remembered. Always enforce file-tool roots, protected files, denied tools and per-operation approval for roster changes and extensions. Web tools refuse local addresses on the connection itself. A subagent never gets more than the agent that started it.
- **Runs.** A second `ask` to the same target returns `409`. Different targets run at the same time. Schedules start only after the DSH services are injected, and release their claims in `runtime.dispose()`.
- **Paid calls.** Live model evaluations and `test:browser:live` spend the user's money. Ask first.

## Checks

Use Node.js 24 and pnpm 11 or later. Install once at the root with `pnpm install --frozen-lockfile`.

| When | Run |
| --- | --- |
| While working | `pnpm run typecheck`, and `pnpm run build` before `pnpm run test`, because some tests load the built plugin |
| Before every commit | `pnpm run verify:all`: boundaries, types, builds and tests for the plugin and Desktop |
| Desktop windows, extensions or file tools changed | `pnpm run desktop:pack`, then `pnpm run desktop:smoke` and `pnpm run desktop:test:extensions` |
| Desktop conversation status, scrolling, files or side questions changed | After packing, run `pnpm run desktop:test:conversation` |
| Task recovery, heartbeats or expiry changed | `pnpm run test:long` |
| Desktop usage, account screens, imports, help, sidebar preferences or capture changed | After packing, run `pnpm run desktop:test:utilities` |
| Shared interface changed | Check it in the packed desktop app. The suites in `test/browser` still need a DSH Web host and are optional while the plugin is paused |

Set `CETE_TEST_PACKAGE=1` for packaging and desktop tests when the regular build is in use. Tests then use `apps/desktop/out/test` and leave the open app intact.

Report what you ran and what you could not run.

## Commits, PRs and releases

- Use a short bilingual PR title, e.g. `feat(sessions): export chats / 导出会话`. Pick one type and a focused scope. Follow [CONTRIBUTING.en.md](CONTRIBUTING.en.md). Describe behavior, compatibility and checks in English then Chinese. GitHub builds release notes from these titles.
- Add user-visible changes to `CHANGELOG.md` in both languages. When publishing, add a bilingual summary if the PR list alone does not explain the changes.
- Keep `README.md` and `README.zh-CN.md` in sync. Guides cover everyday steps, topic pages hold the details, and developer notes go into `CONTRIBUTING`.
- Do not commit keys, personal profiles or generated workspaces.

## Fixed contracts

- **Plugin bundles** (`packages/dsh-plugin/tsdown.config.ts`). The host keeps `@deepseek-ai/*` and `node:*` external. The client keeps `react`, `react/jsx-runtime`, `react-dom`, `zod` and `@deepseek-ai/*` external, and wraps its output in `window.__ModuleLoader__.load({ id: "dsh-cete", ... })`.
- **Plugin support.** Node.js 22 or later, and DeepSeek Harness `>=0.2.2-rc.5 <0.3.0 || >=0.3.0-rc.2 <0.4.0`.
- **Release.** `.github/workflows/release.yml` checks the tag against the version in `packages/dsh-plugin/package.json` and the files in the archive. GitHub and npm receive the same archive.
- **DSH Market.** Keep `icon.svg` and `screenshots.json` at the root, and keep the path `docs/screenshots/market-icon.png`, which outside entries link to.

## Where to look

- [CONTRIBUTING.en.md](CONTRIBUTING.en.md): folders, how a message flows, common changes and plugin debugging
- [packages/core/README.md](packages/core/README.md): runtime, tasks, memory and storage
- [packages/workbench/README.md](packages/workbench/README.md): interface
- [apps/desktop/README.md](apps/desktop/README.md) and [EXTENSIONS.md](apps/desktop/EXTENSIONS.md): Desktop setup, permissions and tests
- [evals/README.md](evals/README.md): live model evaluations
