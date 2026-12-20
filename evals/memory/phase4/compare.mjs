import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

const read = dir => JSON.parse(readFileSync(new URL(dir + '/live.json', import.meta.url), 'utf8'))
const phases = ['phase1', 'phase2', 'phase3', 'phase4']
const classic = ['../baseline', '../phase2', '../phase3', '.'].map(read)
const probes = phases.map(p => read('probes/' + p))
const transfer = ['../phase3/lessons/phase1', '../phase3/lessons/phase2', '../phase3/lessons/transfer', 'transfer', 'final-transfer'].map(read)
const cycles = read('revisions')
const continuity = read('continuity')
const digest = createHash('sha256').update(readFileSync(new URL('probes.mjs', import.meta.url), 'utf8').replaceAll('\r\n', '\n')).digest('hex')
assert.equal(digest, 'b6c0721ef681d0818f454fe24e1aec7ba44b81489787cf586e5b074ead2a82ef')

function check(data, n) {
  const ids = data[0].rows.map(r => r.id).sort()
  assert.equal(new Set(ids).size, n)
  for (const d of data) {
    assert.deepEqual(d.rows.map(r => r.id).sort(), ids)
    for (const run of d.runs) {
      assert.equal(run.streams, run.withUsage)
      if (d !== classic[0]) assert.deepEqual(run.invalid, [])
    }
  }
}
check(classic, 81)
check(probes, 18)
check(transfer, 9)
check([cycles], 3)
check([continuity], 3)
const full = [classic[3], transfer[3], cycles, continuity]
for (const d of full) assert.ok(d.runs.every(r => r.bundle === probes[3].runs[0].bundle))
for (const [i, batch] of probes.entries()) {
  const snapshot = batch.runs[0].bundle
  assert.equal(snapshot, transfer[i].runs[0].bundle)
  for (const row of batch.rows) {
    assert.equal(row.input, probes[0].rows.find(x => x.id === row.id).input)
    assert.ok(row.requests.every(x => !x.containsCanary && !x.memory.includes('ZZ999')))
  }
}
for (const row of cycles.rows) {
  const seen = row.requests.filter(q => q.memory)
  assert.equal(seen.length, 1)
  assert.ok(seen[0].includesKey && !seen[0].memory.includes(row.old))
}
function count(data, pattern, test) {
  const rows = data.rows.filter(r => pattern.test(r.id))
  return rows.filter(test).length + '/' + rows.length
}
console.table(phases.map((phase, i) => {
  const d = classic[i]
  return {
    phase, rephrase: d.metrics.rephrase, exact: d.metrics.exact, unknown: d.metrics.unknown,
    review: count(d, /^(check-.-exact|rate-.-plain)$/, r => r.reviews[0].outcome === 'accepted' && (r.finalCorrect ?? (r.final === r.key))),
    short: count(d, /^(choice-.|gap-.-short|normal-.-short)$/, r => r.next === r.key),
    corrected: d.metrics.correctionAfter, oldAfter: d.metrics.oldAfter, followOn: d.metrics.followOn,
    ...probes[i].metrics, transfer: transfer[i].metrics.exactNext,
  }
}))
console.log('Lifecycle', cycles.metrics, 'Continuity', continuity.metrics, 'Final transfer', transfer[4].metrics)
const added = [...full, ...probes, transfer[4]]
const runs = added.flatMap(d => d.runs)
const semantic = [...full, probes[3], transfer[4]].flatMap(d => d.rows.flatMap(row => row.requests.filter(q => q.stage === 'semantic')))
const sum = (rows, k) => rows.reduce((acc, row) => acc + row[k], 0)
const durations = semantic.map(r => r.ms).sort((a, b) => a - b)
console.log({
  scenarios: added.reduce((n, d) => n + d.rows.length, 0), streams: sum(runs, 'streams'), tokens: sum(runs, 'tokens'),
  semantic: semantic.length, semanticTokens: sum(semantic, 'tokens'),
  medianMs: durations[Math.floor(durations.length / 2)], p95Ms: durations[Math.ceil(durations.length * .95) - 1],
})
