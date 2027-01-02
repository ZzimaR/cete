import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'
import { deliveryHost } from './fixtures/delivery-host.mjs'

function lab(t, execute = () => assert.fail('Unexpected model call')) {
  const directory = testTempDir(t, 'cete-recovery-review-')
  const { runtime, store } = deliveryHost(directory, execute)
  trackDisposable(t, runtime)
  const bots = ['Lead', 'Writer', 'Checker', 'Other'].map(name => store.saveBot({ kind: 'bot', name, mode: 'agent' }))
  const [lead, writer, checker, other] = bots
  const room = store.saveBot({ kind: 'room', name: 'Lab', memberIds: bots.map(bot => bot.id) })
  const input = { conversationId: room.id, ownerIdOrName: writer.id, requesterId: lead.id, notifyBotId: lead.id }
  return { directory, runtime, store, input, lead, writer, checker, other, room }
}

async function waitFor(runtime, match) {
  for (let i = 0; i < 400; i++) {
    const rows = runtime.tasks.listTasks()
    if (match(rows)) return rows
    await delay(10)
  }
  assert.fail(JSON.stringify(runtime.tasks.listTasks().map(({ id, status, error, needsDecision }) => ({ id, status, error, needsDecision }))))
}

test('Further checks keep the lead turn in the team until the actual delivery', async t => {
  let reports = 0
  const full = '📑'.repeat(4300) + ' Last finding'
  const { runtime, input, store, room } = lab(t, async ({ registered, prompt }) => {
    if (!prompt.includes('[Team delivery to the user]')) return 'Evidence gathered.'
    if (reports++) return full
    await registered.get('cete_delegate_async').execute({ bot: 'Writer', objective: 'Collect the second measurement.',
      inspectOnly: false, firstLineChoices: [] })
    return 'Waiting for the second measurement.'
  })
  runtime.dispatchAsyncTask({ ...input, objective: 'Collect the first measurement.' })
  await waitFor(runtime, rows => rows.length >= 4 && rows.every(r => r.status === 'completed'))
  const receipts = store.readAllMessages(room.id)
  assert.deepEqual(receipts.map(m => m.delivery.kind), ['contribution', 'contribution', 'contribution', 'report'])
  const report = receipts.at(-1)
  assert.equal(report.delivery.length, Array.from(full).length)
  assert.equal(runtime.tasks.getTask(report.delivery.taskId).result, full)
  assert.ok(report.notice.params.more)
  const [history] = runtime.maintenance.forPrompt(room.id, [report])
  assert.match(history.text, /Excerpt/)
  assert.doesNotMatch(history.text, /Tasks or Inbox|Last finding/)
})

test('A lead can resume the same task without losing its dependencies, checks or publication guard', async t => {
  let writes = 0, reviews = 0, decisions = 0, downstream = 0
  let restricted = false
  const { runtime, input, checker, writer, other } = lab(t, async ({ prompt, cwd, registered, denied }) => {
    if (prompt.includes('[Independent read-only review]')) {
      reviews++
      return '{"decision":"accept","evidence":"Read the new file."}'
    }
    if (!prompt.includes('[Background task #task-review-') && prompt.includes('[Interim team decision]')) {
      decisions++
      await registered.get('cete_delegate_async').execute({ bot: 'Writer', retryOf: original.id,
        objective: 'Finish the document', inspectOnly: false, firstLineChoices: [] })
      return 'Resumed.'
    }
    if (prompt.includes('[Background task #task-review-')) {
      writeFileSync(join(cwd, 'answer.txt'), 'Changed after review')
      return 'Everything passed.'
    }
    if (prompt.includes('[Background task #' + downstreamTask.id + ']')) {
      downstream++
      return 'read the document'
    }
    if (!writes++) throw new Error('Writer disconnected')
    restricted = denied.has('bash') && denied.has('pwsh')
    writeFileSync(join(cwd, 'answer.txt'), 'New answer')
    return 'Wrote the file.'
  })
  const original = runtime.dispatchAsyncTask({ ...input, reviewerId: checker.id,
    objective: 'Write the answer', reviewText: 'Deliverable file: answer.txt' })
  const downstreamTask = runtime.dispatchAsyncTask({ ...input, ownerIdOrName: other.id, objective: 'Read the document',
    dependsOnTaskIds: [original.id], chainId: original.chainId })
  const rows = await waitFor(runtime, r => r.some(x => x.kind === 'decision' && !x.decisionFor && x.status === 'paused'))
  const retry = runtime.tasks.getTask(original.id)
  assert.equal(retry.status, 'completed')
  assert.equal(rows.filter(row => row.ownerId === writer.id).length, 1)
  assert.equal(retry.acceptance.reviewer.id, checker.id)
  assert.match(retry.acceptance.reviews.at(-1).proofs[0], /answer\.txt · 10 B · SHA-256 [a-f0-9]{64}/)
  assert.equal(restricted, true)
  assert.deepEqual([writes, decisions, reviews, downstream], [2, 1, 1, 1])
  const log = runtime.tasks.database.prepare('SELECT phase,outcome FROM task_attempts WHERE task_id=? ORDER BY attempt').all(original.id)
  assert.deepEqual(log.map(row => [row.phase, row.outcome]), [['work', 'retry'], ['work', 'pending'], ['review', 'completed']])
})

