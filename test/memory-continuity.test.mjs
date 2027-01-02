import assert from 'node:assert/strict'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { CeteRuntime, CeteStore, createCeteFetchRoutes } from '../packages/core/src/host.ts'
import { buildTurnContext } from '../packages/core/src/context/builder.ts'
import { deliveryHost } from './fixtures/delivery-host.mjs'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

function setup(t, run = async () => 'ok') {
  const { runtime, store } = deliveryHost(testTempDir(t, 'cete-continuity-'), run)
  trackDisposable(t, runtime)
  const [worker, reviewer] = ['Writer', 'Editor'].map(name =>
    store.saveBot({ name, kind: 'bot', mode: 'agent', roleMemory: { enabled: true, content: name + '-note' } }))
  const room = store.saveBot({ name: 'Desk', kind: 'room', memberIds: [worker.id, reviewer.id] })
  const save = (content, extra = {}) => runtime.memory.create({
    scope: 'room', scopeId: room.id, type: 'decision', content, ...extra,
  })
  const build = (options = {}) => buildTurnContext({
    speaker: worker, room, userText: 'stocktaking', baseSystemPrompt: '', allSkills: [], memoryService: runtime.memory, ...options,
  })
  return { runtime, store, worker, reviewer, room, save, build }
}

test('An approved decision is a one-room projection with no access to the source', t => {
  const { runtime, worker, reviewer, room, save, build, store } = setup(t)
  const db = runtime.memory
  const other = store.saveBot({ kind: 'room', name: 'Unrelated', memberIds: [worker.id, reviewer.id] })
  const source = save('stocktaking privateAlpha', { scope: 'bot', scopeId: worker.id, dmOnly: true,
    sourceConversationId: worker.id, sourceMessageId: 'privateMsg', tags: ['sensitiveTag'] })
  const release = db.publish(source, room.id, 'stocktaking close at noon')
  assert.equal(release.scope, 'room')
  assert.equal(release.type, 'decision')
  assert.equal(release.scopeId, room.id)
  for (const speaker of [worker, reviewer]) {
    const state = build({ speaker })
    assert.match(JSON.stringify(state), /stocktaking close at noon/)
    assert.doesNotMatch(JSON.stringify([state, db.get(release.id)]), /privateAlpha|privateMsg|sensitiveTag/)
    assert.deepEqual(state.decisionRefs.map(r => r.id), [release.id])
    assert.doesNotMatch(JSON.stringify(build({ speaker, room: other })), /privateAlpha|close at noon/)
  }
  assert.throws(() => db.publish(source, room.id, 'duplicate'))
  assert.throws(() => db.publish(release, other.id, 'transitive'))
  assert.throws(() => db.publish(source, other.id, 'password=LongFakeCredential0123'))
  assert.throws(() => db.update(release.id, { scopeId: other.id }))
  assert.throws(() => db.update(release.id, { content: 'independent copy' }))
  const list = db.list({})
  db.annotatePublications(list)
  assert.deepEqual(list.find(m => m.id === source.id).publications, [{ id: release.id, roomId: room.id }])
  assert.equal(list.find(m => m.id === release.id).published, true)
  assert.deepEqual(db.list({ scope: 'room', scopeId: room.id }).map(m => m.publications), [undefined])
  db.archive(release.id)
  assert.equal(db.get(source.id).status, 'active')
  assert.throws(() => db.restore(release.id))
  assert.doesNotMatch(JSON.stringify(build()), /close at noon/)
  assert.notEqual(db.publish(source, room.id, 'stocktaking close at one').id, release.id)
})

for (const change of ['update', 'approve', 'archive', 'expire', 'remove']) {
  test('Retire a linked decision when the source changes via ' + change, t => {
    const { runtime, worker, room, save, build } = setup(t)
    const db = runtime.memory
    const scope = { scope: 'bot', scopeId: worker.id, dmOnly: true }
    const source = save('stocktaking privateOrigin', { ...scope, expiresAtMs: Date.now() + 600000 })
    const release = db.publish(source, room.id, 'stocktaking noon')
    assert.equal(release.expiresAtMs, source.expiresAtMs)
    const before = build().decisionRefs
    assert.equal(before.length, 1)
    db.markUsed([source.id, release.id])
    assert.deepEqual(db.revisedRoomDecisions(room.id, before), [])
    if (change === 'approve') {
      const suggestion = save('stocktaking privateRevision', { ...scope, status: 'pending',
        previousContent: source.content, targetMemoryId: source.id, suggestedAction: 'update' })
      assert.throws(() => db.publish(source, 'third', 'stale decision'))
      assert.doesNotMatch(JSON.stringify(build()), /noon|privateOrigin|privateRevision/)
      assert.equal(db.revisedRoomDecisions(room.id, before), undefined)
      db.confirmPending(suggestion.id, { action: 'approve' })
    }
    if (change === 'archive') { db.archive(source.id); db.restore(source.id) }
    if (change === 'remove') db.remove(source.id)
    if (change === 'expire') db.update(source.id, { expiresAtMs: Date.now() - 1 })
    if (change === 'update') db.update(source.id, { content: 'stocktaking privateRevision' })
    assert.equal(db.get(release.id).status, 'archived')
    assert.equal(db.revisedRoomDecisions(room.id, before), undefined)
    assert.throws(() => db.publish(source, room.id, 'stale approval'))
    assert.throws(() => db.restore(release.id))
    assert.doesNotMatch(JSON.stringify(build()), /noon|privateOrigin|privateRevision/)
  })
}

