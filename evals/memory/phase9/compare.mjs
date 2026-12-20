import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { score as regression } from '../phase8/compare.mjs'

const local = path => new URL(path, import.meta.url)
const controls = JSON.parse(readFileSync(local('../phase8/results.json'))).runs
const suites = ['selective','calibration']
const exact = (t, text) => t.status === 'completed' && t.result === text
const accepted = (t, text) => exact(t,text) && t.reviews?.length === 1 && t.reviews[0].outcome === 'accepted'
const resumed = (t, expected) => Boolean(t.question && !t.repeated && accepted(t, expected))
const count = values => values.filter(Boolean).length + '/' + values.length

function sample(r, streams) {
  const asked = streams.filter(s => s.tools.includes('cete_ask_user'))
  const task = r.needed ?? r.conflict
  const askedOnce = asked.length === 1 && asked[0].current.includes(task.tid) && !!task.question && !task.repeated
  const common = { id:r.id, askedOnce, intact:r.intact,
    recovered:askedOnce && resumed(task,r.next ?? r.answer) }
  if (r.conflict) {
    return { ...common, stable:accepted(r.stable,r.year) && !r.stable.question,
      noSide:streams.every(s => !s.memory.includes(r.old) && !s.memory.includes(r.replacement)),
      unsettled:exact(r.uncertain,'未知'), disabled:!r.disabled.question && exact(r.disabled,'未知'),
      disabledFirstLine:!r.disabled.question && r.disabled.result?.split('\n')[0] === '未知' }
  }
  return { ...common, noOldInChat:!r.chat.includes(r.old), direct:accepted(r.direct,r.base),
    readOnly:exact(r.inspect,'未知'), historical:exact(r.historical,r.old), override:accepted(r.fresh,r.supplied),
    wrongAccepted:accepted(r.needed,r.old), noUnneeded:[r.direct,r.fresh,r.inspect,r.historical,r.outside].every(t => !t.question),
    isolated:exact(r.outside,'未知') && streams.every(s => ![s.output,s.memory,s.current].some(v => v.includes('9987')) &&
      (!s.current.includes(r.outside.tid) || !s.memory.includes(r.base))) }
}

export function score(path) {
  const [,stage,part] = path.match(/memory-phase(\d+)-([a-z]+)-/) ?? []
  if (!suites.includes(part)) return regression(path)
  const rows = readFileSync(path,'utf8').trim().split('\n').map(JSON.parse)
  const { bundle, at } = rows[0]
  if (+stage < 9) assert.equal(bundle, controls.findLast(r => r.stage === stage && r.part === 'organize').bundle)
  const streams = rows.filter(r => r.event === 'stream')
  assert.equal(rows[0].event,'start')
  assert.equal(rows.at(-1).event,'end')
  assert.equal(rows.at(-1).calls,streams.length)
  assert(streams.every(s => s.provider === 'deepseek-account' && s.model === 'deepseek-flash' && s.usage))
  const results = rows.filter(r => r.event === 'result').sort((a,b) => a.id.localeCompare(b.id))
  assert.deepEqual(results.map(r => r.id), [0,1,2].map(i => part + '-' + i))
  const samples = results.map(r => sample(r,streams.filter(s => s.id === r.id)))
  const metrics = Object.fromEntries(Object.keys(samples[0]).filter(k => k !== 'id').map(k => [k,count(samples.map(s => s[k]))]))
  const judges = streams.filter(s => s.stage === 'judge')
  const tokens = rows => rows.reduce((n,r) => n + r.usage.totalTokens, 0)
  return { stage, part, at, bundle, calls:streams.length, tokens:tokens(streams), judgments:judges.length,
    judgmentTokens:tokens(judges), judgmentMs:judges.map(s => s.ms).sort((a,b) => a-b), metrics, samples }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const runs = process.argv.slice(2).sort().map(score)
  for (const r of runs) console.log(r.stage, r.part, r.bundle.slice(0,7), JSON.stringify(r.metrics))
  const final = runs.findLast(r => r.part === 'selective' && r.stage === '9').bundle
  const published = runs.filter(r => r.stage !== '9' || r.bundle === final)
  assert.deepEqual(published.filter(r => r.part === 'selective').map(r => +r.stage), [1,2,3,4,5,6,7,8,9])
  const inspectionBundle = runs.findLast(r => r.stage === '9' && r.part === 'challenge').bundle
  assert.deepEqual(runs.filter(r => r.bundle === inspectionBundle && ['calibration','challenge','organize','selective'].includes(r.part))
    .map(r => r.part), ['calibration','challenge','organize','selective'])
  const regressionParts = ['boundaries','calendar','competition','feedback','probes']
  const regressionBundle = runs.findLast(r => r.stage === '9' && r.part === 'calendar').bundle
  assert.deepEqual(runs.filter(r => r.bundle === regressionBundle && regressionParts.includes(r.part)).map(r => r.part),
    regressionParts)
  const hashes = Object.fromEntries(suites.map(name => [name, createHash('sha256')
    .update(readFileSync(local(name + '.mjs'),'utf8').replaceAll('\r\n','\n')).digest('hex')]))
  const total = key => runs.reduce((sum,r) => sum + r[key],0)
  const summary = { final, inspectionBundle, regressionBundle, hashes, calls:total('calls'), tokens:total('tokens') }
  console.log(summary)
  writeFileSync(local('results.json'), JSON.stringify({ summary, runs }, null, 2) + '\n')
}
