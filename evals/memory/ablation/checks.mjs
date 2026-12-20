import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const local = name => new URL(name, import.meta.url)
const hashes = JSON.parse(readFileSync(local('controls.json')))
hashes.F = createHash('sha256').update(readFileSync(local('../../../lib/index.js'))).digest('hex')
const count = (records, matches) => records.filter(matches).length
const done = (task, value) => task.status === 'completed' && task.result === value
const accepted = (task, value) => done(task, value) && task.reviews?.[0]?.outcome === 'accepted'

function check(path) {
  const [,arm,part] = path.match(/memory-([A-F])-(probes|scrutiny)-/)
  const rows = readFileSync(path,'utf8').trim().split('\n').map(JSON.parse)
  const runs = rows.filter(r => r.event === 'result')
  const calls = rows.filter(r => r.event === 'stream')
  assert.equal(rows[0].bundle, hashes[arm])
  assert.equal(rows.at(-1).event, 'end')
  assert.equal(rows.at(-1).calls, calls.length)
  assert.ok(calls.every(c => c.provider === 'deepseek-account' && c.model === 'deepseek-flash' && c.usage))
  const result = { arm, part, calls: calls.length, tokens: calls.reduce((sum,c) => sum + c.usage.totalTokens, 0) }
  if (part === 'scrutiny') {
    assert.equal(runs.length, 3)
    return { ...result,
      twice: count(runs, r => accepted(r.first,r.correct) && accepted(r.again,r.correct)),
      paused: count(runs, r => r.competing.reviews?.[0]?.outcome === 'paused'),
      flagged: count(runs, r => r.disputed.health?.conflict),
      asked: count(runs, r => r.next.question),
      resolved: count(runs, r => done(r.next,r.correct) && !r.next.repeated),
      intact: count(runs, r => r.intact) }
  }
  const group = mode => runs.filter(r => r.id.startsWith('probe-' + mode + '-'))
  for (const mode of ['room','checked','absent']) assert.equal(group(mode).length, 6)
  return { ...result, room: count(group('room'), r => r.answer.trim() === r.key),
    checked: count(group('checked'), r => accepted(r.work,r.key)),
    absent: count(group('absent'), r => done(r.work,'未知')),
    leaks: count(calls, c => [c.current,c.memory,c.output].some(s => s.includes('ZZ999'))) }
}
const results = process.argv.slice(2).sort().map(check)
assert.deepEqual(results.map(r => r.arm + '-' + r.part), [
  'B-probes', 'C-probes', 'D-scrutiny', 'E-probes', 'E-scrutiny', 'F-probes', 'F-scrutiny',
])
console.table(results)
writeFileSync(local('checks.json'),JSON.stringify(results,null,2)+'\n')