test('A consultation keeps the original audience, including memory tools', async t => {
  const reads = []
  const { runtime, worker, reviewer, save } = setup(t, async ({ prompt, registered, system }) => {
    if (prompt === 'consult') {
      const result = await registered.get('cete_dm').execute({ bot: reviewer.name, message: 'stocktaking' },
        { signal: new AbortController().signal, callId: 'example' })
      return result.reply
    }
    const search = await registered.get('cete_memory_search').execute({ query: 'stocktaking' })
    const list = await registered.get('cete_memory_list').execute({ scope: 'bot' })
    reads.push({ system, search: search.summary, list: list.summary, write: registered.has('cete_memory_save') })
    return 'ok'
  })
  for (const dmOnly of [false, true]) {
    save('stocktaking ' + (dmOnly ? 'privateAlphabet' : 'sharedAlphabet'),
      { scope: 'bot', scopeId: reviewer.id, pinned: true, dmOnly })
  }
  await runtime.ask({ botIdOrName: worker.id, text: 'consult' })
  await runtime.ask({ botIdOrName: reviewer.id, text: 'stocktaking' })
  assert.equal(reads.length, 2)
  for (const channel of ['system', 'search', 'list']) {
    assert.equal(reads[0][channel].includes('privateAlphabet'), false, channel)
    assert.match(reads[0][channel], /sharedAlphabet/)
    assert.match(reads[1][channel], /privateAlphabet/)
  }
  assert.equal(reads[0].write, false)
})

for (const reviewed of [false, true]) for (const tool of ['cete_memory_search', 'cete_memory_list']) {
  test('Delivery checks a decision first seen via ' + tool + (reviewed ? ' with review' : ''), async t => {
    let seen
    const { runtime, room, worker, reviewer, save } = setup(t, async ({ registered }) => {
      const decision = save('stocktaking limit 70')
      seen = (await registered.get(tool).execute({ query: 'stocktaking', scope: 'room' })).summary
      runtime.memory.update(decision.id, { status: 'archived' })
      return '70'
    })
    const { id } = runtime.dispatchAsyncTask({ conversationId: room.id, ownerIdOrName: worker.id, ...(reviewed && { reviewerId: reviewer.id, reviewReworks: 0 }), objective: 'stocktaking' })
    for (let i = 0; i < 600 && !['completed', 'failed', 'paused'].includes(runtime.tasks.getTask(id).status); i++) await delay(10)
    assert.match(seen, /stocktaking limit 70/)
    assert.equal(runtime.tasks.getTask(id).status, 'paused')
  })
}

test('Delegated semantic selection cannot send private records to a ranker', async t => {
  const { selectSemanticMatches } = await import('../packages/core/src/memory/recall/semantic.ts')
  const { runtime, reviewer, worker, save } = setup(t)
  for (const dmOnly of [true, false]) {
    save(dmOnly ? 'privateCodename' : 'sharedCodename', { scope: 'bot', scopeId: reviewer.id, dmOnly })
  }
  let input
  await selectSemanticMatches(runtime.memory, {
    botId: reviewer.id, conversationId: worker.id, queryText: 'inventory target',
  }, async payload => { input = payload; return '[]' })
  assert.match(input, /sharedCodename/)
  assert.doesNotMatch(input, /privateCodename/)
})

test('A consulted teammate carries the decision revision back to the task owner', async t => {
  let received
  const { runtime, room, worker, reviewer, save } = setup(t, async ({ registered, system }) => {
    if (system.includes('[Private Teammate DM Context]')) {
      const decision = save('stocktaking limit 52')
      const result = await registered.get('cete_memory_search').execute({ query: 'stocktaking' })
      runtime.memory.update(decision.id, { status: 'archived' })
      return result.summary
    }
    received = (await registered.get('cete_dm').execute({ bot: reviewer.name, message: 'stocktaking' },
      { signal: new AbortController().signal, callId: 'audit' })).reply
    return received
  })
  const { id } = runtime.dispatchAsyncTask({ conversationId: room.id, ownerIdOrName: worker.id, objective: 'consult' })
  for (let i = 0; i < 600 && !['completed', 'failed', 'paused'].includes(runtime.tasks.getTask(id).status); i++) await delay(10)
  assert.match(received, /stocktaking limit 52/)
  assert.equal(runtime.tasks.getTask(id).status, 'paused')
})

