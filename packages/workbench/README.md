# @cete/workbench

[简体中文](#简体中文)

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

## 简体中文

Cete 的 React 界面。[界面指南](DESIGN.md)描述控件与交互规则，[贡献指南](../../CONTRIBUTING.md)介绍仓库分工。

### 从界面追到代码

- [WorkbenchPanel](src/app/WorkbenchPanel.tsx)连接当前会话、窗格和页面。[useNavigation](src/app/useNavigation.ts)处理导航、未保存的内容和从设置页返回。
- [SessionBrowser](src/features/sessions/SessionBrowser.tsx)打开会话，[HistorySearch](src/features/sessions/HistorySearch.tsx)搜索会话消息。[MessageComposer](src/features/conversation/MessageComposer.tsx)和 [useRunStream](src/features/conversation/useRunStream.ts)负责发送和接收流式回复。
- [BotEditorModal](src/features/agents/BotEditorModal.tsx)组装智能体编辑器。[AccessFields](src/features/agents/AccessFields.tsx)维护权限和禁用工具，[models](src/features/models)管理模型连接。
- [团队预设](src/features/teams/role-library.ts)和[技能模板](src/features/skills/templates.ts)各有维护位置。智能体页和任务页共用 [ScheduleEditor](src/features/tasks/ScheduleEditor.tsx)。
- [活动提示](src/features/attention/indicators.ts)汇集审批、发言、任务问题和回执已读状态。[偏好设置](src/preferences/workbenchPreferences.ts)定义可保存的选项。

群聊功能参见[上方双语说明](#room-assignments-and-reports--群聊分工与报告)。

### 共享层

各功能使用[共享组件](src/components)、[偏好设置](src/preferences)、[翻译](src/i18n)和 [API 客户端](src/api)。页面导航留在应用层，通过回调交给各功能。共用交互控件放在 [components/ui](src/components/ui)。[样式入口](src/styles/index.ts)确定层叠顺序，[主题](src/themes/index.ts)提供两套配色。警告、成功和代码配色定义在 [shared.ts](src/themes/shared.ts)，各主题可覆盖。样式表使用变量。

React 界面通过[包入口](src/index.ts)导入。桌面主进程和 preload 通过 `@cete/workbench/themes` 使用不依赖 React 的主题。两种构建都通过命名导出加载独立的图表资源。界面文案见[本地化指南](../../docs/localization.md#简体中文)。
