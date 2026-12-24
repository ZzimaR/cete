# External lexical control · exploratory

Locked locally on 24 December 2026 UTC, after the main direct and natural runs and before preparing control answers. Compare the original beta arm of the 2.2 direct panel with the pinned benchmark's IncBM25 and doc_text functions on every direct question. The goal is to test a readily available lexical alternative on the harder language panel. No new Cete variant, tuning or data-dependent stopping.

Incrementally feed each synthetic persona's visible prefix. Retrieve eight turns, preserve the six-recent-first packing order, the 3,200-character cap, original reader instructions, model, judges and case order. Reuse identical inputs from the main direct panel. Charge per-arm logical usage, report additional physical calls, paired wins and losses and both board scores. The benchmark's unmodified bm25-recent6 reference uses ten hits, its own presentation and another budget. This experiment compares its ranking component only. No claim against a complete submission.

## 后续诊断 · Where evidence was lost

在中文 2.2 的 2,184 题中，1,809 题明确标出依据所在轮次。对这部分题，先观察实际候选集合，再统计检索前八条中是否出现任一标记。暂不加入最近六轮，也不裁剪输入长度。把相同的候选集合交给增量 BM25 排序，命中题数从 728 增到 871。放开到该人物当前可见的全部历史后，命中 964 题。两处都有改进空间。**这三个数字是证据命中数，不能当成回答正确数。**

We inspected both stages after seeing the direct-panel results. We recorded the union of the current host's keyword, preference and fallback candidates. All 2,184 original beta and incremental top-eight lists were checked against the frozen rows. No future turns, additional model calls or changes to the published answers were allowed. The intermediate arm filters the full incremental ranking to the beta candidate set before taking eight hits. It retains IDF and length statistics from the current persona's full visible prefix. It does not recompute these statistics on the smaller pool.

| Persona | Labeled | Beta top eight | Incremental BM25 limited to beta candidates | Incremental BM25 on the visible prefix |
|---|---:|---:|---:|---:|
| M01 | 917 | 371 | 452 | 493 |
| M02 | 892 | 357 | 419 | 471 |
| Total | 1,809 | 728 | 871 | 964 |

Among 1,316 labeled beta failures, 532 had no marked turn among the initial candidates plus recent turns, 262 lost all hits during selection of the top eight plus recent turns, and 96 lost all hits while packing the prompt. In the remaining 426 at least one marked turn reached the reader. This describes the first observed absence. A single marker can be insufficient or redundant. This breakdown cannot assign causes to individual answer failures.

**Offline reproduction.** After preparing `sealed.prefix` as in [replication](README.md), run the following in a fresh directory for the trace. The program reads only the public archive, host bundles and derived ledgers.

```powershell
node "$d/prefix.mjs" "$b/sealed.prefix" $old $beta "$b/sealed.pool" --trace-pool
python -B "$d/localization.py" $b "$b/sealed.pool"
```