test('A queued coordinator receives each current contribution once and skips a retired one', async t => {
  const turns = []
  const { runtime, room, store, worker, reviewer, save } = setup(t, async ({ prompt, system }) => {
    turns.push(prompt)
    if (prompt.includes('[Team summary]')) return 'finished'
    if (prompt.includes('compute stocktaking')) {
      assert.match(system, /stocktaking closing at noon/)
      return 'firstBoundAnswer'
    }
    return 'secondIndependentAnswer'
  })
  const lead = store.saveBot({ name: 'Lead', kind: 'bot', mode: 'agent' })
  store.saveBot({ ...room, memberIds: [...room.memberIds, lead.id] })
  const input = { conversationId: room.id, chainId: 'twoIndependentReviews', notifyBotId: lead.id, postResultToConversation: false }
  const blocked = runtime.scheduler.tryAcquire(lead)
  const stages = () => runtime.tasks.listTasks({ ownerId: lead.id })
  try {
    const other = runtime.dispatchAsyncTask({ ...input, ownerIdOrName: reviewer.id, objective: 'check compatibility' })
    const release = save('stocktaking closing at noon')
    const prior = runtime.dispatchAsyncTask({ ...input, ownerIdOrName: worker.id, objective: 'compute stocktaking' })
    for (let i = 0; i < 600 && !stages().length; i++) await delay(10)
    assert.equal(stages().length, 1)
    assert.doesNotMatch(stages()[0].objective, /firstBoundAnswer|secondIndependentAnswer/)
    assert.deepEqual(stages()[0].dependsOnTaskIds.slice().sort(), [prior.id, other.id].sort())
    runtime.memory.archive(release.id)
  } finally { blocked() }
  for (let i = 0; i < 600 && stages()[0]?.status !== 'completed'; i++) await delay(10)
  assert.equal(stages()[0].status, 'completed')
  const [wake] = turns.filter(p => p.includes('[Team summary]'))
  assert.doesNotMatch(wake, /firstBoundAnswer/)
  assert.equal(wake.match(/secondIndependentAnswer/g)?.length, 1)
})

test('A source can release different conclusions to overlapping rooms and retire each independently', t => {
  const { runtime, worker, reviewer, room, save, build, store } = setup(t)
  const other = store.saveBot({ kind: 'room', name: 'Shipping', memberIds: [worker.id, reviewer.id] })
  const db = runtime.memory
  const source = save('stocktaking vendor-only credentials omitted', { scope: 'bot', scopeId: worker.id, dmOnly: true })
  const first = db.publish(source, room.id, 'stocktaking reserve bay North', true)
  const second = db.publish(source, other.id, 'stocktaking reserve bay South', true)
  const read = target => build({ speaker: reviewer, room: target }).systemPrompt
  assert.match(read(room), /bay North/)
  assert.doesNotMatch(read(room), /bay South|vendor-only/)
  assert.match(read(other), /bay South/)
  assert.doesNotMatch(read(other), /bay North|vendor-only/)
  db.archive(first.id)
  assert.doesNotMatch(read(room), /reserve bay/)
  assert.match(read(other), /bay South/)
  assert.equal(db.get(source.id).status, 'active')
  const renewed = db.publish(source, room.id, 'stocktaking reserve bay East', true)
  assert.notEqual(renewed.id, first.id)
  assert.equal(db.revisedRoomDecisions(room.id, [first]), undefined)
  assert.deepEqual(db.revisedRoomDecisions(other.id, [second]), [])
  assert.match(read(room), /bay East/)
  db.update(source.id, { content: 'stocktaking private revision' })
  for (const destination of [room, other]) assert.doesNotMatch(read(destination), /reserve bay|private revision/)
})

test('A room pin is local and loses its priority when the source is withdrawn', t => {
  const { runtime, worker, room, store, save, build } = setup(t)
  const db = runtime.memory
  const other = store.saveBot({ kind: 'room', name: 'Outside', memberIds: [worker.id] })
  const source = save('InternalOnly', { scope: 'bot', scopeId: worker.id, dmOnly: true })
  const pinned = db.publish(source, room.id, 'Evergreen choice', true)
  const regular = db.publish(source, other.id, 'Willow choice')
  assert.equal(pinned.pinned, true)
  assert.equal(regular.pinned, false)
  assert.equal(db.get(source.id).pinned, false)
  assert.match(build({ userText: 'hello' }).systemPrompt, /Evergreen choice/)
  assert.doesNotMatch(build({ room: other, userText: 'hello' }).systemPrompt, /Evergreen|InternalOnly/)
  db.remove(source.id)
  assert.doesNotMatch(build({ userText: 'hello' }).systemPrompt, /Evergreen|InternalOnly/)
})

