import test from 'node:test'
import assert from 'node:assert/strict'
import { CeteMemoryService } from '../packages/core/src/memory/service.ts'
import { CeteRuntime, CeteStore } from '../packages/core/src/host.ts'
import { buildTurnContext } from '../packages/core/src/context/builder.ts'
import { recallMemories } from '../packages/core/src/memory/recall/retrieval.ts'
import { judgeObservations, selectForTurn } from '../packages/core/src/memory/recall/judgment.ts'
import { registerAgentExperienceTools } from '../packages/core/src/agent-tools.ts'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

const speaker = { id: 'lee' }
const room = { id: 'stage', memberIds: [speaker.id] }
const query = { botId: speaker.id, roomId: room.id, queryText: 'orchestra', holdPendingChanges: true }
function fixture(t) {
  const db = trackDisposable(t, new CeteMemoryService(testTempDir(t, 'cete-judgment-')))
  const add = (content, extra) => db.create({ scope: 'room', scopeId: room.id, content, type: 'fact', ...extra })
  const context = extra => buildTurnContext({ speaker, room, memoryService: db, baseSystemPrompt: '', allSkills: [],
    userText: query.queryText, ...extra })
  const items = () => recallMemories(db, query).items
  return { db, add, context, items }
}

test('Review evidence and conditions take precedence over popularity and pinning', t => {
  const { add, context } = fixture(t)
  const fact = add('orchestra opening at 9', { pinned: true, importance: 5 })
  const decision = add('orchestra plays in pairs', { type: 'decision' })
  const rule = add('orchestra pair\n例外「solo」：one', { lessonKind: 'correction', sourceConversationId: room.id, type: 'constraint' })
  const result = context()
  const uses = new Map(result.trace.loadedMemories.map(m => [m.id, m.use]))
  assert.deepEqual(uses.get(fact.id), { action:'verify', reason:'observation' })
  assert.equal(uses.get(decision.id).action, 'use')
  assert.equal(uses.get(rule.id).reason, 'condition')
  assert.match(result.systemPrompt, /solo.*one/)
  const projection = { record: decision, content: decision.content, sourceIds: ['a','b'] }
  for (const supported of [false,true]) {
    const check = item => selectForTurn([{ ...item, supported }]).selected[0].use
    assert.equal(check(projection).action, supported ? 'use' : 'verify')
    assert.equal(check({ ...projection, conditional:true }).action, 'verify')
    assert.equal(check({ ...projection, truncated:true }).action, 'verify')
  }
})

test('Missing live evidence is withheld from prompts, previews, renewal, evidence, and both agent read tools', async t => {
  const { db, add, context, items } = fixture(t)
  const first = add('orchestra line-up X23', { pinned:true, idleDays:2 })
  const copy = add(first.content)
  const judgments = await judgeObservations(items(), query, async () => '["current"]')
  for (const [clarification, independentReview, action] of [
    ['chat',false,'ask'], ['tool',false,'ask'], ['readonly',false,'verify'], ['tool',true,'verify'],
  ]) {
    const result = context({ judgments, clarification, independentReview })
    assert.deepEqual(result.trace.memoryGap, { reason:'current', action })
    assert.deepEqual(result.trace.loadedMemories, [])
    assert.doesNotMatch(JSON.stringify([result.systemPrompt, result.trace]), /X23/)
    assert.equal(result.systemPrompt.includes('cete_ask_user'), clarification === 'tool' && !independentReview)
    assert.deepEqual(result.lessonRefs, [])
    assert.deepEqual(result.consolidationIds, [])
  }
  const tools = new Map()
  let current = room
  registerAgentExperienceTools({ tools:{ register(tool) { tools.set(tool.name, tool) } }, bot:speaker, room,
    excludedMemoryKeys:context({ judgments }).excludedMemoryKeys, currentRoom:() => current,
    allSkills:[], deniedTools:new Set(), memoryService:db, memoryWritePolicy:'manual', conversationId:room.id })
  add('orchestra role', { scope:'bot', scopeId:speaker.id })
  assert.ok(!tools.has('cete_memory_save'))
  for (const name of ['cete_memory_search','cete_memory_list']) {
    const read = async () => (await tools.get(name).execute({ query:'orchestra' })).summary
    current = { ...room, useRoleMemory:false }
    assert.doesNotMatch(await read(), /X23|role/)
    current = { ...room, memberIds:[] }
    await assert.rejects(read(), /no longer available/)
  }
  for (const m of [first,copy]) assert.equal(db.get(m.id).lastUsedAtMs, undefined)
})

