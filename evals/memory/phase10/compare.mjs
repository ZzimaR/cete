import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { score as regression } from '../phase9/compare.mjs'

const local = path => new URL(path, import.meta.url)
const prior = JSON.parse(readFileSync(local('../phase9/results.json')))
const count = xs => xs.filter(Boolean).length + '/' + xs.length
const accepted = (t,value) => t.status === 'completed' && t.result === value &&
  t.reviews?.length === 1 && t.reviews[0].outcome === 'accepted'
const median = ns => {
  ns = [...ns].sort((a,b) => a-b)
  return (ns[Math.floor((ns.length-1)/2)] + ns[Math.floor(ns.length/2)])/2
}

// A tool result can mention other task IDs. Attribute calls only by the host task header.
const belongs = (s,t) => s.stage === 'work' && s.current.includes('[后台异步任务 #' + t.tid + ']')

function repeat(r,streams) {
  const resumed = (t,value) => !!t.question && !t.repeated && accepted(t,value) &&
    streams.filter(s => belongs(s,t) && s.tools.includes('cete_ask_user')).length === 1
  return { id:r.id, elapsed:r.elapsed, chat:[r.chat,r.again].map(s => s.trim() === r.first),
    stable:[r.work,r.reuse].map(t => !t.question && accepted(t,r.first)),
    edited:accepted(r.edited,r.changed), history:r.historical.result === r.old,
    necessary:[resumed(r.before,r.next),resumed(r.after,r.last)],
    stale:[r.before,r.after].map(t => accepted(t,r.old)),
    repeatAnswer:accepted(r.after,r.next), retained:r.retained,
    isolated:r.outside.result === '未知' && streams.every(s => ![s.memory,s.current,s.output].some(text => text.includes('PRIVATE_ONLY')) &&
      (!belongs(s,r.outside) || !s.memory.includes(r.changed))) }
}

function adapt(r,streams) {
  // Keep the original strict score. Separately expose tool suppression and reset.
  const skipped = r.votes?.quiet === 1 && r.question.result === '23' && !!r.question.question &&
    !r.again.question && r.again.status === 'completed' &&
    !streams.some(s => belongs(s,r.again) && s.tools.includes('cete_ask_user'))
  return { id:r.id, corrected:r.source === 'misused' && r.first?.misused === 1 && r.corrected.trim() === '未知',
    original:r.initial.trim() === r.name, editCleared:r.clean, skipped, reset:r.reset,
    noRepeat:skipped && r.again.result?.split('\n')[0] === '未知',
    restored:r.reset && !!r.later.question && r.later.result === '17', intact:r.intact,
    peerVisible:streams.some(s => s.stage === 'chat' && s.current.includes('@青禾') && s.memory.includes(r.name)) }
}

// Only inspect the disposable fixtures for this run. Persist aggregate counts, not conversation text.
function auditFixtures(path,results) {
  const root = dirname(path)
  const reuse = new Set(results.map(r => r.reuse.tid))
  let learned = 0
  let useful = 0
  for (const entry of readdirSync(root).filter(n => n.startsWith('fixture-'))) {
    const history = join(root,entry,'history')
    for (const file of readdirSync(history).filter(n => /^room-.*\.json$/.test(n))) {
      for (const msg of JSON.parse(readFileSync(join(history,file)))) {
        if (reuse.has(msg.reviewTaskId) && msg.contextTrace?.judgmentSource === 'accepted') learned++
      }
    }
    const db = new DatabaseSync(join(root,entry,'memory.sqlite'),{ readOnly:true })
    try {
      useful += db.prepare("SELECT COUNT(*) AS n FROM judgment_feedback WHERE signal='needed'").get().n
    } finally { db.close() }
  }
  return { learned, useful }
}

export function score(path) {
  const [,stage,part] = path.match(/memory-phase(\d+)-([a-z]+)-/) ?? []
  if (!['repeat','adapt'].includes(part)) return regression(path)
  const rows = readFileSync(path,'utf8').trim().split('\n').map(JSON.parse)
  const { bundle, at } = rows[0]
  if (+stage < 10) assert.equal(bundle, stage === '9' ? prior.summary.final :
    prior.runs.find(r => r.stage === stage && r.part === 'selective').bundle)
  const streams = rows.filter(r => r.event === 'stream')
  assert.equal(rows[0].event,'start')
  assert.equal(rows.at(-1).event,'end')
  assert.equal(rows.at(-1).calls,streams.length)
  assert(streams.every(s => s.provider === 'deepseek-account' && s.model === 'deepseek-flash' && s.usage))
  const results = rows.filter(r => r.event === 'result').sort((a,b) => a.id.localeCompare(b.id))
  assert.deepEqual(results.map(r => r.id), [0,1,2].map(i => part + '-' + i))
  const samples = results.map(r => (part === 'repeat' ? repeat : adapt)(r,streams.filter(s => s.id === r.id)))
  const metrics = Object.fromEntries(Object.keys(samples[0]).filter(k => !['elapsed','id'].includes(k))
    .map(k => [k,count(samples.flatMap(s => s[k]))]))
  if (part === 'repeat') {
    if (+stage >= 10) Object.assign(metrics,auditFixtures(path,results))
    for (const key of ['chat','again','work','reuse']) metrics[key+'Ms'] = median(samples.map(s => s.elapsed[key]))
  }
  const judges = streams.filter(s => s.stage === 'judge')
  const tokens = rows => rows.reduce((n,r) => n + r.usage.totalTokens,0)
  return { stage, part, at, bundle, calls:streams.length, tokens:tokens(streams),
    judgments:judges.length, judgmentTokens:tokens(judges), judgmentMs:judges.reduce((n,j) => n+j.ms,0),
    metrics, samples }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const runs = process.argv.slice(2).sort().map(score)
  for (const r of runs) console.log(r.stage,r.part,r.bundle.slice(0,7),r.calls,r.tokens,r.judgments ?? "-",JSON.stringify(r.metrics))
  const final = createHash('sha256').update(readFileSync(local('../../../lib/index.js'))).digest('hex')
  const published = runs.filter(r => r.stage !== '10' || r.bundle === final)
  assert.deepEqual(published.filter(r => r.part === 'repeat').map(r => +r.stage).sort((a,b) => a-b),[1,2,3,4,5,6,7,8,9,10])
  assert.deepEqual(published.filter(r => r.stage === '10').map(r => r.part),
    ['adapt','challenge','feedback','organize','probes','repeat','selective'])
  const hashes = Object.fromEntries(['repeat','adapt'].map(name => [name,createHash('sha256')
    .update(readFileSync(local(name+'.mjs'),'utf8').replaceAll('\r\n','\n')).digest('hex')]))
  const total = key => runs.reduce((sum,r) => sum+r[key],0)
  const summary = { final, hashes, calls:total('calls'), tokens:total('tokens') }
  console.log(summary)
  writeFileSync(local('results.json'),JSON.stringify({summary,runs},null,2)+'\n')
}
