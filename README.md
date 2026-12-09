<div align="center">

<img src="icon.svg" alt="鲸集的母鲸与幼鲸标志" width="88" height="88">

# 鲸集 Cete

**DeepSeek Harness 里的多角色协作工作台。**

把开发、分析、编辑和复核交给不同角色。<br>
在一个团队房间追踪接力、工具调用与交付结果。

[![DSH](https://img.shields.io/badge/DSH-0.2.2--rc.5%20%E8%B5%B7-39748a?style=flat-square)](#安装)
[![License](https://img.shields.io/badge/license-MIT-39748a?style=flat-square)](LICENSE)

[安装](#安装) · [第一次使用](#第一次使用) · [工作区与技能](#工作区与技能) · [协作模式](#协作模式) · [验收记录](docs/verification.md) · [开发](#数据与开发)

</div>

<p align="center">
  <a href="docs/screenshots/code.gif"><img src="docs/screenshots/code.gif" alt="开发与验收角色交接" width="860"></a>
  <br><sub>真实 DSH Web · DeepSeek Flash · 点击查看动图</sub>
</p>

<table align="center">
  <thead><tr><th>项目</th><th>角色分工与交付</th><th>演示</th></tr></thead>
  <tbody>
    <tr><td>TypeScript 求和工具</td><td>开发鱼实现，测试鱼独立写测试并运行</td><td><a href="docs/screenshots/code.gif">@接力</a></td></tr>
    <tr><td>海草数据汇总</td><td>分析鱼读取 CSV 生成汇总，复核鱼独立复算</td><td><a href="docs/screenshots/data.gif">单轮与复算</a></td></tr>
    <tr><td>社区换书活动</td><td>编辑鱼撰写通知，校对鱼核对日期、场地和上限</td><td><a href="docs/screenshots/editorial.gif">圆桌</a></td></tr>
  </tbody>
</table>

## 安装

鲸集支持 DSH Web 与 Desktop。本轮录制与验收使用 **DSH 0.2.2-rc.5 Web**。

1. 准备 `dsh-cete-<版本>.tgz` 测试包。还没有测试包时，可展开下方步骤从源码构建。
2. 在 DSH 打开 **插件 → 添加插件**。在「包名或地址」输入宿主可访问的安装包绝对路径，然后点击 **安装**。
3. 按提示选择 **立即启用**，接着从左侧打开 **鲸集**。

<p align="center">
  <a href="docs/screenshots/install-in-dsh.gif"><img src="docs/screenshots/install-in-dsh.gif" alt="DSH 本地安装鲸集，启用插件并打开工作台" width="860"></a>
  <br><sub>在干净的 DSH Web 配置中录制 · 点击放大</sub>
</p>

<details>
<summary>从源码构建测试包</summary>

```bash
pnpm install --frozen-lockfile
bundle_dir="$(mktemp -d)"
version="$(node -p 'require("./package.json").version')"
pnpm pack --pack-destination "$bundle_dir"
printf '%s\n' "$bundle_dir/dsh-cete-$version.tgz"
```

Web 命令行也可以执行 `dsh plugin --profile web add "$bundle_dir/dsh-cete-$version.tgz"`，随后重启 Web 宿主。Desktop 在应用内安装到 Desktop 配置。

</details>

## 第一次使用

1. 打开侧栏的 **鲸集 → 模板与草稿**，选择「软件交付团队」，或描述需要的角色并检查模型生成的草稿。确认后一次创建团队及其成员。
2. 会改文件的角色选 **Agent** 并使用已在 DSH 配置好的模型。只做对话、分析或讨论的角色可以选 **Chat**。
3. 新建团队，按预期执行顺序选成员，填写团队工作目录。已有项目可提供绝对路径。
4. 发一条带验收结果的任务，例如「@开发鱼 写一个求和模块，完成后用 @ 点名测试鱼接力。测试需覆盖空数组、零和负数」。聊天区会展示当轮发言人、排队成员、回复和工具调用。

## 工作区与技能

| 配置 | 在哪里 | 影响范围 |
| --- | --- | --- |
| 团队工作目录 | 团队编辑器 | 此团队的 Agent 共用默认工作目录 |
| 角色工作目录 | Agent 编辑器 | 角色单独运行时使用 |
| 技能库 | 鲸集侧栏 → 设置 | 当前 鲸集实例可复用的文本说明 |
| 角色技能 | 智能体编辑器 | 由该角色在生成回复时使用，适用于 Chat 和 Agent |

空目录配置使用 鲸集管理的工作目录。项目文件与对话数据分别保存在配置的工作区和数据目录中。角色可通过技能复用交付格式、操作步骤和验收标准，权限由 DSH 宿主控制。团队工作目录为 Agent 提供默认路径，文件读写和命令权限取决于所在 DSH 配置的沙箱与审批策略。

## 项目模式

1. 在两个智能体的编辑页选择 **Agent** 与 DSH 模型，分别勾选研发（RD）和独立验收（QA）能力。角色名可以自由取。
2. 在鲸集侧栏新建项目，填写目标和可验证的验收条件，可选限定候选团队。
3. 选择 **创建并入队**。鲸集自动派工，研发交付后由另一位智能体验收指定版本。QA 退回的问题交给原研发修复，修复版重新排队验收。
4. 项目页显示负责人、等待对象、交付版本、工具步骤和验收证据，也可暂停、停止或继续。队列保存在本机。宿主重启时，排队工作继续排队，执行到一半的工作等待人工检查后恢复。

项目使用鲸集托管的独立目录。默认限制可在 **鲸集设置** 调整，每个项目可覆盖最大退回次数和总执行阶段数。项目调度由鲸集持久化，执行和工具权限沿用 DSH。

| 记忆 | 如何控制 |
| --- | --- |
| 角色记忆 | 在智能体编辑页填写、启用或清除，默认关闭，只用于该角色的项目阶段。项目也可以禁用角色记忆。 |
| 项目备忘 | 在项目设置维护，只用于该项目，可记录接口约定、复验命令或其他稳定约束。 |
| QA 记忆草稿 | 项目可选择启用。通过验收后，QA 可根据已核验的结果起草备忘。用户编辑并保存后才会成为项目记忆。 |

项目可配置从验收快照排除的相对路径，例如 `node_modules`；验收页可比较交付版本间哪些文件新增、删除或修改，并人工确认当前版本。阶段 token 由宿主提供，可填写单价估算成本。QA 检查必须对应当前交付版本，项目会拒绝验收过程中被修改的产物。版本快照最多读取 2,000 个文件、单个文件 4 MiB、总计 32 MiB。超出限制或发现符号链接时，需要整理目录后再继续。

## 协作模式

- **@接力** 适合有前后依赖的任务。用 `@角色名` 指定起点，角色再用 `@` 把任务交给下一位。
- **单轮** 适合依次评估或汇报。每位入选角色最多发言一次。
- **圆桌** 适合需要反复讨论的决策。角色可用 `[PASS]` 跳过，房间会在无人补充或达到发言上限时结束。
- **房间私信** 允许 Agent 临时向同房间角色查证，咨询结果可用于当前任务，独立聊天记录保持干净。

工作台支持文本和图片附件、通知排队状态、展开工具步骤与推理、停止当前运行和回看历史。图片输入需要所选模型支持。

打开智能体可分别查看与它的单聊和它在团队里的发言。团队发言保存在原房间，从智能体页可以回到房间查看上下文。智能体在单聊中使用该单聊的历史。

## 日常管理

- **历史搜索**在保存的私信和团队消息中查正文，可预览匹配消息及其前文。
- **记忆**可找到并管理角色私有指令、项目备忘和各项目的 QA 草稿。
- **定时任务**按分钟间隔发给指定角色或团队，可手动试跑并查看最近结果。DSH 宿主关闭时不会执行，恢复后将错过的多次执行合并为一次。运行记录保存在本机。团队中只有部分回复成功时，记录会显示「部分完成」和失败角色。这里统计的是回复状态，项目是否通过验收请查看验收证据。
- **宿主工具**展示 DSH 全局注册的工具。外部插件或 MCP 应用仍在 DSH 中配置，具体可用能力取决于 Agent 会话的权限和审批。

## 工具接口

| DSH 工具 | 用途 |
| --- | --- |
| `cete_status`、`cete_bot_list` | 查看运行状态、模型和团队 |
| `cete_bot_manage`、`cete_history` | 管理智能体和团队，回看最近消息 |
| `cete_ask`、`cete_ask_team` | 请求单个角色、房间或多角色。启用 DSH jobs 时支持后台运行 |
| `cete_attachment_upload`、`cete_attachment_download` | 保存附件、查看附件信息或文本预览 |

## 数据与开发

会话、角色和技能由鲸集保存在宿主本机。默认数据目录为 `$DSH_HOME/cete`，含角色、技能、历史、附件与 鲸集管理的工作区。选用自定义 OpenAI 兼容端点时，Chat 消息会发送给相应服务。Agent 使用 DSH 配置的模型和工具。备份时可复制数据目录及另行选择的项目目录。

自定义端点更换地址后，需要为新服务重新填写 API Key。宿主管理员也可在启动 DSH 时配置 `CETE_MODEL_ENV_BINDINGS`，用 JSON 将允许引用的环境变量名绑定到服务地址。例如 `{"MY_PROVIDER_API_KEY":"https://provider.example/v1"}`，再在角色编辑器填写变量名。鲸集只会读取地址匹配的变量。端点应使用最终服务地址，自定义请求会拒绝重定向。

开发需要 Node.js 22+ 和 pnpm。可通过链接安装到独立的 DSH profile 测试。

```bash
pnpm install --frozen-lockfile
pnpm run verify
dsh plugin --profile web add "link:$(pwd)"
dsh web
```

浏览器回归需使用装有候选包的独立 DSH Web profile。先运行 `pnpm exec playwright install chromium`，再用 DSH 启动时给出的本地地址运行 `CETE_WEB_URL="..." pnpm run test:browser`。测试会上传一份示例附件。真实模型与项目交付验收另见 [验收记录](docs/verification.md)。

开源许可见 [MIT License](LICENSE)。