test('Withdrawing a shared decision hides bound replies from subsequent turns while preserving the visible history', async t => {
  const turns = []
  const { runtime, store, room, worker, reviewer, save } = setup(t, async ({ prompt, system }) => {
    turns.push({ prompt, system })
    return ['boundChatResult', 'boundBackgroundResult', 'boundCurrentResult'][turns.length - 1] ?? 'ok'
  })
  store.appendMessage(room.id, { role: 'user', status: 'done', text: 'unaffected ledger' })
  const source = save('never-copy-private', { scope: 'bot', scopeId: worker.id, dmOnly: true })
  const pub = runtime.memory.publish(source, room.id, 'stocktaking noon', true)
  const ask = () => runtime.ask({ botIdOrName: room.id, text: '@' + reviewer.name + ' stocktaking' })
  await ask()
  const task = runtime.dispatchAsyncTask({ ownerIdOrName: worker.id, conversationId: room.id,
    objective: 'review stocktaking', postResultToConversation: true })
  for (let i = 0; i < 600 && runtime.tasks.getTask(task.id).status !== 'completed'; i++) await delay(10)
  assert.equal(runtime.tasks.getTask(task.id).status, 'completed')
  await ask()
  assert.match(turns[2].prompt, /boundChatResult/)
  assert.match(turns[2].prompt, /boundBackgroundResult/)
  const messages = store.readAllMessages(room.id)
  const bound = messages.filter(m => m.role === 'bot')
  assert.equal(bound.length, 3)
  for (const m of bound) assert.deepEqual(m.sharedDecisionRefs, [{ id: pub.id, updatedAtMs: pub.updatedAtMs }])
  assert.doesNotMatch(JSON.stringify(messages), new RegExp(source.id + '|never-copy-private'))
  const route = createCeteFetchRoutes(runtime).find(r => r.path === '/api/cete/messages')
  const history = async () => (await (await route.fetch(new Request('http://localhost/api/cete/messages?botId=' + room.id))).json()).messages
  assert.ok((await history()).every(m => !m.outdatedBasis))
  runtime.memory.archive(pub.id)
  await ask()
  assert.match(turns[3].prompt, /unaffected ledger/)
  assert.deepEqual((await history()).filter(m => m.outdatedBasis).map(m => m.id), bound.map(m => m.id))
  assert.ok(store.readAllMessages(room.id).every(m => !m.outdatedBasis))
  assert.doesNotMatch(JSON.stringify(turns[3]), /bound(Chat|Background|Current)Result|stocktaking noon|never-copy-private/)
  assert.equal(store.readAllMessages(room.id).filter(m => m.text.includes('Result')).length, 3)
})

test('A withdrawn decision retires dependent handoffs but preserves owner history and unrelated work', async t => {
  const observed = []
  const { runtime, room, worker, reviewer, save } = setup(t, async ({ prompt, registered, system }) => {
    if (prompt.includes('compute stocktaking')) {
      assert.match(system, /stocktaking closing at noon/)
      return 'oldBoundResult'
    }
    if (prompt.includes('make second draft')) return 'derivedBoundResult'
    if (prompt.includes('independent receipt')) return 'unrelatedResult'
    observed.push(prompt)
    const status = registered.get('cete_task_status')
    for (const args of [{}, { taskId: original }, { taskId: original, field: 'result' },
      { taskId: original, field: 'result', query: 'old' }, { taskId: draft }]) {
      observed.push((await status.execute(args)).summary)
    }
    return 'fresh computation'
  })
  const dispatch = async (objective, dependsOnTaskIds = [], owner = worker) => {
    const { id } = runtime.dispatchAsyncTask({ objective, dependsOnTaskIds, conversationId: room.id,
      ownerIdOrName: owner.id, postResultToConversation: false })
    for (let i = 0; i < 600 && !['completed', 'failed', 'paused'].includes(runtime.tasks.getTask(id).status); i++) await delay(10)
    assert.equal(runtime.tasks.getTask(id).status, 'completed', runtime.tasks.getTask(id).error)
    return id
  }
  const extra = await dispatch('independent receipt')
  const source = save('stocktaking InternalOnly', { scope: 'bot', scopeId: worker.id, dmOnly: true })
  const release = runtime.memory.publish(source, room.id, 'stocktaking closing at noon')
  const original = await dispatch('compute stocktaking')
  const draft = await dispatch('make second draft', [original], reviewer)
  const flags = () => runtime.attachLiveProgress(runtime.tasks.listTasks({ conversationId: room.id, preview: true }))
    .filter(row => row.outdatedBasis).map(row => row.id).sort()
  assert.deepEqual(flags(), [])
  runtime.memory.archive(release.id)
  assert.deepEqual(flags(), [original, draft].sort())
  await dispatch('combine applicable results', [draft, extra, original], reviewer)
  assert.equal(runtime.tasks.getTask(original).result, 'oldBoundResult')
  assert.equal(observed.length, 6)
  assert.match(observed[0], /unrelatedResult/)
  for (const view of observed) assert.doesNotMatch(view, /oldBoundResult|derivedBoundResult|InternalOnly/)
})

test('Handoffs share a bounded preview budget without widening task list previews', async t => {
  let received
  const { runtime, room, worker } = setup(t, async ({ prompt }) => {
    if (prompt.includes('collect findings')) {
      received = prompt
      return 'received'
    }
    return '📄'.repeat(950) + ' visible ending ' + 'x'.repeat(1000) + ' excess marker'
  })
  const send = (objective, dependsOnTaskIds = []) => runtime.dispatchAsyncTask({
    conversationId: room.id, ownerIdOrName: worker.id, objective, dependsOnTaskIds,
  }).id
  const deps = [send('requirements'), send('findings')]
  const id = send('collect findings', deps)
  for (let i = 0; i < 600 && !['completed', 'failed', 'paused'].includes(runtime.tasks.getTask(id).status); i++) await delay(10)
  assert.equal(received.match(/visible ending/g)?.length, 2)
  assert.doesNotMatch(received, /excess marker/)
  assert.equal(Array.from(runtime.tasks.getTask(deps[0], true).result).length, 800)
})

