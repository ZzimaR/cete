# Cete beta evaluation

[Report and scope](../../../docs/technical-report.md) · [English QA protocol](protocol.md) · [Chinese direct questions](chinese-protocol.md) · [Natural use](natural-protocol.md)

## Check the results offline

From the repository root, use Python 3.12 with assertions enabled. The following analyses need only the standard library and the files in [results](results). They do not contact any service.

```sh
cd evals/comparison/beta-memory
python -B analyze.py
python -B audit.py
python -B chinese_analysis.py
python -B allocation.py
python -B natural_analysis.py
python -B check.py
```

- `oracle.csv` and `s.csv` give per-question judgments, costs and zero-based indices into the date-sorted records. `ranked` records the pre-budget lists for Cete and FTS. `selected` is the final prompt order for all methods. `marked` denotes a record containing at least one annotated turn. `author.csv` preserves the first eight upstream turn ids for the S control.
- `zh.csv`, `sealed.csv` and `natural.csv` use **one-based** turn numbers. A natural probe's tail and earlier live dialogue extend its cutoff locally. A later probe never sees them. In the direct panels `parsed` records structural validity of the judgment. Missing verdicts and unfinished answers receive zero.
- `reader` and `judge` are SHA-256 prompt fingerprints where applicable. Usage per row counts a call even if deduplicated. The DSH adapter separates cache reads. The `*_in` and `input_tokens` columns record only its input counter. `*_prompt` and `local_prompt` count the full prompt locally. `requests.csv` counts physical requests including additional natural-use grades. The peak USD estimate uses local tokens plus 128 input tokens per call at $0.30/M and measured output at $1.20/M, ignoring discounts. It is not an invoice.
- `allocation.csv` and `lexical.csv` are exploratory checks on the 2.2 direct questions. They share the primary panel's packer or rankings, respectively changing admission order or the retrieval algorithm. Their ledgers exclude exact prompts already paid for in the main direct panel.
- `audit.csv` contains a second AI reading of 16 discordant S pairs in hidden method order. `repair.csv` and `recovery.csv` are outcome-only extracts from earlier experiments. These allow paired counts, not reconstruction of raw model outputs or Java environments.

## Regenerate inputs

The following is optional. It needs Node 24.15, Python 3.12, tokenizers 0.22.2 and locally built dependencies. Run from the **repository root**. Use a new directory outside the source tree or under ignored `tmp/`. Never use private chat exports. All examples use PowerShell.

