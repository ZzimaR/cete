import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { createCeteFetchRoutes } from '../packages/dsh-plugin/lib/index.js'
import { deliveryHost } from './fixtures/delivery-host.mjs'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

async function until(check) {
  const limit = Date.now() + 6000
  while (!check()) {
    if (Date.now() > limit) assert.fail('Timed out: ' + check)
    await delay(10)
  }
}

test('An unverified release cannot publish, bypass review on takeover, or mutate the approved artifact', async t => {
  const dir = testTempDir(t, 'cete-proof-')
  const actions = []
  const execute = async ({ cwd, prompt, tool }) => {
    const file = join(cwd, 'manifest.json')
    if (prompt.includes('inspect package')) {
      actions.push('inspect')
      assert.match(prompt, /Read-only review/)
      for (const name of ['write', 'apply_patch', 'bash', 'run_code', 'unknown_plugin']) {
        await assert.rejects(tool(name, {}, async () => writeFileSync(file, 'overwritten')), /只读复核/)
      }
      return tool('read', { file_path: 'manifest.json' }, async () => readFileSync(file, 'utf8'))
    }
    actions.push('build')
    const release = actions.length === 1 ? 'draft' : 'signed'
    await tool('write', { file_path: 'manifest.json' }, async () => writeFileSync(file, release))
    return 'All tests passed'
  }
  const { runtime, store } = deliveryHost(dir, execute)
  trackDisposable(t, runtime)
  const peer = trackDisposable(t, deliveryHost(dir, execute).runtime)
  const members = ['Build', 'Audit'].map(name => store.saveBot({ name, kind: 'bot', mode: 'agent' }))
  const room = store.saveBot({ name: 'Release', kind: 'room', memberIds: members.map(b => b.id) })
  const file = join(store.ensureManagedWorkspaceDir('room', room.id), 'manifest.json')
  const input = { ownerIdOrName: members[0].id, conversationId: room.id, objective: 'build package', verifierId: 'signature.v1' }
  const verify = () => readFileSync(file, 'utf8') === 'signed' ? { ok: true } : { ok: false, reason: 'signature missing' }
  assert.throws(() => runtime.dispatchAsyncTask(input), /未注册/)
  runtime.registerTaskVerifier(input.verifierId, verify)
  const build = runtime.dispatchAsyncTask(input).id
  const route = createCeteFetchRoutes(runtime).find(r => r.path === '/api/cete/tasks')
  const response = await route.fetch(new Request('http://local/api/cete/tasks', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'create', ownerIdOrName: members[1].id, conversationId: room.id,
      objective: 'inspect package', dependsOnTaskIds: [build], inspectOnly: true,
    }),
  }))
  const review = (await response.json()).task.id
  const task = id => peer.tasks.getTask(id)
  await until(() => task(build).pauseReason === 'verification')
  assert.equal(task(review).status, 'waiting')
  assert.equal(task(build).result, undefined)
  assert.equal(store.getMessages(room.id).length, 0)
  assert.equal(task(review).inspectOnly, true)
  assert.match(peer.tasks.inbox.list()[0].body, /signature missing/)
  peer.setTaskPaused(build, false)
  await until(() => task(build).pauseReason === 'verification')
  assert.deepEqual(actions, ['build'])
  assert.equal(task(build).verifierId, input.verifierId)
  peer.registerTaskVerifier(input.verifierId, verify)
  peer.setTaskPaused(build, false)
  await until(() => task(review).status === 'completed')
  assert.equal(task(review).result, 'signed')
  assert.deepEqual(actions, ['build', 'build', 'inspect'])
  assert.equal(peer.tasks.inbox.list().filter(n => n.kind === 'task_completed').length, 2)
})

