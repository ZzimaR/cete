import assert from 'node:assert/strict'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { deliveryHost } from './fixtures/delivery-host.mjs'
import { DeliveryAudit } from '../packages/core/src/tasks/delivery-audit.ts'
import { taskLessonInput } from '../packages/core/src/memory/learning/lessons.ts'
import { consolidationEvidence } from '../packages/core/src/memory/learning/evidence.ts'
import { parseRoomVerdict } from '../packages/core/src/tasks/acceptance.ts'
import { formatNotice } from '../packages/contracts/src/notice.ts'

test('Reopened reviews require all specified command receipts on the submitted files', async t => {
  const audit = new DeliveryAudit(testTempDir(t, 'cete-receipts-'), { files: [], command: 'unit', projectCommand: 'integration' })
  const ok = 'unit · exit 0'
  for (const proofs of [[], [ok], [ok, 'integration · exit 2'], [ok, 'other · exit 0']]) {
    assert.equal(await audit.matchesSubmission(proofs), false)
  }
  assert.equal(await audit.matchesSubmission(['integration · exit 0', ok]), true)
})

test('An interruption or change of agreement is not a lesson about the worker', () => {
  for (const source of ['host','decision','reviewer']) {
    const review = { source, outcome:'paused', reason:'核对报表时应使用同一时区。' }
    const task = { status:'paused', objective:'检查日报', acceptance:{reviewer:{id:'audit'},reviews:[review]} }
    assert.equal(taskLessonInput(task,'')?.kind, source==='reviewer'?'review':undefined)
    task.status='completed'
    task.acceptance.reviews.push({ source:'reviewer',outcome:'accepted',reason:'已统一时区。' })
    assert.equal(taskLessonInput(task,'')?.kind, source==='reviewer'?'rework':undefined)
  }
})
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

async function until(check) {
  const limit = Date.now() + 20_000
  while (!check()) {
    if (Date.now() > limit) assert.fail('Timed out: ' + check)
    await delay(10)
  }
}

function setup(t, execute) {
  const dir = testTempDir(t, 'cete-room-review-')
  const { runtime, store } = deliveryHost(dir, execute)
  trackDisposable(t, runtime)
  const [worker, reviewer, other] = ['Writer', 'Editor', 'Reader'].map(name =>
    store.saveBot({ name, kind: 'bot', mode: 'agent' }))
  const room = store.saveBot({ name: 'Desk', kind: 'room', memberIds: [worker.id, reviewer.id] })
  const input = { ownerIdOrName: worker.id, reviewerId: reviewer.id, objective: 'write memo', conversationId: room.id }
  return { runtime, store, room, input, worker, reviewer, other, dir }
}

const accepted = JSON.stringify({ decision: 'accept', evidence: 'All three dates match the calendar.' })
const returned = JSON.stringify({ decision: 'return', evidence: 'Missing July 2.' })

test('A proposed example is neither a command, an observed failure nor a negative memory signal', () => {
  const probe = { input: 'data', expected: 'unknown' }
  const reason = 'DiscountRate requires a fallback'
  const vote = { decision: 'return', evidence: reason }
  for (const input of ['', 234, 'x'.repeat(601), 'sk-' + 'p'.repeat(40)]) {
    const verdict = parseRoomVerdict(JSON.stringify({ ...vote, probe: { input, expected: 'test' } }), 'draft')
    assert.equal(verdict.ok, false)
    assert.equal(verdict.probe, undefined)
  }
  assert.equal(parseRoomVerdict(JSON.stringify({ ...vote, decision: 'accept', probe }), 'draft'), undefined)
  for (const dispute of [{ probe }, { findings: [{ id: 1, status: 'unverified', evidence: reason }] }]) {
    const review = { ...dispute, source: 'reviewer', preview: 'DiscountRate', reason, outcome: 'paused' }
    const task = { status: 'paused', objective: 'check rates', acceptance: { reviewer: { id: 'qa' }, reviews: [review] } }
    assert.equal(consolidationEvidence(task, ''), undefined)
    assert.equal(taskLessonInput(task, ''), undefined)
    task.status = 'completed'
    task.acceptance.reviews.push({ source: 'reviewer', outcome: 'accepted', reason: 'No change needed' })
    assert.equal(taskLessonInput(task, ''), undefined)
  }
})

