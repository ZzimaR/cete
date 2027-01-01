import test from 'node:test'
import assert from 'node:assert/strict'
import { CodaCorpus } from '../packages/core/src/memory/coda/corpus.ts'
import { CodaReader } from '../packages/core/src/memory/coda/reader.ts'
import { LocalRecall } from '../packages/core/src/memory/recall/hybrid.ts'
import { CeteMemoryService } from '../packages/core/src/memory/service.ts'
import { recallMemories } from '../packages/core/src/memory/recall/retrieval.ts'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

const at = new Date(2026, 9, 30, 8).getTime()
const day = offset => +new Date(2026, 9, 30+offset, 9)

test('Independent agendas survive topic changes, defer to explicit silence and do not cross dates', () => {
  const index = new CodaCorpus()
  index.add({seq:0,at,user:'明天上午十点约好去看展'})
  const read = (offset,extra) => index.search({now:day(offset),text:'早安',...extra}).cue
  assert.deepEqual(read(1),[0])
  assert.deepEqual(read(1,{text:'帮我解释一个技术问题？'}),[])
  assert.deepEqual(read(1,{delivered:new Set([0])}),[])
  assert.deepEqual(read(1,{quiet:true}),[])
  assert.deepEqual(read(2),[])
  index.add({seq:1,at:at+500,user:'看展改到后天'})
  assert.deepEqual(read(1),[])
  assert.deepEqual(read(2),[0,1])
  index.add({seq:2,at:at+1000,user:'看展取消了'})
  assert.deepEqual(read(2),[])
})

test('Reject invalid prefixes and secret sources. Assistant words cannot create a reminder', () => {
  const index = new CodaCorpus()
  assert.equal(index.add({seq:1,at,user:'sk-'+'x'.repeat(46)}),false)
  index.add({seq:2,at,user:'好的',assistant:'明天必须去开会'})
  assert.throws(()=>index.add({seq:1,at,user:'别的'}))
  assert.throws(()=>index.search({text:'开会',now:at-1}))
  const selection = index.search({text:'开会',now:day(1),dense:[1,2,999]})
  assert.deepEqual(selection.cue,[])
  assert.deepEqual(selection.rank,[2])
})

test('Independent semantic and lexical sources survive fusion, with local support', () => {
  const a = new CodaCorpus()
  for (const [seq,user] of ['星河预算是五百元','改成九百元','郊外可以野餐'].entries()) {
    a.add({seq,user,at:at+1000*seq})
  }
  const chosen=a.search({text:'星河预算',dense:[2],now:day(0)})
  assert.deepEqual(new Set(chosen.rank),new Set([0,1,2]))
  assert.ok(chosen.lexical.includes(0))
})

function setup(t) {
  const s=new CeteMemoryService(testTempDir(t,'coda-'))
  trackDisposable(t,s)
  const msgs=[]
  const audience={bot:'b',session:'s',history:()=>msgs,query:'星河预算',active:()=>true,signal:new AbortController().signal}
  function add(text,session='s') {
    const seq=msgs.length+1
    const id='src'+seq
    msgs.push({role:'user',status:'done',id,seq,text,timestampMs:Date.now()-10000+seq})
    s.agreements.record('bot','b',id,text,false,undefined,undefined,undefined,'fact',session)
    return s.sources.records('b',Date.now(),session).find(m=>m.sourceMessageId===id)
  }
  return {a:new CodaReader(),s,add,audience,msgs}
}

test('CodaCorpus recomputes authorized prefixes on edit, withdrawal, cancellation and session changes',async t=>{
  const {a,s,add,audience,msgs}=setup(t)
  const first=add('星河预算是五百元')
  add('星河另一个会话','other')
  a.observe(s,audience)
  const read=await a.prepare(s,audience)
  assert.deepEqual(read().evidence.map(x=>x.id),[first.id])
  const turn=opts=>recallMemories(s,{botId:'b',queryText:'无匹配',includeLocalAgreements:true,
    reminderHistory:audience.history,codaRead:read,...opts}).items
  assert.equal(turn({})[0].record.id,first.id)
  assert.equal(turn({roomId:'r'}).length,0)
  assert.equal(turn({tokenBudget:12}).length,0)
  msgs[0].text='已编辑'
  assert.equal(read(),undefined)
  assert.equal(await a.prepare(s,audience),undefined)
  msgs[0].text=first.content
  const readAgain=await a.prepare(s,audience)
  assert.ok(readAgain().evidence.length)
  s.archive(first.id)
  assert.equal(readAgain(),undefined)
  assert.equal(await a.prepare(s,audience),undefined)
  a.clear()
})

test('No CodaCorpus model path for English, revoked policy or an interrupted encoding',async t=>{
  const {a,s,add,audience}=setup(t)
  add('星河预算是五百元')
  let count=0
  const stop=new AbortController()
  const local=new LocalRecall(async()=>{count++;stop.abort();return Float32Array.from([1])})
  assert.equal(await a.prepare(s,{...audience,query:'What was the budget?'},local),undefined)
  assert.equal(await a.prepare(s,{...audience,active:()=>false},local),undefined)
  assert.equal(count,0)
  const read=await a.prepare(s,{...audience,signal:stop.signal},local)
  assert.equal(read?.(),undefined)
  local.dispose()
})