test('Late verdicts cannot outrun guidance, remote cancellation, or verifier failure', async t => {
  const dir = testTempDir(t, 'cete-verdict-')
  const { runtime, store } = deliveryHost(dir, async ({ prompt }) => prompt.includes('second draft') ? 'updated' : 'original')
  trackDisposable(t, runtime)
  const peer = trackDisposable(t, deliveryHost(dir, async () => 'unused').runtime)
  const owner = store.saveBot({ name: 'Editor', kind: 'bot', mode: 'agent' })
  const checks = []
  runtime.registerTaskVerifier('editor', ({ result }) => {
    const gate = Promise.withResolvers()
    checks.push({ result, gate })
    return gate.promise
  })
  const launch = () => runtime.dispatchAsyncTask({ ownerIdOrName: owner.id, objective: 'draft', verifierId: 'editor' }).id
  const task = id => peer.tasks.getTask(id)
  for (const ok of [true, false]) {
    const count = checks.length
    const id = launch()
    await until(() => checks.length > count)
    assert.equal(peer.tasks.markCompleted(id, 'bypass').status, 'running')
    assert.equal(peer.tasks.runs.finish(id, task(id).runnerId, '', 'bypass'), undefined)
    peer.steerAsyncTask(id, 'second draft')
    checks[count].gate.resolve({ ok, reason: 'stale' })
    await until(() => checks.length === count + 2)
    assert.equal(checks[count + 1].result, 'updated')
    checks[count + 1].gate.resolve({ ok: true })
    await until(() => task(id).status === 'completed')
    assert.equal(task(id).result, 'updated')
  }
  const cancelled = launch()
  await until(() => checks.length === 5)
  peer.cancelAsyncTask(cancelled)
  checks[4].gate.resolve({ ok: true })
  const broken = launch()
  await until(() => checks.length === 6)
  checks[5].gate.reject(new Error('sensitive internals'))
  await until(() => task(broken).pauseReason === 'verification')
  assert.equal(task(cancelled).status, 'cancelled')
  const notices = peer.tasks.inbox.list()
  assert.equal(notices.filter(n => n.kind === 'task_completed').length, 2)
  assert.doesNotMatch(JSON.stringify(notices), /sensitive internals|stale/)
})

