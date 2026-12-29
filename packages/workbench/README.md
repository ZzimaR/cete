# @cete/workbench

React interface of Cete. See [DESIGN.md](DESIGN.md) for how it looks and behaves. Start with [the contribution guide](../../CONTRIBUTING.en.md) or [中文代码地图](../../CONTRIBUTING.md).

## Follow a user action

- [WorkbenchPanel](src/app/WorkbenchPanel.tsx) connects the active session, pane layout and pages. [useNavigation](src/app/useNavigation.ts) handles page transitions, unsaved edits and returning from settings.
- [SessionBrowser](src/features/sessions/SessionBrowser.tsx) opens sessions. [HistorySearch](src/features/sessions/HistorySearch.tsx) searches their messages. [MessageComposer](src/features/conversation/MessageComposer.tsx) and [useRunStream](src/features/conversation/useRunStream.ts) own sending and streaming.
- [BotEditorModal](src/features/agents/BotEditorModal.tsx) composes the agent editor. Change permissions and tool exclusions in [AccessFields](src/features/agents/AccessFields.tsx), and model connection settings in [models](src/features/models).
- [Team presets](src/features/teams/role-library.ts), [room labels](src/features/teams/roomModes.ts) and [skill templates](src/features/skills/templates.ts) have separate owners. [ScheduleEditor](src/features/tasks/ScheduleEditor.tsx) is shared by the agent and tasks pages.
- [Attention indicators](src/features/attention/indicators.ts) combine approvals, live speakers, task issues and read receipts. [Preferences](src/preferences/workbenchPreferences.ts) define valid stored choices.

## Shared layers

Features can use [shared components](src/components), [preferences](src/preferences), [translations](src/i18n) and [API clients](src/api). Keep page navigation in the app and pass callbacks to features. Controls belong in [components/ui](src/components/ui) when multiple surfaces share interaction behavior. [Styles](src/styles/index.ts) preserve cascade order. [Themes](src/themes/index.ts) supply both color schemes. Warning, success and code colors start in [shared.ts](src/themes/shared.ts), and a theme may replace any of them. Style sheets use the variables.

Import React surfaces through [the package entry](src/index.ts). Desktop main and preload use `@cete/workbench/themes` to avoid loading React. Both builds resolve the separately loaded diagram assets through named package exports.
