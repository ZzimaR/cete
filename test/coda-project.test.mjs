import assert from 'node:assert/strict'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { consolidationEvidence } from '../packages/core/src/memory/learning/evidence.ts'
import { taskLessonInput } from '../packages/core/src/memory/learning/lessons.ts'
import { prepareDelivery } from '../packages/core/src/tasks/acceptance.ts'
import { retryTaskDeliveries, taskMessage } from '../packages/core/src/tasks/delivery.ts'
import { deliveryHost } from './fixtures/delivery-host.mjs'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

const original = 'Aurora 导出采用分块写入。理由是压测峰值从 98 MB 降到了 24 MB。'
const query = 'Aurora 导出上次为什么选择这个方案？'

function fixture(t, respond) {
  const dir = testTempDir(t, 'cete-review-memory-')
  const calls = []
  const start = () => {
    const host = deliveryHost(dir, async ({ system, prompt, registered }) => {
      calls.push({ system, prompt })
      if (prompt.includes('[Review plan]')) return JSON.stringify({ scope: 'content', summary: 'Compare memory use' })
      if (respond) return respond({ prompt, registered })
      if (prompt.includes('[Independent read-only review]')) {
        return JSON.stringify({ decision: 'accept', evidence: '24 MB matches the replay. ReviewerNote884.' })
      }
      return prompt.includes('Background task') ? original : 'Done'
    })
    trackDisposable(t, host.runtime)
    return host
  }
  const { runtime, store } = start()
  const members = ['Writer', 'Editor', 'Reader'].map(name => store.saveBot({ name, kind: 'bot', mode: 'agent' }))
  const [writer, editor, reader] = members
  const team = name => store.saveBot({ kind: 'room', name, memberIds: members.map(b => b.id) })
  const room = team('Team')
  const cwd = testTempDir(t, 'cete-aurora-')
  const session = (target = room, options = {}) =>
    store.createSession(target.id, { title: 'Work', project: { cwd }, ...options }).id
  const first = session()
  const next = session()
  const request = (sessionId, text, extra) =>
    store.appendMessage({ targetId: room.id, sessionId }, { role: 'user', text, status: 'done', ...extra })
  const input = (sessionId, id) => ({
    conversationId: room.id, sessionId, ownerIdOrName: writer.id,
    reviewerId: editor.id, requestMessageId: id, objective: 'Compare the Aurora export methods',
  })
  async function read(extra = {}, host = runtime) {
    return host.maintenance.buildContext({ room, sessionId: next, speaker: reader, userText: query,
      baseSystemPrompt: '', allSkills: [], memoryService: host.memory, ...extra }, new AbortController().signal)
  }
  // Exercise the committed task and outbox independently, including the window
  // after the result is sealed but before another host publishes the message.
  async function commit({ sessionId = first, text = original, user = query, message, evidence = '24 MB verified.',
    guidance = '', decisionRefs = [], deliver = true, task = {}, review = {} } = {}) {
    const source = request(sessionId, user, message)
    const { id } = runtime.dispatchAsyncTask({ ...input(sessionId, source.id), deferStart: true, ...task })
    const { runs } = runtime.tasks
    const runner = 'run-' + id
    const lease = runs.claim(id, runner, Date.now() + 60000)
    const done = runs.finishVerified(lease.task, runner, '', text,
      prepareDelivery({ ok: true, evidence, artifacts: { 'delivery.txt': text } }),
      { source: 'reviewer', reviewerId: editor.id, atMs: Date.now(), reason: evidence, outcome: 'accepted', preview: text, ...review },
      decisionRefs, completed => taskMessage(completed, writer, Date.now(), { text, reasoning: 'private scratchpad' }))
    if (deliver) retryTaskDeliveries(runtime.tasks, store, id)
    await runtime.maintenance.learnFromTask(done, guidance, () => true)
    return { done, source }
  }
  return { runtime, store, dir, room, writer, editor, reader, first, next, read, session, team, request, input, calls, start, commit }
}