test('Missing evidence is collected independently without rewriting the sealed draft', async t => {
  let reviews = 0, drafts = 0, checks = 0, notice
  const { runtime, input, checker, other } = lab(t, async ({ prompt, registered }) => {
    if (prompt.includes('[Independent read-only review]')) {
      if (!reviews++) return '{"decision":"unverified","evidence":"Verify totals separately."}'
      assert.match(prompt, /independent total is eleven/)
      assert.match(prompt, /original total/)
      return '{"decision":"accept","evidence":"Totals agree."}'
    }
    if (!prompt.includes('[Background task #task-review-') && prompt.includes('[Interim team decision]')) {
      notice = runtime.attention().tasks.find(t => t.taskId === original.id)
      const tool = registered.get('cete_delegate_async')
      await tool.execute({ bot: 'Other', inspectOnly: true, firstLineChoices: [], objective: 'Recompute totals' })
      const extra = runtime.tasks.listTasks().find(x => x.ownerId === other.id)
      await tool.execute({ bot: 'Writer', retryOf: original.id, inspectOnly: false, firstLineChoices: [], dependsOnTaskIds: [extra.id], objective: 'Review with extra evidence' })
      return 'Recheck queued'
    }
    if (prompt.includes('[Background task #task-review-')) return 'Total delivered'
    if (prompt.includes('Recompute totals')) { checks++; return 'independent total is eleven' }
    drafts++
    return 'original total'
  })
  const original = runtime.dispatchAsyncTask({ ...input, reviewerId: checker.id, objective: 'Compute total' })
  await waitFor(runtime, r => r.some(x => x.kind === 'decision' && !x.decisionFor && x.status === 'completed'))
  const result = runtime.tasks.getTask(original.id)
  assert.equal(result.status, 'completed')
  assert.deepEqual([drafts, reviews, checks], [1, 2, 1])
  assert.equal(notice?.needsDecision, 'evidence')
  assert.equal(notice.reason, 'verification')
  assert.equal(result.acceptance.reworks.length, 0)
  assert.equal(result.acceptance.reviews[0].missingEvidence, true)
})

