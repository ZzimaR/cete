import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { CeteRuntime, CeteStore } from '../packages/core/src/host.ts'
import { CeteMemoryService } from '../packages/core/src/memory/service.ts'
import { requestKey } from '../packages/core/src/memory/learning/feedback.ts'
import { JudgmentCache, judgeObservations, selectForTurn } from '../packages/core/src/memory/recall/judgment.ts'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

const scope = { roomId:'theatre', botId:'editor', includeBotMemory:true, queryText:'orchestra' }
const key = requestKey(scope,true)
const options = { scope:'room', scopeId:scope.roomId, type:'fact', content:'orchestra Larchwood' }
const reference = m => ({ id:m.id, updatedAtMs:m.updatedAtMs, key })
function fixture(t,dir = testTempDir(t,'feedback-')) {
  return trackDisposable(t,new CeteMemoryService(dir))
}

test('Feedback survives restart, expires, resets per version, and never travels between audiences', t => {
  const dir = testTempDir(t,'feedback-history-')
  const db = fixture(t,dir)
  const m = db.create(options)
  const ref = reference(m)
  assert.equal(db.feedback.record(ref,'elsewhere','quiet','stray'),false)
  for (const source of ['task1','task2']) assert.ok(db.feedback.record(ref,scope.roomId,'accepted',source,scope.botId,'reviewer-'+source))
  assert.ok(!db.feedback.record(ref,scope.roomId,'accepted','task1'))
  db.dispose()
  const reopened = fixture(t,dir)
  const feedback = reopened.feedback
  const read = (input = {}, task = true) => feedback.decisions([m],requestKey({ ...scope,...input },task))
  assert.equal(read().learned.get(m.id),'accepted')
  for (const changes of [{ botId:'other' }, { roomId:'another' }, { includeBotMemory:false },
    { inspectOnly:true }, { independentReview:true }, { additionalQueries:['new guidance'] }]) {
    assert.equal(read(changes).learned.size,0)
  }
  assert.equal(read({},false).learned.size,0)
  assert.ok(feedback.record(ref,scope.roomId,'misused','msg'))
  feedback.annotate([m])
  assert.deepEqual(m.judgmentCounts,{ accepted:2, misused:1 })
  assert.equal(read().learned.get(m.id),'conflict')
  assert.deepEqual(m.judgmentHealth,{ conflict:1 })
  assert.ok(read({ queryText:'ensemble' }).caution.has(m.id))
  assert.equal(read({ botId:'peer' }).caution.size,0)
  assert.equal(read({ roomId:'other' }).caution.size,0)
  const sql = new DatabaseSync(join(dir,'memory.sqlite'))
  try {
    const data = sql.prepare('SELECT * FROM judgment_feedback').all()
    assert.doesNotMatch(JSON.stringify(data),/orchestra|Larchwood/)
    sql.exec('UPDATE judgment_feedback SET at_ms=0')
    assert.equal(read().learned.size,0)
  } finally { sql.close() }
  for (let i = 0; i < 40; i++) feedback.record(ref,scope.roomId,'accepted','item-' + i)
  const fresh = reopened.get(m.id)
  feedback.annotate([fresh])
  assert.deepEqual(fresh.judgmentCounts,{ accepted:32 })
  feedback.reset(m.id,m.updatedAtMs-1)
  assert.equal(read().learned.size,0)
  assert.deepEqual(fresh.judgmentHealth,{ limited:1 })
  assert.ok(feedback.record(ref,scope.roomId,'quiet','check-reset'))
  feedback.reset(m.id,m.updatedAtMs-1)
  assert.equal(read().learned.size,1)
  feedback.reset(m.id,m.updatedAtMs)
  assert.equal(read().learned.size,0)
  feedback.record(ref,scope.roomId,'quiet','q')
  reopened.update(m.id,{ content:'changed' })
  assert.equal(read().learned.size,0)
  assert.ok(!feedback.record(ref,scope.roomId,'quiet','late'))
})

test('Global, portable, expired, pending, held and sensitive facts cannot gain local trust', t => {
  const db = fixture(t)
  for (const extra of [{ scope:'user',scopeId:undefined }, {scope:'bot'}, {type:'summary'},
    {status:'pending'}, {expiresAtMs:1}, {content:'token: sk-abcdef1234567890abcdef'}]) {
    const m = db.create({ ...options, ...extra })
    assert.ok(!db.feedback.record(reference(m),m.scopeId,'accepted','t'))
  }
  const privateFact = db.create({ ...options,scope:'bot',scopeId:'lee',dmOnly:true })
  assert.ok(db.feedback.record(reference(privateFact),'lee','misused','m'))
  assert.ok(!db.feedback.record(reference(privateFact),scope.roomId,'misused','m2'))
  const prior = db.create(options)
  db.create({ ...options,status:'pending',targetMemoryId:prior.id,suggestedAction:'update',
    previousContent:prior.content,content:'another place' })
  assert.ok(!db.feedback.record(reference(prior),scope.roomId,'accepted','t'))
})