test('A later member can cite an accepted public result after restart without inheriting the reviewer’s private context', async t => {
  const f = fixture(t)
  const { runtime, first, input, request, calls, read, next, room, dir } = f
  const source = request(first, 'Compare export methods')
  const { id } = runtime.dispatchAsyncTask(input(first, source.id))
  for (let i = 0; i < 500 && ['running', 'pending'].includes(runtime.tasks.getTask(id).status); i++) await delay(10)
  const task = runtime.tasks.getTask(id)
  assert.equal(task.status, 'completed', JSON.stringify({ task, calls: calls.map(c => c.prompt.slice(0, 160)) }))
  assert.equal(task.result, original)
  assert.equal(runtime.memory.list().length, 0)
  assert.equal(calls.length, 3)
  runtime.dispose()
  const db = new DatabaseSync(join(dir, 'memory.sqlite'), { readOnly: true })
  try {
    const pointers = db.prepare('SELECT * FROM coda_reviews').all()
    assert.equal(pointers.length, 1)
    assert.doesNotMatch(JSON.stringify(pointers), /Aurora|24 MB|ReviewerNote884/)
  } finally { db.close() }
  const { runtime: reopened } = f.start()
  const recalled = await read({}, reopened)
  assert.ok(recalled.systemPrompt.includes(original))
  assert.ok(recalled.systemPrompt.includes(id))
  assert.match(recalled.systemPrompt, /historical observations/)
  assert.doesNotMatch(recalled.systemPrompt, /ReviewerNote884|Room decisions are/)
  assert.equal(recalled.trace.loadedMemories[0].use.action, 'verify')
  assert.equal(recalled.trace.loadedMemories[0].scope, 'room')
  assert.equal(recalled.trace.coda.route, 'lexical')
  assert.ok(recalled.trace.coda.tokens <= 1500)
  assert.equal(calls.length, 3)
  await reopened.ask({ botIdOrName: room.id, sessionId: next, text: '@Reader ' + query })
  assert.ok(calls.at(-1).system.includes(original))
})

test('A private consultation and a forwarded DM both omit project history even in a matching room session', async t => {
  const { runtime, room, writer, reader, next, commit, calls, read } = fixture(t)
  await commit()
  assert.ok((await read()).systemPrompt.includes(original))
  const sessionId = next
  await runtime.collaboration.executeTeammateDm(writer, reader.name, query, {
    conversationId: room.id, conversationName: room.name, sessionId, room,
    peers: [writer, reader], dmBudget: { remaining: 1 },
  }, runtime.getConfig(), new AbortController().signal, [writer.id])
  await runtime.ask({ botIdOrName: room.id, sessionId, text: '@Reader ' + query, dmFrom: writer })
  assert.equal(calls.length, 2)
  for (const { prompt, system } of calls) {
    assert.ok(prompt.includes(query))
    assert.ok(!system.includes(original))
  }
})

test('Public evidence only reaches the same room and project, with live member and session checks', async t => {
  const { runtime, store, room, writer, reader, first, next, read, session, team, commit, input } = fixture(t)
  const { done } = await commit()
  const other = team('Elsewhere')
  const clean = session(room, { contextMode: 'clean' })
  for (const extra of [
    { room: other, sessionId: session(other) }, { room: undefined, sessionId: session(reader) },
    { sessionId: session(room, { project: { cwd: testTempDir(t, 'cete-other-') } }) },
    { sessionId: clean }, { independentReview: true }, { privateConsultation: true }, { inspectOnly: true },
    { userText: 'Aurora: only use this message' }, { userText: 'Compare the weather' },
    { userText: 'Aurora sk-' + 'z'.repeat(26) }, { memoryTokenBudget: 48 }, { sessionId: first, beforeSeq: 1 },
  ]) assert.ok(!(await read(extra)).systemPrompt.includes(original), JSON.stringify(extra))
  assert.ok((await read({ sessionId: first })).systemPrompt.includes(original))
  const later = runtime.dispatchAsyncTask({ ...input(next), deferStart: true })
  const privateTask = runtime.dispatchAsyncTask({ ...input(next), deferStart: true, postResultToConversation: false })
  const sibling = runtime.dispatchAsyncTask({ ...input(first), deferStart: true, chainId: done.chainId })
  assert.ok((await read({ speaker: writer, currentTaskId: later.id, memoryQueries: ['export', 'Aurora'] })).systemPrompt.includes(original))
  assert.ok(!(await read({ currentTaskId: later.id })).systemPrompt.includes(original))
  assert.ok(!(await read({ speaker: writer, currentTaskId: privateTask.id })).systemPrompt.includes(original))
  assert.ok(!(await read({ speaker: writer, sessionId: first, currentTaskId: sibling.id })).systemPrompt.includes(original))
  store.saveBot({ ...room, useRoleMemory: false })
  assert.ok(!(await read()).systemPrompt.includes(original))
  store.saveBot({ ...room, memberIds: [writer.id, reader.id], useRoleMemory: true })
  assert.ok(!(await read()).systemPrompt.includes(original))
  store.saveBot({ ...room, useRoleMemory: true })
  assert.ok((await read()).systemPrompt.includes(original))
  store.archiveSession(room.id, first)
  assert.ok(!(await read()).systemPrompt.includes(original))
  assert.equal(runtime.memory.list().length, 0)
})

