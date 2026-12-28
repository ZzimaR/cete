# Desktop 扩展

[English](#english)

默认不启用任何扩展。扩展只属于独立桌面版。DSH 插件继续使用其宿主提供的工具。

## 先试一个本地插件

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

工具名是 `ext_` 加条目 ID。每个 ID 以小写字母开头，只含小写字母、数字和下划线，最长 44 个字符。最多 24 个条目。按智能体 ID 授权，群聊中按实际发言成员检查。只读、未授权和被禁用的角色无法调用。每次操作单独批准，文件写入的会话授权对扩展无效。新一轮重新读取配置，审批结束时再次检查。删除文件或将内容改成 `[]` 即可停用全部扩展。格式错误会停用整份配置。停用不会撤销已经产生的外部效果。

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
- 第三方工具通过本地 MCP stdio 进程接入。每个条目只公开一个管理员配置的工具和参数范围。批准后才启动进程，进行初始化、查询工具清单并调用，完成后关闭。仅接受文本或结构化返回。单次外部执行上限为 30 秒。暂不支持远程 MCP、持久服务器会话、资源和提示词。

**信任边界**　只配置经过核实的本地程序。Cete 负责关闭直接启动的服务，服务需要自行管理它派生的其他进程。扩展进程使用当前系统账户权限，能访问该账户可访问的数据。请将程序、脚本和依赖放在智能体无权修改的位置。不要在启动参数中保存密钥。工具输出会发给所选模型，网页和程序可能返回敏感信息或误导性指令。审批前请核对实际目标和内容。

## 验证

```powershell
pnpm run desktop:test
pnpm run desktop:pack
pnpm run desktop:test:extensions
```

Windows 测试使用自己创建的配置、本地模拟模型、网页和 WPF 窗口，批准四次请求并核对结果。不调用付费服务。

## English

Desktop extensions are off by default. DSH uses its host tools separately. Open the data directory in Settings → Data and put a UTF-8 `extensions.json` without a BOM beside `settings.json`, one level above the data directory. Use the first example above with absolute paths to Node and the example script. Start a writable agent session with the Butler and request `ext_count` on “one two three”. Check the executable, script, tool and arguments before approval. The expected result is `Words: 3`.

Names use `ext_` plus a unique lowercase ID of up to 44 letters, digits and underscores starting with a letter. Configure up to 24 entries. Use stable bot IDs in `roles`. Each action needs fresh consent and a writable, authorized role. A file editing grant cannot approve extensions. The configuration is checked at the next turn and after consent. Invalid configuration disables all entries. Delete the file or replace it with `[]` to disable them. This cannot undo actions already taken.

The second example shows the optional browser and Windows entries. The browser reads a single approved document from an exact HTTPS origin or numeric HTTP loopback. It returns text and same-origin links without an existing login, page scripts, subresources, redirects, downloads or popups. On Windows, pass `{}` to inspect visible controls or pass a single allowed button name to invoke it. The executable, window title and button must match uniquely through Windows UI Automation. An empty button list permits inspection only. General mouse, keyboard and screen access are unavailable.

Third-party integrations use a local MCP stdio process per approved tool call. Configure one named tool and its allowed JSON arguments per entry. Execution is limited to 30 seconds. The client initializes, checks the tool list, invokes the tool and closes the process. It accepts text and structured results. Remote MCP, persistent sessions, resources and prompts are outside this implementation.

**Trust boundary**　Only use trusted executables. Cete shuts down the server it starts directly. Servers must manage any helper processes they spawn. A local plugin runs with your operating system account permissions. Keep its code and dependencies outside writable agent workspaces. Never put credentials in arguments. Results go to the selected model and can contain sensitive data or misleading instructions. Review the target and payload each time.

### Verification

```powershell
pnpm run desktop:test
pnpm run desktop:pack
pnpm run desktop:test:extensions
```

The Windows test creates its own profile, local model fixture, document and WPF window. It approves four requests against these fixtures and checks their results. It does not use a paid provider.