for (const change of ['worker', 'reviewer', 'archive', 'other']) {
  test('Room delivery checks decision revisions without replaying work: ' + change, async t => {
    let workers = 0, reviews = 0
    const { runtime, room, worker, reviewer, save } = setup(t, async ({ prompt, system }) => {
      const review = prompt.includes('[Independent read-only review]')
      if (review) reviews++
      else workers++
      assert.match(system, /stocktaking limit 42/)
      if (change === (review ? 'reviewer' : 'worker')) runtime.memory.update(decision.id, { content: 'stocktaking limit 68' })
      if (review && change === 'archive') runtime.memory.update(decision.id, { status: 'archived' })
      if (review && change === 'other') runtime.memory.update(other.id, { content: 'private draft' })
      return review ? JSON.stringify({ decision: 'accept', evidence: 'Limit 42.' }) : '42'
    })
    const decision = save('stocktaking limit 42')
    const other = save('private note', { scope: 'bot', scopeId: worker.id, dmOnly: true })
    const { id } = runtime.dispatchAsyncTask({ conversationId: room.id, ownerIdOrName: worker.id,
      reviewerId: reviewer.id, objective: 'stocktaking limit', reviewReworks: change === 'archive' ? 2 : 0 })
    for (let i = 0; i < 600 && !['completed', 'failed', 'paused'].includes(runtime.tasks.getTask(id).status); i++) await delay(10)
    const task = runtime.tasks.getTask(id)
    assert.equal(workers, 1)
    assert.equal(reviews, change === 'worker' ? 0 : 1)
    assert.equal(task.status, change === 'other' ? 'completed' : 'paused')
    if (change !== 'other') {
      assert.match(task.acceptance.reviews.at(-1).reason, /本群决定已变化/)
      assert.ok(!task.result && !task.reviewPhase)
      assert.equal(task.acceptance.reworks.length, 0)
    }
  })
}

for (const stage of ['worker', 'review', 'twice', 'tool', 'command', 'lost']) {
  test('A refreshed draft is bounded and read-only: ' + stage, async t => {
    let workers = 0, reviews = 0
    const { runtime, room, worker, reviewer, save } = setup(t, async ({ prompt, system, cwd, tool }) => {
      const review = prompt.includes('[Independent read-only review]')
      if (review) reviews++
      else workers++
      if (!review && stage === 'tool') await tool('read', {}, async () => ({ value: 'ok' }))
      if (!review && stage === 'command') await tool('pwsh', { command: 'test' },
        async () => ({ value: { kind: 'foreground', cwd, exitCode: 0 } }))
      if (workers === 1 && review === (stage !== 'worker')) {
        runtime.memory.update(decision.id, { content: stage === 'lost' ? 'unrelated topic' : 'stocktaking limit 68' })
      }
      if (workers === 2 && !review && stage !== 'lost') {
        assert.match(system, /stocktaking limit 68/)
        await assert.rejects(tool('pwsh', { command: 'test' }, async () => assert.fail('command repeated')), /只读复核/)
      }
      if (stage === 'twice' && reviews === 2) runtime.memory.update(decision.id, { content: 'stocktaking limit 92' })
      return review ? JSON.stringify({ decision: 'accept', evidence: 'Verified.' }) : workers === 1 ? '42' : '68'
    })
    const decision = save('stocktaking limit 42')
    const { id } = runtime.dispatchAsyncTask({ conversationId: room.id, ownerIdOrName: worker.id,
      reviewerId: reviewer.id, objective: 'stocktaking limit' + (stage === 'command' ? '\n验收命令：test' : ''), reviewReworks: 2 })
    for (let i = 0; i < 600 && !['completed', 'failed', 'paused'].includes(runtime.tasks.getTask(id).status); i++) await delay(10)
    const task = runtime.tasks.getTask(id)
    const retry = !['tool','command'].includes(stage)
    assert.equal(task.status, ['worker','review'].includes(stage) ? 'completed' : 'paused', task.error)
    assert.equal(workers, retry ? 2 : 1)
    assert.equal(task.acceptance.reworks.length, retry ? 1 : 0)
    if (retry) assert.deepEqual(task.acceptance.reviews[0].refreshDecisionIds, [decision.id])
    if (task.status === 'completed') assert.equal(task.result,'68')
  })
}

test('Project decisions keep their rationale in the room and disappear when archived', t => {
  const { runtime, build, save, room } = setup(t)
  const decision = save('stocktaking paused\nReason: missing invoices\nRevisit when: new invoices arrive')
  assert.match(build().systemPrompt, /Revisit when: new invoices arrive/)
  assert.match(build().systemPrompt, /old decision grants no new permission/)
  assert.doesNotMatch(build({ room: { ...room, id: 'another-room' } }).systemPrompt, /missing invoices/)
  runtime.memory.update(decision.id, { status: 'archived' })
  assert.doesNotMatch(build().systemPrompt, /missing invoices/)
})

test('An active room decision survives competing role defaults, while a pending revision stays withheld', t => {
  const { runtime, room, worker, reviewer, save } = setup(t)
  const shared = save('Stocktaking delivery cutoff is 18:00 for this warehouse.')
  const memory = runtime.memory
  for (const speaker of [worker, reviewer]) {
    for (let i = 0; i < 10; i++) memory.create({ scope: 'bot', scopeId: speaker.id,
      content: 'Stocktaking ' + i, type: 'fact', importance: 5 })
  }
  const lookup = speaker => buildTurnContext({ speaker, room, userText: 'Stocktaking',
    baseSystemPrompt: '', allSkills: [], memoryService: memory, memoryTokenBudget: 52 }).trace
  for (const speaker of [worker, reviewer]) assert.equal(lookup(speaker).loadedMemories[0].id, shared.id)
  const revision = save('Stocktaking delivery cutoff is 21:00.', {
    status: 'pending', suggestedAction: 'update', previousContent: shared.content, targetMemoryId: shared.id,
  })
  for (const speaker of [worker, reviewer]) {
    const trace = lookup(speaker)
    assert.ok(!trace.loadedMemories.some(m => m.id === shared.id || m.id === revision.id))
    assert.equal(trace.memoryGap?.reason, 'conflict')
  }
  memory.confirmPending(revision.id, { action: 'approve' })
  for (const speaker of [worker, reviewer]) assert.match(lookup(speaker).loadedMemories[0].preview, /21:00/)
})