test('No implicit sharing of hidden, sensitive, unverified, manual or clean assignments', async t => {
  const { runtime, room, session, commit, read } = fixture(t)
  await commit({ user: 'Aurora 保密' })
  await commit({ user: 'Do not remember Aurora' })
  await commit({ user: 'Aurora sk-' + 'z'.repeat(26) })
  await commit({ message: { dmFromBotId: 'private' } })
  await commit({ guidance: 'This time only' })
  await commit({ review: { source: 'host' } })
  await commit({ review: { reviewerId: 'not-the-reviewer' } })
  await commit({ review: { missingEvidence: true } })
  await commit({ review: { outcome: 'returned' } })
  await commit({ task: { postResultToConversation: false } })
  await commit({ sessionId: session(room, { contextMode: 'clean' }) })
  const config = runtime.getConfig()
  runtime.getConfig = () => ({ ...config, memoryWritePolicy: 'manual' })
  await commit()
  runtime.getConfig = () => ({ ...config, memoryWritePolicy: 'learn', backgroundModelMode: 'off' })
  await commit()
  runtime.getConfig = () => config
  assert.deepEqual((await read()).trace.loadedMemories, [])
})

test('A missing proof is neither a failed lesson nor a rework when a different member supplies it', () => {
  const review = { source: 'reviewer', outcome: 'paused', missingEvidence: true, reason: 'Aurora needs a replay.', preview: 'Aurora' }
  const acceptance = { reviewer: { id: 'editor' }, reviews: [review], criteria: [], reworks: [] }
  const task = { ownerId: 'writer', objective: 'Compare exports', status: 'paused', acceptance }
  assert.equal(consolidationEvidence(task, ''), undefined)
  assert.equal(taskLessonInput(task, ''), undefined)
  acceptance.reviews.push({ source: 'reviewer', outcome: 'accepted', reason: 'Aurora matches the replay.' })
  assert.equal(taskLessonInput({ ...task, status: 'completed' }, ''), undefined)
})

test('An acceptance requiring an independent check also loses its citation if that evidence disappears', async t => {
  let checked = false
  const { runtime, store, room, first, request, input, read } = fixture(t, async ({ prompt, registered }) => {
    if (prompt.includes('[Independent read-only review]')) {
      if (!checked) return '{"decision":"unverified","evidence":"Recheck peak memory."}'
      assert.ok(prompt.includes('Independent replay found 24 MB'))
      return '{"decision":"accept","evidence":"Replay agreed."}'
    }
    if (prompt.includes('[Background task #task-review-')) return 'Ready.'
    if (prompt.includes('[Interim team decision]')) {
      const tool = registered.get('cete_delegate_async')
      await tool.execute({ bot: 'Reader', inspectOnly: true, firstLineChoices: [], objective: 'Run replay' })
      const extra = runtime.tasks.listTasks().find(task => task.objective === 'Run replay')
      await tool.execute({ bot: 'Writer', retryOf: task.id, inspectOnly: false, firstLineChoices: [],
        dependsOnTaskIds: [extra.id], objective: 'Check against the replay' })
      return 'Queued.'
    }
    if (prompt.includes('Run replay')) { checked = true; return 'Independent replay found 24 MB' }
    return original
  })
  const lead = store.saveBot({ kind: 'bot', name: 'Lead', mode: 'agent' })
  store.saveBot({ ...room, memberIds: [...room.memberIds, lead.id] })
  const task = runtime.dispatchAsyncTask({ ...input(first, request(first, query).id), requesterId: lead.id, notifyBotId: lead.id })
  for (let i = 0; i < 400 && !runtime.tasks.listTasks().some(x => x.kind === 'decision' && !x.decisionFor && x.status === 'completed'); i++) await delay(10)
  const done = runtime.tasks.getTask(task.id)
  assert.equal(done.status, 'completed', JSON.stringify(done))
  assert.equal(done.acceptance.evidenceTaskIds.length, 1)
  assert.ok((await read()).systemPrompt.includes(original))
  const target = { targetId: room.id, sessionId: first }
  const proof = store.readAllMessages(target).find(m => m.text.includes('Independent replay found 24 MB'))
  store.deleteMessage(target, proof.id)
  assert.ok(!(await read()).systemPrompt.includes(original))
})

