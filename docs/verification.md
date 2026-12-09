# 鲸集设计与验证

## 设计取舍

Grok Bot 让角色共享工作文件，并从公共技能库选择每个角色使用的技能。鲸集把这两个交互落到 DSH 宿主上。团队目录为同房间的 Agent 提供共同的默认路径，技能库只保存文本指令，由编辑器为每个智能体分配。模型、原生文件工具、沙箱与审批沿用宿主能力。对 Grok Bot 的调查依据是公开产品与架构说明。 [Grok Bot 工作电脑](https://docs.grok.com/grok-bot/computer-and-apps) · [Grok Bot 技能](https://docs.grok.com/grok-bot/skills-routines-and-automations)

## 真实 DSH Web 验收

在独立的 DSH 0.2.2-rc.5 Web 配置中使用 DeepSeek Flash 和浏览器 UI。操作包含创建角色、组队、配置目录、发消息和读取工具结果。测试素材均为示例数据。

| 场景 | 验收结果 |
| --- | --- |
| TypeScript 求和模块 | 仅点名开发鱼开始。测试鱼通过房间接力读取实现，写下独立的测试并执行。随后用宿主 Node.js 重跑生成的测试，核对空数组、零、负数和非法入参的结果。 |
| 海草数据汇总 | 上传四行 CSV，分析鱼生成 `totals.json`，复核鱼独立复算并输出 `review.md`。文件核验得到 sea = 7、reef = 5，工具日志记录了房间内私信。 |
| 社区换书活动 | 编辑鱼与校对鱼在圆桌中写入 `notice.md` 和 `checklist.md`，检查活动时间、场地和三本书上限，并观察无补充时跳过发言。 |
| 技能与设置 | 在插件详情保存宿主配置并创建技能。在角色编辑器分配后执行同一类检查，分别查看已分配和未分配角色的回复。 |
| 停止与后台任务 | 从鲸集工作台停止进行中的聊天并确认活动运行数回到零。在 DSH 聊天通过 `cete_ask` 发起后台任务，用 `job_output` 读取完成状态。 |
| Agent 附件 | 使用鲸集工具从相对路径上传 UTF-8 文件，再导出到项目目录。源文件与导出文件的字节一致，工作区及允许的临时目录之外的写入由 DSH 拒绝。 |
| 安装包 | 在独立 Web profile 验证插件加载、宿主侧栏、工作台、运行状态和初始角色。 |
| 记忆与冲突更新 | 在单聊与项目频道触发自动记忆建议，确认后跨智能体自动召回全局偏好，冲突偏好生成对比更新卡片并就地更新；项目频道记忆由成员共享且严格按作用域隔离。 |
| 技能与定时联动 | 创建、编辑、回滚技能版本，导入导出 `SKILL.md`，通过 `/` 手动调用并在重新生成时保留技能；通过 Agent 原生 `cete_memory_*` 与 `cete_skill_read` 工具读写记忆与按需读取技能；定时任务绑定技能并校验工具权限与版本记录。 |

`pnpm run verify` 覆盖类型、构建和自动化回归。回归包含四种房间协作方式（总管、@接力、圆桌、单轮）、路径校验、SQLite FTS5 混合记忆检索与 Token 预算、自动提取与冲突更新、技能加载策略与版本回滚、`SKILL.md` 导入导出、Agent 作用域工具、原请求与发言归属、房间私信范围、部分失败、取消、断点续跑、上下文压缩、Cron 定时任务与技能联动、SSE 事件、同目标并发冲突、自定义模型适配和 DSH 工具接口。真实端到端环境为 Web。自定义模型路由使用自动化模拟流验证，Desktop 原生窗口未单独验收。

## 记忆与技能体系

鲸集将项目模型统一为项目频道（Room），并建立三层作用域隔离的本地 SQLite 记忆体系（`user` 全局偏好、`bot` 角色经验、`room` 项目共享记忆）以及可按需加载的结构化技能库（支持 `always / auto / manual` 加载模式、`/` 显式调用、版本历史回滚与 `SKILL.md` 导入导出）。后台提取与 Agent 记忆写入统一遵循可配置的 `memoryWritePolicy`（默认建议确认模式）与 `backgroundModelMode`（默认跟随当前智能体模型），并在发送给后台模型前执行本地密钥脱敏。 [Claude Code](https://code.claude.com/docs/en/memory) · [OpenAI Agents SDK](https://openai.github.io/openai-agents-python/sandbox/memory/) · [Grok Bot](https://docs.grok.com/grok-bot/bots#what-a-bot-remembers)

## DSH Market 准备

仓库包含可安装的 `dsh.bundle`、宿主版本范围、许可证、发布归档流程、位图图标和截图清单。目录投稿条目通过上游条目校验器。条目对应上游的 `data/plugins/ZzimaR__dsh-cete.yml`，公开提交需要可访问的 GitHub 仓库和可下载的发布包。 [DSH Market 投稿规则](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/contributing.md) · [DSH 索引格式](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/plugin-market.md)

## 浏览器回归

- 浏览器回归覆盖会话隔离、上传与发送竞态、历史翻页和 390px 顶栏，使用 `pnpm run test:browser`。
- 配好模型后，`pnpm run test:browser:live` 验证自然语言生成角色草稿、确认创建、定时任务手动试跑、搜索历史与记忆/技能中心入口。
- 安装包排除演示素材，GIF 与截图保留在仓库中。
