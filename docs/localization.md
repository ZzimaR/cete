# Localization / 本地化

[简体中文](#简体中文)

## English

### Add or change interface copy

Write a complete English source string with `t()` and add its Simplified Chinese translation to the relevant `packages/workbench/src/i18n/zh-*.ts` catalog. Use a context prefix for a genuine homonym, such as `review::Open`, and keep the prefix out of the translation. Pass changing values as named placeholders. Give a translator the full sentence so they can move each placeholder. For counts and dates, use the selected interface locale, and choose separate complete keys when the grammar changes with the count.

The React workbench reads the active language. Desktop main-process and other non-React surfaces use `tFor(language, key, params)` with the language of that surface. Labels for built-in agents and teams come from Contracts. Use the display helpers for those labels, and keep stored IDs and routing names stable. Changing the interface language leaves conversation text, model output, names entered by users, and file content in their original language.

### Keep language out of runtime decisions

Carry states, reasons, IDs, and actions in fields. Create host-authored notices with `notice(key, params)` and translate their templates at display time. A parameter can be a nested notice or opaque data such as a name or a path. Preserve the legacy text fallback for existing clients and records. Keep `en-host.ts` and `en-contracts.ts` compatibility keys for the historical values they still read. Model-only prompts and tool metadata use English. The shared `REPLY_LANGUAGE` rule controls conversation replies. Output that a person will read or reuse, including summaries and memories, follows the language of its conversation or task.

### Choose terms by context

| English | 简体中文 | Usage |
| --- | --- | --- |
| Agent / subagent | 智能体 / 子智能体 | A subagent is started by another agent. The Agent mode label can keep the product term. |
| Lead / member / team | 负责人 / 成员 / 团队 | The lead coordinates members of a team. Use a specific role such as 执行人 or 验收人 where it matters. |
| Group chat / room | 群聊 | Use room in technical documentation and group chat in general-facing copy. |
| Session / conversation | 会话 / 对话 | A session owns a history. A conversation is the exchange a person reads. |
| Task / background task | 任务 / 后台任务 | Use Tasks for the page, and Notifications for the tab inside it. Inbox describes an inbox surface or protocol where that name is still used. |
| Workspace / project | 工作区 / 项目 | The workspace is where tools access files. A project ties work to a folder and its own context. |
| Memory / Cete Coda / Studio | 记忆 / Cete Coda（鲸语）/ 工作室 | Use the product name for Coda and the relevant studio name for guided reports. |
| Review / verification / approval | 复核或验收 / 核实 / 审批 | Use 验收 for delivery decisions, 复核 for checking work, and 审批 for granting permission. |
| Deliverable / report / handoff | 交付成果 / 报告 / 交接 | Use 接力 when agents reply one after another. |
| Permission / provider / model | 权限 / 服务商 / 模型 | Use the provider’s name when it identifies the service. |
| Reasoning effort / context | 推理强度 / 上下文 | Keep these terms consistent in settings, the composer and usage views. |
| Tool / skill | 工具 / 技能 | Keep tool IDs and slash commands literal. |

### Add a language

1. Add its interface language ID and BCP 47 mapping in [Contracts](../packages/contracts/src/language.ts). Retain English as the source and fallback for new keys.
2. Register the catalog in [translate.ts](../packages/workbench/src/i18n/translate.ts). Expose the language in Settings, accept its saved value, and use its locale for number, date and time formatting.
3. Add localized built-in names, starter content and user-guide routing. Keep existing stored names and IDs readable. Decide separately whether input recognition or content in a particular language needs new coverage.
4. Extend [i18n coverage](../test/i18n-coverage.test.ts) and the desktop language scenarios. Check both an explicit choice and the system setting. Switch languages without restarting, and inspect light and dark palettes at normal and narrow widths. See the [desktop guide](../apps/desktop/README.md#develop-and-test) for the isolated test package.

Set `CETE_VISUAL_DIR` to an existing output directory when you run the UI suite to save screenshots. The Windows interface job uploads these as the `desktop-i18n-screenshots` artifact.

## 简体中文

[English](#english)

### 新增或修改界面文案

用 `t()` 包裹完整的英文原文，在 `packages/workbench/src/i18n/zh-*.ts` 对应文件里添加简体中文翻译。确有同词异义时再加前缀，例如 `review::Open`，译文里省略前缀。变化的值用具名占位符传入，给译者留出调整语序的空间。数字和日期跟随当前界面语言。数量变化会影响语法时，分别提供完整的源键。

React 工作台读取当前界面语言。桌面主进程以及其他非 React 界面通过 `tFor(language, key, params)` 显式指定语言。内置智能体和团队的文案来自 Contracts，通过已有展示函数读取。保持已保存的 ID 和路由使用的名称稳定。切换界面语言后，对话、模型输出、用户填写的名称和文件内容仍显示原文。

### 业务逻辑使用结构化数据

用字段传递状态、原因、ID 和操作。宿主文案通过 `notice(key, params)` 创建，在展示时翻译模板。参数可以是嵌套通知，也可以是名称、路径等应显示原文的数据。为旧客户端和已保存的记录保留原有文本回退路径。`en-host.ts` 和 `en-contracts.ts` 保留仍在读取的历史键。仅供模型阅读的提示词和工具元数据用英文。对话回复遵循共享的 `REPLY_LANGUAGE` 规则。摘要和记忆等供人阅读或复用的内容采用对话或任务的语言。

术语及适用场景见[上方双语表](#choose-terms-by-context)。任务页内使用「通知」。按照实际操作区分「复核」「验收」和「审批」，顺序回复用「接力」，交接任务用「交接」。

### 新增语言

1. 在 [Contracts](../packages/contracts/src/language.ts) 增加界面语言标识与 BCP 47 映射。新键继续用英语作原文与回退。
2. 在 [translate.ts](../packages/workbench/src/i18n/translate.ts) 注册词典。让语言出现在设置中，接受已保存的选项，数字、日期和时间都用对应的区域设置格式化。
3. 补充内置名称、起始内容和使用手册入口的本地化。旧数据中的名称和 ID 仍须可读。单独检查是否需要扩展用户输入识别或特定语言内容的覆盖范围。
4. 扩展[翻译覆盖测试](../test/i18n-coverage.test.ts)和桌面语言用例，验证手动选项和跟随系统两种情况。运行时切换语言，在正常和较窄的窗口中检查浅色、深色界面。隔离打包的操作见[桌面说明](../apps/desktop/README.md#开发和测试)。

运行界面测试前，把 `CETE_VISUAL_DIR` 设为已有的输出目录即可保存截图。Windows 界面检查会上传 `desktop-i18n-screenshots` 测试产物。
