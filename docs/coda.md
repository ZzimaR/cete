# Cete Coda · 鲸语

[English](#english) · [简体中文](#简体中文) · [Offline checks / 离线验证](../evals/coda.md)

## English

[Memory and sources](memory.en.md#cete-coda) covers settings, corrections and reminders. Coda's default local recall works with Chinese, English and mixed direct chats. No embedding model, download or background model request is needed. The selected chat model receives the permitted evidence when answering.

| Stage | Behavior |
| --- | --- |
| Write | With [local recall](../packages/core/src/memory/coda/write.ts), short statements in direct chats can leave references to the original message. Explicit requests can save editable notes. In rooms, “Remember …” and “Forget …” can propose adding or archiving shared notes for confirmation. Ordinary room discussion stays out of this index. |
| Project handover | [ProjectReviews](../packages/core/src/memory/coda/project.ts) holds references to independently accepted public work. It checks the original request, receipt, reviewer, supporting checks, current membership and room decisions on recall. The same room and project can retrieve up to two references from the latest 48 candidates. Without a project they stay in the original session. A topic match can put a reference on hold for clarification. Earlier results give context and cannot certify current files. |
| Resolve | [The local index](../packages/core/src/memory/coda/index.ts) keeps up to 2,048 references per agent, session and project combination. [CodaReader](../packages/core/src/memory/coda/reader.ts) verifies each original message against its recorded digest, masks explicitly corrected clauses and filters withdrawn history from the live window. |
| Rank | [CodaRequest](../packages/core/src/memory/coda/request.ts) combines permitted quotes and eligible records, removes duplicate sources and uses BM25 for lexical matches. Existing saved memories retain their scoped full-text search under [recall/](../packages/core/src/memory/recall/retrieval.ts). Names, identifiers and specific terms help when paraphrases share few words. |
| Deliver | [Context assembly](../packages/core/src/context/builder.ts) respects the budget and source validity. Aggregate diagnostics include candidate, exclusion and duplicate counts, token estimates and elapsed time. Keep message text and identifiers out of these counters. |

[Project handover](memory.en.md#revisit-reviewed-work) works in `local` mode even with the background model off. In `learn` mode it requires the background model to be enabled. The lookup itself adds no model request. Manual mode, clean sessions and turning off agent memory in the room disable project handover. A public message such as `Forget task-…` with the actual task ID withdraws that reference immediately while handover is enabled. The task and chat remain available for inspection.

A direct chat reference stays private even if its agent joins a room. Deleting a room removes its sessions and archives its scoped memories. The agents, their own memories and user folders remain. A clean session disables long-term memory. Withdrawals persist across restarts. Reminders require separate permission and do not create scheduled tasks.

To diagnose a regression, fully quit Cete, launch with `CETE_CODA=0` and compare the same synthetic conversation. Remove the variable and restart to restore Coda. Keep the profile and withdrawal records intact. Upgrade settings can differ from new profile defaults.

## 简体中文

[记忆与来源](memory.md#cete-coda)介绍了设置、更正和提醒。鲸语默认在本机检索中文、英文和中英混合私聊，无需下载向量模型，也无需为检索额外调用后台模型。回答时，所选聊天模型会收到允许使用的证据。

| 阶段 | 行为 |
| --- | --- |
| 写入 | 启用[本机自动回忆](../packages/core/src/memory/coda/write.ts)后，私聊中的简短陈述可以留下指向原消息的引用，显式口令可另存为可编辑的记忆条目。群聊中的「记住……」「忘记……」可生成新增或归档共享记忆的待确认提案。普通群聊讨论不进入该索引。 |
| 项目交接 | [ProjectReviews](../packages/core/src/memory/coda/project.ts) 记录已公开、经独立验收的交付引用。回忆时核对原始请求、回执、验收人、补证记录、当前群成员和群内决定。同群同项目可从最近 48 条候选中引用最多两条。没有项目时仅在原会话使用。仅凭主题匹配时会先暂停引用，等你澄清。历史结果供参考，当前文件仍要重新核验。 |
| 回读 | [本地索引](../packages/core/src/memory/coda/index.ts)按智能体、会话和项目的组合最多保留 2,048 条引用。[CodaReader](../packages/core/src/memory/coda/reader.ts)核对原消息校验值、遮蔽已更正子句并清洗短期历史窗口。 |
| 排序 | [CodaRequest](../packages/core/src/memory/coda/request.ts)合并有权使用的原话和记录，按来源去重，以 BM25 排序。已保存的记忆在 [recall/](../packages/core/src/memory/recall/retrieval.ts) 保留按权限范围限定的全文检索。改写后可能缺少共同词语，此时提供名称、编号或具体关键词更容易找到原话。 |
| 交付 | [上下文组装](../packages/core/src/context/builder.ts)检查预算和来源有效性。诊断统计包括候选、过滤和去重数量、估算用量及耗时。统计值不包含消息正文或标识符。 |

[项目交接](memory.md#回查已验收的工作)在 `local` 模式下关闭后台模型也可用。在 `learn` 模式下需要开启后台模型。查找交付本身不额外调用模型。手动模式、干净会话和在群里禁用智能体记忆都会关闭项目交接。启用时，在群里公开发送「撤回 task-…」，换成实际任务编号，即可立即撤回这条引用。原任务和聊天记录仍可查看。

智能体加入群聊后，私聊引用仍属私聊。删除群聊会删除该群的会话并归档群记忆，保留成员、成员自己的记忆和用户文件夹。干净会话停用长期记忆。撤回后重新启动也不会恢复原引用。顺带提醒需单独授权，不会创建定时任务。

排查问题时，完全退出 Cete，设置 `CETE_CODA=0` 后启动，用同一组模拟对话对照。移除变量并重启即可恢复鲸语。请保留原配置与撤回记录。升级用户沿用的设置可能与全新安装的默认值不同。