test('Acceptance plan, corrections and approved text versions survive takeover without repeating an exhausted retry', async t => {
  const dir = testTempDir(t, 'cete-versions-')
  const prompts = []
  let body = 'stale'
  const run = async ({ cwd, prompt, tool }) => {
    prompts.push(prompt)
    await tool('write', { file_path: 'inventory.csv' }, async () => writeFileSync(join(cwd, 'inventory.csv'), body))
    return 'Candidate ' + prompts.length
  }
  const { runtime, store } = deliveryHost(dir, run)
  trackDisposable(t, runtime)
  const bot = store.saveBot({ name: 'Inventory', kind: 'bot', mode: 'agent' })
  const file = join(store.ensureManagedWorkspaceDir('bot', bot.id), 'inventory.csv')
  const input = { ownerIdOrName: bot.id, verifierId: 'inventory-v1', objective: 'Import stock' }
  let plans = 0
  const verify = ({ task }) => {
    const current = readFileSync(file, 'utf8')
    if (current === 'stale') {
      body = '库存,42'
      return { ok: false, retryable: true, reason: 'Wrong quantity password=private_fixture_123' }
    }
    if (current === 'bad') return { ok: false, retryable: true, reason: 'Bad receipt' }
    return { ok: true, artifacts: { 'inventory.csv': current }, evidence: task.objective + ' reconciled' }
  }
  runtime.registerTaskVerifier(input.verifierId, verify, {
    criteria: objective => { plans++; return [objective + ' must balance'] }, maxReworks: 1,
  })
  const initial = runtime.dispatchAsyncTask(input)
  assert.deepEqual(initial.acceptance.criteria, ['Import stock must balance'])
  await until(() => runtime.tasks.getTask(initial.id).status === 'completed')
  assert.equal(prompts.length, 2)
  assert.match(prompts[1], /Wrong quantity/)
  assert.doesNotMatch(prompts[1], /private_fixture/)
  const accepted = runtime.tasks.getTask(initial.id)
  assert.equal(accepted.result, 'Candidate 2')
  assert.equal(accepted.acceptance.manifest[0].bytes, Buffer.byteLength(body))
  assert.equal(accepted.acceptance.evidence, 'Import stock reconciled')
  assert.equal(accepted.acceptance.reworks.length, 1)
  assert.equal(runtime.tasks.inbox.list().length, 1)
  body = 'bad'
  const next = runtime.dispatchAsyncTask({ ...input, objective: 'Revise stock', dependsOnTaskIds: [initial.id] })
  await until(() => runtime.tasks.getTask(next.id).pauseReason === 'verification')
  const peer = trackDisposable(t, deliveryHost(dir, run).runtime)
  peer.registerTaskVerifier(input.verifierId, verify, {
    criteria: () => { throw new Error('must not replan a running task') }, maxReworks: 3,
  })
  assert.equal(peer.tasks.runs.artifacts(next.id), undefined)
  assert.equal(readFileSync(file, 'utf8'), 'bad')
  assert.equal(peer.tasks.runs.artifacts(initial.id)['inventory.csv'], '库存,42')
  assert.match(prompts[2], /Import stock reconciled/)
  const route = createCeteFetchRoutes(peer).find(r => r.path === '/api/cete/tasks')
  const download = (taskId, conversationId) => route.fetch(new Request(
    'http://local/api/cete/tasks?' + new URLSearchParams({ acceptedVersion: taskId, conversationId }),
  ))
  assert.equal((await download(initial.id, 'other-room')).status, 404)
  assert.equal((await download(next.id, bot.id)).status, 404)
  const version = await (await download(initial.id, bot.id)).json()
  assert.deepEqual(version.manifest, accepted.acceptance.manifest)
  assert.equal(version.artifacts['inventory.csv'], '库存,42')
  peer.setTaskPaused(next.id, false)
  await until(() => peer.tasks.getTask(next.id).pauseReason === 'verification')
  assert.equal(prompts.length, 5)
  assert.match(prompts.at(-1), /Revise stock must balance/)
  assert.match(prompts.at(-1), /Bad receipt/)
  assert.equal(peer.tasks.getTask(next.id).acceptance.reworks.length, 1)
  body = '库存,43'
  peer.setTaskPaused(next.id, false)
  await until(() => peer.tasks.getTask(next.id).status === 'completed')
  assert.equal(plans, 2)
  assert.equal(peer.tasks.runs.artifacts(next.id)['inventory.csv'], '库存,43')
  assert.equal(runtime.tasks.runs.artifacts(initial.id)['inventory.csv'], '库存,42')
  peer.tasks.database.prepare('UPDATE accepted_artifacts SET payload = ? WHERE task_id = ?')
    .run(JSON.stringify({ 'inventory.csv': 'corrupt' }), initial.id)
  assert.throws(() => runtime.tasks.runs.artifacts(initial.id), /校验失败/)
  assert.equal(runtime.tasks.deleteTask(initial.id), true)
  assert.equal(peer.tasks.runs.artifacts(initial.id), undefined)
  assert.equal(peer.tasks.runs.artifacts(next.id)['inventory.csv'], '库存,43')
})

test('Archive failure rolls back completion and never publishes secrets or replays non-retryable work', async t => {
  const dir = testTempDir(t, 'cete-atomic-')
  let runs = 0
  const { runtime, store } = deliveryHost(dir, async () => 'proposal ' + ++runs)
  trackDisposable(t, runtime)
  const bot = store.saveBot({ name: 'Writer', kind: 'bot', mode: 'agent' })
  let verdict = { ok: true, artifacts: { doc: 'password=private_fixture_123' } }
  runtime.registerTaskVerifier('doc', () => verdict, { criteria: () => ['Deliver approved text'], maxReworks: 3 })
  const id = runtime.dispatchAsyncTask({ ownerIdOrName: bot.id, objective: 'document', verifierId: 'doc' }).id
  const paused = () => runtime.tasks.getTask(id).pauseReason === 'verification'
  await until(paused)
  runtime.tasks.database.exec("CREATE TRIGGER simulate_full BEFORE INSERT ON accepted_artifacts BEGIN SELECT RAISE(ABORT,'full'); END")
  verdict = { ok: true, artifacts: { doc: 'approved' } }
  runtime.setTaskPaused(id, false)
  await until(paused)
  assert.equal(runtime.tasks.getTask(id).result, undefined)
  runtime.tasks.database.exec('DROP TRIGGER simulate_full')
  verdict = { ok: false, reason: 'requires human review' }
  runtime.setTaskPaused(id, false)
  await until(paused)
  assert.equal(runs, 3)
  assert.equal(runtime.tasks.runs.artifacts(id), undefined)
  assert.equal(store.getMessages(bot.id).length, 0)
  assert.equal(runtime.tasks.inbox.list().some(n => n.kind === 'task_completed'), false)
  assert.doesNotMatch(JSON.stringify(runtime.tasks.inbox.list()), /private_fixture/)
})

