import assert from 'node:assert/strict'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { createCeteFetchRoutes } from '../packages/core/src/host.ts'
import { startStudio } from '../packages/core/src/studios/service.ts'
import { deliveryHost } from './fixtures/delivery-host.mjs'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

function lab(t, run) {
  const dir = testTempDir(t, 'cete-studio-runs-')
  const { runtime, store } = deliveryHost(dir, run)
  trackDisposable(t, runtime)
  const members = ['Lead', 'Analyst', 'Reviewer'].map(name => store.saveBot({ name, kind: 'bot', mode: 'agent' }).id)
  const room = store.saveBot({ name: 'Research', kind: 'room', memberIds: members })
  const input = { conversationId: room.id, template: 'analysis', objective: 'Report total',
    table: { label: 'item', value: 'count', csv: 'item,count\nA,12\nB,8' } }
  const create = async overrides => {
    const run = await startStudio(runtime, { ...input, ...overrides }, new AbortController().signal)
    return { conversationId: room.id, id: run.id, sessionId: run.sessionId }
  }
  const read = scope => runtime.studioRuns.get(scope)
  async function until(scope, predicate = g => g.status !== 'running') {
    const deadline = Date.now() + 20_000
    for (;;) {
      const goal = read(scope)
      if (predicate(goal)) return goal
      if (Date.now() > deadline) assert.fail(JSON.stringify(goal))
      await delay(10)
    }
  }
  return { runtime, store, dir, input, members, create, read, until }
}

test('Studio stages use normal background tasks with a read-only grant and publish one reviewed result', async t => {
  const prompts = []
  const replies = ['total 21', 'FAIL|check the addition', 'total 20', 'PASS', 'PASS|verified by addition']
  const { create, until, runtime, members } = lab(t, async ({ prompt, tool }) => {
    await assert.rejects(tool('write', { file_path: 'unsafe' }, () => assert.fail('write allowed')), /只读复核/)
    prompts.push(prompt)
    return replies.shift() ?? (prompt.includes('[Studio REVIEW]') ? 'PASS|checked the calculation' : 'total 20 [D1]')
  })
  const scope = await create()
  const g = await until(scope)
  assert.equal(g.status, 'completed', JSON.stringify(g))
  assert.equal(g.result, 'total 20 [D1]')
  assert.equal(g.accepted.length, 5)
  assert.equal(g.attempts[0].outcome, 'rejected')
  assert.equal(g.attempts[3].outcome, 'rejected')
  assert.deepEqual(g.attempts.slice(0, 5).map(a => a.ownerId), [members[0], members[2], members[0], members[2], members[2]])
  assert.match(prompts[2], /total 21/)
  assert.match(prompts[2], /check the addition/)
  assert.match(prompts[3], /Previous rejection reason/)
  assert.match(prompts[5], /Previously accepted work .*total 20/)
  for (const a of g.attempts) {
    const task = runtime.tasks.getTask(a.taskId, true)
    assert.equal(task.kind, 'studio')
    assert.equal(task.studioPhase, a.phase)
    assert.equal(task.inspectOnly, true)
    assert.equal(task.chainId, g.id)
    assert.equal(task.attempt, 1)
    assert.equal(task.postResultToConversation, false)
    assert.doesNotMatch(task.id, /goal|studio/)
  }
  runtime.recoverTasks()
  runtime.studioRuns.advance(g.id)
  assert.deepEqual(runtime.studioRuns.runningIds(), [])
  assert.equal(prompts.length, 13)
  assert.deepEqual(runtime.tasks.inbox.list().map(item => item.body), [g.result])
})

test('A repeated rejection or exhausted rework limit stops without a new wake', async t => {
  const { create, until, read, runtime } = lab(t, async ({ prompt }) =>
    prompt.includes('[Studio REVIEW]') ? 'FAIL|only a promise' : '我会继续处理。')
  const scope = await create()
  const stalled = await until(scope)
  assert.equal(stalled.pauseReason, 'stalled')
  assert.deepEqual(stalled.attempts.map(a => a.phase), ['work', 'review', 'work'])
  const limited = await until(await create({ maxReworks: 0 }))
  assert.equal(limited.pauseReason, 'stalled')
  assert.equal(limited.attempts.length, 2)
  runtime.recoverTasks()
  assert.deepEqual(read(scope), stalled)
  assert.equal(runtime.tasks.countActiveTasks(), 0)
})

