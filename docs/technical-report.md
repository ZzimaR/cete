# Cete 技术报告 · Technical report

**v0.3.0-beta.1 草稿，尚未发布** · 2026-12-24

[中文论文](research/study.zh.md) · [English paper](research/study.en.md) · [数据与复算 / Replication](../evals/comparison/beta-memory/README.md) · [升级说明 / Upgrade](../CHANGELOG.md)

## 先看结论

**新版比旧版更会找历史记录，仍会漏掉该想起的约定。** 在相同的 DeepSeek Flash 阅读和判分条件下，英文问答提升明显。更难的中文对话里，简单的增量 BM25 排序做得更好。

| 实验 | 0.2.3 | 候选版 | 同预算检索对照 |
|---|---:|---:|---:|
| LongMemEval S，完整历史 | 122/500 | **370/500** | SQLite 360/500 |
| LongMemEval Oracle，给定相关会话 | 344/500 | **396/500** | SQLite 390/500 |
| 中文 2.2，直接问答 | 524/2,184 | **609/2,184** | 增量 BM25 698/2,184 |
| 中文 2.2，自然对话综合分 | 36.16 | **42.89** | 未测 |

自然对话按 536 段计分，满分 100。在应该提起旧信息的 248 段中，候选版有 85 段带入至少一处标注依据。直接问答使用已提供的历史，不能证明自动写入可靠。英文两个面板共用问题。以上均为本地评测，无法直接对照其他系统的榜单分数。

**给群里共享一个决定时，来源是否关联很重要。** 12 个模拟工作场景中，原值改变后，手工副本全部继续提供旧值，关联副本全部停止使用。只修改私人备注时，关联副本也会暂停，仍有重新确认的成本。

**多人协作的明确收益限于特定流程。** 8 项要求不变的验收中断测试里，保留草稿让执行人调用从 16 次降到 8 次，正确交付仍各只有 1 份。早期 26 个软件修复任务中，单人迭代和同事独立诊断各通过 13 个。尚无证据表明默认增加成员会稳定提高正确率。

## English summary

Beta improved over 0.2.3 in controlled English QA. Its 370/500 on LongMemEval S was close to SQLite at 360/500. On Chinese 2.2 direct questions it trailed an incremental BM25 ranking control, 609 versus 698 out of 2,184. The natural-use score rose from 36.16 to 42.89 out of 100 across 536 dialogues. Cited evidence reached the reader in 85 of 248 expected-recall dialogues. These same-model tests use supplied histories. They do not establish reliable extraction or a leaderboard rank.

In twelve synthetic handoffs, linked decisions stopped stale use but also withdrew valid summaries after incidental private edits. Retaining drafts halved worker calls across eight simulated interruptions without improving correct deliveries. In an earlier 26-bug repair study, solo iteration and independent peer diagnosis each passed 13 cases. The evidence does not support adding teammates by default.
