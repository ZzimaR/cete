<div align="center">

<img src="icon.svg" alt="Cete 的母鲸与幼鲸标志" width="88" height="88">

# Cete

**简体中文** · [English](README.en.md)

**DeepSeek Harness 里的多角色协作工作台。**

把开发、调研、设计和复核交给不同角色。<br>
1 对 1 专家私信，或把多位角色拉进同一个**群聊**，共享工作区文件、群备忘与接力协作。

[![DSH 版本](https://img.shields.io/badge/DSH-%E2%89%A5%200.2.2--rc.5-39748a?style=flat-square)](#安装)
[![版本](https://img.shields.io/github/v/release/ZzimaR/dsh-cete?label=version&style=flat-square)](https://github.com/ZzimaR/dsh-cete/releases/latest)
[![许可](https://img.shields.io/badge/license-MIT-39748a?style=flat-square)](LICENSE)

[安装](#安装) · [功能演示](#功能演示) · [架构](#架构) · [协作模式](#协作模式) · [开发](#数据与开发)

</div>

<p align="center">
  <img src="docs/screenshots/software-feature.gif" alt="工程鱼修复看板排序并交给验收鱼在共享工作区补充回归测试" width="860">
  <br><strong>让任务看板记住排序。</strong> 工程鱼修复排序持久化，验收鱼补上首次打开、缓存损坏等情况的测试。在工作台外用 Node.js 运行，五项回归测试全部通过。
  <br><sub>DSH Web 实录 · deepseek-flash · 已缩短等待时间。</sub>
</p>

> [!NOTE]
> Cete 还在持续打磨中，界面与行为会继续调整。遇到问题或有想法，欢迎在 [Issues](https://github.com/ZzimaR/dsh-cete/issues/new/choose) 里反馈——用「Bug 报告 / 功能建议」模板带上环境与复现步骤会快很多；也欢迎直接提 PR。目前项目由我一人维护，难免有疏漏，感谢你的理解与包涵～

## 安装

需要 DeepSeek Harness `>= 0.2.2-rc.5 <0.3.0`，支持 DSH Web 与 Desktop。本文顶部可切换文档语言。工作台跟随 DSH「设置 → 通用」里的语言：简体中文或 English。

1. 在 DSH 中打开 **插件 → 添加插件**。
2. 在 **包名或地址** 中输入 `dsh-cete`（或搜索 **Cete**），点击 **安装**。
3. 安装后如果出现 **立即启用**，点击它；左侧导航出现 **Cete** 后即可打开。如果 DSH 提示重启，完全退出后重新打开。

<details>
<summary>从 GitHub Release 或源码本地安装</summary>

如果尚未在插件源中搜到，也可以在 **包名或地址** 中填写 [GitHub Releases](https://github.com/ZzimaR/dsh-cete/releases/latest) 的 `dsh-cete.tgz` 地址，或从源码构建测试包后本地安装：

```bash
pnpm install --frozen-lockfile
bundle_dir="$(mktemp -d)"
version="$(node -p 'require("./package.json").version')"
pnpm pack --pack-destination "$bundle_dir"
printf '%s\n' "$bundle_dir/dsh-cete-$version.tgz"
```

Web 命令行可执行 `dsh plugin --profile web add "$bundle_dir/dsh-cete-$version.tgz"`，随后重启 Web 宿主；Desktop 在应用内选择本地包或地址安装。

</details>

## 第一次使用

1. 在 DSH 侧栏打开 **Cete**，告诉 **Cete 管家** 你想组什么团队。也可以用侧栏的加号手动创建智能体和群聊。
2. 分析、讨论和写作选 **Chat**，需要操作文件或调用 DSH 工具时选 **Agent**。
3. 在左侧 **智能体** 列表打开一对一私信，或在 **群聊** 列表进入团队工作区。群聊中可以用 `@角色名` 指定第一位成员，也可以让 Cete 按意图选择。

## 功能演示

以下演示均在 DSH Web 中使用 deepseek-flash 实录。角色按任务配置，回复和工具调用来自实际运行，动图省略了部分等待过程。

### 1. 对话建队，找专家私信

让 Cete 管家建好视频组，再私信口播鱼，请它为同一条视频写问题式和反差式两个开场。
<details>
<summary>对话建队示例</summary>
<p align="center">
  <img src="docs/screenshots/dm.gif" alt="Cete 管家创建视频创作室与四个角色，用户私信口播鱼比较两个开场" width="860">
</p>
</details>

### 2. 让团队在共享工作区接力

脚本鱼把初稿写进共享工作区。审片鱼读到第二镜需要切换机位，给出同机位拍法并交回改稿。打开 **群聊面板** 可以看到修订后的脚本文件。
<details>
<summary>共享工作区接力示例</summary>
<p align="center">
  <img src="docs/screenshots/team-relay.gif" alt="脚本鱼写文件，审片鱼读稿提出修订，脚本鱼按意见改写同一份文件" width="860">
</p>
</details>

### 3. 总管协调：复核 A/B 测试

下单率涨了 20%，今晚全量上线吗？产品鱼请分析鱼核算整体涨幅。复核鱼按设备拆开一看，手机和电脑端的下单率都降了。群备忘使用示例数据。
<details>
<summary>A/B 测试复核示例</summary>
<p align="center">
  <img src="docs/screenshots/team-coordinator.gif" alt="产品鱼担任总管，分别请分析鱼和复核鱼核对 A/B 测试，最终建议暂缓上线。" width="860">
</p>
</details>

### 4. 保存记忆，并在下一轮找回来

在 **记忆中心** 保存「视频默认无声播放，关键信息要写在屏上字幕里」。下一轮让审校鱼设计结尾，它会给出画面和字幕。在回复下方展开上下文，可以看到这一条记忆被召回。也可以直接从消息选择 **保存为记忆**。
<details>
<summary>记忆示例</summary>
<p align="center">
  <img src="docs/screenshots/memory.gif" alt="保存无声播放的字幕偏好，随后查看结尾设计和召回的记忆" width="860">
</p>
</details>

- **用户记忆**保存跨会话的偏好，例如视频默认无声播放。
- **角色记忆**保存某位专家积累的经验。
- **群聊记忆**保存当前群聊的决定。如果一项要求需要全体成员每轮都看到，可以写进群聊面板的 **群备忘**。

### 5. 把拍摄格式变成技能

用 `/分镜表` 把三个粗略动作排成「时段、画面、口播」三列，让每段台词对齐可拍的画面。可在 **技能中心** 创建、安装模板或导入 `SKILL.md`，也可在角色的 **模型与技能** 中绑定常用技能。
<details>
<summary>分镜表技能示例</summary>
<p align="center">
  <img src="docs/screenshots/skills.gif" alt="查看分镜表技能，通过斜杠调用，再检查本轮加载记录" width="860">
</p>
</details>


### 6. 后台派发，稍后收结果

在 **任务中心** 请审校鱼比较两个候选标题，等待时切回聊天。回到 **收件箱** 可以看到它推荐哪一个，以及为什么观众在两秒内能看懂。

群聊顶部的 **群聊默认** 决定平时谁来回答、如何协作。直接发送就会沿用这个设置。要临时安排工作，点输入框的 **＋**。选 **后台并行** 可让点名成员同时开工。选 **后台接力** 时，把成员写在消息开头，例如 `@开发 @测试 修复并验收登录流程`，测试会等开发成功完成后启动。选 **本次由总管带队** 可让首位群成员分工并汇总。点击输入框里的安排标签可以取消，发送成功后也会自动恢复群聊默认。

工作台提交的消息由宿主保存。刷新后可以查看、编辑、删除或优先发送待发消息。优先发送不会打断当前工作。原生 Agent 忙碌时会等待空闲，同一成员在不同群中也会依次处理。宿主中断后，已开始但结果未知的消息需要核对历史后手动重发。

- 普通 `@开发` 会发起独立对话。对具体工作补充要求时，请使用 **插话** 或 `@开发 task-编号 补充要求`。
- 发 `@开发 进度怎么样？` 查看进度，也可以用任务旁的 **插话** 补充要求。
- 发 `@开发 先停一下` 暂停，发 `@开发 恢复` 继续。恢复会启动新一轮执行，沿用原任务、补充要求和已有工作区文件。下游任务在暂停期间继续等待。
- 发 `@开发 取消` 会终止任务和等待它的下游任务。成员有多个任务时，按群聊提示指定任务编号，或直接使用任务卡片。
<details>
<summary>后台派发示例</summary>
<p align="center">
  <img src="docs/screenshots/task-inbox.gif" alt="后台比较两个视频标题，切回对话，再从收件箱查看选择依据" width="860">
</p>
</details>

<details>
<summary>工作区、记忆和技能的配置入口</summary>

| 配置 | 在哪里 | 影响范围 |
| --- | --- | --- |
| 共享工作目录 | 群聊面板 / 群聊编辑器 | 当前群聊内的 Agent |
| 角色工作目录 | 智能体编辑器 → 高级设置 | 该角色的单独私信 |
| 群备忘 | 群聊面板 / 群聊编辑器 | 当前群聊的全体成员 |
| 角色长期记忆 | 智能体编辑器 → 高级设置 | 当前角色，群聊可以控制是否使用 |
| 技能绑定 | 智能体编辑器 → 模型与技能 | 始终启用、智能匹配或手动调用 |

工作目录留空时使用 Cete 托管目录。文件和命令权限由 DSH 沙箱与审批策略控制。群聊面板也可以直接点名或私信成员。

在「智能体编辑器 → 高级设置 → 执行权限」中，可以为每个原生 Agent 单独选择 DSH 权限。默认跟随 DSH，也可选择宿主提供的「仅可查看」「工作区内修改」「完全权限」。安装并启用对应插件后才会出现「自动审查」。完全权限允许修改工作区外的文件且无需 DSH 审批，自动审查则在完全访问沙箱下由插件处理审批。禁用工具列表仍然生效。

设置只影响该角色后续新建的会话，包括私信、群聊发言、协作和后台任务。群聊共享工作目录，成员各自使用自己的执行权限。若已选预设不可用，Cete 会阻止该次执行，直到恢复插件或重新选择权限。

- **宿主重启**后，若上一次发送仍持有租约，工作台会显示剩余等待时间。原宿主续租后可继续停止该任务。租约到期后，Cete 将中断的消息留给你核对，只自动发送尚未开始的消息。
- **终端启动失败**时，Windows 上的 `SetNamedSecurityInfoW (Win32 5)` 表示 DSH 在准备目录权限时被拒绝，即使文件仍能读写。展开工具详情核对报错路径。点击消息上的「检查执行权限」，纯查询可试「仅可查看」。需要写入时，检查绑定目录和临时目录的 Windows 权限，或改用托管目录。群聊请从「群工作目录」检查共享路径。Cete 不会自动提权或重试。改用托管目录不会自动迁移原有文件。
- **测试子进程被拒绝**时，若脚本直接运行 `node --test`，且当前 Node 支持，可以保留原测试参数并用 `node --test --test-isolation=none` 单独排查。单进程结果不能证明默认多进程测试通过。

</details>

## 架构

Cete 会为每位发言者组装本轮上下文。记忆提供相关信息，技能提供可复用的步骤，Agent 模式调用 DSH 工具。

```mermaid
flowchart TD
    Entry["Cete 工作台<br/>私信 · 群聊 · 任务"]
    Routing["协作调度<br/>选择发言者 · 接棒 · 私下咨询"]
    Memory["记忆召回<br/>用户 · 角色 · 群聊"]
    Standing["常驻上下文<br/>角色设定 · 群备忘"]
    Skills["技能选择<br/>始终启用 · 智能匹配 · 手动调用"]
    Context["本轮上下文"]
    Run["Chat 或 Agent 执行"]
    Tools["DSH 工具<br/>工作区文件 · 命令 · 审批"]
    Replies["会话回复<br/>查看本轮加载的记忆和技能"]
    Inbox["后台任务结果<br/>任务中心 · 收件箱"]
    Entry --> Routing --> Context
    Memory --> Context
    Standing --> Context
    Skills --> Context
    Context --> Run
    Run --> Replies
    Run -->|"Agent 模式"| Tools
    Run -->|"后台任务"| Inbox
```

## 协作模式

| 模式 | 什么时候用 |
| --- | --- |
| **总管统筹** | 把完整任务交给首位成员，由总管通过 `cete_handoff` 拆分任务并汇总结果。 |
| **智能协作** | 由 Cete 按意图选择成员，或用 `@角色名` 指定起点。有先后依赖时，成员可以显式交接下一次公开发言。 |
| **多轮圆桌** | 让成员就同一问题多轮讨论，成员没有补充时可以用 `[PASS]` 跳过。 |
| **单轮发言** | 让入选成员按顺序各回复一次，适合收集意见和逐项汇报。 |

成员可以用 `cete_dm` 私下向队友查证，当前任务可以使用咨询结果。公开回复里的角色提及可点击，方便直接打开角色对话。

工作台支持文本与图片附件、排队与接力状态提示、展开工具步骤与思考过程、停止当前运行、**长上下文压缩**、**单轮思考超时（10–1800 秒）**与**断点续跑**（仅重试失败或中断的发言人，不清空同组已完成回复）。图片输入需要所选模型支持。

打开单个智能体可切换 **消息** 与 **团队动态** 两个标签，分别查看与它的单聊和它在各个群聊中的发言；从团队动态可直接跳回原群聊查看完整上下文。

## 日常管理

在 **设置 → 通用设置 → 消息显示** 中，可以开启「默认展开执行过程和用量」。私聊和群聊将默认在正文上方展示工具记录，在下方展示模型、耗时及可用的输入和输出 Token 数。此偏好自动保存在当前浏览器，单条回复仍可独立展开或收起。

- **历史搜索**：在保存的单聊和群聊消息中全文检索正文，可预览匹配消息及上下文并直接跳转会话。
- **定时任务**：支持按**分钟间隔**或标准 5 段 **Cron 表达式**（如 `0 9 * * *`）向指定角色或群聊发送任务，最多 4 路并发，可手动试跑并查看运行记录。DSH 宿主关闭时不会执行，恢复后将错过的多次执行合并为一次。群聊中只有部分回复成功时，记录会显示「部分完成」与失败角色。
- **宿主工具**：展示 DSH 全局注册的工具。外部插件或 MCP 应用仍在 DSH 中配置，具体可用能力取决于 Agent 会话的权限和审批。

## 工具接口

| DSH 工具 | 用途 |
| --- | --- |
| `cete_status`、`cete_bot_list` | 查看运行状态、模型和群聊 |
| `cete_bot_manage`、`cete_history` | 管理智能体和群聊，回看最近消息 |
| `cete_ask`、`cete_ask_team` | 请求单个角色、群聊或多角色。启用 DSH jobs 时支持后台运行 |
| `cete_attachment_upload`、`cete_attachment_download` | 保存附件、查看附件信息或文本预览 |

## 数据与开发

工作台通过 `/api/cete/*` 连接宿主上的 Cete Runtime，并通过 SSE 接收运行事件。Runtime 使用同一个上下文构建器为私信、群聊和定时运行加载记忆与技能。结构化记忆由 SQLite FTS5 按作用域检索，后台委派和定时任务分别由任务服务和调度器管理。

会话、角色、技能和群备忘由 Cete 保存在宿主本机，默认数据目录为 `$DSH_HOME/cete`，含角色、技能、历史、附件与 Cete 管理的工作区。选用自定义 OpenAI 兼容端点时，Chat 消息会发送给相应服务；Agent 使用 DSH 配置的模型和工具。备份时可复制数据目录及另行绑定的本地目录。

自定义端点更换地址后，需要为新服务重新填写 API Key。宿主管理员也可在启动 DSH 时配置 `CETE_MODEL_ENV_BINDINGS`，用 JSON 将允许引用的环境变量名绑定到服务地址（例如 `{"MY_PROVIDER_API_KEY":"https://provider.example/v1"}`），再在角色编辑器填写变量名。Cete 只会读取地址匹配的变量；端点应使用最终服务地址，自定义请求会拒绝重定向。

开发需要 Node.js 22+ 和 pnpm，可通过链接安装到独立的 DSH profile 测试：

```bash
pnpm install --frozen-lockfile
pnpm run verify
dsh plugin --profile web add "link:$(pwd)"
dsh web
```

浏览器回归需使用装有候选包的独立 DSH Web profile。先运行 `pnpm exec playwright install chromium`，再用 DSH 启动时给出的本地地址运行 `CETE_WEB_URL="..." pnpm run test:browser`。

开源许可见 [MIT License](LICENSE)。
