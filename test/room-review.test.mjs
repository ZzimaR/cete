import assert from 'node:assert/strict'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { deliveryHost } from './fixtures/delivery-host.mjs'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

async function until(check) {
  const limit = Date.now() + 8000
  while (!check()) {
    if (Date.now() > limit) assert.fail('Timed out: ' + check)
    await delay(10)
  }
}

function setup(t, execute, jobs) {
  const dir = testTempDir(t, 'cete-room-review-')
  const { runtime, store } = deliveryHost(dir, execute, jobs)
  trackDisposable(t, runtime)
  const [worker, reviewer, other] = ['Writer', 'Editor', 'Reader'].map(name =>
    store.saveBot({ name, kind: 'bot', mode: 'agent' }))
  const room = store.saveBot({ name: 'Desk', kind: 'room', memberIds: [worker.id, reviewer.id] })
  const input = { ownerIdOrName: worker.id, reviewerId: reviewer.id, objective: 'write memo', conversationId: room.id }
  return { runtime, store, room, input, worker, reviewer, other, dir }
}

const accepted = JSON.stringify({ decision: 'accept', evidence: 'All three dates match the calendar.' })
const returned = JSON.stringify({ decision: 'return', evidence: 'Missing July 2.' })

test('HTTP dependency chains wait for independent review before releasing successors', async t => {
  const { createCeteFetchRoutes } = await import('../lib/index.js')
  let release
  const gate = new Promise(resolve => { release = resolve })
  t.after(() => release())
  let reviewing = false
  const { runtime, store, room, reviewer, worker, other } = setup(t, async ({ prompt }) => {
    if (prompt.includes('[独立只读验收]')) {
      reviewing = true
      await gate
      return accepted
    }
    return 'Calendar with three dates.'
  })
  store.saveBot({ ...room, memberIds: [...room.memberIds, other.id] })
  const route = createCeteFetchRoutes(runtime).find(r => r.path === '/api/cete/tasks')
  async function create(params) {
    const res = await route.fetch(new Request('http://localhost/api/cete/tasks', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'create', conversationId: room.id, objective: 'check dates', ...params }),
    }))
    const body = await res.json()
    assert.equal(res.status, 200, JSON.stringify(body))
    return body.task
  }
  const a = await create({ ownerIdOrName: worker.id, reviewerId: reviewer.id, reviewReworks: 0 })
  assert.equal(a.acceptance.maxReworks, 0)
  await until(() => reviewing)
  const b = await create({ ownerIdOrName: other.id, dependsOnTaskIds: [a.id] })
  assert.equal(b.status, 'waiting')
  release()
  await until(() => runtime.tasks.getTask(b.id).status === 'completed')
  assert.equal(runtime.tasks.getTask(a.id).acceptance.reviews[0].outcome, 'accepted')
})

test('Downstream review identifies the current objective separately from upstream references', async t => {
  let votePrompt
  const { runtime, input } = setup(t, async ({ prompt }) => {
    if (prompt.includes('[独立只读验收]')) {
      votePrompt = prompt
      return accepted
    }
    return 'ok'
  })
  const first = runtime.dispatchAsyncTask({ ...input, reviewerId: undefined, objective: 'stage two' })
  await until(() => runtime.tasks.getTask(first.id).status === 'completed')
  const next = runtime.dispatchAsyncTask({ ...input, dependsOnTaskIds: [first.id], objective: 'stage three' })
  await until(() => runtime.tasks.getTask(next.id).status === 'completed')
  assert.ok(votePrompt.includes('"taskId":"' + next.id + '","objective":"stage three"'))
  assert.ok(votePrompt.includes('[上游参考]') && votePrompt.includes(first.id))
  assert.ok(votePrompt.endsWith(next.id + '，以本次 objective 和补充要求为准。'))
  assert.doesNotMatch(votePrompt, /原文引用|摘要不能代替原文/)
})

