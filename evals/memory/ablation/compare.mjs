import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { score } from './score.mjs'

const local = path => new URL(path,import.meta.url)
const hash = s=>createHash('sha256').update(s).digest('hex')
const baseline = JSON.parse(readFileSync(local('controls.json')))
const median = values=>{
  const a = [...values].sort((x,y)=>x-y)
  return (a[Math.floor(a.length/2)]+a[Math.floor((a.length-1)/2)])/2
}
const sum = values=>values.reduce((s,v)=>s+v,0)
const fraction = xs=>xs.filter(Boolean).length+'/'+xs.length
function compare(path) {
  const [,arm] = path.match(/memory-([A-F])-workload-/) ?? []
  const rows = readFileSync(path,'utf8').trim().split('\n').map(JSON.parse)
  assert.equal(rows[0].event,'start')
  assert.equal(rows.at(-1).event,'end')
  const { bundle,at } = rows[0]
  if (arm !== 'F') assert.equal(bundle,baseline[arm])
  const streams = rows.filter(r=>r.event==='stream')
  assert.equal(rows.at(-1).calls,streams.length)
  assert.ok(streams.every(s=>s.provider==='deepseek-account'&&s.model==='deepseek-flash'&&s.usage))
  const cases = rows.filter(r=>r.event==='result').sort((a,b)=>a.id.localeCompare(b.id))
  assert.deepEqual(cases.map(r=>r.id),['day-0','day-1','day-2'])
  const samples = cases.map(r=>{
    const calls = streams.filter(s=>s.id===r.id)
    const elapsed = Object.fromEntries(Object.entries(r.elapsed).map(([name,[,ms]])=>[name,ms]))
    const pinnedChat = ['unrelated','scan'].flatMap(name => {
      const [start,ms] = r.elapsed[name]
      return calls.filter(s => s.start >= start && s.start < start + ms && ['judge','semantic'].includes(s.stage))
    })
    const firstText = ['plain','unrelated'].map(name=>{
      const [start,ms] = r.elapsed[name]
      const chat = calls.find(s=>s.stage==='chat'&&s.start>=start&&s.start<=start+ms&&s.firstText)
      assert.ok(chat)
      return chat.firstText-start
    })
    return { id:r.id,firstText,pinnedChat:pinnedChat.map(s=>s.stage),elapsed,metrics:score(r,calls),pending:r.pending,approved:r.approved,
      findings:r.findings,questions:calls.filter(s=>s.tools.includes('cete_ask_user')).length }
  })
  const metrics = Object.fromEntries(Object.keys(samples[0].metrics).map(k=>[k,fraction(samples.flatMap(s=>s.metrics[k]))]))
  const stages = {}
  for (const s of streams) {
    const bucket = stages[s.stage] ??= { calls:0,tokens:0,ms:0 }
    bucket.calls++
    bucket.tokens += s.usage.totalTokens
    bucket.ms += s.ms
  }
  if (arm==='A') assert.ok(streams.every(s=>!s.memory))
  if ('AB'.includes(arm)) assert.ok(!stages.semantic&&!stages.extract)
  if ('ABC'.includes(arm)) assert.ok(!stages.judge)
  if ('ABCD'.includes(arm)) assert.ok(!stages.organize)
  const timing = { firstTextMs:median(samples.flatMap(s=>s.firstText)),
    ...Object.fromEntries(Object.keys(samples[0].elapsed).map(k=>[k,median(samples.map(s=>s.elapsed[k]))])) }
  const workload = { questions:sum(samples.map(s=>s.questions)), approvals:samples.filter(s=>s.approved).length,
    pending:sum(samples.map(s=>s.pending)), findings:samples.flatMap(s=>s.findings) }
  return { arm,bundle,at,metrics,timing,workload,stages,calls:streams.length,
    tokens:sum(streams.map(s=>s.usage.totalTokens)),samples }
}

const runs = process.argv.slice(2).sort().map(compare)
for(const r of runs) console.log(r.arm,r.calls,r.tokens,JSON.stringify(r.metrics),JSON.stringify(r.workload),
  r.timing.firstTextMs,Object.entries(r.stages).map(([k,v])=>k+'='+v.calls).join(' '))
const final = hash(readFileSync(local('../../../lib/index.js')))
assert.ok(['ABCDE','ABCDEF'].includes(runs.map(r=>r.arm).join('')))
for (const run of runs) if (run.arm === 'F') assert.equal(run.bundle, final)
const sources = Object.fromEntries(['workload','score','prepare'].map(n=>[n,hash(readFileSync(local(n+'.mjs'),'utf8').replaceAll('\r\n','\n'))]))
const summary={ final,sources,calls:sum(runs.map(r=>r.calls)),tokens:sum(runs.map(r=>r.tokens)) }
console.log(summary)
writeFileSync(local('results.json'),JSON.stringify({summary,runs},null,2)+'\n')