test('Classification cache is bounded and rejects malformed labels, edits, changed context and stale timestamps', async t => {
  const db = fixture(t)
  const record = db.create(options)
  const cache = new JudgmentCache()
  const prior = { cache, key }
  let calls = 0
  const run = (r, extra, output = '["durable"]') => judgeObservations([{ record:r,content:r.content }],scope,
    async () => { calls++; return output },{ ...prior,...extra })
  await run(record,{},'not JSON')
  assert.equal((await run(record)).get(record.id).cached,false)
  assert.equal((await run(record)).get(record.id).cached,true)
  assert.equal(calls,2)
  await run(record,{ key:requestKey({ ...scope,botId:'peer' },true) })
  await run({ ...record,updatedAtMs:record.updatedAtMs+1 })
  assert.equal(calls,4)
  const cautious = await run(record,{ history:{ learned:new Map(), caution:new Set([record.id]) } })
  assert.equal(cautious.get(record.id).label,'verify')
  const corrected = await run(record,{ history:{ learned:new Map([[record.id,'returned']]), caution:new Set() } })
  assert.equal(selectForTurn([{ record,content:record.content }],corrected).selected.length,0)
  assert.equal(calls,5)
  for (let i=0;i<257;i++) cache.put('r'+i,['current'])
  assert.equal(cache.read('r0'),undefined)
  const clock = t.mock.method(Date,'now',() => 1000)
  cache.put('ttl',['current'])
  clock.mock.mockImplementation(() => 601001)
  assert.equal(cache.read('ttl'),undefined)
})

function runtime(t, policy = 'suggest') {
  const store = new CeteStore(testTempDir(t,'feedback-tasks-'),{ seedDefaults:false })
  const [actor,peer] = ['Kai','Mia'].map(name => store.saveBot({ name,kind:'bot',mode:'chat' }))
  const room = store.saveBot({ name:'Art',kind:'room',memberIds:[actor.id,peer.id] })
  const state = { label:'durable', verdict:'accept', calls:[], judges:[] }
  const llm = {
    listProviders: () => [{id:'mock',available:true,models:[{id:'m',name:'m'}]}],
    async *stream(req) {
      let text = 'Larchwood'
      if (req.system.includes('[Memory judgment]')) {
        state.judges.push(req)
        text = JSON.stringify([state.label])
      } else if (req.system.includes('[Independent read-only review]')) {
        text = JSON.stringify({ decision:state.verdict,evidence:'Larchwood independently checked' })
      } else if (req.system.includes('memory curator') || req.system.includes('[Memory organization]')) {
        text = '{}'
      } else {
        state.calls.push(req)
        if (req.system.includes('[New evidence needed]')) {
          text = 'unknown'
          if (req.tools?.some(tool => tool.name === 'cete_ask_user')) {
            yield { type:'block-end',index:0,block:{ type:'tool-call',id:'q',name:'cete_ask_user',
              arguments:JSON.stringify({ question:'Which venue?',options:[] }) } }
            yield { type:'finish',reason:{kind:'tool-calls'} }
            return
          }
        }
      }
      yield { type:'text-delta',index:0,text }
      yield { type:'finish',reason:{kind:'stop'} }
    },
  }
  const rt = trackDisposable(t,new CeteRuntime({ get:k => k === 'llm' ? llm : undefined },store,{
    defaultProvider:'mock',defaultModel:'m',memoryWritePolicy:policy,semanticRecall:true,
  }))
  const fact = rt.memory.create({ ...options,scopeId:room.id,pinned:true })
  const counts = () => {
    const m = rt.memory.get(fact.id)
    rt.memory.feedback.annotate([m])
    return m.judgmentCounts
  }
  async function settle(id) {
    for (let i=0;i<500;i++) {
      const task = rt.tasks.getTask(id)
      if (['paused','completed','failed'].includes(task.status) && !rt.isExtractingMemories(room.id)) return task
      await wait(10)
    }
    assert.fail('Task failed to settle')
  }
  const task = extra => settle(rt.dispatchAsyncTask({ conversationId:room.id,ownerIdOrName:actor.id,
    objective:'orchestra',reviewerId:peer.id,reviewReworks:0,...extra }).id)
  const chat = async (who = actor) => (await rt.ask({ botIdOrName:room.id,text:'@'+who.name+' orchestra' })).replies[0]
  return { rt,state,actor,room,peer,fact,counts,settle,task,chat }
}