test('Room review sends only one task and only publishes the revised delivery', async t => {
  const calls = []
  const { runtime, store, room, reviewer } = setup(t, async ({ prompt, tool }) => {
    calls.push(prompt)
    if (prompt.includes('[独立只读验收]')) {
      for (const name of ['write', 'bash', 'cete_delegate_async', 'cete_dm', 'cete_handoff']) {
        await assert.rejects(tool(name, {}, async () => assert.fail('unexpected tool')), /只读复核/)
      }
      return prompt.includes('updated memo') ? accepted : returned
    }
    return prompt.includes('Missing July 2.') ? 'updated memo' : 'first draft'
  })
  const message = { id: 'review-request', dispatchMode: 'review', text: '@Writer @Editor write memo', attachmentIds: [], fileNames: [] }
  runtime.outbox.submit(room.id, message)
  assert.throws(() => runtime.outbox.submit(room.id, { ...message, reviewReworks: 2 }), /编号/)
  await until(() => runtime.tasks.listTasks()[0]?.status === 'completed')
  const [task] = runtime.tasks.listTasks()
  assert.equal(runtime.tasks.listTasks().length, 1)
  assert.equal(task.objective, 'write memo')
  assert.equal(task.acceptance.reviewer.id, reviewer.id)
  assert.equal(calls.length, 4)
  assert.equal(task.result, 'updated memo')
  assert.deepEqual(task.acceptance.reviews.map(r => r.outcome), ['returned', 'accepted'])
  assert.equal(task.acceptance.reviews[0].preview, 'first draft')
  assert.equal(task.acceptance.reworks.length, 1)
  assert.deepEqual(runtime.tasks.getAcceptedArtifacts(task.id), { 'delivery.txt': 'updated memo' })
  const request = store.getMessages(room.id).find(m => m.role === 'user')
  assert.equal(task.acceptance.requestMessageId, request.id)
  assert.equal(request.text, message.text)
  const messages = store.getMessages(room.id).map(m => m.text).join('\n')
  assert.doesNotMatch(messages, /first draft/)
  assert.match(messages, /@Editor 已只读验收/)
  assert.equal(runtime.tasks.listInbox().filter(i => i.kind === 'task_completed').length, 1)
  const { createCeteFetchRoutes } = await import('../lib/index.js')
  const route = createCeteFetchRoutes(runtime).find(r => r.path === '/api/cete/tasks')
  const read = () => route.fetch(new Request(`http://localhost/api/cete/tasks?reviewTask=${task.id}&conversationId=${room.id}`))
  store.appendMessage(room.id, { role: 'user', text: 'unrelated follow-up' })
  const receipt = await read()
  assert.equal(receipt.headers.get('Cache-Control'), 'no-store')
  assert.equal((await receipt.json()).requestText, message.text)
  store.deleteMessage(room.id, request.id)
  const afterDeletion = await (await read()).json()
  assert.equal(afterDeletion.requestText, undefined)
  assert.equal(afterDeletion.task.acceptance.reviews.length, 2)
})

test('Review assignment rejects ambiguous names, self review, nonmembers and invalid limits before execution', async t => {
  const { runtime, room, input, worker, other } = setup(t, () => assert.fail('unexpected execution'))
  for (const text of ['@Writer @Writer memo', '@Writer memo @Editor', '@Writer @Editor', '@Writer @Reader memo']) {
    assert.throws(() => runtime.outbox.submit(room.id, { id: 'invalid-review', text, dispatchMode: 'review', attachmentIds: [], fileNames: [] }))
  }
  for (const reviewerId of [worker.id, other.id, room.id, 'missing']) {
    assert.throws(() => runtime.dispatchAsyncTask({ ...input, reviewerId }), /验收人/)
  }
  for (const reviewReworks of [-1, 4, 1.5]) assert.throws(() => runtime.dispatchAsyncTask({ ...input, reviewReworks }))
  assert.equal(runtime.tasks.listTasks().length, 0)
})

test('A malformed verdict retries only the reader, without repeating a command or spending a revision', async t => {
  let workers = 0, votes = 0
  const { runtime, input } = setup(t, async ({ prompt, tool, cwd }) => {
    if (prompt.includes('[独立只读验收]')) {
      votes++
      if (votes === 1) return '{"decision":"accept","evidence":["ambiguous"]}'
      assert.match(prompt, /上次回复格式无效/)
      return accepted
    }
    workers++
    await tool('pwsh', { command: 'node check.js' }, async () => ({
      value: { kind: 'foreground', cwd, exitCode: 0 },
    }))
    return 'Calendar'
  })
  const id = runtime.dispatchAsyncTask({ ...input, objective: 'dates\n验收命令：node check.js', reviewReworks: 0 }).id
  await until(() => runtime.tasks.getTask(id).status === 'completed')
  assert.equal(workers, 1)
  assert.equal(votes, 2)
  assert.equal(runtime.tasks.getTask(id).acceptance.reworks.length, 0)
})

