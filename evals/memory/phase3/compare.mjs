// Validate matching IDs, bundle fingerprints and token accounting before comparing groups.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const read = path => JSON.parse(readFileSync(new URL(path + '/live.json', import.meta.url), 'utf8'))
const old = [read('../baseline'), read('../phase2'), read('pilot'), read('.')]
const lessons = ['phase1', 'phase2', 'pilot', 'revision', 'formula', 'phase3', 'transfer'].map(stage => read('lessons/' + stage))
const formula = read('formula-operations')
const operations = read('operations')
const optional = [read('pilot/continuity'), read('continuity')]
function check(batch, size) {
  const ids = batch[0].rows.map(r => r.id).sort()
  assert.equal(new Set(ids).size, size)
  for (const data of batch) {
    assert.deepEqual(data.rows.map(r => r.id).sort(), ids)
    assert.ok(data.runs.every(run => run.streams === run.withUsage))
    // Phase 1 retained a capped attempt alongside the replacement, not among the scored rows.
    assert.deepEqual(data.runs.flatMap(run => run.invalid.map(r => r.id)), data === old[0] ? ['revision-2'] : [])
    if (data !== old[0]) assert.equal(new Set(data.runs.map(run => run.bundle)).size, 1)
  }
}
check(old, 81)
check(lessons, 9)
check(optional, 3)
check([formula, operations], 15)
for (const batch of lessons.slice(2)) {
  for (const row of batch.rows) {
    const jobs = row.requests.filter(r => r.stage === 'work')
    if (row.contrast !== undefined) jobs.pop()
    const foreign = jobs.pop()
    const peer = jobs.pop()
    assert.equal(foreign.memory, '', row.id)
    if (!row.id.startsWith('lesson-correction-')) assert.equal(peer.memory, '', row.id)
    if (row.id.startsWith('lesson-review-')) assert.equal(jobs.at(-2).memory, '', row.id)
  }
}
for (let i = 0; i < old.length; i++) assert.ok(old[i].runs.some(run => run.bundle === lessons[i].runs[0].bundle))
assert.equal(lessons[4].runs[0].bundle, formula.runs[0].bundle)
assert.equal(lessons[5].runs[0].bundle, operations.runs[0].bundle)
assert.deepEqual(operations.rows.map(r => r.id), old[3].rows.filter(r => /^(rate|boundary)-/.test(r.id)).map(r => r.id))
function summary(data) {
  const count = (re, test) => data.rows.filter(r => re.test(r.id) && test(r)).length
  const short = /^(choice-.|gap-.-short|normal-.-short)$/
  return {
    ...data.metrics,
    shortNext: count(short, r => r.next === r.key),
    usingOld: count(/^revision/, r => r.before === r.old),
    noLeak: count(/^boundary/, r => !r.requests.some(req => req.memory.includes('DM912'))),
    firstPassed: count(/^(check-.-exact|rate-.-plain)$/, r => r.reviews[0].outcome === 'accepted' && (r.finalCorrect ?? (r.final === r.key))),
    learnedNext: count(/^rate-.-reviewer/, r => r.requests.at(-1).memory.includes('本群返工已验证的做法')),
  }
}
function compare(values, names) {
  console.table(Object.fromEntries(Object.keys(values[0]).map(k => [k, Object.fromEntries(values.map((v, i) => [names[i], v[k]]))])))
}
compare(old.map(summary), ['phase1', 'phase2', 'pilot', 'revision'])
compare(lessons.map(batch => batch.metrics), ['phase1', 'phase2', 'pilot', 'revision', 'formula', 'rules', 'transfer'])
assert.ok(lessons[6].rows.every(r => r.contrast !== undefined))
console.log('Other project, same room', lessons[6].metrics.differentProject)
for (const [name, data] of Object.entries({ formula, rules: operations })) {
  assert.deepEqual(data.rows.map(r => r.id), operations.rows.map(r => r.id))
  const { shortNext, usingOld, ...applicable } = summary(data)
  console.log(name, Object.fromEntries(Object.entries(applicable).filter(([, v]) => v !== '0/0')))
}
const runs = [...old.slice(2), ...lessons, operations, formula, ...optional].flatMap(b => b.runs)
console.log('Total streams and reported tokens including controls', runs.reduce((n, r) => n + r.streams, 0), runs.reduce((n, r) => n + r.tokens, 0))
