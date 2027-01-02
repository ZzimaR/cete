import assert from 'node:assert/strict'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CeteRuntime, CeteStore, createCeteFetchRoutes } from '../packages/core/src/host.ts'
import { deliveryHost } from './fixtures/delivery-host.mjs'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'
import { parseRoomVerdict, roomCriteria } from '../packages/core/src/tasks/acceptance.ts'
import { parseReviewPlan } from '../packages/core/src/tasks/delivery-audit.ts'
import { taskFlows, layoutFlow, sameObjective, sharedSubject, subject, supportsTaskControls } from '../packages/workbench/src/features/tasks/taskFlow.ts'
import { displayTaskObjective, installLocaleBridge } from '../packages/workbench/src/i18n/index.ts'
import { issueText } from '../packages/workbench/src/features/attention/taskIssue.ts'

test('Shared flow headings omit only a complete list of assignees', () => {
  const tasks = [{ ownerName: 'A' }, { ownerName: 'B' }]
  const title = objective => sharedSubject(tasks, { objective })
  assert.equal(title('@B @A Check @C'), 'Check @C')
  assert.equal(title('@B @AA Review'), '@B @AA Review')
  assert.equal(title('@A Check @B'), '@A Check @B')
  assert.equal(title('Keep this text'), 'Keep this text')
})

test('Only standalone background tasks offer individual controls, regardless of the selected report', () => {
  for (const studioPhase of ['work', 'review']) {
    assert.equal(supportsTaskControls({ mode: 'async', kind: 'studio', studioPhase, chainId: 'another-report' }), false)
  }
  for (const kind of ['work', 'decision', undefined]) {
    assert.equal(supportsTaskControls({ mode: 'async', kind, chainId: 'studio-looking-id' }), true)
  }
  for (const mode of ['sync', 'public']) assert.equal(supportsTaskControls({ mode }), false)
})

test('Flow titles use typed studio phases and keep ordinary objectives intact', () => {
  const task = { id: 'task-1', chainId: 'opaque', kind: 'studio', studioPhase: 'work', objective: '[Studio WORK]\nUser objective: Check totals\nStep 2/5: Add rows' }
  assert.equal(subject(task), '执行任务 · 第 2/5 步')
  assert.equal(subject(task, true), subject(task))
  assert.equal(sameObjective(task, { ...task, id: 'task-2' }), true)
  assert.equal(sameObjective(task, { ...task, objectiveMore: true }), false)
  assert.equal(sameObjective(task, { ...task, objective: task.objective + ' and verify' }), false)
  assert.equal(subject({ ...task, studioPhase: 'review', objective: 'Truncated sources' }), '复核')
  assert.equal(subject({ ...task, kind: 'work', chainId: 'goal-1' }), '[Studio WORK]')
  const off = installLocaleBridge({ getLocale: () => 'en', subscribe: () => () => {} })
  try {
    assert.equal(subject({ ...task, studioPhase: 'review' }), 'Review · Step 2/5')
  } finally { off() }
})

test('Decision tasks and paused work have distinct localized titles and statuses', () => {
  const decision = { kind: 'decision', objective: '[Interim team decision] Private routing instructions', objectiveMore: true }
  const cases = [
    ['choice', '待定问题', 'Open question', '等待决定', 'Awaiting a decision'],
    ['retry', '决定是否重试', 'Decide whether to retry', '等待确认是否重试', 'Waiting for a retry decision'],
    ['evidence', '安排补充证据', 'Request more evidence', '待补充证据', 'More evidence needed'],
    ['revision', '决定是否再次返工', 'Decide on another revision', '等待确认是否再次返工', 'Awaiting approval for another revision'],
  ]
  for (const locale of ['zh', 'en']) {
    const off = installLocaleBridge({ getLocale: () => locale, subscribe: () => () => {} })
    try {
      const en = locale === 'en'
      assert.equal(subject(decision), en ? 'Final summary' : '最终汇总')
      assert.equal(subject({ ...decision, kind: 'work' }), decision.objective)
      const issue = { reason: 'review_interrupted' }
      assert.equal(issueText(issue), en ? 'Review interrupted · Draft saved' : '验收中断，已保留原稿')
      for (const [reason, zhTitle, enTitle, zhStatus, enStatus] of cases) {
        const task = { ...decision, decisionFor: { reason, taskId: 'task-1', attempt: 1 } }
        assert.equal(subject(task), en ? enTitle : zhTitle)
        assert.equal(subject(task, true), subject(task))
        assert.equal(displayTaskObjective(task), subject(task))
        assert.equal(issueText({ ...issue, needsDecision: reason }), en ? enStatus : zhStatus)
        assert.equal(issueText({ reason: 'missing', needsDecision: reason }), issueText({ reason: 'missing' }))
      }
    } finally { off() }
  }
})

