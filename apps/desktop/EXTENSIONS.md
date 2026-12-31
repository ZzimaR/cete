# Desktop 扩展

[English](#english)

默认不启用任何扩展。

## 插件与 MCP 服务

在左侧栏或设置中打开「插件」，在「MCP 服务」里添加本地 stdio 或远程 Streamable HTTP 服务。本地程序可以填完整路径，也可以只填 `npx`、`uvx` 这样已安装的程序名，保存时换成找到的完整路径。服务说明里常见的 `mcpServers` JSON 可以用「从配置粘贴」一次填好。测试本地程序会立即以你的账户启动它，首次下载最多等 60 秒，远程服务最多 15 秒。失败时会显示程序的报错，密钥已隐去。远程地址需 HTTPS（回环地址可用 HTTP），不接受重定向、查询参数或内嵌密码。可选的 Bearer 令牌必须能用操作系统加密保存，绑定到服务及完整地址。切换地址需要重新输入。

本地程序需要的密钥填在环境变量里，每个变量单独加密保存，只交给这个程序，不写进配置和清单。除此之外，程序只能收到 `PATH`、用户目录、临时目录等系统位置，收不到你其他的环境变量。

配置和系统密文分别保存在个人数据目录的 `plugins` 下，不进入工作区和备份。

先测试再选择工具和智能体，最后点「保存并启用」。每个服务检查前 128 个工具，显示前 32 个兼容工具，所有新服务合计最多启用 32 个（描述和参数共 64000 字符）。参数结构会先简化再交给模型：展开内部引用，正则和格式要求写进说明，由服务自己校验。引用外部地址的结构仍不接受。每次操作单独批准，空闲 60 秒断开；失败后下次调用重连，不自动重试。停用会中断现有连接，不能撤销已经发生的操作。

「已安装」可读取手动选择的文件夹里的 `manifest.json`（`schemaVersion: 1`）。参考[示例](https://github.com/ZzimaR/cete-plugins/blob/main/market/review_notes/manifest.json)与官方市场插件（`opencode_acp`、`filesystem_mcp`、`openrouter`）。清单和索引可以在 `locales.zh` 和 `locales.en` 中分别提供 `name` 和 `description`。缺失的字段使用顶层原文，下载校验始终使用顶层名称。一份 v1 插件清单可声明：
- 基础元数据：`schemaVersion: 1`、`id`、`name`、`version`、可选 `description`（最多 200 字符）、`author`、`homepage`（HTTPS）、`platforms`（`win32`/`darwin`/`linux`）、`icon`（`symbol` 内置图标名 + `#rgb`/`#rrggbb` 颜色）
- `harnesses`：标准 stdio ACP 模型引擎（`id`、`name`、`command`、`args`、可选 `env`、`description`、`installUrl`、`loginHint`）
- `providers`：云端 OpenAI / Anthropic 兼容服务商预设（`id`、`name`、`baseUrl`、`protocol`、`models` 及上下文上限、可选 `keyUrl`）
- `services`：MCP 服务（stdio 或远程 Streamable HTTP）。若工具在 `tools/list` 中通过 `_meta.ui.resourceUri` 声明了 `ui://...` 资源（标准 MCP Apps 协议），Cete 会通过 `resources/read` 读取受大小限制的 HTML，并在严格沙箱 `<iframe sandbox="allow-scripts">`（无 `allow-same-origin`、严格 CSP、仅允许白名单 `postMessage`）中渲染于**对话工具结果卡片**与**右侧 `SidePanel` 标签页**，所有来自界面的 `tools/call` 仍需用户逐次确认。参考[交互示例](examples/mcp-app-demo.mjs)。
- `skills` / `agents` / `commands`（`/name` 斜杠命令）/ `themes`（纯 JSON 明暗配色令牌）

市场支持多个来源：除 [cete-plugins 官方索引](https://github.com/ZzimaR/cete-plugins/blob/main/market/index.json) 外，还可在「插件市场 → 市场源」添加第三方 HTTPS 索引或本机插件目录。每次下载均核对版本与 SHA-256，安装前展示改动项并由用户核对确认。维护官方市场时可运行 `pnpm run market:build` 自动校验所有清单并重新生成 `market/index.json`（`pnpm run market:check` 用于检查同步状态）。安装只保存模板；服务和模型引擎需另行测试并启用，技能和智能体分别创建独立副本，卸载模板不影响这些副本。用「导出清单」分享，不含服务授权和令牌。

### 订阅插件和市场更新

在「插件 → 插件市场」打开 [ChatGPT 或 Antigravity](https://github.com/ZzimaR/cete-plugins/tree/main/plans)，确认安装后再登录或连接。从内置版本升级后也要先安装，插件会识别已有的账号或连接文件。要卸载，先断开连接或退出全部账号，然后在「已安装」的插件详情中选择「卸载」。卸载删除本机插件包，保留账号标识和模型偏好。重新安装后可以再连接。

桌面安装包只带通用运行时和发布公钥。打开市场会验证签名目录，确认安装后才下载后台和界面。每次加载都验证目录签名和包摘要。插件页面、侧栏和弹窗在沙箱中运行，只获得当前插件的展示数据。原生后台仅接受官方签名，具有运行本机程序的权限。第三方目录和本机文件夹仍限声明式模板。

市场模板可以独立更新。安装后，Cete 按清单地址识别更新来源。若要换源，先卸载同名模板。旧版未记录来源的模板在下一次确认安装时绑定来源。旧版桌面客户端仍可访问原仓库的五份兼容清单。

## 手动配置旧版扩展

打开「设置 → 数据」中的数据目录，在它的上一级目录创建 `extensions.json`。Windows 默认位置是 `%APPDATA%\Cete\extensions.json`，与 `settings.json` 同级。文件使用 UTF-8 无 BOM。不要放进对话的工作目录。下方示例中的路径需要替换成自己的 Node.js 和脚本绝对路径。用 `(Get-Command node).Source` 查看 Node.js 的安装路径。示例脚本是 [word-count.mjs](examples/word-count.mjs)。

```json
[
  {
    "type": "mcp",
    "id": "count",
    "roles": ["bot-assistant"],
    "command": "C:/Program Files/nodejs/node.exe",
    "args": ["C:/path/to/cete/apps/desktop/examples/word-count.mjs"],
    "tool": "count_words",
    "description": "Count whitespace-separated words.",
    "parameters": {
      "type": "object",
      "properties": { "text": { "type": "string" } },
      "required": ["text"],
      "additionalProperties": false
    }
  }
]
```

新开一个允许修改工作区的管家会话，发送「请用 ext_count 统计 one two three 的单词数量」。核对审批卡上的程序、脚本、工具名和参数后再批准。示例返回 `Words: 3`。模型需要支持工具调用。

工具名是 `ext_` 加条目 ID。每个 ID 以小写字母开头，只含小写字母、数字和下划线，最长 44 个字符。最多 24 个条目。按智能体 ID 授权，群聊中按实际发言成员检查。只读、未授权和被禁用的角色无法调用。每次操作单独批准，文件写入的会话授权对扩展无效。新一轮重新读取配置，审批结束时再次检查。删除文件或将内容改成 `[]` 即可停用全部手动扩展。格式错误会停用整份配置。停用不会撤销已经产生的外部效果。

## 浏览器和 Windows 操作

把需要的条目加入同一个数组。这里的程序路径、窗口标题、按钮和网站仅作格式示例。

```json
[
  {
    "type": "browser",
    "id": "reader",
    "roles": ["bot-assistant"],
    "origins": ["https://example.org"]
  },
  {
    "type": "computer",
    "id": "review",
    "roles": ["bot-assistant"],
    "executable": "C:/Tools/Review/Review.exe",
    "title": "Document review",
    "buttons": ["Next page"]
  }
]
```

- `ext_reader` 接受 `{"url":"https://example.org/"}`。只读取一次批准的 GET 文档，返回标题、正文和同源链接。使用独立浏览器会话，阻止页面脚本、子资源、下载、跳转和弹窗。来源应为完整 HTTPS 源，不带末尾斜杠。只允许数字回环地址使用 HTTP。登录态和依靠脚本渲染的页面不适用。
- `ext_review` 接受 `{}` 来检查可见控件，或 `{"button":"Next page"}` 调用一个按钮。Windows UI Automation 必须能唯一匹配可执行文件、主窗口标题和控件。按钮必须支持 Invoke，当前实现不提供任意键鼠输入、截图和脚本执行。只需检查时将 `buttons` 设为空数组。
- 旧配置每项仍只公开一个指定工具。批准后连接，检查工具清单，接受文本或结构化结果。单次外部执行上限为 30 秒。不支持资源和提示词。

**信任边界**　只配置经过核实的本地程序。Cete 负责关闭直接启动的服务，服务需要自行管理它派生的其他进程。扩展进程使用当前系统账户权限，能访问该账户可访问的数据。请将程序、脚本和依赖放在智能体无权修改的位置。不要在启动参数中保存密钥。工具输出会发给所选模型，网页和程序可能返回敏感信息或误导性指令。审批前请核对实际目标和内容。

## 验证

运行 `pnpm run market:smoke` 可在临时配置中联网核对已发布的清单，并向 DeepWiki 和 Microsoft Learn 请求工具列表。不启动本地插件，不发送凭据，不执行工具。

```powershell
pnpm run desktop:test
pnpm run desktop:pack
pnpm run desktop:test:extensions
```

Windows 测试使用自己创建的配置、本地模拟模型、网页和 WPF 窗口，批准四次请求并核对结果。不调用付费服务。

## English

### Plugins and MCP services

Open Plugins in the sidebar or in Settings, then add a local stdio program or remote Streamable HTTP service under MCP services. A command can be a full path or the name of an installed program such as `npx` or `uvx`, which is saved as the full path found. Use Paste a configuration to fill in the `mcpServers` JSON found in most instructions. Testing launches a local program as your OS user and waits up to 60 seconds, because the first start may download it. Remote services get 15 seconds. A failed test shows what the program printed, with keys removed. Remote services require HTTPS (HTTP is allowed on loopback). Redirects, query strings and embedded credentials are rejected. Optional bearer tokens require OS encryption and are bound to the exact service and URL. Enter keys for a local program as environment variables. Each is encrypted, given only to that program and left out of the configuration and manifest. Apart from those, a program receives only system locations such as `PATH`, your home folder and the temporary folder, and none of your other variables. Configuration and encrypted tokens are stored separately under the profile's `plugins` directory, outside workspaces and backups.

Test the connection, select tools and agents, then save and enable. Cete inspects up to 128 tools per service and shows the first 32 compatible ones. Across new services, enable at most 32 tools and 64,000 characters of descriptions and schemas. Schemas are simplified for the model: local references are expanded, and patterns and formats move into the description for the service to check. References to outside addresses are still rejected. Each operation needs approval. Connections close after 60 idle seconds and reconnect on the next call after failure. Failed operations are never replayed. Disabling closes existing connections but cannot undo prior effects.

Installed reads `manifest.json` (`schemaVersion: 1`) from a manually selected folder. See the [example](https://github.com/ZzimaR/cete-plugins/blob/main/market/review_notes/manifest.json) and official market plugins (`opencode_acp`, `filesystem_mcp`, `openrouter`). Manifests and index entries may supply `name` and `description` under `locales.zh` and `locales.en`. Missing fields use the top-level text. Download verification always uses the top-level name. A v1 plugin manifest can declare:
- Metadata: `schemaVersion: 1`, `id`, `name`, `version`, optional `description` (up to 200 chars), `author`, HTTPS `homepage`, `platforms` (`win32`/`darwin`/`linux`), and safe declarative `icon` (`symbol` + `#rgb`/`#rrggbb` `color`)
- `harnesses`: standard stdio ACP (Agent Client Protocol) model engines (`id`, `name`, `command`, `args`, optional `env`, `description`, `installUrl`, `loginHint`)
- `providers`: cloud OpenAI / Anthropic-compatible provider presets (`id`, `name`, `baseUrl`, `protocol`, `models` with optional `contextWindow`, optional `keyUrl`)
- `services`: MCP services (local stdio or remote Streamable HTTP). When a tool declares `_meta.ui.resourceUri` (`ui://...`) under the standard MCP Apps protocol, Cete fetches its bounded HTML via `resources/read` and renders it inside a strict `<iframe sandbox="allow-scripts">` (opaque origin, strict CSP, allowlisted `postMessage` bridge) in both the **inline chat tool result card** and the **right `SidePanel` tab**, gating every app-initiated `tools/call` behind explicit user confirmation. See the [interactive demo](examples/mcp-app-demo.mjs).
- `skills`, `agents`, `commands` (`/name` slash commands), and `themes` (pure-JSON light/dark color token pairs)

The marketplace supports multiple sources: in addition to the [official cete-plugins index](https://github.com/ZzimaR/cete-plugins/blob/main/market/index.json), you can add third-party HTTPS indexes or local plugin folders under Market → Market sources. Downloads are verified by version and SHA-256, and every install or update requires manifest review. Run `pnpm run market:build` to validate all manifests and regenerate `market/index.json` (`pnpm run market:check` verifies it is up to date). Installation stores templates only; services and harnesses require separate testing and approval, and skills/agents create independent copies. Export a manifest to share it without grants or tokens.

### Plan packages and marketplace updates

Open [ChatGPT or Antigravity](https://github.com/ZzimaR/cete-plugins/tree/main/plans) under Plugins → Marketplace, confirm installation, then sign in or connect. After an upgrade, install once to recognize existing account or connection files. To uninstall, disconnect or sign out of all accounts, then choose Uninstall under Installed. Removal deletes the downloaded package and preserves account identifiers and model preferences. Reinstall to reconnect.

Desktop ships the generic runtime and publisher public key. Browsing verifies a signed catalog. The backend and views download after confirmation. Each load checks the catalog signature and package digest. Pages, panels and dialogs run in a sandbox with only the current plugin’s display data. Native workers require an official signature and can run local programs. Third-party sources and local folders remain limited to declarative templates.

Marketplace templates update independently. After installation, Cete identifies the update source by the manifest address. Uninstall the template before switching sources. Legacy templates without an origin bind to one on the next confirmed install. Older desktop clients can still use the five compatibility manifests in the original repository.

### Legacy configuration

Desktop extensions are off by default. Open the data directory in Settings → Data and put a UTF-8 `extensions.json` without a BOM beside `settings.json`, one level above the data directory. Use the first example above with absolute paths to Node and the example script. Start a writable agent session with the Butler and request `ext_count` on “one two three”. Check the executable, script, tool and arguments before approval. The expected result is `Words: 3`.

Names use `ext_` plus a unique lowercase ID of up to 44 letters, digits and underscores starting with a letter. Configure up to 24 entries. Use stable bot IDs in `roles`. Each action needs fresh consent and a writable, authorized role. A file editing grant cannot approve extensions. The configuration is checked at the next turn and after consent. Invalid configuration disables all entries. Delete the file or replace it with `[]` to disable them. This cannot undo actions already taken.

The second example shows the optional browser and Windows entries. The browser reads a single approved document from an exact HTTPS origin or numeric HTTP loopback. It returns text and same-origin links without an existing login, page scripts, subresources, redirects, downloads or popups. On Windows, pass `{}` to inspect visible controls or pass a single allowed button name to invoke it. The executable, window title and button must match uniquely through Windows UI Automation. An empty button list permits inspection only. General mouse, keyboard and screen access are unavailable.

Legacy entries each expose one configured tool. After approval Cete connects, checks the list and accepts text or structured results. Each operation is limited to 30 seconds. Resources and prompts are unsupported.

**Trust boundary**　Only use trusted executables. Cete shuts down the server it starts directly. Servers must manage any helper processes they spawn. A local plugin runs with your operating system account permissions. Keep its code and dependencies outside writable agent workspaces. Never put credentials in arguments. Results go to the selected model and can contain sensitive data or misleading instructions. Review the target and payload each time.

### Verification

Run `pnpm run market:smoke` to check published manifests in a temporary profile and list tools from DeepWiki and Microsoft Learn. It starts no local plugins, sends no credentials and invokes no tools.

```powershell
pnpm run desktop:test
pnpm run desktop:pack
pnpm run desktop:test:extensions
```

The Windows test creates its own profile, local model fixture, document and WPF window. It approves four requests against these fixtures and checks their results. It does not use a paid provider.
