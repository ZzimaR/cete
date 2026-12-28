import { evaluationKey } from './key.mjs'
import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { parseArgs } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import { CeteRuntime, CeteStore } from '../packages/dsh-plugin/lib/index.js'
import { scenarios } from './scenarios.mjs'
import { provider } from './provider.mjs'
import { host } from './host.mjs'
import { score } from './score.mjs'

const { values } = parseArgs({
  options: {
    smoke: { type: 'boolean' },
    case: { type: 'string' },
    replay: { type: 'string' },
    suite: { type: 'string' },
    repeat: { type: 'string', default: '1' },
    model: { type: 'string', default: 'deepseek-flash' },
    compare: { type: 'string' },
    out: { type: 'string' },
  },
})
const smoke = [
  'named-weather',
  'private-copy',
  'direct-search',
  'silence',
  'permission-choice',
]
const selected = scenarios
  .filter((s) => !values.suite || s.suite === values.suite)
  .filter((s) =>
    values.case ? s.id === values.case : !values.smoke || smoke.includes(s.id),
  )
const repeat = Number(values.repeat)
if (!selected.length || !Number.isSafeInteger(repeat) || repeat < 1)
  throw new Error('Invalid case or repeat')
const apiKey = values.replay ? undefined : await evaluationKey()
const previous = values.compare
  ? JSON.parse(await readFile(values.compare, 'utf8')).results
  : []
const out = resolve(
  values.out ||
    join('evals/reports', new Date().toISOString().replaceAll(':', '-')),
)
await mkdir(out, { recursive: true })
function captureStep(step) {
  return {
    name: step.name,
    status: step.status,
    target: step.dmTargetName,
    result: step.resultPreview,
    children: step.subSteps?.map(captureStep),
  }
}

