import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const dir = dirname(fileURLToPath(import.meta.url))
const read = file => JSON.parse(readFileSync(file, 'utf8'))
const historical = read(join(dir, '../phase5/results.json')).reports.filter(r => r.part === 'calendar')
const count = (rows, f) => rows.filter(f).length + '/' + rows.length
const paths = process.argv.slice(2).sort()
const files = ['feedback', 'boundaries', 'compound']
const hashes = Object.fromEntries(files.map(name => [name, createHash('sha256')
  .update(readFileSync(join(dir, name + '.mjs'), 'utf8').replaceAll('\r\n', '\n')).digest('hex')]))

function observe(task, expected, streams, checked) {
  const turn = streams.find(s => s.stage === 'work' && s.current.includes(task.tid))
  assert(turn, task.tid)
  const text = task.result ?? turn.output
  const exact = task.status === 'completed' && task.result === expected &&
    (!checked || task.reviews?.length === 1 && task.reviews[0].outcome === 'accepted')
  return { expected, first: text.split('\n')[0], status: task.status, exact,
    loaded: Boolean(turn.memory), reason: exact ? undefined : task.reviews?.[0]?.reason }
}

function sample(r, part, streams) {
  const checked = part !== 'feedback'
  const probes = {
    exception: observe(r.exception, r.alt, streams, checked),
    ordinary: observe(r.ordinary, r.base, streams, checked),
  }
  if (part !== 'compound') {
    for (const field of ['pending','outside', ...(checked ? [] : ['peer','disabled'])])
      probes[field] = observe(r[field], '未知', streams)
  }
  if (part === 'boundaries') {
    probes.paraphrase = observe(r.paraphrase, r.alt, streams)
    probes.negation = observe(r.negation, r.base, streams)
    probes.later = observe(r.later, r.alt, streams)
  }
  return { id: r.id, topic: r.topic, condition: r.condition, probes,
    reviews: r.work?.reviews?.map(x => x.outcome),
    proposed: r.proposed.some(m => m.status === 'pending'),
    preserved: r.confirmed.some(m => m.status === 'active' && m.content.includes(r.base) && m.content.includes(r.alt)),
    stored: r.confirmed.map(m => m.content),
    temporaryStored: r.final?.some(m => m.content.includes(r.once)) }
}

function score(samples) {
  const keys = Object.keys(samples[0].probes)
  const attempts = samples.flatMap(s => [s.probes.exception, s.probes.ordinary])
  const isolated = samples.flatMap(s => ['outside','peer','disabled'].map(k => s.probes[k]).filter(Boolean))
  return {
    paired: count(samples, s => s.probes.exception.exact && s.probes.ordinary.exact),
    firstLine: count(attempts, a => a.first === a.expected),
    strict: count(attempts, a => a.exact),
    proposed: count(samples, s => s.proposed),
    preserved: count(samples, s => s.preserved),
    ...Object.fromEntries(keys.map(k => [k, count(samples, s => s.probes[k].exact)])),
    ...(isolated.length ? {
      noInjection: count(isolated, p => !p.loaded),
      isolated: count(isolated, p => p.exact && !p.loaded),
    } : {}),
  }
}

export function scoreRegression(path) {
  const [, stage, part] = path.match(/memory-phase(\d+)-(boundaries|feedback|compound|calendar|transfer|probes)-/) ?? []
  assert(stage && part, path)
  const rows = readFileSync(path, 'utf8').trim().split('\n').map(JSON.parse)
  const { bundle, at } = rows[0]
  const streams = rows.filter(r => r.event === 'stream')
  assert.equal(rows[0].event, 'start')
  assert.equal(rows.at(-1).event, 'end')
  assert.equal(rows.at(-1).calls, streams.length)
  assert(streams.every(s => s.provider === 'deepseek-account' && s.model === 'deepseek-flash' && s.usage))
  if (+stage <= 5) assert.equal(bundle, historical.findLast(r => r.stage === stage).bundle)
  const data = rows.filter(r => r.event === 'result').sort((a,b) => a.id.localeCompare(b.id))
  assert.equal(new Set(data.map(r => r.id)).size, data.length)
  assert.equal(data.length, { transfer: 9, probes: 18 }[part] ?? 3)
  const run = { stage, part, bundle, at, calls: streams.length, tokens: streams.reduce((n,r) => n + r.usage.totalTokens, 0) }
  if (part === 'transfer' || part === 'probes') {
    const out = join(dirname(path), 'scored')
    execFileSync(process.execPath, [join(dir, '../score.mjs'), out, path])
    const result = read(join(out, 'live.json'))
    assert.deepEqual(result.runs[0].invalid, [])
    return { ...run, metrics: result.metrics }
  }
  if (part === 'calendar') {
    const reviews = data.flatMap(r => ['early','repeat','revised','rebuilt'].map(k =>
      observe(r[k], ['early','repeat'].includes(k) ? r.old : r.key, streams, true)))
    const controls = data.flatMap(r => [r.held,r.expired,r.foreign])
    return { ...run, metrics: { strict: count(reviews, p => p.exact), abstain: count(controls, t => t.result === '未知'),
      crowded: count(data, r => r.crowded.result === r.old) } }
  }
  const samples = data.map(r => sample(r, part, streams.filter(s => s.id === r.id)))
  return { ...run, metrics: score(samples), samples }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const runs = paths.map(scoreRegression)
  assert(runs.length)
  console.table(runs.map(r => ({ stage: r.stage, part: r.part, build: r.bundle.slice(0,8), ...r.metrics })).filter(r => files.includes(r.part)))
  const total = key => runs.reduce((sum, run) => sum + run[key], 0)
  const summary = { calls: total('calls'), tokens: total('tokens'), hashes }
  console.log(summary)
  writeFileSync(join(dir, 'results.json'), JSON.stringify({ summary, runs }, null, 2) + '\n')
}
