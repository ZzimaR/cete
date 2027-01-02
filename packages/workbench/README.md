# @cete/workbench

React interface of Cete. See [DESIGN.md](DESIGN.md) for how it looks and behaves. Start with [the contribution guide](../../CONTRIBUTING.en.md) or [中文代码地图](../../CONTRIBUTING.md).

## Follow a user action

- [WorkbenchPanel](src/app/WorkbenchPanel.tsx) connects the active session, pane layout and pages. [useNavigation](src/app/useNavigation.ts) handles page transitions, unsaved edits and returning from settings.
- [SessionBrowser](src/features/sessions/SessionBrowser.tsx) opens sessions. [HistorySearch](src/features/sessions/HistorySearch.tsx) searches their messages. [MessageComposer](src/features/conversation/MessageComposer.tsx) and [useRunStream](src/features/conversation/useRunStream.ts) own sending and streaming.
- [BotEditorModal](src/features/agents/BotEditorModal.tsx) composes the agent editor. Change permissions and tool exclusions in [AccessFields](src/features/agents/AccessFields.tsx), and model connection settings in [models](src/features/models).
- [Team presets](src/features/teams/role-library.ts) and [skill templates](src/features/skills/templates.ts) have separate owners. [ScheduleEditor](src/features/tasks/ScheduleEditor.tsx) is shared by the agent and tasks pages.
- [Attention indicators](src/features/attention/indicators.ts) combine approvals, live speakers, task issues and read receipts. [Preferences](src/preferences/workbenchPreferences.ts) define valid stored choices.

## Room assignments and reports / 群聊分工与报告

- [MessageComposer](src/features/conversation/MessageComposer.tsx) sends ordinary room messages directly. **+ Message tools → Choose members** opens [LaunchCrew](src/features/conversation/LaunchCrew.tsx) for parallel or sequential work. **Review delivery** assigns a worker and a separate reviewer. See [Assignment and review](../../docs/guide.en.md#assignment-and-review).
- [RoomWork](src/features/tasks/RoomWork.tsx) displays **Flow** and **Results**. [taskFlow](src/features/tasks/taskFlow.ts) groups linked tasks and determines which allow individual controls. Use the task kind and decision fields for titles and statuses. [StudioProgress](src/features/conversation/StudioProgress.tsx) controls an entire [guided report](../../docs/studios.en.md) through the [studio client](src/api/studios.ts).
- [Task commands](../core/src/tasks/commands.ts) follow the assignee’s mention, as in `@Dev /status` and `@Dev /steer task-123 Check refunds too`. [useTaskJump](src/features/tasks/useTaskJump.ts) finds a task receipt by its ID even after the display language changes.

- [MessageComposer](src/features/conversation/MessageComposer.tsx) 直接发送普通群消息。**＋ 消息工具 → 指定成员** 打开 [LaunchCrew](src/features/conversation/LaunchCrew.tsx)，可选并行协作或依次接力。**交付验收** 指定执行人和另一位验收人。详见[分工与验收](../../docs/guide.md#分工与验收)。
- [RoomWork](src/features/tasks/RoomWork.tsx) 展示**流程**和**成果**。[taskFlow](src/features/tasks/taskFlow.ts) 按任务关联分组，判断哪些任务可以单独操作。标题和状态使用任务类型与决策字段。[StudioProgress](src/features/conversation/StudioProgress.tsx) 通过[工作室接口](src/api/studios.ts) 控制整份[分阶段报告](../../docs/studios.md)。
- [任务命令](../core/src/tasks/commands.ts) 写在执行人名字后面，例如 `@开发 /status` 和 `@开发 /steer task-123 请一并核对退款记录`。[useTaskJump](src/features/tasks/useTaskJump.ts) 按任务编号定位回执，切换界面语言后也能跳转。

## Shared layers

Features can use [shared components](src/components), [preferences](src/preferences), [translations](src/i18n) and [API clients](src/api). Keep page navigation in the app and pass callbacks to features. Controls belong in [components/ui](src/components/ui) when multiple surfaces share interaction behavior. [Styles](src/styles/index.ts) preserve cascade order. [Themes](src/themes/index.ts) supply both color schemes. Warning, success and code colors start in [shared.ts](src/themes/shared.ts), and a theme may replace any of them. Style sheets use the variables.

Import React surfaces through [the package entry](src/index.ts). Desktop main and preload use `@cete/workbench/themes` to avoid loading React. Both builds resolve the separately loaded diagram assets through named package exports.
