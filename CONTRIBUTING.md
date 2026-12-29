# 开发 Cete

[English](CONTRIBUTING.en.md) · [Desktop 开发环境](apps/desktop/README.md) · [扩展与授权](apps/desktop/EXTENSIONS.md)

开发请用 Node.js 24 和 pnpm 11 或更新版本。插件最低支持 Node.js 22，自动检查会两个版本都跑。

在仓库根目录运行以下命令。要一次装好整个工作区，只装某个子包会找不到本地模块。

```sh
pnpm install --frozen-lockfile
pnpm run desktop:dev
```

## 目录结构

| 目录 | 内容 |
| --- | --- |
| `packages/contracts` | 共用的类型、设置、请求定义和内置智能体 |
| `packages/core` | 桌面版和插件共用的运行时 |
| `packages/workbench` | 两端共用的 React 界面 |
| `packages/dsh-plugin` | 对外发布的 `dsh-cete` 包 |
| `apps/desktop` | Electron 应用，有自己的构建和测试 |
| `test` | 单元测试，浏览器测试在 `browser/`，耗时较长的在 `long/` |
| `evals` | 调用付费模型的评测 |
| `docs` | 使用手册、专题说明和截图 |

根目录的 `package.json` 不发布，只放工作区命令。发布用的清单是 `packages/dsh-plugin/package.json`。DSH 市场读取根目录的 `icon.svg` 和 `screenshots.json`。

## 从哪里开始

| 想改的功能 | 入口 |
| --- | --- |
| Windows 窗口、托盘、进程通信、电脑操作 | [Desktop](apps/desktop/src) 的 `main/`、`preload/`、`worker/`、`extensions/` |
| DSH 的注入服务、工具卡、插件打包 | [dsh-plugin](packages/dsh-plugin) 的 `src/adapter.ts`、`src/ToolCard.tsx` 和 `tsdown.config.ts` |
| 消息、会话、团队、角色、任务、记忆和技能页面 | [Workbench 地图](packages/workbench/README.md) 和 [features](packages/workbench/src/features) |
| 公共数据、请求参数、权限与服务商 | [Contracts](packages/contracts/src) |
| 群聊调度、后台交付、存储、授权 | [Core 地图](packages/core/README.md) |

两端共用一套 React 界面和一套运行时。宿主从 `@cete/workbench` 和 `@cete/core/host` 接入。界面与运行时通过 [共享契约](packages/contracts/src) 交流。只有宿主适配器负责接入 Electron 或 DSH。跨包使用显式导出，包内使用相对路径。添加内部文件无需改包的导出表。

## 一条消息怎么走

Cete 会为每位发言者组装本轮上下文。记忆提供相关信息，技能提供可复用的步骤，Agent 模式调用 DSH 工具。

