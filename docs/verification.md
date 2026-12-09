# 鲸集设计与验证

## 设计取舍

Grok Bot 让角色共享工作文件，并从公共技能库选择每个角色使用的技能。鲸集把这两个交互落到 DSH 宿主上。团队目录为同房间的 Agent 提供共同的默认路径，技能库只保存文本指令，由编辑器为每个智能体分配。模型、原生文件工具、沙箱与审批沿用宿主能力。对 Grok Bot 的调查依据是公开产品与架构说明。 [Grok Bot 工作电脑](https://docs.grok.com/grok-bot/computer-and-apps) · [Grok Bot 技能](https://docs.grok.com/grok-bot/skills-routines-and-automations)

## 真实 DSH Web 验收

在独立的 DSH 0.2.2-rc.5 Web 配置中使用 DeepSeek Flash 和浏览器 UI。操作包含创建角色、组队、配置目录、发消息和读取工具结果。测试素材均为示例数据。

| 场景 | 验收结果 |
| --- | --- |
| JavaScript 求和模块 | 仅点名开发鱼开始。测试鱼通过房间接力读取实现，写下独立的测试并执行。随后用宿主 Node.js 重跑生成的测试，核对空数组和混合整数的结果。 |
| 海草数据汇总 | 上传四行 CSV，分析鱼生成 `totals.json`，复核鱼独立复算并输出 `review.md`。文件核验得到 sea = 7、reef = 5，工具日志记录了房间内私信。 |
| 社区换书活动 | 编辑鱼与校对鱼在圆桌中写入 `notice.md` 和 `checklist.md`，检查活动时间、场地和三本书上限，并观察无补充时跳过发言。 |
| 技能与设置 | 在插件详情保存宿主配置并创建技能。在角色编辑器分配后执行同一类检查，分别查看已分配和未分配角色的回复。 |
| 停止与后台任务 | 从鲸集工作台 停止进行中的聊天并确认活动运行数回到零。在 DSH 聊天通过 `cete_ask` 发起后台任务，用 `job_output` 读取完成状态。 |
| Agent 附件 | 使用鲸集工具从相对路径上传 UTF-8 文件，再导出到项目目录。源文件与导出文件的字节一致，工作区及允许的临时目录之外的写入由 DSH 拒绝。 |
| 安装包 | 从本地 `.tgz` 安装到独立 Web profile，检查宿主侧栏、工作台、运行状态和初始角色。 |
| 项目自动交接 | 在真实工作台配置研发与 QA 能力，从项目页只提交目标和验收条件。独立 QA 发现预置求和缺陷并退回，原研发修复后由 QA 验收新版本。另一项目等待研发空闲后自动执行，两个项目分别生成文件。 |
| 项目重启恢复 | 强制结束隔离的 DSH Web 进程。新进程启动后，原先执行中的项目仍为中断，等待人工处理。排队项目在原生 Agent 服务就绪后恢复，各执行了一次研发和 QA 阶段。 |
| 多文件账本与记忆 | 从工作台发起账本 CLI，交付实现、CLI、测试和 README 四个文件。复跑生成的 15 项测试，覆盖精确分币、负值、无效小数和 CLI 退出码。另一个项目禁用角色记忆，产物只采用自己的项目备忘。 |

`pnpm run verify` 覆盖类型、构建和自动化回归。回归包含三种房间协作方式、路径校验、角色技能、原请求与发言归属、房间私信范围、部分失败、取消、SSE 事件、同目标并发冲突、自定义模型适配和八个 DSH 工具接口。真实端到端环境为 Web。自定义模型路由使用自动化模拟流验证，Desktop 原生窗口未单独验收。

## 项目与角色记忆

Claude Code 将用户指令和自动积累的经验分开，按仓库加载有大小限制的记忆入口。OpenAI Agents SDK 将会话历史与提炼后的记忆分开，允许独立控制读取和生成。Grok Bot 保存角色级记忆，团队共享的学习可由负责人审核。鲸集采用用户维护的角色说明与项目备忘，另提供可选的 QA 草稿，用户确认后才进入项目备忘。会话历史、文件检查结果和已批准的项目约定各自保留。 [Claude Code](https://code.claude.com/docs/en/memory) · [OpenAI Agents SDK](https://openai.github.io/openai-agents-python/sandbox/memory/) · [Grok Bot](https://docs.grok.com/grok-bot/bots#what-a-bot-remembers)

账本项目的首轮草稿夹带了用于验收的页脚标记和临时执行细节。收紧草稿规则后，复验中的 QA 只留下整数分币约束和两种可复验的命令。测试先确认这份草稿未进入项目备忘，再通过界面填入、编辑和保存。角色记忆、QA 的草稿和人工保存的项目备忘各有范围。

## DSH Market 准备

仓库包含可安装的 `dsh.bundle`、宿主版本范围、许可证、发布归档流程、位图图标和截图清单。目录投稿条目通过上游条目校验器。条目对应上游的 `data/plugins/ZzimaR__dsh-cete.yml`，公开提交需要可访问的 GitHub 仓库和可下载的发布包。 [DSH Market 投稿规则](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/contributing.md) · [DSH 索引格式](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/plugin-market.md)

## v0.1.1 本地候选版

在干净的 DSH 0.2.2-rc.5 Web 配置中安装本地包并进入鲸集。安装演示在未安装鲸集的 Web 配置中录制，协作演示使用 DeepSeek Flash 和示例任务，角色均以「鱼」命名。

- 浏览器覆盖会话隔离、上传与发送竞态、历史翻页和 390px 顶栏。使用 `pnpm run test:browser`。
- 配好模型后，`pnpm run test:browser:live` 验证自然语言生成角色草稿、确认创建、定时任务手动试跑、搜索历史和记忆管理入口。
- 真实项目验收中，独立 QA 退回预置求和缺陷，研发修复后重新验收。核对分项证据、宿主作业关联、版本文件差异、人工确认和保存技能。用 Node 独立复算交付结果。
- 安装指引参考 [Yanfield 的短演示](https://github.com/ZzimaR/dsh-yanfield#install) 与 [DSH Market 的预构建包安装方式](https://github.com/dsh-market/dsh-market#install)。安装包排除演示素材，GIF 保留在仓库中。
