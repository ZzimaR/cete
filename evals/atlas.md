# Atlas Value offline replay

Run from the repository root on Node 22.6+ after `pnpm run build`. No API key, network, DSH profile or user database is needed. These commands print quoted material to stdout. Supply synthetic or explicitly authorized fixtures only. The core bridge is read-only. Product replay writes to a new temporary profile per case and removes it on exit.

## Compare a candidate

```sh
node --experimental-strip-types evals/atlas-check.mjs
node --experimental-strip-types evals/atlas-check.mjs --reference "$VALUE/src/host/memory/atlas.ts" --adapter "$REPORT/system.mjs" --baseline "$MAIN_BUNDLE"
node --experimental-strip-types evals/atlas-product.mjs --perf
node --experimental-strip-types evals/atlas-product.mjs --perf --large
```

`VALUE` and `REPORT` point to the frozen research checkout and the directory containing candidate.json. `MAIN_BUNDLE` points to a separately built main lib/index.js with its normal dependencies. All three flags execute trusted local code and are optional. Without them the check verifies local invariants and toggling only. The check uses Asia/Shanghai, eight synthetic turns and twelve questions with and without vector rankings and temporary context. It compares complete decisions including Maps and Sets, then compares the original adapter's output fields including the actual prompt and evidence offsets. Reference code and datasets stay outside this repository.

## Core JSONL

```sh
node --experimental-strip-types evals/atlas.mjs < turns.jsonl
```

Use one process per ordered audience. Set TZ before starting. Send any number of add lines followed by queries, interleaving subsequent turns as needed. Each query returns one line. The protocol follows the research adapter.

```jsonl
{"add":{"turn":1,"time":"2032-01-15T09:00:00+08:00","user":"明天我约好去拿照片。","assistant":"好。"}}
{"cut":1,"at":"2032-01-16T09:00:00+08:00","q":"早安","dense":[0],"bridge":[0],"top":0.84,"tail":[]}
```

- Use ISO timestamps with explicit offsets. `turn` starts at 1. `cut` must equal the number of ingested turns. No future data. `dense`, `bridge` and `delivered` use zero-based source positions. Supply the same precomputed local rankings to each side. Empty rankings test lexical recall. Tail entries have the same fields as adds and never enter the index.
- Optional `quiet:true` suppresses the entire calendar channel. `capacity` defaults to the research envelope of 3200 characters excluding the header. Use the defaults for reference parity. Product quiet settings still permit direct scheduling questions.
- `decision` exposes mode, rank, cue, visible entries, linked evidence, recent and tail indices before assembly. `used` and top-level `cue` are one-based delivered turns. `trace` contains delivered zero-based seq, role, timestamp, contribution reason and UTF-16 [start,end) offsets. `prompt` includes the research header. `tokens` is Cete's estimate.
- Optional `answer` requests an offline, read-only literal overlap audit. `audit` reports clause offsets, evidence links and unmatched values. It checks the original numeric pattern and the four-character overlap threshold. It does not emit a longest common substring or score entailment. Do not attribute a response solely on this signal.

## Product JSONL

```sh
node --experimental-strip-types evals/atlas-product.mjs < cases.jsonl
```

Each line is independent. Supply only messages already visible to the replay audience. `authorized:true` models an approved verbatim write to the product memory service. Other rows represent unsaved, visible chat messages. These remain eligible only as ordinary recent dialogue. No model decides whether to save in this harness. Use the integration tests to check the actual background write contract.

```jsonl
{"rows":[{"time":"2032-01-15T09:00:00+08:00","user":"我买的海岛套票实付320元。入场要走西门。","authorized":true},{"time":"2032-01-15T10:00:00+08:00","user":"更正，我买的海岛套票实付230元。","authorized":true}],"q":"我的海岛套票实付多少，走哪个门？","at":"2032-01-16T09:00:00+08:00","budget":1500,"proactive":false}
```

The optional `dense` and `bridge` arrays reference zero-based rows and are intersected with the admitted corpus. `proactive:true` enables the original timing policy. `budget` is the product structured-memory token budget. The output separates research-visible rows, authorization, stored rows, indexed rows, projected sources and assembled sources. Blocked reads omit unavailable counts. Source `row` is zero-based, while product span `seq` is the native message sequence including assistant messages. The prompt is the assembled system message. Tail IDs are separate. Reopen checks share one disposable database, assert disabled vs main if provided, then compare rollback and restoration. No replies are generated.

Performance mode times 30 calls per condition through the real context builder, including SQL, JSON history, live validation and mark-used. Cold resets the disposable Atlas index only. Warm retains it. The profile is open and filesystem caches may be warm. RSS and heap are process snapshots after both loops. Token counts estimate the system message plus query in the synthetic case. They exclude provider wrappers and generated answers.