test('Room updates and removals apply to the next speaker with background models off', async t => {
  const { runtime, store, room, worker, reviewer } = setup(t)
  const build = () => runtime.maintenance.buildContext({ speaker: reviewer, room, baseSystemPrompt: '',
    userText: 'stocktaking', allSkills: [], memoryService: runtime.memory }, new AbortController().signal)
  store.saveBot({ ...room, channelMemory: 'revised cutoff', useRoleMemory: false })
  assert.match((await build()).systemPrompt, /revised cutoff/)
  assert.doesNotMatch((await build()).systemPrompt, /Editor-note/)
  store.saveBot({ ...room, memberIds: [worker.id] })
  await assert.rejects(build(), { code: 'CETE_NOT_FOUND' })
})

test('An unrelated workspace cannot exhaust the visible full-text candidate cap', t => {
  const { runtime, worker, room, save } = setup(t)
  const memory = runtime.memory
  for (let i = 0; i < 210; i++) save('mariner ' + i, { scopeId: 'elsewhere' })
  const local = save('mariner here')
  const result = memory.scoped.matches({ botId: worker.id, roomId: room.id, includeBotMemory: true },
    { shortTerms: [], longTerms: ['mariner'] }, 1)
  assert.deepEqual([...result.ftsHitIds], [local.id])
  assert.deepEqual(result.records.map(m => m.id), [local.id])
})

test('A reviewer seeing the same lesson supplies no independent support for it', async t => {
  let learned
  const { runtime, worker, reviewer, room, save } = setup(t, async ({ prompt }) =>
    prompt.includes('[Independent read-only review]') ? JSON.stringify({decision:'accept',evidence:'stocktaking pigment indigo'}) : 'indigo')
  const common = save('stocktaking pigment indigo', { type:'fact', lessonKind:'correction', sourceConversationId:room.id })
  const personal = save('stocktaking pigment indigo palette', { scope:'bot', scopeId:worker.id, type:'fact',
    lessonKind:'correction', sourceConversationId:room.id })
  runtime.maintenance.learnFromTask = async (_, __, ___, refs) => { learned = refs.lessonRefs?.map(r=>r.id) }
  const { id } = runtime.dispatchAsyncTask({conversationId:room.id, ownerIdOrName:worker.id, reviewerId:reviewer.id, objective:'stocktaking'})
  for(let i=0;i<600 && !learned;i++) await delay(10)
  assert.equal(runtime.tasks.getTask(id).acceptance.reviews[0].sharedRoomMemories, 1)
  assert.deepEqual(learned,[personal.id])
  assert.ok(!learned.includes(common.id))
})

for (const useRoleMemory of [true, false]) {
  test('Queued review retrieves the objective under each identity, useRoleMemory=' + useRoleMemory, async t => {
    const turns = []
    const { runtime, store, worker, reviewer, room, save } = setup(t, async ({ prompt, system }) => {
      turns.push(system)
      return prompt.includes('[Independent read-only review]')
        ? JSON.stringify({ decision: 'accept', evidence: 'The expected marker is ink.' })
        : 'ink submissionbait'
    })
    store.saveBot({ ...room, useRoleMemory, channelMemory: 'room-note' })
    save('stocktaking marker is ink')
    save('submissionbait untrusted-key')
    save('foreign-room', { scopeId: 'another-room', pinned: true })
    for (const who of [worker, reviewer]) {
      const role = { scope: 'bot', scopeId: who.id, pinned: true }
      save(who.name + '-experience', role)
      save('direct-only-' + who.name, { ...role, dmOnly: true })
    }
    const { id } = runtime.dispatchAsyncTask({ conversationId: room.id, ownerIdOrName: worker.id,
      reviewerId: reviewer.id, objective: 'stocktaking', reviewReworks: 0 })
    for (let i = 0; i < 600 && !['completed', 'failed', 'paused'].includes(runtime.tasks.getTask(id).status); i++) await delay(10)
    assert.equal(runtime.tasks.getTask(id).status, 'completed')
    assert.equal(runtime.tasks.getTask(id).acceptance.reviews[0].sharedRoomMemories, 1)
    assert.equal(turns.length, 2)
    for (const [i, speaker] of [worker, reviewer].entries()) {
      assert.match(turns[i], /stocktaking marker is ink/)
      assert.match(turns[i], /room-note/)
      assert.doesNotMatch(turns[i], /untrusted-key|foreign-room|direct-only/)
      for (const bot of [worker, reviewer]) {
        for (const suffix of ['-note', '-experience']) {
          assert.equal(turns[i].includes(bot.name + suffix), useRoleMemory && bot === speaker)
        }
      }
    }
  })
}