test('A whole-delivery vocabulary survives takeover, blocks malformed output and never implies factual acceptance', async t => {
  const dir = testTempDir(t, 'cete-result-lines-')
  const choices = ['发布', '退回翻译', '退回排版']
  const prompts = []
  const replies = [
    '**发布**\n排版已看过。',
    '发布 首页\n发布 附录',
    '退回排版\r\n附录的脚注覆盖了表格。',
  ]
  const execute = async ({ prompt }) => {
    prompts.push(prompt)
    if (prompt.includes('send proof')) return 'Delivered'
    if (prompt.includes('second edition')) return '发布\n所有页都可读。'
    return replies.shift()
  }
  const { runtime, store } = deliveryHost(dir, execute)
  trackDisposable(t, runtime)
  const peer = trackDisposable(t, deliveryHost(dir, execute).runtime)
  const members = ['Proofreader', 'Publisher'].map(name => store.saveBot({ name, mode: 'agent' }))
  const room = store.saveBot({ name: 'Proofs', kind: 'room', memberIds: members.map(b => b.id) })
  const input = { ownerIdOrName: members[0].id, conversationId: room.id, objective: 'review translated booklet', inspectOnly: true }
  for (const bad of [[], '发布', [null], ['a', 'a'], ['a\nb'], ['a ', 'b'], ['x'.repeat(161)], ['sk-' + 'a'.repeat(36)]]) {
    assert.throws(() => runtime.dispatchAsyncTask({ ...input, firstLineChoices: bad }), /首行/)
  }
  const { id } = runtime.dispatchAsyncTask({ ...input, firstLineChoices: choices })
  const next = runtime.dispatchAsyncTask({ ...input, ownerIdOrName: members[1].id, dependsOnTaskIds: [id], objective: 'send proof' })
  const current = () => peer.tasks.getTask(id)
  await until(() => current().pauseReason === 'verification')
  assert.deepEqual(current().acceptance.firstLineChoices, choices)
  assert.equal(prompts.length, 1)
  assert.equal(current().result, undefined)
  assert.equal(peer.tasks.getTask(next.id).status, 'waiting')
  peer.setTaskPaused(id, false)
  await until(() => current().pauseReason === 'verification' && prompts.length === 2)
  assert.equal(store.getMessages(room.id).length, 0)
  assert.equal(peer.tasks.getTask(next.id).status, 'waiting')
  peer.setTaskPaused(id, false)
  await until(() => peer.tasks.getTask(next.id).status === 'completed')
  assert.equal(current().result, '退回排版\r\n附录的脚注覆盖了表格。')
  assert.ok(prompts.slice(0, 3).every(p => p.includes(JSON.stringify(choices))))
  assert.ok(!prompts[3].includes(JSON.stringify(choices)))
  let verified = 0
  peer.registerTaskVerifier('proof.v1', () => {
    verified++
    return { ok: false, reason: 'Footnotes still overlap' }
  }, { criteria: () => ['Check all footnotes'] })
  const other = peer.dispatchAsyncTask({ ...input, objective: 'second edition', firstLineChoices: choices, verifierId: 'proof.v1' })
  await until(() => peer.tasks.getTask(other.id).pauseReason === 'verification')
  assert.equal(verified, 1)
  assert.ok(prompts.at(-1).includes('Check all footnotes'))
  assert.equal(peer.tasks.getTask(other.id).result, undefined)
})