test('Actual chat correction beats cached approval and remains local to the speaker', async t => {
  const { rt,state,peer,fact,chat,room } = runtime(t)
  const original = await chat()
  assert.equal((await chat()).contextTrace.judgmentSource,'cache')
  assert.throws(() => rt.reportMemoryMisuse(room.id,original.id,'unrelated'))
  rt.reportMemoryMisuse(room.id,original.id,fact.id)
  assert.throws(() => rt.reportMemoryMisuse(room.id,original.id,fact.id))
  const corrected = await chat()
  assert.equal(corrected.contextTrace.judgmentSource,'misused')
  assert.deepEqual(corrected.contextTrace.loadedMemories,[])
  assert.doesNotMatch(state.calls.at(-1).system,/Larchwood/)
  assert.equal((await chat(peer)).contextTrace.loadedMemories[0].id,fact.id)
})

test('Independent rejection supersedes accepted evidence and blocks reuse on the next task', async t => {
  const { state,task,counts } = runtime(t)
  assert.equal((await task()).status,'completed')
  assert.deepEqual(counts(),{ accepted:1 })
  state.verdict = 'return'
  assert.equal((await task()).status,'paused')
  assert.deepEqual(counts(),{ accepted:1,returned:1 })
  state.label = 'current'
  const next = await task()
  assert.ok(next.question?.memoryRef)
  assert.match(state.calls.at(-1).system,/Feedback disagrees/)
  assert.ok(!state.calls.at(-1).tools.some(t=>t.name==='cete_task_status'))
  assert.doesNotMatch(state.calls.at(-1).system,/Larchwood/)
})

test('A useful clarification is learned only after acceptance. Explicit opt-out never repeats the answer', async t => {
  const { rt,state,task,room,settle,counts,peer } = runtime(t)
  state.label = 'current'
  const first = await task()
  assert.ok(first.question?.memoryRef)
  rt.answerTask(first.id,room.id,first.question.id,'Larchwood')
  assert.equal((await settle(first.id)).status,'completed')
  assert.deepEqual(counts(),{needed:1})
  assert.equal(state.judges.length,1)
  const second = await task()
  assert.ok(second.question)
  assert.match(state.calls.at(-1).system,/Last time the same task/)
  assert.equal(rt.answerTask(second.id,room.id,second.question.id,'Larchwood',true),true)
  assert.throws(() => rt.answerTask(second.id,room.id,second.question.id,'late',true))
  await settle(second.id)
  const next = await task()
  assert.equal(next.question,undefined)
  assert.ok(!state.calls.at(-1).tools?.some(tool => tool.name === 'cete_ask_user'))
  assert.doesNotMatch(state.calls.at(-1).system,/Larchwood/)
  assert.ok((await task({ ownerIdOrName:peer.id,reviewerId:undefined })).question)
  assert.ok((await task({ objective:'orchestra new request' })).question)
})

test('Manual policy never persists judgments or accepts hidden feedback', async t => {
  const { rt,chat,task,counts,room,fact } = runtime(t,'manual')
  const reply = await chat()
  assert.ok(!reply.contextTrace.loadedMemories[0].judgmentRef)
  assert.throws(() => rt.reportMemoryMisuse(room.id,reply.id,fact.id))
  assert.equal((await task()).status,'completed')
  assert.equal(counts(),undefined)
})

test('Disputed role lessons are local to the author and origin, with caution only for different requests', t => {
  const db = fixture(t)
  const m = db.create({ ...options,scope:'bot',scopeId:scope.botId,type:'constraint',
    lessonKind:'rework',sourceConversationId:scope.roomId })
  const record = (conversation, actor) => db.feedback.record(reference(m),conversation,'returned','bad',actor)
  assert.ok(!record('elsewhere',scope.botId))
  assert.ok(!record(scope.roomId,'peer'))
  assert.ok(!record(scope.roomId))
  assert.ok(record(scope.roomId,scope.botId))
  const read = changes => db.feedback.decisions([m],requestKey({ ...scope,...changes },true))
  const select = (changes, r = m) => selectForTurn([{ record:r,content:r.content }],undefined,read(changes))
  assert.equal(select({}).selected.length,0)
  assert.equal(select({}).reason,'returned')
  for (const change of [{ queryText:'ensemble' },{ inspectOnly:true }]) {
    assert.equal(select(change).selected[0].use.reason,'disputed')
  }
  assert.equal(read({ independentReview:true }).caution.size,0)
  assert.equal(read({ botId:'peer' }).caution.size,0)
  assert.equal(select({}, { ...m,updatedAtMs:m.updatedAtMs+1 }).selected.length,1)
})

