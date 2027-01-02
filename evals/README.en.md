# Cete live model evaluations

[简体中文](README.md) · [Coda offline checks](coda.md)

Run the commands from the repository root. The live suites use the official DeepSeek API and default to `deepseek-flash`. They read `DEEPSEEK_API_KEY` from the environment or from the ignored `.env.local` file. A normal run schedules up to three independent cases at a time. Live runs incur API charges. Offline replay and `pnpm run verify` use no model key.

```sh
pnpm eval --smoke
pnpm eval
pnpm eval --suite collaboration --repeat 3
pnpm eval --case two-hop
pnpm eval --model deepseek-flash --compare evals/reports/baseline/report.json
node evals/run.mjs --replay evals/reports/baseline/report.json
```

Each run creates a directory under the ignored `evals/reports/`. Open `index.html` to inspect individual traces or read `report.json` to analyze and rescore them. A failed assertion exits with status 1.

## Scope and scoring

Each case starts a room with four members in a fresh temporary profile and calls `CeteRuntime.ask`. Follow-up turns in that case share context. Cete handles routing, Chat tools, private consultations, public handoffs, tasks and Inbox delivery. Background memory extraction is disabled. An evaluation host provides controlled external Agent tools with fixed weather records and fresh verification codes. The production host, browser and any live weather service need their own tests.

Add a case in [scenarios.mjs](scenarios.mjs) with a unique ID, target, input and expected result, then register it with a suite. Use an array for multiple turns. `who` checks public speakers in order and `members` ignores order. `dm` checks completed consultation recipients and counts. Search and code assertions check that a search occurred and that the result was delivered. `asyncOwner` checks task and inbox records. Prefer observable work results and inspect the original reply when a keyword assertion fails.

The pass rate is per run. Traces include public replies, provider-reported token counts, duration, routing decisions, tool calls, tasks and inbox records. All participants count toward the case's usage. Follow-up counts describe the scripted inputs. Repeat identical cases with the same tools to compare models or versions, and inspect text quality, partial completion and repetition by hand. Replay can rescore existing runs without spending model credits.

## Routing, workflows and recovery

- Run `pnpm eval --suite routing --repeat 3` for mentions in quotes and search grants. Run `pnpm eval --suite collaboration --repeat 3` for private messages, two-hop questions and public handoffs. `routerCalls` and `routerTokens` report routing use. The explicit-mention and direct consultation cases expect no routing call.
- `dmEdges` counts each sender-recipient pair, including failed or extra consultations. `approved-copy` checks verbatim relay of a colleague's draft, retention of the product name and selling point, and omission of a withdrawn claim. The two-hop case expects exactly one search and its generated code. `missingCases` lists coverage absent from a replay. Compare changed routing logic by rerunning the same cases on each revision.
- `pnpm eval --suite workflows --repeat 3` covers two eight-turn cases. The release case checks a corrected notice, a private threshold, a private draft, a public handoff and silence at the end. The event case checks consent, a forecast, a revised page, a venue change and a shorter public version. Each turn checks speakers, tool calls, task ownership and output. A correct final answer cannot erase an earlier disclosure, contact or duplicate search. Asynchronous cases check IDs, authors and content, and distinguish automatic review from the delivery notice.
- `pnpm run verify` uses temporary workspaces and local HTTP fixtures. It checks lease expiry after a worker exits, alternating hosts that pause and resume a run eight times, and seven concurrent streamed responses covering success, malformed data, early termination and disconnection.
- `pnpm run test:long` takes about four minutes and makes no model calls. It writes 11,520 entries in 180 batches while renewing a lease, exercises conflicting and independent writes, and runs two rounds of recovery after the test's own workers are terminated. Tests check that a correction is applied once, manual entries survive, and the ledger, review order, receipts and pending tasks agree.

## Long-running research and coding tasks

Run `pnpm run eval:study` with Python 3.9 or later and SQLite window function support. Six stages can make up to 144 paid calls in total, including one possible rework per stage. Reports, SQL snapshots, revision traces and seeds go under `evals/reports/study-*/`. The agents resolve versioned events, first assignment, outcomes and aggregates, then revise follow-up windows and review the report. Cete runs tasks and dependencies, and the fixture host limits model tools to four files and tests. Generated queries run in a constrained SQLite subprocess on synthetic data.

- The public sample has 80 users and seven boundary cases. An 1,800-user input checks work from the outcome stage onward. A query pipeline gets about 30 million SQLite virtual machine instructions. Input covers late revisions, deletions, same-time assignments, incomplete follow-up and users with no events. Analysis uses the first assignment, preserves negative net amounts and reports a missing control as NULL.
- Development stages must pass the public test after the last edit. The reviewer reads all four files with read-only access. The host checks that accepted SQL is unchanged and validates the first-line rates and lift. A person still checks the methodological explanation.
- Hidden checks use 1, 137 and 2,400 users for the 7-day window and, after the requirement change, the 14-day window. An independent JavaScript implementation compares column names, values and multiplicities in four tables. One rework may follow a repairable failure. A second failure leaves a snapshot and pauses delivery. The model cannot read hidden results.
- Run `node evals/long/replay.mjs evals/reports/study-RUN` offline to check saved SQL on fresh samples, reversed input and shifted times. The command writes `replay.json`.

