import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import test from 'node:test'
import { formatNotice } from '../packages/contracts/src/notice.ts'
import { afterTest, testTempDir, trackDisposable } from './fixtures/cleanup.ts'
import { deliveryHost } from './fixtures/delivery-host.mjs'
import { retryTaskDeliveries, taskMessage } from '../packages/core/src/tasks/delivery.ts'

function fixture(t) {
  const dir = testTempDir(t, 'cete-delivery-')
  const { runtime, store } = deliveryHost(dir, () => assert.fail('Unexpected model invocation'))
  trackDisposable(t, runtime)
  const { tasks } = runtime
  const [worker, reviewer, other] = ['Worker', 'Reviewer', 'Other'].map(name => store.saveBot({ name, mode: 'agent', kind: 'bot' }))
  const room = store.saveBot({ name: 'Desk', kind: 'room', memberIds: [worker.id, reviewer.id, other.id] })
  const target = { targetId: room.id, sessionId: store.createSession(room.id, { title: 'Build' }).id }
  const request = store.appendMessage(target, { role: 'user', text: 'Build', status: 'done' })
  const create = (extra = {}) => runtime.dispatchAsyncTask({
    conversationId: room.id, sessionId: target.sessionId, requestMessageId: request.id,
    objective: 'Build', ownerIdOrName: worker.id, deferStart: true, ...extra,
  })
  const pending = () => tasks.database.prepare('SELECT task_id FROM pending_task_deliveries').all().map(r => r.task_id)
  const messages = () => store.readAllMessages(target).filter(m => m.role === 'bot')
  const child = async stage => {
    const proc = fork(new URL('./fixtures/task-delivery-host.mjs', import.meta.url),
      [dir, stage, room.id, target.sessionId, worker.id, request.id], { execArgv: [] })
    const exit = once(proc, 'exit')
    afterTest(t, async () => {
      if (proc.exitCode === null && !proc.signalCode) proc.kill()
      await exit
    })
    assert.equal((await exit)[0], 0, stage)
  }
  return { tasks, store, room, worker, reviewer, other, target, request, create, pending, messages, child }
}

test('Two hosts recover a verified task after result commit without a second turn, artifact or message', { timeout: 30000 }, async t => {
  const { tasks, store, room, worker, pending, messages, child } = fixture(t)
  await child('verified')
  assert.equal(pending().length, 1)
  const [id] = pending()
  assert.equal(tasks.getTask(id).status, 'completed', tasks.getTask(id).error)
  assert.equal(tasks.runs.artifacts(id)['result.txt'], 'Verified evidence')
  assert.deepEqual(messages(), [])
  await Promise.all([child('recover'), child('recover')])
  assert.deepEqual(pending(), [])
  assert.equal(messages().length, 1)
  assert.equal(messages()[0].senderId, worker.id)
  assert.equal(messages()[0].taskReceipt, true)
  assert.equal(messages()[0].delivery.kind, 'answer')
  assert.equal(messages()[0].delivery.taskId, id)
  assert.equal(messages()[0].text, formatNotice(messages()[0].notice))
  assert.match(messages()[0].text, /Verified evidence/)
  assert.deepEqual(store.readAllMessages(room.id), [])
  assert.equal(tasks.inbox.list().length, 1)
})

for (const action of ['retry', 'delete', 'clear']) {
  test(`A crash after the history commit respects ${action} before acknowledgement`, { timeout: 30000 }, async t => {
    const { tasks, store, target, pending, messages, child } = fixture(t)
    await child('written')
    const written = messages()
    assert.equal(written.length, 1)
    assert.equal(pending().length, 1)
    if (action === 'delete') store.deleteMessage(target, written[0].id)
    if (action === 'clear') store.clearMessages(target)
    retryTaskDeliveries(tasks, store)
    assert.deepEqual(pending(), [])
    assert.deepEqual(messages(), action === 'retry' ? written : [])
  })
}

test('Execution failures use the same durable path as successful returns', { timeout: 30000 }, async t => {
  const { tasks, store, pending, messages, child } = fixture(t)
  await child('failed')
  const [id] = pending()
  assert.equal(tasks.getTask(id).status, 'failed')
  retryTaskDeliveries(tasks, store)
  assert.deepEqual(pending(), [])
  assert.equal(messages()[0].status, 'error')
  assert.equal(messages()[0].taskReceipt, true)
  assert.equal(messages()[0].delivery, undefined)
  assert.equal(messages()[0].text, formatNotice(messages()[0].notice))
  assert.match(messages()[0].text, /Scripted failure/)
})

test('A losing claim, private work and a failed queue insert cannot publish partial results', t => {
  const { tasks, worker, create, pending } = fixture(t)
  const run = (task, runner) => tasks.runs.finish(task.id, runner, '', 'Done', undefined, undefined,
    result => taskMessage(result, worker, Date.now(), { text: 'Done' }))
  const task = create()
  const silent = create({ postResultToConversation: false })
  for (const item of [task, silent]) assert.ok(tasks.runs.claim(item.id, 'winner', Date.now() + 60000))
  assert.equal(run(task, 'late'), undefined)
  assert.equal(run(silent, 'winner').status, 'completed')
  assert.deepEqual(pending(), [])
  tasks.database.exec(`CREATE TRIGGER block_delivery AFTER INSERT ON pending_task_deliveries
    BEGIN SELECT RAISE(ABORT, 'fixture'); END`)
  assert.throws(() => run(task, 'winner'), /fixture/)
  assert.equal(tasks.getTask(task.id).status, 'running')
  assert.deepEqual(pending(), [])
})

for (const change of ['request', 'session', 'archive', 'membership', 'target', 'task', 'decision']) {
  test(`Pending deliveries cannot bypass a change to the ${change}`, t => {
    const { tasks, store, room, worker, reviewer, other, target, request, create, pending } = fixture(t)
    const task = create()
    assert.ok(tasks.runs.claim(task.id, 'writer', Date.now() + 60000))
    const refs = change === 'decision' ? [{ id: 'withdrawn', updatedAtMs: 1 }] : undefined
    tasks.runs.finish(task.id, 'writer', '', 'Done', undefined, refs,
      result => taskMessage(result, worker, Date.now(), { text: 'Done' }))
    assert.deepEqual(pending(), [task.id])
    const second = { targetId: room.id, sessionId: store.createSession(room.id, { title: 'Separate' }).id }
    if (change === 'session') {
      store.appendMessage(second, request)
      tasks.database.prepare('UPDATE collab_tasks SET session_id=? WHERE id=?').run(second.sessionId, task.id)
    }
    if (change === 'request') store.deleteMessage(target, request.id)
    if (change === 'archive') store.archiveSession(room.id, target.sessionId)
    if (change === 'membership') store.saveBot({ ...room, memberIds: [reviewer.id, other.id] })
    if (change === 'target') store.deleteBot(room.id)
    if (change === 'task') tasks.deleteTask(task.id)
    retryTaskDeliveries(tasks, store)
    assert.deepEqual(pending(), [])
    assert.deepEqual(store.readAllMessages(room.id), [])
    if (change !== 'target') {
      for (const ref of [target, second]) assert.ok(store.readAllMessages(ref).every(m => m.role === 'user'))
    }
  })
}
