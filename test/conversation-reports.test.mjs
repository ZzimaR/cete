import assert from 'node:assert/strict'
import test from 'node:test'
import { createCeteFetchRoutes } from '../packages/core/src/host.ts'
import { taskMessage, taskMessageId } from '../packages/core/src/tasks/delivery.ts'
import { inConversationOrder } from '../packages/contracts/src/sessions/reply-group.ts'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'
import { deliveryHost } from './fixtures/delivery-host.mjs'

function setup(t) {
  const { runtime, store } = deliveryHost(testTempDir(t, 'cete-report-'), () => assert.fail('No model needed'))
  trackDisposable(t, runtime)
  const [lead, member] = ['Lead', 'Specialist'].map(name => store.saveBot({ name, kind: 'bot', mode: 'agent' }))
  const room = store.saveBot({ name: 'Research', kind: 'room', memberIds: [lead.id, member.id] })
  const target = { targetId: room.id, sessionId: store.createSession(room.id, { title: 'Review' }).id }
  const request = store.appendMessage(target, { role: 'user', text: 'Compare', status: 'done' })
  const { tasks } = runtime
  const get = (path, query) => createCeteFetchRoutes(runtime).find(r => r.path === '/api/cete/' + path)
    .fetch(new Request('http://local/api/cete/' + path + '?' + new URLSearchParams(query)))
  const finish = (extra = {}) => {
    const created = tasks.createTask({ conversationId: room.id, sessionId: target.sessionId, requestMessageId: request.id,
      requesterId: lead.id, requesterName: lead.name, ownerId: member.id, ownerName: member.name,
      notifyBotId: lead.id, objective: 'Compare', ...extra })
    return tasks.markCompleted(created.id, 'Research 📝\n\n' + 'proof '.repeat(1050) + 'End of report')
  }
  const receipt = task => ({ ...taskMessage(task, member, Date.now(), { text: task.result }, lead), id: taskMessageId(task) })
  const read = (task, sessionId = target.sessionId) => get('tasks', { report: task.id, conversationId: room.id, sessionId })
  return { store, lead, get, target, finish, receipt, read }
}

test('A report needs the original public receipt in its own session, even after branching or deletion', async t => {
  const { store, target, finish, receipt, read } = setup(t)
  const task = finish()
  assert.equal((await read(task)).status, 404)
  const saved = store.appendMessage(target, receipt(task))
  assert.equal((await (await read(task)).json()).text, task.result)
  const another = store.createSession(target.targetId, { title: 'Elsewhere' })
  store.appendMessage({ ...target, sessionId: another.id }, receipt(task))
  assert.equal((await read(task, another.id)).status, 404)
  for (const extra of [{ postResultToConversation: false }, { kind: 'studio' }, { mode: 'sync' }]) {
    const hidden = finish(extra)
    store.appendMessage(target, receipt(hidden))
    assert.equal((await read(hidden)).status, 404)
  }
  store.deleteMessage(target, saved.id)
  assert.equal((await read(task)).status, 404)
})

test('Existing receipts regain report links and a proven speaker position without rewriting stored messages', async t => {
  const { store, target, lead, finish, receipt, get } = setup(t)
  const task = finish()
  const old = receipt(task)
  delete old.delivery
  store.appendMessage(target, old)
  const reply = store.appendMessage(target, { role: 'bot', status: 'done', senderId: lead.id, text: 'I asked a specialist.',
    steps: [{ callId: 'delegate', name: 'cete_delegate_async', argsPreview: '{}', status: 'done',
      startedAtMs: task.createdAtMs - 5, endedAtMs: task.createdAtMs + 1 }] })
  const { messages } = await (await get('messages', { botId: target.targetId, sessionId: target.sessionId })).json()
  assert.equal(messages[1].delivery.kind, 'contribution')
  assert.equal(messages[1].delivery.length, Array.from(task.result).length)
  assert.equal(inConversationOrder(messages)[1].id, reply.id)
  assert.equal(store.getMessages(target)[1].delivery, undefined)
  assert.equal(store.getMessages(target)[2].replyStart, undefined)
})
