import test from 'node:test'
import assert from 'node:assert/strict'
import {CodaCorpus} from '../packages/core/src/memory/coda/corpus.ts'
import {restrictHistory} from '../packages/core/src/memory/coda/decision.ts'

const at=new Date(2030,7,21,9).getTime()
function index(...rows) {
  const a=new CodaCorpus()
  rows.forEach((x,seq)=>a.add({seq,at:at+seq*60000,...(typeof x==='string'?{user:x}:x)}))
  return a
}
const read=(a,text,extra={})=>a.decide({text,now:at+8640000,...extra})

test('A superseded field can disappear without losing an independent claim',()=>{
  const row='我买的海岛套票实付320元。入场要走西门。'
  const a=index(row,'我买的海岛套票预算400元。','更正，我买的海岛套票实付230元。')
  const result=read(a,'我的海岛套票实付多少，走哪个门？')
  assert.equal(result.visible.get(0).user,'入场要走西门。')
  for(const c of result.visible.get(0).claims)assert.equal(row.slice(c.start,c.end),c.text)
  assert.match(result.visible.get(1).user,/预算400/)
  assert.match(result.visible.get(2).user,/230/)
  assert.equal(read(a,'最早海岛套票实付多少？').visible.get(0).user,row)
})
test('A tentative revision or a different owner cannot retire a confirmed payment',()=>{
  const a=index('我订的海岛套票实付320元。','更正，朋友订的海岛套票实付290元。','更正，我订的海岛套票实付可能是200元。')
  assert.match(read(a,'我订的海岛套票实付多少？').visible.get(0).user,/320/)
})
test('An assistant prediction is only quotable as the assistant’s own reply',()=>{
  const a=index({user:'山谷音乐节要出发了。',assistant:'我猜门票要三百。'})
  const r=read(a,'山谷音乐节我买了多少钱的票？')
  assert.ok(!r.visible.get(0)?.assistant)
  const direct=read(a,'你当时说山谷音乐节门票多少钱？')
  assert.match(direct.visible.get(0).assistant,/我猜/)
  assert.equal(direct.visible.get(0).claims.at(-1).role,'assistant')
})
test('Current task scope precedes dense hits, private facts, and due signals',()=>{
  const a=index('明天要去领快递','我的快递单号要保密。')
  for(const text of ['仅根据这条信息回复','帮我写一条发到群里的快递公告','不要翻历史记录，快递能改地址吗？']){
    assert.equal(restrictHistory(text),true)
    const r=read(a,text,{dense:[0,1],top:.99,now:at+86400000})
    assert.equal(r.visible.size,0)
    assert.equal(r.cue.length,0)
  }
})
test('Temporal and background retrieval stay distinct and repeatable',()=>{
  const a=index('明天要去领快递','上次在码头坐船观光。')
  const x=read(a,'楼下有人弹琴。',{now:at+86400000})
  assert.equal(x.mode,'due')
  assert.deepEqual(x.cue,[0])
  assert.ok(!x.visible.has(1))
  assert.equal(read(a,'楼下有人弹琴。').visible.size,0)
  assert.deepEqual(read(a,'楼下有人弹琴。',{now:at+86400000}),x)
})