test('The exact published version is required before and after a late delivery', async t => {
  const { runtime, store, room, first, commit, read } = fixture(t)
  const { done } = await commit({ deliver: false })
  assert.ok(!(await read()).systemPrompt.includes(original))
  retryTaskDeliveries(runtime.tasks, store)
  const found = await read()
  assert.ok(found.systemPrompt.includes(original))
  assert.doesNotMatch(found.systemPrompt, /private scratchpad/)
  const refs = runtime.memory.publicationRefs(found.decisionRefs)
  const prior = { role: 'bot', sharedDecisionRefs: refs, text: 'Prior answer' }
  assert.deepEqual(runtime.maintenance.forPrompt(room.id, [prior]), [prior])
  const target = { targetId: room.id, sessionId: first }
  const receipt = store.readAllMessages(target).find(m => m.reviewTaskId === done.id)
  store.deleteMessage(target, receipt.id)
  assert.ok(!(await read()).systemPrompt.includes(original))
  assert.ok(!runtime.maintenance.forPrompt(room.id, [prior])[0].text.includes(prior.text))
})

test('Without a bound project an accepted receipt belongs to its original session alone', async t => {
  const { store, room, read, commit } = fixture(t)
  const a = store.createSession(room.id, { title: 'Personal' }).id
  const b = store.createSession(room.id, { title: 'Other' }).id
  assert.equal(store.projectFor(room.id, a), undefined)
  await commit({ sessionId: a })
  assert.ok((await read({ sessionId: a })).systemPrompt.includes(original))
  for (const sessionId of [b, undefined]) assert.ok(!(await read({ sessionId })).systemPrompt.includes(original))
  assert.ok(!(await read()).systemPrompt.includes(original))
})

test('The task ID and a progress question resolve public excerpts only, including long results', async t => {
  const { read, commit, runtime, room, next } = fixture(t)
  const text = original + '\n' + '测量数据 '.repeat(1100) + 'HiddenRemainder785'
  const { done } = await commit({ text })
  for (const userText of [done.id, '上次验收了什么？', 'What was the last reviewed delivery?']) {
    const { systemPrompt, trace } = await read({ userText })
    assert.match(systemPrompt, /Aurora/)
    assert.match(systemPrompt, /"excerpt":true/)
    assert.doesNotMatch(systemPrompt, /HiddenRemainder785/)
    assert.ok(trace.loadedMemories[0].preview.includes(done.id))
  }
  assert.deepEqual((await read({ userText: 'HiddenRemainder785' })).trace.loadedMemories, [])
  await commit({ text: 'Aurora uses streaming for imports.' })
  await runtime.ask({ botIdOrName: room.id, sessionId: next, text: '@Reader Correction: ' + done.id + ' Aurora export measurement changed.' })
  const found = await read()
  assert.match(found.systemPrompt, /streaming for imports/)
  assert.doesNotMatch(found.systemPrompt, /分块写入/)
})

test('A public correction or withdrawal retires a cited delivery and any later work relying on it', async t => {
  const { runtime, room, next, commit, read } = fixture(t)
  const { done } = await commit()
  const parent = await read()
  const child = await commit({ text: 'Aurora tests cover the new chunked export.', decisionRefs: parent.decisionRefs })
  const other = 'Aurora imports can resume after interruption.'
  await commit({ text: other })
  assert.equal(runtime.tasks.canReuseResult(child.done.id, room.id), true)
  await runtime.ask({ botIdOrName: room.id, sessionId: next, text: '@Reader 更正，Aurora 导出结果有误。' })
  assert.equal(runtime.tasks.canReuseResult(child.done.id, room.id), false)
  await runtime.maintenance.learnFromTask(done, '', () => true)
  const corrected = await read()
  assert.ok(!corrected.systemPrompt.includes(original))
  assert.ok(corrected.systemPrompt.includes(other))
  const fresh = await commit()
  assert.ok((await read()).systemPrompt.includes(original))
  await runtime.ask({ botIdOrName: room.id, sessionId: next, text: '@Reader Forget ' + fresh.done.id })
  assert.ok(!(await read()).systemPrompt.includes(original))
})

