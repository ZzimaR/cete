# @cete/core

[简体中文](#简体中文)

Execution and persistence for Cete. See [the contribution guide](../../CONTRIBUTING.en.md) or [中文代码地图](../../CONTRIBUTING.md).

## Trace a request

1. The host uses [@cete/core/host](src/host.ts) to create the store and runtime. [routes.ts](src/routes.ts) combines domain handlers once. [routes/http.ts](src/routes/http.ts) handles request parsing, session selectors and error codes.
2. [CeteRuntime](src/engine.ts) owns service lifetimes and foreground runs. [ConversationRuns](src/collaboration/conversation.ts) runs a direct message or room from first speaker to last, and [speaker routing](src/collaboration/router.ts) chooses the initial speakers when the user has not specified them. [Speaker turns](src/turns/speaker.ts) and [teammate turns](src/turns/teammate.ts) build context and select a model and execution mode.
3. [Collaboration schemas](src/collaboration/tool-schemas.ts) define model-visible names, arguments and descriptions. [Tool access](src/collaboration/turn-tools.ts) determines eligibility. [CollaborationService](src/collaboration/service.ts) resolves teammates and manages private consultations. Chat and Agent retain their own execution and cancellation adapters.
4. [BackgroundTasks](src/tasks/background.ts) claims queued work and hands it to [TaskExecutor](src/tasks/executor.ts). [Continuation](src/tasks/continuation.ts) handles dependent tasks, handoffs and notifications to the task requester. [Decisions](src/tasks/decisions.ts) lets the requester resolve a specific attempt while unrelated branches continue. [StudioRuns](src/studios/runs.ts) uses the same executor for studio stages.

   [Run storage](src/tasks/coordination-schema.ts) scopes each chain by conversation and session. Task rows define progress. A run remembers the requester, cancellation and pending wake-up. An attempt records each worker or reviewer lease. A decision names the exact affected attempt, so an old decision cannot reopen a newer revision. [Delivery](src/tasks/delivery.ts) queues the receipt with the result and retries publication with a stable message ID. [Coda](src/memory/) can recall published, accepted work as a reference for a later conversation in the same project.

## Memory and tasks

[CeteMemoryService](src/memory/service.ts) saves, edits and recalls memories. [Cete Coda](../../docs/coda.md) ranks authorized evidence in the current request.

| Part | Owner |
| --- | --- |
| `memory.coda` | [coda/](src/memory/coda/index.ts) indexes local chat references, verifies originals, masks corrections, filters the live history window and handles calendar reminders |
| `memory.scoped` | [scoped.ts](src/memory/scoped.ts) reads what one user, agent or room may see |
| `memory.sources` | [sources.ts](src/memory/sources.ts) tracks where a memory came from |
| `memory.agreements` | [learning/agreements.ts](src/memory/learning/agreements.ts) keeps commitments and decisions between agents |
| `memory/recall/` | [recall/retrieval.ts](src/memory/recall/retrieval.ts) runs scoped BM25/FTS5, semantic selection and freshness judgment |
| `memory/learning/` | [learning/extraction.ts](src/memory/learning/extraction.ts) handles model extraction, lessons, consolidation, organization and feedback |

[CeteTaskInboxService](src/tasks/service.ts) creates and changes tasks. `tasks.runs` in [runs.ts](src/tasks/runs.ts) covers claims, leases, checkpoints and reviews. `tasks.inbox` in [inbox.ts](src/tasks/inbox.ts) covers messages to the user. [Task visibility](src/tasks/visibility.ts) governs room commands, model reads and dependencies. Only authorized readers can page a private task. The [task schema](src/tasks/schema.ts) installs the coordination tables and [records.ts](src/tasks/records.ts) maps task and inbox rows.

[Acceptance](src/tasks/acceptance.ts) states what a review must decide. [Delivery audit](src/tasks/delivery-audit.ts) verifies the declared files and commands. [File preview](src/tasks/file-preview.ts) shows file contents in the interface.

## Other folders

| Folder | Contents |
| --- | --- |
| `context` | Builds the context of each turn, keeps it within the token budget and compacts long chats |
| `runtime`, `tools` | Model streams, the agent loop and its compaction, tool definitions and validation |
| `turns` | One reply: its prompt, permissions, plan mode and the steps people see |
| `execution` | Run queue, folder locks, file writes, text edits and change history |
| `messages`, `sessions` | Outgoing queue and the message history of each session |
| `skills` | Choosing, drafting, importing and exporting skills |
| `studios` | [Guided research and data reports](../../docs/studios.en.md) with read-only stages, review and ZIP export |

## Change data safely

[CeteStore](src/store.ts) coordinates cross-domain writes, session history and workspace access. [Roster](src/storage/roster.ts) owns bot edits and public projections. [Projects](src/storage/projects.ts) give each folder a fixed id and one copy of its notes, and sessions and memories refer to that id. [Grants](src/storage/grants.ts) validate directories and write access. [Attachments](src/storage/attachments.ts) own files and their index. [SkillStore](src/skills/store.ts) keeps version history and removes deleted bindings under the store lock.

Keep Electron imports in `apps/desktop`. Test permission failures, cancellation, recovery and data isolation alongside successful calls. Use `pnpm run verify` from the workspace root.

## 简体中文

本包负责 Cete 的执行与持久化。[贡献指南](../../CONTRIBUTING.md)介绍仓库分工。

### 请求如何执行

1. 宿主通过 [@cete/core/host](src/host.ts) 建立存储和运行时。[routes.ts](src/routes.ts) 组合各域处理器，[routes/http.ts](src/routes/http.ts) 解析请求、选择会话并提供错误码。
2. [CeteRuntime](src/engine.ts) 管理服务生命周期和前台运行。[ConversationRuns](src/collaboration/conversation.ts) 执行私聊或群聊，用户未指定成员时由[发言路由](src/collaboration/router.ts)选人。[发言轮次](src/turns/speaker.ts)和[成员轮次](src/turns/teammate.ts)构建上下文并选择模型和执行模式。
3. [协作工具定义](src/collaboration/tool-schemas.ts)维护模型看到的名称、参数和说明。[工具访问](src/collaboration/turn-tools.ts)判断权限，[CollaborationService](src/collaboration/service.ts)管理成员查找和私下咨询。对话和智能体模式各自适配执行与取消。
4. [BackgroundTasks](src/tasks/background.ts) 领取排队任务，交给 [TaskExecutor](src/tasks/executor.ts)。[后续处理](src/tasks/continuation.ts)负责依赖任务、交接和通知，[决策](src/tasks/decisions.ts)让发起人处理指定的任务尝试。其他分支可继续。[StudioRuns](src/studios/runs.ts)与群聊共用执行器。

[协作存储](src/tasks/coordination-schema.ts)按对话与会话划分任务链。任务记录决定进度，运行记录发起人、取消状态和待唤醒项，尝试记录执行人或验收人的租约。决策只作用于指定尝试，旧决策无法重开新修订。[交付](src/tasks/delivery.ts)将回执与结果一起入队，重试仍用相同消息 ID。[Coda](src/memory/)可在同一项目后续对话中引用已公开且通过验收的成果。

### 记忆和任务

[CeteMemoryService](src/memory/service.ts) 保存、编辑和召回记忆。[Cete Coda](../../docs/coda.md#简体中文)按当前请求排序获准使用的证据。

| 内容 | 实现位置 |
| --- | --- |
| `memory.coda` | [coda/](src/memory/coda/index.ts) 索引本地引用、核对原文、处理更正、筛选当前历史窗口和日历提醒 |
| `memory.scoped` | [scoped.ts](src/memory/scoped.ts) 读取用户、智能体或群聊有权访问的记忆 |
| `memory.sources` | [sources.ts](src/memory/sources.ts) 维护来源 |
| `memory.agreements` | [learning/agreements.ts](src/memory/learning/agreements.ts) 保存成员间的约定与决定 |
| `memory/recall/` | [recall/retrieval.ts](src/memory/recall/retrieval.ts) 负责限定范围的 BM25/FTS5 检索、语义选择和时效判断 |
| `memory/learning/` | [learning/extraction.ts](src/memory/learning/extraction.ts) 负责模型提取、经验、合并、整理和反馈 |

[CeteTaskInboxService](src/tasks/service.ts) 创建、修改任务。[runs.ts](src/tasks/runs.ts)负责领取、租约、检查点和验收，[inbox.ts](src/tasks/inbox.ts)负责发给用户的通知。[任务可见性](src/tasks/visibility.ts)管理群聊命令、模型读取和依赖，私有任务仅允许获准的读者翻页。[任务表结构](src/tasks/schema.ts)建立协作表，[records.ts](src/tasks/records.ts)转换任务和通知记录。

[验收规则](src/tasks/acceptance.ts)定义复核结论，[交付审计](src/tasks/delivery-audit.ts)核实声明的文件和命令，[文件预览](src/tasks/file-preview.ts)提供界面里查看的文件内容。

### 其他目录

| 目录 | 内容 |
| --- | --- |
| `context` | 构建每轮上下文，控制 Token 预算，压缩长对话 |
| `runtime`、`tools` | 模型流、智能体循环与压缩、工具定义和校验 |
| `turns` | 每条回复所用的提示词、权限、计划模式和用户可见步骤 |
| `execution` | 运行队列、目录锁、文件写入、文本编辑和改动历史 |
| `messages`、`sessions` | 发送队列和会话消息历史 |
| `skills` | 选择、起草、导入和导出技能 |
| `studios` | [分阶段研究与数据报告](../../docs/studios.md)，含只读步骤、复核和 ZIP 导出 |

### 修改数据

[CeteStore](src/store.ts)协调跨域写入、会话历史和工作区访问。[Roster](src/storage/roster.ts)负责编辑智能体和筛选公开字段。[Projects](src/storage/projects.ts)为每个目录分配固定 ID 并保存一份项目约定，会话和记忆通过此 ID 关联。[Grants](src/storage/grants.ts)校验目录和写权限，[Attachments](src/storage/attachments.ts)管理附件及索引，[SkillStore](src/skills/store.ts)保存技能版本并在存储锁内清理已删除的绑定。

Electron 导入只放在 `apps/desktop` 内。测试正常调用、权限失败、取消、恢复和数据隔离。在工作区根目录运行 `pnpm run verify`。