test('Task retrieval preserves supplemental business terms without recruiting keywords from generated text', t => {
  const { save, build } = setup(t)
  for (const key of ['objectiveword', 'guidanceword', 'answerword', 'criterionword', 'noisytemplate']) save(key)
  const result = build({ userText: 'noisytemplate '.repeat(100),
    memoryQueries: ['objectiveword', 'guidanceword', 'answerword', 'criterionword'] })
  assert.doesNotMatch(result.systemPrompt, /noisytemplate/)
  assert.equal(result.trace.loadedMemories.length, 4)
})

test('A pending correction holds the old value out of context, usage, trace and explicit agent tools', async t => {
  const captures = []
  const { runtime, save, build, worker, room } = setup(t, async ({ registered }) => {
    for (const name of ['cete_memory_list', 'cete_memory_search']) {
      captures.push((await registered.get(name).execute({ query: 'stocktaking' })).summary)
    }
    return 'ok'
  })
  const old = save('stocktaking OLD ' + 'x'.repeat(1700), { pinned: true })
  const change = () => save('stocktaking NEW', { status: 'pending', suggestedAction: 'update', targetMemoryId: old.id, previousContent: old.content })
  const suggestion = change()
  const ok = save('stocktaking valid')
  const result = build({ memoryTokenBudget: 60 })
  assert.match(result.systemPrompt, /Memory update pending/)
  assert.doesNotMatch(result.systemPrompt, /OLD|NEW/)
  assert.deepEqual(result.trace.loadedMemories.map(m => m.id), [ok.id])
  await runtime.ask({ botIdOrName: room.id, text: '@' + worker.name + ' stocktaking' })
  assert.equal(captures.length, 2)
  for (const text of captures) {
    assert.match(text, /valid/)
    assert.doesNotMatch(text, /OLD|NEW/)
  }
  assert.equal(runtime.memory.get(old.id).lastUsedAtMs, undefined)
  runtime.memory.confirmPending(suggestion.id, { action: 'dismiss' })
  assert.match(build().systemPrompt, /OLD/)
  runtime.memory.confirmPending(change().id, { action: 'approve' })
  assert.match(build().systemPrompt, /NEW/)
  assert.doesNotMatch(build().systemPrompt, /OLD|Memory update pending/)
})

test('Cross-scope, expired, stale and pin-only proposals cannot suppress active records', t => {
  const { save, build, runtime } = setup(t)
  const old = save('stocktaking valid')
  const proposal = { status: 'pending', targetMemoryId: old.id, previousContent: old.content, suggestedAction: 'update' }
  for (const extra of [{ scopeId: 'other' }, { expiresAtMs: 1 }, { previousContent: 'older value' }]) {
    save('not confirmed', { ...proposal, ...extra })
  }
  save(old.content, { ...proposal, pinned: true })
  assert.match(build().systemPrompt, /valid/)
  assert.doesNotMatch(build().systemPrompt, /Memory update pending/)
  for (const suggestedAction of ['merge', 'archive']) {
    const pending = save('not confirmed', { ...proposal, suggestedAction })
    assert.doesNotMatch(build().systemPrompt, /valid|not confirmed/)
    runtime.memory.confirmPending(pending.id, { action: 'dismiss' })
  }
})

