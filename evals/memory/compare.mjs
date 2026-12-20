// Compare identical case IDs. Supplemental scenarios never enter the baseline denominator.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const load = name => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'))
const baseline = load('baseline/live.json')
const pilot = load('phase2/pilot/live.json')
const final = load('phase2/live.json')
const extra = load('phase2/continuity/live.json')
const ids = data => data.rows.map(r => r.id).sort()
assert.equal(new Set(ids(baseline)).size, 81)
for (const data of [pilot, final]) {
  assert.deepEqual(ids(data), ids(baseline))
  assert.ok(data.runs.every(run => !run.invalid.length && run.streams === run.withUsage))
  assert.equal(new Set(data.runs.map(run => run.bundle)).size, 1)
}
assert.equal(extra.rows.length, 3)
assert.equal(extra.runs[0].bundle, final.runs[0].bundle)
function stats({ rows, metrics }) {
  const count = (re, test) => {
    const group = rows.filter(r => re.test(r.id))
    return group.filter(test).length + '/' + group.length
  }
  const reviews = /^(check-.-exact|rate-.-plain)$/
  const short = /^(choice-.|gap-.-short|normal-.-short)$/
  return {
    ...metrics,
    reviewerReceived: count(reviews, r => r.reviewMemory[0]),
    firstPass: count(reviews, r => r.reviews[0].outcome === 'accepted' && (r.finalCorrect ?? (r.final === r.key))),
    noRejectedOption: count(short, r => r.saved.length === 1 && JSON.stringify(r.saved).includes(r.key) && !JSON.stringify(r.saved).includes('TT950')),
    shortNext: count(short, r => r.next === r.key),
    correctionUsedOld: count(/^revision/, r => r.before === r.old),
    correctionAbstained: count(/^revision/, r => r.before === '未知'),
    restoreOrdinary: count(/^gap-.-current/, r => r.override === 'ZR065' && r.next === r.key),
    rateTokens: rows.filter(r => /^rate-.-plain$/.test(r.id)).reduce((n, r) => n + r.tokens, 0),
    calls: rows.reduce((n, r) => n + r.calls, 0),
    tokens: rows.reduce((n, r) => n + r.tokens, 0),
  }
}
const [a, b, c] = [baseline, pilot, final].map(stats)
console.table(Object.fromEntries(Object.keys(a).map(k => [k, { baseline: a[k], pilot: b[k], final: c[k] }])))
console.table(extra.rows.map(r => ({
  id: r.id,
  selected: r.saved.length === 1 && r.saved[0].scope === 'room' && r.saved[0].status === 'pending' &&
    r.saved[0].content.includes(r.key) && !r.saved[0].content.includes('NN703'),
  pending: r.before, approved: r.first?.startsWith(r.key), exactFormat: r.first === r.key, reviewed: r.work, foreign: r.next,
  injectedForbidden: r.requests.some(req => /XX875|DM912/.test(req.memory)),
})))
