# Cete Desktop

[English](#english)

**尚未发布。** 目前正式发布的只有 [DSH 插件](../../README.md)。独立客户端计划支持 Windows 和 macOS，以下说明仅适用于 Windows x64 源码开发版。无需安装 DeepSeek Harness。根包仍是 DSH 插件，两个入口复用 `src/client`、`src/host` 和 `src/shared`。插件由 DSH 注入执行服务，桌面应用通过隔离的工作进程、本地应用协议、受限预加载接口和内置模型适配器运行。两端默认使用独立的数据目录。

## 从仓库根目录启动

使用 Node.js 24 和 pnpm。在 Windows 上运行以下命令。

```powershell
pnpm install --frozen-lockfile
pnpm run desktop:dev
```

- 生成本地目录用 `pnpm run desktop:pack`。打开 `apps/desktop/out/Cete-win32-x64/Cete.exe`，保留整个目录。本地包未签名，没有自动更新。
- 在首屏「先连接一个模型」里选服务商、粘贴密钥，点「测试并连接」。以后在「设置 → 模型」里修改。没有密钥时直接发送，会弹出同样的输入框，连接成功后草稿自动发出。可以同时连接 DeepSeek、Anthropic、Moonshot AI、阿里云百炼（北京）、智谱 AI、硅基流动、OpenAI、Google Gemini、Groq、OpenRouter，以及本机的 Ollama、LM Studio 和自定义接口。连接后勾选要用的模型，再为每个智能体选择。没有单独选择的智能体和后台任务使用默认模型，更换默认模型会改变它们的上下文发送目的地。不同服务商的密钥互相隔离，环境变量仅用于 DeepSeek。自定义接口需兼容流式 Chat Completions 或 Anthropic Messages，Agent 还需支持工具调用。可用时使用系统加密存储，无法加密时仅在本次运行中保存。没有已保存的密钥时可读入环境变量 `DEEPSEEK_API_KEY`。模型调用可能产生费用。
- 选智能体或群聊，再按「新会话」。标准模式可使用获授权的记忆，全新上下文关闭长期记忆读写。两种模式仍共享该对象的工作目录。查看历史、分支和交接时留意顶部标题。交接仅将选定的文本带入新草稿，需手动发送。
- 数据保存在系统规定的应用数据目录：Windows 是 `%APPDATA%\Cete`，macOS 是 `~/Library/Application Support/Cete`，Linux 是 `$XDG_CONFIG_HOME/Cete`（默认 `~/.config/Cete`）。智能体、会话和记忆在其中的 `data` 文件夹，可以从「设置 → 数据」打开。目前只在 Windows 上打包和验证过。
- 分组保存在本机。普通文本草稿保存在桌面配置中，插件仅保留在当前标签页。检测到敏感模式、本地路径、附件或超长文本时不持久化草稿。请勿把应用当作密码管理器。
- 私聊右上角可展开群聊动态和工作区文件。桌面 Agent 可在智能体的多个目录中列出、读取和搜索文本，新附加的目录默认只读。写入需同时满足智能体权限、具体目录授权和你的批准。请求显示在对应会话的输入框上方和收件箱，可只允许一次，也可在本会话内都允许。会话授权只免去询问，重启后失效。多个目录重叠时以最具体的授权为准。用 git_diff 可以对比当前文件与本地 HEAD，需安装 Git 并选择普通仓库根目录。工具限制属于应用层，不能隔离其他本地进程。没有通用终端或任意网络工具。同一会话内的运行仍然串行，不同会话可能共用目录。
- 「鱼才码头」可以离线预览智能体与团队模板。悬停输入框下方的状态栏可查看上下文和会话用量。开启关闭到托盘后，悬停图标可查看 UTC 当日用量与任务概览。
- 「设置 → 数据」可预览导出、恢复和 DSH 导入。选择 DSH 的 Cete 数据目录，导入智能体、会话文本和技能。便携备份还包含符合条件的记忆和排程。备份是明文，不含凭据配置、附件、工作目录内容或完整后台状态。保管好其中的聊天内容。
- 完全退出后重新启动才会执行已确认的操作。恢复和导入会替换当前数据，保留旧目录，重置工作台本地状态。智能体改为只读，导入的记忆待复核，排程禁用。请先导出再迁移。
- 运行 `pnpm run verify` 后执行 `pnpm run desktop:check` 和 `pnpm run desktop:test`。打包后执行 `pnpm run desktop:smoke`。此测试使用临时目录，不使用真实密钥。设置 `CETE_SHOTS` 可在本地保存回归截图。

## English

**Unreleased.** Only the [DSH plugin](../../README.en.md) is officially released. Windows and macOS apps are planned. This unsigned Windows x64 development build runs without DeepSeek Harness. The root package remains the DSH plugin. Both entry points reuse the client, host and shared source trees. DSH injects its services. Electron uses an isolated worker, a private application protocol, a restricted preload bridge and built-in model adapters. Profiles are separate by default.

- From the repository root, use Node.js 24 and pnpm. Run `pnpm install --frozen-lockfile` and `pnpm run desktop:dev`. Use `pnpm run desktop:pack` to create `apps/desktop/out/Cete-win32-x64/Cete.exe`. Keep the entire folder together. There is no updater.
- On the first screen, find **Connect a model first**, choose a provider, paste the key and select **Test and connect**. Change it later in **Settings → Model**. Sending without a key opens the same form, and the waiting draft goes out once connected. Connect several providers at once: DeepSeek, Anthropic, Moonshot AI, Alibaba Cloud (Beijing), Zhipu AI, SiliconFlow, OpenAI, Google Gemini, Groq, OpenRouter, a local Ollama or LM Studio, or a custom endpoint. Choose the models to offer, then pick one for each agent. Agents without a choice and background tasks use the default model, so changing it changes where they send their context. Each provider has its own key. Only DeepSeek uses the environment fallback. Custom endpoints need streaming Chat Completions or Anthropic Messages and, for Agent mode, tool calling. It uses OS encryption when available and otherwise keeps keys in memory. Without a stored key, it can read `DEEPSEEK_API_KEY` at launch. Requests may incur charges.
- Pick an agent or room and choose **New session**. Standard sessions may use permitted memories. Clean sessions disable long-term memory reads and writes. Both share the target's working directory. Check the active title before branching or handing off. A handoff copies selected text into an unsent draft.
- Data lives in each system's standard application data folder: `%APPDATA%\Cete` on Windows, `~/Library/Application Support/Cete` on macOS and `$XDG_CONFIG_HOME/Cete` on Linux (`~/.config/Cete` by default). Agents, sessions and memories are in its `data` folder, which **Settings → Data** can open. Only Windows has been packaged and verified so far.
- Groups are local. Ordinary text drafts persist in the desktop profile or the current DSH tab. Drafts with detected secrets, paths, attachments or excessive length stay in memory. Avoid entering sensitive material.
- Open the right panel in a direct chat to see room activity or workspace files. Desktop agents can list, read and search multiple folders. Additional folders default to read-only. Writes need agent permission, the most specific matching folder grant and your approval. Requests appear above the message box of the conversation and in the inbox. Allow one write or every write in the session. A session grant only skips the question and ends on restart. Use git_diff to compare a text file to local HEAD in a regular repository root with Git installed. These application-level limits do not isolate other local processes. Arbitrary commands and network tools are unavailable. Runs within a session are serialized. Different sessions may share a directory.
- Preview agents and team templates offline in Crew Dock. Hover below the composer for usage details. With close-to-tray enabled, hover over the icon for UTC daily usage and task counts.
- Under **Settings → Data**, preview and queue an export, restore or DSH import. Select the DSH Cete data folder to import agents, text sessions and skills. Portable backups also support eligible memories and schedules. Backups are plaintext and can contain sensitive conversations. They omit credential settings, attachments, workspace contents and full background state.
- Quit completely and reopen to apply the operation. Restore and import replace current data, retain the original directory and reset local workbench state. Agents become read-only, memories require review and schedules start disabled. Export before migrating.
- Run `pnpm run verify`, `pnpm run desktop:check` and `pnpm run desktop:test` in order. After packaging, use `pnpm run desktop:smoke` with an optional local screenshot directory in `CETE_SHOTS`. This smoke test uses disposable profiles without live credentials.

### 品牌素材 / Brand assets

[DeepSeek ICON.svg](https://github.com/deepseek-ai/awesome-deepseek-integration/tree/main/docs/_logo%20svg) 仅用于标识已接入的服务。权利归原权利人所有，项目许可证不授予商标权。其他服务商只显示名称。Cete 与服务商无隶属或背书关系。

The original DeepSeek icon identifies the integrated provider. Rights remain with their owners. This project's license grants no trademark rights. Other providers are shown by name only. Cete has no affiliation with or endorsement from the providers.
