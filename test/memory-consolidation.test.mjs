import assert from 'node:assert/strict'
import test from 'node:test'
import { CeteMemoryService } from '../packages/core/src/memory/service.ts'
import { buildTurnContext } from '../packages/core/src/context/builder.ts'
import { recallMemories, searchMemories } from '../packages/core/src/memory/recall/retrieval.ts'
import { CeteRuntime, CeteStore } from '../packages/core/src/host.ts'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

const room = { scope: 'room', scopeId: 'studio', sourceConversationId: 'studio', lessonKind: 'correction' }
const role = { scope: 'bot', scopeId: 'artist', sourceConversationId: 'studio', lessonKind: 'rework', lessonTaskId: 'task-a' }
const summary = 'Joint rule for canvas printing'
const first = 'For canvas choose matte.\n例外「rain」：cover'
const second = 'Use matte canvas.\n例外「sun」：shade'
const setup = (t, dir = testTempDir(t, 'cete-abstract-')) => trackDisposable(t, new CeteMemoryService(dir))
function pair(db, options = room) {
  return [first, second].map((content, i) => db.create({ ...options, content, sourceMessageId: 'post-' + i }))
}
const lookup = { roomId: 'studio', botId: 'artist', queryText: 'canvas' }
function context(db, changes) {
  return buildTurnContext({ speaker: { id: 'artist' }, room: { id: 'studio' }, baseSystemPrompt: '', allSkills: [],
    userText: 'canvas', memoryService: db, ...changes })
}

test('Independent duplicate originals share one slot. Exact search, quantities and scope boundaries survive', t => {
  const db = setup(t)
  const add = (content, extra = {}) => db.create({ ...room, content, ...extra })
  const a = add('canvas stock 20')
  add(a.content)
  add(a.content, { pinned: true })
  add('canvas stock 21')
  add('canvas stock 21', { ...role })
  const result = recallMemories(db, lookup)
  assert.equal(result.items.length, 3)
  assert.equal(searchMemories(db, lookup).length, 5)
  assert.equal(db.list().length, 5)
  const change = add('canvas stock 30', { status: 'pending', suggestedAction: 'update', previousContent: a.content, targetMemoryId: a.id })
  assert.doesNotMatch(context(db).systemPrompt, /20|30/)
  db.confirmPending(change.id, { action: 'dismiss' })
  assert.match(context(db).systemPrompt, /20/)
})

test('Flooding the FTS candidate pool cannot monopolize all slots with exact copies', t => {
  const db = setup(t)
  for (let i = 0; i < 205; i++) db.create({ ...room, importance: 5, content: 'canvas has shipped' })
  db.create({ ...room, importance: 2, content: 'canvas return address' })
  assert.equal(recallMemories(db, lookup).items.length, 2)
})

test('A hidden room cannot reorder a capped shortlist, including when topics compete', t => {
  const db = setup(t)
  const add = (scopeId, topic, n) => {
    for (let i = 0; i < n; i++) db.create({ scope: 'room', scopeId, content: topic + ' note ' + (100 + i) })
  }
  const scope = { roomId: 'studio', botId: 'artist', includeBotMemory: false }
  const shortlist = () => db.scoped.matches(scope, {
    shortTerms: [], longTerms: ['porcelain', 'packaging'],
  }, 4).records.map(m => m.id)
  add('studio', 'porcelain', 6)
  add('studio', 'packaging', 6)
  const initial = shortlist()
  assert.equal(initial.length, 4)
  for (const term of ['packaging', 'porcelain']) {
    add('elsewhere', term, 18)
    assert.deepEqual(shortlist(), initial)
    db.archiveByScope('room', 'elsewhere')
    assert.deepEqual(shortlist(), initial)
  }
  const both = db.create({ scope: 'room', scopeId: 'studio', content: 'porcelain packaging' })
  add('studio', 'packaging', 10)
  assert.equal(shortlist()[0], both.id)
})

