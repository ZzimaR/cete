import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { CeteMemoryService } from '../../packages/core/src/memory/service.ts'
import { recallMemories } from '../../packages/core/src/memory/recall/retrieval.ts'
import { testTempDir, trackDisposable } from '../fixtures/cleanup.ts'

test('Fixed deadline survives real time, recall, restart and a late review', async t => {
  const dir = testTempDir(t, 'lesson-deadline-')
  const open = () => trackDisposable(t, new CeteMemoryService(dir))
  const query = { roomId: 'orchard', botId: 'worker', queryText: '浇水' }
  const db = open()
  const expiresAtMs = Date.now() + 60_000
  const item = db.create({ scope: 'room', scopeId: query.roomId, sourceConversationId: query.roomId,
    content: '浇水使用雨水回收桶', lessonKind: 'correction', expiresAtMs, pinned: true })
  const task = { id: 'first', ownerId: query.botId, conversationId: query.roomId, status: 'completed',
    objective: '浇水', result: '雨水回收桶', updatedAtMs: Date.now(), acceptance: { reviewer: { id: 'supervisor' },
      criteria: [], reworks: [], reviews: [{ outcome: 'accepted', reason: '雨水回收桶符合规定' }] } }
  db.recordSupport(task, '', [item], false)
  db.dispose()
  await wait(30_000)
  const second = open()
  assert.equal(second.list()[0].supportCount, 1)
  assert.equal(recallMemories(second, query).memories.length, 1)
  second.markUsed([item.id])
  assert.equal(second.get(item.id).expiresAtMs, expiresAtMs)
  second.dispose()
  await wait(Math.max(0, expiresAtMs - Date.now()) + 100)
  const third = open()
  assert.equal(recallMemories(third, query).memories.length, 0)
  third.recordSupport({ ...task, id: 'late' }, '', [item], false)
  assert.deepEqual(third.supportEvents([item]).get(item.id), [task.updatedAtMs])
  third.update(item.id, { expiresAtMs: null })
  assert.equal(third.list()[0].supportCount, undefined)
})