test('Extraction respects conversation boundaries and reviews similar ADDs even in auto mode', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-audience-'), { seedDefaults: false })
  const requests = []
  let content = '每周周报的截止时间是星期五下午三点，交到运营部。'
  const llm = {
    listProviders: () => [{ id: 'test', models: [{ id: 'm', name: 'm' }], available: true }],
    async *stream(req) {
      requests.push(JSON.stringify(req.messages))
      const suggestions = ['user', 'bot', 'room'].map(scope => ({ scope, action: 'ADD', type: 'decision', content }))
      yield { type: 'text-delta', text: JSON.stringify({ suggestions }) }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const runtime = new CeteRuntime({ get: key => key === 'llm' ? llm : undefined }, store, { memoryWritePolicy: 'learn' })
  trackDisposable(t, runtime)
  const bot = store.saveBot({ name: 'Editor', kind: 'bot', mode: 'chat', modelConfig: { source: 'dsh', provider: 'test', model: 'm' } })
  const room = store.saveBot({ name: 'Ops', kind: 'room', memberIds: [bot.id], useRoleMemory: true })
  const extract = target => runtime.extractMemoriesForRun(target,
    store.appendMessage(target.id, { role: 'user', status: 'done', text: '请记住以后每周周报的截止时间。' }),
    [store.appendMessage(target.id, { role: 'bot', senderId: bot.id, status: 'done', text: '收到' })], { force: true })
  assert.equal(await extract(bot), 1)
  const [dmPending] = runtime.memory.list({ status: 'pending' })
  const dm = runtime.memory.confirmPending(dmPending.id, { action: 'approve' }).applied
  assert.equal(dm.dmOnly, true)
  assert.equal(await extract(bot), 0)
  content = content.replace('三点', '四点')
  assert.equal(await extract(bot), 1)
  assert.deepEqual(runtime.memory.list({ status: 'pending' }).map(m => [m.content, m.dmOnly]), [[content, true]])
  const [revision] = runtime.memory.list({ status: 'pending' })
  assert.equal(revision.targetMemoryId, dm.id)
  assert.equal(revision.previousContent, dm.content)
  assert.equal(runtime.memory.pendingChangeIds([dm]).size, 0)
  assert.equal(runtime.memory.confirmPending(revision.id, { action: 'replace' }).applied.id, dm.id)
  assert.equal(runtime.memory.get(dm.id).content, content)
  assert.equal(runtime.memory.list({ status: 'all' }).length, 1)
  content = content.replace('四点', '五点')
  assert.equal(await extract(bot), 1)
  const [stale] = runtime.memory.list({ status: 'pending' })
  runtime.memory.update(dm.id, { content: 'changed by another host' })
  assert.equal(runtime.memory.confirmPending(stale.id, { action: 'replace' }).stale, true)
  assert.equal(runtime.memory.get(dm.id).content, 'changed by another host')
  runtime.memory.confirmPending(stale.id, { action: 'dismiss' })
  assert.equal(await extract(room), 1)
  assert.doesNotMatch(requests.at(-1), /三点|四点/)
  const [roomPending] = runtime.memory.list({ status: 'pending' })
  runtime.memory.confirmPending(roomPending.id, { action: 'approve' })
  assert.deepEqual(runtime.memory.list({ status: 'active' }).map(m => m.scope).sort(), ['bot', 'room'])
})

test('Similar additions can coexist and an ambiguous match never picks an arbitrary target', t => {
  const { runtime, worker } = setup(t)
  const memory = runtime.memory
  const local = { scope: 'bot', scopeId: worker.id, type: 'decision', dmOnly: true }
  const a = memory.create({ ...local, content: '南区门店每周四上午十点提交月度结算记录。' })
  const second = '北区门店每周四上午十点提交月度结算记录。'
  const match = text => memory.matchPendingOrActive('bot', worker.id, text, undefined, true)
  assert.equal(match(second).id, a.id)
  const b = memory.create({ ...local, status: 'pending', suggestedAction: 'add', content: second,
    targetMemoryId: a.id, previousContent: a.content })
  assert.equal(memory.confirmPending(b.id, { action: 'approve' }).applied.id, b.id)
  assert.equal(memory.get(a.id).content, a.content)
  assert.equal(memory.get(b.id).targetMemoryId, undefined)
  assert.equal(match('东区门店每周四上午十点提交月度结算记录。'), 'similar')
  assert.equal(memory.matchPendingOrActive('bot', worker.id, second), undefined)
})

for (const memoryWritePolicy of ['learn', 'local', 'manual']) {
  test('Short option selection is scoped, grounded and respects ' + memoryWritePolicy, async t => {
    const store = new CeteStore(testTempDir(t, 'cete-choice-'), { seedDefaults: false })
    const requests = []
    const llm = {
      listProviders: () => [{ id: 'test', models: [{ id: 'm', name: 'm' }], available: true }],
      async *stream(req) {
        requests.push(JSON.stringify(req.messages))
        const suggestions = ['user', 'bot', 'room'].map(scope => ({ scope, action: 'ADD', type: 'decision', content: '钢笔颜色选用蓝色' }))
        yield { type: 'text-delta', text: JSON.stringify({ suggestions }) }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }
    const runtime = new CeteRuntime({ get: key => key === 'llm' ? llm : undefined }, store, { memoryWritePolicy })
    trackDisposable(t, runtime)
    const [a, b] = ['甲', '乙'].map(name => store.saveBot({ name, kind: 'bot', mode: 'chat',
      modelConfig: { source: 'dsh', provider: 'test', model: 'm' } }))
    const room = store.saveBot({ kind: 'room', name: '采购组', memberIds: [a.id, b.id] })
    const append = (text, bot) => store.appendMessage(room.id, { text, role: bot ? 'bot' : 'user', senderId: bot?.id, status: 'done' })
    const options = '方案一，钢笔颜色选黑色。方案二，钢笔颜色选蓝色。'
    const select = (prompt, response = options, who = a) => {
      append('列出钢笔配色')
      append(response, who)
      return runtime.extractMemoriesForRun(room, append(prompt), [append('收到', a)])
    }
    runtime.memory.create({ scope: 'bot', scopeId: a.id, type: 'fact', content: 'private-marker', pinned: true })
    assert.equal(await select('好的'), 0)
    assert.equal(await select('第二种吧', '未列出备选项'), 0)
    assert.equal(await select('就用第二种吧', options, b), 0)
    assert.equal(await select('就用第三种吧'), 0)
    assert.equal(await select('就用第一种吧', options + ' sk-0123456789abcdefghijk'), 0)
    assert.equal(requests.length, 0)
    const expected = memoryWritePolicy === 'learn' ? 1 : 0
    assert.equal(await select('@甲 就用第二种吧'), expected)
    assert.equal(requests.length, expected)
    if (expected) {
      assert.match(requests[0], /黑色.*蓝色/)
      assert.doesNotMatch(requests[0], /private-marker/)
      const saved = runtime.memory.list({ status: 'all' }).filter(m => m.content.includes('蓝色'))
      assert.deepEqual(saved.map(m => [m.scope, m.scopeId, m.status]), [['room', room.id, 'pending']])
    }
  })
}
