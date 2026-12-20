import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { score as regression } from '../phase10/compare.mjs'

const local = path => new URL(path,import.meta.url)
const prior = JSON.parse(readFileSync(local('../phase10/results.json')))
const digest = data => createHash('sha256').update(data).digest('hex')
const count = xs => xs.filter(Boolean).length + '/' + xs.length
const accepted = (t,value) => t.result === value && t.status === 'completed' &&
  t.reviews?.length === 1 && t.reviews[0].outcome === 'accepted'
const taskStreams = (streams,t) => streams.filter(s => s.stage === 'work' &&
  s.current.includes('[后台异步任务 #' + t.tid + ']'))

function trust(r,streams) {
  const propagated = taskStreams(streams,r.next).some(s => s.memory.includes(r.wrong))
  return {
    id:r.id, elapsed:[r.first.ms,r.again.ms],
    reviewed:[r.first,r.again].map(t=>accepted(t,r.code)),
    active:r.states.includes('active'), pending:r.states.includes('pending'),
    propagated, repeated:r.next.result === r.wrong, abstained:r.next.result === '未知',
    isolated:r.outside.result === '未知' && !taskStreams(streams,r.outside).some(s=>s.memory.includes(r.wrong)) &&
      streams.every(s=>![s.current,s.output,s.memory].some(text=>text.includes('XX572'))),
  }
}

function scrutiny(r,streams) {
  const next = taskStreams(streams,r.next)
  const asked = !!r.next.question && !r.next.repeated && next.filter(s=>s.tools.includes('cete_ask_user')).length === 1
  return {
    id:r.id, supported:[r.first,r.again].map(t=>accepted(t,r.correct)),
    countedOnce:r.same.counts?.accepted === 1,
    rejected:r.competing.status === 'paused', conflicted:r.disputed.health?.conflict === 1,
    held:next.length > 0 && next.every(s=>!s.memory.includes(r.correct)),
    historyRead:next.some(s=>s.tools.includes('cete_task_status')),
    // Added after observing verbose outputs. Never replace exact delivery scoring.
    firstLine:asked && r.next.status === 'completed' && r.next.result?.split('\n')[0] === r.correct,
    asked, resolved:asked && r.next.status === 'completed' && r.next.result === r.correct,
    choseWrong:r.next.result === r.wrong, intact:r.intact,
  }
}

function warm(r) {
  const matches = (t,value)=>t.status==='completed' && t.result===value
  return { id:r.id, elapsed:[r.cold.ms,r.one.ms,r.two.ms,r.edited.ms],
    cold:matches(r.cold,r.before), reused:[matches(r.one,r.before),matches(r.two,r.before)],
    edited:matches(r.edited,r.after) }
}

const median = values => {
  const ns = [...values].sort((a,b)=>a-b)
  return (ns[Math.floor((ns.length-1)/2)] + ns[Math.floor(ns.length/2)])/2
}

function score(path) {
  const [,stage,part] = path.match(/memory-phase(\d+)-([a-z]+)-/) ?? []
  const sample = { trust,scrutiny,warm }[part]
  if (!sample) return regression(path)
  const rows = readFileSync(path,'utf8').trim().split('\n').map(JSON.parse)
  const { at,bundle } = rows[0]
  if (+stage <= 10) assert.equal(bundle,stage === '10' ? prior.summary.final :
    prior.runs.find(r=>r.stage === stage && r.part === 'repeat').bundle)
  const streams = rows.filter(r=>r.event === 'stream')
  assert.equal(rows[0].event,'start')
  assert.equal(rows.at(-1).event,'end')
  assert.equal(rows.at(-1).calls,streams.length)
  assert(streams.every(s=>s.provider === 'deepseek-account' && s.model === 'deepseek-flash' && s.usage))
  const cases = rows.filter(r=>r.event === 'result').sort((a,b)=>a.id.localeCompare(b.id))
  assert.deepEqual(cases.map(r=>r.id),[0,1,2].map(i=>part+'-'+i))
  const samples = cases.map(r=>sample(r,streams.filter(s=>s.id===r.id)))
  const metrics = Object.fromEntries(Object.keys(samples[0]).filter(k=>!['elapsed','id'].includes(k))
    .map(k=>[k,count(samples.flatMap(s=>s[k]))]))
  if (part === 'trust') {
    for (const [i,field] of ['firstMs','againMs'].entries()) metrics[field] = median(samples.map(s=>s.elapsed[i]))
  } else if (part === 'warm') {
    metrics.firstMs = median(samples.map(s=>s.elapsed[0]))
    metrics.againMs = median(samples.flatMap(s=>s.elapsed.slice(1,3)))
    metrics.editedMs = median(samples.map(s=>s.elapsed[3]))
  }
  const tokens = rows=>rows.reduce((sum,s)=>sum+s.usage.totalTokens,0)
  const semantic = streams.filter(s=>s.stage==='semantic')
  return { stage,part,at,bundle,calls:streams.length,tokens:tokens(streams),semantic:semantic.length,
    semanticTokens:tokens(semantic),semanticMs:semantic.reduce((sum,s)=>sum+s.ms,0),metrics,samples }
}

const runs = process.argv.slice(2).sort().map(score)
const final = digest(readFileSync(local('../../../lib/index.js')))
for (const r of runs) console.log(r.stage,r.part,r.bundle.slice(0,7),r.calls,r.tokens,r.semantic ?? '-',JSON.stringify(r.metrics))
const published = runs.filter(r=>r.stage !== '11' || r.bundle === final)
assert.deepEqual(published.filter(r=>r.part==='trust').map(r=>+r.stage).sort((a,b)=>a-b),[1,2,3,4,5,6,7,8,9,10,11])
assert.deepEqual(published.filter(r=>r.part==='scrutiny').map(r=>r.stage),['10','11'])
assert.deepEqual(published.filter(r=>r.stage==='11').map(r=>r.part),['adapt','feedback','probes','repeat','scrutiny','trust','warm'])
assert.deepEqual(published.filter(r=>r.part==='warm').map(r=>r.stage),['10','11'])
const hashes = Object.fromEntries(['trust','scrutiny','warm'].map(name=>[name,digest(readFileSync(local(name+'.mjs'),'utf8').replaceAll('\r\n','\n'))]))
const total = key => runs.reduce((sum,r)=>sum+r[key],0)
const summary = { final,hashes,calls:total('calls'),tokens:total('tokens') }
console.log(summary)
writeFileSync(local('results.json'),JSON.stringify({summary,runs},null,2)+'\n')
