# Does memory retrieval improve answers under a fixed context budget?

**Cete v0.3.0-beta.1 technical report** · 24 December 2026 · Research draft, no peer review

[简体中文](study.zh.md) · [Summary](../technical-report.md) · [Data and replication](../../evals/comparison/beta-memory/README.md)

## Abstract

We held the reader and supplied conversation records fixed to test whether retrieval changes final answers. On 500 LongMemEval S questions, the same-model judge accepted 370 beta answers and 122 answers from Cete 0.2.3. The paired difference was **+49.6 percentage points** (95% question bootstrap interval +44.8 to +54.4). SQLite FTS5 yielded 360 accepted answers. The evidence for an advantage over FTS5 is inconclusive. On 2,184 Chinese 2.2 direct questions, beta passed 609, below the incremental BM25 control at 698. These results do not measure automatic memory writing, user satisfaction or rework time.

## 1. Motivation

An assistant can fail to store evidence, fail to find it or use it incorrectly. Following the separation of indexing, retrieval and reading in LongMemEval [1], we measure downstream answers and track whether supporting records entered the prompt. SQLite FTS5 [2] tests how much a simple lexical index can explain. A public Chinese dialogue benchmark [3] includes situations where recall would be inappropriate. We retain unfavorable results. Earlier collaboration tests are reported separately.

## 2. Design

The [English protocol](../../evals/comparison/beta-memory/protocol.md) was locally locked before generation. Later panels were locked separately. There was no independent registration. We compared the public 0.2.3 host with the beta implementation corresponding to commit `97ceb52`. Rebuilding with the beta manifest yielded byte-identical English rankings. We made no product ranking changes during measurement.

LongMemEval S contains distractors, averaging 248.7 records per question. Oracle supplies selected sessions averaging 11.0 records. The two releases share 500 questions and reference answers. All query timestamps differ, so both have separate no-history controls. Treating them as 1,000 independent questions would inflate sample size.

One user message and its immediately following assistant reply form a record. Other messages stand alone. We sort by date, session position and turn index. The temporary index contains both speakers’ text, without questions, labels, reference answers or timestamps. Record creation times are one millisecond apart to reduce the effect of real elapsed time. We call each host’s `recallMemories` in a single bot scope with default weights and no use history. Direct import bypasses automatic extraction, write approval and normal size checks. Optional semantic recall is off. This controlled index is denser than a typical workspace memory store.

The older host caps relevance from term hits. Beta changes candidate selection and computes lexical scores using frequency, rarity and document length alongside importance, recency and usage. See the [ranking](../../src/host/memory/retrieval.ts) and [scope filters](../../src/host/memory/service.ts). This version comparison does not isolate individual components.

