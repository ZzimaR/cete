# 开发 Cete

[English](CONTRIBUTING.en.md) · [Desktop 开发环境](apps/desktop/README.md) · [扩展与授权](apps/desktop/EXTENSIONS.md)

开发请用 Node.js 24 和 pnpm 11 或更新版本。

在仓库根目录运行以下命令。要一次装好整个工作区，只装某个子包会找不到本地模块。

```sh
git submodule update --init apps/desktop/official
pnpm install --frozen-lockfile
pnpm run desktop:dev
```

## 桌面插件

`apps/desktop/official` 是固定到指定提交的 [cete-plugins](https://github.com/ZzimaR/cete-plugins) 子模块。切换分支后按上面的命令同步。在插件仓库修改模板或适配器，修改清单后在该仓库执行 `pnpm run market:build` 和 `pnpm run market:check`。官方市场从插件仓库主分支分发。

子模块仅用于集成测试。桌面端包含发布公钥和通用运行时，不附带市场目录、订阅后台或插件页面。刷新市场时验证签名目录，点击安装后才按内容摘要下载所选文件。校验大小和 SHA-256 后限量解压，每次重启在本机复核签名和文件。禁止将签名私钥放入仓库。参见 [SDK 与发布指南](https://github.com/ZzimaR/cete-plugins/tree/main/plans#简体中文)。

浏览器界面在隔离来源的沙箱中运行，通过专属通道获取展示数据。纯界面插件禁止包含 Node 模块。原生后台需要发布者审核，可运行本机程序。每个后台使用独立的 Node 工作线程，减少意外共享，无法隔离恶意原生代码。禁止通过自定义市场源或本地文件夹加载原生插件。

## 目录结构

| 目录 | 内容 |
| --- | --- |
| `packages/contracts` | 共用的类型、设置、请求定义和内置智能体 |
| `packages/core` | 运行时：智能体、群聊、任务、记忆和存储 |
| `packages/workbench` | React 界面 |
| `apps/desktop` | Electron 应用，有自己的构建和测试，界面测试在 `test/ui/` |
| `test` | 各个包的单元测试，耗时较长的在 `long/` |
| `evals` | 调用付费模型的评测 |
| `docs` | 使用手册、专题说明和截图 |

根目录的 `package.json` 不发布，只放工作区命令。

DeepSeek Harness（DSH）插件在 [`dsh-plugin` 分支](https://github.com/ZzimaR/cete/tree/dsh-plugin)，那里有它自己的一份代码包、测试和发布流程。插件的改动和 `v*` 标签都放到那个分支。DSH 市场读取 `main` 根目录的 `icon.svg` 和 `screenshots.json`，所以这两个文件留在这里。

Windows 测试版使用 `apps/desktop/package.json` 中的版本号。版本改动合入 `main` 后，给对应提交推送标签，例如 `desktop-v0.1.0-beta.1`。GitHub Actions 会构建并测试安装包，再把同一份文件附到预发布草稿。发布前请检查草稿并试装附件。手动触发工作流只会构建和测试。

## 从哪里开始

| 想改的功能 | 入口 |
| --- | --- |
| Windows 窗口、托盘、进程通信、电脑操作 | [Desktop](apps/desktop/src) 的 `main/`、`preload/`、`worker/`、`extensions/` |
| 消息、会话、团队、角色、任务、记忆和技能页面 | [Workbench 地图](packages/workbench/README.md) 和 [features](packages/workbench/src/features) |
| 公共数据、请求参数、权限与服务商 | [Contracts](packages/contracts/src) |
| 群聊调度、后台交付、存储、授权 | [Core 地图](packages/core/README.md) |

桌面应用从 `@cete/workbench` 接入界面，从 `@cete/core/host` 接入运行时。界面与运行时通过 [共享契约](packages/contracts/src) 交流。只有 `apps/desktop` 接触 Electron。跨包使用显式导出，包内使用相对路径。添加内部文件无需改包的导出表。

## 一条消息怎么走

Cete 会为每位发言者组装本轮上下文。记忆提供相关信息，技能提供可复用的步骤，Agent 模式可以使用工具。

```mermaid
flowchart TD
    Entry["Cete 工作台<br/>私信 · 群聊 · 任务"]
    Routing["协作调度<br/>选择发言者 · 接棒 · 私下咨询"]
    Memory["记忆召回<br/>用户 · 智能体 · 群聊"]
    Standing["常驻上下文<br/>智能体设定 · 群备忘"]
    Skills["技能选择<br/>始终启用 · 智能匹配 · 手动调用"]
    Context["本轮上下文"]
    Run["Chat 或 Agent 执行"]
    Tools["工具<br/>工作区文件 · 命令 · 审批"]
    Replies["会话回复<br/>查看本轮加载的记忆和技能"]
    Inbox["后台任务结果<br/>任务中心 · 收件箱"]
    Entry --> Routing --> Context
    Memory --> Context
    Standing --> Context
    Skills --> Context
    Context --> Run
    Run --> Replies
    Run -->|"Agent 模式"| Tools
    Run -->|"派工"| Tasks["后台任务<br/>依赖关系 · 执行记录"]
    Tasks -->|"遇到分歧或待决定问题"| Routing
    Tasks -->|"按需"| Review["独立验收<br/>原稿与证据"]
    Review -->|"返工"| Tasks
    Review -->|"通过"| Delivery["交付回执"]
    Tasks -->|"无需验收"| Delivery
    Delivery --> Inbox
    Delivery -->|"通知负责人"| Routing
    Delivery -.->|"符合条件的公开验收记录"| Memory
```

工作台通过 `/api/cete/*` 连接工作进程里的 Runtime，并通过 SSE 接收运行事件。私信、群聊和定时运行共用同一个上下文构建器。结构化记忆由 SQLite FTS5 按作用域检索，后台委派和定时任务分别由任务服务和调度器管理。

群聊任务和工作室步骤共用执行器。每次协作记录负责人、取消状态和待发送的通知，进度由任务记录决定。执行与发布分开，重启后可以补发已保存的结果，避免重复执行命令。[运行时导览](packages/core/README.md)列出了决策、验收、交付和记忆各自的代码位置。

## 常见改动

- **增加一种配色**。在 [themes](packages/workbench/src/themes) 里按现有格式写一个文件，在同目录的 `index.ts` 注册。设置、正文、图表和托盘读取同一份列表。警告、成功、代码高亮这类颜色在 [shared.ts](packages/workbench/src/themes/shared.ts)，主题可以单独替换。样式文件只引用变量，写死颜色会让测试失败。只有修改默认配色的首屏背景或文字色，才需要同步 Desktop 的 [首屏 HTML](apps/desktop/src/renderer/index.html)。
- **增加一个已有偏好的选项**。例如“最近会话数”，只改 [recentSessionLimits](packages/workbench/src/preferences/workbenchPreferences.ts)。设置和侧栏共用选项，恢复偏好时也从中校验。新增设置分区时在 [settingsSections](packages/workbench/src/features/settings/ConfigPage.tsx) 定义标题、搜索词和渲染函数。
- **增加一个通用设置**。在 [settings.ts](packages/contracts/src/settings.ts) 写默认值、范围或选项，在 [AgentOptions](packages/workbench/src/features/settings/AgentOptions.tsx) 放控件。类型、校验和保存都从这份定义得出。
- **增加 API**。在 [route.ts](packages/contracts/src/route.ts) 命名路径，按需在 [requests.ts](packages/contracts/src/requests.ts) 定义请求。在 [服务端](packages/core/src/routes) 和 [客户端](packages/workbench/src/api) 的同名业务模块实现。服务端仍要校验输入、授权和会话范围。已有业务模块内无需另外注册路由。
- **增加服务商或工具**。兼容已有协议的服务商先看 [providers.ts](packages/contracts/src/providers.ts)。模型能力见 [reasoning.ts](packages/contracts/src/reasoning.ts)，密钥保留在宿主。协作工具先看 [Core 地图](packages/core/README.md)。外部 MCP 工具走 [Desktop 扩展接口](apps/desktop/EXTENSIONS.md)。

## 界面规范

按钮、尺寸、间距、状态和文案的写法见 [DESIGN.md](packages/workbench/DESIGN.md)（英文）。改界面前先读一遍。

## 测试界面

界面测试会用临时数据目录和预设回复打开构建好的桌面应用，不需要密钥，也不会碰你自己的数据。可以全部运行，也可以在构建后只跑指定的几项。

```sh
pnpm run desktop:test:ui
node apps/desktop/test/ui/run.mjs wizard memory
```

[真实模型评测](evals/README.md)会调用付费 API，不包含在 `pnpm run verify` 中。

## 专题资料

| 主题 | 文档 |
| --- | --- |
| 会话怎么存储和加锁 | [Session storage](docs/session-storage.md)（英文） |
| Cete Coda（鲸语）的检索、权限与回滚 | [实现说明](docs/coda.md) · [离线验证](evals/coda.md) |
| 团队模板、科研与数据报告流程、内部接口 | [工作室](docs/studios.md) |
| 用自己的程序检查任务结果 | [宿主接入](docs/delivery.md#宿主接入) |

## 提交前

运行 `pnpm run verify` 检查包边界、类型、构建和测试。改了界面时再运行 `pnpm run desktop:test:ui`。改动任务恢复、心跳或过期逻辑时，再运行 `pnpm run test:long`。各个部分要跑的检查见 [AGENTS.md](AGENTS.md#checks)，打包后的测试见 [Desktop 说明](apps/desktop/README.md)。

工作台界面文案使用英文作为源键（`t("...")`，同名不同义时可加 `ctx::` 前缀），在 `packages/workbench/src/i18n/zh-*.ts` 中填写简体中文翻译，并通过 `test/i18n-coverage.test.ts` 检查。运行时、后端及持久化数据中的中文消息继续通过 `en-host.ts` 和 `en-contracts.ts` 兼容。提示词、工具说明和工具返回结果使用英文。完整标准见 [AGENTS.md](AGENTS.md#standards)。

PR 短标题示例为 `feat(sessions): export chats / 导出会话`。用 [Conventional Commits](https://www.conventionalcommits.org/zh-hans/v1.0.0/) 的类型（`feat`、`fix`、`refactor`、`test`、`docs`、`ci` 或 `chore`）标明主要改动，括号内写涉及的模块。正文先英文后中文，说明行为变化、兼容性、验证方式和未跑的检查。界面改动附截图。一般无需列出设计灵感来源。请保留必要的署名和许可声明。不要提交密钥、真实用户配置或测试生成的工作区。