function setup(t, run = () => assert.fail('unexpected turn')) {
  const { runtime, store } = deliveryHost(testTempDir(t, 'cete-work-'), run)
  trackDisposable(t, runtime)
  const [owner, reviewer] = ['Analyst', 'Editor'].map(name => store.saveBot({ name, kind: 'bot', mode: 'agent' }))
  const room = store.saveBot({ name: 'Report', kind: 'room', memberIds: [owner.id, reviewer.id] })
  const route = createCeteFetchRoutes(runtime).find(r => r.path === '/api/cete/tasks')
  const read = async params => route.fetch(new Request('http://localhost/api/cete/tasks?' + new URLSearchParams(params)))
  const seed = { conversationId: room.id, ownerId: owner.id, ownerName: owner.name, requesterId: 'user',
    requesterName: 'User', objective: 'summary', mode: 'async' }
  const create = extra => runtime.tasks.createTask({ ...seed, ...extra })
  return { runtime, store, room, owner, reviewer, read, create }
}

async function until(check) {
  for (let i = 0; i < 650; i++) {
    if (check()) return
    await delay(10)
  }
  assert.fail('Timed out: ' + check)
}

const a = { id: 1, status: 'pass', evidence: 'Table A row 5' }
const b = { id: 2, status: 'pass', evidence: 'Table B row 3' }
const vote = (findings, decision = 'accept') => JSON.stringify({ decision, evidence: 'Compared sources', findings })

test('A directly addressed member works alone unless asked to delegate', async t => {
  const turns = []
  const { runtime, store, owner, reviewer } = setup(t, ({ system, registered }) => {
    turns.push({ system, tools: [...registered.keys()] })
    return 'Checked the workspace.'
  })
  const room = store.saveBot({ name: 'Delivery', kind: 'room', memberIds: [reviewer.id, owner.id] })
  const ask = text => runtime.ask({ botIdOrName: room.id, text })
  const direct = await ask('@Analyst 查一下工作区')
  assert.deepEqual(direct.replies.map(reply => reply.senderId), [owner.id])
  assert.match(turns[0].system, /addressed to you alone/i)
  assert.doesNotMatch(turns[0].system, /Use Cete tools .* for collaboration/)
  assert.ok(!turns[0].tools.some(tool => ['cete_delegate_async', 'cete_handoff', 'cete_dm'].includes(tool)))
  assert.equal(runtime.tasks.listTasks({ conversationId: room.id }).length, 0)
  await ask('@Analyst Please check this yourself, do not delegate')
  assert.ok(!turns[1].tools.includes('cete_delegate_async'))
  await ask('@Analyst Please delegate the review')
  await ask('@Analyst 请派工检查工作区')
  for (const turn of turns.slice(2)) {
    assert.doesNotMatch(turn.system, /addressed to you alone/)
    assert.ok(turn.tools.includes('cete_delegate_async'))
  }
  assert.equal(turns.length, 4)
})