test('Rare query terms distinguish otherwise tied records without borrowing statistics from other rooms', t => {
  const db = setup(t)
  const specific = db.create({ ...room, content: 'canvas dispatch clearance copper' })
  for (let i = 0; i < 20; i++) db.create({ ...room, content: 'canvas dispatch clearance sample ' + i })
  for (let i = 0; i < 30; i++) db.create({ ...room, scopeId: 'remote', sourceConversationId: 'remote', content: 'copper ' + i })
  const result = recallMemories(db, { ...lookup, queryText: 'canvas dispatch clearance copper', maxRegular: 1 })
  assert.equal(result.memories[0].id, specific.id)
})

test('Marginal relevance promotes independent evidence while retaining the best match and semantic order', t => {
  const db = setup(t)
  const add = (content, importance) => db.create({ ...room, content, importance })
  const docs = Array.from({ length: 16 }, (_, n) => add('canvas colour samples packed for dispatch #' + n, 5))
  const old = add('canvas warranty 180 days', 3)
  const ranked = recallMemories(db, { ...lookup, maxRegular: 2 }).items
  assert.equal(ranked[1].record.id, old.id)
  const semanticMatches = new Map(docs.slice(0, 2).map((m, rank) => [m.id, { content: m.content, rank }]))
  assert.deepEqual(recallMemories(db, { ...lookup, maxRegular: 2, semanticMatches }).memories.map(m => m.id), [...semanticMatches.keys()])
})

test('A confirmed rule preserves every source and exception after restart, without attributing review support or renewing idle sources', t => {
  const dir = testTempDir(t, 'cete-lineage-')
  const left = setup(t, dir)
  const original = pair(left, { ...role, idleDays: 3 })
  const group = left.consolidations.save(original, summary)
  left.dispose()
  const db = setup(t, dir)
  const result = context(db)
  assert.match(result.systemPrompt, /Joint rule[\s\S]*rain → cover[\s\S]*sun → shade/)
  assert.equal(result.trace.loadedMemories.length, 1)
  assert.deepEqual(result.trace.loadedMemories[0].sourceIds, original.map(m => m.id))
  assert.deepEqual(result.lessonRefs, [])
  for (const m of original) {
    const record = db.get(m.id)
    for (const key of ['sourceMessageId','sourceConversationId','lessonTaskId','lastUsedAtMs','expiresAtMs','content'])
      assert.equal(record[key], m[key])
  }
  assert.equal(searchMemories(db, lookup).length, 2)
  assert.equal(recallMemories(db, { ...lookup, originalsOnly: true }).items.length, 2)
  assert.deepEqual(context(db, { memoryTokenBudget: 32 }).trace.loadedMemories, [])
  assert.deepEqual(db.consolidations.visible(original.slice(1)), [])
  for (const change of [{ room: undefined }, { room: { id: 'studio', useRoleMemory: false } },
    { room: { id: 'other' } }, { speaker: { id: 'peer' } }]) assert.deepEqual(context(db, change).trace.loadedMemories, [])
  db.consolidations.release(group.id)
  assert.equal(context(db).lessonRefs.length, 2)
})

test('Groups enforce source versions, no overlap across connections and invalidation on changes or deletion', t => {
  const dir = testTempDir(t, 'cete-versions-')
  const a = setup(t, dir), b = setup(t, dir)
  const records = pair(a)
  const [first] = records
  a.consolidations.save(records, summary)
  assert.throws(() => b.consolidations.save(records, summary))
  const change = a.create({ ...room, content: 'canvas replacement', status: 'pending', suggestedAction: 'update',
    targetMemoryId: first.id, previousContent: first.content })
  assert.doesNotMatch(context(b).systemPrompt, /Joint rule|cover/)
  a.confirmPending(change.id, { action: 'dismiss' })
  assert.match(context(b).systemPrompt, /Joint rule/)
  const edited = b.update(first.id, { content: 'canvas replacement' })
  assert.throws(() => a.consolidations.save(records, summary))
  assert.doesNotMatch(context(a).systemPrompt, /Joint rule|cover/)
  assert.equal(a.history(first.id)[0].content, first.content)
  a.consolidations.save([edited, records[1]], summary)
  b.archive(edited.id)
  b.restore(edited.id)
  assert.doesNotMatch(context(a).systemPrompt, /Joint rule/)
  a.consolidations.save([a.get(first.id), records[1]], summary)
  b.remove(first.id)
  assert.doesNotMatch(context(a).systemPrompt, /Joint rule/)
  a.consolidations.save([records[1], a.create({ ...room, content: 'canvas extra' })], summary)
})

