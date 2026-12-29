import assert from 'node:assert/strict'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { createCeteFetchRoutes } from '../packages/core/src/host.ts'
import { deliveryHost } from './fixtures/delivery-host.mjs'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

function lab(t, run) {
  const dir = testTempDir(t, 'cete-goals-')
  const { runtime, store } = deliveryHost(dir, run)
  trackDisposable(t, runtime)
  const members = ['Analyst', 'Reviewer'].map(name => store.saveBot({ name, kind: 'bot', mode: 'agent' }).id)
  const room = store.saveBot({ name: 'Research', kind: 'room', memberIds: members })
  const step = { ownerId: members[0], instruction: 'Report total', criterion: 'Add A and B' }
  const input = { conversationId: room.id, objective: 'A=12, B=8', steps: [step] }
  const create = overrides => {
    const goal = runtime.goals.create({ ...input, ...overrides })
    return { conversationId: room.id, id: goal.id, sessionId: goal.sessionId }
  }
  const read = scope => runtime.goals.get(scope)
  async function until(scope, predicate = g => g.status !== 'running') {
    const deadline = Date.now() + 20_000
    for (;;) {
      const goal = read(scope)
      if (predicate(goal)) return goal
      if (Date.now() > deadline) assert.fail(JSON.stringify(goal))
      await delay(10)
    }
  }
  return { runtime, store, dir, input, step, members, create, read, until }
}

test('Goal auto-plans, checks explicit requirements and reviewer format, and publishes once', async t => {
  const prompts = []
  const replies = [
    '1|Extract counts|Check A and B\n2|Report total|Check sum',
    'A=12, B=8', 'PASS', 'PASS|A=12 and B=8',
    'A=12', 'A=12, B=8; total 20', 'PASS|A+B=12+8=20',
  ]
  const { create, until, runtime, members } = lab(t, async ({ prompt, tool }) => {
    await assert.rejects(tool('write', { file_path: 'unsafe' }, () => assert.fail('write allowed')), /只读复核/)
    prompts.push(prompt)
    return replies.shift()
  })
  const scope = create({ steps: undefined, mustInclude: ['20'] })
  const g = await until(scope)
  assert.equal(g.status, 'completed', JSON.stringify(g))
  assert.equal(g.result, 'A=12, B=8; total 20')
  assert.deepEqual(g.attempts.map(a => a.ownerId), [members[0], members[0], members[1], members[1], members[1], members[1], members[0]])
  assert.match(prompts[4], /A=12, B=8/)
  assert.match(prompts[5], /缺少必含项/)
  assert.match(prompts[6], /Previous rejection reason/)
  assert.equal(g.accepted.length, 2)
  runtime.recoverTasks()
  runtime.goals.advance(g.id)
  assert.deepEqual(runtime.tasks.inbox.list().map(item => item.body), [g.result])
})

test('An independent rejection sends the draft and feedback to the worker; invalid verdicts cannot approve', async t => {
  const replies = ['total 21', 'FAIL|check the addition', 'total 20', 'PASS', 'PASS|verified by addition']
  const prompts = []
  const { create, until } = lab(t, async ({ prompt }) => { prompts.push(prompt); return replies.shift() })
  const g = await until(create())
  assert.equal(g.status, 'completed')
  assert.equal(g.attempts[0].outcome, 'rejected')
  assert.match(prompts[2], /total 21/)
  assert.match(prompts[2], /check the addition/)
  assert.equal(g.attempts[3].outcome, 'rejected')
  assert.equal(g.result, 'total 20')
})

test('A requested sentence may start with a future tense and be reused verbatim after review', async t => {
  const sentence = '我会在周五之前发出会议纪要。'
  const { create, until, step } = lab(t, async ({ prompt }) => {
    assert.doesNotMatch(prompt, /minChars|maxChars|mustInclude|allowedNumbers/)
    return prompt.includes('[Goal REVIEW]') ? 'PASS|内容符合约定的截止时间' : sentence
  })
  const g = await until(create({ objective: '写一句承诺周五前发出会议纪要的文案。',
    steps: [{ ...step, instruction: '拟写短句。', criterion: '说明时限。' },
      { ...step, instruction: '定稿，保留已通过的原句。', criterion: '逐字一致。' }] }))
  assert.equal(g.status, 'completed')
  assert.equal(g.result, sentence)
  assert.equal(g.accepted.length, 2)
})

