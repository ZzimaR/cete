import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { afterTest, testTempDir, trackDisposable } from './fixtures/cleanup.ts'
import { deliveryHost } from './fixtures/delivery-host.mjs'
import { MAX_TASKS_PER_CHAIN } from '../packages/core/src/tasks/lifecycle.ts'
import { MAX_ASYNC_HOPS } from '../packages/core/src/tasks/executor.ts'

function team(t) {
  const directory = testTempDir(t, 'cete-summary-')
  const calls = []
  const open = () => trackDisposable(t, deliveryHost(directory, turn => { calls.push(turn); return 'Final report' }).runtime)
  const runtime = open()
  const store = runtime.getStore()
  const [lead, dev] = ['Lead', 'Dev'].map(name => store.saveBot({ name, kind: 'bot', mode: 'agent' }))
  const room = store.saveBot({ name: 'Team', kind: 'room', memberIds: [lead.id, dev.id] })
  const job = (extra = {}) => runtime.dispatchAsyncTask({
    conversationId: room.id, ownerIdOrName: dev.id, objective: 'Build', notifyBotId: lead.id,
    chainId: 'project', deferStart: true, ...extra,
  })
  const reports = () => runtime.tasks.listTasks({ ownerId: lead.id })
  return { directory, open, calls, runtime, store, room, lead, dev, job, reports }
}

async function settle(runtime) {
  const deadline = Date.now() + 10000
  while (runtime.tasks.countActiveTasks() && Date.now() < deadline) await delay(20)
  assert.equal(runtime.tasks.countActiveTasks(), 0)
}

test('Two processes recover one summary after the writer exits immediately after commit', { timeout: 30000 }, async t => {
  const { directory, runtime, job, reports } = team(t)
  const calls = []
  function start(...args) {
    const child = fork(new URL('./fixtures/summary-host.mjs', import.meta.url), [directory, ...args], { execArgv: [] })
    const exit = once(child, 'exit')
    afterTest(t, async () => {
      if (child.exitCode === null && !child.signalCode) child.kill()
      await exit
    })
    child.on('message', message => { if (message.prompt) calls.push(message.prompt) })
    return { child, exit }
  }
  const first = job()
  const silent = job({ notifyBotId: undefined })
  runtime.tasks.markCompleted(first.id, 'research evidence')
  assert.equal((await start(silent.id).exit)[0], 0)
  assert.deepEqual(reports(), [])
  const contenders = [start(), start()]
  await Promise.all(contenders.map(({ child }) => once(child, 'message')))
  for (const { child } of contenders) child.send('recover')
  for (const { exit } of contenders) assert.equal((await exit)[0], 0)
  assert.equal(calls.length, 1)
  assert.match(calls[0], /committed evidence/)
  assert.match(calls[0], /research evidence/)
  assert.deepEqual(reports().map(task => task.result), ['Final report'])
  assert.deepEqual(runtime.tasks.pendingSummaries(), [])
  assert.equal(runtime.tasks.inbox.list().length, 1)
})

test('Recovery waits for foreground dispatch and rolls back the wake-up if summary insertion fails', async t => {
  const { runtime, room, store, job, open, calls, reports } = team(t)
  const release = store.claimSession(room.id)
  let peer
  try {
    runtime.tasks.markCompleted(job().id, 'first outcome')
    peer = open()
    peer.recoverTasks()
    assert.deepEqual(reports(), [])
    runtime.tasks.markCompleted(job().id, 'second outcome')
  } finally { release() }
  const db = runtime.tasks.database
  db.exec(`CREATE TRIGGER interrupt_summary AFTER INSERT ON collab_tasks
    WHEN NEW.id LIKE 'task-review-%' BEGIN SELECT RAISE(ABORT,'fixture'); END`)
  peer.recoverTasks()
  assert.deepEqual(reports(), [])
  assert.equal(runtime.tasks.pendingSummaries().length, 1)
  db.exec('DROP TRIGGER interrupt_summary')
  const restarted = open()
  assert.equal(reports()[0].status, 'pending')
  assert.equal(calls.length, 0, 'startup reconciliation must not invoke a model')
  restarted.recoverTasks()
  await settle(restarted)
  assert.equal(calls.length, 1)
  assert.equal(reports()[0].dependsOnTaskIds.length, 2)
  assert.equal(reports()[0].status, 'completed')
  runtime.tasks.deleteTask(reports()[0].id)
  open().recoverTasks()
  assert.deepEqual(reports(), [], 'deletion must not recreate a summary')
})

test('Recovered cancellation restricts the report to completed evidence and a fully cancelled chain stays silent', async t => {
  const { runtime, job, open, reports, calls } = team(t)
  const first = job()
  runtime.tasks.markCompleted(first.id, 'safe evidence')
  runtime.tasks.markCancelled(job().id)
  const cancelled = job({ chainId: 'cancelled' })
  job({ chainId: 'cancelled', dependsOnTaskIds: [cancelled.id] })
  runtime.tasks.markCancelled(cancelled.id)
  const peer = open()
  peer.recoverTasks()
  await settle(peer)
  assert.equal(calls.length, 1)
  assert.equal(reports()[0].inspectOnly, true)
  assert.deepEqual(reports()[0].dependsOnTaskIds, [first.id])
  assert.deepEqual(peer.tasks.pendingSummaries(), [])
})