test('Expired sources suppress the rule and surviving sources can be regrouped', t => {
  const db = setup(t)
  const [a, b] = pair(db)
  const deadline = Date.now() + 60000
  const old = db.update(a.id, { expiresAtMs: deadline })
  db.consolidations.save([old, b], summary)
  t.mock.method(Date, 'now', () => deadline)
  assert.doesNotMatch(context(db).systemPrompt, /Joint rule|cover/)
  assert.throws(() => db.consolidations.save([old, b], summary))
  db.consolidations.save([b, db.create({ ...room, content: 'canvas samples' })], summary)
})

test('Reject mixed visibility, invalid drafts, secrets, conflicting exceptions, stale and repeated references', t => {
  const db = setup(t)
  const refs = pair(db)
  const bad = (...args) => assert.throws(() => db.consolidations.save(...args))
  for (const other of [{ ...room, scopeId: 'remote', sourceConversationId: 'remote' }, role,
    { scope: 'user' }, { ...room, pinned: true }, { ...room, status: 'pending' },
    { ...room, content: 'canvas\n例外「rain」：uncover' }, { ...room, content: 'token: sk-abcdefghij1234567890' }]) {
    bad([refs[0], db.create({ content: 'canvas', ...other })], summary)
  }
  bad([refs[0],refs[0]], summary)
  bad(refs, 'a\nb')
  bad(refs, ' ')
  const dm = pair(db, { scope: 'bot', scopeId: 'artist', dmOnly: true })
  bad([dm[0], pair(db, role)[0]], summary)
  db.consolidations.save(dm, summary)
  assert.match(context(db, { room: undefined }).systemPrompt, /Joint rule/)
  assert.doesNotMatch(context(db).systemPrompt, /Joint rule/)
})

test('Model-off mode rejects a draft without sending any input or creating a rule', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-draft-'), { seedDefaults: false })
  const runtime = trackDisposable(t, new CeteRuntime({}, store, { backgroundModelMode: 'off' }))
  const refs = pair(runtime.memory)
  await assert.rejects(runtime.draftConsolidation(refs), /后台模型/)
  assert.deepEqual(runtime.memory.consolidations.visible(refs), [])
})

test('Draft generation validates sources both before and after asynchronous model work', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-draft-'), { seedDefaults: false })
  const runtime = trackDisposable(t, new CeteRuntime({}, store, {}))
  const bot = store.saveBot({ kind: 'bot', name: 'editor' })
  const peer = store.saveBot({ kind: 'bot', name: 'peer' })
  const group = store.saveBot({ kind: 'room', name: 'team', memberIds: [bot.id, peer.id] })
  const refs = pair(runtime.memory, { ...role, scopeId: bot.id, sourceConversationId: group.id })
  for (const raw of ['{"summary":""}', 'not json', '{"summary":"token: sk-abcdefghij1234567890"}']) {
    runtime.maintenance.runMemoryModel = async () => raw
    await assert.rejects(runtime.draftConsolidation(refs), /共同做法/)
  }
  let calls = 0
  runtime.maintenance.runMemoryModel = async (_room, _bot, _system, prompt) => {
    assert.deepEqual(JSON.parse(prompt), [first, second])
    calls++
    store.saveBot({ ...group, useRoleMemory: false })
    return JSON.stringify({ summary })
  }
  await assert.rejects(runtime.draftConsolidation(refs), /作用域/)
  await assert.rejects(runtime.draftConsolidation(refs), /作用域/)
  assert.equal(calls, 1)
})