test('Required checks reject missing, duplicate, mismatched, unsafe and contradictory decisions', () => {
  assert.deepEqual(roomCriteria('intro\n验收项：数量\nReview item: dates'), ['数量', 'dates'])
  for (const text of ['验收项：', 'Review item:  A\n验收项：A', '验收项：sk-abcdefghijklmnopqrst',
    '验收项：' + 'x'.repeat(257), Array.from({ length: 13 }, (_, i) => 'Review item: ' + i).join('\n')]) {
    assert.throws(() => roomCriteria(text))
  }
  for (const invalid of [undefined, [a], [a, a], [a, { ...b, id: 0 }], [a, { ...b, id: 3 }],
    [a, { ...b, status: 'unverified' }], [a, { ...b, status: 'fail' }], [a, { ...b, id: '2' }],
    [a, { ...b, evidence: ' ' }], [a, { ...b, evidence: 'sk-abcdefghijklmnopqrst' }]]) {
    assert.equal(parseRoomVerdict(vote(invalid), 'memo', 2), undefined)
    assert.equal(parseRoomVerdict(JSON.stringify({ findings: invalid, decision: 'accept' }), 'memo', 2), undefined)
  }
  assert.deepEqual(parseRoomVerdict(vote([b, a]), 'memo', 2).findings, [a, b])
  assert.equal(parseRoomVerdict(vote(undefined), 'memo').ok, true)
  const proposal = JSON.stringify({ scope: 'content', summary: 'Inspect', criteria: ['row A'] })
  assert.equal(parseReviewPlan(proposal, true).criteria, undefined)
  assert.deepEqual(parseReviewPlan(proposal).criteria, ['row A'])
  assert.equal(parseReviewPlan(JSON.stringify({ scope: 'content', summary: 'Inspect', criteria: ['A\nB'] })), undefined)
  const plan = criteria => parseReviewPlan(JSON.stringify({ scope: 'limited', summary: 'Inspect', files: ['a'], criteria }))
  const rows = Array.from({ length: 12 }, (_, i) => 'Check ' + i)
  assert.deepEqual(plan(rows).criteria, rows)
  assert.equal(plan([...rows, 'overflow']), undefined)
  for (const invalid of [['A\u2028B'], [' '], ['A', 'A'], ['A'.repeat(257)]]) assert.equal(plan(invalid), undefined)
})

test('Checklist items cannot replace the overall decision and evidence', () => {
  for (const item of [{ decision: 'accept' }, { evidence: 'Summary' }, { decision: 'return', evidence: '' }]) {
    assert.equal(parseRoomVerdict(JSON.stringify({ findings: [a, b], ...item }), 'memo', 2), undefined)
  }
})