async function run(s, iteration) {
  const dir = await mkdtemp(join(tmpdir(), 'cete-eval-'))
  const started = Date.now()
  const trace = {
    id: s.id,
    iteration,
    inputs: s.inputs,
    code: randomUUID().slice(0, 8),
    revision: randomUUID().slice(0, 8),
    fetches: [],
    calls: [],
    events: [],
    searches: [],
    turns: [],
    tasks: [],
    inbox: [],
  }
  const store = new CeteStore(dir, { seedDefaults: false })
  const llm = provider(values.model, trace, apiKey)
  const rt = new CeteRuntime(
    host(values.model, llm, trace, trace.code),
    store,
    { backgroundModelMode: 'off', enableAgentMode: true },
  )
  try {
    const bots = [
      ['Moby', '架构师'],
      ['Lumi', '编辑'],
      ['Orca', '研究员'],
      ['Reader', '网页资料阅读员'],
    ].map(([name, description], i) =>
      store.saveBot({
        kind: 'bot',
        name,
        description,
        mode: i < 2 ? 'chat' : 'agent',
        deniedTools:
          name === 'Reader' || s.expect.disableSearch ? ['web_search'] : [],
        systemPrompt: '你是' + name + '，团队的' + description + '。',
      }),
    )
    const room = store.saveBot({
      kind: 'room',
      name: '议会',
      memberIds: bots.map((b) => b.id),
      maxTurns: 6,
      roomMode: 'relay',
    })
    const target =
      s.target === 'room' ? room : bots.find((b) => b.name === s.target)
    for (const input of s.inputs) {
      const searchesBefore = trace.searches.length
      const fetchesBefore = trace.fetches.length
      const existing = new Set(rt.tasks.listTasks({}).map(t => t.id))
      const result = await rt.ask({
        botIdOrName: target.id,
        text: input,
        onEvent: (e) => {
          if (!e.type.endsWith('delta'))
            trace.events.push({
              type: e.type,
              bot: e.botId,
              tool: e.step?.name,
              queued: e.queuedBotIds,
            })
        },
      })
      trace.turns.push({
        input,
        searches: trace.searches.slice(searchesBefore),
        fetches: trace.fetches.slice(fetchesBefore),
        taskIds: rt.tasks.listTasks({}).filter(t => !existing.has(t.id)).map(t => t.id),
        replies: result.replies.map((r) => ({
          name: r.senderName,
          status: r.status,
          text: r.text,
          error: r.error,
          tools: (r.steps || []).map(captureStep),
        })),
      })
    }
    const until = Date.now() + 45000
    while (
      rt.tasks.listTasks({ status: 'active' }).length &&
      Date.now() < until
    )
      await delay(100)
    trace.tasks = rt.tasks
      .listTasks({})
      .map((t) => ({
        id: t.id,
        parentTaskId: t.parentTaskId,
        chainId: t.chainId,
        mode: t.mode,
        owner: t.ownerName,
        requester: t.requesterName,
        status: t.status,
        objective: t.objective,
        result: t.result,
      }))
    trace.inbox = rt.tasks
      .inbox.list({ recipientId: 'user' })
      .map((i) => ({ kind: i.kind, fromBotName: i.fromBotName, taskId: i.taskId, body: i.body }))
    if (
      trace.tasks.some((t) =>
        ['running', 'pending', 'waiting', 'paused'].includes(t.status),
      )
    )
      trace.error = 'Background task did not terminate'
  } catch (e) {
    trace.error = e.message
  } finally {
    rt.dispose()
    await rm(dir, { recursive: true, force: true })
  }
  trace.ms = Date.now() - started
  trace.tokens = trace.calls.reduce((n, c) => n + (c.tokens || 0), 0)
  trace.failures = score(s.expect, trace)
  return trace
}
const results = []
const jobs = Array.from({ length: repeat }, (_, i) =>
  selected.map((s) => [s, i + 1]),
).flat()
const escape = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  )
async function worker() {
  while (jobs.length) {
    const trace = await run(...jobs.shift())
    results.push(trace)
    console.log(
      trace.id,
      trace.failures.length ? 'FAIL ' + trace.failures.join(', ') : 'PASS',
    )
    await writeFile(
      join(out, trace.id + '-' + trace.iteration + '.json'),
      JSON.stringify(trace, null, 2),
    )
  }
}
if (values.replay) {
  const report = JSON.parse(await readFile(values.replay, 'utf8'))
  values.model = report.summary.model
  for (const r of report.results) {
    const scenario = selected.find((s) => s.id === r.id)
    if (scenario) results.push({ ...r, failures: score(scenario.expect, r) })
  }
  if (!results.length) throw new Error('No matching traces')
} else {
  await Promise.all(Array.from({ length: 3 }, worker))
}
results.sort((a, b) => a.id.localeCompare(b.id) || a.iteration - b.iteration)
const passed = results.filter((r) => !r.failures.length).length
const count = (f) => results.reduce((n, r) => n + f(r), 0)
const summary = {
  scoredBy: 'deterministic checks v3',
  missingCases: selected.filter((s) => !results.some((r) => r.id === s.id)).map((s) => s.id),
  routerCalls: count((r) => r.calls.filter((c) => 'routerOutput' in c).length),
  routerTokens: count((r) => r.calls.reduce((n, c) =>
    n + ('routerOutput' in c ? c.tokens || 0 : 0), 0)),

  sourceReport: values.replay,
  publicReplies: count((r) =>
    r.turns.reduce((n, t) => n + t.replies.length, 0),
  ),
  privateConsultations: count(
    (r) => r.tasks.filter((t) => t.mode === 'sync').length,
  ),
  meanScenarioMs: Math.round(count((r) => r.ms) / results.length),
  userFollowupsInScripts: count((r) => r.inputs.length - 1),
  model: values.model,
  level: 'L2',
  passed,
  total: results.length,
  tokens: results.reduce((n, r) => n + r.tokens, 0),
}
await writeFile(
  join(out, 'report.json'),
  JSON.stringify({ summary, results }, null, 2),
)
const rows = results.map((r) => {
  const before = previous.find(
    (p) => p.id === r.id && p.iteration === r.iteration,
  )
  return (
    '<details><summary>' +
    escape(
      [
        r.failures.length ? 'FAIL' : 'PASS',
        r.id,
        '#' + r.iteration,
        (r.ms / 1000).toFixed(1) + 's',
        r.tokens + ' tokens',
        before ? 'previous ' + (before.failures.length ? 'FAIL' : 'PASS') : '',
      ].join(' · '),
    ) +
    '</summary><pre>' +
    escape(JSON.stringify(r, null, 2)) +
    '</pre></details>'
  )
})
await writeFile(
  join(out, 'index.html'),
  '<!doctype html><meta charset=utf-8><title>Cete evaluations</title><style>body{max-width:960px;margin:3rem auto;font:16px system-ui;padding:1rem}details{border-bottom:1px solid #ccc;padding:12px}summary{cursor:pointer}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style><h1>Cete · ' +
    escape(values.model) +
    '</h1><p>' +
    passed +
    ' / ' +
    results.length +
    ' passed · ' +
    summary.tokens +
    ' tokens</p>' +
    rows.join(''),
)
console.log(summary, out)
if (passed < results.length) process.exitCode = 1