test('Judgments do not transfer to edited, held, expired or out-of-scope records', async t => {
  const { db, add, items, context } = fixture(t)
  const old = add('orchestra formed in 1919')
  for (const reason of ['historical','durable','ignore']) {
    const judgments = await judgeObservations(items(), query, async () => JSON.stringify([reason]))
    assert.equal(context({ judgments }).trace.loadedMemories[0]?.use.reason, reason === 'ignore' ? undefined : reason)
    assert.deepEqual(context({ judgments, room:{ id:'another' } }).trace.loadedMemories, [])
  }
  const judgments = await judgeObservations(items(), query, async () => '["durable"]')
  db.update(old.id, { content:'orchestra formed in 1937' })
  assert.equal(context({ judgments }).trace.loadedMemories[0].use.action, 'verify')
  const revised = db.get(old.id)
  add('orchestra formed in 1849', { status:'pending', targetMemoryId:old.id, suggestedAction:'update', previousContent:revised.content })
  assert.deepEqual(context({ judgments }).trace.memoryGap, { action:'ask', reason:'conflict' })
  assert.doesNotMatch(context({ judgments }).systemPrompt, /1937|1849/)
  db.update(old.id, { expiresAtMs: Date.now() - 1 })
  assert.deepEqual(context({ judgments }).trace.loadedMemories, [])
})

test('Untrusted data and malformed classifications never become instructions or unearned endorsements', async t => {
  const { add, items, context } = fixture(t)
  const secret = 'token: sk-abcdef1234567890abcdef'
  add('orchestra ' + secret, { pinned:true })
  add('orchestra plans', { type:'summary' })
  const fail = () => assert.fail('unexpected model call')
  assert.equal(await judgeObservations(items(), { ...query, additionalQueries:[secret] }, fail), undefined)
  for (const output of ['["durable"]','["invented"]','["ignore","current"]','[]']) {
    const judgments = await judgeObservations(items(), query, async input => {
      assert.doesNotMatch(input, /sk-abcdef/)
      assert.equal(JSON.parse(input).records.length, 1)
      return output
    })
    const result = context({ judgments })
    assert.ok(result.trace.loadedMemories.every(m => m.use.action === 'verify'))
    assert.doesNotMatch(result.systemPrompt, /invented/)
  }
})

for (const mode of ['disable-role','invalid','background-off','semantic-off','error','success']) {
  test('Runtime checks the audience again after memory judgment: ' + mode, async t => {
    const store = new CeteStore(testTempDir(t, 'cete-audience-'), { seedDefaults:false })
    const bot = store.saveBot({ name:'Mia', kind:'bot', mode:'chat' })
    const channel = store.saveBot({ name:'Workshop', kind:'room', memberIds:[bot.id] })
    const inputs = []
    const llm = {
      listProviders: () => [{ id:'local', models:[{ id:'fixture', name:'fixture' }], available:true }],
      async *stream(request) {
        const judge = request.system.includes('[Memory judgment]')
        if (judge) {
          inputs.push(JSON.stringify(request.messages))
          if (mode === 'disable-role') store.saveBot({ ...channel, useRoleMemory:false })
          if (mode === 'error') throw Error('offline')
        }
        yield { type:'text-delta', text: judge ? (mode === 'invalid' ? 'invalid' : '["current"]') : 'done' }
        yield { type:'finish', reason:{ kind:'stop' } }
      },
    }
    const rt = trackDisposable(t, new CeteRuntime({ get:key => key === 'llm' ? llm : undefined }, store, {
      defaultProvider:'local', defaultModel:'fixture', memoryWritePolicy:'manual',
      semanticRecall: mode !== 'semantic-off', backgroundModelMode: mode === 'background-off' ? 'off' : 'follow_bot',
    }))
    const base = { scope:'bot', scopeId:bot.id, pinned:true, type:'fact' }
    rt.memory.create({ ...base, content:'orchestra today' })
    rt.memory.create({ ...base, content:'orchestra PRIVATE', dmOnly:true })
    rt.memory.create({ ...base, content:'orchestra REMOTE', scope:'room', scopeId:'elsewhere' })
    const { replies } = await rt.ask({ botIdOrName:channel.id, text:'@Mia orchestra' })
    assert.equal(replies[0].status,'done')
    assert.equal(inputs.length, mode.endsWith('-off') ? 0 : 1)
    assert.doesNotMatch(inputs.join(''), /PRIVATE|REMOTE/)
    const trace = replies[0].contextTrace
    if (mode === 'disable-role') assert.equal(trace, undefined)
    else if (mode === 'success') assert.equal(trace.memoryGap.reason, 'current')
    else assert.equal(trace.loadedMemories[0].use.reason, 'observation')
  })
}

test('Inspection checks the originals before an unverified projection can influence another decision', t => {
  const { db, add, context } = fixture(t)
  const originals = ['orchestra returns to Logan Hall', 'Logan Hall is the orchestra venue'].map((content, index) =>
    add(content, { type:'decision', sourceConversationId: room.id, sourceMessageId:'msg-' + index }))
  db.consolidations.save(originals, 'orchestra venue is Grove Hall')
  assert.match(context().systemPrompt, /Grove Hall/)
  const check = context({ inspectOnly:true })
  assert.match(check.systemPrompt, /Logan Hall/)
  assert.doesNotMatch(check.systemPrompt, /Grove Hall/)
  assert.deepEqual(check.consolidationIds, [])
})