test('Chat delivery preserves the original text, including the header, and ignores unrelated objects', async () => {
  const { renderChatDelivery, resultHeading } = await import('../packages/core/src/tasks/acceptance.ts')
  const body = 'The instrument did not return any readings.\nThe prior PROCEED decision is obsolete.'
  for (const deliverable of [
    'DEFER\n\n' + body, 'PROCEED', 'SEND BACK\r\n  - ' + body,
    'bin,units\nU,3', '  leading whitespace', '{"heading":"A","body":"B"}',
    ...Array.from({ length: 128 }, (_, i) => `vote ${i}\n${' '.repeat(i % 20)}| #${i} | \\ "`),
  ]) {
    const envelope = JSON.stringify({ evidence: 'verified', deliverable })
    assert.equal(renderChatDelivery(envelope), deliverable)
    const fenced = '```json\r\n' + envelope + '\r\n```'
    assert.equal(renderChatDelivery(fenced), deliverable)
    for (const other of ['example:\n' + fenced, fenced + '\nmore', fenced + '\n' + fenced, fenced.replace('json', 'js')]) {
      assert.equal(renderChatDelivery(other), other)
    }
  }
  for (const text of [
    '{"deliverable":"DEFER"}', '{"deliverable":"DEFER","evidence":1}', '{"deliverable":"DEFER","evidence":"","extra":0}',
    '{"body":"PROCEED","heading":"*DEFER*"}', '{"body":"PROCEED"}', '{"heading":"DEFER"}',
    '{"heading":"DEFER","body":42}', '{"body":"ok","heading":"DEFER","note":"extra"}',
    'null', 'DEFER until Monday', '**SEND BACK**', 'PROCEED\r\n' + body,
  ]) assert.equal(renderChatDelivery(text), text)
  assert.equal(resultHeading('SEND BACK\r\n' + body), 'SEND BACK')
})

test('Long assignments keep their final constraints and every waiting handoff across hosts', async t => {
  const dir = testTempDir(t, 'cete-long-input-')
  const { runtime, store } = deliveryHost(dir, async () => assert.fail('deferred work must not start'))
  trackDisposable(t, runtime)
  const peer = trackDisposable(t, deliveryHost(dir, async () => assert.fail('unexpected pickup')).runtime)
  const member = store.saveBot({ name: 'Editor', mode: 'agent' })
  const objective = 'Latest revision\n'.repeat(1100) + 'Do not publish.'
  const work = { ownerIdOrName: member.id, objective, deferStart: true }
  const first = runtime.dispatchAsyncTask(work)
  const next = runtime.dispatchAsyncTask({ ...work, dependsOnTaskIds: [first.id] })
  assert.equal(peer.tasks.getTask(first.id).objective, objective)
  const notes = ['A'.repeat(1800) + ' final A', 'B'.repeat(1800) + ' final B']
  runtime.tasks.appendObjectiveNote(next.id, notes[0])
  peer.tasks.appendObjectiveNote(next.id, notes[1])
  assert.equal(runtime.tasks.getTask(next.id).objective, [objective, ...notes].join('\n\n'))
  const veryLong = runtime.dispatchAsyncTask({ ...work, objective: objective.repeat(5) })
  assert.equal(peer.tasks.getTask(veryLong.id).objective, objective.repeat(5))
  assert.equal(runtime.tasks.listTasks({}).length, 3)
})

test('Both tool carriers share delegation fields and the plain-task path needs no result protocol', async () => {
  const { acceptanceContext } = await import('../packages/core/src/tasks/acceptance.ts')
  const { delegationOptions } = await import('../packages/core/src/collaboration/turn-tools.ts')
  const { chatToolSchema, delegationTool } = await import('../packages/core/src/collaboration/tool-schemas.ts')
  const schema = chatToolSchema(delegationTool).parameters
  for (const [key, { required, ...field }] of Object.entries(delegationTool.parameters)) {
    assert.equal(schema.required.includes(key), !!required)
    assert.deepEqual(schema.properties[key], field)
  }
  assert.equal(acceptanceContext(undefined, true, false), '')
  assert.equal(acceptanceContext(undefined, false, true), '')
  // An assigned reviewer checks the work, so the worker must not append its own review.
  const reviewed = { reviewer: { botId: 'r' }, criteria: [], reviews: [], reworks: [] }
  assert.match(acceptanceContext(reviewed), /Another member reviews this independently/)
  assert.doesNotMatch(acceptanceContext(reviewed, false, true), /Another member reviews this independently/)
  assert.equal(delegationOptions({ firstLineChoices: [] }).firstLineChoices, undefined)
  assert.equal(delegationOptions({ inspectOnly: true }).inspectOnly, true)
  assert.throws(() => delegationOptions({ inspectOnly: 'true' }), /boolean/)
  assert.throws(() => delegationOptions({ firstLineChoices: 'OK' }), /array/)
  assert.deepEqual(delegationOptions({ dependsOnTaskIds: ['one', 'two'] }).dependsOnTaskIds, ['one', 'two'])
})

