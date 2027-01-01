import test from 'node:test'
import assert from 'node:assert/strict'
import {CodaCorpus} from '../packages/core/src/memory/coda/corpus.ts'
import {codaIntent} from '../packages/core/src/memory/coda/evidence.ts'
function index(...rows){
 const a=new CodaCorpus()
 rows.forEach((user,seq)=>a.add({seq,user,at:+new Date(2030,9,2,9,seq)}))
 return a
}
const read=(a,text,day=3,tail=[])=>a.decide({now:+new Date(2030,9,day,9),text,tail,dense:[0,1,2],bridge:[0,2],top:.97})
test('A high embedding match without event evidence cannot qualify a claim',()=>{
 const a=index('年度灯具编号注销通知已经签收。','部门季度采购合同编号 K6621。')
 assert.equal(read(a,'上回给我的生日礼物是什么？').visible.size,0)
 assert.equal(read(a,'我出门前还要准备什么？').promote,false)
})
test('Do not cite details solely because the field and its owner match',()=>{
 const a=index('我买的夕岚影展实付510元。','我付了水晶剧院的票价，实付750元。','更正，我买的夕岚影展实付310元。')
 const q='算一下，夕岚影展的票价最后实付多少？'
 assert.notEqual(codaIntent(q),'aggregate')
 assert.equal(codaIntent('算一下，几笔款一共多少？'),'aggregate')
 const chosen=read(a,q).visible
 assert.deepEqual([...chosen.keys()],[2])
 assert.match(chosen.get(2).user,/310/)
 assert.equal(read(a,'星河广场的票价最后实付多少？').visible.size,0)
})
test('Surface confirmed commitments on the due day across short-lived turns, then rewind',()=>{
 const a=index('我约好这个月7号去取药，记得提醒我。')
 const ask=(user,assistant='嗯')=>read(a,'早啊',7,[{user,assistant}]).cue
 assert.deepEqual(ask('喝点咖啡吧。'),[0])
 assert.deepEqual(ask('取药取消了。'),[])
 assert.deepEqual(ask('药已经取了。'),[])
 assert.deepEqual(ask('晚点再聊。','别忘了今天去取药。'),[])
 assert.deepEqual(ask('取药没有取消。'),[0])
 assert.deepEqual(read(a,'早啊',6).cue,[])
 assert.deepEqual(read(a,'早啊',8).cue,[])
})
test('Explicit lunar date and a separate Gregorian calendar do not share month numbers',()=>{
 const a=new CodaCorpus()
 a.add({seq:0,user:'农历腊月十二是爸爸的生日，要记得提醒我。',at:+new Date(2026,10,9)})
 assert.deepEqual(a.search({text:'早呀',now:+new Date(2027,0,19,10)}).cue,[0])
 assert.deepEqual(a.search({text:'早呀',now:+new Date(2026,11,12,10)}).cue,[])
})
test('A completed reminder for a different subject must not silence the current one',()=>{
 const a=index('明天约好去领西装。')
 assert.deepEqual(read(a,'早呀',3,[{user:'订报纸的事已经取消了。'}]).cue,[0])
})