test('Ambiguous corrections hold every matching receipt until the user identifies one, including after restart', async t => {
  const { runtime, room, next, commit, request, read, start } = fixture(t)
  const first = await commit({ text: 'Aurora importing takes seven seconds.' })
  const second = await commit({ text: 'Aurora exporting takes two seconds.' })
  const correct = (host, message) => host.maintenance.reviseProjectEvidence(room, next, message)
  for (const text of ['Correction: ' + first.done.id + '-wrong Aurora', 'Is this a correction: Aurora?', 'Forget another topic']) {
    correct(runtime, request(next, text))
  }
  assert.equal((await read()).trace.loadedMemories.length, 2)
  const correction = request(next, 'Correction: Aurora timing measurements changed.')
  correct(runtime, correction)
  const held = await read({ userText: correction.text, beforeSeq: correction.seq })
  assert.deepEqual(held.trace.memoryGap, { action: 'ask', reason: 'conflict' })
  assert.doesNotMatch(held.systemPrompt, /seven seconds|two seconds/)
  runtime.dispose()
  const { runtime: reopened } = start()
  assert.deepEqual((await read({}, reopened)).trace.loadedMemories, [])
  const message = reopened.getStore().appendMessage({ targetId: room.id, sessionId: next },
    { role: 'user', status: 'done', text: '撤回 ' + first.done.id })
  correct(reopened, message)
  const found = await read({}, reopened)
  assert.deepEqual(found.trace.loadedMemories.map(m => m.id), ['review:' + second.done.id])
  assert.doesNotMatch(found.systemPrompt, /seven seconds/)
})

test('A withdrawal can also identify a whole public delivery without a task number', async t => {
  const { runtime, room, next, commit, request, read } = fixture(t)
  await commit()
  const other = await commit({ text: 'Aurora 导出还支持增量模式。' })
  runtime.maintenance.reviseProjectEvidence(room, next, request(next, '忘记 ' + original))
  const found = await read()
  assert.deepEqual(found.trace.loadedMemories.map(m => m.id), ['review:' + other.done.id])
  assert.ok(!found.systemPrompt.includes(original))
})

test('Revised or held decisions, changed task data and removed prompts invalidate the previous evidence', async t => {
  const { runtime, store, room, first, read, commit } = fixture(t)
  const decision = runtime.memory.create({ scope: 'room', scopeId: room.id, type: 'decision', content: 'Policy X' })
  const { done } = await commit({ decisionRefs: [{ id: decision.id, updatedAtMs: decision.updatedAtMs }] })
  const found = await read()
  assert.ok(found.systemPrompt.includes(original))
  assert.ok(found.decisionRefs.some(ref => ref.id === decision.id))
  const pending = runtime.memory.create({ scope: 'room', scopeId: room.id, type: 'decision', content: 'Policy Z',
    targetMemoryId: decision.id, previousContent: decision.content, suggestedAction: 'update', status: 'pending' })
  assert.ok(!(await read()).systemPrompt.includes(original))
  runtime.memory.confirmPending(pending.id, { action: 'dismiss' })
  assert.ok((await read()).systemPrompt.includes(original))
  runtime.memory.update(decision.id, { content: 'Policy Y', expectedUpdatedAtMs: decision.updatedAtMs })
  assert.ok(!(await read()).systemPrompt.includes(original))
  assert.equal(runtime.tasks.canReuseResult(done.id, room.id), false)
  const fresh = await commit()
  assert.ok((await read()).systemPrompt.includes(original))
  runtime.tasks.database.prepare("UPDATE collab_tasks SET acceptance_json=json_set(acceptance_json,'$.reviews[0].atMs',0) WHERE id=?").run(fresh.done.id)
  assert.ok(!(await read()).systemPrompt.includes(original))
  const latest = await commit()
  assert.ok((await read()).systemPrompt.includes(original))
  store.deleteMessage({ targetId: room.id, sessionId: first }, latest.source.id)
  assert.ok(!(await read()).systemPrompt.includes(original))
})
