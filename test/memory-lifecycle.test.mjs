import test from 'node:test'
import assert from 'node:assert/strict'
import { CeteRuntime, CeteStore, CeteMemoryService, recallMemories, searchMemories, buildTurnContext } from '../lib/index.js'
import { selectSemanticMatches } from '../src/host/memory/semantic.ts'
import { memoryExcerpt } from '../src/host/memory/retrieval.ts'
import { estimateTokens } from '../src/host/context/budget.ts'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

const day = 86_400_000
const options = { botId: 'worker', roomId: 'garden', queryText: '搬入新家要在哪儿申报', holdPendingChanges: true }
const room = { scope: 'room', scopeId: 'garden' }
const bot = { scope: 'bot', scopeId: 'worker' }
const lesson = { ...bot, lessonKind: 'rework', sourceConversationId: 'garden' }
const setup = t => trackDisposable(t, new CeteMemoryService(testTempDir(t, 'cete-retention-')))
function suggest(db, target, content) {
  return db.create({ scope: target.scope, scopeId: target.scopeId, content, status: 'pending',
    suggestedAction: 'update', previousContent: target.content, targetMemoryId: target.id,
    lessonKind: target.lessonKind, sourceConversationId: target.sourceConversationId })
}

test('Only eligible snapshots enter semantic retrieval, usage accounting and context traces', async t => {
  const db = setup(t)
  const target = db.create({ ...lesson, content: '迁居地址登记前往北厅。' })
  for (const extra of [{ ...room, scopeId: 'elsewhere' }, { ...bot, dmOnly: true }, { ...bot, scopeId: 'else' },
    { ...lesson, sourceConversationId: 'outside' }, { status: 'pending' }, { status: 'archived' }, { expiresAtMs: 0 }]) {
    db.create({ ...room, content: 'private', ...extra })
  }
  db.create({ ...room, content: 'token: sk-abcdefghij1234567890' })
  suggest(db, db.create({ ...room, content: 'obsolete' }), 'proposed')
  const matches = await selectSemanticMatches(db, options, async raw => {
    assert.deepEqual(JSON.parse(raw).entries, [{ index: 0, text: target.content }])
    return '[0]'
  })
  assert.equal(db.get(target.id).lastUsedAtMs, undefined)
  const build = (useRoleMemory, id = 'garden') => buildTurnContext({
    speaker: { id: 'worker' }, room: { id, useRoleMemory }, baseSystemPrompt: '', allSkills: [],
    userText: options.queryText, memoryService: db, semanticMatches: matches,
  })
  assert.equal(build(false).trace.loadedMemories.length, 0)
  assert.equal(build(true, 'other').trace.loadedMemories.length, 0)
  assert.equal(build(true).trace.loadedMemories[0].semantic, true)
  assert.ok(db.get(target.id).lastUsedAtMs)
  assert.equal(searchMemories(db, options).length, 0)
})

for (const action of ['edit', 'archive', 'expire', 'pending', 'remove']) {
  test('A late selection cannot reintroduce a record after ' + action, async t => {
    const db = setup(t)
    const m = db.create({ ...room, content: '户籍迁入使用东楼大厅' })
    const semanticMatches = await selectSemanticMatches(db, options, async () => {
      if (action === 'edit') db.update(m.id, { content: '新址在南区' })
      if (action === 'archive') db.archive(m.id)
      if (action === 'expire') db.update(m.id, { expiresAtMs: 1 })
      if (action === 'pending') suggest(db, m, 'new')
      if (action === 'remove') db.remove(m.id)
      return '[0]'
    })
    assert.ok(semanticMatches)
    assert.deepEqual(recallMemories(db, { ...options, semanticMatches }).items, [])
  })
}

test('Semantic reranking can abstain, rejects forged indices and never sends a sensitive query', async t => {
  const db = setup(t)
  db.create({ ...room, content: '民宿申报流程' })
  assert.equal(recallMemories(db, options).items.length, 1)
  const semanticMatches = await selectSemanticMatches(db, options, async () => '[]')
  assert.equal(recallMemories(db, { ...options, semanticMatches }).items.length, 0)
  for (const result of ['[1]', '[-1]', '[0,0,0,0]', '["0"]', '{"answer":1}']) {
    assert.equal(await selectSemanticMatches(db, options, async () => result), undefined)
  }
  for (const queryText of ['password=abcdefgh123456', '民宿申报流程']) {
    await selectSemanticMatches(db, { ...options, queryText }, () => assert.fail('Should not call a model'))
  }
})