test('Repeated promises, malformed plans, total turns and rework limits stop without a new wake', async t => {
  let reply = '我会继续处理。'
  const { create, until, read, runtime } = lab(t, async ({ prompt }) =>
    prompt.includes('[Goal REVIEW]') ? 'FAIL|only a promise' : reply)
  const scope = create()
  const stalled = await until(scope)
  assert.equal(stalled.pauseReason, 'stalled')
  assert.deepEqual(stalled.attempts.map(a => a.phase), ['work', 'review', 'work'])
  reply = 'bad plan'
  const plan = await until(create({ steps: undefined, maxReworks: 0 }))
  assert.equal(plan.pauseReason, 'stalled')
  assert.equal(plan.attempts.length, 1)
  reply = 'total 20'
  const limited = create({ maxTurns: 1 })
  assert.equal((await until(limited)).pauseReason, 'budget')
  assert.throws(() => runtime.goals.control({ ...limited, action: 'resume' }), /轮次/)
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
    return prompt.includes('[Goal REVIEW]') ? 'PASS|checked sample' : 'sample total 20'
  })
  const scope = create()
  assert.equal((await until(scope)).pauseReason, 'blocked')
  block = false
  runtime.goals.control({ ...scope, action: 'resume', guidance: 'sample provided' })
  assert.equal((await until(scope)).status, 'completed')
  const second = create()
  const previous = read(second).currentTaskId
  runtime.goals.control({ ...second, action: 'pause' })
  runtime.recoverTasks()
  assert.equal(read(second).pauseReason, 'user')
  assert.equal(runtime.tasks.getTask(previous).status, 'cancelled')
  runtime.goals.control({ ...second, action: 'resume', guidance: 'Use the new observations.' })
  assert.equal(read(second).guidance, 'Use the new observations.')
  runtime.goals.control({ ...second, action: 'pause' })
  runtime.goals.control({ ...second, action: 'resume', guidance: '' })
  assert.equal(read(second).guidance, undefined)
  runtime.goals.control({ ...second, action: 'cancel' })
  wait.resolve('late answer')
  await delay(30)
  assert.equal(read(second).status, 'cancelled')
  assert.equal(runtime.tasks.countActiveTasks(), 0)
})

test('Expired review lease is reclaimed once by a peer without repeating work', async t => {
  const wait = Promise.withResolvers()
  const { runtime, dir, create, until, read } = lab(t, async ({ prompt }) =>
    prompt.includes('[Goal REVIEW]') ? wait.promise : 'total 20')
  const scope = create()
  const draft = await until(scope, g => g.phase === 'review')
  t.after(() => wait.resolve('abandoned review'))
  let reviews = 0
  const peer = trackDisposable(t, deliveryHost(dir, async ({ prompt }) => {
    assert.match(prompt, /total 20/)
    reviews++
    return 'PASS|verified total 20'
  }).runtime)
  peer.recoverTasks()
  assert.equal(read(scope).recoveries, 0)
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
  assert.equal(reviews, 1)
  assert.equal(g.accepted[0].taskId, draft.candidateId)
  assert.equal(g.accepted[0].reviewId, draft.currentTaskId)
  assert.deepEqual(read(scope), g)
})

test('Goal deadline cancels a running read-only task', async t => {
  const wait = Promise.withResolvers()
  const { runtime, create, until } = lab(t, async () => wait.promise)
  const g = await until(create({ timeoutSec: 1 }))
  wait.resolve('late answer')
  assert.equal(g.pauseReason, 'timeout')
  assert.equal(runtime.tasks.countActiveTasks(), 0)
})

test('Goal routes enforce membership and session isolation', async t => {
  const { input, step, store, runtime } = lab(t, async () => 'BLOCKED|missing source')
  const sessionId = store.createSession(input.conversationId, { title: 'Lab' }).id
  const other = store.createSession(input.conversationId, { title: 'Other' }).id
  const route = createCeteFetchRoutes(runtime).find(r => r.path === '/api/cete/goals')
  const call = (params, body) => route.fetch(new Request('http://local/api/cete/goals?' + new URLSearchParams(params),
    body && { method: 'POST', body: JSON.stringify(body) }))
  const body = { action: 'create', ...input, sessionId }
  for (const extra of [{ steps: [] }, { steps: [{ ...step, reviewerId: step.ownerId }] },
    { steps: [{ ...step, ownerId: 'outside' }] }, { maxTurns: 25 }, { maxReworks: -1 }]) {
    assert.equal((await call({}, { ...body, ...extra })).status, 400)
  }
  const { goal } = await (await call({}, body)).json()
  const scope = { conversationId: input.conversationId, id: goal.id }
  assert.equal((await call({ ...scope, sessionId })).status, 200)
  assert.equal((await call(scope)).status, 404)
  assert.equal((await call({}, { ...scope, action: 'cancel', sessionId: other })).status, 404)
  assert.deepEqual((await (await call({ conversationId: input.conversationId, sessionId: other })).json()).goals, [])
})

test('A template can require an exact plan size; rejected plans never dispatch work', async t => {
  const replies = ['1|A|a\n1|B|b\n2|Sum|s', '1|Both|a and b\n2|Sum|s', 'A=12 B=8', 'PASS|checked inputs', 'sum 20', 'PASS|checked sum']
  const { create, until } = lab(t, async () => replies.shift())
  const g = await until(create({ steps: undefined, planSize: 2 }))
  assert.equal(g.status, 'completed')
  assert.equal(g.steps.length, 2)
  assert.deepEqual(g.attempts.map(a => a.phase), ['plan', 'plan', 'work', 'review', 'work', 'review'])
  assert.match(g.attempts[0].detail, /恰好/)
})

test('Automatic recovery is capped even after repeated host loss', async t => {
  const wait = Promise.withResolvers()
  const { create, runtime, read } = lab(t, async () => wait.promise)
  t.after(() => wait.resolve('late answer'))
  const scope = create()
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