test('Malformed votes and exhausted rework pause without unlocking downstream tasks, manual resume retains history', async t => {
  let vote = 'approved'
  const { runtime, input } = setup(t, async ({ prompt }) => prompt.includes('[独立只读验收]') ? vote : 'memo')
  const id = runtime.dispatchAsyncTask({ ...input, reviewReworks: 0 }).id
  const next = runtime.dispatchAsyncTask({ ...input, reviewerId: undefined, dependsOnTaskIds: [id] })
  const task = () => runtime.tasks.getTask(id)
  await until(() => task().status === 'paused')
  assert.equal(task().acceptance.reviews[0].outcome, 'paused')
  vote = returned
  runtime.setTaskPaused(id, false)
  await until(() => task().acceptance.reviews.length === 2)
  assert.equal(task().status, 'paused')
  assert.equal(runtime.tasks.getTask(next.id).status, 'waiting')
  assert.equal(runtime.tasks.getAcceptedArtifacts(id), undefined)
  vote = accepted
  runtime.setTaskPaused(id, false)
  await until(() => runtime.tasks.getTask(next.id).status === 'completed')
  assert.deepEqual(task().acceptance.reviews.map(r => r.outcome), ['paused', 'paused', 'accepted'])
})

test('Guidance during background settlement reaches the next worker turn', async t => {
  const waiting = Promise.withResolvers()
  const done = Promise.withResolvers()
  const jobs = {
    get: (id, owner) => ({ id, owner, label: 'check', kind: 'bash', status: 'running' }),
    wait() { waiting.resolve(); return done.promise },
  }
  const { runtime, input } = setup(t, async ({ prompt, tool, cwd }) => {
    if (prompt.includes('[独立只读验收]')) return accepted
    const revised = prompt.includes('new condition')
    await tool('bash', { command: 'check' }, async () => ({ value: revised
      ? { cwd, kind: 'foreground', exitCode: 0 }
      : { cwd, kind: 'background', jobId: 'first' } }))
    return revised ? 'revised' : 'original'
  }, jobs)
  const { id } = runtime.dispatchAsyncTask({ ...input, objective: 'write memo\nCheck command: check' })
  await waiting.promise
  runtime.steerAsyncTask(id, 'new condition')
  done.resolve({ status: 'cancelled' })
  await until(() => ['completed', 'paused'].includes(runtime.tasks.getTask(id).status))
  assert.equal(runtime.tasks.getTask(id).result, 'revised')
})

test('Steering invalidates a pending review and cancellation discards a late approval', async t => {
  const gates = []
  const { runtime, input } = setup(t, async ({ prompt }) => {
    if (!prompt.includes('[独立只读验收]')) return prompt.includes('new condition') ? 'version two' : 'version one'
    const gate = Promise.withResolvers()
    gates.push({ gate, prompt })
    return gate.promise
  })
  const id = runtime.dispatchAsyncTask(input).id
  await until(() => gates.length === 1)
  assert.equal(runtime.getTaskLiveProgress(id).reviewing, true)
  runtime.steerAsyncTask(id, 'new condition')
  gates[0].gate.resolve(accepted)
  await until(() => gates.length === 2)
  assert.match(gates[1].prompt, /version two/)
  assert.equal(runtime.tasks.getTask(id).acceptance.reviews, undefined)
  runtime.cancelAsyncTask(id)
  gates[1].gate.resolve(accepted)
  await delay(50)
  assert.equal(runtime.tasks.getTask(id).status, 'cancelled')
  assert.equal(runtime.tasks.getAcceptedArtifacts(id), undefined)
})

test('Review never forwards suspected credentials or archives them', async t => {
  let calls = 0
  const { runtime, input } = setup(t, async () => {
    calls++
    return 'password=not-a-real-credential'
  })
  const id = runtime.dispatchAsyncTask(input).id
  await until(() => runtime.tasks.getTask(id).status === 'paused')
  assert.equal(calls, 1)
  assert.doesNotMatch(JSON.stringify(runtime.tasks.getTask(id).acceptance), /not-a-real/)
  assert.equal(runtime.tasks.getAcceptedArtifacts(id), undefined)
})