test('A chat work record stays private and the recipient gets the exact JSON they asked for', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-chat-review-'), { seedDefaults: false })
  const provider = 'deepseek-account', model = 'deepseek-flash'
  const original = JSON.stringify({ evidence: 'customer data', deliverable: 'not another envelope' }, null, 2)
  const record = JSON.stringify({ evidence: 'worker-only calculation', deliverable: original })
  const turns = [], previews = []
  const services = { agentDefaultModel: { currentSelection: () => ({ provider, model }) }, llm: {
    listProviders: () => [{ id: provider }], listModels: async () => [{ id: model, provider }],
    async *stream({ messages }) {
      const prompt = messages[0].content[0].text
      turns.push(prompt)
      const reply = [record, vote([a]), original][turns.length - 1]
      yield { type: 'text-delta', text: reply }
      const task = runtime.tasks.listTasks({ conversationId: room.id }).find(r => r.status === 'running')
      previews.push(runtime.getTaskLiveProgress(task.id)?.previewText)
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  } }
  const runtime = new CeteRuntime({ get: k => services[k] }, store, { backgroundModelMode: 'off' })
  trackDisposable(t, runtime)
  const [worker, reviewer] = ['Ann', 'Bo'].map(name => store.saveBot({ name, kind: 'bot', mode: 'chat' }))
  const room = store.saveBot({ name: 'Desk', kind: 'room', memberIds: [worker.id, reviewer.id] })
  const input = { conversationId: room.id, ownerIdOrName: worker.id, objective: 'Send the customer JSON' }
  const { id } = runtime.dispatchAsyncTask({ ...input, reviewerId: reviewer.id, objective: input.objective + '\nReview item: rows' })
  await until(() => runtime.tasks.getTask(id).status === 'completed')
  assert.match(turns[0], /\[Delivery format\]/)
  assert.doesNotMatch(turns[1], /worker-only calculation/)
  assert.equal(JSON.parse(turns[1].match(/^\{"taskId":.*$/m)[0]).submission, original)
  assert.deepEqual(previews, [undefined, undefined])
  assert.equal(runtime.tasks.getTask(id).result, original)
  assert.equal(runtime.tasks.runs.artifacts(id)['delivery.txt'], original)
  const plain = runtime.dispatchAsyncTask(input)
  await until(() => runtime.tasks.getTask(plain.id).status === 'completed')
  assert.doesNotMatch(turns[2], /\[Delivery format\]/)
  assert.equal(runtime.tasks.getTask(plain.id).result, original)
})

test('Room outbox preserves manual items through planning, invalid vote, rework and published receipt', async t => {
  const turns = []
  let votes = 0
  const { runtime, store, room, read } = setup(t, ({ prompt }) => {
    if (prompt.includes('[Review plan]')) {
      turns.push('plan')
      return JSON.stringify({ scope: 'content', summary: 'Inspect the source tables', criteria: ['wrong'] })
    }
    if (prompt.includes('[Independent read-only review]')) {
      turns.push('review')
      assert.match(prompt, /"criteria":\[\{"id":1,"text":"rows"\},\{"id":2,"text":"dates"\}/)
      if (++votes === 1) return vote([a])
      if (votes === 2) return vote([a, { ...b, status: 'fail', evidence: 'Need a timestamp' }], 'return')
      return vote([b, a])
    }
    if (votes) assert.match(prompt, /Need a timestamp/)
    turns.push('work')
    return votes ? 'updated table' : 'draft'
  })
  writeFileSync(join(store.ensureManagedWorkspaceDir('room', room.id), 'source.txt'), 'base')
  const item = { id: 'items', dispatchMode: 'review', text: '@Analyst @Editor compare\n验收项：rows\nReview item: dates', attachmentIds: [], fileNames: [] }
  assert.throws(() => runtime.outbox.submit(room.id, { ...item, id: 'bad', text: item.text + '\n验收项：rows' }), {
    code: 'CETE_INVALID_ARGS', message: /^Review items must be unique/,
  })
  runtime.outbox.submit(room.id, item)
  await until(() => runtime.tasks.listTasks()[0]?.status === 'completed')
  const task = runtime.tasks.listTasks()[0]
  assert.deepEqual(turns, ['plan', 'work', 'review', 'review', 'work', 'review'])
  assert.equal(task.acceptance.reworks.length, 1)
  const receipt = await (await read({ conversationId: room.id, reviewTask: task.id })).json()
  const [first, last] = receipt.task.acceptance.reviews
  assert.equal(first.findings[1].status, 'fail')
  assert.deepEqual(last.findings, [a, b])
  assert.equal((await read({ conversationId: 'other', reviewTask: task.id })).status, 404)
  const page = await (await read({ conversationId: room.id, results: '1' })).json()
  assert.equal(page.tasks[0].result, 'updated table')
  assert.deepEqual(page.tasks[0].acceptance.reviews, [first, last])
})

test('Automatically planned criteria gate completion and downstream execution after two malformed reviews', async t => {
  let calls = 0
  const { runtime, store, room, owner, reviewer } = setup(t, ({ prompt }) => {
    if (prompt.includes('[Review plan]')) return JSON.stringify({ scope: 'content', summary: 'Check', criteria: ['rows', 'dates'] })
    if (prompt.includes('[Independent read-only review]')) return vote([a])
    calls++
    return 'incomplete'
  })
  writeFileSync(join(store.ensureManagedWorkspaceDir('room', room.id), 'base.txt'), 'data')
  const input = { conversationId: room.id, ownerIdOrName: owner.id, objective: 'analyze' }
  const first = runtime.dispatchAsyncTask({ ...input, reviewerId: reviewer.id })
  const second = runtime.dispatchAsyncTask({ ...input, dependsOnTaskIds: [first.id] })
  await until(() => runtime.tasks.getTask(first.id).status === 'paused')
  const current = runtime.tasks.getTask(first.id)
  assert.deepEqual(current.acceptance.criteria, ['rows', 'dates'])
  assert.equal(current.acceptance.reworks.length, 0)
  assert.equal(current.acceptance.reviews[0].outcome, 'paused')
  assert.equal(calls, 1)
  assert.equal(runtime.tasks.getTask(second.id).status, 'waiting')
})

test('Results pages are scoped, stable for timestamp ties, bounded, and exclude queued submissions and sync work', async t => {
  const { runtime, room, owner, read, create } = setup(t)
  const complete = input => runtime.tasks.markCompleted(create(input).id, 'x'.repeat(1000))
  const expected = new Set(Array.from({ length: 37 }, () => complete({}).id))
  complete({ mode: 'sync' })
  const other = complete({ conversationId: owner.id })
  create({})
  const params = { results: '1', conversationId: room.id }
  const first = await (await read(params)).json()
  assert.equal(first.tasks.length, 30)
  assert.ok(first.more && first.tasks.every(task => task.resultMore))
  const second = await (await read({ ...params, before: first.tasks.at(-1).id })).json()
  assert.equal(second.more, false)
  assert.deepEqual(new Set([...first.tasks, ...second.tasks].map(task => task.id)), expected)
  assert.deepEqual((await (await read({ ...params, before: other.id })).json()).tasks, [])
  assert.equal((await read({ ...params, conversationId: owner.id })).status, 404)
})

test('Attention lists room issues, queue age and downstream impact without exposing pre-review text', t => {
  const { runtime, room, owner, reviewer, create } = setup(t)
  const tasks = runtime.tasks
  const acceptance = { reviewer: { id: reviewer.id, name: reviewer.name }, criteria: ['inspect'], maxReworks: 2, reworks: [] }
  const claim = extra => tasks.runs.claim(create(extra).id, 'test', Date.now() + 60000).task
  const queued = claim({ acceptance })
  tasks.runs.queueReview(queued.id, 'test', '', { text: 'unpublished memo', proofs: [] })
  const planning = claim({ acceptance })
  tasks.runs.queueReview(planning.id, 'test', '')
  const asking = claim({})
  tasks.runs.askUser(asking, 'test', '', { question: 'private question', options: [] })
  create({ dependsOnTaskIds: [asking.id] })
  const paused = claim({})
  tasks.runs.pause(paused.id, 'test')
  const broken = claim({})
  tasks.runs.pause(broken.id, 'test', '', 'verification')
  const reworked = create({ acceptance: { ...acceptance, reworks: [{}, {}] } })
  create({ ownerId: 'lost' })
  create({ ownerId: 'lost', conversationId: owner.id })
  const rooms = new Map([[room.id, new Set(room.memberIds)]])
  const start = tasks.getTask(queued.id).reviewQueuedAtMs
  assert.equal(tasks.attention(rooms, start + 1799999).tasks.some(item => item.taskId === queued.id), false)
  assert.equal(tasks.attention(rooms, start + 1800000).tasks.find(item => item.taskId === queued.id).reason, 'review')
  assert.ok(tasks.attention(rooms, start + 1810000).tasks.some(item => item.reason === 'plan'))
  const { tasks: issues, activity } = runtime.attention()
  assert.equal(activity.find(a => a.taskId === queued.id).ownerId, reviewer.id)
  assert.ok(activity.some(a => a.dependsOnTaskIds?.includes(asking.id)))
  assert.doesNotMatch(JSON.stringify(activity), /private question|unpublished memo|objective|argsPreview/)
  assert.deepEqual(issues.map(item => item.reason).sort(), ['answer', 'missing', 'verification'])
  assert.ok(!issues.some(item => item.taskId === reworked.id), 'repeated revisions are normal work')
  assert.equal(issues[0].blocked, 1)
  assert.equal(issues[0].ownerId, owner.id)
  assert.equal(issues.find(item => item.reason === 'missing').ownerId, 'lost')
  assert.doesNotMatch(JSON.stringify(issues), /private question|unpublished memo/)
  tasks.markCancelled(asking.id)
  assert.equal(tasks.attention(rooms).tasks.some(item => item.taskId === asking.id), false)
  assert.ok(!runtime.attention().activity.some(a => a.taskId === asking.id))
})

test('Flow layout merges related chains only within a room and handles forks, missing links and cycles', () => {
  const node = (id, extra = {}) => ({ id, mode: 'async', conversationId: 'A', status: 'completed', chainId: id, ...extra })
  const flows = taskFlows([node('solo'), node('remote', { conversationId: 'B', chainId: '1' }), node('1'), node('2', { chainId: '1' }),
    node('3', { dependsOnTaskIds: ['1', '2'], status: 'waiting' }), node('4', { parentTaskId: '3' })], 'A')
  assert.equal(flows.length, 2)
  assert.deepEqual(layoutFlow(flows[0]).levels.map(row => row.map(n => n.id)), [['1', '2'], ['3'], ['4']])
  assert.ok(layoutFlow([node('1', { parentTaskId: 'gone' })]).missing)
  assert.ok(layoutFlow([node('1', { parentTaskId: '2' }), node('2', { parentTaskId: '1' })]).cycle)
})
