import test from 'node:test'
import assert from 'node:assert/strict'
import { CeteMemoryService } from '../packages/core/src/memory/service.ts'
import { buildTurnContext } from '../packages/core/src/context/builder.ts'
import { recallMemories } from '../packages/core/src/memory/recall/retrieval.ts'
import { supportBonus } from '../packages/core/src/memory/learning/evidence.ts'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

const day = 86400000
const options = { botId: 'artist', roomId: 'studio', holdPendingChanges: true, queryText: '海报印刷颜色' }
const shared = { scope: 'room', scopeId: 'studio', sourceConversationId: 'studio', lessonKind: 'correction',
  content: '海报印刷颜色采用深海靛蓝', importance: 4 }
const privateLesson = { ...shared, scope: 'bot', scopeId: 'artist', lessonKind: 'rework' }
function task(id, patch = {}) {
  return { id, ownerId: options.botId, conversationId: options.roomId, objective: options.queryText, result: '深海靛蓝',
    updatedAtMs: Date.now(), status: 'completed', acceptance: { reviewer: { id: 'editor' }, reworks: [], criteria: [],
      reviews: [{ outcome: 'accepted', reason: '原样本确为深海靛蓝' }] }, ...patch }
}
const setup = t => trackDisposable(t, new CeteMemoryService(testTempDir(t, 'cete-proof-')))
const count = (db, item) => db.supportEvents([item]).get(item.id)?.length ?? 0

test('Multiple stages from the same chain supply one observation', t => {
  const db = setup(t)
  const m = db.create(shared)
  for (const [id, chainId] of [['p1','A'], ['p2','A'], ['p3','B']]) {
    db.recordSupport(task(id, { chainId }), '', [m], true)
  }
  assert.equal(count(db, m), 2)
})

test('Only a concrete detail beyond the request supports a fully loaded, current lesson', t => {
  const db = setup(t)
  const m = db.create(shared)
  const input = { speaker: { id: options.botId }, room: { id: options.roomId }, userText: options.queryText,
    memoryService: db, allSkills: [], baseSystemPrompt: '' }
  const refs = buildTurnContext(input).lessonRefs
  assert.deepEqual(refs, [{ id: m.id, updatedAtMs: m.updatedAtMs }])
  assert.equal(count(db, m), 0)
  const review = task('ok').acceptance
  for (const patch of [{ result: '无关正文' }, { objective: shared.content }, { status: 'paused' },
    { result: '深海靛蓝 token: sk-abcd123456789012345' },
    ...[{ reviewer: { id: options.botId } }, { reviews: [{ outcome: 'accepted', reason: '通过' }] },
      { reviews: [{ outcome: 'returned' }, ...review.reviews] }, { reworks: [{}] }, { criteria: ['深海靛蓝'] }]
      .map(x => ({ acceptance: { ...review, ...x } }))]) {
    db.recordSupport(task('rejected', patch), '', refs, true)
  }
  db.recordSupport(task('temporary'), '仅限本次', refs, true)
  db.recordSupport(task('echo'), '请使用深海靛蓝', refs, true)
  assert.equal(count(db, m), 0)
  db.recordSupport(task('ok'), '', refs, true)
  db.recordSupport(task('ok'), '', refs, true)
  assert.equal(count(db, m), 1)
  assert.equal(db.get(m.id).updatedAtMs, m.updatedAtMs)
  assert.equal(db.list()[0].supportCount, 1)
  db.update(m.id, { content: shared.content + '，但有例外。' })
  db.recordSupport(task('stale'), '', refs, true)
  assert.equal(count(db, m), 0)
  db.update(m.id, { content: '海报印刷颜色'.repeat(200) })
  const clipped = buildTurnContext({ ...input, memoryTokenBudget: 90 })
  assert.ok(clipped.trace.loadedMemories[0].truncated)
  assert.deepEqual(clipped.lessonRefs, [])
})

test('Room, role, member, private chat and pending boundaries survive stale submissions', t => {
  const db = setup(t)
  const room = db.create(shared)
  const role = db.create(privateLesson)
  const excluded = [{ ...privateLesson, sourceConversationId: 'outside' }, { ...privateLesson, scopeId: 'peer' },
    { ...privateLesson, dmOnly: true, sourceConversationId: 'artist' },
    { ...shared, status: 'pending' }, { ...shared, status: 'archived' }, { ...shared, expiresAtMs: 0 }]
    .map(input => db.create(input))
  const refs = [room, role, ...excluded]
  db.recordSupport(task('shared'), '', refs, false)
  assert.deepEqual(refs.map(m => count(db, m)), [1, 0, ...excluded.map(() => 0)])
  const update = db.create({ ...shared, status: 'pending', content: '改用亮黄色', previousContent: shared.content,
    suggestedAction: 'update', targetMemoryId: room.id })
  db.recordSupport(task('private'), '', refs, true)
  assert.deepEqual(refs.map(m => count(db, m)), [1, 1, ...excluded.map(() => 0)])
  db.confirmPending(update.id, { action: 'approve' })
  assert.equal(count(db, room), 0)
  db.archive(role.id)
  assert.equal(count(db, role), 0)
  db.remove(room.id)
  assert.equal(count(db, room), 0)
})

test('Independent reviews help under contention, decay separately, and never bypass relevance', t => {
  const now = Date.now()
  t.mock.timers.enable({ apis: ['Date'], now })
  const db = setup(t)
  const m = db.create(shared)
  for (let i = 1; i <= 2; i++) {
    t.mock.timers.setTime(now + i * 14 * day)
    db.recordSupport(task('work-' + i), '', [m], true)
  }
  t.mock.timers.setTime(now + 40 * day)
  for (let i = 0; i < 15; i++) db.create({ scope: 'room', scopeId: 'studio', importance: 4, content: '海报印刷颜色讨论稿' + i })
  const first = () => recallMemories(db, { ...options, maxRegular: 1 }).memories[0]?.id
  assert.equal(first(), m.id)
  assert.equal(recallMemories(db, { ...options, queryText: '钢琴调音' }).items.length, 0)
  const current = Date.now()
  const one = supportBonus([current], current)
  assert.ok(supportBonus([current, current], current) > one)
  assert.ok(supportBonus([current - 60 * day, current], current) < supportBonus([current, current], current))
  t.mock.timers.setTime(now + 420 * day)
  db.create({ scope: 'room', scopeId: 'studio', importance: 4, content: '海报印刷颜色新稿' })
  assert.notEqual(first(), m.id)
  for (let i = 0; i < 48; i++) db.recordSupport(task('other-' + i), '', [m], true)
  assert.equal(count(db, m), 32)
  assert.ok(supportBonus(db.supportEvents([m]).get(m.id), Date.now()) < 0.2)
})

test('Supplementary criteria do not cut the substantive terms from a long objective', t => {
  const db = setup(t)
  const m = db.create(shared)
  const queryText = '请为新到的一批同事说明海报印刷颜色如何选择'
  const additionalQueries = ['核对交付内容是否完整，说明所有依据。']
  assert.equal(recallMemories(db, { ...options, queryText, additionalQueries }).memories[0]?.id, m.id)
})
