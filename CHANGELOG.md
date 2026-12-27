# Cete 更新日志 / Changelog

[简体中文](#简体中文) · [English](#english) · [GitHub Releases](https://github.com/ZzimaR/cete/releases)

## 未发布 / Unreleased

### 简体中文

- 新增可选的 Atlas 原话回忆。中文私聊可按当前会话已保存的原话核对更正、关联证据和当日安排，在回复下查看出处。升级后默认关闭，无需迁移。请在记忆偏好中启用自动记住明确约定和后台模型，再开启试用。顺带提醒单独开启，相似事项可能混淆，准时投递请用定时任务。关闭试用即可恢复原检索。纯英文、群聊及协作保留原有检索。

- 智能体等你批准、正在工作或回复失败时，侧栏会用文字和图标标明，失败的头像会保持垂头的样子。批准请求显示在对应会话的输入框上方和收件箱，可查看完整命令或改动，再选择拒绝或允许。DSH 自己的审批窗口仍然可用，谁先答复以谁为准。桌面版不再弹出系统对话框，窗口在后台时改发系统通知，写文件可选「本会话都允许」。
- 停止回复后，后面排队的消息会暂停，点「继续发送」再发出。你主动停止或拒绝的操作不再显示为失败。群聊的停止按钮与单聊一样放在输入框内。
- 在群里同时 @ 多位成员（空格、逗号、`、`、「和」或 and 连接都可以），他们会同时开始回复，各自独立作答，按你点名的顺序显示。写明先后时依次进行，例如 `@A 写方案，然后 @B 复核`，后一位会读到前一位的结果。发送前，输入框上方会显示谁来回复、是否同时，可一键切换。点名后不再额外调用模型判断由谁发言。只是提到某位成员的作品或请人私信对方时，对方不会回复。
- 多轮圆桌的第一轮改为各自独立、同时发表看法，之后再轮流讨论。同时回复的成员在同一目录执行命令时仍会依次进行。一位失败不影响其他人，可单独重试。
- 出错时统一说明原因和可做的操作，原始报错收在「错误详情」里。没有内容的失败回复不再提供保存为记忆或技能。
- 编辑智能体、群聊或团队草稿时，按 Esc、点空白处或取消会先确认，不再直接丢掉改动。清理托管目录前会列出文件数量、大小和位置。消息中的成员名称重新与文字对齐。

- 回复的思考和工具步骤收成一行，工作中和完成后在同一个位置，不再跳动。工作中显示正在做什么、第几步和用时，完成后显示总用时和做了哪些事。点开可看每一步，工作中点开的步骤会一直保持展开。
- 点输入框里的模型名，可以直接给当前智能体换模型和思考强度，不用离开对话。状态里显示的默认模型改为 Cete 实际使用的那个，以前会显示成 DSH 的默认模型。DSH 插件的默认模型改为一个下拉菜单。
- 输入框下方的「上下文」小窗先说结论（空间充足、占用较高、接近上限），各项相加等于总量。对话较长时可以在这里点「整理较早的内容」。
- 收起或展开侧栏时，聊天停在原来的位置。以前可能从底部往上滚到中间。
- 空白会话的插画改为一条水面线，智能体浮在上面。鱼才码头左下角换成一座小栈桥，下面游的是你自己的智能体。各处动画统一为三档速度。
- 你自己也有头像了，不再是灰色图标。点左下角的头像，从八个海边角色里选：潜水员、船长、海獭、企鹅、海豹、海龟、螃蟹和海鸥。DSH 账号有头像时默认用账号的，也可以换成这些。选择保存在本机。
- 智能体主页的概览不再重复其他标签，改为显示下次定时任务、最近的工作、最近改动的文件和所在群聊。
- 英文界面里，宿主返回的常见提示和错误也会显示为英文。
- 没有自定义分组时，群聊直接列在「我的群聊」下，不再套一层「已有群聊」。技能模板和代码块的按钮改为图标，代码和表格的底色与页面一致。鼠标移到消息上才显示操作按钮，触屏上始终显示。

- 首次使用时，首屏先请你连接模型。桌面版直接在卡片里选服务商、粘贴密钥并测试，密钥格式不对会当场说明。没有连接就发送时，填好密钥后草稿会自动发出。DSH 插件会说明去哪里填写。
- 设置改为单独的一整页，左侧是「返回」和五个分类（模型、智能体默认值、外观、输入与通知、数据），右侧内容居中。所有修改自动保存。
- 新增快捷键：搜索、新会话、设置，以及切换到前九个智能体或群聊。搜索窗口也能直接跳到智能体和群聊。完整列表见使用指南。鼠标停在侧栏列表上时，新消息不会让条目换位置。
- 每个操作只保留一个入口，各页面共用同一种标题栏，按 Esc 离开。位置变化如下：

  | 操作 | 原来 | 现在 |
  | --- | --- | --- |
  | 新建智能体、群聊 | 侧栏「更多」、分区「+」 | 鱼才码头 |
  | 技能 | 侧栏「更多」、设置 → 技能中心 | 侧栏「更多」 |
  | 记忆 | 侧栏「记忆」 | 侧栏「更多」 |
  | 定时任务 | 侧栏「更多」 | 收件箱页的标签 |
  | 用量与预算、使用指南 | 侧栏「更多」 | 左下角头像菜单 |
  | 宿主工具 | 侧栏「更多」 | 使用指南 |
  | 模型与连接 | 设置 → 模型与连接 | 设置 → 模型 |
  | 语义召回、工具、超时与上下文 | 设置 → 通用设置 | 设置 → 智能体默认值 |
  | 语言、侧栏布局、展开执行过程 | 设置 → 通用设置、外观与导航 | 设置 → 外观 |
  | 托盘、开机启动、桌面通知 | 设置 → 桌面与工具 | 设置 → 输入与通知 |
  | 备份、存储与诊断 | 设置 → 存储与诊断 | 设置 → 数据 |

- 每个智能体有了自己的主页，取代弹出的编辑窗口，分为概览、记忆、文件与权限、日程、设定五个标签。概览列出它正在做什么和有什么要你处理。修改后底部出现保存栏，未保存就离开会先确认。新建智能体和编辑群聊仍用窗口。
- 鱼才码头打开后先显示你已有的智能体，以及状态和最近的工作。「招募」和「团队模板」里的每一项点开都是同一种预览：做什么、能接触什么、会添加哪些智能体。确认后点「添加」才会创建，以前内置智能体和看板开发会直接添加。团队里已有的智能体直接加入，不会重复创建。新建的群聊统一放在「已有群聊」，不再单独出现「鲸群议会」分组。
- 侧栏顶部只留新会话、搜索、收件箱和鱼才码头，记忆和技能收进「更多」。展开后会一直保持，直到你收起。
- 侧栏的智能体旁不再显示会话数量，只留展开箭头。总数写在展开列表末尾的「查看全部」里。
- 字号、圆角和对话框统一为一套规格，码头各行等高。
- 小鱼头像不再带彩色底块，列表里统一用很淡的灰色圆底，智能体多了也不杂乱。以前手动选的底色只用于字母徽章。深色模式下虎鲸会提亮，Cete 管家换成自己的暖橙色，不会和 Orca 混淆。
- 「管家巡群」并入收件箱。群里的后台任务等你答复、异常暂停、成员离群，或方案和验收排队满 30 分钟时，会列在收件箱顶部的「需要你处理」，侧栏的群聊也会标出原因。问题可以直接在收件箱回答。侧栏不再有单独的卡片，返工次数不再提醒，仍可在任务详情里查看。
- 空白会话的起始提示改成输入框上方的一列简短任务，可以「换一批」或「不再显示」，之后可在「设置 → 输入与通知」里重新打开。管家、智能体和群聊各有自己的提示。
- 群聊接力写成「最后由 Lumi 汇总」这样漏写 @ 时，最后一步不再丢失。
- 验收有专人复核时，执行人只交付成品，不再附上自评。Windows 上的验收方案会避开沙箱拒绝的多进程测试方式，做对的任务不再因此暂停。

- 用词统一为「智能体」「群聊」「会话」。「团队」只指模板，「成员」只指群聊里的智能体。没有用过的「原有会话」不再显示，权限菜单合并了重复的选项并标出默认值。

- 新装桌面版和 DSH 插件只创建 Cete 管家。首屏可只读打开项目、整理材料或看两位智能体协作。鱼才码头按需添加智能体和团队模板。升级后沿用已有智能体、群聊和历史。在全新配置上，按名称或 ID 调用示例智能体的脚本需要先创建对应智能体。

- 输入框可切换项目、打开文件夹或回到托管目录。同一角色或群聊可按项目保留会话和手写约定。权限菜单只调整当前会话，选项取决于宿主。
- 点击交付文件可在侧栏查看文本、Markdown、CSV 和图片。回复下方列出已记录的文件改动和行数。逐文件核对差异并确认后可撤销或重新应用。仅支持主目录内完整记录的受支持文本，不涵盖终端、二进制文件或已有其他改动的版本。
- 更新后重启即可，原会话沿用原目录，不回填旧版本。桌面便携备份不携带项目绑定、会话授权、项目约定或文件快照。

- 在群消息下保存决策时，可补充决定依据和重新评估条件。新验收任务能回看原始委托文字，验收详情会提示执行人与验收人加载的共同群记忆条数。共享记录不等于独立佐证。
- 后台任务和验收各自检索。用户纠正和返工可生成待确认经验，保留来源与适用范围。记忆中心支持到期、修订、归纳、分歧处理和撤销。验收通过不能证明经验产生了收益。
- DSH 兼容范围和包名不变。升级前备份 Cete 数据，升级后重启。首次打开自动扩展 SQLite 结构。若降级，使用旧版本和升级前备份。旧任务不补链接，删除原消息后无法回看原文。
- 语义召回默认关闭，开启后相关性和时效判断可能产生额外调用。建议或自动写入下，任务经验提取与整理也可能使用后台模型。要停用这些后台分析，可选择手动写入或关闭后台模型。此次不启用研究采集。

### English

- Added opt-in Atlas quote recall for Chinese DMs. It checks corrections, supporting evidence and today's plans against saved quotes in this session and shows sources under replies. The upgrade leaves it off and requires no manual migration. Enable agreement learning and the background model in Memory preferences before trying it. In-chat reminders have a separate switch. Similar events may be confused. Use scheduled tasks for timed delivery. Turning off the preview restores previous retrieval. English-only chats, rooms and collaboration keep their existing retrieval.

- The sidebar now says in words and with an icon when an agent needs your approval, is working or failed to reply, and a failed agent's avatar stays slumped. Approval requests appear above the message box of the conversation and in the inbox, with the full command or change to review before you allow or deny. DSH's own approval prompt still works, and the first answer counts. Desktop no longer opens a system dialog. It sends a system notification when the window is in the background, and file writes can be allowed for the session.
- Stopping a reply pauses the messages queued behind it until you select **Resume sending**. Replies you stop and requests you deny no longer look like failures. The stop button in rooms now sits in the message box, as in direct chats.
- Mention several members in a room, joined by spaces, commas, `、`, 和 or "and", and they start replying at the same time. Each answers independently, and replies appear in the order you mentioned them. State an order to make them take turns, for example `@A draft it, then @B review it`. The later member reads the earlier result. Before you send, a line above the message box shows who will reply and whether they reply together, with one click to switch. Mentions no longer need an extra model call to pick speakers. A member whose work you only refer to, or whom you ask someone to message privately, does not reply.
- Roundtables now open with independent views given at the same time, followed by discussion in turn. Members who reply together still take turns running commands in a shared folder. One failure does not affect the others and can be retried by itself.
- Errors share one layout that states the cause and what you can do. The original message is under **Error details**. Failed replies without content no longer offer to be saved as a memory or skill.
- Editing an agent, room or team draft asks before Escape, a click outside or Cancel discards your changes. Clearing managed folders first shows the number, size and location of the files. Member names in messages line up with the text again.

- The thinking and tool steps of a reply are now one line that stays in the same place while the agent works and after it finishes. While working it shows the current action, the step and the time. Afterwards it shows the total time and what was done. Open it to see each step. Steps you open during a reply stay open.
- Select the model name in the message box to change the current agent's model and thinking level without leaving the conversation. The status now shows the default model Cete really uses. It used to show DSH's default. The DSH plugin has a single menu for the default model.
- The **Context** card below the message box states the conclusion first (plenty of room, filling up or almost full), and its rows add up to the total. In a longer conversation you can select **Summarize earlier messages** right there.
- The chat keeps its place when you fold or unfold the sidebar. It could scroll from the end to the middle before.
- An empty session now shows a single waterline with the agent floating on it. The corner of Crew Dock has a small pier with your own agents swimming below. Animations share three speeds.
- You have an avatar of your own in place of the grey icon. Select it at the bottom left and choose one of eight characters from the shore: a diver, captain, sea otter, penguin, seal, turtle, crab or gull. If your DSH account has a picture, it is used first and you can still switch. The choice is saved on this device.
- The overview of an agent no longer repeats the other tabs. It shows the next scheduled run, recent work, the files changed lately and the rooms it is in.
- In the English interface, common messages and errors from the host now appear in English.
- Without custom groups, rooms are listed directly under **Rooms**, not inside **Existing rooms**. Skill templates and code blocks use icon buttons, and code and tables match the page. Message actions appear when you point at a message, and always on touch screens.

- The first screen now starts by connecting a model. On Desktop, choose a provider, paste the key and test it right in the card. A key in the wrong format is explained on the spot. If you send before connecting, the waiting draft goes out as soon as the key works. The DSH plugin tells you where to enter it.
- Settings is now a page of its own, with **Back** and five sections (Model, Agent defaults, Appearance, Input & notifications, Data) on the left and centered content on the right. Every change saves automatically.
- New keyboard shortcuts open search, a new session and settings, and switch to the first nine agents or rooms. Search also jumps straight to agents and rooms. See the Guide for the full list. New messages no longer reorder the sidebar while the pointer is over it.
- Each action has one entry, and pages share one title bar and close with Escape. What moved:

  | Action | Before | Now |
  | --- | --- | --- |
  | Create an agent or room | Sidebar **More**, section **+** | Crew Dock |
  | Skills | Sidebar **More**, Settings → Skill center | Sidebar **More** |
  | Memory | **Memory** in the sidebar | Sidebar **More** |
  | Scheduled tasks | Sidebar **More** | A tab on the Inbox page |
  | Usage and budgets, Guide | Sidebar **More** | Profile menu at the bottom left |
  | Host tools | Sidebar **More** | Guide |
  | Model and connection | Settings → Model and connection | Settings → Model |
  | Semantic recall, tools, timeout and context | Settings → General | Settings → Agent defaults |
  | Language, sidebar layout, expanded execution details | Settings → General, Appearance and navigation | Settings → Appearance |
  | Tray, start at login, desktop notifications | Settings → Desktop and tools | Settings → Input & notifications |
  | Backup, storage and diagnostics | Settings → Storage and diagnostics | Settings → Data |

- Every agent has its own page in place of the pop-up editor, with five tabs: Overview, Memory, Files and access, Schedule and Instructions. Overview shows what it is doing and what needs you. A save bar appears after a change, and leaving with unsaved changes asks first. New agents and rooms still use a window.
- Crew Dock opens on the agents you have, with their state and last work. Every entry under **Hire** and **Team templates** opens the same preview: what it does, what it can touch and which agents it adds. Nothing is created until you select **Add**. Built-in agents and Board development used to be added at once. Agents you already have join a team as they are, without copies. New rooms go under **Existing rooms**, and the separate council group is gone.
- The top of the sidebar keeps New session, Search, Inbox and Crew Dock. Memory and Skills are under **More**, which stays open until you fold it.
- The sidebar no longer shows a session count next to an agent, only the arrow that expands the list. The total is in **View all** at the end of the list.
- Text sizes, corners and dialogs follow one scale, and all rows in the dock have the same height.
- Creature avatars no longer sit on a colored tile. Lists use one faint grey circle for all of them, so a long list of agents stays calm. A background you picked earlier now applies to the letter badge only. Orca gets a lighter body in dark mode, and Cete Butler has its own warm orange so the two are easy to tell apart.
- Room watch is now part of the Inbox. When a room's background task waits for your answer, pauses unexpectedly, loses a member or has a plan or review queued for 30 minutes, it appears under **Needs you** at the top of the Inbox, and the room shows the reason in the sidebar. You can answer questions right in the Inbox. The separate sidebar card is gone, and repeated revisions no longer raise a reminder. They remain in the task details.
- Starter prompts in an empty session are now a short list of tasks above the message box. Select **Show others** or **Hide these**, and bring them back under **Settings → Input & notifications**. The butler, agents and rooms each have their own.
- A relay written without the last @, such as "finally have Lumi sum up", no longer loses that step.
- When someone else reviews a delivery, the worker hands in the result alone, without its own review. On Windows, review plans avoid the multi-process test mode that the sandbox refuses, so correct work is no longer paused for it.

- Wording is now consistent: agent, room and session. "Team" only means a template, and "member" only means an agent in a room. An original session you never used stays hidden, and the permission menu merges duplicate choices and marks the default.

- New Desktop and DSH installations start with Cete Butler alone. Open a project read-only, organize notes or watch two agents work together from the welcome screen. Add agents and team templates on demand from Crew Dock. Upgrades preserve existing agents, rooms and history. Scripts targeting sample agents by name or ID must create those agents first on a fresh profile.

- Switch projects, open a folder or return to the managed workspace from the composer. Each agent or room can keep separate project conversations and user-written notes. The permission menu affects the current session only and reflects host capabilities.
- Open text, Markdown, CSV and image deliveries in the side panel. Recorded changes and line counts appear below replies. Review a diff and confirm undo or reapply per file. Only fully captured, supported text files in the primary folder qualify. Shell commands, binary files and diverged versions are excluded.
- Restart after upgrading. Existing conversations keep their directories and old versions are not backfilled. Desktop portable backups omit project bindings, session permissions, project notes and file snapshots.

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
- 从 v0.1.5 升级时，先让正在写文件的任务结束，再在 DSH 插件页更新 Cete 并按提示重启。无需手动迁移数据。源码用户可按[本地安装说明](docs/guide.md#安装)构建并安装。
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
- To upgrade from v0.1.5, let active file writes finish, update Cete in DSH Plugins and restart if prompted. No manual data migration is required. For source builds, follow the [local installation instructions](docs/guide.en.md#install).
- Reviews and revisions require additional model calls. Coverage is limited to the review plan and models can make mistakes. Chat and custom models can only review supplied content. The reply archive excludes workspace files. Pausing or requesting revisions does not undo writes.
