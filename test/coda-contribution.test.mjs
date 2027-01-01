import test from 'node:test'
import assert from 'node:assert/strict'
import {CodaCorpus} from '../packages/core/src/memory/coda/corpus.ts'
import {attest} from '../packages/core/src/memory/coda/contribution.ts'

const at=+new Date(2034,7,10,11)
function setup(...rows){
  const index=new CodaCorpus()
  rows.forEach((user,seq)=>index.add({user,seq,at:at+1000*seq}))
  return (text,extra={})=>index.decide({now:at+86400000,text,...extra})
}
test('A temporary focus defers a cue without consuming it',()=>{
  const read=setup('明天我要去取排练服，记得提醒我。')
  assert.deepEqual(read('我现在开车，回头再聊。').cue,[])
  assert.deepEqual(read('我想知道这个单词是什么意思？').cue,[])
  assert.deepEqual(read('刚到家，先喝水。').cue,[0])
  assert.deepEqual(read('今天有什么安排？',{delivered:new Set([0])}).cue,[])
})
test('A personal request is distinct from a third-party plan',()=>{
  const read=setup('我朋友说他明天要去银川开会。')
  assert.deepEqual(read('早安。').cue,[])
  assert.deepEqual(setup('记得提醒我明天陪朋友去银川开会。')('早安。').cue,[0])
})
test('A cue cannot grant access to adjacent sentences or quoted memories',()=>{
  const read=setup('明天我约好去拿照片。昨天修车花了八百元。')
  const x=read('早啊。')
  assert.equal(x.visible.get(0)?.user,'明天我约好去拿照片。')
  assert.deepEqual(x.trace.map(t=>t.use),['schedule'])
  assert.equal(setup('昨天说我明天约好去拿照片。')('早啊。').cue.length,0)
})
test('Source verification rejects tampered offsets, stale records, roles, and fabricated text',()=>{
  const user='明天我约好去拿照片。'
  const view=setup(user)('早上好').visible.get(0)
  const row={at,user,seq:0}
  assert.ok(attest(row,view,at))
  assert.ok(!attest(row,view,at-1))
  for(const edit of [{start:1},{role:'assistant'},{at:at+1},{private:true},{seq:3}]){
    assert.equal(attest(row,{...view,claims:[{...view.claims[0],...edit}]},at),false)
  }
  assert.ok(!attest(row,{...view,user:user+'我付了八百元。'},at))
})
test('A privacy restriction in the next sentence still covers the first',()=>{
  assert.equal(setup('树莓书店的取书编号是7723。记得保密。')('树莓书店的取书编号是多少？').visible.size,0)
})
test('Echoing an idle comment does not qualify as a new contribution',()=>{
  const read=setup('我昨晚在阳台上看星星。')
  assert.equal(read('我昨晚在阳台上看星星。',{dense:[0]}).trace.length,0)
})