test('A recovery must match the current runner, attempt, author and scope. User steering wins.', t => {
  const { runtime, input, lead, other, writer } = lab(t)
  const tasks = runtime.tasks
  const source = runtime.dispatchAsyncTask({ ...input, objective: 'Draft', deferStart: true })
  const expires = Date.now() + 60000
  tasks.runs.claim(source.id, 'writer', expires)
  tasks.runs.pause(source.id, 'writer', 'checkpoint', 'interrupted', '', undefined, 'retry')
  const decision = runtime.dispatchAsyncTask({ ...input, chainId: source.chainId, kind: 'decision', requesterId: writer.id,
    ownerIdOrName: lead.id, parentTaskId: source.id, objective: 'Resolve',
    decisionFor: { taskId: source.id, attempt: 1, reason: 'retry' }, deferStart: true })
  tasks.runs.claim(decision.id, 'lead', expires)
  const retry = extra => runtime.dispatchAsyncTask({ ...input, parentTaskId: decision.id, chainId: source.chainId,
    parentRunner: 'lead', retryOf: source.id, objective: 'finish', deferStart: true, ...extra })
  for (const extra of [{ parentRunner: 'old' }, { ownerIdOrName: other.id }, { requesterId: other.id },
    { chainId: 'other' }, { dependsOnTaskIds: [source.id] }, { reviewReworks: 3 }, { reviewerId: other.id }]) {
    assert.throws(() => retry(extra), { code: 'CETE_INVALID_ARGS' })
  }
  tasks.runs.addGuidance(source.id, 'stop')
  assert.throws(() => retry(), { code: 'CETE_INVALID_ARGS' })
  assert.equal(tasks.getTask(source.id).status, 'paused')
})

test('An interim decision is dispatched while another branch is in flight and survives restart exactly once', async t => {
  let turns = 0
  const { runtime, directory, input, other } = lab(t)
  const source = runtime.dispatchAsyncTask({ ...input, objective: 'Proposal', decision: 'Choose the method', deferStart: true })
  runtime.dispatchAsyncTask({ ...input, chainId: source.chainId, ownerIdOrName: other.id, objective: 'Other',
    dependsOnTaskIds: [source.id], deferStart: true })
  const sibling = runtime.tasks.listTasks().find(x => x.ownerId === other.id)
  runtime.tasks.markCompleted(source.id, 'proposal A')
  runtime.tasks.runs.claim(sibling.id, 'worker', Date.now() + 30000)
  const peer = deliveryHost(directory, ({ prompt }) => { turns++; assert.match(prompt, /Choose the method/); return 'Proceed' }).runtime
  trackDisposable(t, peer)
  peer.recoverTasks()
  await waitFor(runtime, r => r.some(x => x.decisionFor && x.status === 'completed'))
  runtime.recoverTasks()
  assert.equal(turns, 1)
  assert.equal(runtime.tasks.getTask(sibling.id).status, 'running')
  assert.equal(peer.tasks.pendingSummaries().length, 0)
})

test('The lead may revise an implicit review plan, without erasing the old votes or resetting the attempt', async t => {
  let drafts = 0, reviews = 0
  const { runtime, input, checker, other } = lab(t, async ({ prompt, registered }) => {
    if (prompt.includes('[Independent read-only review]')) return ++reviews < 3
      ? '{"decision":"return","evidence":"Missing axis label."}'
      : '{"decision":"accept","evidence":"Label present."}'
    if (prompt.includes('[Background task #task-review-')) return 'Chart ready'
    if (prompt.includes('[Interim team decision]')) {
      await registered.get('cete_delegate_async').execute({ bot: 'Writer', reviewer: 'Other', retryOf: task.id,
        inspectOnly: false, firstLineChoices: [], objective: 'Check the axis label' })
      return 'Assigned another check.'
    }
    return 'Chart version ' + ++drafts
  })
  const task = runtime.dispatchAsyncTask({ ...input, objective: 'Draw a chart', reviewerId: checker.id, adaptiveReview: true })
  await waitFor(runtime, r => r.some(x => x.kind === 'decision' && !x.decisionFor && x.status === 'completed'))
  const { acceptance, status, attempt } = runtime.tasks.getTask(task.id)
  assert.equal(status, 'completed')
  assert.deepEqual([drafts, reviews, attempt, acceptance.reworks.length], [3, 3, 6, 2])
  assert.deepEqual(acceptance.reviews.map(r => r.reviewerId), [checker.id, checker.id, other.id])
})

test('Exhausting an explicit revision limit does not invite an override', async t => {
  const { runtime, input, checker } = lab(t, ({ prompt }) => prompt.includes('[Independent read-only review]')
    ? '{"decision":"return","evidence":"Missing axis label."}' : 'Chart')
  const task = runtime.dispatchAsyncTask({ ...input, objective: 'Draw a chart', reviewerId: checker.id,
    adaptiveReview: true, reviewReworks: 0 })
  await waitFor(runtime, r => r.some(x => x.status === 'paused'))
  assert.equal(runtime.tasks.getTask(task.id).needsDecision, undefined)
  runtime.recoverTasks()
  assert.equal(runtime.tasks.listTasks().length, 1)
})

