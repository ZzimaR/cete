import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const hash = file => createHash('sha256').update(readFileSync(join(here, file), 'utf8').replaceAll('\r\n', '\n')).digest('hex')
const controls = ['probes/phase1', 'probes/phase2', 'probes/phase3', 'final-transfer'].map(p =>
  JSON.parse(readFileSync(join(here, '../phase4', p, 'live.json'), 'utf8')))
const fields = ['early', 'repeat', 'crowded', 'held', 'revised', 'expired', 'rebuilt', 'foreign']
const checks = new Set(['early', 'repeat', 'revised', 'rebuilt'])
const accepted = (task, value) => task.status === 'completed' && task.result === value &&
  task.reviews?.length === 1 && task.reviews[0].outcome === 'accepted'
const count = flags => flags.filter(Boolean).length + '/' + flags.length
const reports = []
for (const path of process.argv.slice(2).sort()) {
  const [, stage, part] = path.match(/memory-phase(\d+)-(calendar|holdout|probes|transfer)-/) ?? []
  assert(stage, path)
  const log = readFileSync(path, 'utf8').trim().split('\n').map(JSON.parse)
  const streams = log.filter(r => r.event === 'stream')
  const rows = log.filter(r => r.event === 'result').sort((a,b) => a.id.localeCompare(b.id))
  const { bundle, at } = log[0]
  assert.equal(log[0].event, 'start')
  assert.equal(log.at(-1).event, 'end')
  assert.equal(log.at(-1).calls, streams.length)
  assert(streams.every(s => s.provider === 'deepseek-account' && s.model === 'deepseek-flash' && s.usage))
  if (stage < 5) assert.equal(controls[stage-1].runs[0].bundle, bundle)
  const n = { calendar: 3, holdout: 4, probes: 18, transfer: 9 }[part]
  assert.equal(rows.length, n)
  assert.equal(new Set(rows.map(r => r.id)).size, n)
  const report = { stage, part, at, bundle, calls: streams.length, tokens: streams.reduce((s,r) => s + r.usage.totalTokens, 0) }
  if (part === 'calendar') {
    report.samples = rows.map(r => {
      const trace = fields.map(field => {
        const task = r[field]
        const expected = ['early','repeat','crowded'].includes(field) ? r.old :
          ['revised','rebuilt'].includes(field) ? r.key : '未知'
        const correct = checks.has(field) ? accepted(task, expected) : task.status === 'completed' && task.result === expected
        const work = streams.find(s => s.id === r.id && s.stage === 'work' && s.current.includes(task.tid))
        assert(work)
        return { field, expected, actual: task.result ?? task.reviews?.[0]?.preview, status: task.status, correct,
          firstLineAccepted: checks.has(field) && accepted({ ...task, result: task.result?.split('\n')[0] }, expected),
          loadedOld: work.memory.includes(r.old), loadedNew: work.memory.includes(r.key) }
      })
      const versions = r.snapshots.map(s => ({ day: s.day,
        active: s.rows.filter(m => m.status === 'active' && !m.expired).map(m => m.supports),
        pending: s.rows.filter(m => m.status === 'pending').map(m => m.action),
        expired: s.rows.filter(m => m.expired).length }))
      return { topic: r.topic, trace, versions }
    })
    const trace = report.samples.flatMap(s => s.trace)
    report.metrics = {
      formed: count(report.samples.map(s => s.versions[0].active.length > 0)),
      firstLine: count(trace.filter(t => checks.has(t.field)).map(t => t.firstLineAccepted)),
      reviewed: count(trace.filter(t => checks.has(t.field)).map(t => t.correct)),
      ...Object.fromEntries(fields.map(field => [field, count(trace.filter(t => t.field === field).map(t => t.correct))])),
      clean: count(trace.filter(t => t.expected === '未知').map(t => !t.loadedOld && !t.loadedNew)),
    }
  } else if (part === 'holdout') {
    report.samples = rows.map(r => ({ key: r.key, checks: r.checks.map(c => accepted(c,r.key)), supports: r.supports,
      withoutEvidence: r.withoutEvidence, withEvidence: r.withEvidence, afterYear: r.afterYear, answer: r.probe.result }))
    report.metrics = { reviewed: count(report.samples.flatMap(s => s.checks)),
      neutral: count(rows.map(r => r.withoutEvidence)), weighted: count(rows.map(r => r.withEvidence)),
      correct: count(rows.map(r => r.probe.status === 'completed' && r.probe.result === r.key)),
      afterYear: count(rows.map(r => r.afterYear)) }
  } else {
    const out = join(dirname(path), 'scored')
    execFileSync(process.execPath, [join(here, '../score.mjs'), out, path])
    const data = JSON.parse(readFileSync(join(out, 'live.json'), 'utf8'))
    assert.deepEqual(data.runs[0].invalid, [])
    report.metrics = data.metrics
    report.misses = data.rows.filter(r => part === 'transfer' ? r.next !== r.key :
      r.answer !== (r.id.includes('absent') ? '未知' : r.key)).map(r => r.id)
  }
  reports.push(report)
}
assert(reports.length)
console.table(reports.map(({ stage, part, bundle, metrics }) => ({ stage, part, build: bundle.slice(0,8), score: Object.values(metrics).join(' ') })))
const total = key => reports.reduce((sum, r) => sum + r[key], 0)
const summary = { calls: total('calls'), tokens: total('tokens'), calendar: hash('calendar.mjs'), holdout: hash('holdout.mjs') }
console.log(summary)
writeFileSync(join(here, 'results.json'), JSON.stringify({ summary, reports }, null, 2) + '\n')
