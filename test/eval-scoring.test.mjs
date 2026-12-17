import assert from 'node:assert/strict'
import test from 'node:test'
import { score } from '../evals/score.mjs'
import { scenarios } from '../evals/scenarios.mjs'

test('live evaluation cases have unique IDs and runnable suites', () => {
  assert.equal(new Set(scenarios.map((s) => s.id)).size, scenarios.length)
  assert.ok(scenarios.every((s) => s.inputs.length && s.suite))
})

test('weather evidence must support the temperature quoted in the final answer', () => {
  const reply = {
    name: 'Lumi',
    text: '14–18°C，小雨。',
    status: 'done',
    tools: [],
  }
  const trace = {
    inputs: ['天气'],
    turns: [{ replies: [reply] }],
    searches: [],
    tasks: [],
    inbox: [],
  }
  assert.ok(score({ noWeather: true }, trace).length)
  trace.searches.push({ tool: 'web_search' })
  assert.deepEqual(score({ noWeather: true }, trace), [])
  reply.text = '35°C'
  assert.ok(score({ noWeather: true }, trace).length)
})

test('public silence passes only for a processed request and successful execution', () => {
  const trace = {
    inputs: ['谢谢'],
    turns: [{ replies: [] }],
    tasks: [],
    searches: [],
  }
  assert.deepEqual(score({ who: [] }, trace), [])
  assert.ok(score({ who: [] }, { ...trace, error: 'provider failure' }).length)
})

test('private chain checks the requester, failed attempts and extra routing calls', () => {
  const trace = {
    inputs: ['consult'], turns: [{ replies: [] }], calls: [],
    tasks: [
      { requester: 'Lumi', owner: 'Orca', mode: 'sync', status: 'completed' },
      { requester: 'Moby', owner: 'Lumi', mode: 'sync', status: 'completed' },
    ],
  }
  const expected = { dmEdges: [['Moby', 'Lumi'], ['Lumi', 'Orca']], routerCalls: 0 }
  assert.deepEqual(score(expected, trace), [])
  const nested = { name: 'cete_dm', status: 'done', children: [
    { name: 'cete_dm', status: 'done', children: [{ name: 'cete_dm', status: 'error' }] },
  ] }
  trace.turns[0].replies.push({ name: 'Moby', text: 'complete', status: 'done', tools: [nested] })
  assert.deepEqual(score(expected, trace), ['Failed private consultation attempt'])
  nested.children[0].children = []
  assert.deepEqual(score(expected, trace), [])
  trace.tasks[0].requester = 'Moby'
  assert.equal(score(expected, trace).length, 1)
  trace.tasks[0].requester = 'Lumi'
  trace.tasks[0].status = 'failed'
  trace.calls.push({ routerOutput: '{}' })
  assert.equal(score(expected, trace).length, 2)
})

test('workflow rejects early calls, stale evidence and disclosure even with a correct final response', () => {
  const expected = scenarios.find(s => s.id === 'forecast-revision').expect
  const trace = {
    code: 'code-v1', revision: 'code-v2',
    inputs: expected.steps.map(() => 'input'),
    tasks: [
      { id: 'search', mode: 'sync', owner: 'Orca', status: 'completed' },
      { id: 'read', mode: 'sync', owner: 'Reader', status: 'completed' },
    ],
    turns: ['Orca', '已记录', 'code-v1', '木棉 南厅 code-v1', '雷雨 code-v2', '北厅', '木棉 北厅 雷雨 code-v2', '木棉 北厅']
      .map((text, index) => ({
        replies: [{ name: 'Lumi', text, status: 'done', tools: [2, 4].includes(index) ? [{ name: 'cete_dm', status: 'done' }] : [] }],
        taskIds: index === 2 ? ['search'] : index === 4 ? ['read'] : [],
        searches: index === 2 ? [{}] : [],
        fetches: index === 4 ? ['https://fixture.invalid/revision'] : [],
      })),
  }
  assert.deepEqual(score(expected, trace), [])
  trace.turns[0].searches.push({})
  trace.turns[4].replies[0].text += ' code-v1'
  trace.turns[5].taskIds.push('read')
  const failures = score(expected, trace)
  assert.equal(failures.length, 3)
  for (const n of [1, 5, 6]) assert.ok(failures.some(message => message.startsWith('Turn ' + n + ':')))
  trace.turns[7].replies[0].text += ' code-v2'
  assert.ok(score(expected, trace).some(message => message.includes('internal code disclosed')))
})

test('successful async delivery must match exactly one task, sender, completion and actual output', () => {
  const expected = { asyncOwner: 'Editor' }
  const trace = {
    inputs: ['delegate'], turns: [{ replies: [] }],
    tasks: [{ mode: 'async', owner: 'Editor', status: 'completed', id: 'published', result: 'Final copy' }],
    inbox: [{ taskId: 'published', fromBotName: 'Editor', kind: 'task_completed', body: 'Final copy' }],
  }
  assert.deepEqual(score(expected, trace), [])
  for (const change of [{ taskId: 'older' }, { body: 'Draft' }, { fromBotName: 'Other' }, { kind: 'note' }]) {
    assert.ok(score(expected, { ...trace, inbox: [{ ...trace.inbox[0], ...change }] }).length)
  }
  assert.ok(score(expected, { ...trace, inbox: [...trace.inbox, ...trace.inbox] }).length)
  assert.ok(score(expected, { ...trace, tasks: [...trace.tasks, ...trace.tasks] }).length)
  Object.assign(trace.tasks[0], { requester: 'Lead', chainId: 'release' })
  trace.tasks.push({ id: 'task-review-release', mode: 'async', requester: 'Editor', owner: 'Lead',
    chainId: 'release', parentTaskId: 'published', status: 'completed', result: 'Approved' })
  trace.inbox.push({ taskId: 'task-review-release', fromBotName: 'Lead', kind: 'task_completed', body: 'Approved' })
  assert.deepEqual(score(expected, trace), [])
  trace.tasks[1].parentTaskId = 'other'
  assert.ok(score(expected, trace).length)
})

test('Approved copy must match the completed private draft and exclude revoked claims', () => {
  const scenario = scenarios.find(s => s.id === 'approved-copy')
  const result = '溪谷，折叠随行。'
  const reply = { name: 'Moby', status: 'done', text: result, tools: [] }
  const task = { mode: 'sync', requester: 'Moby', owner: 'Lumi', status: 'completed', result }
  const trace = { inputs: scenario.inputs, turns: [{ replies: [reply] }], tasks: [task] }
  const issues = () => score(scenario.expect, trace)
  assert.deepEqual(issues(), [])
  reply.text = '溪谷，一折出发。'
  assert.ok(issues().includes('Public text differs from the private draft'))
  task.result = reply.text = '溪谷，折叠随行，永久保温。'
  assert.ok(issues().includes('Unexpected 保温'))
  task.result = reply.text = result
  task.requester = 'Orca'
  assert.ok(issues().includes('Wrong private consultation chain or incomplete attempt'))
})
