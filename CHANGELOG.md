# Cete 更新日志 / Changelog

[简体中文](#简体中文) · [English](#english) · [GitHub Releases](https://github.com/ZzimaR/cete/releases)

## v0.3.0-beta.1 · 预发布草案，尚未发布 / Unreleased preview

### 简体中文

- 验收中断时可以保留原稿，恢复后先重试验收。补充要求会撤回原稿，交给执行人处理。升级不会自动替你组建新团队。

- 在群消息下保存决策时，可补充决定依据和重新评估条件。新验收任务能回看原始委托文字，验收详情会提示执行人与验收人加载的共同群记忆条数。共享记录不等于独立佐证。
- 后台任务和验收各自检索。用户纠正和返工可生成待确认经验，保留来源与适用范围。记忆中心支持到期、修订、归纳、分歧处理和撤销。验收通过不能证明经验产生了收益。
- DSH 兼容范围和包名不变。升级前备份 Cete 数据，升级后重启。首次打开自动扩展 SQLite 结构。若降级，使用旧版本和升级前备份。旧任务不补链接，删除原消息后无法回看原文。
- 语义召回默认关闭，开启后相关性和时效判断可能产生额外调用。建议或自动写入下，任务经验提取与整理也可能使用后台模型。要停用这些后台分析，可选择手动写入或关闭后台模型。此次不启用研究采集。

### English

- Interrupted reviews can resume from the saved submission. New instructions withdraw that submission and return work to its assignee. Upgrading does not create teams automatically.

- Room decisions can record a rationale and conditions for reconsideration. New review deliveries link to the original request text and report how many room memories both parties loaded. Common records do not constitute independent evidence.
- Workers and reviewers retrieve separately. Corrections and revisions can produce pending lessons with sources and scope. Memory Center supports expiration, revisions, consolidation, disputes and undo. Approval alone cannot establish that a lesson helped.
- DSH compatibility and package name are unchanged. Back up Cete data before upgrading and restart afterward. The local SQLite schema expands on first open. For rollback, restore the previous version and backup. Older tasks have no backfilled links. Deleted requests cannot be reopened.
- Semantic recall defaults off. Relevance and freshness checks can add calls when enabled. Suggest and auto modes may also use the background model for task lessons and organization. Manual writes or disabling background models stop those background analyses. No research collection is enabled.

## v0.2.3 · 仓库更名与安装指南 / Repository rename and installation guides

### 简体中文

- GitHub 仓库已迁至 [ZzimaR/cete](https://github.com/ZzimaR/cete)。npm 包名仍为 `dsh-cete`，安装指南已更新。
- 与 v0.2.2 的功能和兼容范围相同，无需迁移数据。通过包名安装的用户可在 DSH 插件页检查更新，按提示重启。若插件源尚未同步，请稍后重试。通过本地包或固定链接安装的用户可使用[新版安装包](https://github.com/ZzimaR/cete/releases/download/v0.2.3/dsh-cete.tgz)更新。

### English

- The GitHub repository moved to [ZzimaR/cete](https://github.com/ZzimaR/cete). The npm package remains `dsh-cete`. The installation guides have been updated.
- Features and compatibility are unchanged from v0.2.2. No data migration is needed. If you installed by package name, check for updates in DSH Plugins and restart if prompted. Retry later if your source has not synced yet. For local or pinned URL installs, use the [new package](https://github.com/ZzimaR/cete/releases/download/v0.2.3/dsh-cete.tgz).

## v0.2.2 · 长对话与工作区预览 / Long conversations and workspace previews

### 简体中文

- 私聊和群聊根据尚未压缩的消息数量生成摘要。接力时保留当前请求，摘要失败时临时提供早期摘录。同一轮群聊最多尝试一次自动压缩。
- 群聊接力只保留一份当前请求，优先保留本轮较短的同事回复。Chat 和 Agent 会收到核对发言人、字段顺序及用户更正的提醒。
- 积压历史分批压缩。历史摘要和临时摘录可包含脱敏后的文本附件首尾，单批读取上限为 4 MiB，超出剩余额度的文件只保留名称和类型。
- DSH 提供模型窗口大小时，Cete 按估算的可用空间调整历史文本。长文本和内联文本附件需要截短时保留首尾并标明省略处，原文不变。
- 从聊天中的工作区链接只读预览支持的源码和文档。优化聊天、任务验收和设置界面。
- 与 v0.2.1 的兼容范围相同。等文件写入结束后，在 DSH 插件页更新并按提示重启，无需迁移。已有摘要不会自动重建。当前请求本身过长或包含大量图片时，仍可能超过模型窗口。

### English

- Direct messages and rooms now trigger summaries based on the number of unsummarized messages. Handoffs preserve the current request. If summarization fails, teammates receive temporary excerpts. Each room run attempts automatic compaction at most once.
- Room handoffs include the request once and prioritize short teammate replies from the current turn. Chat and Agent speakers get a reminder to check sources, field order and user corrections.
- Large backlogs are summarized in batches. Summaries and temporary excerpts can include redacted text from both ends of attachments. Files exceeding the remaining 4 MiB read budget per batch contribute only their names and types.
- When DSH reports a model window, Cete estimates the space available for history. Shortened text and inline text attachments retain both ends and show where content was omitted. Originals stay intact.
- Preview supported source files and documents read-only from workspace links in chat. This version also refines chat, task reviews and settings.
- Compatibility is unchanged from v0.2.1. Let file writes finish, update Cete in DSH and restart when prompted. No migration is needed. Existing summaries are not rebuilt automatically. A large current request or many images can still exceed the model window.

## v0.2.1 · 群聊任务与验收队列 / Room tasks and review queues

### 简体中文

- 在群面板的**流程**里查看任务依赖和委派关系，在**成果**里按页查看交付记录。侧栏会提示待答复、长时间排队和异常暂停的任务。
- 同一验收人按队列制定方案、复核交稿。等待期间执行人可处理其他任务。支持逐项验收并记录依据，复核前后会重新核对声明的文件。
- 原生后台任务可暂停提问，答复后从检查点继续。取消任务时，收件箱会把对应的提问标为已读。
- 兼容范围与 v0.2.0 相同。等正在写文件的任务结束后，在 DSH 插件页更新并按提示重启，无需手动迁移。只读复核和自定义模型不支持主动提问。命令记录只反映交稿时的运行结果。

### English

- Follow dependencies and delegation in **Flow** and browse delivery history in **Results**. Room watch flags questions, long queues and unexpected pauses in the sidebar.
- Each reviewer queues planning and delivery checks so workers can take other tasks while waiting. Reviewers can record evidence per checklist item. Cete rechecks declared files before and after review.
- Native background tasks can pause for a question and resume from a checkpoint after you answer. Cancelling a task marks its questions as read in the inbox.
- Compatibility is unchanged from v0.2.0. Let file writes finish, update Cete in DSH and restart when prompted. No manual migration is needed. Read-only reviews and custom models cannot ask questions. Command receipts reflect the run at submission time.

## v0.2.0 · 交付验收 / Delivery review

### 简体中文

与 [v0.1.5](https://github.com/ZzimaR/cete/releases/tag/v0.1.5) 相比，群聊可以把执行和验收交给两位成员。交付后，你可以核对每一版的反馈、测试结果和文件。

#### 交付与返工

- 在群聊输入框选 **＋ → 交付验收**，依次点名执行人和验收人。验收人只读复核。每次派发可设置 0–3 次自动返工，默认 1 次。
- 在已有项目中，如果没有手动指定检查项，验收人可在原生 Agent 开工前拟定检查方案。也可以在消息中指定交付文件、局部验收命令和工程验收命令。
- 执行人按 DSH 权限运行检查。返工后重新核对文件和全部指定测试。命令转入后台时跟踪原作业，缺少可信退出码时暂停并保留返工机会。验收中补充的新要求会交给执行人处理。
- 从群聊回复展开验收记录，或在任务中心筛选 **交付验收**。点文件名可只读预览仍与验收版本一致的 UTF-8 文本，单个文件上限为 256 KiB。

#### 工作台与可靠性

- **指南** 用本群成员生成可编辑的分工、接力和验收示例，保留已有草稿。发送前可核对分工。
- **本群任务** 支持按状态查看、补充要求、暂停和恢复。修复大量暂停任务挤掉运行中任务的问题。任务条和群面板共用一次刷新，只有暂停任务时停止定时查询。
- 修复文件预览挤压聊天区、长路径溢出和小屏操作错位。关闭预览后焦点回到文件按钮。补齐英文编辑器和任务状态文案。
- 实时进度和检查点会遮蔽识别到的分片凭据。最近工具步骤只展示名称和状态。修复并行检查结果顺序不稳定的问题。

#### 兼容性、升级与限制

- 支持 DSH Web 和 Desktop，兼容范围为 `>=0.2.2-rc.5 <0.3.0 || >=0.3.0-rc.2 <0.4.0`。源码构建需要 Node.js 22+ 和 pnpm。
- 从 v0.1.5 升级时，先让正在写文件的任务结束，再在 DSH 插件页更新 Cete 并按提示重启。无需手动迁移数据。源码用户可按[本地安装说明](https://github.com/ZzimaR/cete/blob/v0.2.3/docs/guide.md#安装)构建并安装。
- 复核与返工会增加模型用量。检查范围以方案为准，模型可能误判。Chat 和自定义模型只能复核收到的内容。工作区文件不会随回复归档，暂停或返工也不会撤销已发生的写入。

### English

Changes since [v0.1.5](https://github.com/ZzimaR/cete/releases/tag/v0.1.5)

You can now assign work and review to two different members in a channel. After delivery, you can inspect feedback on each revision, test results and files.

#### Delivery and revisions

- Choose **＋ → Review delivery** in a channel. Mention the worker first and the read-only reviewer second. Allow 0–3 automatic revisions per assignment. The default is one.
- In an existing project, the reviewer can plan checks before a native Agent starts if you have not specified them. You can also list deliverable files, a local check and a project check in the message.
- The worker runs checks under DSH permissions and repeats all required checks after each revision. Cete follows the original background job. A missing verifiable exit code pauses work without spending a revision. Instructions added during review go back to the worker.
- Expand the review history on the channel reply or filter **Tasks** by **Review delivery**. Click a file to preview it read-only if it still matches the reviewed version. Previews support UTF-8 text up to 256 KiB per file.

#### Workbench and reliability

- The **Guide** fills in editable examples for parallel work, handoffs and reviews using channel members. Existing drafts stay intact. Check the assignments before sending.
- **Room tasks** groups work by status and lets you steer, pause or resume individual tasks. A large backlog of paused tasks no longer hides running work. The task bar and channel panel share updates and stop polling when only paused tasks remain.
- Fixed cramped conversations beside file previews, overflowing paths and misplaced controls on small screens. Closing a preview restores focus to the file button. Updated English editor labels and task messages.
- Live progress and checkpoints mask recognized credentials split across streamed text. Recent tool steps show only names and statuses. Parallel checks now appear in a consistent order.

#### Compatibility, upgrade and limits

- Supports DSH Web and Desktop with `>=0.2.2-rc.5 <0.3.0 || >=0.3.0-rc.2 <0.4.0`. Source builds require Node.js 22+ and pnpm.
- To upgrade from v0.1.5, let active file writes finish, update Cete in DSH Plugins and restart if prompted. No manual data migration is required. For source builds, follow the [local installation instructions](https://github.com/ZzimaR/cete/blob/v0.2.3/docs/guide.en.md#install).
- Reviews and revisions require additional model calls. Coverage is limited to the review plan and models can make mistakes. Chat and custom models can only review supplied content. The reply archive excludes workspace files. Pausing or requesting revisions does not undo writes.