test('Malformed task constraints never start a writable or independent task', async t => {
  const { runtime, store } = deliveryHost(testTempDir(t, 'cete-options-'), async () => 'unexpected')
  trackDisposable(t, runtime)
  const owner = store.saveBot({ name: 'Reviewer', kind: 'bot', mode: 'agent' })
  const route = createCeteFetchRoutes(runtime).find(r => r.path === '/api/cete/tasks')
  for (const bad of [{ firstLineChoices: [] }, { inspectOnly: 'true' }, { inspectOnly: null }, { dependsOnTaskIds: 'upstream' }, { dependsOnTaskIds: [' '] }]) {
    const response = await route.fetch(new Request('http://local/api/cete/tasks', {
      method: 'POST', body: JSON.stringify({ action: 'create', ownerIdOrName: owner.id, objective: 'audit', ...bad }),
    }))
    assert.equal(response.status, 400)
  }
  assert.equal(runtime.tasks.listTasks().length, 0)
})

test('Partial review can inspect completed siblings but cannot write or launch a shell', async t => {
  const checks = []
  const { runtime, store } = deliveryHost(testTempDir(t, 'cete-partial-'), async ({ tool, prompt }) => {
    for (const name of ['write', 'bash', 'cete_dm', 'cete_delegate_async']) {
      await assert.rejects(tool(name, {}, async () => 'unexpected'), /只读复核/)
      checks.push(name)
    }
    return prompt
  })
  trackDisposable(t, runtime)
  const [lead, dev, qa] = ['Lead', 'Dev', 'QA'].map(name => store.saveBot({ name, kind: 'bot', mode: 'agent' }))
  const room = store.saveBot({ name: 'Delivery', kind: 'room', memberIds: [lead.id, dev.id, qa.id] })
  const input = { conversationId: room.id, chainId: 'parallel', notifyBotId: lead.id, objective: 'stage', deferStart: true }
  const first = runtime.dispatchAsyncTask({ ...input, ownerIdOrName: dev.id })
  runtime.tasks.markCompleted(first.id, 'completed evidence')
  const last = runtime.dispatchAsyncTask({ ...input, ownerIdOrName: qa.id })
  runtime.cancelAsyncTask(last.id)
  const review = () => runtime.tasks.listTasks({ ownerId: lead.id })[0]
  await until(() => ['completed', 'failed'].includes(review()?.status))
  assert.equal(review().status, 'completed', review().error)
  assert.equal(review().inspectOnly, true)
  assert.deepEqual(review().dependsOnTaskIds, [first.id])
  assert.equal(review().parentTaskId, undefined)
  assert.equal(checks.length, 4)
})

test('An expired runner cannot revive its lease before reconciliation', t => {
  const { runtime, store } = deliveryHost(testTempDir(t, 'cete-expired-'), async () => 'unused')
  trackDisposable(t, runtime)
  const bot = store.saveBot({ name: 'Dev', kind: 'bot', mode: 'agent' })
  const { id } = runtime.dispatchAsyncTask({ ownerIdOrName: bot.id, objective: 'stage', deferStart: true })
  const { tasks } = runtime
  tasks.runs.claim(id, 'old', Date.now() + 30000)
  assert.equal(tasks.runs.renewLease(id, 'old', Date.now() + 60000), true)
  assert.equal(tasks.runs.saveCheckpoint(id, 'old', 'valid'), true)
  tasks.database.prepare('UPDATE collab_tasks SET lease_expires_at_ms = ? WHERE id = ?').run(Date.now() - 1, id)
  assert.equal(tasks.runs.renewLease(id, 'old', Date.now() + 60000), false)
  assert.equal(tasks.runs.saveCheckpoint(id, 'old', 'stale'), false)
  assert.equal(tasks.runs.finish(id, 'old', '', 'stale'), undefined)
  tasks.reconcileInterruptedTasks()
  assert.equal(tasks.getTask(id).pauseReason, 'interrupted')
  assert.equal(tasks.runs.resume(id), true)
  assert.equal(tasks.runs.claim(id, 'new', Date.now() + 60000).checkpoint, 'valid')
})

