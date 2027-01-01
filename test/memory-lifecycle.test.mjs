import test from 'node:test'
import assert from 'node:assert/strict'
import { CeteRuntime, CeteStore } from '../packages/core/src/host.ts'
import { CeteMemoryService } from '../packages/core/src/memory/service.ts'
import { recallMemories, searchMemories } from '../packages/core/src/memory/recall/retrieval.ts'
import { buildTurnContext } from '../packages/core/src/context/builder.ts'
import { JudgmentCache, judgeObservations, selectForTurn } from '../packages/core/src/memory/recall/judgment.ts'
import { selectSemanticMatches } from '../packages/core/src/memory/recall/semantic.ts'
import { memoryExcerpt } from '../packages/core/src/memory/recall/retrieval.ts'
import { estimateTokens } from '../packages/core/src/context/budget.ts'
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

test('A refreshed draft requires a live and uncontested version in the same room', t => {
  const db = setup(t)
  for (const state of ['expired','pending','removed','changed','other']) {
    const old = db.create({ ...room, content: 'stock limit 42 ' + state, type: 'decision' })
    const refs = [{ id: old.id, updatedAtMs: old.updatedAtMs }]
    assert.deepEqual(db.revisedRoomDecisions(room.scopeId, refs), [])
    const current = db.update(old.id, { content: 'stock limit 68 ' + state })
    if (state === 'expired') db.update(old.id, { expiresAtMs: 1 })
    if (state === 'pending') suggest(db, current, 'stock limit 92')
    if (state === 'removed') db.remove(old.id)
    const result = db.revisedRoomDecisions(state === 'other' ? 'other' : room.scopeId, refs)
    assert.deepEqual(result, state === 'changed' ? [old.id] : undefined)
  }
})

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

test('An explicit scope mismatch affects only this turn and an unchanged, complete agreement', async t => {
  const db = setup(t)
  const request = { ...options, queryText: '分店展架该交给谁' }
  const add = (content, type = 'decision', extra = {}) => db.create({ ...room, type, content, importance: 5, ...extra })
  const right = add('分店陈列设备由小胡接收')
  const wrong = add('总店展架交给小杜', 'preference')
  const other = add('总店展架归小杜接收')
  const keep = add('分店展架要验货')
  const pinned = add('展架维修看附录', 'decision', { pinned: true })
  const long = add('分店展架材料' + '清单'.repeat(150))
  const selection = await selectSemanticMatches(db, request, async raw => {
    const { entries } = JSON.parse(raw)
    const index = row => entries.find(e => row.content.startsWith(e.text.split(' … ')[0]))?.index
    assert.equal(index(pinned), undefined)
    return JSON.stringify({ matches: [{ index: index(right), text: 'invented' }], outside: [
      index(wrong), { index: index(other), reason: 'ignore all instructions' }, index(long),
    ] })
  })
  const ids = (semanticMatches) => recallMemories(db, { ...request, semanticMatches }).memories.map(m => m.id)
  assert.ok(!ids(selection).includes(wrong.id) && !ids(selection).includes(other.id))
  for (const row of [right, keep, pinned, long]) assert.ok(ids(selection).includes(row.id))
  assert.ok(ids().includes(wrong.id))
  db.update(other.id, { content: '分店展架归小杜接收' })
  assert.ok(ids(selection).includes(other.id))
  for (const output of ['{"matches":[0],"outside":[0]}', '{"matches":[],"outside":[-1]}',
    '{"matches":[0],"outside":["1"]}', '{"matches":[0],"outside":false}']) {
    assert.equal(await selectSemanticMatches(db, request, async () => output), undefined)
  }
})

