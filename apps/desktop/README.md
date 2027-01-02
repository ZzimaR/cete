# Cete Desktop

[English](#english) · [可选的 MCP、网页读取和 Windows 操作](EXTENSIONS.md)

以下说明适用于 Windows x64。其他平台暂未提供安装包。

[启动](#启动) · [连接模型](#连接模型) · [会话和草稿](#会话和草稿) · [托盘和窗口](#托盘任务栏和窗口) · [终端和浏览器](#终端和浏览器) · [文件权限](#文件权限) · [数据和备份](#数据和备份) · [开发和测试](#开发和测试)

## 启动

### Windows 安装包

从[桌面版发布页](https://github.com/ZzimaR/cete/releases?q=desktop-v)下载 `Cete-Setup-…-win-x64.exe`。从托盘退出正在运行的 Cete，再运行安装包。安装后可从「开始」菜单打开，也可以在 Windows 的「已安装的应用」中卸载。测试版安装包未签名，更新需要手动安装新版。

默认程序目录是 `%LOCALAPPDATA%\Programs\Cete`，同一个 Windows 用户的桌面数据在 `%APPDATA%\Cete`。之前从完整解压目录运行的 Cete 默认也使用这份数据。覆盖安装或卸载会保留个人资料、缓存和项目文件。旧解压副本会留在原处，之后请从「开始」菜单打开安装版。

### 从源码启动

需要 Node.js 24 和 pnpm 11 或更新版本。在仓库根目录运行。

```powershell
git submodule update --init apps/desktop/official
pnpm install --frozen-lockfile
pnpm run desktop:dev
```

想得到一个可以直接打开的程序，先退出正在运行的 Cete，再运行下面的命令。新版本总是放在仓库根目录的 `release/Cete`，Windows 上打开其中的 `Cete.exe`。请保留整个目录。这个包没有签名，也不会自动更新。

```powershell
pnpm run desktop:release
```

## 连接模型

1. 在首屏「先连接一个模型」里选服务商，粘贴密钥，点「测试并连接」。
2. 勾选要用的模型，再为每个智能体选择。
3. 以后在「设置 → 模型」里修改。

还没有密钥也可以先写消息。发送时会弹出同样的输入框，连接成功后草稿自动发出。模型调用可能产生费用。

- **可以同时连接多家。** DeepSeek、Anthropic、Moonshot AI、阿里云百炼（北京）、智谱 AI、MiniMax、硅基流动、OpenAI、Google Gemini、Groq、OpenRouter，以及本机的 Ollama、LM Studio 和自定义接口。
- **默认模型。** 群聊里的回复和后台任务优先使用本群为该成员选择的模型，其次是成员自己的模型。未单独指定时才使用默认模型。更换默认模型后，使用它的会话内容会发给新的服务商。
- **自定义接口** 需兼容流式 Chat Completions 或 Anthropic Messages。Agent 模式还需要支持工具调用。
- **密钥怎么保存。** 各服务商的密钥互相隔离。系统支持加密时加密保存，不支持时只在本次运行中保留。没有已保存的 DeepSeek 密钥时，会读取环境变量 `DEEPSEEK_API_KEY`，其他服务商不读环境变量。

## 会话和草稿

- **新会话** 有两种模式。标准模式可使用获授权的记忆，全新上下文不读也不写长期记忆。两种模式共用同一个工作目录。
- **分支和交接** 前先看顶部标题，确认当前会话。交接只把选定的文字带入新草稿，需要你手动发送。
- **草稿** 保存在桌面配置中。含有疑似密钥、本地路径、附件或文字过长时不保存。请勿把应用当作密码管理器。
- **界面语言** 默认跟随系统，可以在「设置 → 外观」里固定为简体中文或 English。
- **群聊分工。** 直接发目标和交付要求，成员可按需分工。要把同一份任务交给指定成员，点 **＋ 消息工具 → 指定成员**。在 **侧面板 → 流程** 查看进度，在 **成果** 查看交付和验收记录。详见[分工与验收](../../docs/guide.md#分工与验收)。
- **鱼才码头** 可以离线预览智能体与团队模板。科研和数据分析工作室可直接建群。需要逐阶段复核和 ZIP 交付时，在模板预览中选 **单独创建分阶段报告…**，确认材料可以发给模型后再启动。[工作室说明](../../docs/studios.md)
- **用量。** 悬停输入框下方的状态栏可查看上下文和会话用量。悬停托盘图标可查看当日用量（按 UTC）和任务概览。

## 托盘、任务栏和窗口

- **托盘。** 右键图标可以打开 Cete、新建会话、进设置、开关开机启动和退出。有请求等你批准而窗口收起时显示红点。Windows 可能把图标收进任务栏的「^」里，拖出来即可一直显示。
- **关闭窗口。** Windows 上默认继续在后台运行，Linux 上默认退出，都可以在「设置 → 输入与通知」修改。macOS 上按系统习惯继续运行。
- **任务栏和程序坞。** 右键图标可以新建会话和打开设置。macOS 另有完整的菜单栏。
- **开机启动。** 开机后直接进托盘，不打开窗口。
- **窗口。** 记住上次的位置和大小。原来的显示器不在时，回到主屏幕。

## 终端和浏览器

点聊天右上角的侧栏按钮打开。两者只给你用，智能体看不到也不能操作。

- **终端** 在会话的工作目录里运行系统的命令行，Windows 上是 PowerShell。使用你的系统账户权限，和自己打开的终端一样，不经过 Cete 的审批。最多同时开 16 个，关闭面板后继续运行，退出应用时结束。
- **浏览器** 只能打开 `http` 和 `https` 地址，登录状态与 Cete 的数据分开保存。网页不能使用摄像头、麦克风和定位。网页要新开的窗口会在原标签里打开。

## 文件权限

Agent 可以在它的多个目录中列出、读取和搜索 UTF-8 文本。新附加的目录默认只读。

- **写入要同时满足三个条件**：智能体有权限、该目录允许写入、当前批准规则允许这次操作。目录重叠时，以最具体的授权为准。
- **批准** 显示在对应会话的输入框上方和收件箱。可以只允许一次，也可以在本会话内都允许。会话授权只是不再询问，重启后失效。
- **读取和搜索。** 单个文件最大 10 MB，长文件分页读取。按文件名或正则表达式搜索时跳过 Git 忽略的文件。`.env`、私钥等受保护的文件不能读取，也不会出现在搜索结果里。
- **修改。** 单个文件最大 1 MB，保留原来的换行和 BOM。其他文件里的疑似密钥会先打码再给模型看，写回打码内容会被拒绝。
- **对比改动。** `git_diff` 可以对比当前文件与本地 HEAD，需要安装 Git，并选择普通仓库的根目录。
- **限制的范围。** 这些限制由应用执行，不能隔离电脑上的其他程序。同一会话内依次运行，不同会话可能共用目录。

## 命令、联网和子智能体

点输入框旁的盾牌切换当前私聊的权限。附加目录默认只读。群聊沿用成员权限，不能解除成员的只读限制。

| 权限 | 写入已授权目录 | 运行命令 | 联网 |
| --- | --- | --- | --- |
| 只读 | 禁止 | 禁止 | 询问 |
| 每次询问 | 询问 | 询问 | 询问 |
| 自动改文件（默认） | 允许 | 询问 | 允许 |
| 完全放行（需确认） | 允许 | 允许 | 允许 |

- **默认权限。** 没有单独设置过的智能体按「设置 → 智能体默认值 → 默认权限」执行，可选「自动改文件」或「每次询问」。
- **只看不改的命令不询问。** 包括 `git status`、`diff`、`log`、`show`、`branch` 等查看命令，以及列目录和读文件，可以接 `head`、`tail`、`Select-Object -First` 截取。Cete 用文件工具和隔离的 Git 直接给出结果，不启动你的终端，仍遵守路径保护、工具禁用和密钥打码。受保护文件的内容不会出现在差异里。带变量、通配符、重定向或其他程序的命令照常询问。仓库自己配置了过滤器或签名程序，或使用 Git LFS 时，也会询问。
- **搜索。** 常用的 `rg`、`rg --files`、`grep`、指定文件的 `Select-String` 和指定提交或文件的 `git grep` 也可免问。可用 `rg -g '*.ts' login src` 限定文件名。只读和计划模式可以用内置文件工具搜索。
- **运行命令。** Windows 上使用 PowerShell，macOS 和 Linux 使用 bash 或 zsh。只读、计划模式和只读子智能体不能运行命令。扩展和修改名单每次都要单独批准。
- **没有沙箱。** 命令使用你的系统账户权限，批准后可以读写工作目录以外的文件，也能联网。拿不准的命令请拒绝。
- **本会话都允许。** 只对同一智能体、同一会话和同一目录有效，重启后失效。常见的测试、构建、检查，以及 `git add` 和 `git commit`，按种类记住，按钮上会写明，例如 `pnpm test …`，之后换参数不再询问。这类命令会运行项目里的脚本，智能体改过的脚本也算在内。其他命令要一字不差才算同一条。删除、推送、发布、改写 Git 历史和 `node -e` 这类直接带代码的命令每次都问。
- **超时和后台。** 命令默认运行 2 分钟，之后转到后台，智能体最多再等到 10 分钟。标明在后台运行的命令会一直运行，显示在输入框上方，可以随时停止。退出应用会停止全部命令。
- **环境变量。** 命令能看到你的环境变量，看不到 Cete 自己的设置和 `DEEPSEEK_API_KEY`。输出里的疑似密钥会先打码再给模型看。
- **联网。** 搜索词会发给 Parallel，它不可用时发给 Exa。两者都不用密钥，次数由对方限制。读网页只支持公开的文字页面，不能登录，也不能访问本机和局域网。选「本会话都允许」后，这个会话里的搜索和所有网页都不再询问。
- **子智能体。** 每条回复默认同时运行 3 个，设置中可选 1 到 8 个。其余按顺序排队，群聊中每位成员单独计数。子智能体不能再派子智能体，权限不超过主智能体，费用计入当前回复。停止回复也会取消排队任务。
- **项目说明。** 每个目录读取一份 `AGENTS.md` 或 `CLAUDE.md`，最多 32 KB，疑似密钥会打码。

## 数据和备份

| 系统 | 位置 |
| --- | --- |
| Windows | `%APPDATA%\Cete` |
| macOS | `~/Library/Application Support/Cete` |
| Linux | `$XDG_CONFIG_HOME/Cete`，默认 `~/.config/Cete` |

智能体、会话和记忆在其中的 `data` 文件夹，可以从「设置 → 数据」打开。目前只在 Windows 上打包和验证过。

在「设置 → 数据」里可以预览导出、恢复和从 DSH 导入。

- **从 DSH 导入** 时选择 DSH 的 Cete 数据目录，会导入智能体、会话文本和技能。
- **备份是明文。** 含聊天内容、符合条件的记忆和排程，不含凭据配置、附件、工作目录内容和完整的后台状态。请妥善保管。
- **恢复和导入会替换当前数据，** 请先导出再操作。原目录会保留，工作台的本地状态会重置。智能体改为只读，导入的记忆待复核，排程停用。
- **确认后要完全退出再重新打开，** 操作才会执行。

## 故障恢复

- 每个会话首次写入时迁移到独立的 SQLite 文件，旧记录保留为 `.json.pre-sqlite`，删除消息或清空聊天时一并删除。本地历史不再限制为 1,000 条。升级前请完全退出 Cete，备份整个数据目录。旧版本不认识新记录，降级需恢复旧备份。
- 应用启动约 15 秒后及每小时检查一次，空闲时每天最多创建一份自动快照。Windows 默认位置为 `%APPDATA%\Cete\recovery`。保留最近 3 份，总计不超过 512 MiB。便携数据文件上限为 128 MiB。空间不足、文件过大或数据损坏可能导致备份失败，请保留独立备份。有数据文件损坏时，会另外保留损坏前的最后一份快照。
- 在恢复页面选择 **从备份恢复**，打开快照内的 `profile.json` 或之前导出的文件，确认后重启。恢复范围与上面的便携备份相同。快照中的 `tasks.sqlite` 是用于本地排查的任务库副本，不会自动重放历史任务。快照可能含敏感原文，删除聊天不会自动抹去备份，请勿公开分享。
- 工作进程意外退出时，一分钟内最多自动重启两次。连续崩溃、设置损坏或数据库打不开时会显示恢复页。可以查看日志、导出诊断报告或重启。诊断报告只包含版本、系统平台、时间、故障类别和退出码。设置损坏时可先保留原文件并重置设置。

## 开发和测试

```powershell
pnpm run desktop:check
pnpm run desktop:build
pnpm run desktop:test
pnpm run desktop:test:ui
```

最后一项打开构建好的应用，逐个检查界面，约一分钟。

窗口测试会启动真实的应用，需要先打包。

```powershell
pnpm run desktop:pack
pnpm run desktop:smoke
pnpm run desktop:test:projects
pnpm run desktop:test:conversation
```

测试使用临时目录，不使用真实密钥。测试窗口是透明的，不抢焦点，也不挡住你的鼠标。设置 `CETE_SHOTS` 可把截图保存到指定的本地目录。

### 源码结构

协议类型在 `packages/contracts`，运行时在 `packages/core`，界面在 `packages/workbench`。桌面应用使用隔离的工作进程、本地应用协议、受限的预加载接口和内置模型适配器。

| `apps/desktop/src` 下 | 内容 |
| --- | --- |
| `main`、`preload`、`renderer`、`worker` | Electron 各进程和执行环境 |
| `terminal` | 侧栏终端的独立进程 |
| `runtime` | 原生模型和 Agent 适配器 |
| `extensions` | 可选的 MCP、网页读取和 Windows 操作 |
| `transport.ts` | 桌面进程间的消息 |

工具定义与校验在 `packages/core/src/tools`。边界测试会检查运行时导入和类型导入。

## English

[Optional MCP, document reading and Windows controls](EXTENSIONS.md#english)

These instructions cover Windows x64. Installers for other platforms are pending.

[Start](#start) · [Connect a model](#connect-a-model) · [Sessions and drafts](#sessions-and-drafts) · [Tray and window](#tray-taskbar-and-window) · [Terminal and browser](#terminal-and-browser) · [File permissions](#file-permissions) · [Commands and web](#commands-web-access-and-subagents) · [Data and backups](#data-and-backups) · [Develop and test](#develop-and-test)

### Start

#### Windows installer

Download `Cete-Setup-…-win-x64.exe` from the [desktop releases](https://github.com/ZzimaR/cete/releases?q=desktop-v). Quit any running copy of Cete from the tray before installing. Open Cete from the Start menu or remove it from Windows Installed apps. The beta installer is unsigned, and updates are installed manually.

The default install folder is `%LOCALAPPDATA%\Programs\Cete`. Desktop data for the same Windows user is in `%APPDATA%\Cete`, which the unpacked desktop app uses by default as well. Installing an update or uninstalling preserves the profile, cache and project files. The unpacked copy stays where it was, and the Start menu opens the installed copy.

#### Run from source

You need Node.js 24 and pnpm 11 or later. Run these commands from the repository root.

```powershell
git submodule update --init apps/desktop/official
pnpm install --frozen-lockfile
pnpm run desktop:dev
```

For an app you can open directly, quit Cete and run the command below. The newest build is always in `release/Cete` at the root of the repository. On Windows, open `Cete.exe` inside it. Keep the entire folder together. The package is unsigned and does not update itself.

```powershell
pnpm run desktop:release
```

### Connect a model

1. On the first screen, find **Connect a model first**, choose a provider, paste the key and select **Test and connect**.
2. Choose the models to offer, then pick one for each agent.
3. Change this later in **Settings → Model**.

You can write a message before you have a key. Sending opens the same form, and the draft goes out once connected. Requests may incur charges.

- **Connect several providers at once.** DeepSeek, Anthropic, Moonshot AI, Alibaba Cloud (Beijing), Zhipu AI, MiniMax, SiliconFlow, OpenAI, Google Gemini, Groq, OpenRouter, a local Ollama or LM Studio, or a custom endpoint.
- **Default model.** Room replies and background tasks use the room’s model for that member, then the member’s own selection, then the default. Changing the default sends the context of sessions using it to the new provider.
- **Custom endpoints** need streaming Chat Completions or Anthropic Messages. Agent mode also needs tool calling.
- **How keys are kept.** Each provider has its own key. Keys are encrypted when the system supports it and otherwise kept only for the current run. Without a stored DeepSeek key, Cete reads the `DEEPSEEK_API_KEY` environment variable. Other providers do not use environment variables.

### Sessions and drafts

- **New session** has two modes. Standard sessions may use permitted memories. Clean context neither reads nor writes long-term memory. Both share the same working directory.
- **Before branching or handing off,** check the title at the top. A handoff copies only the selected text into a new draft, which you send yourself.
- **Drafts** are kept in the desktop profile. Drafts with suspected secrets, local paths, attachments or excessive length are not saved. Do not use the app as a password manager.
- **Interface language** follows the system. You can fix it to 简体中文 or English in **Settings → Appearance**.
- **Room assignments.** Send the goal and delivery requirements directly so members can split up the work. To give specific members the same task, use **+ Message tools → Choose members**. Open **Side panel → Flow** for progress and **Results** for deliveries and reviews. See [Assignment and review](../../docs/guide.en.md#assignment-and-review).
- **Crew Dock** previews agents and team templates offline. Research Studio and Data Analysis Studio let you create a room directly. For stage reviews and a ZIP archive, select **Set up a separate guided report…** in the template preview. Check that you can share the materials with the model before starting. [Studio guide](../../docs/studios.en.md)
- **Usage.** Hover over the status line below the message box for context and session usage. Hover over the tray icon for the day's usage (UTC) and task counts.

### Tray, taskbar and window

- **Tray.** Right-click the icon to open Cete, start a session, open settings, switch start at login on or off, or quit. It shows a red dot when a request waits for approval and the window is hidden. Windows may tuck the icon behind **^** on the taskbar. Drag it out to keep it visible.
- **Closing the window** keeps Cete running on Windows and quits it on Linux. Change either in **Settings → Input & notifications**. On macOS it keeps running, as apps there usually do.
- **Taskbar and Dock.** Right-click the icon to start a session or open settings. macOS also has a full menu bar.
- **Start at login** goes straight to the tray without opening a window.
- **Window.** Cete remembers its last position and size, and returns to the main screen when the other one is gone.

### Terminal and browser

Open them with the panel button at the top right of a chat. Both are yours alone. Agents can neither see nor control them.

- **Terminal** runs the system shell in the session's working folder, which is PowerShell on Windows. It has the rights of your system account, like any terminal you open yourself, and does not go through Cete's approvals. Up to 16 can be open. They keep running while the panel is closed and end when you quit.
- **Browser** opens `http` and `https` addresses only and keeps its sign-ins apart from Cete's data. Pages cannot use the camera, microphone or location. A window that a page wants to open replaces the page in the same tab.

### File permissions

An agent can list, read and search UTF-8 text in its folders. Newly added folders are read-only by default.

- **A write needs all three**: the agent’s permission, write access to that folder and approval under the current policy. When folders overlap, the most specific grant applies.
- **Approvals** appear above the message box of the conversation and in the inbox. Allow one write, or every write in the session. A session grant only skips the question and ends on restart.
- **Reading and search.** Files can be up to 10 MB, and long files are read in pages. Searches by name or regular expression skip files ignored by Git. Protected files such as `.env` and private keys cannot be read and never appear in results.
- **Edits.** Files can be up to 1 MB and keep their line endings and byte order mark. Likely secrets in other files are redacted before the model sees them, and writing the redacted text back is refused.
- **Compare changes.** `git_diff` compares a file with local HEAD. It needs Git and the root of a regular repository.
- **What the limits cover.** The app enforces them, so they do not isolate other programs on your computer. Runs within a session are serialized. Different sessions may share a folder.

### Commands, web access and subagents

Use the shield by the message box to change access for a direct chat. Additional folders start read-only. Rooms respect individual member permissions, including read-only restrictions.

| Access | Write in authorized folders | Run commands | Web access |
| --- | --- | --- | --- |
| Read-only | Deny | Deny | Ask |
| Always ask | Ask | Ask | Ask |
| Auto-edit (default) | Allow | Ask | Allow |
| Full access (confirm first) | Allow | Allow | Allow |

- **Default access.** Agents without a setting of their own follow Settings → Agent defaults → Default access, either Auto-edit or Always ask.
- **Searches.** Common forms of `rg`, `rg --files`, `grep`, `Select-String` on a named file and `git grep` on a commit or named files can also run without a prompt. Filter filenames with `rg -g '*.ts' login src`. Read-only and plan mode can search through built-in file tools.
- **Commands that only look need no prompt.** These are `git status`, `diff`, `log`, `show`, `branch` and similar, plus listing and printing files, optionally cut with `head`, `tail` or `Select-Object -First`. Cete answers them with its file tools and an isolated Git, without starting your terminal. Path protection, tool restrictions and secret redaction still apply, and protected files are left out of diffs. Variables, wildcards, redirections and any other program ask as usual. So does a repository that sets its own filter or signature program, or uses Git LFS.
- **Running commands.** Windows uses PowerShell. macOS and Linux use bash or zsh. Read-only agents, plan mode and explorers cannot run commands. Extensions and roster changes always need separate approval.
- **No sandbox.** Commands run with your system account. Once approved, they can read and write outside the workspace and use the network. Decline a command you are unsure about.
- **Allow in this session.** Grants cover the same agent, session and folder until restart. Everyday tests, builds and checks, plus `git add` and `git commit`, are remembered by kind. The button names it, such as `pnpm test …`, and other arguments no longer ask. These run the project's own scripts, including ones the agent has edited. Any other command must match exactly. Deleting, pushing, publishing, rewriting Git history and inline code such as `node -e` ask every time.
- **Timeouts and background.** A command runs for 2 minutes by default and then moves to the background, where the agent waits until 10 minutes have passed. A command started in the background keeps running and is shown above the message box, where you can stop it. Quitting the app stops all commands.
- **Environment.** Commands see your environment variables, but not Cete's own settings or `DEEPSEEK_API_KEY`. Likely secrets in the output are redacted before the model sees them.
- **Web access.** Search terms go to Parallel, or to Exa when Parallel is unavailable. Neither needs a key, and both limit use. Only public text pages can be read, without signing in, and never this computer or the local network. Allowing web access for a session covers all searches and pages in it.
- **Subagents.** Each reply runs up to 3 at once by default. Choose 1–8 in Settings. Others queue in order, separately for each room member. Children cannot start more children or exceed their parent’s access. Their cost counts toward the reply. Stopping the reply cancels queued work too.
- **Project instructions.** Each folder contributes one `AGENTS.md` or `CLAUDE.md` of up to 32 KB, with likely secrets redacted.

### Data and backups

| System | Location |
| --- | --- |
| Windows | `%APPDATA%\Cete` |
| macOS | `~/Library/Application Support/Cete` |
| Linux | `$XDG_CONFIG_HOME/Cete`, `~/.config/Cete` by default |

Agents, sessions and memories are in its `data` folder, which **Settings → Data** can open. Only Windows has been packaged and verified so far.

Under **Settings → Data** you can preview an export, a restore or an import from DSH.

- **To import from DSH,** select the DSH Cete data folder. Agents, session text and skills are imported.
- **Backups are plaintext.** They contain conversations, eligible memories and schedules. They omit credential settings, attachments, workspace contents and full background state. Store them safely.
- **Restore and import replace current data,** so export first. The original folder is kept and local workbench state is reset. Agents become read-only, imported memories need review and schedules are disabled.
- **After confirming, quit completely and reopen** for the operation to run.

### Recovery

- Each session moves to its own SQLite file on first write. The old history remains as `.json.pre-sqlite` until you delete a message or clear the chat. Local histories no longer stop at 1,000 messages. Stop all hosts sharing the data and back up the entire profile before upgrading. Restore that backup to downgrade.
- Desktop checks about 15 seconds after startup and hourly thereafter. When idle it creates at most one snapshot per day under `%APPDATA%\Cete\recovery` on Windows. It keeps up to three snapshots within 512 MiB total. The portable file limit is 128 MiB. Large or damaged profiles and disk errors can prevent snapshots. Keep an independent backup. After a data file was damaged, the last snapshot from before the damage is kept as well.
- On the recovery page, choose **Restore backup** and select a snapshot’s `profile.json` or a previous export. Confirm and restart. The portable restore limits above apply. The local `tasks.sqlite` copy is for inspection only. Restoring does not replay old jobs. Snapshots can contain sensitive plaintext and survive chat deletion. Keep them private.
- Desktop automatically restarts an unexpectedly stopped workspace process at most twice per minute. Repeated crashes, broken settings or inaccessible databases open recovery controls for restarting, viewing logs and exporting diagnostics. Reports contain only version, platform, time, failure category and exit code. If settings are unreadable, you can reset them and keep the original file.

### Develop and test

```powershell
pnpm run desktop:check
pnpm run desktop:build
pnpm run desktop:test
pnpm run desktop:test:ui
```

The last one opens the built app and goes through the interface in about a minute.

Window tests start the real app and need a packaged build.

```powershell
pnpm run desktop:pack
pnpm run desktop:smoke
pnpm run desktop:test:projects
pnpm run desktop:test:conversation
```

Tests use disposable profiles without live credentials. Test windows are transparent, never take the focus and let the mouse through. Set `CETE_SHOTS` to save screenshots to a local directory.

#### Source layout

Protocol types are in `packages/contracts`, the runtime in `packages/core` and the UI in `packages/workbench`. Desktop uses an isolated worker, a private application protocol, a restricted preload bridge and built-in model adapters.

| Under `apps/desktop/src` | Contents |
| --- | --- |
| `main`, `preload`, `renderer`, `worker` | Electron processes and execution contexts |
| `terminal` | The process behind the terminals in the side panel |
| `runtime` | Native model and agent adapters |
| `extensions` | Optional MCP, document reading and Windows controls |
| `transport.ts` | Messages between desktop processes |

Tool definitions and validation live in `packages/core/src/tools`. Boundary tests cover runtime and type-only imports.

### 品牌素材 / Brand assets

界面里的 [DeepSeek](https://github.com/deepseek-ai/awesome-deepseek-integration/tree/main/docs/_logo%20svg)、[ChatGPT](https://developers.openai.com/siwc/ui-ux-guidelines)、[Kimi](https://www.kimi.com/en/resources/kimi-brand)、[MiniMax](https://www.minimax.io/brand-vi)、[硅基流动](https://www.siliconflow.cn/brand)、[OpenRouter](https://openrouter.ai/brand)、[LM Studio](https://lmstudio.ai/brand) 和 [Antigravity](https://antigravity.google/press/) 标志取自各家公开的文件，未作修改，仅用于标识已接入的服务。ChatGPT 和 Antigravity 标志由各自的订阅插件提供。权利归原权利人所有，项目许可证不授予商标权。要求事先批准或没有公开标志文件的服务商显示首字母。权利人提出异议时会移除对应标志。Cete 与服务商无隶属或背书关系。

内容搜索使用随包附带的 [ripgrep](https://github.com/BurntSushi/ripgrep)，由 [@vscode/ripgrep](https://github.com/microsoft/vscode-ripgrep) 打包。可在「设置 → 关于 → 开源许可」查看 Cete 的许可证、版权声明及随包组件的许可证。清单由 [licenses.mjs](licenses.mjs) 在构建时生成。

The [DeepSeek](https://github.com/deepseek-ai/awesome-deepseek-integration/tree/main/docs/_logo%20svg), [ChatGPT](https://developers.openai.com/siwc/ui-ux-guidelines), [Kimi](https://www.kimi.com/en/resources/kimi-brand), [MiniMax](https://www.minimax.io/brand-vi), [SiliconFlow](https://www.siliconflow.cn/brand), [OpenRouter](https://openrouter.ai/brand), [LM Studio](https://lmstudio.ai/brand) and [Antigravity](https://antigravity.google/press/) logos in the interface come from files their owners publish. They are unchanged and only identify the integrated services. The ChatGPT and Antigravity logos come from their respective plan packages. Rights remain with their owners. This project's license grants no trademark rights. Providers that ask for approval first, or publish no logo file, show their first letter. A logo is removed when its owner objects. Cete has no affiliation with or endorsement from the providers.

File search uses the bundled [ripgrep](https://github.com/BurntSushi/ripgrep), packaged by [@vscode/ripgrep](https://github.com/microsoft/vscode-ripgrep). **Settings → About → Open source licenses** lists Cete's license and copyright notice along with the licenses of all bundled components. [licenses.mjs](licenses.mjs) collects them during the build.