test('A queued review cannot move its checks to a different workspace', async t => {
  let calls = 0
  const { runtime, store, input, room } = setup(t, async () => { calls++; return 'memo' })
  const upstream = runtime.dispatchAsyncTask({ ...input, reviewerId: undefined, deferStart: true })
  const { id } = runtime.dispatchAsyncTask({
    ...input, objective: 'write memo\nCheck command: pnpm test', dependsOnTaskIds: [upstream.id],
  })
  store.saveBot({ ...room, cwd: testTempDir(t, 'cete-other-project-') })
  runtime.tasks.markCompleted(upstream.id, 'ready')
  runtime.recoverTasks()
  await until(() => runtime.tasks.getTask(id).status === 'paused')
  assert.equal(calls, 0)
})

test('Removing a reviewer before a queued task starts prevents worker side effects', async t => {
  let calls = 0
  const { runtime, store, input, worker, other, room } = setup(t, async () => { calls++; return 'memo' })
  const upstream = runtime.dispatchAsyncTask({ ...input, reviewerId: undefined, deferStart: true })
  const id = runtime.dispatchAsyncTask({ ...input, dependsOnTaskIds: [upstream.id] }).id
  store.saveBot({ ...room, memberIds: [worker.id, other.id] })
  runtime.tasks.markCompleted(upstream.id, 'ready')
  runtime.recoverTasks()
  await until(() => runtime.tasks.getTask(id).status === 'paused')
  assert.equal(calls, 0)
})