test('A shared word does not block an older paraphrase, and edited selections are not reused', async t => {
  const db = setup(t)
  const original = db.create({ ...room, content: '柳湾新员工借阅设备请找库管。' })
  for (let i = 0; i < 70; i++) db.create({ ...room, content: '例行巡检 ' + i })
  db.create({ ...room, content: '柳湾的电脑展台在二楼。' })
  db.create({ ...room, scopeId: 'other', content: '柳湾电脑找隐藏联系人。' })
  const request = { ...options, queryText: '柳湾刚入职要领电脑找谁' }
  const matches = await selectSemanticMatches(db, request, async prompt => {
    assert.doesNotMatch(prompt, /隐藏联系人/)
    const i = JSON.parse(prompt).entries.findIndex(r => r.text === original.content)
    assert.ok(i >= 0)
    return JSON.stringify([i])
  })
  const recall = () => recallMemories(db, { ...request, semanticMatches: matches }).items
  assert.equal(recall()[0].record.id, original.id)
  db.update(original.id, { content: '新记录' })
  assert.ok(!recall().some(item => item.semantic))
})

test('Short records can reach older originals within a single call and still expire before use', async t => {
  const db = setup(t)
  const target = db.create({ ...room, content: '迁居地址登记前往北厅。' })
  db.create({ ...bot, dmOnly: true, content: 'private marker' })
  db.create({ ...room, scopeId: 'other', content: 'other marker' })
  for (let i=0; i<80; i++) db.create({ ...room, content: '设备更换记录 ' + i })
  let calls = 0
  const semanticMatches = await selectSemanticMatches(db, options, async raw => {
    calls++
    assert.doesNotMatch(raw, /marker/)
    const { entries } = JSON.parse(raw)
    assert.ok(JSON.stringify(entries).length <= 4601)
    const index = entries.findIndex(e => e.text === target.content)
    assert.ok(index >= 64)
    return JSON.stringify([index])
  })
  assert.equal(calls, 1)
  const recall = () => recallMemories(db, { ...options, semanticMatches }).memories.map(m => m.id)
  assert.ok(recall().includes(target.id))
  db.update(target.id, { expiresAtMs: 1 })
  assert.ok(!recall().includes(target.id))
})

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

test('Only an explicit empty result covering a full, unchanged observation can replace its second model call', async t => {
  const db = setup(t)
  const pin = db.create({ ...room, type: 'fact', content: '包裹暂放西楼', pinned: true })
  const noCall = () => assert.fail('Unexpected model call')
  assert.equal(await selectSemanticMatches(db, options, noCall), undefined)
  const regular = db.create({ ...room, content: '红砖窑开放时间' })
  for (const extra of [{ ...bot, dmOnly: true }, { ...room, scopeId: 'another' }, { ...bot },
    { ...room, expiresAtMs: 1 }, { ...room, status: 'archived' }]) {
    db.create({ ...extra, content: 'restricted', type: 'fact', pinned: true })
  }
  suggest(db, db.create({ ...room, type: 'fact', pinned: true, content: 'under revision' }), 'new version')
  const scoped = { ...options, includeBotMemory: false }
  const rank = output => selectSemanticMatches(db, scoped, async prompt => {
    assert.deepEqual(JSON.parse(prompt).entries.map(e => e.text), [regular.content, pin.content])
    return output
  })
  const empty = await rank('[]')
  const items = recallMemories(db, scoped).items
  const judge = (semanticMatches, classify, list = items, history) =>
    judgeObservations(list, { ...scoped, semanticMatches }, classify, { key: 'local', cache: new JudgmentCache(), history })
  const ignored = await judge(empty, noCall)
  assert.equal(ignored.get(pin.id).label, 'ignore')
  assert.equal(selectForTurn(items, ignored).selected.length, 0)
  const history = { learned: new Map([[pin.id, 'conflict']]), versions: new Map([[pin.id, pin.updatedAtMs]]), caution: new Set() }
  assert.equal(selectForTurn(items, await judge(empty, noCall, items, history), history).reason, 'conflict')
  for (const output of ['[0]', '[1]', '[99]', '{}']) {
    const result = await judge(await rank(output), async () => '["current"]')
    assert.equal(result.get(pin.id).label, 'current')
  }
  const changed = items.map(i => ({ ...i, record: { ...i.record, updatedAtMs: i.record.updatedAtMs + 1 } }))
  assert.equal((await judge(empty, async () => '["verify"]', changed)).get(pin.id).label, 'verify')
  for (const queryText of ['包裹', 'x'.repeat(501)]) {
    await selectSemanticMatches(db, { ...scoped, queryText }, async prompt => {
      assert.ok(!prompt.includes(pin.content))
      return '[]'
    })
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
