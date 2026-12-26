# Cete Desktop

[English](#english)

这是独立的 Windows x64 开发版。无需安装 DeepSeek Harness。根包仍是 DSH 插件，两个入口复用 `src/client`、`src/host` 和 `src/shared`。插件由 DSH 注入执行服务，桌面应用通过隔离的工作进程、本地应用协议、受限预加载接口和内置 DeepSeek 适配器运行。两端默认使用独立的数据目录。

## 从仓库根目录启动

使用 Node.js 24 和 pnpm。在 Windows 上运行以下命令。

```powershell
pnpm install --frozen-lockfile
pnpm run desktop:dev
```

- 生成本地目录用 `pnpm run desktop:pack`。打开 `apps/desktop/out/Cete-win32-x64/Cete.exe`，保留整个目录。本地包未签名，没有自动更新。
- 点击输入框的「设置密钥」，或进入「设置 → 模型与连接」。保存 DeepSeek 密钥并测试连接。桌面端仅连接 DeepSeek 官方接口。可用时使用系统加密存储，无法加密时仅在本次运行中保存。没有已保存的密钥时可读入环境变量 `DEEPSEEK_API_KEY`。模型调用可能产生费用。
- 选角色或频道，再按「新会话」。标准模式可使用获授权的记忆，全新上下文关闭长期记忆读写。两种模式仍共享该对象的工作目录。查看历史、分支和交接时留意顶部标题。交接仅将选定的文本带入新草稿，需手动发送。
- 分组保存在本机。普通文本草稿保存在桌面配置中，插件仅保留在当前标签页。检测到敏感模式、本地路径、附件或超长文本时不持久化草稿。请勿把应用当作密码管理器。
- 私聊右上角可展开团队动态和工作区文件。桌面 Agent 只操作主目录，支持列出、读取、搜索及经逐次批准后写入和替换文本。没有通用终端或任意网络工具。同一角色或频道仍串行执行。
- 「存储与诊断」可预览导出、恢复和 DSH 导入。选择 DSH 的 Cete 数据目录，导入角色、会话文本和技能。便携备份还包含符合条件的记忆和排程。备份是明文，不含凭据配置、附件、工作目录内容或完整后台状态。保管好其中的聊天内容。
- 完全退出后重新启动才会执行已确认的操作。恢复和导入会替换当前数据，保留旧目录，重置工作台本地状态。角色改为只读，导入的记忆待复核，排程禁用。请先导出再迁移。
- 运行 `pnpm run verify` 后执行 `pnpm run desktop:check` 和 `pnpm run desktop:test`。打包后执行 `pnpm run desktop:smoke`。此测试使用临时目录，不使用真实密钥。设置 `CETE_SHOTS` 可在本地保存回归截图。

## English

This unsigned Windows x64 development build runs without DeepSeek Harness. The root package remains the DSH plugin. Both entry points reuse the client, host and shared source trees. DSH injects its services. Electron uses an isolated worker, a private application protocol, a restricted preload bridge and a built-in DeepSeek adapter. Profiles are separate by default.

- From the repository root, use Node.js 24 and pnpm. Run `pnpm install --frozen-lockfile` and `pnpm run desktop:dev`. Use `pnpm run desktop:pack` to create `apps/desktop/out/Cete-win32-x64/Cete.exe`. Keep the entire folder together. There is no updater.
- Select **Set API key** or open **Settings → Model and connection**. Save and test a DeepSeek key. The desktop client connects only to the official DeepSeek endpoint. It uses OS encryption when available and otherwise keeps keys in memory. Without a stored key, it can read `DEEPSEEK_API_KEY` at launch. Requests may incur charges.
- Pick a role or channel and choose **New session**. Standard sessions may use permitted memories. Clean sessions disable long-term memory reads and writes. Both share the target's working directory. Check the active title before branching or handing off. A handoff copies selected text into an unsent draft.
- Groups are local. Ordinary text drafts persist in the desktop profile or the current DSH tab. Drafts with detected secrets, paths, attachments or excessive length stay in memory. Avoid entering sensitive material.
- Open the right panel in a direct chat to see team activity or workspace files. Desktop agents can list, read and search the primary folder. Text writes and replacements require approval each time. Arbitrary commands and network tools are unavailable. Runs on a single target are still serialized.
- Under **Storage and diagnostics**, preview and queue an export, restore or DSH import. Select the DSH Cete data folder to import roles, text sessions and skills. Portable backups also support eligible memories and schedules. Backups are plaintext and can contain sensitive conversations. They omit credential settings, attachments, workspace contents and full background state.
- Quit completely and reopen to apply the operation. Restore and import replace current data, retain the original directory and reset local workbench state. Roles become read-only, memories require review and schedules start disabled. Export before migrating.
- Run `pnpm run verify`, `pnpm run desktop:check` and `pnpm run desktop:test` in order. After packaging, use `pnpm run desktop:smoke` with an optional local screenshot directory in `CETE_SHOTS`. This smoke test uses disposable profiles without live credentials.