### Targeted review and inventory

`node evals/long/review.mjs 301 23,134,263` generates a ledger for 300 sites under two follow-up windows. A model has up to 14 requests and an advertised 24,000-token context. It uses Cete's read-only task tools to deliver the three selected rows in the requested order and format. Correct numbers show the final answer matches the fixture.

```sh
npm install --prefix evals/reports/js-runtime --ignore-scripts --save-exact quickjs-emscripten@0.32.0
node evals/long/code.mjs
node evals/long/code.mjs evals/reports/inventory-RUN
```

The first command installs QuickJS in the evaluation directory. The second runs six live stages with at most two attempts per stage, up to 12 requests per attempt and up to 4,096 output tokens per request. The third rechecks accepted code offline. Generated code runs in QuickJS WASM without host bindings, with two seconds and 64 MiB per sample. The model can read or replace four files and run tests.

The inventory starts with canonical events, stock, allocation and shipping, then adds multi-warehouse splits and reserves, followed by historical lookups and cancellations. The third occurrence of the same difference ends an attempt and sends it to review. A first failure can return the difference and field types. Archived files are the ones that passed. Offline replay uses 50 fresh samples and 100 module-level variations with large cases up to 5,200 event IDs and 2,600 orders.

## Connect another verifier

Register a verifier and optionally a checklist generator. The checklist and maximum reworks are set at dispatch, including after recovery on another host. Register the same verifier version on that host. The checklist tells workers what to check and the verifier applies the decision. See the [registration example](README.md#接入其他长程任务).

Return the artifact contents that were checked. Set `retryable: true` when rerunning the work is safe. Archives accept at most 64 text files and 1 MiB of JSON in total. Names start with an ASCII letter or digit and may include dots, underscores and hyphens, for up to 128 characters. Keep credentials out. Deleting a task also deletes its archived versions.

## Role and review trials

`pnpm run eval:roles` compares short and detailed role descriptions with and without runtime controls. All four groups use `deepseek-flash` at temperature 0, four fixed seeds, four rounds and two two-stage chains per round. The start order rotates. Each attempt may make eight requests. The controlled groups allow one rework, for a total of up to 768 paid requests. SQLite isolation and independent JavaScript scoring match the research fixture.

- Development and the retention change share a workspace and predecessor summaries. Hidden samples cover 2,400 users and boundary cases. Agent ownership is split between report and outcomes.
- Review and publication start from fixed inputs to separate review quality from code quality. Two examples are correct and two contain a retention or cutoff error. The fixture uses an intentionally ambiguous instruction to handle defects and offers the same tool list to each group. Cete enforces actual permissions. The controlled groups restrict writes, verify the result, permit one rework and block dependents until acceptance.
- The tests record real Cete prompts, bounded tool calls, deliverables and token counts. Consecutive reads count as repeats when there is no intervening write. Every group uses the same scoring.

Reports go to `evals/reports/roles-*/`. Rescore them offline with `node evals/roles/summary.mjs RUN`. `node evals/roles/run.mjs --explicit-audit` independently reruns review in the two uncontrolled groups, explicitly tells reviewers to report defects without editing, and may cost another 64 requests. `node evals/roles/compare.mjs BASELINE EXPLICIT` checks paired inputs and writes `handoff.md`.

### Butler, formats and transfer

`pnpm run eval:butler` uses a temporary roster. It tests that drafts stay out of storage and then calls a model with the real Butler tools to test creation confirmation, lead order, Agent mode, independent review and project notes. `node apps/desktop/test/ui/run.mjs wizard` tests the interface and saving with scripted replies.

```sh
node evals/roles/run.mjs --explicit-audit
node evals/roles/run.mjs --structured-audit
node evals/roles/contracts.mjs FREE_TEXT STRUCTURED
node --experimental-strip-types evals/roles/transfer.mjs
```

The two audit runs use eight samples each with identical tasks, SQL and write permissions. The structured group receives all valid first lines derived from the public file list, independently of any injected defect. The comparison checks paired prompts and rescores first attempts offline. It checks defect location, file reads and unauthorized writes as well as format. The transfer run checks how a Chat lead delegates read-only protocol and field-record reviews with one correct and two faulty inputs each. Inspect the actual delegated review and its ordered options separately from the lead's later summary.

After building, run either format suite with six isolated workspaces and paid requests.

```sh
node --experimental-strip-types evals/roles/transfer.mjs --formats 175
node --experimental-strip-types evals/roles/transfer.mjs --alternate --formats 8314
```

Seeds control arrival order, quantities and option order. The default variant uses Chinese instructions and six locations. The English variant uses eight locations, multiple cancellations, tab-separated input and different output formats. Independent code checks task dispatch, read-only flags, first-line choices and final files. Non-choice tasks have no first-line constraint. The scorer compares lines as full text, JSON as parsed values and short sentences for one-line shape and required facts. It logs calls and tokens and exits nonzero if a sample fails.