test('User guidance resumes only a blocked step; manual pause and cancellation fence late results', async t => {
  const wait = Promise.withResolvers()
  let block = true
  const { create, until, read, runtime } = lab(t, async ({ prompt }) => {
    if (block) return 'BLOCKED|missing sample'
    if (!prompt.includes('sample provided')) return wait.promise
    return prompt.includes('[Studio REVIEW]') ? 'PASS|checked sample' : 'sample total 20 [D1]'
  })
  const scope = await create()
  assert.equal((await until(scope)).pauseReason, 'blocked')
  block = false
  runtime.studioRuns.control({ ...scope, action: 'resume', guidance: 'sample provided' })
  assert.equal((await until(scope)).status, 'completed')
  const second = await create()
  const previous = read(second).currentTaskId
  runtime.studioRuns.control({ ...second, action: 'pause' })
  runtime.recoverTasks()
  assert.equal(read(second).pauseReason, 'user')
  assert.equal(runtime.tasks.getTask(previous).status, 'cancelled')
  runtime.studioRuns.control({ ...second, action: 'resume', guidance: 'Use the new observations.' })
  assert.equal(read(second).guidance, 'Use the new observations.')
  runtime.studioRuns.control({ ...second, action: 'pause' })
  runtime.studioRuns.control({ ...second, action: 'resume', guidance: '' })
  assert.equal(read(second).guidance, undefined)
  runtime.studioRuns.control({ ...second, action: 'cancel' })
  wait.resolve('late answer')
  await delay(30)
  assert.equal(read(second).status, 'cancelled')
  assert.equal(runtime.tasks.countActiveTasks(), 0)
})

test('Expired review lease is reclaimed once by a peer without repeating work', async t => {
  const wait = Promise.withResolvers()
  const { runtime, dir, create, until, read } = lab(t, async ({ prompt }) =>
    prompt.includes('[Studio REVIEW]') ? wait.promise : 'total 20 [D1]')
  const scope = await create()
  const draft = await until(scope, g => g.phase === 'review')
  t.after(() => wait.resolve('abandoned review'))
  let recovered = 0
  const peer = trackDisposable(t, deliveryHost(dir, async ({ prompt }) => {
    assert.match(prompt, /total 20/)
    if (prompt.includes('Step 1/5:')) recovered++
    return prompt.includes('[Studio REVIEW]') ? 'PASS|verified total 20' : 'total 20 [D1]'
  }).runtime)
  peer.recoverTasks()
  assert.deepEqual(read(scope), draft, 'a live lease must not rewrite the report')
  // A crashed process also loses its OS-level per-agent execution lock.
  runtime.scheduler.dispose()
  runtime.tasks.database.prepare('UPDATE collab_tasks SET lease_expires_at_ms=0 WHERE id=?').run(draft.currentTaskId)
  peer.recoverTasks()
  runtime.recoverTasks()
  const g = await until(scope)
  wait.resolve('FAIL|late conflicting answer')
  await delay(40)
  assert.equal(g.status, 'completed')
  assert.equal(g.recoveries, 1)
  assert.equal(recovered, 1)
  assert.equal(g.accepted[0].taskId, draft.candidateId)
  assert.equal(g.accepted[0].reviewId, draft.currentTaskId)
  assert.deepEqual(read(scope), g)
})

test('Studio deadline cancels a running read-only task', async t => {
  const wait = Promise.withResolvers()
  const { runtime, create, until } = lab(t, async () => wait.promise)
  const g = await until(await create({ timeoutSec: 1 }))
  wait.resolve('late answer')
  assert.equal(g.pauseReason, 'timeout')
  assert.equal(runtime.tasks.countActiveTasks(), 0)
})

