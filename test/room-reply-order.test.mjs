import assert from 'node:assert/strict'
import test from 'node:test'
import { inConversationOrder } from '../packages/contracts/src/sessions/reply-group.ts'
import { taskMessage } from '../packages/core/src/tasks/delivery.ts'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'
import { deliveryHost } from './fixtures/delivery-host.mjs'

for (const status of ['done', 'error']) {
  test(`A streaming lead keeps its place across two deliveries and a history reload (${status})`, async t => {
    let start, live
    const { runtime, store } = deliveryHost(testTempDir(t, 'cete-turn-order-'), ({ progress }) => {
      progress('Assigning research')
      for (const worker of workers) {
        const task = { id: 'task-' + worker.id, kind: 'work', notifyBotId: lead.id, chainId: start.runId }
        store.appendMessage(target, taskMessage(task, worker, Date.now(), { text: 'Evidence' }, lead))
      }
      live = store.getMessages(target)
      if (status === 'error') throw new Error('Interrupted lead')
      return 'Assigned'
    })
    trackDisposable(t, runtime)
    const [lead, ...workers] = ['Lead', 'Analyst', 'Reviewer'].map(name => store.saveBot({ name, kind: 'bot', mode: 'agent' }))
    const room = store.saveBot({ name: 'Research', kind: 'room', memberIds: [lead.id, ...workers.map(w => w.id)] })
    const target = { targetId: room.id, sessionId: store.createSession(room.id, { title: 'Study' }).id }
    const { userMessage, replies } = await runtime.ask({
      botIdOrName: room.id, sessionId: target.sessionId, text: '@Lead investigate',
      onEvent(event) { if (event.type === 'bot-start') start = event },
    })
    assert.equal(start.replyStart.afterSeq, userMessage.seq)
    assert.ok(Number.isSafeInteger(start.replyStart.atMs))
    assert.equal(replies[0].status, status)
    const names = list => inConversationOrder(list).map(item => item.senderName ?? item.botName)
    const expected = [undefined, 'Lead', 'Analyst', 'Reviewer']
    assert.deepEqual(names([...live, start]), expected)
    const saved = store.getMessages(target)
    assert.deepEqual(saved.at(-1).replyStart, start.replyStart)
    assert.deepEqual(names(saved), expected)
    assert.deepEqual(saved.map(m => m.seq), [1, 2, 3, 4], 'Storage and pagination retain commit order')
    assert.deepEqual(names(saved.slice(2)), ['Lead', 'Reviewer'])
  })
}

test('Overlapping receipts respect earlier work, turn boundaries and parallel address order', () => {
  const receipt = seq => ({ id: 'receipt-' + seq, seq, taskReceipt: true })
  const speaker = (id, index) => ({ id, replyStart: { afterSeq: 2, atMs: 100 }, together: { id: 'group', index } })
  const order = items => inConversationOrder(items).map(item => item.id)
  assert.deepEqual(order([receipt(2), receipt(3), speaker('B', 1), speaker('A', 0)]), ['receipt-2', 'A', 'B', 'receipt-3'])
  assert.deepEqual(order([receipt(3), { id: 'user' }, receipt(5), speaker('C', 0)]), ['receipt-3', 'user', 'C', 'receipt-5'])
  assert.deepEqual(order([receipt(2), { id: 'legacy' }]), ['receipt-2', 'legacy'])
})