test('Deleting a cancelled sibling preserves read-only review across hosts until chain cleanup', async t => {
  const dir = testTempDir(t, 'cete-deleted-stage-')
  const { runtime, store } = deliveryHost(dir, async () => 'done')
  trackDisposable(t, runtime)
  const [lead, dev, qa] = ['Lead', 'Dev', 'QA'].map(name => store.saveBot({ name, kind: 'bot', mode: 'agent' }))
  const room = store.saveBot({ name: 'Delivery', kind: 'room', memberIds: [lead.id, dev.id, qa.id] })
  const input = { conversationId: room.id, chainId: 'parallel', notifyBotId: lead.id, objective: 'stage', deferStart: true }
  const first = runtime.dispatchAsyncTask({ ...input, ownerIdOrName: dev.id })
  const last = runtime.dispatchAsyncTask({ ...input, ownerIdOrName: qa.id })
  runtime.cancelAsyncTask(first.id)
  assert.equal(runtime.tasks.deleteTask(first.id), true)
  const peer = trackDisposable(t, deliveryHost(dir, async () => 'done').runtime)
  assert.equal(peer.tasks.hasDeletedCancellation(lead.id, input.chainId), false)
  peer.recoverTasks()
  const review = () => peer.tasks.listTasks({ ownerId: lead.id })[0]
  await until(() => review()?.status === 'completed')
  assert.equal(review().inspectOnly, true)
  assert.deepEqual(review().dependsOnTaskIds, [last.id])
  assert.equal(peer.tasks.deleteTask(last.id), true)
  assert.equal(peer.tasks.hasDeletedCancellation(room.id, input.chainId), true)
  assert.equal(peer.tasks.deleteTask(review().id), true)
  assert.equal(peer.tasks.hasDeletedCancellation(room.id, input.chainId), false)
})

test('Queued handoffs retain the full parent delivery until the child settles', async t => {
  const { runtime, store } = deliveryHost(testTempDir(t, 'cete-handoff-source-'), async () => 'done')
  trackDisposable(t, runtime)
  const [dev, qa] = ['Dev', 'QA'].map(name => store.saveBot({ name, kind: 'bot', mode: 'agent' }))
  const room = store.saveBot({ name: 'Delivery', kind: 'room', memberIds: [dev.id, qa.id] })
  const { id } = runtime.dispatchAsyncTask({ conversationId: room.id, ownerIdOrName: dev.id, objective: 'stage', deferStart: true })
  const text = 'x'.repeat(7000) + 'END'
  const parent = runtime.tasks.markCompleted(id, text)
  const release = runtime.scheduler.tryAcquire(qa)
  const child = () => runtime.tasks.listTasks({ ownerId: qa.id })[0]
  try {
    runtime.background.advance(parent, dev, { text, handoffTargets: [qa] }, true)
    assert.equal(child().status, 'pending')
    assert.equal(child().parentTaskId, id)
    assert.ok(!child().objective.includes('END'))
    assert.deepEqual(child().dependsOnTaskIds, [id])
    assert.ok(!child().objective.includes('x'.repeat(100)))
    assert.throws(() => runtime.tasks.deleteTask(id), /未结束的下游依赖/)
    assert.equal(runtime.tasks.readText(id, room.id, 'result', 7000).text, 'END')
  } finally {
    release()
  }
  await until(() => child()?.status === 'completed')
  assert.equal(runtime.tasks.deleteTask(id), true)
})
