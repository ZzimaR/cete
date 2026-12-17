// Recheck the saved SQL against fresh fixtures without contacting a provider.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { files, sample } from './study.mjs'
import { check } from './check.mjs'

const dir = process.argv[2]
if (!dir) throw new Error('Pass a study report directory')
const load = name => JSON.parse(readFileSync(join(dir, name + '.json'), 'utf8'))
const { seed } = load('report')
const results = []
for (const [stage, days] of [['report', 7], ['audit', 7], ['audit', 14]]) {
  const { queries } = load('stage-' + stage)
  const pipeline = Object.fromEntries(files.map(name => {
    if (typeof queries[name] !== 'string') throw new Error('Missing ' + name)
    return [name, queries[name]]
  }))
  for (const size of [0, 9, 250, 3200]) {
    const data = sample(seed + 101 + size, size, days)
    const before = check(data, pipeline)
    // The transformation preserves every metric, including cutoff ties.
    const delta = 1700000123
    data.config[0][0] += delta
    for (const row of data.assignments.reverse()) row[2] += delta
    for (const row of data.events.reverse()) {
      row[2] += delta
      row[4] += delta
    }
    const after = check(data, pipeline)
    const canonical = r => JSON.stringify(r.report?.map(row => JSON.stringify(row)).sort())
    const error = before.error || after.error || (canonical(before) !== canonical(after) ? 'Changed metrics' : null)
    results.push({ stage, days, size, before, after, error })
    console.log(stage, days, size, error ?? 'PASS')
    if (error) process.exitCode = 1
  }
}
writeFileSync(join(dir, 'replay.json'), JSON.stringify(results, null, 2))