for (const limit of [0, 1]) test('Reviewer can withdraw a disputed example after reproduction, rework limit ' + limit, async t => {
  const probe = { input: 'amount=0', expected: '0.00' }
  const worker = [], peer = [], commands = []
  const { runtime, input } = setup(t, async ({ prompt, tool, cwd }) => {
    if (prompt.includes('[Independent read-only review]')) {
      peer.push(prompt)
      return peer.length === 1 ? JSON.stringify({ decision: 'return', evidence: 'Check rounding', probe })
        : JSON.stringify({ decision: 'accept', evidence: 'Same version produces 0.00' })
    }
    worker.push(prompt)
    await tool('pwsh', { command: 'unit' }, async () => {
      commands.push('unit')
      return { value: { kind: 'foreground', cwd, exitCode: 0 } }
    })
    return 'same submission'
  })
  const { id } = runtime.dispatchAsyncTask({ ...input, objective: 'round totals\n验收命令：unit', reviewReworks: limit })
  const task = () => runtime.tasks.getTask(id)
  if (!limit) {
    await until(() => task().status === 'paused')
    assert.equal(commands.length, 1)
    runtime.setTaskPaused(id, false)
  }
  await until(() => task().status === 'completed')
  assert.deepEqual(commands, ['unit', 'unit'])
  assert.equal(worker.length, 2)
  assert.equal(peer.length, 2)
  assert.ok(worker[1].includes(JSON.stringify(probe)))
  assert.ok(peer[1].includes('"priorProbe":' + JSON.stringify(probe)))
  assert.ok(!peer[0].includes('amount=0'))
  const [first, last] = task().acceptance.reviews
  assert.deepEqual(first.probe, probe)
  assert.equal(first.failedCheck, undefined)
  assert.equal(last.probe, undefined)
  assert.equal(last.outcome, 'accepted')
})