1. Build with `pnpm install --frozen-lockfile` and `pnpm run build`. Unpack the public [0.2.3 bundle](https://www.npmjs.com/package/dsh-cete/v/0.2.3) in a separate directory under the checkout so Node can find peer dependencies. Check the host hashes in [protocol.md](protocol.md). Changing the candidate manifest to 0.3.0-beta.1 produced host digest `b067eecb63859315baee09c97dbb25e4096f388bf241ad888db01239bd0264ff`. The two candidate builds gave byte-identical English rankings. Check `upgrade.mjs` with the same paths.
2. Put the [fixed tokenizer](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1214/blob/1589ebaad349c28fa53ee02584ff0b48c1728522/tokenizer.json) at `$tk`. Use the [cleaned English data](https://huggingface.co/datasets/xiaowu0162/longmemeval-cleaned/tree/98d7416c24c778c2fee6e6f3006e7a073259d48f) with `longmemeval_oracle.json` saved as `$b/oracle.json` and `longmemeval_s_cleaned.json` under `$r`. Check out [LongMemEval](https://github.com/xiaowu0162/LongMemEval/tree/9e0b455f4ef0e2ab8f2e582289761153549043fc) at `$r/upstream`, preserving LF bytes. Optional upstream retrieval comparison uses rank-bm25 0.2.2, NumPy 1.26.3, flat-bm25, turn granularity, no expansion. When the log is present under `$r/run1`, the script verifies its top eight against the included file.
3. Save the [Chinese benchmark zip](https://codeload.github.com/Ornn8/chat-memory-benchmark/zip/bf16944da69146644d87984f2772f1256a974354) as `$b/zh.zip`. The loader checks its SHA-256 and reads the original scoring functions. Review the pinned source before running. The archive needs no extraction.

```powershell
$d = 'evals/comparison/beta-memory'
$b = 'tmp/replay'
$r = "$b/english"
$tk = "$b/tokenizer.json"
$old = 'tmp/benchmark-023/package/lib/index.js'
$beta = 'lib/index.js'
node "$d/upgrade.mjs" $old $beta
node "$d/rank.mjs" oracle "$b/oracle.json" $old $beta "$b/oracle.rank"
node "$d/rank.mjs" s "$r/longmemeval_s_cleaned.json" $old $beta "$b/s.rank"
foreach ($p in 'oracle','s') {
  python -B "$d/prepare.py" $b $p read $r $tk
}
foreach ($p in 'zh','sealed') {
  python -B "$d/chinese.py" $b $p prefix $tk
  node "$d/prefix.mjs" "$b/$p.prefix" $old $beta "$b/$p.rank"
  python -B "$d/chinese.py" $b $p read $tk
}
```

## Optional paid replication

The isolated DSH research plugin in this directory **exits its host process**. Never install it on a running workbench. We used a dedicated DSH 0.3.0-rc.2 process with the deepseek-account provider already configured. Keep the working directory, configuration, logs, histories and answers private. Do not commit them. The script checks each batch digest, count and peak-rate estimate. Charges depend on the provider. Inspect inputs, check current rates and set each value explicitly before starting a new process.

```powershell
$env:CETE_FIELD = (Resolve-Path $b).Path
$env:CETE_JOB = 'oracle.read'
# Set CETE_SHA, CETE_LIMIT and CETE_USD manually from preparation output.
$entry = (Resolve-Path "$d/live.mjs").Path.Replace('\','/')
$patch = Join-Path $env:CETE_FIELD 'research.yml'
Set-Content -LiteralPath $patch -Encoding utf8 -Value "- insert:`n    - id: cete-beta-research`n      name: '$entry'"
dsh --profile web --patch $patch --no-open --port 0 --host 127.0.0.1
```

A reader batch must finish before preparing its separate judge batch. Replace `read` with `judge` in the corresponding Python command, set the new job name and limits and use another dedicated process. Do not repeat unknown requests after an interruption. English uses four workers, Chinese uses six. The exact provider checkpoint is unobserved.

```powershell
foreach ($p in 'oracle','s') {
  python -B "$d/score.py" $b $p "$b/$p.csv"
}
foreach ($p in 'zh','sealed') {
  python -B "$d/chinese_score.py" $b $p "$b/$p.csv"
}
```

For natural dialogue, iterate `$i` from 0 through 4, with `$p = "natural$i"`. Run the following three commands, then finish the corresponding paid `.read` batch **before** preparing the next index.

```powershell
python -B "$d/natural.py" $b prefix $i $tk
node "$d/prefix.mjs" "$b/$p.prefix" $old $beta "$b/$p.rank"
python -B "$d/natural.py" $b read $i $tk
```

Next run `python -B "$d/natural.py" $b judge $i $tk` starting again at zero. Each pass replays completed calls and prepares only the next pending dependency layer. Run the corresponding paid `.judge` batch if created and increment the index. Stop when board scores are printed. After both exploratory checks, `python -B "$d/inventory.py" $b` checks completed ledgers. These last two scripts write CSVs into the local results folder, so use a scratch checkout. The release contains derived data only. Recomputing statistics is deterministic. Repeating inference may change outputs.

## Optional sensitivity and external ranking checks

After `sealed.read` and `sealed.judge` finish, run `python -B "$d/chinese.py" $b lexical rank $tk`. Repeat the direct-panel read, judge and score commands with `$p` set to `allocation` and then `lexical`. Do not rebuild the prefix. [History admission order](allocation.md) and the [IncBM25 control](lexical.md) were fixed separately after examining direct-panel outcomes. Only missing requests are sent. The published scores keep the original beta method unchanged.

The [handoff diagnostic](handoff.md) uses no downloaded history. Run `node "$d/handoff.mjs" $old $beta $b`, then `python -B "$d/handoff.py" $b prepare $tk`. After one paid `handoff.read` batch run `python -B "$d/handoff.py" $b score` and refresh the inventory. Use a new directory for a repeat. The CSV includes response classes for the 288 logical observations, not 288 separate generations.

## Room ranking

After building both bundles, run `node "$d/room-ranking.mjs" $old` and `node "$d/room-ranking.mjs" $beta`. This offline stress test was added after analysis. It needs no model or downloaded dataset. Each run uses a fresh database. A room holds 132 entries for each of two topics. The query includes both. Add 300 records about one topic in a different room, check the overlap with the original eight results, archive the added records and verify exact restoration. Repeat for the other topic. The query time and all visible data are held fixed.

| Topic added elsewhere | 0.2.3 retained | Beta retained |
|---|---:|---:|
| shipping | 8/8 | 8/8 |
| banking | 8/8 | 0/8 |

Only records from the requested room were returned. The beta filters eligible rows but uses the shared FTS5 index's rank before limiting candidates to 120. Its final scoring on visible candidates cannot recover discarded rows. This example measures sensitivity to unrelated records, with no correct answer defined. It establishes neither general isolation for the old version nor a frequency of interference in real use.