test('A silent first member cannot hide a cancellation or swallow the lead wake-up on deletion', async t => {
  const { runtime, job, open, reports, room, lead } = team(t)
  const { tasks } = runtime
  const silent = job({ notifyBotId: undefined, requestMessageId: 'ask' })
  const stopped = job({ notifyBotId: undefined, requestMessageId: 'ask' })
  tasks.markCancelled(stopped.id)
  assert.equal(tasks.deleteTask(stopped.id), true)
  assert.ok(tasks.cancelledRun(silent))
  const member = job({ requestMessageId: 'ask' })
  assert.equal(tasks.activeLead(room.id, undefined, 'ask'), lead.id)
  tasks.markCompleted(member.id, 'reportable')
  tasks.markCompleted(silent.id, 'silent')
  assert.equal(tasks.deleteTask(silent.id), true)
  assert.deepEqual(tasks.pendingSummaries().map(t => t.id), [member.id])
  const peer = open()
  peer.recoverTasks()
  await settle(peer)
  assert.equal(reports().length, 1)
  assert.equal(reports()[0].inspectOnly, true)
})

test('Upgrading does not wake historical completed tasks', t => {
  const { runtime, job, open, reports } = team(t)
  const db = runtime.tasks.database
  db.exec('DROP TRIGGER wake_collab_run')
  runtime.tasks.markCompleted(job().id, 'already delivered')
  const upgraded = open()
  upgraded.recoverTasks()
  assert.deepEqual(reports(), [])
  assert.deepEqual(upgraded.tasks.pendingSummaries(), [])
})

test('At the depth limit the lead can only report outcomes, even after a restart', async t => {
  const { runtime, job, open, reports, calls } = team(t)
  const task = job({ hopCount: MAX_ASYNC_HOPS })
  runtime.tasks.markCompleted(task.id, 'verified work')
  const peer = open()
  peer.recoverTasks()
  await settle(peer)
  assert.equal(calls.length, 1)
  assert.deepEqual(reports().map(t => [t.status, t.inspectOnly, t.hopCount]), [['completed', true, MAX_ASYNC_HOPS]])
  assert.deepEqual(reports()[0].dependsOnTaskIds, [task.id])
  assert.equal(calls[0].registered.has('cete_delegate_async'), false)
  assert.equal(calls[0].registered.has('cete_handoff'), false)
})

test('A full delivery chain reserves one report per requester across restart', async t => {
  const { runtime, room, store, job, open, lead, calls } = team(t)
  const inner = store.saveBot({ kind: 'bot', name: 'Coordinator', mode: 'agent' })
  store.saveBot({ ...room, memberIds: [...room.memberIds, inner.id] })
  const tasks = [job({ notifyBotId: inner.id, hopCount: 1 })]
  while (tasks.length < MAX_TASKS_PER_CHAIN - 2) tasks.push(job())
  const peer = open()
  assert.throws(() => peer.dispatchAsyncTask({
    ownerIdOrName: inner.id, conversationId: room.id, chainId: 'project', objective: 'One more', deferStart: true,
  }), /保留/)
  for (const task of tasks) runtime.tasks.markCompleted(task.id, 'verified work')
  peer.recoverTasks()
  await settle(peer)
  const records = peer.tasks.listTasks({ conversationId: room.id, chainId: 'project', limit: 50 })
  assert.equal(records.length, MAX_TASKS_PER_CHAIN)
  assert.equal(calls.length, 2)
  assert.equal(records.filter(t => t.ownerId === lead.id).length, 1)
  assert.equal(records.filter(t => t.ownerId === inner.id).length, 1)
  assert.doesNotMatch(calls[0].system, /Answer the user directly/)
  assert.match(calls[1].system, /Answer the user directly/)
  assert.deepEqual(store.readAllMessages(room.id).map(m => [m.senderId, m.delivery.kind]),
    [[inner.id, 'contribution'], [lead.id, 'report']])
  assert.throws(() => job(), /上限/)
})

test('Synchronous consultations cannot displace an outstanding assignment or leak into its report', async t => {
  const { runtime, job, open, dev, room, lead, calls } = team(t)
  const task = job()
  runtime.tasks.markCompleted(task.id, 'public result')
  for (let i = 0; i < MAX_TASKS_PER_CHAIN + 1; i++) {
    const dm = runtime.tasks.createTask({ mode: 'sync', chainId: task.chainId, conversationId: room.id,
      ownerId: dev.id, ownerName: dev.name, requesterId: lead.id, requesterName: lead.name, objective: 'private consultation' })
    runtime.tasks.markCompleted(dm.id, 'private result')
  }
  const peer = open()
  peer.recoverTasks()
  await settle(peer)
  assert.equal(calls.length, 1)
  assert.match(calls[0].prompt, /public result/)
  assert.doesNotMatch(calls[0].prompt, /private/)
})
