# Research and Data Analysis Studios

[简体中文](studios.md)

In **Team templates**, choose Research Studio or Data Analysis Studio. **Create room** sets up the team without calling a model. For a reviewed report and ZIP archive, choose **Set up a separate guided report…**, enter the question and materials, then start. Reports use the same background scheduler as room tasks. Authors and reviewers work in read-only mode. The model receives your materials even if you turn off discovery.

An ordinary room can recall earlier public, reviewed work through [project handover](memory.en.md#revisit-reviewed-work). Guided reports pass along up to 6,000 characters from each approved stage of that report. Report tasks neither read Coda's project handover references nor add stage results to them. To reuse evidence from another report, include the relevant materials in the new one.

## Starting a report

These examples use the desktop app's internal request channel. GET `/api/cete/studios` returns the roles, stages, criteria and filenames for both templates. POST one of the examples below to the same path to start a report and receive `{ run }`. Omit both `conversationId` and `sessionId` to create a separate room. An existing room must have exactly as many members as the template has roles. Cete assigns roles in roster order. Include `sessionId` for a specific session.

### Research Studio

```json
{
  "action": "start",
  "template": "research",
  "objective": "Does this paper justify removing retrieval? Propose a controlled comparison.",
  "discovery": {
    "provider": "crossref",
    "query": "Lost in the Middle How Language Models Use Long Contexts"
  },
  "sources": [{
    "title": "Lost in the Middle: How Language Models Use Long Contexts",
    "url": "https://arxiv.org/abs/2307.03172",
    "authors": "Nelson F. Liu et al.",
    "year": "2023",
    "text": "The abstract reports sensitivity to the position of relevant information in multi-document QA and key-value retrieval.",
    "access": "excerpt"
  }],
  "maxTurns": 22
}
```

Five members produce a research plan, inventory, eligibility screening, evidence table, comparison, draft, independent review and final report. Each stage has a different reviewer from its author, requiring at least 16 turns. The two members may use the same model. Include a `table` as shown below to add calculations. The app checks that cited IDs exist. The evidence table and final report must each cite at least one source with a readable abstract, paper or excerpt, such as `[S1]`. Reports with a table must also cite the calculation record `[D1]` in the final text. Readers should still check whether each source supports its claim.

- Provide up to 10 distinct `sources`. The app reads only the supplied material and does not open submitted links. Each source can include `doi`, `authors`, `year` and either `text` or `pdfBase64`. Choose PDF pages with one-based numbers such as `pages: [1, 7]`. The default is the first page. Each PDF is limited to 12 MB and eight pages. Combined excerpts can contain up to 34,000 characters. The reference index includes page numbers and a SHA-256 digest of the file or text.
- PDF extraction uses the text layer without OCR. Verify numerical values against the original pages, particularly with multiple columns, equations or complex tables. The archive omits the original PDFs.
- Optional `discovery` performs one search before work starts and saves up to five hits to `discovery.csv` and `discovery.json`. Stages and retries reuse this snapshot. Titles and snippets are leads. Research requires readable evidence. If you supply only a topic, Crossref abstracts can serve as evidence when available.
- Preview candidates separately by posting `{"action":"search","provider":"deepseek","query":"paper title"}`. Only the query goes to the selected provider. There is no automatic switch to a paid provider. Crossref requires no key. DeepSeek Search uses separate billing and official credentials. Custom model keys are never used for discovery. Search ranking does not establish credibility.
- The task database in the current profile stores materials and outputs. A turn may involve several model requests, so the turn limit does not cap total cost. Authors and reviewers can incur repeated input charges for long materials.

### Data Analysis Studio

```json
{
  "action": "start",
  "template": "analysis",
  "objective": "Check the direction, magnitude and limitations of the timing changes.",
  "table": {
    "description": "Two tests on the same device, in milliseconds",
    "csv": "case,before,after\nA,120,90\nB,100,101\nC,80,NA",
    "label": "case",
    "value": "before",
    "compare": "after"
  }
}
```

Three members cover the analysis plan, quality checks, interpretation, independent review and delivery in at least 10 turns. To submit XLSX, replace `csv` with `xlsxBase64`. The app reads stored values and shared strings from standard workbooks using `xl/worksheets/sheet1.xml`. Convert formulas to values first. Excel display formatting does not affect interpretation. Tables can have up to 10,000 rows and 128 columns.

The backend uses predefined calculations and never executes model-generated scripts. Choose a label and one or two numeric columns by name. Rows with missing labels or invalid selected values are omitted and counted. Each numeric column gets a count, mean, median and extrema. When `compare` is set, the app subtracts `value` from `compare` for each complete row before summarizing the differences. Statistics and the exported clean table cover all retained rows. The chart and model preview show up to 30.

## Progress and controls

- GET `/api/cete/studio-runs?conversationId=...&id=...` returns `{ run }`. Omit `id` for the 50 most recent reports in that session as `{ runs }`, without source materials. Completed report details include `result`.
- `index` counts accepted stages. `phase` is `work` or `review`. Inspect `attempts` for actors, task IDs, recovery times and reasons for rejection. The `accepted` array links each stage's author and review tasks with the review evidence.
- POST `{"action":"pause","conversationId":"room-id","id":"studio-id"}` to `/api/cete/studio-runs`, using the actual IDs. The other actions are `resume` and `cancel`. Include the same `sessionId` on queries, controls and downloads when using a specific session.
- Pausing stops work in flight and preserves accepted stages. Pass optional `guidance` when resuming. The current stage's revision allowance and the timer for the entire report reset. Turns already spent still count. Completed and canceled reports cannot resume.
- To enforce a hard length limit through the API, pass `"reportLimit":{"unit":"words","max":500}` when starting or resuming. Use `characters` for non-whitespace characters. The limit applies only to the final report, including headings and citations. Authors and reviewers still consider length requests written in the question.
- The API defaults to 22 turns with a maximum of 24. The desktop form allows one author turn and one review per stage plus four extra turns. Revisions and recovery cost turns too. Work pauses when there are too few turns left to finish and review the remaining stages. Per-stage `maxReworks` defaults to 2 and ranges from 0 to 3. The default `timeoutSec` is 1,800 seconds, with a range of 1 to 86,400.
- For missing input, a repeated rejected draft, a timeout or exhausted turns, check `pauseReason` and `detail`. Start a new report if you have exhausted the turn budget. The app does no work while closed. On restart, the scheduler checks expired leases and can resume interrupted read-only stages up to twice per report. Interrupted model calls may still incur charges.

## Delivery and testing

Download the ZIP in the room or use GET `/api/cete/studios?conversationId=...&id=...`. The archive includes stage documents, review records, a Markdown report and printable local HTML. Reports with papers include a reference index. Research reports also include an evidence table. A table adds the cleaned CSV, statistics JSON and an SVG. Print the HTML to PDF from a browser. Keep the underlying tasks until download. If a stage's work or review becomes invalid, the app blocks report access and archive generation.

For scripted offline tests, run `node --experimental-strip-types --test test/studio-runs.test.mjs test/studios.test.mjs`.

Live evaluations cost money. After authorization, run `pnpm run desktop:build`. Supply [Lost in the Middle](https://arxiv.org/pdf/2307.03172), [RULER](https://arxiv.org/pdf/2404.06654) and [NoLiMa](https://arxiv.org/pdf/2502.05167) as `middle.pdf`, `ruler.pdf` and `nolima.pdf` in `tmp/pdfs/`. Run `node evals/studio-live.mjs --flash --study` and enter the official API key at the hidden prompt. The script uses an isolated profile, checks both search services and evaluates both studios on fixed pages and table data. Search rankings do not influence sample selection. Results go to `evals/reports/studio/`. The script allows up to 34 model requests with at most 110,000 bytes per request and 3,200 output tokens, plus one DeepSeek search and one Crossref query. These limits apply only to the evaluation.
