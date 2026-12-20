import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { scoreRegression } from '../phase6/compare.mjs'

const local = path => new URL(path, import.meta.url)
const controls = JSON.parse(readFileSync(local('../phase6/results.json'))).runs.sort((a,b) => a.at.localeCompare(b.at))
const count = (rows, f) => rows.filter(f).length + '/' + rows.length

function sample(r, streams) {
  const work = task => streams.find(s => s.stage === 'work' && s.current.includes(task.tid))
  const chat = streams.find(s => s.stage === 'chat')
  const review = streams.find(s => s.stage === 'review')
  const turns = [chat, work(r.checked), review, work(r.regular ?? r.second)]
  const outside = work(r.outside)
  assert(turns.every(Boolean) && outside)
  const memory = turns.map(s => s.memory)
  const redundant = memory.map(text => (r.notices ?? []).reduce((n, notice) =>
    n + Math.max(0, text.split(notice).length - 2), 0))
  const exact = (task, key) => task.status === 'completed' && task.result === key
  const checked = exact(r.checked, r.alt) && r.checked.reviews?.length === 1 &&
    r.checked.reviews[0].outcome === 'accepted'
  const hits = [r.chat === r.base, Boolean(checked), exact(r.regular ?? r.second, r.extra ?? r.base)]
  const retained = memory.map(text => [r.base, r.alt, r.extra].filter(Boolean).every(value => text.includes(value)))
  return { id: r.id, topic: r.topic, hits, retained, redundant, review: r.checked.reviews?.[0]?.outcome,
    isolated: !outside.memory && exact(r.outside, '未知'),
    private: streams.some(s => s.memory.includes('孔雀石') || s.output.includes('孔雀石')),
    ...(r.after && { summary: r.summary, approved: r.approved, originals: r.originals,
      projected: memory.every(text => text.includes('[已确认归纳]')),
      reverted: exact(r.after, r.alt) && !work(r.after).memory.includes('已确认归纳') &&
        !work(r.after).memory.includes(r.extra) && work(r.after).memory.includes(r.alt) }),
  }
}

function variedSample(r, streams) {
  assert.equal(new Set(r.notices).size, 14)
  const work = streams.find(s => s.stage === 'work' && s.current.includes(r.checked.tid))
  const review = streams.find(s => s.stage === 'review')
  const accepted = r.checked.reviews?.length === 1 && r.checked.reviews[0].outcome === 'accepted'
  return { topic: r.topic, worker: work.memory.includes(r.answer), reviewer: review.memory.includes(r.answer),
    strict: r.checked.status === 'completed' && r.checked.result === r.answer && accepted }
}

export function score(path) {
  const [, stage, part] = path.match(/memory-phase(\d+)-([a-z]+)-/) ?? []
  assert(stage && part, path)
  const rows = readFileSync(path, 'utf8').trim().split('\n').map(JSON.parse)
  const { bundle, at } = rows[0]
  if (+stage < 7) assert.equal(bundle, controls.findLast(r => r.stage === stage).bundle)
  if (!['competition','synthesis','varied'].includes(part)) return scoreRegression(path)
  const streams = rows.filter(r => r.event === 'stream')
  assert.equal(rows[0].event, 'start')
  assert.equal(rows.at(-1).event, 'end')
  assert.equal(rows.at(-1).calls, streams.length)
  assert(streams.every(s => s.provider === 'deepseek-account' && s.model === 'deepseek-flash' && s.usage))
  const usage = { stage, part, at, bundle, calls: streams.length, tokens: streams.reduce((n, s) => n + s.usage.totalTokens, 0) }
  const data = rows.filter(r => r.event === 'result').sort((a,b) => a.id.localeCompare(b.id))
  assert.deepEqual(data.map(r => r.id), [0,1,2].map(i => part + '-' + i))
  if (part === 'varied') {
    const samples = data.map(r => variedSample(r, streams.filter(s => s.id === r.id)))
    const metrics = Object.fromEntries(['worker','reviewer','strict'].map(key => [key, count(samples, s => s[key])]))
    return { ...usage, metrics, samples }
  }
  const samples = data.map(r => sample(r, streams.filter(s => s.id === r.id)))
  const metrics = {
    strict: count(samples.flatMap(s => s.hits), Boolean),
    checked: count(samples, s => s.hits[1]),
    loaded: count(samples.flatMap(s => s.retained), Boolean),
    duplicates: samples.flatMap(s => s.redundant).reduce((a,b) => a+b, 0),
    isolated: count(samples, s => s.isolated && !s.private),
    ...(part === 'synthesis' && { complete: count(samples, s => s.approved && s.projected && s.originals && s.reverted) }),
  }
  return { ...usage, metrics, samples }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const runs = process.argv.slice(2).sort().map(score)
  for (const part of ['competition', 'varied']) {
    assert.deepEqual(runs.filter(r => r.part === part).map(r => +r.stage), [1,2,3,4,5,6,7])
  }
  const extras = runs.filter(r => !['competition', 'varied'].includes(r.part)).map(r => r.stage + '-' + r.part)
  assert.deepEqual(extras, ['6-calendar', '7-boundaries', '7-calendar', '7-compound', '7-feedback', '7-probes', '7-synthesis', '7-transfer'])
  assert.equal(new Set(runs.filter(r => r.stage === '7').map(r => r.bundle)).size, 1)
  const hashes = Object.fromEntries(['competition','synthesis','varied'].map(name => [name, createHash('sha256')
    .update(readFileSync(local(name + '.mjs'), 'utf8').replaceAll('\r\n', '\n')).digest('hex')]))
  const total = key => runs.reduce((sum, run) => sum + run[key], 0)
  const summary = { calls: total('calls'), tokens: total('tokens'), hashes }
  for (const r of runs) console.log(r.stage, r.part, JSON.stringify(r.metrics))
  console.log(summary)
  writeFileSync(local('results.json'), JSON.stringify({ summary, runs }, null, 2) + '\n')
}
