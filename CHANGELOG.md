# Cete 更新日志 / Changelog

[简体中文](#简体中文) · [English](#english) · [GitHub Releases](https://github.com/ZzimaR/cete/releases)

## 未发布 / Unreleased

### 简体中文

- 右侧面板的长标题显示省略号时，「＋」按钮仍紧跟最后一个标签。

- 切换智能体、群聊或会话后，右侧面板保持原来的开关、宽度和选中标签。重启后可直接回到打开的报告、文件列表和流程视图。退出时会保存最近调整的窗口大小和位置。

- 侧栏会记住展开的文件夹、文件列表位置、流程节点和任务选择。点星号可为当前会话保存一个网页和阅读位置，再次打开时由你决定是否加载。终端可在原工作目录重新启动，不会重放命令。「设置 → 数据与备份」新增本机存储占用明细，可单独清除侧栏记录。

- 侧栏会在本机记住长报告和文本预览的阅读位置。切换会话、关闭文档或重启 Cete 后，重新打开就能接着读。鼠标悬停在「引用追问」按钮上时，底下的文字不再透出来。

- Cete 改用 Apache 2.0 许可证，可在「设置 → 关于 → 开源许可」查看全文和版权声明。

- 切换界面语言会同步更新托盘、菜单和主要页面。用量、文件大小和时间显示跟随界面语言。新的定时任务结果、验收说明和引用预览在展示时本地化，保留原始对话及用户填写的内容。

- 群聊按开始发言的位置显示负责人的回复，成员提前交稿也不会把它挤到后面。交回负责人的中间结果默认收起，可逐条查看。负责人直接向你汇总，长报告可点开侧栏、在聊天中展开或复制全文。

- 通过任务面板或 `@成员 /status`、`/pause`、`/resume`、`/cancel`、`/steer` 操作群聊任务。普通聊天不再按控制短语执行。进度查询只显示本会话的公开任务。独立验收期间切换项目目录会暂停交付。

- 负责人可以邀请多位成员独立提案，在其他工作进行时处理分歧。正式验收区分实际缺陷和证据不足。补证后可复核原稿，交付前会检查版本。重启后继续处理未送达的结果。同群同项目可以查回已公开、已验收的交付记录，也可以撤回引用。

- 群聊里直接发送目标即可按需分工。手动并行和接力收在「＋ → 指定成员」，多人群默认不再全选。连续重复读取相同内容时会提醒模型改变做法，仍无进展就结束本轮工具调用。后台任务完成后若在汇总排队前退出，重新打开 Cete 可接着安排汇总。汇总发布前会再核对已验收文件，版本不符就暂停。

- 群聊收到调研、开发和验证相结合的请求时，会优先选择能派工的负责人。负责人可以在派工时指定独立验收人，并对照原始要求汇总结果。修复了部分任务完成顺序下漏掉汇总、接力交回时重复汇总和空回复放行后续任务的问题。后台模型读取任务摘要、分页和搜索结果时会遮挡疑似密钥。

- 「暖白」用杏橙色标示开关，深色模式对应浅杏色。菜单高亮跟随键盘和鼠标，关闭动效也会关闭弹窗遮罩动画。单会话的草稿留在原行，窄窗口里的「回到底部」不会盖住输入内容。

- 在输入框按 Ctrl / ⌘ + Shift + P 可边写边预览 Markdown。上下文用量会区分估算与模型记录。聊天、任务中心和交付内容统一展示表格、公式、代码与多级清单。

- 「定时任务」先显示已有安排，编辑时保留原有位置。新增「每日」选项，直接选择本地时间，也可继续使用固定间隔和 Cron。关闭前会提醒未保存的修改。

- 任务列表优先展示已有工作。点击「新建任务」再选择单人执行或只读复核，临时收起表单会保留填写的内容。

- 点击群聊分工记录里的「查看流程」，即可在右侧查看并排的任务或编号的接力步骤。任务完成后仍可从记录回看。

- 侧栏导航从七行收为四行，保留自定义顺序，只高亮当前会话。展开后能看到谁在处理哪个文件、谁在等谁，以及哪些操作需要批准。其他运行中的会话可按需展开。点击群聊任务可直达对应成员，任务编号和超时时间收进「运行详情」。更新浅色和深色主题，统一选中项、按钮、输入框和设置页的样式。

- 统一记忆系统至 Cete Coda 架构，移除遗留的 Atlas 开关与历史命名，并将写入策略收敛为「在本机自动回忆（本机零模型）」「我自己保存」和「用模型从对话中学习」三档。本机模式下群聊支持显式「记住……」「忘记……」口令并生成待确认提案，不索引普通讨论；模型学习模式统一整合原话协议分类、群聊方案选择、纠正例外与群聊自主整理。

- 智能体概览中，最近的工作、最近改动的文件和下次运行的悬停高亮贴合卡片边框和圆角。悬停可查看被截断的工作标题和摘要。设置搜索优先高亮名称完全匹配的设置行，避免误选分组标题。

- 在侧栏右键点击智能体或群聊，或点击行尾的「⋯」，即可新建会话、查看全部会话、置顶或取消置顶、编辑和删除。群聊还可以移动到分组。删除前会要求确认。

- 侧栏用数字显示群聊未读回复，单聊显示圆点。任务中心只为待处理事项显示角标，通知移入任务中心。移除会话颜色标签和颜色筛选，保留已有数据。清空会话时明确说明影响范围。

- 群聊并行和接力会参考本会话最近的公开消息，支持用「请安排」指定成员。私下咨询次数用完后停止提供该工具。主会话运行中也能从公开消息发起只读侧问。重启后等待确认的任务单独标注，汇总卡隐藏调度指令。

- 新群和已有群统一使用智能协作。发送任务时自动选择成员，也可点名并调整回复顺序。旧群保留成员、聊天记录和群聊约定，原有的协作模式设置不再生效。

- 可以从单条消息新建分支，交接草稿移到更多菜单。区分同名文件、历史计划和记忆范围，合并重复的失败提示。

- 修复使用账号插件的智能体在单聊和群聊中携带工具时无法发送请求的问题。本地执行函数留在桌面端。

- 修复插件市场和已安装列表中只有标题能点开详情的问题。现在可以点击整张卡片，包括图标、说明、状态和空白区域。插件名称和说明跟随界面语言，所有市场卡片使用相同的间距，版本号统一在详情中查看。所有官方插件从 1.0.0 开始。

- 修复升级后默认模型所属的插件尚未安装时无法启动的问题。Cete 暂用 DeepSeek 自己的模型，并保留原插件的模型偏好。

- 官方插件市场统一由 [cete-plugins](https://github.com/ZzimaR/cete-plugins) 提供。仍从桌面端仓库读取市场的旧版本需要升级才能继续浏览和下载插件。

- [cete-plugins](https://github.com/ZzimaR/cete-plugins) 独立提供 ChatGPT 和 Antigravity 插件。桌面安装包不再包含这两个插件。在「插件 → 插件市场」下载安装签名包，安装后读取已有账号和连接。插件自带登录、模型、用量和图标动画，断开或退出全部账号后可卸载。新增界面 SDK，支持沙箱页面、侧栏、弹窗和纯界面插件。市场新增 DeepWiki、Microsoft Learn、只读 GitHub 和只读 Linear 模板。模板更新按安装来源匹配。

- 自动改文件模式下，常见的 `rg`、`grep`、`Select-String` 和部分 `git grep` 搜索直接返回结果。修正只读目录影响联网审批的问题，扩大敏感文件保护范围，并收紧外部助手的授权判断。
- 会话菜单可直接选颜色，输入框下方只保留上下文和草稿用量。从收件箱返回时恢复网页面板和浏览历史。
- Windows 便携版不再接管安装版的快捷方式。无法定位开始菜单时跳过快捷方式修复，应用仍可启动。

- 单聊和群聊都可以在同一个会话里设置主目录，添加只读或可修改的文件夹。输入 @ 可为本条消息指定目录。回复中也能调整目录和权限，本地智能体下一步会读取新设置。文件变更和撤销按所属目录区分。
- 完成提示音默认使用「珍珠落水」，可在「设置 → 通知与声音」试听和选择全部五款音效，包括原版气泡音。
- 群聊可为每位成员单独调节推理强度。连接或刷新模型时读取服务商提供的档位，并补充 OpenAI 和 Gemini 各型号的支持。
- 群聊面板直接打开群设置，旁边的侧面板图标打开文件、任务和成果。共享工作目录显示当前会话的文件夹。每位成员可单独选择仅在本群使用的模型。
- 修复打开群聊概览、流程或成果后删除当前群聊可能导致的黑屏。删除其他群聊时保留当前会话和草稿。
- 私聊和群聊新建会话时可以选择工作文件夹或从零开始。草稿可直接换目录，已保存的会话换目录会另开新会话。侧栏默认在会话旁显示文件夹，也可按文件夹分组。各智能体和群聊的最近文件夹独立管理。
- 切换智能体或群聊时复用已加载的会话目录，只刷新当前目标的会话。

- Cete Coda（鲸语）在本机检索中英文私聊原话，无需额外配置。新用户默认开启自动回忆，另存记忆时显示轻提示。已有用户保留原设置。

- 对话按阶段显示思考、工具活动和进展文字。新一轮思考出现在已发出的进展文字之后，回复完成后也保留这些阶段。
- 聊天正文和输入框对齐，输入框宽度最多为 736 像素。头像在宽屏时放在正文左侧，在空间不足时与名字同排。

- **工作台国际化改为英文源键。** `packages/workbench` 界面文案改为以英文作为源键（同名不同义的文案通过 `ctx::` 前缀消歧，英文模式下由 `stripContext()` 去除），简体中文译文移至 `packages/workbench/src/i18n/zh-*.ts`；运行时、后端与持久化数据中的中文消息继续通过 `en-host.ts` 和 `en-contracts.ts` 兼容，并新增 `test/i18n-coverage.test.ts` 在 CI 中校验中文覆盖率。

- **统一会话与群聊权限。** 打开项目后不再强行锁成只读，私聊可按会话自由切换权限；群聊支持在盾牌菜单和群概览侧栏里直接按当前会话调整每位成员的权限，或一键切换「全群只读」。ACP/Antigravity 智能体在「自动改文件」模式下同样支持免问联网搜索。
- **修复后台任务渲染与头像。** 后台任务回复保留完整的左侧 30px 头像与对齐列；超长结果截断时保留 Markdown 换行、标题、列表与代码块结构，收件箱与任务中心分页展开的长文本也使用 Markdown 渲染，补齐英文界面的完整结果提示与任务状态翻译，`file:///` 文件链接支持点击预览。
- **优化输入框、模型选择器与智能体概览。** 「模型和技能」与「头像」卡片移至智能体「概览」页顶部；模型选择器的方案余量面板移至选择器外侧，保留液态动画且不再遮挡模型列表；输入框支持图片附件缩略图与点击预览、Markdown 列表自动续行，并修复浅色模式下输入框光标对比度问题。
- **Windows x64 测试版安装包。** 从「开始」菜单启动 Cete。已有解压版继续使用同一份用户数据。覆盖安装或卸载保留用户数据与项目文件。
- **重做模型选择。** 点输入框里的模型名，左侧图标切换服务商，右侧按服务商分组列出模型。每个模型旁边标着推理强度，点开或按住拖动，在波纹滑块上连同强度一起选好。服务商很多时，图标列单独滚动，余量水杯固定在分隔线下面。模型较多时可以点星标收藏。同一服务商里的模型按服务商给出的顺序排列。
- **ChatGPT 快速模式。** 模型支持时，推理强度面板里会出现「快速模式」开关。打开后当前会话回复更快，也会更快用完方案额度。以前登录过的账号会在启动时自动更新模型列表。
- 修复弹出菜单展开时轻微抖动，以及设置页滚动条伸到窗口关闭按钮旁边的问题。
- **重做余量显示和 ChatGPT 连接。** 模型列表左侧用水杯表示余量，用得越多水位越低。悬停后每项额度单独一条，写明剩余比例和多久后重置。连接 ChatGPT 时会显示正在等待授权，可以随时取消。
- **重做插件页。** 每个插件是一张卡片，写明用途和包含的内容，点开后有单独的详情页。最上面是「连接订阅方案」：连接 ChatGPT 后，模型列表里就有它的模型。在 Windows 上，ChatGPT 和 Antigravity 连接后，余量会自动显示在模型列表、「用量与预算」和托盘的悬浮窗口里，不用再单独打开开关。ChatGPT 的余量读取自本机 Codex 应用。以前打开过 Antigravity 余量的会保持连接。Antigravity 目前只显示余量，不能用来对话。
- 「用量与预算」分成「订阅额度」和「本机统计」，前者由各家账号统计，后者只算 Cete 发出的调用。
- 侧栏导航列表末尾的「更多」可直接打开隐藏入口或自定义排序。导航和智能体列表采用统一的左右留白。
- DeepSeek 官方连接支持按需查询余额。ChatGPT 可前往官网管理用量，切换账号和刷新模型无需重新登录。
- 从设置新建会话后可直接输入。重建管家后，消息中的默认姓名跟随界面语言。工作室会为复核保留回合，暂停时可从进度中查看此前的成果和未验收草稿。群聊点名后明确禁止命令时，同轮也会禁用异步委派。
- 在团队模板中选择「推理挑战组」，让三名成员依次提出假设、寻找反例和裁定。工作室暂停后可补充要求再恢复，也能看到剩余回合。报告返工时会提示作者精简超长正文。
- 招募预览显示当前默认权限与已有成员的实际权限。更新新建角色的交付和复核分工，工作室会退回超过明确字数上限的报告。重复测试 MCP 服务时保留本次令牌和工具选择。
- 科研和数据分析工作室在团队模板中显示成员头像，与预览及新建群聊保持一致。
- 鱼才码头的团队模板从 22 个精简到 9 个。软件开发组统一负责新功能、修复和回归测试。旧名称仍可搜索，已有群聊不变。
- 科研工作室和数据分析工作室可直接创建群聊，在托管工作区开始或选择已有项目文件夹。需要逐阶段复核时，可在模板预览底部单独创建报告，跟踪进度并下载含依据的 ZIP。
- Windows 和 Linux 上，侧面板的展开、关闭按钮会避开系统窗口按钮。
- 对话头像与输入框内的文字左对齐，宽屏下名字、正文和文件卡片另起一列。群聊切换回复顺序时不再叫回明确排除的成员，重试前会检查发言人是否仍在群内。
- 使用 Chat Completions 时，工具失败会明确告知模型。单独写一句「不要执行命令。」可在当前轮次隐藏终端工具，保留已授权的文件工具。
- 修复侧栏长名称与置顶按钮重叠、点击个人头像时菜单缩动的问题。管家的默认名称和简介跟随界面语言，删除智能体移到概览。托盘的概览窗口会贴着图标正上方打开，图标收在 Windows 隐藏区域时也一样。
- ChatGPT 模型可在设置、智能体和会话中选择推理强度。支持关闭推理的模型会额外显示 Off。
- 修复了 ChatGPT 授权页面打不开，以及浏览器授权后账号验证失败的问题。之前尝试过登录的用户可以直接重试。登录失败时会提示具体步骤。
- **DSH 插件单独维护。** 插件的代码、测试和发布流程移到 [`dsh-plugin` 分支](https://github.com/ZzimaR/cete/tree/dsh-plugin)，以后单独发布。这里只保留桌面版。已发布的插件不受影响，桌面版仍可从 DSH 导入数据。
- **重做右侧面板。** 打开时先看到一张清单：文件、审查、终端、浏览器、任务列表、追问、命令记录和动态，群聊还有概览、流程和成果。点开的内容变成带图标、可以关闭的标签，旁边的「+」继续添加。每个会话记住自己的标签。窗口较窄时面板占满对话的位置，不再把页面挤乱。
- **自带终端。** 在当前会话的工作目录里打开你自己的命令行，可以同时开几个，关上面板程序也继续运行。智能体看不到也用不了它。智能体运行过的命令改到「命令记录」。
- **自带浏览器。** 在面板里打开网页，或预览本机正在运行的项目，例如 `localhost:3000`。网页和 Cete 的数据隔开，不能读取本机文件，也不能使用摄像头和麦克风。地址栏里的普通文字会用必应搜索，本机路径不会发出去。
- **侧栏顶部更紧凑。** 去掉了标志，收起侧栏、定位、展开分组和排序按钮移到左边。自己调整过的顺序不变。
- **常驻系统托盘。** 右键托盘图标可以打开 Cete、新建会话、进设置、开关开机启动和退出。有请求等你批准而窗口收起时，图标显示红点。第一次使用时，关闭窗口默认收到托盘，可在设置里改。Windows 上的右键菜单和应用里的菜单样式一致，打开时会收起悬浮窗口。以前保存过的选择不变，Linux 默认直接退出。
- **更贴合系统。** Cete 记住窗口的位置和大小。任务栏图标的右键菜单可以新建会话和打开设置，macOS 有完整的菜单栏和程序坞菜单，输入框和选中的文字支持右键剪切、复制和粘贴。开机启动支持 Windows、macOS 和 Linux。
- **按钮统一样式。** 任务、项目和会话里的小按钮用同一套高度、圆角和颜色，文字按钮不再带下划线。
- 修复数据目录经过链接或联接时 Cete 无法启动的问题。
- **侧栏入口不再重复。** 「记忆」直接显示在左侧栏，不用先点「更多」。技能统一放在「插件」里。
- **可以查看开源许可。** 「设置 → 关于 → 开源许可」列出安装包里用到的开源组件和它们的许可证全文。
- 修复桌面版智能体在使用工具时不知道今天日期的问题。查看回复用到的记忆时，带例外的规则显示你自己的原话。英文界面的记忆页显示内置智能体的英文名。
- **每个模型单独设置。** 在「设置 → 模型」里点一个模型，可以调整它的推理强度、默认是否用快速模式、上下文上限、用到多少时整理较早的内容、显示名称、是否接收图片和价格。自定义接口和汇集多家的服务还能指定支持哪几档推理强度。留空或选「默认」就按服务商给出的信息，也可以一次全部恢复。后台学习现在可以单独选一个模型。
- **按钮和选中项有了统一的样式。** 按钮的底色和背景一致，外面一圈细线，只有每页最主要的按钮保留填色。选中的会话、导航和列表项用柔和的底色标出，没有边框。开关恢复滑动动画，输入框里的模型名前显示服务商的图标。侧栏分组标题靠左对齐，箭头移到文字右侧，悬停时出现。
- **重做模型设置。** 左边列出已连接的服务商，右边直接开关它的模型，不用再打开弹窗。整页只有一条滚动条，服务商列表和搜索框会留在视野里。列表标出每个模型的上下文长度和推理强度，ChatGPT 的模型也可以逐个隐藏。新增内置服务商 MiniMax。OpenRouter 这类汇集多家的服务按厂商分组。更换密钥和断开连接收进「…」菜单，断开前会先确认。DeepSeek、ChatGPT、Kimi、MiniMax、硅基流动、OpenRouter 和 LM Studio 显示官方图标，其他服务商显示首字母。
- **接入真实的 MCP 服务。** 常见的官方参考服务现在能直接测试和使用，以前大多数工具会因为参数结构被拒绝。命令可以只写 `npx`、`uvx` 这样的程序名，也可以直接粘贴服务说明里的 JSON 配置。服务需要的密钥作为环境变量加密保存。测试失败时显示程序自己的报错。市场会标出已安装和可更新，更新前显示新增和改动的内容。
- **文件列表能看完整了。** 以前超过 60 项的文件夹会悄悄少列，现在分批显示，最多 2000 项，再多会写明还有多少没列出。附加目录里的子文件夹和文件也能打开预览。
- **每天的用量按模型分色。** 用过多个模型时，柱状图把每天的用量按模型叠放并附图例，用得最多的 5 个之外归入「其他」。
- **询问都用 Cete 自己的窗口。** 退出时仍有任务、打开外部链接、放弃未保存的记忆，以及恢复页上的重置和恢复，都不再弹系统提示框。没有改动过的记忆直接关闭，不再询问。
- **文件有了彩色图标。** 文件树、改动、预览和附件按类型显示图标，Markdown、TypeScript、Python、图片和常见文件夹一眼就能分清。图标来自 [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme)（MIT 许可）。
- **重新排版会话侧栏。** 标签放进顶栏，去掉重复的标题和框线。文件树整行可点，层级有引导线。「与 HEAD 比较」可以同时展开多个文件，终端和任务的空白页有统一的提示，追问的输入框固定在底部。
- **群聊更紧凑。** 回复之间的空白减少约三分之一，操作按钮仍在鼠标悬停时出现。
- **重做用量页。** 四个总数、每天的用量和过去一年的日历排成一页，日历有星期、月份和颜色说明。下方用一张表查看用在哪里，预算和价格收在最后。
- **做完会响一声。** 回复完成、失败或等你批准时播放 Cete 自己的提示音，音量可调，也能关掉。系统通知默认关闭，关闭后等你批准时也不再弹出，只闪动任务栏。两项都在「设置 → 输入与通知」。
- **设置里各归各位。** 用量与预算、记忆、关于成为设置里的分区，头像菜单里的「用量与预算」直接打开对应分区。导入对话移到「数据」，检查更新和反馈移到「关于」。群聊概览不再重复列出文件，主目录和附加目录都在「文件」标签里切换查看。
- **左侧栏更清爽。** 分组之间留白更清楚，展开箭头在鼠标悬停时出现。会话已经列在下面时，上面的智能体不再重复显示未读和时间。
- **看得清的思考状态。** 气泡和小鱼改为平滑图形，在 125% 和 150% 缩放下形状完整。旁边显示最新一句思考，点开看全文。模型写完一句、正在准备下一步命令时，状态继续更新，不再像卡住。没有步骤的回复不再多出「回复详情」一行，模型和用量在鼠标悬停时显示。
- **追问更好用。** 回答显示完整格式，过程和停止状态都看得到。关闭侧栏或切换标签后内容还在，接着问会沿用同一个分支。主会话有新消息时，下一个问题从最新处开始。
- 修复回复结束后文件改动卡片被输入框挡住、侧栏文件名没有对齐、窄窗口用量日历变形、按钮提示盖住菜单，以及插件清单提醒贴边的问题。
- **少打断你。** 没有单独设置权限的智能体现在默认「自动改文件」，授权目录里的修改和联网不再逐次询问，可在「设置 → 智能体默认值」改回「每次询问」。`git status`、`git diff`、读文件这类只看不改的命令直接给出结果。测试、构建等常见命令选「本会话都允许」后，换参数也不再问。删除、推送、发布和直接带代码的命令每次都问。
- **聊天内容居中，比输入框略窄。** 头像挂在正文左侧，不再把内容挤向右边。名字、正文、代码、改动文件和你的消息在输入框两侧各收进一点，正文与输入框里的文字从同一条线开始。
- **重新设计设置页。** 搜索框和选中的分区用同样大小的框，分区按类别用细线隔开。内容去掉一层层卡片，改用标题、留白和细线区分，按钮、下拉、输入框和开关统一高度与底色。设置里不再有动画，按下「高级选项」时文字不会晃动，切换分区后从顶部开始。
- 智能体权限里不存在的「跟随桌面默认设置」已移除，未设置时直接显示实际生效的权限。「单轮超时」改名为「无进展超时」，并说明它在多久没有新内容时停止回复。

- 修复窄窗口会话标题与按钮重叠的问题。等待 ChatGPT 浏览器授权时，已登录账号仍能继续对话。取消导入后不再写入会话。

- 桌面版支持从 Codex 和 Claude Code 选择导入本地聊天，调整左上角按钮，截取窗口或区域作为附件。使用指南增加双语手册、快捷键、更新检查和问题反馈。

- 桌面版可在系统浏览器授权 ChatGPT 并使用 Responses。新增年度用量热力图、每天的用量和可跳转的会话排行。新调用和预算按本地日期计算。

- 桌面版新增「插件」，从左侧栏或设置都能打开，集中查看已安装的插件、插件市场、技能和 MCP 服务。可接入本地和远程 MCP，逐项授权、安装和分享插件清单，并在安装前校验市场下载。

- 会话侧栏统一文件、分段审查、命令、子任务和只读追问，群聊保留流程与成果。侧栏常显新建智能体和群聊的加号。

- **桌面会话管理。** 右键或按 `Shift+F10` 管理标签、未读、免打扰、复制与导出。侧栏可按颜色筛选、收起全部和定位会话。

- **历史与恢复。** 每个会话首次写入时迁移到 SQLite，保留旧 JSON，取消 1,000 条自动裁剪。升级前关闭所有宿主并备份完整目录，降级需还原原备份。已裁剪的消息无法找回。桌面开发版新增本地轮换快照、有限重启和独立恢复页。恢复不会重放后台任务。
- **断线自动重连。** 桌面版与插件自定义模型遇到断网、限流、服务繁忙或回复到一半断开时，自动重试最多 5 次，间隔从约 1 秒逐次翻倍到 16 秒，回复上方显示「正在重新连接 2/5」和倒计时。重连会重写这一段，已经执行过的工具不会重复执行。密钥错误、余额不足和证书错误不重试。DSH 原生请求仍由宿主处理。
- **数据文件损坏时继续可用。** 记忆或技能文件损坏时换成新的空文件，会话列表损坏时根据聊天记录重建，界面会说明。原文件保留在数据目录的 `damaged` 文件夹。
- **删除就是删除。** 删除消息或清空聊天后，原文会从历史文件里抹掉，迁移时留下的旧 JSON 副本也一并删除。自动快照和你导出的备份不受影响。

- **更干净的左下角。** 只留头像和名字，整行都能点。设置和深浅色切换移进头像菜单，设置仍可用 `Ctrl+,` 打开。不再显示默认模型，未连接模型时才提示。
- **新的默认主题「海雾」。** 冷白背景配深海蓝按钮。喜欢原来的样子，可以在「设置 → 外观 → 主题」里选「暖白」。每个主题都有浅色和深色，由下面的「显示模式」决定。两个主题里最浅的那档灰字都调深了一些，更容易看清。
- **统一的弹出菜单。** 所有下拉和弹出菜单用同一套圆角、间距和阴影，深色下也能看清边缘。列表靠近窗口底部时向上展开，不再被截掉，较长的名称也能看全。智能体很多时列表最高 330 像素，超出后滚动，滚动条全软件统一为细圆条。
- **弹窗都能用键盘操作。** 所有弹窗都能按 `Esc` 关闭，按 `Tab` 不会跑到后面的页面，关闭后回到原来的位置。有未保存的修改时仍会先问。
- **标签页、数量标记、空白提示和时间统一写法。** 同样的控件在每个页面样子一致，方向键可以切换标签页。时间都写成「5 分钟前」，超过 7 天显示日期。
- **提示条统一样式。** 出错、提醒和确认都用同一种白色卡片，左侧彩色图标说明轻重，能处理的问题直接带按钮，例如数据损坏时的「恢复备份」。
- **重画的头像。** 四个旧群聊头像换成结伴鲸鱼、珊瑚小鱼、救生圈和鲸尾浪花，已经在用的群聊会自动换上。章鱼和抹香鲸重画，蓝鲸、独角鲸、海豚和座头鲸补了高光。
- **两个新的双人团队。** 「科研证据核查」先摘录来源和原始数字，再写可引用的结论。「指标复算搭档」先找出重复和缺失的记录，再复算分子和分母。添加时可勾选「添加后填入示例草稿」，例子只填进输入框，由你决定是否发送。
- **更整齐的侧栏。** 图标、头像和折叠箭头排成一列，文字排成另一列，行高和字号统一。选中时不再加粗，文字不会跳动。「智能体与招募」在鼠标悬停时显示。首页的标题移到建议上方，中间不再空一大片。
- **群聊 → 项目 → 会话。** 侧栏按项目排列会话，点项目旁的「+」直接在那里新建。只有一个项目时不显示这一层。自定义分组和「我的群聊」并列显示，「按项目筛选」已去掉。
- **项目约定只有一份。** 在同一个文件夹工作的智能体和群聊共用一份约定。以前各写各的，内容不同时会列出来由你合并，不会覆盖。文件夹搬走后可以指向新位置，会话、约定和记忆会跟过去。升级时自动转换，旧版本读不到转换后的约定，请先备份。
- **决定跟着项目走。** 在项目里记住的群聊决定默认只在这个项目里用，确认时可以改成用在所有项目。偏好和升级前的记忆仍用在所有项目。
- **重做「群聊分栏」。** 最左侧一列显示每个群聊的头像，点开后是它的项目和会话，可以拖动排序。未读和待处理的提示标在头像上。侧栏在这种布局下加宽 64 像素。
- **群聊都有头像。** 群聊不再用一个字当头像，以前选了字母的会自动换成默认头像。照片丢失时也显示默认头像。
- **换模型时保留推理强度。** 新模型没有你选的档位时，使用最接近的一档，例如 Max 换到最高只有 XHigh 的模型时使用 XHigh，一样近时取较强的一档。以前会退回默认值。
- **使用手册更短。** 手册只留日常操作，记忆、分工与验收、工作目录与权限各有单独的说明页。
- **桌面版改文件更可靠。** 修改 Windows 换行的文件不再失败，换行和文件开头的 BOM 保持原样，也能撤销。找不到原文或原文重复时会说明原因，可以一次替换全部。文件里的密钥给模型看时已打码，写回打码内容会被拒绝，不会盖掉真正的密钥。
- **桌面版读长文件和搜索整个项目。** 读取带行号，长文件分页，没读完会写明还剩多少，上限从 1 MB 提高到 10 MB。新增按文件名查找，内容搜索支持正则表达式和整个文件夹，跳过 Git 忽略的文件。受保护的文件不会出现在结果里。
- **用你提问的语言回复。** 用英文提问时回复英文，不再受中文提示词、记忆或之前的对话影响。验收方案和对话压缩摘要也使用原来的语言。
- **界面语言跟随系统。** 系统是中文时显示中文，其他语言显示英文。可以在设置里固定为简体中文或 English，和系统不同也可以。插件仍跟随 DSH 的语言。
- **内置智能体和团队模板有中英两版。** 新添加的智能体、大管家和入门示例使用界面当前的语言。已经添加的智能体保留原来的设定。
- **内部提示词统一为英文。** 群聊规则、记忆说明、任务验收和对话压缩改用英文。识别中文说法的规则没有变，旧聊天照常使用。
- **桌面版能运行命令。** 智能体可以跑测试、构建和 Git，运行前会显示完整命令和目录等你批准，可以只允许一次，也可以在本会话的同一目录内都允许。命令使用你的系统账户权限，没有沙箱隔离。
- **后台命令。** 开发服务器这类命令可以在回复结束后继续运行，显示在输入框上方，随时可以停止。私聊里的后台命令结束后，智能体会自动接着处理。退出应用会停止全部命令。
- **联网搜索和读网页。** 智能体可以搜索并读取公开网页，默认在联网前询问。搜索使用 Parallel 和 Exa 的免费服务，不用密钥，各有次数限制。不能访问本机和局域网地址，含有疑似密钥的内容不会发出去。
- **计划模式。** 在输入框的「+」里打开，智能体只查资料和列计划，不改文件也不运行命令。计划单独显示成一张卡片，看过后点「按计划开始」。
- **步骤清单。** 桌面版的智能体做多步任务时会列出步骤，正在做的一步转圈，做完一步勾一步。私聊当前步骤显示在输入框上方，点击展开。群聊和历史清单留在回复里。侧栏用浅灰选中背景，去掉阴影。
- **按钮圆角和输入框一致。** 普通按钮的圆角从 6 像素改为 10 像素。
- **子智能体。** 智能体可以把互不相关的部分同时交给几个子智能体，等结果回来再汇总。展开执行过程能看到每个子智能体的步骤。每条回复默认同时跑 3 个，可设 1 到 8 个，超出排队，停止时取消。不再嵌套，权限不超过主智能体。
- **桌面权限。** 只读、每次询问、自动改文件（默认）、完全放行。完全放行需确认，扩展和名单修改始终逐次询问。
- **能连续工作更久。** 每次回复的步数上限默认 100 步，最高 500 步，以前设置的较小数值会改为 100。到了上限时，智能体会说明做到哪里，不再直接报错。内容快装满时自动整理较早的步骤，然后继续。
- **读取项目里的 `AGENTS.md`。** 智能体会遵守工作目录里的 `AGENTS.md`，没有时读取 `CLAUDE.md`。

### English

- The add button stays next to the last tab in the side panel even when a long title is truncated.

- Switching agents, rooms or sessions keeps each panel's visibility, width and selected tab. Open reports, file lists and Flow views return after restart. Quitting saves the latest window size and position.

- The side panel remembers expanded folders, file list positions, workflow steps and task selections. Star a page to save its address and reading position for this session. Reopen it on demand, or start a fresh terminal in the same working folder without replaying commands. Settings → Data & backup shows local storage usage by category and lets you clear panel history separately.

- The side panel saves your place in reports and text previews locally. Pick up where you left off after switching sessions, closing a document or restarting Cete. Hovering over “Quote and ask” no longer reveals the text underneath.

- Cete now uses the Apache License, Version 2.0. The full license and copyright notice are available under **Settings → About → Open source licenses**.

- Switching languages updates the tray, menus and workbench. Usage, file sizes and times follow the interface language. New schedule results, review messages and quote labels are localized when displayed, preserving original conversations and user-entered text.

- Room replies keep their place when teammates finish before the speaker. Submissions to the lead start folded and open individually. The lead addresses you directly. Open a long report in the side panel, expand it in chat or copy the full text.

- Use the task panel or address a member with `/status`, `/pause`, `/resume`, `/cancel` or `/steer`. Ordinary chat no longer acts as a task command. Progress requests show only public work in the current session. Switching project folders during independent review pauses delivery.

- A lead can request independent proposals and resolve disagreements while other work continues. Reviewers distinguish defects from missing evidence and can recheck a sealed draft after evidence arrives. Reports check file versions, and pending results can be delivered after a restart. In the same room and project, members can recall public, accepted deliveries. You can withdraw those references.

- Send a goal directly in a room to let the team divide the work. Manual parallel and sequential assignments now share **+ → Choose members**. Larger rooms start with no members selected. Repeated identical inspections prompt the model to change approach, then end tool use for the turn if nothing changes. If Cete exits between task completion and scheduling the final report, it can resume scheduling on restart. The report pauses if reviewed files no longer match.

- For room requests that combine research, implementation and testing, Cete favors a lead who can delegate. The lead can assign an independent reviewer and check the final delivery against the original request. Fixed missing summaries when tasks finished out of order, duplicate reports after a handoff back to the lead, and empty replies letting dependent work start. Task summaries, pages and search results mask suspected credentials for background models.

- Warm white uses apricot switches with a lighter shade in dark mode. Menu highlights follow the keyboard and pointer. Reduced motion now covers dialog backdrops. A single chat keeps drafts in its own row, and Back to bottom stays above the composer in narrow windows.

- Press Ctrl / ⌘ + Shift + P in the composer to preview Markdown as you write. Context usage distinguishes estimates from model reports. Chats, tasks and deliveries share formatting for tables, math, code and nested checklists.

- Schedules opens on your list and keeps your place while editing. Select Daily to pick a local time, or use a fixed interval or cron. Closing the editor prompts you about unsaved changes.

- The task list puts existing work first. Select **New task** to assign a task to one agent or request a read-only review. Collapsing the form keeps the draft.

- Select **View workflow** in a room assignment to see parallel tasks side by side or numbered steps on the right, even after the work ends.

- The default sidebar fits seven navigation actions into four rows, preserves your custom order and highlights only the current session. Expand it to see who is working on which file, who is waiting for whom and what needs approval. Reveal other running sessions on demand. Select a room task to jump to that member. Task IDs and timeouts are under **Run details**. Light and dark themes now share consistent selections, buttons, inputs and settings.

- Unified the memory system under Cete Coda, retired legacy Atlas naming and switches, and converged write policies into three choices: local recall (default, zero background model), manual saving, and model-assisted learning. In local mode, rooms handle explicit “Remember …” and “Forget …” commands as pending proposals without indexing ordinary discussion; model learning combines verbatim agreement classification, room option selection, correction rules with exceptions, and automatic room organization.

- Hover highlights follow the card edges and corners for recent work, changed files and the next run on agent pages. Hover to read truncated work titles and summaries. Settings search highlights the exact matching row before considering a partial match in a group heading.

- Right-click an agent or room in the sidebar or use its ⋯ button to start a session, browse all its sessions, pin or unpin it, edit it, or delete it with confirmation. Rooms can also be moved to a group.

- Rooms show unread reply counts and direct chats show dots. The Tasks badge counts only items needing attention. Other notifications remain in a separate tab. Session color labels and filters are hidden without deleting saved data. Clearing a session names the affected conversation.

- Parallel and sequential room work can use recent public messages in the same session. Chinese requests to assign named teammates now work. Consultations stop at the limit, read-only side questions can start during a run, and task cards distinguish unconfirmed runs and hide internal summary instructions.

- All rooms now use smart collaboration. Cete chooses speakers for each request, or you can mention members and adjust the reply order. Existing rooms keep their members, history and agreements. Previous collaboration settings no longer apply.

- Branch from a message or find handoff drafts under More. Distinguish same-name files, past plans and memory scope, and show duplicate errors only once.

- Fix agent requests failing in DMs and rooms when account plugins receive tools. Local handlers stay in the desktop app.

- Fixed plugin cards in Marketplace and Installed so clicking the icon, description, status or padding opens details just like clicking the title. Localized names and descriptions follow the interface language. All marketplace cards share one grid and show versions in the details. All official plugins start at 1.0.0.

- Fixed startup after upgrading when the plugin for the default model is missing. Cete uses DeepSeek’s own model and keeps the plugin’s model preferences.

- [cete-plugins](https://github.com/ZzimaR/cete-plugins) now serves the entire official marketplace. Upgrade older desktop versions that fetch the catalog from the desktop repository to keep browsing and downloading plugins.

- [cete-plugins](https://github.com/ZzimaR/cete-plugins) provides separate ChatGPT and Antigravity packages. Desktop no longer bundles them. Download signed packages in Plugins → Marketplace to restore existing accounts and connections. The new UI SDK supports sandboxed pages, panels, dialogs and view-only plugins. Packages supply sign-in, models, usage and animated icons. Disconnect or sign out of all accounts to uninstall. The market adds DeepWiki, Microsoft Learn, read-only GitHub and read-only Linear templates. Template updates follow the installation source.

- Auto-edit answers common `rg`, `grep`, `Select-String` and some `git grep` searches directly. Read-only folders no longer change web approvals. More sensitive files are protected and external agent requests are checked more strictly.
- Pick colors directly in the session menu. Only context and draft usage stay below the composer. Returning from the Inbox restores the browser panel and its history.
- On Windows, portable builds preserve the installed app’s shortcut. Cete skips shortcut repair when the Start menu location is unavailable so startup can continue.

- Set a primary folder and add read-only or editable folders to a room or direct chat session. Type @ to target a folder for one message. Change folders and permissions during a reply and local agents pick them up at the next step. File changes and undo distinguish files by folder.
- Pearl drop is the default completion sound. Preview and choose from all five sounds, including the original bubbles, in Settings → Notifications & sound.
- Set reasoning effort for each member in a room. Connecting or refreshing models reads advertised levels, with expanded support for OpenAI and Gemini models.
- Room panel opens room settings. The adjacent side panel icon opens files, tasks and results. Shared folders shows the current session folder. Each member can use a different model in each room.
- Fixed a blank window when deleting the current room with Overview, Flow or Results open. Deleting another room keeps the current session and draft.
- Choose a working folder or start from scratch in new direct chats and room sessions. Drafts keep their text when changing folders. Switching folders in a saved conversation starts a new session. The sidebar shows folder names alongside sessions, with optional grouping by folder. Each agent and room keeps its own recent folders.
- Switching agents or rooms reuses the loaded session catalog and refreshes only the current target.

- Cete Coda searches original Chinese and English messages in direct chats on this device without extra setup. New profiles enable automatic recall and show a quiet confirmation for saved notes. Existing preferences are preserved.

- Conversations group reasoning, tool activity, and progress text into stages. New reasoning follows earlier progress text, and the stages stay visible after the reply finishes.
- The conversation aligns with the composer, which is capped at 736 pixels. Avatars sit beside the column when there is room and next to the sender name on narrow views.

- **English-key i18n for the workbench.** `packages/workbench` UI copy now uses English source keys (with optional `ctx::` disambiguation prefixes stripped by `stripContext()` in English mode) and Simplified Chinese translations in `packages/workbench/src/i18n/zh-*.ts`. Runtime, backend and persisted Chinese messages remain compatible via `en-host.ts` and `en-contracts.ts`, and `test/i18n-coverage.test.ts` enforces Chinese coverage in CI.

- **Unified session and room permissions.** Opening a project no longer locks the session to read-only. Direct chats can switch permissions per session, and group chats let you adjust each member's permission for the current session or toggle **All read-only** directly from the shield menu and room overview drawer. ACP/Antigravity agents under **Auto-edit** also allow web search without prompting.
- **Fixed background task rendering and avatars.** Background task replies now keep the standard left avatar column and header; truncated long results preserve Markdown line breaks, headings, lists and balanced code fences; paginated long results in Inbox and Tasks render Markdown properly; the full-result footer and task status/handoff labels are localized in English; and `file:///` links open in the file preview.
- **Improved composer, model picker and agent overview.** Moved **Model and skills** and **Avatar** cards to the top of the agent **Overview** tab; moved the plan usage detail panel outside the model selector while keeping the liquid-fill animation; added image attachment thumbnails with click-to-preview and smart Markdown list continuation in the composer; and fixed light-mode input cursor contrast on Windows.
- **Windows x64 beta installer.** Open Cete from the Start menu. The installer reuses the unpacked app's user profile. Installing an update or uninstalling preserves user data and project files.
- **A new model picker.** Select the model name in the message box. Icons on the left switch providers, and models are grouped by provider on the right. Each model shows its reasoning effort, and pressing or dragging it opens a dial with waves that chooses the model and the level together. With many providers, their icons scroll on their own and the plan glasses stay below a line. Star the models you use most when the list is long. Models of one provider keep the order it gives them.
- **Fast mode for ChatGPT.** When a model offers it, the reasoning panel has a Fast mode switch. Replies in the current session arrive sooner and use your plan faster. Accounts that signed in before get an updated model list at startup.
- Fixed menus twitching slightly as they open, and the scrollbar in Settings reaching up to the window buttons.
- **New plan limits and ChatGPT connection.** A glass beside the model list shows what is left, and its water goes down as you use the plan. Pointing at it lists every limit with what is left and when it resets. Connecting ChatGPT shows that it is waiting for your browser and can be canceled at any time.
- **A new plugin page.** Each plugin is a card that says what it does and contains, with a page of its own. At the top you connect a plan. Connecting ChatGPT adds its models to the model list. On Windows, the limits of ChatGPT and Antigravity then appear by themselves in the model list, under Usage and budgets and in the tray overview, without a separate switch. ChatGPT limits are read from the Codex app on this computer. If you had Antigravity limits on, it stays connected. Antigravity only shows its limits for now and cannot be used for chats.
- **Usage and budgets** now separates **Plans**, counted by each account, from **On this computer**, which covers only requests made by Cete.
- More appears at the end of sidebar navigation, with hidden items and sidebar customization. Navigation and agent rows share the same side gutters.
- Check the official DeepSeek balance on demand. Manage ChatGPT usage on its website, and switch accounts or refresh models without signing in again.
- Type immediately after starting a session from Settings. Messages from a restored Butler show its default name in the interface language. Studios reserve turns for review and let you open earlier work and unapproved drafts from the paused plan. An explicit instruction against commands after a mention also disables background delegation for that turn.
- Try Logic challenge in Team templates. Three agents propose a hypothesis, test it against counterexamples and reach a verdict in turn. Paused studios show the remaining turns and accept new instructions on resume. Authors get more specific guidance when shortening a rejected report.
- Hiring previews show default access and each returning agent’s access. New roles have clearer delivery and review duties. Studios send overlong reports back for revision when they recognize an explicit limit. Retesting an MCP service preserves the current token and tool choices.
- Research Studio and Data Analysis Studio show the same member avatars in Crew Dock, the preview and newly created rooms.
- Crew Dock now offers nine team templates, down from 22. Software development covers features, fixes and regression testing. Former names remain searchable and existing rooms are unchanged.
- Create a Research Studio or Data Analysis Studio room and start in the managed workspace or choose an existing project folder. For reviews at each stage, start a separate guided report from the bottom of the template preview, track progress and download the ZIP with supporting evidence.
- Side panel controls now stay clear of the native window buttons on Windows and Linux.
- Portraits align with the composer text. Names, replies and file cards share a second column on wide screens. Changing reply order keeps explicitly excluded members out, and retry checks that the speaker still belongs to the room.
- Chat Completions now marks failed tool results. A standalone “Do not use the shell.” hides shell tools for that turn while keeping permitted file tools available.
- Long sidebar names now leave room for the pin button, and profile pictures stay still when pressed. The Butler’s default name and description follow the interface language. Delete agent moved to Overview. The tray preview opens right above its icon, also among the hidden icons of Windows.
- Choose reasoning effort for ChatGPT models in settings, per agent or per conversation. Models that can disable reasoning also offer Off.
- Fixed ChatGPT sign-in failures when opening the login page and verifying the account after browser authorization. You can retry without resetting your profile. Errors now identify the step that failed.
- **The DSH plugin is maintained separately.** Its code, tests and release workflow moved to the [`dsh-plugin` branch](https://github.com/ZzimaR/cete/tree/dsh-plugin), and it will be released on its own. Only the desktop app remains here. Published plugin versions are not affected, and Desktop can still import data from DSH.
- **New side panel.** It opens with a list: Files, Review, Terminal, Browser, Tasks, Ask, Command log and Activity, plus Overview, Flow and Results in rooms. What you open becomes a tab with an icon that can be closed, and **+** beside the tabs adds more. Each session keeps its own tabs. In a narrow window the panel takes the place of the conversation instead of squeezing the page.
- **A terminal inside Cete.** Open your own shell in the working folder of the session. You can have several, and programs keep running while the panel is closed. Agents can neither see nor use it. The commands agents ran are now under Command log.
- **A browser inside Cete.** Open web pages in the panel, or preview a project running on this computer, such as `localhost:3000`. Pages are kept apart from Cete's data and cannot read local files or use the camera and microphone. Ordinary words in the address bar are searched for with Bing. Local paths are never sent.
- **A more compact top of the sidebar.** The logo is gone, and the buttons that close the sidebar, find the open session, fold groups and sort are on the left. An order you chose yourself stays.
- **Always in the system tray.** Right-click the tray icon to open Cete, start a session, open settings, switch start at login on or off, or quit. The icon shows a red dot when a request waits for your approval and the window is hidden. On first use, closing the window keeps Cete in the tray, which you can change in settings. On Windows the right-click menu looks like the menus in the app and closes the overview when it opens. Saved choices stay as they are, and Linux quits by default.
- **Closer to your system.** Cete remembers where its window was and how big. The taskbar menu starts a session or opens settings, macOS has a full menu bar and Dock menu, and right-clicking text offers cut, copy and paste. Start at login works on Windows, macOS and Linux.
- **One set of button styles.** Small buttons in tasks, projects and sessions share the same height, corners and colors, and text buttons are no longer underlined.
- Fixed Cete not starting when its data folder is reached through a link or junction.
- **No more duplicate entries in the sidebar.** Memory has its own row instead of sitting under More. Skills are found in Plugins.
- **See the open source licenses.** **Settings → About → Open source licenses** lists the open source components in the app with their full license texts.
- Fixed Desktop agents not knowing today's date when they use tools. When you look at the memories behind a reply, rules with an exception now show your own wording. The memory page uses the English names of built-in agents in English.
- **Settings for every model.** Select a model under Settings → Models to change its reasoning effort, whether it starts in fast mode, its context limit, when earlier messages are summarized, its display name, whether it takes images, and its price. For custom endpoints and services with models from many makers, you can also say which effort levels are available. Anything left empty or on Default follows the provider, and one button restores everything. Background learning can now use a model of its own.
- **One look for buttons and selections.** Buttons share the color of the page and have a thin line around them. Only the main button of a page stays filled. A selected session, section or list row has a soft plate without a border. Switches slide again, and the model name in the message box shows the logo of its provider. Group headings in the sidebar start at the left edge, with the arrow to the right of the text on hover.
- **New model settings.** Connected providers are listed on the left, and the models of the open one are switched on and off on the right, without a separate window. The page has a single scrollbar, and the list of providers and the search field stay in view. The list shows the context size and reasoning effort of every model, and ChatGPT models can be hidden one by one. MiniMax is a new built-in provider. Services with models from many makers, such as OpenRouter, group them by maker. Replacing a key and disconnecting are in the “…” menu, and disconnecting asks first. DeepSeek, ChatGPT, Kimi, MiniMax, SiliconFlow, OpenRouter and LM Studio show their official logos. Other providers show their first letter.
- **Real MCP services connect.** The common official reference servers can now be tested and used. Most of their tools used to be rejected because of their parameter schemas. A command can be a program name such as `npx` or `uvx`, or you can paste the JSON configuration from a service's instructions. Keys a service needs are stored encrypted as environment variables. A failed test shows what the program printed. The marketplace marks installed items and updates, and shows what an update adds or changes.
- **File lists are complete.** Folders with more than 60 entries used to be cut off without notice. They now load in steps, up to 2,000 entries, and say how many are left out beyond that. Files and folders inside additional directories open too.
- **Daily usage by model.** With more than one model, each day in the chart is stacked by model with a legend. Everything beyond the five most used is grouped as Other.
- **Questions appear in Cete's own window.** Quitting while agents work, opening an outside link, discarding an unsaved memory, and resetting or restoring on the recovery page no longer use system prompts. A memory you have not changed closes without asking.
- **Colored file icons.** The file tree, changes, previews and attachments show an icon for each type, so Markdown, TypeScript, Python, images and common folders are easy to tell apart. The icons come from [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme) (MIT license).
- **A cleaner conversation panel.** Tabs moved into the title bar, and repeated titles and frames are gone. Whole rows open in the file tree, with guide lines for each level. **Compare with HEAD** can keep several files open, empty terminal and task pages look the same, and the side question box stays at the bottom.
- **Tighter room chats.** The space between replies is about a third smaller. Reply actions still appear on hover.
- **A redesigned usage page.** Four totals, daily usage and a calendar of the past year share one page, and the calendar now names its weekdays, months and colors. One table shows where usage went, with budgets and prices at the end.
- **A sound when work is done.** Cete plays its own sound when a reply finishes, fails or needs your approval, with a volume control and an off switch. System notifications start switched off, and that now covers approval requests too, which only flash the taskbar. Both are under **Settings → Input & notifications**.
- **Settings in their right place.** Usage and budgets, Memory and About are now sections of Settings, and the profile menu opens usage there. Importing chats moved to Data, and update checks and feedback moved to About. The room overview no longer repeats the file list. Files switches between the primary and additional directories.
- **A calmer sidebar.** Groups are easier to tell apart, and arrows for open lists appear on hover. An agent no longer repeats the unread mark and time of the sessions listed below it.
- **A status line you can read.** The bubbles and the fish are smooth shapes that keep their form at 125% and 150% display scaling. The latest thought appears beside them, and opening the line shows all of it. The status keeps moving while the model prepares its next command, so it no longer looks stuck. Replies without steps lose their extra "Reply details" line. Their model and usage appear on hover.
- **Better side questions.** Answers show full formatting, with their progress and a note when you stop one. They stay after you close the panel or change tabs, and a follow-up continues the same branch. When the main conversation has moved on, the next question starts from there.
- Fixed the changed-files card hiding behind the message box after a reply, uneven file names in the side panel, stretched usage days in narrow windows, a button tip covering its open menu, and a plugin notice touching the edge of its card.
- **Fewer interruptions.** Agents without a permission of their own now use Auto-edit, so changes in authorized folders and web access no longer ask each time. Settings → Agent defaults switches back to Always ask. Commands that only look, such as `git status`, `git diff` and printing a file, answer at once. After you allow a test or build for the session, other arguments no longer ask. Deleting, pushing, publishing and inline code ask every time.
- **Messages are centered a little inside the message box.** The portrait hangs to the left of a reply instead of pushing it to the right. Names, text, code, changed files and your own messages sit slightly inside the message box on both sides, and replies start on the same line as the text you type.
- **Redesigned settings.** The search field and the open section are boxes of the same size, and hairlines group the sections by topic. Headings, space and hairlines replace the stacked cards, and buttons, lists, fields and switches share one height and fill. Nothing in settings is animated any more, the words of **Advanced** stay put when pressed, and every section opens at its top.
- Removed "Use desktop default" from agent permissions, which pointed to a setting that does not exist. The page now shows the permission in effect. "Reply timeout" is now "No progress timeout" and says when it stops a reply.

- Fixed overlapping conversation controls in narrow windows. The current ChatGPT account stays available during browser sign-in. Cancelling an import before it is saved leaves no new conversation.

- Desktop can import selected local Codex and Claude Code chats, customize top-left controls and attach a window or region capture. Help includes the bilingual handbook, shortcuts, a manual update check and issue reporting.

- Desktop supports ChatGPT sign-in in the system browser and streaming Responses. Usage adds a yearly calendar, daily totals and linked session rankings. New calls and budgets use local dates.

- Desktop adds Plugins, opened from the sidebar or from Settings, with installed plugins, the marketplace, skills and MCP services in one place. It covers local and remote MCP, per-tool grants, manifest installation and sharing, and verified marketplace downloads.

- The conversation panel brings together files, multi-hunk reviews, commands, subtasks and read-only follow-ups. Rooms keep their workflow and results. Persistent plus buttons create agents and rooms from the sidebar.

- **Desktop sessions.** Right-click or press `Shift+F10` for tags, unread markers, mute, duplication and export. Filter by color, collapse groups or locate the current session.

- **History and recovery.** Each session migrates to SQLite on its first write, keeping its old JSON and removing the 1,000-message cap. Stop all hosts and back up the full profile first. Downgrading requires that backup. Previously trimmed messages cannot be recovered. Desktop development builds add rotating local snapshots, bounded restarts and independent recovery without replaying background jobs.
- **Automatic reconnection.** Desktop and custom plugin models retry up to five times when the network drops, the service is busy or throttled, or a reply breaks off halfway. Waits double from about 1 to 16 seconds, and the reply shows “Reconnecting 2/5” with a countdown. Reconnecting rewrites that part of the reply and never repeats a tool that already ran. Rejected keys, spent accounts and certificate errors are not retried. Native DSH calls retain the host policy.
- **Damaged files no longer stop the app.** A damaged memory or skills file is replaced with an empty one and a damaged session list is rebuilt from the chat history, with a notice in the app. The original stays in the `damaged` folder of the data directory.
- **Deleted means deleted.** Deleting a message or clearing a chat erases its text from the history file, together with the old JSON copy left by the migration. Automatic snapshots and backups you exported are not affected.

- **A tidier corner.** The bottom left shows just your avatar and name, and the whole row is clickable. Settings and the light and dark switch moved into the profile menu, and `Ctrl+,` still opens Settings. The default model is no longer shown there. A note appears only when no model is connected.
- **Sea mist, a new default theme.** Cool white backgrounds and deep-sea blue buttons. To keep the earlier look, choose **Warm white** under **Settings → Appearance → Theme**. Each theme has a light and a dark version, set by **Mode** below it. The lightest grey text is easier to read in both themes.
- **One style for menus.** Every dropdown and popup menu has the same corners, spacing and shadow, and its edge stays visible in dark mode. Lists near the bottom of the window open upward instead of being cut off, and longer names fit. With many agents a list stops at 330 pixels and scrolls, and every scrollbar is now the same thin bar.
- **Every window works from the keyboard.** `Esc` closes every window, `Tab` no longer reaches the page behind it, and closing it returns you to where you were. Unsaved changes still ask first.
- **Consistent tabs, counts, empty pages and times.** The same control looks the same on every page, and arrow keys move between tabs. Times read “5 min ago” everywhere, with a date after 7 days.
- **One style for notices.** Errors, warnings and confirmations share a white card with a colored icon that shows how serious they are. Problems you can act on include a button, such as **Restore a backup** when data is damaged.
- **Redrawn avatars.** The four earlier room avatars are now a pair of whales, a coral reef, a life ring and a whale tail, and rooms that use them switch over on their own. The octopus and sperm whale are redrawn, and the blue whale, narwhal, dolphin and humpback have new highlights.
- **Two new two-person teams.** **Research evidence check** extracts sources and raw figures first, then writes a conclusion you can cite. **Metric verification pair** finds duplicate and missing records first, then recalculates numerators and denominators. Tick **Fill in a sample draft after adding** when adding a team to put an example in the message box. You decide whether to send it.
- **A tidier sidebar.** Icons, avatars and arrows share one column and text shares another, with one row height and text size. Selecting an item no longer makes it bold, so text stays put. “Crew and hiring” appears when you point at Crew Dock. The home page greeting sits just above its suggestions instead of leaving a large gap.
- **Rooms, projects, sessions.** The sidebar lists sessions under their projects, and the + beside a project starts a session there. With a single project this level is left out. Your own groups now sit beside **Rooms**, and the project filter is gone.
- **One set of project conventions.** Agents and rooms working in the same folder share one copy. If they used to have different ones, the versions are listed for you to merge and nothing is overwritten. When a folder moves, point the project to its new place and its sessions, conventions and memories follow. Conventions are converted during the upgrade and older versions cannot read them afterwards, so back up first.
- **Decisions stay with their project.** A room decision saved from a project applies to that project only, unless you choose all projects when confirming it. Preferences and memories saved before the upgrade still apply everywhere.
- **A redesigned room rail.** The far left shows every room's avatar. Open one to see its projects and sessions, or drag to reorder. Unread and pending marks sit on the avatar. The sidebar is 64 pixels wider in this layout.
- **Every room has a picture.** Rooms no longer use a letter, and those that did switch to a default avatar. A missing photo also falls back to the default avatar.
- **Your thinking level survives a model change.** When the new model lacks the level you chose, the nearest one is used. Max becomes XHigh on a model that stops there, and a tie goes to the stronger level. It used to return to the default.
- **A shorter user guide.** The guide keeps to everyday steps. Memory, assignment and review, and folders and permissions each have their own page.
- **More reliable edits on Desktop.** Editing a file with Windows line endings no longer fails. Line endings and the byte order mark stay as they were, and the edit can be undone. The agent learns whether text is missing or repeated and can replace every match. Secrets are redacted before the model reads a file, and writing the redacted text back is refused, so it cannot replace the real secret.
- **Long files and project search on Desktop.** Reading shows line numbers and pages long files, with a note on how much is left. The limit rises from 1 MB to 10 MB. Agents can find files by name and search whole folders with regular expressions, skipping files ignored by Git. Protected files never appear in the results.
- **Replies in your language.** A question in English gets an answer in English, whatever the language of the prompts, memories or earlier messages. Acceptance plans and conversation summaries also keep the original language.
- **The interface follows the system language.** Chinese systems show Chinese, and all others show English. You can fix it to 简体中文 or English in settings, even when the system uses the other one. The plugin still follows DSH.
- **Built-in agents and team templates in Chinese and English.** New agents, the Butler and starter examples use the current interface language. Agents you already added keep their settings.
- **Internal prompts are now in English.** This covers room rules, memory guidance, task acceptance and chat compaction. The rules that recognize Chinese requests are unchanged, and existing chats keep working.
- **Desktop can run commands.** Agents can run tests, builds and Git. You see the full command and its folder before it runs. Allow it once, or for the session in that folder. Commands run with your system account and are not sandboxed.
- **Background commands.** A development server can keep running after the reply. It is shown above the message box, where you can stop it. When a background command in a direct chat ends, the agent picks up from there. Quitting the app stops all commands.
- **Web search and reading.** Agents can search and read public web pages, asking first by default. Search uses the free services of Parallel and Exa. It needs no key, and each has its own limits. Addresses of this computer and the local network are blocked, and text with suspected secrets is not sent.
- **Plan mode.** Turn it on under **+** in the message box. The agent looks things up and writes a plan without changing files or running commands. The plan has its own card. Read it, then select **Start on the plan**.
- **Step checklist.** Desktop agents list the steps of longer work, show the current one with a spinner and tick off each step as it is done. In direct chats, expand the current step above the message box. Room and past checklists stay with the reply. Sidebar selections have a soft gray background without a shadow.
- **Buttons match the text fields.** Regular buttons now have 10-pixel corners instead of 6.
- **Subagents.** An agent can hand independent parts to several subagents at once and combine their results. Expand the steps to see what each one did. Each reply runs up to 3 at once by default, adjustable from 1 to 8. Extra tasks queue and are canceled on stop. Children cannot nest or exceed the parent’s access.
- **Desktop permissions.** Read-only, Always ask, Auto-edit (default) and Full access. Full access needs confirmation. Extensions and roster changes always ask.
- **Longer work in one reply.** A reply can take 100 steps by default and up to 500. Smaller limits set earlier become 100. At the limit the agent says how far it got instead of failing. When the context is nearly full, earlier steps are summarized and work goes on.
- **Project `AGENTS.md`.** Agents follow the `AGENTS.md` in their folders, or `CLAUDE.md` when there is none.

## v0.3.2 · 图表、公式、引用与更简单的记忆界面 / Diagrams, formulas, quotes and simpler memory screens

### 简体中文

- **流程图和公式。** 回复里的 Mermaid 图直接画出来，可放大、可看源码，颜色跟随浅色或深色主题。数学公式按排版显示，写错的公式保持原文。金额和 `$HOME` 这类写法不会被当成公式。
- **选中就能引用。** 在回复里选中一段话，点「引用追问」，这段话会随下一条消息一起发给模型。一条消息最多引用 5 段，可以来自不同的回复。
- **群聊回复去掉外框。** 每条回复只留头像、名字和时间，排法和单聊一致，同一屏能看到更多内容。
- **链接和表格更好认。** 回复里的链接和可打开的文件名改为蓝色，下划线变淡。表格按内容决定宽度，小表格不再撑满整行。
- **推理强度跟着会话走。** 输入框右下角调整的推理强度只用于当前会话，新会话从智能体设置里的「默认推理强度」开始。以前在输入框里选过的强度保留为该智能体的默认值。模型仍属于智能体，对它的所有会话生效。
- **工作时的动画。** 智能体思考时，状态文字前冒出像素气泡，调用工具时有一条小鱼游动，每换一步文字会轻轻浮上来。开启减少动效后保持静止。
- **用照片当头像。** 智能体、群聊和你自己都可以上传照片。上传后拖动、缩放选好范围，原图不会保存。
- **新的群聊头像。** 新增三个伙伴、鲸鱼母子、扬帆同行、潜水小队和灯塔，排在选择列表最前面，新建的群聊默认轮流使用。原来的四个仍可选择，已有群聊的头像不变。
- **推理强度统一用英文名。** 中文界面也显示 Off、Low、Medium、High、XHigh、Max，和服务商的叫法一致。
- **按钮细节。** 所有按钮按下时都有反馈，只有图标的按钮悬停时都会显示名称，折叠项的箭头样式一致。
- **上下文估算更接近实际。** 服务商没有返回用量时，带「≈」的数字对英文、JSON 和表格更准。有实际用量时仍显示实际值。
- **模型菜单。** 按服务商分组，模型较多时可以搜索。
- **首页。** 还没有连接模型时，只提示连接模型，不再同时列出起步建议。
- **记忆页。** 记忆按用在哪里分组，每条基本一行，左边内容、右边日期。查看原消息、置顶和编辑在指向时出现，其余操作收进菜单，手机上点「⋯」即可。待确认、已归档、已过期、经验学习和类型都在「筛选」里，有待确认的记忆时列表上方会提示。
- **更正。** 只划掉过时的那句，仍然有效的部分保持原样，下面写明新说法。
- **回复下方的来源。** 改为一行「参考了你说过的 N 句话」，展开后直接列出原话和日期，点箭头跳回原消息。
- **记忆设置。** 合并为「我自己保存」「先问我」「自动记住，并在中文私聊里引用原话（试用）」三个选择。少用的选项移到「高级选项」。原有设置保持不变，少见的组合也会照实显示。
- **后台模型关闭时给出说明。** 自动记住或建议因此停用时，设置页会写明，并可一键打开。

兼容范围与 v0.3.1 相同，无需手动迁移数据。在 DSH 插件页更新 `dsh-cete`，然后重启。

已知问题：当时的原话回忆只引用当前会话的原话。按日期询问时，它只能找到今天到期、且在今天之前说过的安排，询问其他日期会遗漏，或误取今天的安排。直接问具体事项不受影响。准时提醒请使用定时任务。

### English

- **Diagrams and formulas.** Mermaid diagrams in replies are drawn in place. Enlarge them or view the source, and their colors follow the light or dark theme. Math is typeset, and invalid formulas stay as written. Prices and text such as `$HOME` are not treated as formulas.
- **Quote a selection.** Select a passage in a reply and choose **Quote and ask** to send it along with your next message. One message can quote up to 5 passages, from different replies if you like.
- **Room replies without boxes.** Each reply shows just the avatar, name and time, laid out like a direct chat, so more fits on the screen.
- **Clearer links and tables.** Links and files you can open are now blue with a light underline. Tables size to their content, so small ones no longer stretch across the reply.
- **Reasoning effort per session.** The effort set at the bottom right of the message box now applies to the open session only. New sessions start from **Default reasoning effort** in the agent's settings. A level you chose in the message box before stays as that agent's default. The model still belongs to the agent and applies to all of its sessions.
- **Working animations.** Pixel bubbles rise next to the status line while an agent thinks, a small fish swims while it uses tools, and each new step floats into place. They stay still when motion is reduced.
- **Photos as avatars.** Upload a photo for an agent, a room or yourself. Drag and zoom to choose the area. The original photo is not kept.
- **New room avatars.** Three friends, Whale and calf, Sailing together, Submarine crew and Lighthouse come first in the picker, and new rooms take turns with them. The original four can still be chosen, and existing rooms keep their avatar.
- **English names for reasoning effort.** The Chinese interface now also shows Off, Low, Medium, High, XHigh and Max, matching what providers call them.
- **Button details.** Every button responds when pressed, every icon-only button shows its name when you point at it, and expandable sections share one arrow style.
- **Closer context estimates.** When a provider reports no usage, the figure marked "≈" is more accurate for English, JSON and tables. Reported usage is still shown as is.
- **Model menu.** Models are grouped by provider, with search when the list is long.
- **Home screen.** Until a model is connected, it only asks you to connect one and no longer lists starter prompts.
- **Memory page.** Memories are grouped by where they are used, mostly one line each with the text on the left and the date on the right. Viewing the original message, pinning and editing appear when you point at a memory, and other actions are in a menu. On a phone, tap "⋯". Pending, archived and expired memories, lessons and types are under Filter. A notice above the list appears when something needs your review.
- **Corrections.** Only the outdated sentence is struck through. The part that still holds stays as it was, with the newer wording below.
- **Sources below a reply.** One line now says how many things you said were used. Open it to see each quote with its date, and select the arrow to jump to the original message.
- **Memory settings.** Three choices replace the separate options: I save things myself, Ask me first, and Remember automatically and quote me in Chinese direct chats (trial). Less common options moved to Advanced. Existing settings are unchanged, and unusual combinations are shown as they are.
- **Notice when the background model is off.** If that stops automatic memory or suggestions, the settings page says so and can turn it back on.

Compatibility matches v0.3.1 and no manual data migration is needed. Update `dsh-cete` in DSH Plugins, then restart.

Known issues: The original quote recall preview only cites quotes from the current session. When asked by date, it only finds plans that are due today and were mentioned before today. Questions about another date can miss a plan or return today's instead. Asking about a specific item still works. Use a schedule for reminders that must arrive on time.

## v0.3.1 · 找回上文与当前日期 / Restored context and today's date

### 简体中文

- **修复：开启原话回忆试用 后丢失上文。** 已保存的原话、引用过记忆的回复，以及要发给别人的内容或长消息，不再让近期聊天从上下文中消失。已更正、归档、删除或要求保密的内容，以及复述它们的回复，不会重新带入。
- **修复：Chat 模式不知道今天几号。** 单聊、群聊、成员私信和后台任务的请求现在带上本机当前日期，自定义模型接口也一样，“今天”“明天”不再靠模型猜。Agent 模式沿用 DSH 提供的时间。
- **说明为什么没用记忆。** 原话回忆跳过记忆时，回复下方会写明原因。
- **查看原话。** 不再要求消息已加载，会自动向前翻页并定位。原消息已删除时给出提示。
- **记忆页。** 标出被更正的原话和新说法，显示记忆是否仅限原会话，并可打开来源会话。
- **设置。** 可以一步开启原话回忆试用，需要同时开启其他选项时先确认。连带关闭时会提示，并可恢复刚才的设置。
- **文案与英文界面。** 回复详情改用更直白的说法，补上遗漏的英文翻译，日期跟随界面语言。

兼容范围与 v0.3.0 相同，无需迁移数据。在 DSH 插件页更新 `dsh-cete`，然后重启。

已知问题：当时的原话回忆只引用当前会话的原话。按日期询问时，它只能找到今天到期、且在今天之前说过的安排。询问「明天的日程」或其他日期会遗漏，或误取今天的安排。直接问具体事项（如「我什么时候去牙科复诊」）不受影响。准时提醒请使用定时任务。

### English

- **Fixed: lost context with the quote recall preview on.** Saved quotes, replies that cited memories, content meant for other people and long messages no longer remove recent chat from the context. Content that was corrected, archived, deleted or told in confidence stays out, along with replies that repeat it.
- **Fixed: Chat mode did not know today's date.** Direct chats, rooms, teammate messages and background tasks now include the host's current date, also with custom model endpoints, so the model no longer guesses what "today" and "tomorrow" mean. Agent mode keeps the clock provided by DSH.
- **Why memory was not used.** When the preview skips memory, a note below the reply gives the reason.
- **View original.** The message no longer has to be loaded. Cete pages back to find it and tells you if it was deleted.
- **Memory page.** Corrected quotes show the newer wording. Cards show when a memory is limited to its original session and link to that session.
- **Settings.** Turn on the quote recall preview in one step, with a confirmation when other options must be enabled too. If a change turns the preview off, the page says so and can restore the previous settings.
- **Wording and English UI.** Reply details use plainer wording, missing English translations are filled in, and dates follow the interface language.

Compatibility matches v0.3.0 and no data migration is needed. Update `dsh-cete` in DSH Plugins, then restart.

Known issues: The original quote recall preview only cites quotes from the current session. When asked by date, it only finds plans that are due today and were mentioned before today. Questions about tomorrow or another date can miss a plan or return today's instead. Asking about a specific item, such as when a dental visit is, still works. Use a schedule for reminders that must arrive on time.

## v0.3.0 · 项目会话、协作验收与记忆 / Project sessions, review and memory

### 简体中文

本次更新面向 **DSH 插件**。独立的 Cete 桌面版计划支持 Windows 和 macOS，尚未发布。记忆与多智能体协作仍在开发，后续会有较多更新。

#### 从 v0.2.3 升级后

- **工作台与模型。** 新配置从 Cete 管家开始，按需在鱼才码头预览和添加成员。已有名单和聊天保留。智能体主页汇总任务、日程、最近改动的文件与所在群聊。支持引用回复、切换模型与思考强度，以及为 Chat 选择兼容端点。Agent 仍使用宿主配置的工具和模型。
- **会话与项目。** 一个智能体或群聊可以有多条会话，支持从消息分支、归档、搜索、项目目录和项目约定。干净会话关闭长期记忆读写。不同会话可以并行，同一目录的受控写入与命令会协调执行。工作区可预览多个文件，部分已记录的文本改动支持核对后撤销。
- **分工与验收。** 同时点名让成员独立回复，写明先后可接力。用「本条安排」设置后台并行、后台接力、总管或交付验收。收件箱汇总审批、问题和异常暂停。新验收记录可追溯原委托、检查项、返工和共同加载的群记忆。
- **记忆与来源。** 群决定可保存依据和复查条件。任务经验可待确认、修订或撤回。新增原话回忆试用，依据当前工作会话已授权的用户原话处理更正、关联证据与当日安排。中文及含汉字的混合私聊可用。英文、群聊及代理协作沿用原有检索。
- **修复。** 群聊侧栏恢复群头像。智能体主页区分不同项目的同名文件，部分记录加载失败时可重试。原会话有未发草稿时仍可从列表找回，两种原会话标识共享同一把运行锁。停止回复会暂停后续排队消息。保存记忆设置时界面会等写入完成再显示成功。

#### 兼容、升级与限制

- 包名 `dsh-cete`，支持 DSH `>=0.2.2-rc.5 <0.3.0 || >=0.3.0-rc.2 <0.4.0`。等待任务写入完成，停止共用数据目录的宿主，备份 `$DSH_HOME/cete` 和外部项目，再启动 DSH 更新插件并重启。首次使用自动扩展 SQLite。降级请先另存新版数据，再使用旧包和升级前备份。旧任务不补历史链接，旧文件不补快照。新配置上的脚本需先创建依赖的智能体。
- 在「更多 → 记忆 → 记忆偏好」选择「自动记住明确约定」并启用后台模型后，可开启原话回忆试用。试用和顺带提醒默认关闭。关闭试用恢复原召回，关闭后台模型或切回手动保存可停止自动学习。后台判断、并行与复核可能增加用量。
- 相似事项可能混淆，提醒可能遗漏，长对话可能缺少较早的摘要信息。请核对来源，准时投递使用定时任务。验收只覆盖选定的检查项。共享记忆不能作为独立佐证。会话分开后仍可能共享文件，撤销不覆盖任意终端操作。

[安装与试用](docs/guide.md)

### English

This release is for the **DSH plugin**. The standalone Cete app is planned for Windows and macOS and has no public release yet. Memory and multi-agent collaboration are under active development, with substantial updates to come.

#### Changes since v0.2.3

- **Workbench and models.** Fresh profiles start with Cete Butler. Preview and add members in Crew Dock. Existing rosters and chats remain available. Agent pages bring together tasks, schedules, recent files and rooms. Quote replies, change models and reasoning effort, or select a compatible endpoint for Chat. Agent uses the host’s tools and models.
- **Sessions and projects.** Create multiple sessions per agent or room. Branch from messages, archive, search and attach project folders and notes. Clean sessions disable long-term memory reads and writes. Sessions can run concurrently. Cete coordinates managed writes and commands in shared directories. Preview multiple files and undo supported tracked text changes after reviewing them.
- **Assignment and review.** Mention members together for independent replies or specify a handoff order. Choose parallel work, a sequence, a coordinator or delivery review under This message. Inbox gathers approvals, questions and unexpected pauses. New reviews retain the original brief, checks, revisions and information about room memories loaded by both parties.
- **Memory and sources.** Save rationales and reconsideration criteria with room decisions. Review, revise or withdraw lessons from tasks. Try the original quote recall preview for corrections, related evidence and plans using authorized user quotes in the current session. It applies to Chinese and mixed DMs containing Han characters. English, rooms and agent collaboration retain existing retrieval.
- **Fixes.** Room avatars are back in the sidebar. Agent pages distinguish same-name files in different projects and offer retries for unavailable records. Original sessions with unsent drafts stay visible. Both original-session identifiers share one execution lock. Stopping a reply pauses queued messages. Memory settings report success after the write completes.

#### Compatibility, upgrade and limits

- Package `dsh-cete` supports DSH `>=0.2.2-rc.5 <0.3.0 || >=0.3.0-rc.2 <0.4.0`. Let task writes finish, stop hosts sharing the profile and back up `$DSH_HOME/cete` and external projects. Start DSH, update the plugin and restart. SQLite upgrades on first use. To downgrade, preserve the new data separately and use the previous package and pre-upgrade backup. Old tasks and files do not gain retroactive links or snapshots. Scripts on fresh profiles must first create agents they rely on.
- Under More → Memory → Memory preferences, select Remember clear agreements and enable the background model to try quote recall. The trial and proactive reminders default off. Turn off the preview to restore previous recall. Disable the background model or select manual saving to stop automatic learning. Background checks, parallel replies and reviews may increase usage.
- Similar events can be confused, reminders missed and older summaries omitted in long conversations. Check sources and use schedules for timed delivery. Reviews cover selected checks only. Shared evidence cannot establish independent verification. Sessions may still share files, and undo cannot reverse arbitrary terminal operations.

[Installation and trial](docs/guide.en.md)

## v0.2.3 · 仓库更名与安装指南 / Repository rename and installation guides

### 简体中文

- GitHub 仓库已迁至 [ZzimaR/cete](https://github.com/ZzimaR/cete)。npm 包名仍为 `dsh-cete`，安装指南已更新。
- 与 v0.2.2 的功能和兼容范围相同，无需迁移数据。通过包名安装的用户可在 DSH 插件页检查更新，按提示重启。若插件源尚未同步，请稍后重试。通过本地包或固定链接安装的用户可使用[新版安装包](https://github.com/ZzimaR/cete/releases/download/v0.2.3/dsh-cete.tgz)更新。

### English

- The GitHub repository moved to [ZzimaR/cete](https://github.com/ZzimaR/cete). The npm package remains `dsh-cete`. The installation guides have been updated.
- Features and compatibility are unchanged from v0.2.2. No data migration is needed. If you installed by package name, check for updates in DSH Plugins and restart if prompted. Retry later if your source has not synced yet. For local or pinned URL installs, use the [new package](https://github.com/ZzimaR/cete/releases/download/v0.2.3/dsh-cete.tgz).

## v0.2.2 · 长对话与工作区预览 / Long conversations and workspace previews

### 简体中文

- 私聊和群聊根据尚未压缩的消息数量生成摘要。接力时保留当前请求，摘要失败时临时提供早期摘录。同一轮群聊最多尝试一次自动压缩。
- 群聊接力只保留一份当前请求，优先保留本轮较短的同事回复。Chat 和 Agent 会收到核对发言人、字段顺序及用户更正的提醒。
- 积压历史分批压缩。历史摘要和临时摘录可包含脱敏后的文本附件首尾，单批读取上限为 4 MiB，超出剩余额度的文件只保留名称和类型。
- DSH 提供模型窗口大小时，Cete 按估算的可用空间调整历史文本。长文本和内联文本附件需要截短时保留首尾并标明省略处，原文不变。
- 从聊天中的工作区链接只读预览支持的源码和文档。优化聊天、任务验收和设置界面。
- 与 v0.2.1 的兼容范围相同。等文件写入结束后，在 DSH 插件页更新并按提示重启，无需迁移。已有摘要不会自动重建。当前请求本身过长或包含大量图片时，仍可能超过模型窗口。

### English

- Direct messages and rooms now trigger summaries based on the number of unsummarized messages. Handoffs preserve the current request. If summarization fails, teammates receive temporary excerpts. Each room run attempts automatic compaction at most once.
- Room handoffs include the request once and prioritize short teammate replies from the current turn. Chat and Agent speakers get a reminder to check sources, field order and user corrections.
- Large backlogs are summarized in batches. Summaries and temporary excerpts can include redacted text from both ends of attachments. Files exceeding the remaining 4 MiB read budget per batch contribute only their names and types.
- When DSH reports a model window, Cete estimates the space available for history. Shortened text and inline text attachments retain both ends and show where content was omitted. Originals stay intact.
- Preview supported source files and documents read-only from workspace links in chat. This version also refines chat, task reviews and settings.
- Compatibility is unchanged from v0.2.1. Let file writes finish, update Cete in DSH and restart when prompted. No migration is needed. Existing summaries are not rebuilt automatically. A large current request or many images can still exceed the model window.

## v0.2.1 · 群聊任务与验收队列 / Room tasks and review queues

### 简体中文

- 在群面板的**流程**里查看任务依赖和委派关系，在**成果**里按页查看交付记录。侧栏会提示待答复、长时间排队和异常暂停的任务。
- 同一验收人按队列制定方案、复核交稿。等待期间执行人可处理其他任务。支持逐项验收并记录依据，复核前后会重新核对声明的文件。
- 原生后台任务可暂停提问，答复后从检查点继续。取消任务时，收件箱会把对应的提问标为已读。
- 兼容范围与 v0.2.0 相同。等正在写文件的任务结束后，在 DSH 插件页更新并按提示重启，无需手动迁移。只读复核和自定义模型不支持主动提问。命令记录只反映交稿时的运行结果。

### English

- Follow dependencies and delegation in **Flow** and browse delivery history in **Results**. Room watch flags questions, long queues and unexpected pauses in the sidebar.
- Each reviewer queues planning and delivery checks so workers can take other tasks while waiting. Reviewers can record evidence per checklist item. Cete rechecks declared files before and after review.
- Native background tasks can pause for a question and resume from a checkpoint after you answer. Cancelling a task marks its questions as read in the inbox.
- Compatibility is unchanged from v0.2.0. Let file writes finish, update Cete in DSH and restart when prompted. No manual migration is needed. Read-only reviews and custom models cannot ask questions. Command receipts reflect the run at submission time.

## v0.2.0 · 交付验收 / Delivery review

### 简体中文

与 [v0.1.5](https://github.com/ZzimaR/cete/releases/tag/v0.1.5) 相比，群聊可以把执行和验收交给两位成员。交付后，你可以核对每一版的反馈、测试结果和文件。

#### 交付与返工

- 在群聊输入框选 **＋ → 交付验收**，依次点名执行人和验收人。验收人只读复核。每次派发可设置 0–3 次自动返工，默认 1 次。
- 在已有项目中，如果没有手动指定检查项，验收人可在原生 Agent 开工前拟定检查方案。也可以在消息中指定交付文件、局部验收命令和工程验收命令。
- 执行人按 DSH 权限运行检查。返工后重新核对文件和全部指定测试。命令转入后台时跟踪原作业，缺少可信退出码时暂停并保留返工机会。验收中补充的新要求会交给执行人处理。
- 从群聊回复展开验收记录，或在任务中心筛选 **交付验收**。点文件名可只读预览仍与验收版本一致的 UTF-8 文本，单个文件上限为 256 KiB。

#### 工作台与可靠性

- **指南** 用本群成员生成可编辑的分工、接力和验收示例，保留已有草稿。发送前可核对分工。
- **本群任务** 支持按状态查看、补充要求、暂停和恢复。修复大量暂停任务挤掉运行中任务的问题。任务条和群面板共用一次刷新，只有暂停任务时停止定时查询。
- 修复文件预览挤压聊天区、长路径溢出和小屏操作错位。关闭预览后焦点回到文件按钮。补齐英文编辑器和任务状态文案。
- 实时进度和检查点会遮蔽识别到的分片凭据。最近工具步骤只展示名称和状态。修复并行检查结果顺序不稳定的问题。

#### 兼容性、升级与限制

- 支持 DSH Web 和 Desktop，兼容范围为 `>=0.2.2-rc.5 <0.3.0 || >=0.3.0-rc.2 <0.4.0`。源码构建需要 Node.js 22+ 和 pnpm。
- 从 v0.1.5 升级时，先让正在写文件的任务结束，再在 DSH 插件页更新 Cete 并按提示重启。无需手动迁移数据。源码用户可按[当时的本地安装说明](https://github.com/ZzimaR/cete/blob/v0.2.0/docs/guide.md#安装)构建并安装。
- 复核与返工会增加模型用量。检查范围以方案为准，模型可能误判。Chat 和自定义模型只能复核收到的内容。工作区文件不会随回复归档，暂停或返工也不会撤销已发生的写入。

### English

Changes since [v0.1.5](https://github.com/ZzimaR/cete/releases/tag/v0.1.5)

You can now assign work and review to two different members in a channel. After delivery, you can inspect feedback on each revision, test results and files.

#### Delivery and revisions

- Choose **＋ → Review delivery** in a channel. Mention the worker first and the read-only reviewer second. Allow 0–3 automatic revisions per assignment. The default is one.
- In an existing project, the reviewer can plan checks before a native Agent starts if you have not specified them. You can also list deliverable files, a local check and a project check in the message.
- The worker runs checks under DSH permissions and repeats all required checks after each revision. Cete follows the original background job. A missing verifiable exit code pauses work without spending a revision. Instructions added during review go back to the worker.
- Expand the review history on the channel reply or filter **Tasks** by **Review delivery**. Click a file to preview it read-only if it still matches the reviewed version. Previews support UTF-8 text up to 256 KiB per file.

#### Workbench and reliability

- The **Guide** fills in editable examples for parallel work, handoffs and reviews using channel members. Existing drafts stay intact. Check the assignments before sending.
- **Room tasks** groups work by status and lets you steer, pause or resume individual tasks. A large backlog of paused tasks no longer hides running work. The task bar and channel panel share updates and stop polling when only paused tasks remain.
- Fixed cramped conversations beside file previews, overflowing paths and misplaced controls on small screens. Closing a preview restores focus to the file button. Updated English editor labels and task messages.
- Live progress and checkpoints mask recognized credentials split across streamed text. Recent tool steps show only names and statuses. Parallel checks now appear in a consistent order.

#### Compatibility, upgrade and limits

- Supports DSH Web and Desktop with `>=0.2.2-rc.5 <0.3.0 || >=0.3.0-rc.2 <0.4.0`. Source builds require Node.js 22+ and pnpm.
- To upgrade from v0.1.5, let active file writes finish, update Cete in DSH Plugins and restart if prompted. No manual data migration is required. For source builds, follow the [installation instructions for that release](https://github.com/ZzimaR/cete/blob/v0.2.0/docs/guide.en.md#install).
- Reviews and revisions require additional model calls. Coverage is limited to the review plan and models can make mistakes. Chat and custom models can only review supplied content. The reply archive excludes workspace files. Pausing or requesting revisions does not undo writes.