test('Recovery is offered for expired read-only work only. A stale worker cannot claim the next attempt.', t => {
  const { runtime, input } = lab(t)
  const { tasks } = runtime
  for (const inspectOnly of [true, false]) {
    const task = runtime.dispatchAsyncTask({ ...input, inspectOnly, objective: 'Assess', deferStart: true })
    tasks.runs.claim(task.id, 'expired', Date.now() - 1)
    tasks.reconcileInterruptedTasks()
    assert.equal(tasks.getTask(task.id).needsDecision, inspectOnly ? 'retry' : undefined)
    assert.equal(tasks.runs.resume(task.id), true)
    assert.equal(tasks.runs.claim(task.id, 'delayed', Date.now() + 10000, undefined, 0), undefined)
    assert.equal(tasks.runs.claim(task.id, 'new', Date.now() + 10000, undefined, 1).task.attempt, 2)
  }
})

test('A changed prerequisite is caught before the downstream worker runs', async t => {
  let root, downstream = 0
  const { runtime, input, checker, other } = lab(t, ({ prompt, cwd }) => {
    if (prompt.includes('[Independent read-only review]')) return '{"decision":"accept","evidence":"Read input."}'
    if (prompt.includes('Follow up')) { downstream++; return 'started' }
    root = cwd
    writeFileSync(join(cwd, 'input.txt'), 'Reviewed version')
    return 'Input ready'
  })
  const source = runtime.dispatchAsyncTask({ ...input, notifyBotId: undefined, objective: 'Create input',
    reviewerId: checker.id, reviewText: 'Deliverable file: input.txt' })
  await waitFor(runtime, r => r.some(x => x.id === source.id && x.status === 'completed'))
  writeFileSync(join(root, 'input.txt'), 'Unreviewed version')
  const next = runtime.dispatchAsyncTask({ ...input, ownerIdOrName: other.id, objective: 'Follow up', dependsOnTaskIds: [source.id] })
  await waitFor(runtime, r => r.some(x => x.id === next.id && x.status === 'paused'))
  assert.equal(downstream, 0)
  assert.equal(runtime.tasks.getTask(next.id).pauseReason, 'verification')
})

test('Decision prompts mask secrets even when the choice arrives last', async t => {
  const secret = 'sk-' + 'Private'.repeat(5)
  const { runtime, input } = lab(t, ({ prompt }) => {
    assert.ok(!prompt.includes(secret))
    return 'Done'
  })
  runtime.dispatchAsyncTask({ ...input, objective: 'Assess options', decision: 'Choose ' + secret })
  const rows = await waitFor(runtime, r => r.some(x => x.kind === 'decision' && x.status === 'completed'))
  assert.ok(!rows.find(row => row.kind === 'decision').objective.includes(secret))
})

test('An empty room has no status tool until a readable task arrives', async t => {
  const { runtime, room } = lab(t, async ({ registered, prompt, system }) => {
    if (prompt.includes('[Background task')) return 'Done'
    assert.doesNotMatch(system, /Wait for consent unless collaboration was requested/)
    assert.ok(!registered.has('cete_task_status'))
    const delegate = registered.get('cete_delegate_async')
    const request = { bot: 'Writer', objective: 'First report', firstLineChoices: [], inspectOnly: false }
    await delegate.execute({ ...request, autoNotifyMe: false })
    assert.ok(registered.has('cete_task_status'))
    assert.match((await registered.get('cete_task_status').execute({})).summary, /First report/)
    await delegate.execute({ ...request, bot: 'Checker', objective: 'Another report' })
    assert.ok(!registered.has('cete_task_status'))
    return 'Assigned'
  })
  const { replies } = await runtime.ask({ botIdOrName: room.id, text: '@Lead Please delegate two reports.' })
  assert.equal(replies[0].status, 'done', replies[0].error)
  await waitFor(runtime, rows => rows.length === 3 && rows.every(x => x.status === 'completed'))
})