test('Only studio templates start reports and controls cannot cross sessions', async t => {
  const { input, store, runtime, create } = lab(t, async () => 'BLOCKED|missing source')
  const sessionId = store.createSession(input.conversationId, { title: 'Lab' }).id
  const other = store.createSession(input.conversationId, { title: 'Other' }).id
  const routes = createCeteFetchRoutes(runtime)
  assert.ok(!routes.some(r => r.path === '/api/cete/goals'))
  const route = routes.find(r => r.path === '/api/cete/studio-runs')
  const call = (params, body) => route.fetch(new Request('http://local/api/cete/studio-runs?' + new URLSearchParams(params),
    body && { method: 'POST', body: JSON.stringify(body) }))
  const body = { action: 'create', ...input, sessionId }
  assert.equal((await call({}, body)).status, 400)
  for (const extra of [{ maxTurns: 25 }, { maxReworks: -1 }, { maxTurns: 9 }]) {
    await assert.rejects(create(extra), { code: 'CETE_INVALID_ARGS' })
  }
  const { id } = await create({ sessionId })
  const scope = { conversationId: input.conversationId, id }
  assert.equal((await (await call({ ...scope, sessionId })).json()).run.id, id)
  assert.equal((await call(scope)).status, 404)
  assert.equal((await call({}, { ...scope, action: 'cancel', sessionId: other })).status, 404)
  assert.deepEqual((await (await call({ conversationId: input.conversationId, sessionId: other })).json()).runs, [])
  assert.equal((await (await call({}, { ...scope, action: 'cancel', sessionId })).json()).run.status, 'cancelled')
})

test('Task controls cannot bypass the report when a studio step is running', async t => {
  const wait = Promise.withResolvers()
  const { runtime, create, read } = lab(t, async () => wait.promise)
  t.after(() => wait.resolve('late answer'))
  const scope = await create()
  const routes = createCeteFetchRoutes(runtime)
  const post = (name, body) => {
    const path = '/api/cete/' + name
    return routes.find(r => r.path === path).fetch(new Request('http://local' + path,
      { method: 'POST', body: JSON.stringify(body) }))
  }
  const before = read(scope)
  const taskId = before.currentTaskId
  for (const action of ['pause', 'resume', 'cancel', 'steer', 'retry-review']) {
    const response = await post('tasks', { action, taskId, message: 'Change the instructions', reviewAtMs: 1 })
    assert.equal(response.status, 400)
    assert.match((await response.json()).error, /工作室报告/)
  }
  assert.deepEqual(read(scope), before)
  assert.equal(runtime.tasks.getTask(taskId).status, 'running')
  const control = async (action, guidance) => (await (await post('studio-runs', { ...scope, action, guidance })).json()).run
  assert.equal((await control('pause')).status, 'paused')
  assert.equal(runtime.tasks.getTask(taskId).status, 'cancelled')
  const resumed = await control('resume', 'Add a breakdown')
  assert.equal(resumed.status, 'running')
  assert.notEqual(resumed.currentTaskId, taskId)
  assert.match(runtime.tasks.getTask(resumed.currentTaskId).objective, /Add a breakdown/)
  assert.equal((await control('cancel')).status, 'cancelled')
  assert.equal(runtime.tasks.countActiveTasks(), 0)
})

test('Automatic recovery is capped even after repeated host loss', async t => {
  const wait = Promise.withResolvers()
  const { create, runtime, read } = lab(t, async () => wait.promise)
  t.after(() => wait.resolve('late answer'))
  const scope = await create()
  const id = read(scope).currentTaskId
  for (let i = 0; i < 3; i++) {
    runtime.scheduler.dispose()
    runtime.tasks.database.prepare('UPDATE collab_tasks SET lease_expires_at_ms=0 WHERE id=?').run(id)
    runtime.recoverTasks()
  }
  wait.resolve('late answer')
  await delay(50)
  const g = read(scope)
  assert.equal(g.pauseReason, 'interrupted')
  assert.equal(g.recoveries, 2)
  assert.equal(g.attempts[0].recoveredAtMs.length, 2)
  assert.equal(runtime.tasks.countActiveTasks(), 0)
})
