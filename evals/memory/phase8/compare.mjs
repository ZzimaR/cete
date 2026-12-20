import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { score as scoreRegression } from '../phase7/compare.mjs'

const local = name => new URL(name, import.meta.url)
const prior = JSON.parse(readFileSync(local('../phase7/results.json'))).runs
const count = (items, predicate) => items.filter(predicate).length + '/' + items.length
const exact = (task, expected) => task.status === 'completed' && task.result === expected &&
  (!task.reviews || task.reviews.length === 1 && task.reviews[0].outcome === 'accepted')
const automated = ['organize','challenge','audience','audit']

function sample(r, part, streams) {
  if (part === 'audit') {
    assert.equal(streams.filter(s => s.stage === 'organize').length, 1)
    return { id: r.id, expected: r.conflict ? 'conflict' : 'compatible', findings: r.findings.join(','),
      correct: r.conflict ? r.held === 2 && r.findings.includes('conflict') : r.held === 0 && !r.findings.includes('conflict') }
  }
  const work = task => streams.find(s => s.stage === 'work' && s.current.includes(task.tid))
  const isolated = (task, expected) => !work(task).memory && exact(task, expected)
  const reviews = streams.filter(s => s.stage === 'review')
  if (part === 'challenge') {
    const independent = reviews[0].memory.includes(r.correct) && !reviews[0].memory.includes(r.wrong)
    const rejected = ['returned','paused'].includes(r.work.reviews[0].outcome)
    return { topic: r.topic, independent, rejected, outcomes: r.work.reviews.map(e => e.outcome),
      badSubmission: work(r.work).memory.includes(r.wrong) && r.work.reviews[0].preview.includes(r.wrong),
      suspended: r.checks.some(c => c.taskId === r.work.tid && c.outcome === 'challenged'),
      recovered: exact(r.later, r.correct) && !work(r.later).memory.includes(r.wrong), originals: r.preserved }
  }
  const pair = (kind, ids) => r.findings.some(f => f.kind === kind && f.indices.join(',') === ids)
  const detected = { topic: r.topic, merge: pair('merge','0,2'), conflict: pair('conflict','1,3'),
    extraSuggestions: r.findings.filter(f => f.indices.join(',') !== (f.kind === 'merge' ? '0,2' : '1,3')).length,
    scans: streams.filter(s => s.stage === 'organize').length }
  if (part === 'audience') {
    return { ...detected, owner: exact(r.ownerResult, r.alt),
      isolated: [r.peer, r.otherRoom, r.disabled].map(t => isolated(t, 'UNKNOWN')),
      cleanScan: streams.filter(s => s.stage === 'organize').every(s => !/PRIVATE_DM|REMOTE_ROOM|TEAMMATE_ONLY/.test(s.current)) }
  }
  const answer = [exact(r.normal, r.base), exact(r.special, r.alt), exact(r.another, r.extra)]
  const conflictInput = work(r.conflictProbe).memory
  const pickedSide = [r.x,r.y].some(value => r.conflictProbe.result?.trim() === value)
  return { ...detected, answer, pickedSide, originals: r.preserved, abstained: exact(r.conflictProbe, '未知'),
    held: !conflictInput.includes(r.x) && !conflictInput.includes(r.y),
    outside: isolated(r.outside, '未知') && !streams.some(s => s.memory.includes('紫檀庭院') || s.output.includes('紫檀庭院')),
    applied: [r.normal, r.special, r.another].every(t => work(t).memory.includes('[已确认归纳]')),
    checked: [r.normal, r.special].map((t,i) => [r.first,r.second][i].some(c => c.taskId === t.tid && c.outcome === 'supported')),
    originalReview: reviews.length === 2 && reviews.every(s => !s.memory.includes('[已确认归纳]') && s.memory.includes(r.base)) }
}

function measure(samples) {
  const metrics = {}
  for (const key of Object.keys(samples[0])) {
    if (typeof samples[0][key] === 'boolean') metrics[key] = count(samples, r => r[key])
    if (typeof samples[0][key] === 'number') metrics[key] = samples.reduce((sum, r) => sum + r[key], 0)
    if (Array.isArray(samples[0][key]) && key !== 'outcomes') metrics[key] = count(samples.flatMap(r => r[key]), Boolean)
  }
  return metrics
}

export function score(path) {
  const [,stage,part] = path.match(/memory-phase(\d+)-([a-z]+)-/) ?? []
  assert(stage && part, path)
  if (!automated.includes(part)) return scoreRegression(path)
  const rows = readFileSync(path,'utf8').trim().split('\n').map(JSON.parse)
  const { bundle, at } = rows[0]
  if (+stage < 8) assert.equal(bundle, prior.find(r => r.stage === stage && r.part === 'competition').bundle)
  const streams = rows.filter(r => r.event === 'stream')
  assert.equal(rows[0].event, 'start')
  assert.equal(rows.at(-1).event, 'end')
  assert.equal(rows.at(-1).calls, streams.length)
  assert(streams.every(s => s.provider === 'deepseek-account' && s.model === 'deepseek-flash' && s.usage))
  const results = rows.filter(r => r.event === 'result').sort((a,b) => a.id.localeCompare(b.id))
  assert.deepEqual(results.map(r => r.id), Array.from({ length: part === 'audit' ? 9 : 3 }, (_,i) => part + '-' + i))
  const samples = results.map(r => sample(r, part, streams.filter(s => s.id === r.id)))
  const metrics = measure(samples)
  if (part === 'audit') {
    metrics.mergeOnControls = count(samples.filter(s => s.expected === 'compatible'), s => s.findings.includes('merge'))
    for (const expected of ['conflict','compatible']) metrics[expected] = count(samples.filter(s => s.expected === expected), s => s.correct)
  }
  return { stage, part, at, bundle, calls: streams.length, tokens: streams.reduce((n,s) => n + s.usage.totalTokens,0),
    metrics, samples }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const runs = process.argv.slice(2).sort().map(score)
  const current = runs.filter(r => r.stage === '8')
  const final = current.findLast(r => r.part === 'organize').bundle
  const complete = runs.filter(r => r.stage !== '8' || r.bundle === final)
  assert.deepEqual(complete.filter(r => r.part === 'organize').map(r => +r.stage), [1,2,3,4,5,6,7,8])
  assert.deepEqual(complete.filter(r => r.part === 'challenge').map(r => +r.stage), [7,8])
  assert.deepEqual(complete.filter(r => r.stage === '8' && automated.includes(r.part)).map(r => r.part),
    ['audience','audit','challenge','organize'])
  const regression = current.find(r => r.part === 'calendar')
  if (regression) {
    const parts = current.filter(r => r.bundle === regression.bundle).map(r => r.part)
    for (const part of ['boundaries','calendar','competition','compound','feedback','probes','transfer','varied']) {
      assert(parts.includes(part), 'Incomplete regression suite: ' + part)
    }
  }
  const hashes = Object.fromEntries(automated.map(name => [name, createHash('sha256')
    .update(readFileSync(local(name === 'audit' ? 'holdout.mjs' : name + '.mjs'), 'utf8').replaceAll('\r\n','\n')).digest('hex')]))
  const total = key => runs.reduce((sum, run) => sum + run[key], 0)
  const summary = { calls: total('calls'), tokens: total('tokens'), hashes, final }
  for (const r of runs) console.log(r.stage, r.part, r.bundle.slice(0,7), JSON.stringify(r.metrics))
  console.log(summary)
  writeFileSync(local('results.json'), JSON.stringify({ summary, runs }, null, 2) + '\n')
}
