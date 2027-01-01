import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { CeteMemoryService } from '../packages/core/src/memory/service.ts'
import { requestKey } from '../packages/core/src/memory/learning/feedback.ts'
import { selectForTurn } from '../packages/core/src/memory/recall/judgment.ts'
import { SelectionCache } from '../packages/core/src/memory/recall/selection-cache.ts'
import { selectSemanticMatches } from '../packages/core/src/memory/recall/semantic.ts'
import { DAY_MS } from '../packages/core/src/memory/lifecycle.ts'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

const options = { roomId:'ark', botId:'fox',includeBotMemory:true,queryText:'venue' }
const key = requestKey(options,true)
function fixture(t,dir = testTempDir(t,'reliability-')) {
  const db = trackDisposable(t,new CeteMemoryService(dir))
  const m = db.create({ scope:'room',scopeId:'ark',type:'fact',content:'East wing foyer' })
  const ref = { id:m.id,updatedAtMs:m.updatedAtMs,key }
  const add = (signal,source,reviewer) => db.feedback.record(ref,'ark',signal,source,'fox',reviewer)
  const read = () => db.feedback.decisions([m],key)
  const health = () => {
    db.feedback.annotate([m])
    return m.judgmentHealth
  }
  return { db,m,ref,add,read,health }
}

test('Old event rows remain inspectable but cannot establish independent support after a schema upgrade', t => {
  const dir = testTempDir(t,'upgrade-feedback-')
  const raw = new DatabaseSync(join(dir,'memory.sqlite'))
  raw.exec(`CREATE TABLE judgment_feedback(memory_id TEXT,version INTEGER,request_key TEXT,
    signal TEXT,source_id TEXT,at_ms INTEGER,PRIMARY KEY(memory_id,source_id))`)
  raw.close()
  const { m,add,health,read } = fixture(t,dir)
  add('accepted','old1')
  add('accepted','old2')
  add('accepted','first','judge')
  assert.deepEqual(health(),{ limited:1 })
  assert.equal(read().learned.size,0)
  assert.ok(!add('accepted','another','judge'))
  assert.ok(add('accepted','new','another judge'))
  assert.equal(read().learned.get(m.id),'accepted')
  assert.deepEqual(health(),{ supported:1 })
})

test('Lone challenges decay to a warning. Two distinct returns remain scoped until expiry', t => {
  const { m,add,read } = fixture(t)
  const start = Date.now()
  const clock = t.mock.method(Date,'now',()=>start)
  add('returned','a','one')
  assert.equal(read().learned.get(m.id),'returned')
  clock.mock.mockImplementation(()=>start+DAY_MS)
  assert.ok(!add('returned','b','one'))
  assert.equal(read().learned.size,0)
  assert.ok(read().caution.has(m.id))
  add('returned','c','two')
  clock.mock.mockImplementation(()=>start+3*DAY_MS)
  assert.equal(read().learned.get(m.id),'returned')
  clock.mock.mockImplementation(()=>start+30*DAY_MS)
  assert.equal(read().learned.size,0)
  assert.ok(read().caution.has(m.id))
  clock.mock.mockImplementation(()=>start+31*DAY_MS)
  assert.equal(read().caution.size,0)
})

test('Disagreements never use majority, arrival order, a stale label or a truncated record as evidence', t => {
  for (const order of [['accepted','accepted','returned'],['returned','accepted','accepted']]) {
    const { db,m,add,read,health } = fixture(t)
    order.forEach((signal,i)=>add(signal,String(i),'reviewer-'+i))
    assert.deepEqual(health(),{ conflict:1 })
    assert.equal(read().learned.get(m.id),'conflict')
    const labels = new Map([[m.id,{ updated:m.updatedAtMs,content:m.content,label:'durable' }]])
    for (const truncated of [false,true]) {
      const turn = selectForTurn([{ record:m,content:m.content,truncated }],labels,read())
      assert.equal(turn.selected.length,0)
      assert.ok(turn.needsCurrent)
      assert.equal(turn.reason,'conflict')
    }
    for (const extra of [{ botId:'wolf' },{ roomId:'other' },{ independentReview:true },{ includeBotMemory:false }]) {
      const history = db.feedback.decisions([m],requestKey({ ...options,...extra },true))
      assert.equal(history.learned.size+history.caution.size,0)
    }
    assert.equal(db.feedback.decisions([m],requestKey(options,false)).caution.size,0)
    assert.equal(db.feedback.decisions([m],requestKey({ ...options,additionalQueries:['new'] },true)).learned.size,0)
    const resumed = selectForTurn([{ record:m,content:m.content }],labels,read(),[{id:m.id,updatedAtMs:m.updatedAtMs}])
    assert.equal(resumed.selected.length,0)
    assert.equal(resumed.needsCurrent,false)
  }
})

test('Undo is version and message specific and cannot revoke independent evidence', t => {
  const { db,m,ref,add,health,read } = fixture(t)
  add('accepted','a','r1')
  add('accepted','b','r2')
  add('misused','report')
  assert.deepEqual(health(),{ conflict:1 })
  assert.ok(!db.feedback.withdraw(ref,'a'))
  assert.ok(!db.feedback.withdraw({ ...ref,key:'other' },'report'))
  assert.ok(!db.feedback.withdraw({ ...ref,updatedAtMs:0 },'report'))
  assert.ok(db.feedback.withdraw(ref,'report'))
  assert.ok(!db.feedback.withdraw(ref,'report'))
  assert.deepEqual(health(),{ supported:1 })
  assert.equal(read().learned.get(m.id),'accepted')
  add('needed','clarification')
  assert.equal(read().learned.get(m.id),'conflict')
  add('quiet','preference')
  assert.equal(read().learned.get(m.id),'quiet')
  assert.deepEqual(health(),{ conflict:1 })
})

test('Rank reuse needs a fresh shortlist and identical audience, request, and mode',async t=>{
  const { db,m } = fixture(t)
  const cache = new SelectionCache()
  let calls = 0
  const rank = async (extra = {},output = '[0]',task = true) => {
    const scoped = { ...options,...extra }
    return selectSemanticMatches(db,scoped,async () => { calls++; return output },
      { cache,key:requestKey(scoped,task) })
  }
  await rank({},'{}')
  await rank({},'[2]')
  await rank({},'[]')
  assert.equal((await rank()).get(m.id).rank,0)
  assert.equal((await rank()).get(m.id).rank,0)
  assert.equal(calls,4)
  await rank({botId:'peer'})
  await rank({independentReview:true})
  await rank({inspectOnly:true})
  await rank({includeBotMemory:false})
  await rank({additionalQueries:['new']})
  await rank({},'[0]',false)
  assert.equal(calls,10)
  assert.equal(await rank({roomId:'other'}),undefined)
  db.update(m.id,{content:'Upper gallery'})
  assert.equal((await rank()).get(m.id).content,'Upper gallery')
  assert.equal(calls,11)
  db.update(m.id,{status:'archived'})
  assert.equal(await rank(),undefined)
})