test('Host checks use the exact native command and current file, reject spoofed stdout, and expose proof only in the right room', async t => {
  const { writeFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const { createCeteFetchRoutes } = await import('../lib/index.js')
  let attempts = 0, reviews = 0, workspace
  const { runtime, room, store, input } = setup(t, async ({ prompt, tool, cwd }) => {
    workspace = cwd
    if (prompt.includes('[独立只读验收]')) {
      reviews++
      assert.match(prompt, /verifiedByHost.*SHA-256.*exit 0/)
      return accepted
    }
    attempts++
    const file = join(cwd, 'memo.txt')
    if (attempts > 1) writeFileSync(file, 'memo')
    await tool('pwsh', { command: 'pnpm test' }, async () => ({
      isError: false, value: { kind: 'foreground', cwd, exitCode: attempts === 2 ? 1 : 0, stdout: 'exit 0' },
    }))
    return 'All tests passed!'
  })
  const id = runtime.dispatchAsyncTask({ ...input, objective: 'write memo\n交付文件：memo.txt\n验收命令：pnpm test', reviewReworks: 2 }).id
  await until(() => runtime.tasks.getTask(id).status === 'completed')
  const task = runtime.tasks.getTask(id)
  assert.equal(attempts, 3)
  assert.equal(reviews, 1)
  assert.match(task.acceptance.reviews[0].reason, /memo.txt/)
  assert.match(task.acceptance.reviews[1].reason, /退出码为 1/)
  assert.match(task.acceptance.reviews[2].proofs[0], /memo.txt · 4 B · SHA-256 [a-f0-9]{64}/)
  assert.equal(store.getMessages(room.id).at(-1).reviewTaskId, id)
  assert.equal(store.getMessages(room.id).at(-1).reviewerBotId, task.acceptance.reviewer.id)
  runtime.dispatchAsyncTask({ ...input, reviewerId: undefined, deferStart: true })
  const route = createCeteFetchRoutes(runtime).find(r => r.path === '/api/cete/tasks')
  const read = query => route.fetch(new Request('http://localhost/api/cete/tasks?' + query))
  assert.equal((await read('reviewTask=' + id + '&conversationId=wrong')).status, 404)
  const valid = await read('reviewTask=' + id + '&conversationId=' + room.id)
  const record = await valid.json()
  assert.equal(record.task.acceptance.reviews.length, 3)
  assert.equal(record.requestText, undefined)
  const preview = file => read('reviewTask=' + id + '&conversationId=' + room.id + '&file=' + encodeURIComponent(file))
  const response = await preview('memo.txt')
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.equal((await response.json()).text, 'memo')
  assert.equal((await (await preview('../memo.txt')).json()).text, null)
  writeFileSync(join(workspace, 'memo.txt'), 'edit')
  assert.equal((await (await preview('memo.txt')).json()).text, null)
  assert.deepEqual((await (await read('reviewsOnly=1')).json()).tasks.map(x => x.id), [id])
})

test('An unobserved command cannot trigger a duplicate run or publish a result', async t => {
  let attempts = 0
  const { runtime, input } = setup(t, async () => {
    attempts++
    return 'pnpm test · exit 0'
  })
  const id = runtime.dispatchAsyncTask({ ...input, objective: 'test\n验收命令：pnpm test', reviewReworks: 2 }).id
  await until(() => runtime.tasks.getTask(id).status === 'paused')
  const task = runtime.tasks.getTask(id)
  assert.equal(attempts, 1)
  assert.equal(task.acceptance.reworks.length, 0)
  assert.match(task.acceptance.reviews[0].reason, /安全重跑/)
})

test('A blocked test subprocess pauses before spending a rework or requesting review', async t => {
  let attempts = 0
  const { runtime, input } = setup(t, async ({ tool, cwd }) => {
    attempts++
    await tool('pwsh', { command: 'node --test' }, async () => ({
      value: { kind: 'foreground', cwd, exitCode: 1, stdout: { text: 'Error: spawn EPERM' } },
    }))
    return 'tests passed'
  })
  const id = runtime.dispatchAsyncTask({ ...input, objective: 'test\n验收命令：node --test', reviewReworks: 2 }).id
  await until(() => runtime.tasks.getTask(id).status === 'paused')
  const task = runtime.tasks.getTask(id)
  assert.equal(attempts, 1)
  assert.equal(task.acceptance.reworks.length, 0)
  assert.match(task.acceptance.reviews[0].reason, /子进程/)
})

test('A file changed during review invalidates approval and blocks publication', async t => {
  const { writeFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const { runtime, input } = setup(t, async ({ prompt, cwd }) => {
    const checking = prompt.includes('[独立只读验收]')
    writeFileSync(join(cwd, 'memo.txt'), checking ? 'later edit' : 'original')
    return checking ? accepted : 'see memo.txt'
  })
  const id = runtime.dispatchAsyncTask({ ...input, objective: 'write memo\nDeliverable file: memo.txt' }).id
  await until(() => runtime.tasks.getTask(id).status === 'paused')
  assert.match(runtime.tasks.getTask(id).acceptance.reviews[0].reason, /发生变化/)
  assert.equal(runtime.tasks.getAcceptedArtifacts(id), undefined)
})

test('A project regression returns to the worker before review and blocks dependent work until both checks pass again', async t => {
  const { writeFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const events = []
  let attempts = 0
  const { runtime, input } = setup(t, async ({ prompt, tool, cwd }) => {
    if (prompt.includes('[独立只读验收]')) {
      events.push('review')
      assert.match(prompt, /unit · exit 0.*integration · exit 0/)
      return accepted
    }
    if (prompt.includes('downstream')) {
      events.push('next')
      return 'done'
    }
    attempts++
    if (attempts === 2) {
      assert.match(prompt, /test_render failed/)
      assert.doesNotMatch(prompt, /sk-abcdefghijklmnopqrst/)
    }
    writeFileSync(join(cwd, 'module.js'), 'v' + attempts)
    for (const command of ['unit', 'integration']) {
      events.push(command)
      const fail = command === 'integration' && attempts === 1
      await tool('pwsh', { command }, async () => ({ value: { kind: 'foreground', cwd,
        exitCode: fail ? 1 : 0, stderr: { text: fail ? 'test_render failed sk-abcdefghijklmnopqrst' : '' } } }))
    }
    return 'done'
  })
  const id = runtime.dispatchAsyncTask({ ...input, objective: '交付文件：module.js\n验收命令：unit\n工程验收：integration' }).id
  const next = runtime.dispatchAsyncTask({ ...input, reviewerId: undefined, objective: 'downstream', dependsOnTaskIds: [id] })
  await until(() => runtime.tasks.getTask(next.id).status === 'completed')
  const { reviews } = runtime.tasks.getTask(id).acceptance
  assert.deepEqual(events, ['unit', 'integration', 'unit', 'integration', 'review', 'next'])
  assert.deepEqual(reviews.map(r => r.outcome), ['returned', 'accepted'])
  assert.notEqual(reviews[0].proofs[0], reviews[1].proofs[0])
  assert.doesNotMatch(JSON.stringify(reviews), /sk-abcdefghijklmnopqrst/)
})

test('A natural room request locks the read-only plan before edits and reuses it after project failures', async t => {
  const { writeFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const events = []
  let revision = 0
  const { runtime, store, room } = setup(t, async ({ prompt, cwd, tool }) => {
    if (prompt.includes('[制定验收方案]')) {
      events.push('plan')
      await assert.rejects(tool('pwsh', {}, async () => assert.fail()), /只读复核/)
      return JSON.stringify({ scope: 'project', summary: 'check callers', files: ['lib.js'], command: 'unit', projectCommand: 'suite' })
    }
    if (prompt.includes('[独立只读验收]')) {
      events.push('vote')
      assert.match(prompt, /suite · exit 0/)
      return accepted
    }
    assert.match(prompt, /check callers/)
    revision++
    writeFileSync(join(cwd, 'lib.js'), 'version ' + revision)
    for (const command of ['unit', 'suite']) {
      events.push(command)
      await tool('bash', { command }, async () => ({ value: { kind: 'foreground', cwd, exitCode: command === 'suite' && revision === 1 ? 1 : 0 } }))
    }
    return 'done'
  })
  writeFileSync(join(store.ensureManagedWorkspaceDir('room', room.id), 'lib.js'), 'before')
  runtime.outbox.submit(room.id, { id: 'plan', dispatchMode: 'review', text: '@Writer @Editor 改进缓存，别影响调用方', attachmentIds: [], fileNames: [] })
  await until(() => runtime.tasks.listTasks()[0]?.status === 'completed')
  const { acceptance } = runtime.tasks.listTasks()[0]
  assert.equal(acceptance.plan.scope, 'project')
  assert.deepEqual(events, ['plan', 'unit', 'suite', 'unit', 'suite', 'vote'])
  assert.deepEqual(acceptance.reviews.map(r => r.outcome), ['returned', 'accepted'])
})

test('An invalid project plan cannot silently switch to text review or start an editor', async t => {
  const { writeFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  let plans = 0
  const { runtime, store, room, input } = setup(t, async ({ prompt }) => {
    assert.match(prompt, /制定验收方案/)
    plans++
    return JSON.stringify({ scope: 'project', files: ['a'], summary: 'tests', projectCommand: 'unit && extra' })
  })
  writeFileSync(join(store.ensureManagedWorkspaceDir('room', room.id), 'a'), 'existing')
  const task = runtime.dispatchAsyncTask(input)
  await until(() => runtime.tasks.getTask(task.id).status === 'paused')
  assert.equal(plans, 2)
  assert.equal(runtime.tasks.getTask(task.id).acceptance.plan, undefined)
})

test('A limited plan survives pause and resume without implying a project pass', async t => {
  const { writeFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  let plans = 0, vote = returned
  const { runtime, store, room, input } = setup(t, async ({ prompt }) => {
    if (prompt.includes('[制定验收方案]')) {
      plans++
      return JSON.stringify({ scope: 'limited', summary: 'No runnable tests', files: ['memo.txt'] })
    }
    return prompt.includes('[独立只读验收]') ? vote : 'memo'
  })
  writeFileSync(join(store.ensureManagedWorkspaceDir('room', room.id), 'memo.txt'), 'existing')
  const { id } = runtime.dispatchAsyncTask({ ...input, reviewReworks: 0 })
  await until(() => runtime.tasks.getTask(id).status === 'paused')
  vote = accepted
  runtime.setTaskPaused(id, false)
  await until(() => runtime.tasks.getTask(id).status === 'completed')
  const { acceptance } = runtime.tasks.getTask(id)
  assert.equal(plans, 1)
  assert.equal(acceptance.plan.scope, 'limited')
  assert.equal(acceptance.reviews.at(-1).proofs.length, 1)
  assert.match(acceptance.reviews.at(-1).proofs[0], /SHA-256/)
})