test('Unattributable reviews, task echoes and self-reviews cannot promote a memory', t => {
  const db = fixture(t)
  const m = db.create(options)
  const another = db.create({ ...options,content:'Larchwood concert hall' })
  const acceptance = { reviewer:{ id:'peer' },criteria:[],reworks:[],
    reviews:[{ outcome:'accepted',reason:'Verified venue Larchwood' }] }
  const task = { id:'task',ownerId:scope.botId,conversationId:scope.roomId,status:'completed',
    objective:'orchestra',result:'Larchwood',acceptance }
  const ref = reference(m)
  db.feedback.review(task,'',[ref,reference(another)])
  db.feedback.review(task,'Larchwood',[ref])
  db.feedback.review({ ...task,inspectOnly:true },'',[ref])
  db.feedback.review({ ...task,ownerId:'peer' },'',[ref])
  db.feedback.review({ ...task,acceptance:{ ...acceptance,reworks:['retry'] } },'',[ref])
  assert.equal(db.feedback.decisions([m,another],key).learned.size,0)
  db.feedback.review(task,'',[ref])
  assert.equal(db.feedback.decisions([m],key).learned.size,0)
  db.feedback.review({ ...task,id:'retry' },'',[ref])
  db.feedback.annotate([m])
  assert.deepEqual(m.judgmentCounts,{ accepted:1 })
  assert.deepEqual(m.judgmentHealth,{ limited:1 })
  db.feedback.review({ ...task,id:'independent',acceptance:{ ...acceptance,reviewer:{ id:'second' } } },'',[ref])
  assert.equal(db.feedback.decisions([m],key).learned.get(m.id),'accepted')
})

test('Skipping one clarification never silences a second gap or promotes the old value', async t => {
  const db = fixture(t)
  const records = [db.create(options), db.create({ ...options,content:'orchestra capacity' })]
  const items = records.map(record => ({ record,content:record.content }))
  const ref = reference(records[0])
  assert.ok(db.feedback.record(ref,scope.roomId,'quiet','opt-out'))
  const history = db.feedback.decisions(records,key)
  const prompts = []
  const judgments = await judgeObservations(items,scope,async prompt => {
    prompts.push(JSON.parse(prompt))
    return '["current"]'
  },{ key,history,cache:new JudgmentCache() })
  assert.deepEqual(prompts.map(p => p.records.map(m => m.content)),[['orchestra capacity']])
  const turn = selectForTurn(items,judgments,history)
  assert.ok(turn.needsCurrent)
  assert.equal(turn.reason,undefined)
  assert.equal(turn.single,undefined)
  assert.deepEqual(turn.selected,[])
})

test('A gap cannot be filled from unrelated task history, but explicit dependencies are still readable', async t => {
  const { state,task,rt,room } = runtime(t)
  const upstream = await task()
  state.verdict = 'return'
  const disputed = await task()
  const pending = await task()
  const context = { conversationId:room.id,parentTaskId:pending.id,taskReadIds:[upstream.id],freshEvidence:true }
  const status = id => rt.collaboration.queryTaskStatusSummary(id,context)
  assert.doesNotMatch(status(''),/Larchwood/)
  assert.doesNotMatch(status(disputed.id),/Larchwood/)
  assert.match(status(upstream.id),/Larchwood/)
  assert.ok(status(pending.id).includes(pending.id))
  assert.match(rt.collaboration.queryTaskStatusSummary(upstream.id,context,'result'),/Larchwood/)
  assert.doesNotMatch(rt.collaboration.queryTaskStatusSummary(upstream.id,{ ...context,reviewOnly:true,taskReadIds:[] }),/Larchwood/)
})

test('Rework sees its current review once, while a separate task learns from the rejection', async t => {
  const { state,task,counts } = runtime(t)
  state.verdict = 'return'
  const revision = await task({reviewReworks:1})
  assert.equal(revision.status,'paused')
  assert.deepEqual(revision.acceptance.reviews.map(r=>r.outcome),['returned','paused'])
  assert.equal(revision.question,undefined)
  assert.doesNotMatch(state.calls[1].system,/New evidence needed/)
  assert.deepEqual(counts(),{ returned:1 })
  const next = await task()
  assert.ok(next.question?.memoryRef)
  assert.match(state.calls.at(-1).system,/New evidence needed/)
})