```mermaid
flowchart TD
    Entry["Cete 工作台<br/>私信 · 群聊 · 任务"]
    Routing["协作调度<br/>选择发言者 · 接棒 · 私下咨询"]
    Memory["记忆召回<br/>用户 · 智能体 · 群聊"]
    Standing["常驻上下文<br/>智能体设定 · 群备忘"]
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

工作台通过 `/api/cete/*` 连接宿主上的 Runtime，并通过 SSE 接收运行事件。私信、群聊和定时运行共用同一个上下文构建器。结构化记忆由 SQLite FTS5 按作用域检索，后台委派和定时任务分别由任务服务和调度器管理。

## 常见改动

- **增加一种配色**。在 [themes](packages/workbench/src/themes) 里按现有格式写一个文件，在同目录的 `index.ts` 注册。设置、正文、图表和托盘读取同一份列表。警告、成功、代码高亮这类颜色在 [shared.ts](packages/workbench/src/themes/shared.ts)，主题可以单独替换。样式文件只引用变量，写死颜色会让测试失败。只有修改默认配色的首屏背景或文字色，才需要同步 Desktop 的 [首屏 HTML](apps/desktop/src/renderer/index.html)。
- **增加一个已有偏好的选项**。例如“最近会话数”，只改 [recentSessionLimits](packages/workbench/src/preferences/workbenchPreferences.ts)。设置和侧栏共用选项，恢复偏好时也从中校验。新增设置分区时在 [settingsSections](packages/workbench/src/features/settings/ConfigPage.tsx) 定义标题、搜索词和渲染函数。
- **增加一个通用设置**。在 [settings.ts](packages/contracts/src/settings.ts) 写默认值、范围或选项，在 [插件配置](packages/dsh-plugin/src/config.ts) 写说明，在 [AgentOptions](packages/workbench/src/features/settings/AgentOptions.tsx) 放控件。类型、校验和桌面版的保存都从这份定义得出。
- **增加 API**。在 [route.ts](packages/contracts/src/route.ts) 命名路径，按需在 [requests.ts](packages/contracts/src/requests.ts) 定义请求。在 [服务端](packages/core/src/routes) 和 [客户端](packages/workbench/src/api) 的同名业务模块实现。服务端仍要校验输入、授权和会话范围。已有业务模块内无需重新注册宿主路由。新增业务模块才需要接入两端的组合入口。
- **增加服务商或工具**。兼容已有协议的服务商先看 [providers.ts](packages/contracts/src/providers.ts)。模型能力见 [reasoning.ts](packages/contracts/src/reasoning.ts)，密钥保留在宿主。协作工具先看 [Core 地图](packages/core/README.md)。外部 MCP 工具走 [Desktop 扩展接口](apps/desktop/EXTENSIONS.md)。

## 调试 DSH 插件

先构建，再把插件链接到一个独立的 DSH Web 环境。改动代码后重新构建并重启 DSH。

```bash
pnpm run build
dsh plugin --profile web add "link:$(pwd)/packages/dsh-plugin"
dsh web
```

浏览器回归要用单独的测试环境，不要用自己日常的数据。安装一次 Chromium，再填入 DSH 启动时显示的本地地址。

```bash
pnpm exec playwright install chromium
CETE_WEB_URL="..." pnpm run test:browser
CETE_WEB_URL="..." node test/browser/wizard.mjs
```

[真实模型评测](evals/README.md)会调用付费 API，不包含在 `pnpm run verify` 中。

## 专题资料

| 主题 | 文档 |
| --- | --- |
| 会话怎么存储和加锁 | [Session storage](docs/session-storage.md)（英文） |
| Atlas 原话记忆的设计、限制和测试记录 | [Atlas Value](docs/atlas-value.md)（中文） |
| 团队目标接口，开发中，界面还没有入口 | [Goal](docs/goals.md)（中文） |
| 科研与数据工作室接口，开发中，界面还没有入口 | [Studio](docs/studios.md)（中文） |
| 用自己的程序检查任务结果 | [宿主接入](docs/delivery.md#宿主接入) |

## 提交前

运行 `pnpm run verify:all` 检查包边界、类型、插件与 Desktop 构建和测试。改动任务恢复、心跳或过期逻辑时，再运行 `pnpm run test:long`。插件测试会加载构建产物，单独运行测试前需要先构建。浏览器和 Windows 测试的环境见 [AGENTS.md](AGENTS.md#checks) 和 [Desktop 说明](apps/desktop/README.md)。

界面文案使用简体中文，英语翻译放在 [i18n](packages/workbench/src/i18n) 对应的词表。提示词、工具说明和工具返回结果使用英文。完整标准见 [AGENTS.md](AGENTS.md#standards)。

PR 短标题示例为 `feat(sessions): export chats / 导出会话`。用 [Conventional Commits](https://www.conventionalcommits.org/zh-hans/v1.0.0/) 的类型（`feat`、`fix`、`refactor`、`test`、`docs`、`ci` 或 `chore`）标明主要改动，括号内写涉及的模块。正文先英文后中文，说明行为变化、兼容性、验证方式和未跑的检查。界面改动附截图。一般无需列出设计灵感来源。请保留必要的署名和许可声明。不要提交密钥、真实用户配置或测试生成的工作区。