SQLite uses the default FTS5 tokenizer, a union of query terms, and built-in rank. The [authors’ BM25 implementation](https://github.com/xiaowu0162/LongMemEval/tree/9e0b455f4ef0e2ab8f2e582289761153549043fc) ranks user turns only. We restore the associated assistant replies for reading. Differences therefore include representation. Each retriever nominates eight records. The Oracle raw control admits the newest records without an eight-record limit. Whole records that do not fit are skipped. The final prompt displays the admitted records chronologically. Its local budget is 4,800 tokens including instructions, dates and the question. Local home-directory patterns in public data were masked.

DSH 0.3.0-rc.2 invoked DeepSeek Flash at temperature zero with thinking and tools off. We hash-ordered requests and reused identical prompts within each batch. English answers were capped at 256 tokens. A fresh context used the authors’ question-type-specific judgment prompt with a 12-token limit and no retrieval label or history. Only a trimmed, case-normalized yes counted. Empty, capped or malformed responses failed. Identical model aliases need not imply frozen weights. Same-model judging risks correlated errors [4].

The primary outcome was the mean paired difference on S against 0.2.3. We sampled 500 pairs with replacement 10,000 times using seed 20261224 and report a percentile interval. We used two-sided exact sign tests on discordant pairs with Holm adjustment within each English panel for secondary contrasts. Categories, mechanism checks and Chinese contrasts are descriptive. These intervals ignore model drift, related questions, training overlap and judge bias.

## 3. English results

**Table 1.** Each row covers 500 questions. Wins and losses favor beta and the comparator, respectively. Complete coverage requires every marked record. Of the 479 labeled questions, nine are abstentions. Prompt length counts local reader tokens. USD estimates charge every logical read and judgment separately, with 128 extra input tokens per request.

| Panel | Method | Accepted | Rate | Wins vs losses | Complete | Mean prompt | USD |
|---|---|---:|---:|---:|---:|---:|---:|
| S | Beta | 370 | 74.0% | — | 347 | 3,912 | 0.688 |
| S | 0.2.3 | 122 | 24.4% | 258 / 10 | 68 | 4,046 | 0.697 |
| S | SQLite FTS5 | 360 | 72.0% | 27 / 17 | 343 | 3,895 | 0.684 |
| S | Author BM25 | 305 | 61.0% | 85 / 20 | 267 | 3,649 | 0.646 |
| S | No history | 43 | 8.6% | 335 / 8 | 0 | 86 | 0.097 |
| Oracle | Beta | 396 | 79.2% | — | 413 | 3,626 | 0.642 |
| Oracle | 0.2.3 | 344 | 68.8% | 69 / 17 | 307 | 3,630 | 0.642 |
| Oracle | SQLite FTS5 | 390 | 78.0% | 21 / 15 | 404 | 3,680 | 0.651 |
| Oracle | Newest first | 310 | 62.0% | 103 / 17 | 244 | 3,949 | 0.688 |
| Oracle | No history | 44 | 8.8% | 358 / 6 | 0 | 86 | 0.097 |

The primary comparison yielded p ≈ 1.95 × 10⁻⁶³. Adjusted p values against SQLite were 0.174 on S and 0.405 on Oracle. These tests establish neither superiority over SQLite nor equivalence. Oracle still requires selection under a budget. The 79.2% rate cannot be ranked against numbers from other configurations.

**Table 2.** S by category, separating abstentions once.

| Category | N | Old | Beta | SQLite | Author BM25 | Empty |
|---|---:|---:|---:|---:|---:|---:|
| User | 64 | 31 | 60 | 59 | 50 | 1 |
| Assistant | 56 | 2 | 55 | 55 | 36 | 0 |
| Preferences | 30 | 0 | 16 | 13 | 12 | 1 |
| Multi-session | 121 | 10 | 56 | 53 | 44 | 6 |
| Updates | 72 | 30 | 64 | 64 | 62 | 2 |
| Temporal reasoning | 127 | 19 | 90 | 87 | 71 | 7 |
| Abstention | 30 | 30 | 29 | 29 | 30 | 26 |

Within 4,000 S rank positions, 2,764 old selections came from the latest 32 records, compared with 611 for beta and 593 for SQLite. Frequent terms may saturate relevance and leave ties to recency. This is a post hoc association, not a component-level causal estimate.

Of 347 beta prompts covering all annotations, 28 failed. Excluding abstentions leaves 470 questions. Beta covered 338 and passed 311 of those. The 27 failures span temporal reasoning (8), preferences (7), multiple sessions (5), updates (5) and user facts (2). Another 30 answers passed without full marked coverage. Markers may miss redundant evidence, and a reader can guess.

Seven of 5,000 logical English answers were capped. No English verdict failed parsing. After grading, a second AI reading within this analysis used only questions, references and shuffled answers for 16 hash-selected discordant pairs, hiding methods and original grades. It agreed on 30 of 32 answers. Disagreements concerned a computed amount subsequently disclaimed and a mention of camera accessories without a recommendation. This reading yielded 13 beta wins, one loss and two ties. Original grades stand. This selected audit is neither independent human review nor an estimate of overall judge error.

## 4. Chinese conversations

We used [two public releases](https://github.com/Ornn8/chat-memory-benchmark/tree/bf16944da69146644d87984f2772f1256a974354). Each synthetic persona had an isolated prefix up to the cutoff. We admitted up to six recent turns first and then up to eight ranked turns without duplicates. The history allowance was 3,200 Unicode characters, whole turns only, displayed chronologically. This differs from both the English budget and the separate conversation and memory budgets in Cete.

Direct answers and judgments each had a 700-token ceiling. We retained the legacy rubric, bound identifiers and hashes locally and required factual and relevance checks to pass. We used the upstream template and scoring functions for 2.2. All panels use fresh contexts with the same model. Gateway, model and cost adjustments differ from the original competition. We report no competition rank.

### 4.1. Earlier time-grid release

| Panel | N | 0.2.3 | Beta | Wins vs losses |
|---|---:|---:|---:|---:|
| Six personas | 714 | 528 (73.9%) | 544 (76.2%) | 34 / 18 |
| 45-day subset | 167 | 119 (71.3%) | 120 (71.9%) | 6 / 5 |

We counted 86 old and 81 beta malformed judgments as failures. Required-list length mismatched 141 times and 26 lacked reasons. Among 620 pairs with two valid judgments, the old host passed 521 and beta 533. This subset is selected. Allowing invalid grades to range from zero to one gives possible totals of 528–614 and 544–625 respectively. Even the direction is uncertain. The 45-day difference was one question.

### 4.2. Released 2.2 sealed questions

M01 has about 7,000 shorter messages and M02 about 5,400 longer ones. Beta passed 609 of 2,184 questions (27.9%) versus 524 (24.0%), with 167 wins and 82 losses. All 4,368 logical answers finished and all judgments parsed. Upstream scores require all members of a twin unit to pass. Severe items count double. Daily and longer-term scores have equal weight. The 2,000-resample intervals cluster by fact group and describe each arm, not paired differences.

| Persona | Version | Passed | Units and clusters | ≤1 day | >1 day | A (95% interval) |
|---|---|---:|---:|---:|---:|---:|
| M01 | 0.2.3 | 283/1,107 | 975 / 145 | 22.13 | 17.89 | 20.01 (16.68–23.25) |
| M01 | Beta | 312/1,107 | 975 / 145 | 23.22 | 21.56 | 22.39 (19.25–25.57) |
| M02 | 0.2.3 | 241/1,077 | 954 / 137 | 30.13 | 9.09 | 19.61 (15.85–23.50) |
| M02 | Beta | 297/1,077 | 954 / 137 | 36.00 | 14.90 | 25.45 (21.88–29.11) |

### 4.3. Natural memory use

Each version answered 990 turns in 536 dialogues, continuing its own previous responses and rewinding after each probe. The upstream harness grades responses, verifies other recalls, evaluates naturalness and rechecks suspected fabrications. Multi-turn scores aggregate by dialogue with a penalty for repeated forbidden recall. Severity and class weights precede the harmonic mean of recall and restraint. Scores range from 0 to 100. They are not pass rates.

| Measure | 0.2.3 | Beta |
|---|---:|---:|
| Expected recall X | 9.51 | 15.09 |
| Uncertainty H | 72.78 | 77.01 |
| Avoid recall Y | 98.57 | 98.44 |
| Optional Z | 100.00 | 95.92 |
| Small talk N0 | 95.05 | 96.92 |
| Recall and restraint | 22.16 / 98.15 | 27.48 / 97.63 |
| Natural A (95% interval) | 36.16 (31.46–40.40) | 42.89 (37.83–47.37) |

Beta won 46 dialogues, lost 19 and tied 471. Confirmed fabrication flags rose from two to five out of 990 turns per arm. The small counts do not establish increased risk. Avoiding recall can earn high restraint scores. Among 248 expected-recall dialogues, at least one cited record reached the reader in 58 old and 85 beta cases. Beta recalled the target in 54 of the latter. Of 46 due-day cases, beta supplied a cited record in only one. Other evidence may exist. Conversation memory cannot replace a scheduled reminder.

## 5. Exploratory controls

These checks were specified after observing the direct results. Both retain all 2,184 questions and reuse identical prompts. Neither changed the product.

**Admission order.** Of 892 labeled M02 questions, 437 had at least one marked record in the beta candidate pool. Only 327 retained a hit after recent-first packing. Alternating ranked and recent turns starting with rank raised this to 359. The method passed 309 rather than 297, gaining 63 and losing 51, including one invalid grade. Long-term increased 3.03 points, daily decreased 2.67 and A moved from 25.45 to 25.63. M01 was unchanged. This weak tradeoff does not justify a default change.

**External control.** We replaced ranking with the benchmark’s incremental BM25 [3], using individual Chinese characters and adjacent pairs. The admission order, eight-hit limit, prefix, instructions and budget stayed fixed. This is a ranking control, not the entire upstream application.

| Persona | Method | Any hit among labeled | Mean prompt | Passed | A |
|---|---|---:|---:|---:|---:|
| M01 | Beta | 434 / 917 | 940 | 312 | 22.39 |
| M01 | Incremental BM25 | 530 / 917 | 912 | 357 | 26.79 |
| M02 | Beta | 327 / 892 | 2,241 | 297 | 25.45 |
| M02 | Incremental BM25 | 395 / 892 | 2,240 | 341 | 29.31 |

Here a hit requires any marked record, a weaker criterion than Table 1. Incremental BM25 passed 698 questions (32.0%), 89 more than beta, winning 168 and losing 79 at similar prompt lengths. Chinese ranking deserves priority over changing admission order. This control did not measure permission isolation, revocation, indexing cost or background writes.

## 6. Private changes after a room handoff

We tested [twelve synthetic decisions](../../evals/comparison/beta-memory/handoff.md). Two assistants shared two rooms. Only one room received a pinned summary. The actual store, memory APIs and turn builder supplied each context. We concatenated it with the request in one message and required a literal field value or a question mark within 64 tokens. Each case branched into a real change and a private-only edit.

| After editing and before reapproval | Old manual | Beta manual | Beta linked |
|---|---:|---:|---:|
| Stale after a real change | 12/12 | 12/12 | 0/12 |
| Valid value retained after incidental edit | 12/12 | 12/12 | 0/12 |

All paths returned the right value on initial sharing and reapproval. The other room answered unknown. We checked for private markers before transmission. There were 288 logical observations but only 60 unique prompts. The protection comes from invalidating a source version. Manual copies remain independent by design. A link prevents stale use but can withdraw a still-valid decision. We did not test adversarial inputs, native transport or the cost of reconfirmation for users.

## 7. Resources and replication

| Panel | Physical requests | Local input tokens | Output tokens | Estimated USD |
|---|---:|---:|---:|---:|
| Oracle | 3,612 | 5,848,784 | 92,620 | 2.004 |
| S | 4,712 | 8,004,753 | 113,338 | 2.718 |
| Earlier Chinese | 2,340 | 2,783,369 | 152,066 | 1.107 |
| 2.2 direct | 8,358 | 10,231,582 | 617,367 | 4.131 |
| 2.2 natural | 4,675 | 5,706,107 | 275,310 | 2.222 |
| Admission order | 1,963 | 3,089,520 | 162,236 | 1.197 |
| Incremental BM25 | 3,815 | 4,484,159 | 277,778 | 1.825 |
| Private edits | 60 | 6,954 | 130 | 0.005 |
| Total | **29,535** | **40,155,228** | **1,690,845** | **15.210** |

We estimate peak costs at [Flash rates](https://api-docs.deepseek.com/quick_start/pricing/) of $0.30 per million uncached input tokens and $1.20 per million output tokens. DSH reports cache reads separately. We use full local prompt counts plus 128 input tokens per call and measured outputs. This excludes discounts, historical studies and local compute. It is not an account charge.

One Chinese batch stopped locally before any network request. Six local attempts were retained and the process restarted only after checking zero outgoing requests. The 22 completed batches reconcile input digests, calls, network requests and responses. Six physical answers were capped, one reused in multiple conditions. No received answer was regenerated. [Code and ledgers](../../evals/comparison/beta-memory/README.md) support offline recomputation, but rejudging requires the underlying text. The release excludes verbatim histories, raw answers, credentials and host logs.

## 8. Limitations and conclusion

S informed development and public material may occur in training. These experiments use a few synthetic personas and lack independent human grading or an online study. Actual token consumption varies under common ceilings. The beta improves over 0.2.3 on English raw-record retrieval, but user rework did not enter the estimand.

Retain scope controls, linked withdrawal and interrupted-review recovery. Next, compare simple BM25 with the existing ranker on unseen Chinese work records under real permission, update and expiry constraints. Measure relevant recall, inappropriate reminders and reconfirmation requests. The results support neither a general memory lead nor a requirement to use multiple agents on every complex task.

## Appendix A. Earlier product checks

Only [repair outcomes](../../evals/comparison/beta-memory/results/repair.csv) and [recovery outcomes](../../evals/comparison/beta-memory/results/recovery.csv) are included for these historical studies. They support recounting, not reconstruction of the prior runtime.

**Repair.** The [Defects4J snapshot](https://github.com/rjust/defects4j/tree/8c16da8230843cdc918eaf4ddb449637f02b83c6) supplied 14 Commons CLI and 12 Commons CSV localized, reproducible bugs [5]. All arms shared a first draft and a visible failing method. Each had up to three generations and three public executions with 800 output tokens per generation. Held-out tests determined passage. Deduplication left 216 physical generations.

| Strategy | Passed of 26 | Regression | Format | Timeout |
|---|---:|---:|---:|---:|
| A Solo iteration | 13 | 9 | 3 | 1 |
| B Solo diagnosis | 14 | 8 | 4 | 0 |
| C Independent diagnosis | 13 | 8 | 4 | 1 |
| D Independent alternative | 13 | 9 | 3 | 1 |

C passed one fewer than B. D matched A on every case. Context independence with one model did not guarantee complementary skills. The study does not cover long, cross-module development.

**Interrupted review.** Twelve synthetic checklist tasks each required one manual recovery. In eight unchanged tasks, retaining the draft cut worker turns from 16 to eight and reviews from 18 to 17. Approvals fell from five to four. Each arm delivered only one correct result. On four changed tasks both paths reran the worker, with eight worker turns, eight reviews, one approval and zero correct deliveries per arm.

**Upgrade.** Two bots, two rooms and seven records created under 0.2.3 survived three beta openings in a disposable directory. All 18 audience checks passed across the initial state, explicit pinned publication and withdrawal. An earlier unpinned summary did not match an unrelated query. The visibility check therefore explicitly pins the summary. It tests scope rather than search quality and cannot guarantee migration of every user store.

## References

1. Wu D., Wang H., Yu W., Zhang Y., Chang K.-W., Yu D. [LongMemEval: Benchmarking Chat Assistants on Long-Term Interactive Memory](https://arxiv.org/abs/2410.10813). ICLR 2025. [Dataset](https://huggingface.co/datasets/xiaowu0162/longmemeval-cleaned/tree/98d7416c24c778c2fee6e6f3006e7a073259d48f).
2. SQLite. [FTS5 Extension, BM25 and rank](https://sqlite.org/fts5.html#the_bm25_function).
3. Ornn8. [Chat Memory Benchmark 2.2, data and scoring](https://github.com/Ornn8/chat-memory-benchmark/tree/bf16944da69146644d87984f2772f1256a974354/benchmark-2.2). Public engineering benchmark.
4. Panickssery A., Bowman S. R., Feng S. [LLM Evaluators Recognize and Favor Their Own Generations](https://arxiv.org/abs/2404.13076). NeurIPS 2024.
5. Just R., Jalali D., Ernst M. D. [Defects4J: A Database of Existing Faults to Enable Controlled Testing Studies for Java Programs](https://homes.cs.washington.edu/~mernst/pubs/bug-database-issta2014.pdf). ISSTA 2014.