test('Only actual use renews the idle deadline, fixed expiry wins over pinning and cannot be revived by a late mark', t => {
  const db = setup(t)
  const now = 1750000000000
  t.mock.timers.enable({ apis: ['Date'], now })
  const idle = db.create({ ...room, content: '聚会安排', idleDays: 2 })
  const fixed = db.create({ ...room, content: '节日排班', expiresAtMs: now + day, pinned: true })
  assert.throws(() => db.create({ ...room, content: 'invalid', idleDays: -1 }))
  t.mock.timers.tick(day / 2)
  db.markUsed([idle.id, fixed.id])
  assert.equal(db.get(idle.id).expiresAtMs, now + 2.5 * day)
  assert.equal(db.get(fixed.id).expiresAtMs, now + day)
  t.mock.timers.tick(day * 2)
  db.markUsed([idle.id])
  assert.deepEqual(searchMemories(db, { ...options, queryText: '聚会安排' }), [])
  assert.deepEqual(recallMemories(db, options).items, [])
  assert.equal(db.counts().expired, 2)
  assert.equal(db.list({ availability: 'current' }).length, 0)
  assert.equal(db.hasSimilarPendingOrActive('room', room.scopeId, idle.content), false)
  db.update(idle.id, { idleDays: null, expiresAtMs: null })
  assert.equal(db.counts().active, 1)
  assert.equal(db.list({ availability: 'expired' })[0].id, fixed.id)
})

test('Only content changes create history, approval is atomic and deletion removes obsolete proposals', t => {
  const db = setup(t)
  const target = db.create({ ...lesson, content: 'bravo' })
  const p = suggest(db, target, 'charlie')
  db.confirmPending(p.id, { action: 'approve' })
  db.update(target.id, { pinned: true })
  assert.deepEqual(db.history(target.id).map(v => v.content), ['bravo'])
  assert.throws(() => db.update(target.id, { expectedUpdatedAtMs: target.updatedAtMs, content: 'stale' }))
  assert.deepEqual(searchMemories(db, { ...options, queryText: 'bravo' }), [])
  for (let i = 0; i < 7; i++) db.update(target.id, { content: 'record' + i })
  assert.deepEqual(db.history(target.id).map(v => v.content), ['record5','record4','record3','record2','record1'])
  const pending = suggest(db, db.get(target.id), 'replacement')
  db.remove(target.id)
  assert.throws(() => db.history(target.id))
  assert.equal(db.get(pending.id), undefined)
  assert.equal(db.confirmPending(pending.id, { action: 'approve' }).stale, true)
})

test('Changing visibility severs history and expired targets cannot be overwritten through approval', t => {
  const db = setup(t)
  const entry = db.create({ ...bot, dmOnly: true, content: 'confidential' })
  db.update(entry.id, { content: 'new' })
  db.update(entry.id, { dmOnly: false })
  assert.deepEqual(db.history(entry.id), [])
  const p = suggest(db, db.get(entry.id), 'other')
  db.update(entry.id, { expiresAtMs: 1 })
  assert.equal(db.confirmPending(p.id, { action: 'approve' }).stale, true)
})

test('Long memories retain both edges and matched text within the estimated budget', () => {
  const s = '起点' + '🍃'.repeat(900) + '薄荷' + '。'.repeat(1200) + '尾声'
  const clip = memoryExcerpt(s, ['薄荷'], 100)
  assert.ok(clip.isWellFormed())
  assert.match(clip, /^起点.*薄荷.*尾声$/)
  assert.ok(estimateTokens(clip) <= 100)
})

for (const mode of ['semantic-off', 'background-off', 'malformed', 'role-disabled', 'success']) {
  test('Live context assembly respects settings and failure isolation: ' + mode, async t => {
    const store = new CeteStore(testTempDir(t, 'cete-semantic-'), { seedDefaults: false })
    const speaker = store.saveBot({ name: 'Rin', kind: 'bot', mode: 'chat' })
    const channel = store.saveBot({ name: 'Hall', kind: 'room', memberIds: [speaker.id] })
    const calls = []
    const llm = {
      listProviders: () => [{ id: 'fixture', models: [{ id: 'model', name: 'model' }], available: true }],
      async *stream(request) {
        const ranking = request.system.includes('[Memory relevance]')
        calls.push(request)
        if (ranking && mode === 'role-disabled') store.saveBot({ ...channel, useRoleMemory: false })
        yield { type: 'text-delta', text: ranking ? (mode === 'malformed' ? 'invalid' : '[0]') : 'ok' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }
    const runtime = trackDisposable(t, new CeteRuntime({ get: k => k === 'llm' ? llm : undefined }, store, {
      defaultProvider: 'fixture', defaultModel: 'model', memoryWritePolicy: 'manual',
      semanticRecall: mode !== 'semantic-off', backgroundModelMode: mode === 'background-off' ? 'off' : 'follow_bot',
    }))
    runtime.memory.create({ scope: 'bot', scopeId: speaker.id, sourceConversationId: channel.id,
      lessonKind: 'rework', content: 'Deliveries arrive by courier' })
    const { replies } = await runtime.ask({ botIdOrName: channel.id, text: '@Rin How will supplies get here?' })
    assert.equal(replies[0].status, 'done')
    assert.equal(calls.length, mode.endsWith('-off') ? 1 : 2)
    assert.equal(calls.at(-1).system.includes('Deliveries arrive by courier'), mode === 'success')
  })
}
