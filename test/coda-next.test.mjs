import test from 'node:test'
import assert from 'node:assert/strict'
import { CodaCorpus } from '../packages/core/src/memory/coda/corpus.ts'
import { codaIntent, reviewEvidence } from '../packages/core/src/memory/coda/evidence.ts'
import { resolveModelRoute } from '../packages/core/src/model-routing.ts'

const now = +new Date(2028,1,27,12)
const day = n=>+new Date(2028,1,27+n,10)
function history(...messages){
  const a=new CodaCorpus()
  messages.forEach((user,seq)=>a.add({seq,at:now+seq*60000,user}))
  return a
}
function due(a,n=1,text='最近有点闲，陪我聊聊吧') {
  return a.search({now:day(n),text}).cue
}
test('Time channel survives unrelated turns and leap day, closes and postpones one item',()=>{
  const a=history('明天约好去领花盆','明天约好去取相框','花盆改到后天','相框取消了','刚刚我把水喝完了')
  assert.deepEqual(due(a),[])
  assert.deepEqual(due(a,2),[0,2])
  assert.deepEqual(due(a,2,'今天只聊电影'),[])
  assert.deepEqual(due(a,3),[])
  assert.deepEqual(due(history('我答应月底交摄影集'),2),[0])
  assert.deepEqual(due(history('明天约好去见朋友','朋友见面取消了')),[])
  assert.deepEqual(due(history('明天要交摄影集','摄影集已经交了')),[])
})
test('Silence, opt-in, refusal, hypothetical commitments and restricted delivery',()=>{
  assert.deepEqual(due(history('明天要交摄影集','别再提醒我')),[])
  assert.deepEqual(due(history('明天要交摄影集','别再提醒我','恢复提醒')),[0])
  assert.deepEqual(due(history('如果明天要去见客户，就早点出发')),[])
  assert.deepEqual(due(history('后天要去领驾照','驾照没有取消'),2),[0])
  assert.deepEqual(due(history('明天要去领驾照','驾照改到后天'),1),[])
  const a=history('明天要去领驾照','驾照改到后天')
  assert.deepEqual(a.search({now:day(2),text:'你好',delivered:new Set([1])}).cue,[])
})
test('Independent dated followups keep previous quotes in order without future leakage',()=>{
  const a=history('明天必须送去修钢琴','改到后天','再听一首歌')
  assert.deepEqual(due(a),[])
  assert.deepEqual(due(a,2),[0,1])
  assert.throws(()=>a.search({text:'钢琴',now:now-100}))
  assert.deepEqual(due(history('今天已经买了面包','明天我要去取包裹')),[1])
})
test('Grouped evidence reaches beyond first matches, never uses missing dense documents',()=>{
  const a=history('桐木书桌木材花了三百元','桐木书桌运费八十元','照片还没发','桐木书桌喷漆花了二十元')
  const q='桐木书桌一共花了多少钱？'
  const x=a.search({now:day(1),text:q,dense:[2,3,5,200]})
  assert.equal(x.kind,'aggregate')
  assert.ok([0,1,3].every(i=>x.linked.includes(i)))
  assert.equal(x.rank.includes(200),false)
  assert.match(reviewEvidence(q,[0],x.linked,false),/may be incomplete/)
  assert.doesNotMatch(reviewEvidence(q,x.linked,x.linked,false),/may be incomplete/)
  assert.equal(reviewEvidence(q,[],x.linked,false),'')
  assert.equal(codaIntent('方案后来改成什么了'),'state')
})
test('CodaCorpus leaves model selection to the configured DSH chat model', async () => {
  const ctx = { get: k => k === 'llm' ? {
    listProviders: () => [{ id: 'demo', name: 'Demo' }],
    listModels: async () => ['flash','other'].map(id => ({ id, name:id, provider:'demo' })),
  } : undefined }
  const bot = { modelConfig: { source:'dsh', provider:'demo' } }
  const settings = { defaultModel:'flash' }
  for (const text of ['晚上好','上周一共花了多少钱','方案后来改成什么了']) {
    history('明天要去看展').search({text, now:day(1)})
    assert.equal((await resolveModelRoute(ctx,bot,settings)).model,'flash')
  }
})