test('HTTP dependency chains wait for independent review before releasing successors', async t => {
  const { createCeteFetchRoutes } = await import('../packages/core/src/host.ts')
  let release
  const gate = new Promise(resolve => { release = resolve })
  t.after(() => release())
  let reviewing = false
  const { runtime, store, room, reviewer, worker, other } = setup(t, async ({ prompt }) => {
    if (prompt.includes('[Independent read-only review]')) {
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
    if (prompt.includes('[Independent read-only review]')) {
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
  assert.ok(votePrompt.includes('[Upstream reference]') && votePrompt.includes(first.id))
  assert.ok(votePrompt.endsWith(next.id + ', judged by its own objective and follow-ups.'))
  assert.doesNotMatch(votePrompt, /Original text|does not replace the original/)
})

test('Room review sends only one task and only publishes the revised delivery', async t => {
  const calls = []
  const { runtime, store, room, reviewer } = setup(t, async ({ prompt, tool }) => {
    calls.push(prompt)
    if (prompt.includes('[Independent read-only review]')) {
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
  assert.deepEqual(runtime.tasks.runs.artifacts(task.id), { 'delivery.txt': 'updated memo' })
  const request = store.getMessages(room.id).find(m => m.role === 'user')
  assert.equal(task.acceptance.requestMessageId, request.id)
  assert.equal(request.text, message.text)
  const messages = store.getMessages(room.id).map(m => m.text).join('\n')
  assert.doesNotMatch(messages, /first draft/)
  assert.match(messages, /@Editor completed a read-only review/)
  assert.equal(runtime.tasks.inbox.list().filter(i => i.kind === 'task_completed').length, 1)
  const { createCeteFetchRoutes } = await import('../packages/core/src/host.ts')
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
    if (prompt.includes('[Independent read-only review]')) {
      votes++
      if (votes === 1) return '{"decision":"accept","evidence":["ambiguous"]}'
      assert.match(prompt, /The last reply had an invalid format/)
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
  const { runtime, input } = setup(t, async ({ prompt }) => prompt.includes('[Independent read-only review]') ? vote : 'memo')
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
  assert.equal(runtime.tasks.runs.artifacts(id), undefined)
  vote = accepted
  runtime.setTaskPaused(id, false)
  await until(() => runtime.tasks.getTask(next.id).status === 'completed')
  assert.deepEqual(task().acceptance.reviews.map(r => r.outcome), ['paused', 'paused', 'accepted'])
})

for (const kind of ['malformed', 'offline']) test('Resume just the interrupted review after ' + kind + ', including command receipts', async t => {
  let workers = 0, votes = 0, checks = 0
  const { runtime, input } = setup(t, async ({ prompt, tool, cwd }) => {
    if (prompt.includes('[Independent read-only review]')) {
      votes++
      assert.match(prompt, /"submission":"one sealed memo"/)
      assert.match(prompt, /"verifiedByHost":\["unit · exit 0"\]/)
      if (kind === 'offline' && votes === 1) throw new Error('fixture disconnected')
      return kind === 'malformed' && votes < 3 ? 'not a decision' : accepted
    }
    workers++
    await tool('pwsh', { command: 'unit' }, async () => {
      checks++
      return { value: { kind: 'foreground', cwd, exitCode: 0 } }
    })
    return 'one sealed memo'
  })
  const { id } = runtime.dispatchAsyncTask({ ...input, objective: 'Report\n验收命令：unit' })
  const task = () => runtime.tasks.getTask(id)
  await until(() => task().status === 'paused')
  const paused = task()
  assert.equal(paused.reviewPhase, 'review')
  assert.equal(paused.acceptance.reviews[0].interrupted, true)
  assert.equal(paused.acceptance.reviews[0].preview, '')
  assert.equal(runtime.tasks.runs.artifacts(id), undefined)
  assert.equal(paused.result, undefined)
  runtime.setTaskPaused(id, false, paused.reviewQueuedAtMs)
  await until(() => task().status === 'completed')
  assert.equal(task().acceptance.reworks.length, 0)
  assert.equal(workers, 1)
  assert.equal(checks, 1)
  assert.equal(votes, kind === 'offline' ? 2 : 3)
  assert.equal(task().result, 'one sealed memo')
})

for (const change of ['member', 'workspace']) test('Restoring the original ' + change + ' only resumes the sealed review', async t => {
  let workers = 0, votes = 0
  const { runtime, input, store, room, worker, other } = setup(t, ({ prompt }) => {
    if (!prompt.includes('[Independent read-only review]')) { workers++; return 'original' }
    if (++votes === 1) throw Error('interrupted')
    assert.match(prompt, /"submission":"original"/)
    return accepted
  })
  const { id } = runtime.dispatchAsyncTask(input)
  const task = () => runtime.tasks.getTask(id)
  await until(() => task().status === 'paused')
  const at = task().reviewQueuedAtMs
  store.saveBot({ ...room, ...(change === 'member' ? { memberIds: [worker.id, other.id] } : { cwd: testTempDir(t, 'cete-moved-') }) })
  runtime.setTaskPaused(id, false, at)
  await until(() => task().status === 'paused' && task().acceptance.reviews.length === 2)
  assert.equal(task().reviewQueuedAtMs, at)
  assert.equal(votes, 1)
  assert.equal(task().acceptance.reviews.at(-1).interrupted, true)
  store.saveBot({ ...room, cwd: room.cwd ?? '' })
  runtime.setTaskPaused(id, false, at)
  await until(() => task().status === 'completed')
  assert.equal(task().result, 'original')
  assert.equal(workers, 1)
  assert.equal(votes, 2)
})

for (const kind of ['default', 'named']) test('A session workspace change during review preserves the sealed draft, ' + kind, async t => {
  const { writeFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const first = testTempDir(t, 'cete-first-')
  const other = testTempDir(t, 'cete-other-')
  const access = cwd => ({ workspace: { cwd, extraCwds: [], writeCwds: [cwd] } })
  let workers = 0, votes = 0
  const { runtime, store, room, input } = setup(t, ({ prompt, cwd }) => {
    assert.equal(cwd, first)
    if (prompt.includes('[Independent read-only review]')) {
      if (++votes === 1) store.configureSession(room.id, sessionId, access(other))
      return accepted
    }
    workers++
    writeFileSync(join(cwd, 'memo.txt'), 'original')
    return 'original'
  })
  const sessionId = kind === 'default' ? store.getSession(room.id).id : store.createSession(room.id, { title: 'Review' }).id
  store.configureSession(room.id, sessionId, access(first))
  const { id } = runtime.dispatchAsyncTask({ ...input, sessionId, reviewText: 'Deliverable file: memo.txt' })
  const task = () => runtime.tasks.getTask(id)
  await until(() => ['paused', 'completed', 'failed'].includes(task().status))
  assert.equal(task().acceptance.workspace, first)
  assert.equal(votes, 1)
  assert.equal(task().status, 'paused')
  assert.equal(task().acceptance.reviews.at(-1).interrupted, true)
  assert.equal(store.getMessages({ targetId: room.id, sessionId }).length, 0)
  store.configureSession(room.id, sessionId, access(first))
  runtime.setTaskPaused(id, false, task().reviewQueuedAtMs)
  await until(() => task().status === 'completed')
  assert.equal(task().result, 'original')
  assert.equal(workers, 1)
  assert.equal(votes, 2)
})

test('A direct progress request and resume command respect the review stage', async t => {
  let workers = 0, votes = 0
  const { runtime, room, input, worker } = setup(t, ({ prompt }) => {
    if (!prompt.includes('[Independent read-only review]')) { workers++; return 'original' }
    if (++votes === 1) throw Error('interrupted')
    return accepted
  })
  const { id } = runtime.dispatchAsyncTask(input)
  await until(() => runtime.tasks.getTask(id).status === 'paused')
  const command = async action => {
    const { replies: [reply] } = await runtime.ask({ botIdOrName: room.id, text: `@${worker.name} /${action} ${id}` })
    assert.equal(reply.text, formatNotice(reply.notice))
    return reply.text
  }
  assert.match(await command('status'), /original submission is saved/)
  assert.match(await command('resume'), /original submission is back in the review queue/)
  await until(() => runtime.tasks.getTask(id).status === 'completed')
  assert.equal(workers, 1)
  assert.equal(votes, 2)
})

test('A stale resume-review action cannot silently restart a worker after steering', async t => {
  const { createCeteFetchRoutes } = await import('../packages/core/src/host.ts')
  let edits = 0
  const { runtime, input } = setup(t, async ({ prompt }) => {
    if (prompt.includes('[Independent read-only review]')) return edits === 1 ? 'invalid' : accepted
    edits++
    return prompt.includes('latest input') ? 'v2' : 'v1'
  })
  const { id } = runtime.dispatchAsyncTask(input)
  const task = () => runtime.tasks.getTask(id)
  await until(() => task().status === 'paused')
  const route = createCeteFetchRoutes(runtime).find(r => r.path === '/api/cete/tasks')
  const retry = reviewAtMs => route.fetch(new Request('http://localhost/api/cete/tasks', {
    method: 'POST', headers: {'content-type':'application/json'},
    body: JSON.stringify({action:'retry-review', taskId:id, reviewAtMs}),
  }))
  const at = task().reviewQueuedAtMs
  assert.equal((await retry()).status, 400)
  assert.equal((await retry(at + 1)).status, 409)
  runtime.steerAsyncTask(id, 'latest input')
  assert.equal(task().reviewPhase, undefined)
  assert.equal((await retry(at)).status, 409)
  assert.equal(task().status, 'paused')
  assert.equal(edits, 1)
  runtime.setTaskPaused(id, false)
  await until(() => task().status === 'completed')
  assert.equal(task().result, 'v2')
})

test('Interrupted review still checks the sealed file before asking for a new vote', async t => {
  const { writeFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  let file, edits = 0, votes = 0
  const { runtime, input } = setup(t, async ({ prompt, cwd }) => {
    if (prompt.includes('[Independent read-only review]')) return ++votes < 3 ? 'invalid' : accepted
    edits++
    file = join(cwd, 'note.txt')
    writeFileSync(file, 'one')
    return 'draft'
  })
  const { id } = runtime.dispatchAsyncTask({ ...input, objective: 'Report\n交付文件：note.txt' })
  const task = () => runtime.tasks.getTask(id)
  await until(() => task().status === 'paused')
  assert.equal(task().reviewPhase, 'review')
  writeFileSync(file, 'changed')
  runtime.setTaskPaused(id, false)
  await until(() => task().status === 'paused')
  assert.match(task().acceptance.reviews.at(-1).reason, /发生变化/)
  assert.equal(task().reviewPhase, undefined)
  assert.equal(runtime.tasks.runs.artifacts(id), undefined)
  assert.equal(edits, 1)
  assert.equal(votes, 2)
})

test('Steering invalidates a pending review and cancellation discards a late approval', async t => {
  const gates = []
  const { runtime, input } = setup(t, async ({ prompt }) => {
    if (!prompt.includes('[Independent read-only review]')) return prompt.includes('new condition') ? 'version two' : 'version one'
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
  assert.equal(runtime.tasks.runs.artifacts(id), undefined)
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
  assert.equal(runtime.tasks.runs.artifacts(id), undefined)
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
  const { createCeteFetchRoutes } = await import('../packages/core/src/host.ts')
  let attempts = 0, reviews = 0, workspace
  const { runtime, room, store, input } = setup(t, async ({ prompt, tool, cwd }) => {
    workspace = cwd
    if (prompt.includes('[Independent read-only review]')) {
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
  assert.match(task.acceptance.reviews[1].reason, /exit code 1/)
  assert.deepEqual(task.acceptance.reviews[1].reasonNotice, { key: 'Check failed with exit code {code}.', params: { code: 1 } })
  assert.match(task.acceptance.reviews[2].proofs[0], /memo.txt · 4 B · SHA-256 [a-f0-9]{64}/)
  assert.equal(store.getMessages(room.id).at(-1).reviewTaskId, id)
  assert.equal(store.getMessages(room.id).at(-1).reviewLimited, undefined)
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

for (const limit of [0, 1]) test('Only the repairing worker gets bounded local failure evidence, budget ' + limit, async t => {
  let attempts = 0, reviews = 0
  const { runtime, input, store, room } = setup(t, async ({ prompt, tool, cwd }) => {
    if (prompt.includes('[Independent read-only review]')) {
      reviews++
      assert.doesNotMatch(prompt, /private-witness|sk-abcdefghijklmnopqrst/)
      return accepted
    }
    attempts++
    if (attempts === 2) {
      assert.match(prompt, /private-witness/)
      assert.match(prompt, /last-line/)
      assert.doesNotMatch(prompt, /sk-abcdefghijklmnopqrst|middle-marker/)
    }
    await tool('pwsh', { command: 'check' }, async () => ({ value: { cwd, kind: 'foreground',
      exitCode: attempts === 1 ? 1 : 0,
      stdout: { text: 'private-witness sk-abcdefghijklmnopqrst ' + 'a'.repeat(700) + 'middle-marker' + 'b'.repeat(700) + ' last-line' }
    } }))
    return 'draft ' + attempts
  })
  const { id } = runtime.dispatchAsyncTask({ ...input, objective:'update\n验收命令：check', reviewReworks:limit })
  const task = () => runtime.tasks.getTask(id)
  if (!limit) {
    await until(() => task().status === 'paused')
    assert.equal(attempts,1)
    assert.equal(reviews,0)
    assert.equal(task().acceptance.reviews[0].failedCheck,true)
    assert.doesNotMatch(JSON.stringify(task()), /private-witness/)
    runtime.setTaskPaused(id,false)
  }
  await until(() => task().status === 'completed')
  assert.equal(attempts,2)
  assert.equal(reviews,1)
  assert.equal(task().acceptance.reworks.length,limit)
  assert.deepEqual(task().acceptance.reviews.map(r=>r.outcome),[limit?'returned':'paused','accepted'])
  assert.doesNotMatch(JSON.stringify([task(),store.getMessages(room.id)]), /private-witness|sk-abcdefghijklmnopqrst/)
})

test('An uncertain parallel check blocks repair even if another check failed first', async t => {
  let calls = 0
  const { runtime,input } = setup(t,async ({cwd,tool})=>{
    calls++
    const {writeFileSync} = await import('node:fs')
    const {join} = await import('node:path')
    writeFileSync(join(cwd,'app.js'),'revision')
    for (const command of ['unit','full']) await tool('pwsh',{command},async()=>({
      value:{cwd,kind:'foreground',exitCode:1,stopped:command==='full'}
    }))
    return 'not verified'
  })
  const {id}=runtime.dispatchAsyncTask({...input,objective:'deliver\n交付文件：app.js\n验收命令：unit\n工程验收：full',reviewReworks:2})
  await until(()=>runtime.tasks.getTask(id).status==='paused')
  assert.equal(calls,1)
  const a=runtime.tasks.getTask(id).acceptance
  assert.equal(a.reworks.length,0)
  assert.ok(!a.reviews[0].failedCheck)
})

test('A stale failure cannot request a repair of someone else’s revision', async t => {
  const {writeFileSync}=await import('node:fs')
  const {join}=await import('node:path')
  let calls=0
  const {runtime,input}=setup(t,async({tool,cwd})=>{
    calls++
    writeFileSync(join(cwd,'a.txt'),'before')
    await tool('pwsh',{command:'test'},async()=>({value:{cwd,kind:'foreground',exitCode:1,stderr:{text:'old-run'}}}))
    writeFileSync(join(cwd,'a.txt'),'after')
    return 'changed'
  })
  const {id}=runtime.dispatchAsyncTask({...input,objective:'deliver\n交付文件：a.txt\n验收命令：test',reviewReworks:2})
  await until(()=>runtime.tasks.getTask(id).status==='paused')
  assert.equal(calls,1)
  const r=runtime.tasks.getTask(id).acceptance.reviews[0]
  assert.match(r.reasonNotice.key,/Files changed after the check failed/)
  assert.ok(!r.failedCheck)
  assert.doesNotMatch(r.reason,/old-run/)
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
  assert.match(task.acceptance.reviews[0].reasonNotice.key, /safe to rerun/)
  const inbox = runtime.tasks.inbox.list({ recipientId: 'user', preview: true }).find(item => item.taskId === id && item.bodyNotice)
  assert.deepEqual(inbox.bodyNotice, { key: 'Review did not pass: {reason}', params: { reason: task.acceptance.reviews[0].reasonNotice } })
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
  assert.match(task.acceptance.reviews[0].reasonNotice.key, /could not start a process/)
})

test('A file changed during review invalidates approval and blocks publication', async t => {
  const { writeFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const { runtime, input } = setup(t, async ({ prompt, cwd }) => {
    const checking = prompt.includes('[Independent read-only review]')
    writeFileSync(join(cwd, 'memo.txt'), checking ? 'later edit' : 'original')
    return checking ? accepted : 'see memo.txt'
  })
  const id = runtime.dispatchAsyncTask({ ...input, objective: 'write memo\nDeliverable file: memo.txt' }).id
  await until(() => runtime.tasks.getTask(id).status === 'paused')
  assert.match(runtime.tasks.getTask(id).acceptance.reviews[0].reason, /发生变化/)
  assert.equal(runtime.tasks.runs.artifacts(id), undefined)
})

test('A project regression returns to the worker before review and blocks dependent work until both checks pass again', async t => {
  const { writeFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const events = []
  let attempts = 0
  const { runtime, input } = setup(t, async ({ prompt, tool, cwd }) => {
    if (prompt.includes('[Independent read-only review]')) {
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
  assert.deepEqual(reviews.map(r => r.source), ['host', 'reviewer'])
  assert.doesNotMatch(JSON.stringify(reviews), /sk-abcdefghijklmnopqrst/)
})

test('A natural room request locks the read-only plan before edits and reuses it after project failures', async t => {
  const { writeFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const events = []
  let revision = 0
  const { runtime, store, room } = setup(t, async ({ prompt, cwd, tool }) => {
    if (prompt.includes('[Review plan]')) {
      events.push('plan')
      await assert.rejects(tool('pwsh', {}, async () => assert.fail()), /只读复核/)
      return JSON.stringify({ scope: 'project', summary: 'check callers', files: ['lib.js'], command: 'unit', projectCommand: 'suite' })
    }
    if (prompt.includes('[Independent read-only review]')) {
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
    assert.match(prompt, /\[Review plan\]/)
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
    if (prompt.includes('[Review plan]')) {
      plans++
      return JSON.stringify({ scope: 'limited', summary: 'No runnable tests', files: ['memo.txt'] })
    }
    return prompt.includes('[Independent read-only review]') ? vote : 'memo'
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
  assert.equal(store.getMessages(room.id).at(-1).reviewLimited, true)
  assert.equal(acceptance.reviews.at(-1).proofs.length, 1)
  assert.match(acceptance.reviews.at(-1).proofs[0], /SHA-256/)
})
