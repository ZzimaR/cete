import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { deliveryHost } from './fixtures/delivery-host.mjs'
import { afterTest, testTempDir, trackDisposable } from './fixtures/cleanup.ts'

const soak = process.env.CETE_LONG_TEST === '1'
async function until(check, label, limit = 10000, interval = 25) {
  const end = Date.now() + limit
  while (!check()) {
    if (Date.now() > end) assert.fail('Timed out: ' + label)
    await delay(interval)
  }
}

test('Cross-process ledger import, overlapping patch, crash, guarded restart and independent audit', { timeout: 330000 }, async t => {
  const dir = testTempDir(t, 'cete-ledger-')
  const count = soak ? 180 : 72
  const executions = []
  let total = 0
  let winner
  const work = async ({ cwd, prompt, tool }) => {
    const ledger = join(cwd, 'ledger.ndjson')
    const report = join(cwd, 'audit.json')
    const rows = () => readFileSync(ledger, 'utf8').trim().split('\n').map(line => JSON.parse(line))
    const stage = prompt.match(/STAGE-(\w+)/)?.[1] ?? 'import'
    executions.push(stage)
    if (stage === 'patch') {
      await tool('apply_patch', { input: [
        '*** Begin Patch', '*** Update File: audit.json', '*** Move to: published.json',
        '@@', '-old', '+new', '*** Update File: tmp/../ledger.ndjson', '@@', '-old', '+new', '*** End Patch',
      ].join('\n') }, async () => {
        writeFileSync(join(cwd, 'published.json'), 'unexpected partial change')
        appendFileSync(ledger, 'lost update\n')
      })
      return 'patch landed'
    }
    if (stage === 'independent') {
      await tool('write', { file_path: report }, async () => writeFileSync(report, '{}'))
      return 'audit initialized'
    }
    if (stage === 'import') {
      assert.match(prompt, /Resume checkpoint/)
      assert.ok(prompt.includes('correction committed by ' + winner))
      assert.match(prompt, /publish net balance/)
      assert.doesNotMatch(prompt, /fixture_secret/)
      assert.match(prompt, /preserve manual adjustment/)
      assert.equal(rows().length, count * 64 + 2)
      await tool('edit', { file_path: ledger }, async () => {
        appendFileSync(ledger, JSON.stringify({ id: 'recovered', cents: 0, region: 0 }) + '\n')
      })
      return 'import-reconciled'
    }
    if (stage === 'audit') {
      assert.match(prompt, /import-reconciled/)
      assert.match(prompt, /audit initialized/)
      const records = rows()
      assert.equal(records.length, count * 64 + 3)
      assert.equal(new Set(records.map(r => r.id)).size, records.length)
      const regions = Array(7).fill(0)
      records.forEach((row, i) => {
        if (i < count * 64) assert.deepEqual(row, { id: i, cents: (i * 97) % 10007, region: i % 7 })
        regions[row.region] += row.cents
      })
      assert.equal(records.at(-3).id, 'manual')
      assert.equal(records.at(-2).id, 'correction')
      assert.equal(records.at(-1).id, 'recovered')
      await tool('write', { file_path: report }, async () => writeFileSync(report, JSON.stringify(regions)))
      return 'audit-ok'
    }
    assert.equal(stage, 'publish')
    assert.match(prompt, /audit-ok/)
    total = JSON.parse(readFileSync(report)).reduce((a, b) => a + b, 0)
    return 'published-' + total
  }
  const { runtime, store } = deliveryHost(dir, work)
  trackDisposable(t, runtime)
  const members = ['Importer', 'Editor', 'Auditor', 'Publisher'].map(name => store.saveBot({ name, kind: 'bot', mode: 'agent' }))
  const room = store.saveBot({ name: 'Settlement', kind: 'room', roomMode: 'relay', memberIds: members.map(m => m.id) })
  const cwd = store.ensureManagedWorkspaceDir('room', room.id)
  const dispatch = (role, name, deps = []) => runtime.dispatchAsyncTask({
    conversationId: room.id, ownerIdOrName: members[role].id, objective: 'STAGE-' + name, dependsOnTaskIds: deps,
  }).id
  const get = id => runtime.tasks.getTask(id)
  const child = fork(new URL('./fixtures/delivery-worker.mjs', import.meta.url), [dir, room.id, members[0].id, String(count), soak ? '400' : '0'], { execArgv: [] })
  const exit = once(child, 'exit')
  afterTest(t, async () => { if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL'); await exit })
  let id, holding = false, batches = 0
  child.on('message', msg => {
    if (msg.id) id = msg.id
    if (msg.holding) holding = true
    if (msg.batch !== undefined) batches++
  })
  await until(() => id, 'initial lease')
  const firstLease = get(id).leaseExpiresAtMs
  await until(() => holding, 'batch import', 120000)
  assert.equal(batches, Math.ceil(count / 10))
  if (soak) assert.ok(get(id).leaseExpiresAtMs > firstLease + 50000)
  const patch = dispatch(1, 'patch')
  await until(() => get(patch).status !== 'running', 'conflict detection')
  assert.equal(existsSync(join(cwd, 'published.json')), false, 'conflicting patch reached the file body')
  assert.equal(get(patch).pauseReason, 'file_conflict')
  const independent = dispatch(2, 'independent')
  await until(() => get(independent).status === 'completed', 'unrelated file is writable')
  runtime.cancelAsyncTask(patch)
  const audit = dispatch(2, 'audit', [id, independent])
  const publish = dispatch(3, 'publish', [audit])
  child.kill('SIGKILL')
  await exit
  const peer = trackDisposable(t, deliveryHost(dir, work).runtime)
  peer.recoverTasks()
  assert.equal(get(id).status, 'running')
  assert.equal(get(audit).status, 'waiting')
  const ledger = join(cwd, 'ledger.ndjson')
  appendFileSync(ledger, JSON.stringify({ id: 'manual', cents: -123, region: 4 }) + '\n')
  async function expireAndRecover() {
    if (!soak) runtime.tasks.database.prepare('UPDATE collab_tasks SET lease_expires_at_ms=0 WHERE id=?').run(id)
    await until(() => {
      peer.recoverTasks()
      runtime.recoverTasks()
      return get(id).status === 'paused'
    }, 'lease expiration', 100000, 500)
    assert.equal(get(id).pauseReason, 'interrupted')
    assert.equal(get(audit).status, 'waiting')
    assert.equal(get(publish).status, 'waiting')
    assert.deepEqual(executions, ['patch', 'independent'])
  }
  await expireAndRecover()
  runtime.steerAsyncTask(id, 'preserve manual adjustment')
  // A shared start barrier makes separate SQLite connections contend for one resume.
  const committed = []
  let ready = 0, attempted = 0
  const contenders = Array.from({ length: 4 }, () => {
    const processHandle = fork(new URL('./fixtures/delivery-contender.mjs', import.meta.url),
      [dir, id, String(count)], { execArgv: [] })
    const closed = once(processHandle, 'exit')
    afterTest(t, async () => {
      if (processHandle.exitCode === null && !processHandle.signalCode) processHandle.kill('SIGKILL')
      await closed
    })
    processHandle.on('message', msg => {
      if (msg.ready) ready++
      if (msg.attempted) attempted++
      if (msg.committed) committed.push(msg.committed)
    })
    return { processHandle, closed }
  })
  await until(() => ready === contenders.length, 'all recovery processes ready')
  for (const { processHandle } of contenders) processHandle.send('resume')
  await until(() => attempted === contenders.length && committed.length, 'recovery write')
  assert.equal(committed.length, 1)
  winner = committed[0]
  const previousRunner = get(id).runnerId
  assert.equal(get(id).status, 'running')
  for (const { processHandle } of contenders) {
    if (processHandle.pid === winner) processHandle.kill('SIGKILL')
    else processHandle.send('close')
  }
  const exits = await Promise.all(contenders.map(c => c.closed))
  assert.equal(exits.filter(([code]) => code === 0).length, 3)
  assert.equal(exits.filter(([, signal]) => signal === 'SIGKILL').length, 1)
  await expireAndRecover()
  assert.equal(runtime.tasks.runs.saveCheckpoint(id, previousRunner, 'stale'), false)
  runtime.steerAsyncTask(id, 'publish net balance')
  peer.setTaskPaused(id, false)
  await until(() => {
    runtime.recoverTasks()
    return ['completed', 'failed'].includes(get(publish).status)
  }, 'audit and publish')
  for (const task of [id, independent, audit, publish]) {
    assert.equal(get(task).status, 'completed', get(task).error)
    assert.equal(runtime.tasks.inbox.list().filter(n => n.taskId === task && n.kind === 'task_completed').length, 1)
    assert.equal(store.getMessages(room.id).filter(m => m.text.includes(task)).length, 1)
  }
  assert.equal(runtime.tasks.inbox.list().filter(n => n.taskId === id && n.kind === 'note').length, 2)
  assert.equal(get(patch).status, 'cancelled')
  assert.deepEqual(executions, ['patch', 'independent', 'import', 'audit', 'publish'])
  let expected = -123 + 77
  for (let i = 0; i < count * 64; i++) expected += (i * 97) % 10007
  assert.equal(total, expected)
  assert.equal(get(publish).result, 'published-' + expected)
  assert.equal(runtime.tasks.countActiveTasks(), 0)
})

test('Remote pause and cancellation fence stale native writes before the next heartbeat', { timeout: 30000 }, async t => {
  const dir = testTempDir(t, 'cete-fence-')
  const attempts = []
  const admitted = []
  const run = async ({ prompt, tool, cwd }) => {
    const index = attempts.length
    const gate = Promise.withResolvers()
    const settled = Promise.withResolvers()
    attempts.push({ gate, settled, prompt })
    try {
      // Simulate a model that produces a tool call after its host loses the lease.
      await gate.promise
      await tool('edit', { file_path: 'release.log' }, async () => {
        admitted.push(index)
        appendFileSync(join(cwd, 'release.log'), String(index) + '\n')
      })
      return 'published ' + index
    } finally { settled.resolve() }
  }
  const { runtime, store } = deliveryHost(dir, run)
  trackDisposable(t, runtime)
  const peer = trackDisposable(t, deliveryHost(dir, run).runtime)
  afterTest(t, () => { for (const attempt of attempts) attempt.gate.resolve() })
  const dev = store.saveBot({ name: 'Integration', kind: 'bot', mode: 'agent' })
  const dispatch = () => runtime.dispatchAsyncTask({ ownerIdOrName: dev.id, objective: 'publish signed release' }).id
  const id = dispatch()
  for (let i = 0; i < 8; i++) {
    await until(() => attempts.length === i + 1, 'new publisher')
    const controller = i % 2 === 0 ? peer : runtime
    controller.setTaskPaused(id, true)
    controller.steerAsyncTask(id, 'approval-' + i)
    controller.setTaskPaused(id, false)
    attempts[i].gate.resolve()
    await attempts[i].settled.promise
    await delay(5)
    controller.recoverTasks()
  }
  await until(() => attempts.length === 9, 'approved publisher')
  for (let i = 0; i < 8; i++) assert.ok(attempts[8].prompt.includes('approval-' + i))
  attempts[8].gate.resolve()
  await until(() => runtime.tasks.getTask(id).status === 'completed', 'publish')
  const cancelled = dispatch()
  await until(() => attempts.length === 10, 'cancelled publisher')
  peer.cancelAsyncTask(cancelled)
  attempts[9].gate.resolve()
  await attempts[9].settled.promise
  assert.deepEqual(admitted, [8])
  assert.equal(readFileSync(join(store.ensureManagedWorkspaceDir('bot', dev.id), 'release.log'), 'utf8'), '8\n')
  assert.equal(runtime.tasks.getTask(cancelled).status, 'cancelled')
  assert.equal(peer.tasks.inbox.list().filter(n => n.kind === 'task_completed').length, 1)
})

test('Live progress never publishes credentials split across deltas or raw tool arguments', async t => {
  const token = 'sk-' + 'z'.repeat(900)
  const gate = Promise.withResolvers()
  const started = Promise.withResolvers()
  const finish = Promise.withResolvers()
  const { runtime, store } = deliveryHost(testTempDir(t, 'cete-live-'), async ({ progress, tool }) => {
    progress('Checking\n' + token.slice(0, 10))
    await tool('read', { file_path: token }, async () => {
      started.resolve()
      await gate.promise
    })
    progress(token.slice(10))
    progress('\npassword:\nzzz-value\nbatch complete')
    await finish.promise
    return 'ok'
  })
  trackDisposable(t, runtime)
  afterTest(t, () => { gate.resolve(); finish.resolve() })
  const bot = store.saveBot({ kind: 'bot', name: 'Worker', mode: 'agent' })
  const { id } = runtime.dispatchAsyncTask({ ownerIdOrName: bot.id, objective: 'check' })
  await started.promise
  const live = () => runtime.attachLiveProgress([runtime.tasks.getTask(id)])[0].liveProgress
  assert.equal(live().recentSteps[0].name, 'read')
  assert.doesNotMatch(JSON.stringify(live()), /zzz|file_path/)
  gate.resolve()
  await until(() => live()?.recentSteps[0].status === 'done', 'tool result')
  assert.doesNotMatch(JSON.stringify(live()), /zzz|file_path/)
  assert.match(live().previewText, /batch complete/)
  finish.resolve()
  await until(() => runtime.tasks.getTask(id).status === 'completed', 'completion')
})
