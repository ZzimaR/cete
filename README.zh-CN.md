<div align="center">

<img src="icon.svg" alt="鲸集的母鲸与幼鲸标志" width="88" height="88">

# 鲸集 Cete

[English](README.md) · **简体中文**

**DeepSeek Harness 里的多角色协作工作台。**

把开发、调研、设计和复核交给不同角色。<br>
1 对 1 专家私信，或把多位角色拉进同一个**项目频道**，共享工作区文件、项目备忘与接力协作。

[![DSH 版本](https://img.shields.io/badge/DSH-%E2%89%A5%200.2.2--rc.5-39748a?style=flat-square)](#安装)
[![版本](https://img.shields.io/github/v/release/ZzimaR/dsh-cete?label=version&style=flat-square)](https://github.com/ZzimaR/dsh-cete/releases/latest)
[![许可](https://img.shields.io/badge/license-MIT-39748a?style=flat-square)](LICENSE)

[安装](#安装) · [第一次使用](#第一次使用) · [协作模式](#协作模式) · [项目频道与记忆](#项目频道与记忆) · [日常管理](#日常管理) · [数据与开发](#数据与开发)

</div>

> [!NOTE]
> 鲸集还在持续打磨中，界面与行为会继续调整。遇到问题或有想法，欢迎在 [Issues](https://github.com/ZzimaR/dsh-cete/issues/new/choose) 里反馈——用「Bug 报告 / 功能建议」模板带上环境与复现步骤会快很多；也欢迎直接提 PR。目前项目由我一人维护，难免有疏漏，感谢你的理解与包涵～

<p align="center">
  <a href="docs/screenshots/team-coordinator.gif"><img src="docs/screenshots/team-coordinator.gif" alt="鲸集总管统筹协作演示：产品经理自动派工给设计师与增长顾问并汇总决策" width="860"></a>
  <br><sub>浅色主题 · 真实 DSH Web · DeepSeek Flash · 点击查看原图</sub>
</p>

## 功能演示

| 场景 | 亮点 | 动图 | 静态图 |
| --- | --- | --- | --- |
| **私信与鲸集管家** | 内置「鲸集管家」对话建队；1 对 1 专家单聊支持思考过程、附件与团队动态回看 | [查看动图](docs/screenshots/dm.gif) | [查看截图](docs/screenshots/dm.png) |
| **项目频道 · 总管统筹** | 首位成员作为总管接单，自动 `@` 派工给多角色并在最后输出结构化汇总 | [查看动图](docs/screenshots/team-coordinator.gif) | [查看截图](docs/screenshots/team-coordinator.png) |
| **项目频道 · @接力交付** | 开发鱼调用 DSH 原生文件/终端工具写代码，点名测试鱼独立写测试并运行验收 | [查看动图](docs/screenshots/team-relay.gif) | [查看截图](docs/screenshots/team-relay.png) |

## 安装

需要 DeepSeek Harness `>= 0.2.2-rc.5 <0.3.0`，支持 DSH Web 与 Desktop。本文顶部可切换文档语言。插件工作台目前主要使用简体中文，切换 DSH 的语言后仍会看到中文工作台文案。

1. 在 DSH 中打开 **插件 → 添加插件**。
2. 在 **包名或地址** 中输入 `dsh-cete`（或搜索 **鲸集 / dsh-cete**），点击 **安装**。
3. 安装后如果出现 **立即启用**，点击它；左侧导航出现 **鲸集** 后即可打开。如果 DSH 提示重启，完全退出后重新打开。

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

鲸集采用简洁的两层结构：**智能体**（1 对 1 私信）+ **项目**（多人聊天频道）。

1. **直接找鲸集管家**：点开左侧导航的 **鲸集**，顶栏第一个图标就是内置的 **鲸集管家**。可以直接点快捷卡片或用自然语言告诉它你想建什么角色或项目频道，它会自动帮你配好分工。
2. **或用模板与草稿**：点顶栏第二个图标打开 **模板与草稿**，可直接选用预设模板（调研分析、内容审校、软件交付），或用自然语言生成可编辑的草稿，确认后一次创建。
3. **选择运行模式**：需要读写文件或跑命令的角色选 **Agent**（使用 DSH 已配置的模型与原生工具）；只做咨询、讨论或审校的角色选 **Chat**，响应更快也更省 token。
4. **开始私信或项目协作**：打开任意智能体即可 1 对 1 私信；打开项目频道即可直接派发任务，例如「`@开发鱼` 写一个求和模块，完成后 `@测试鱼` 独立写测试并运行复核」。

## 协作模式

- **总管统筹（总管）**：首位成员作为总管先接单，自动用 `@同事` 拆解派工，最后统一汇总结论。
- **@接力互聊（@接力）**：适合有前后依赖的任务。用 `@角色名` 指定起点，角色再用 `@` 把任务交给下一位。
- **多轮圆桌（圆桌）**：适合需要反复碰撞观点的讨论。角色可用 `[PASS]` 跳过，无人补充或达到发言上限时结束。
- **单轮发言（单轮）**：适合依次评估或汇报。每位入选角色依次发言一次，不触发后续接力。
- **频道内私信（`cete_dm`）**：允许 Agent 临时向同频道成员查证，咨询结果可用于当前任务，独立聊天记录保持干净。

工作台支持文本与图片附件、排队与接力状态提示、展开工具步骤与思考过程、停止当前运行、**长上下文压缩**、**单轮思考超时（10–1800 秒）**与**断点续跑**（仅重试失败或中断的发言人，不清空同组已完成回复）。图片输入需要所选模型支持。

打开单个智能体可切换 **消息** 与 **团队动态** 两个标签，分别查看与它的单聊和它在各个项目频道中的发言；从团队动态可直接跳回原频道查看完整上下文。

## 项目频道与记忆

每个项目都是一个专属多人聊天频道。点击频道右上角的 **「项目面板」** 可展开轻量抽屉，随时管理：

- **项目备忘（频道共享记忆）**：记录项目目标、背景约束、技术栈或已拍板的决定，本频道每位成员回复时都会自动参考。
- **共享工作区与文件**：查看当前项目绑定的本地目录（或鲸集托管目录）与目录文件清单，频道内的 Agent 成员共享同一工作区。
- **项目成员**：一键 `@点名`、私信单个成员或调整协作模式。

| 配置 | 在哪里 | 影响范围 |
| --- | --- | --- |
| 项目工作目录 | 项目编辑器 / 项目面板 | 本项目频道的 Agent 共用默认工作目录 |
| 角色工作目录 | 智能体编辑器 → 高级设置 | 角色单独私信运行时使用 |
| 角色记忆 | 智能体编辑器 → 高级设置 | 启用后对该角色的**单聊与所有项目频道**均生效 |
| 项目备忘 | 项目面板 / 项目编辑器 | 仅对当前项目频道生效，频道内所有成员共享 |
| 技能库与模板 | 鲸集侧栏 → 设置 | 当前鲸集实例可复用的文本说明（内置深度调研、文案润色、会议纪要、数据分析、结构化总结、代码评审等模板） |
| 角色技能 | 智能体编辑器 → 模型与技能 | 由该角色在生成回复时使用，适用于 Chat 和 Agent |

空目录配置使用鲸集管理的工作目录。文件读写和命令权限始终取决于所在 DSH 配置的沙箱与审批策略。

## 日常管理

- **历史搜索**：在保存的单聊和项目频道消息中全文检索正文，可预览匹配消息及上下文并直接跳转会话。
- **记忆**：集中查看并管理所有**角色记忆**和各频道的**项目备忘**。
- **定时任务**：支持按**分钟间隔**或标准 5 段 **Cron 表达式**（如 `0 9 * * *`）向指定角色或项目频道发送任务，最多 4 路并发，可手动试跑并查看运行记录。DSH 宿主关闭时不会执行，恢复后将错过的多次执行合并为一次。频道中只有部分回复成功时，记录会显示「部分完成」与失败角色。
- **宿主工具**：展示 DSH 全局注册的工具。外部插件或 MCP 应用仍在 DSH 中配置，具体可用能力取决于 Agent 会话的权限和审批。

## 工具接口

| DSH 工具 | 用途 |
| --- | --- |
| `cete_status`、`cete_bot_list` | 查看运行状态、模型和项目频道 |
| `cete_bot_manage`、`cete_history` | 管理智能体和项目频道，回看最近消息 |
| `cete_ask`、`cete_ask_team` | 请求单个角色、项目频道或多角色。启用 DSH jobs 时支持后台运行 |
| `cete_attachment_upload`、`cete_attachment_download` | 保存附件、查看附件信息或文本预览 |

## 数据与开发

会话、角色、技能和项目备忘由鲸集保存在宿主本机，默认数据目录为 `$DSH_HOME/cete`，含角色、技能、历史、附件与鲸集管理的工作区。选用自定义 OpenAI 兼容端点时，Chat 消息会发送给相应服务；Agent 使用 DSH 配置的模型和工具。备份时可复制数据目录及另行绑定的项目目录。

自定义端点更换地址后，需要为新服务重新填写 API Key。宿主管理员也可在启动 DSH 时配置 `CETE_MODEL_ENV_BINDINGS`，用 JSON 将允许引用的环境变量名绑定到服务地址（例如 `{"MY_PROVIDER_API_KEY":"https://provider.example/v1"}`），再在角色编辑器填写变量名。鲸集只会读取地址匹配的变量；端点应使用最终服务地址，自定义请求会拒绝重定向。

开发需要 Node.js 22+ 和 pnpm，可通过链接安装到独立的 DSH profile 测试：

```bash
pnpm install --frozen-lockfile
pnpm run verify
dsh plugin --profile web add "link:$(pwd)"
dsh web
```

浏览器回归需使用装有候选包的独立 DSH Web profile。先运行 `pnpm exec playwright install chromium`，再用 DSH 启动时给出的本地地址运行 `CETE_WEB_URL="..." pnpm run test:browser`。真实模型验收记录另见 [验收记录](docs/verification.md)。

开源许可见 [MIT License](LICENSE)。
