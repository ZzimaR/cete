import assert from 'node:assert/strict'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { CeteRuntime, CeteStore, createCeteFetchRoutes } from '../packages/dsh-plugin/lib/index.js'
import { deliveryHost } from './fixtures/delivery-host.mjs'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

async function until(check) {
  const limit = Date.now() + 6000
  while (!check()) {
    if (Date.now() > limit) assert.fail('Timed out: ' + check)
    await delay(10)
  }
}

const rows = Array.from(
  { length: 3500 },
  (_, n) => `| 队列${n} | 🧬 | ${n % 31} | ${100 + (n % 7)} | ${n % 23 ? '有效' : '需排除'} |\n`,
).join('')

test('Long study reports survive verifier, failed delivery, peer retry and scoped Unicode pagination', async (t) => {
  const dir = testTempDir(t, 'cete-study-')
  const objective = '  核对分母，排除无效样本。\n' + rows + '保留分析脚本及例外清单。\n'
  const result = '    ' + '表'.repeat(795) + '🧬' + '数'.repeat(5199) + '🔬' + rows + '    return adjusted_ratio\n'
  const { runtime, store } = deliveryHost(dir, async () => result)
  trackDisposable(t, runtime)
  const owner = store.saveBot({ name: 'Statistician', kind: 'bot', mode: 'agent' })
  let verified
  runtime.registerTaskVerifier('study.v1', (input) => {
    verified = input.result
    return { ok: verified === result }
  })
  runtime.tasks.inbox.push = () => {
    throw new Error('simulated inbox outage')
  }
  const { id } = runtime.dispatchAsyncTask({
    ownerIdOrName: owner.id,
    objective,
    verifierId: 'study.v1',
    postResultToConversation: true,
  })
  await until(() => runtime.tasks.getTask(id).status === 'completed')
  assert.equal(verified, result)
  const message = store.getMessages(owner.id).at(-1).text
  assert.ok(message.includes(id) && message.length < 1500)
  const peer = trackDisposable(t, deliveryHost(dir, async () => 'unused').runtime)
  peer.tasks.inbox.retryDeferred()
  peer.tasks.inbox.retryDeferred()
  const routes = createCeteFetchRoutes(peer)
  const get = (name, params) =>
    routes
      .find((r) => r.path === '/api/cete/' + name)
      .fetch(new Request('http://local/api/cete/' + name + '?' + new URLSearchParams(params)))
  const { tasks } = await (await get('tasks', { preview: 1 })).json()
  const { items } = await (await get('inbox', { preview: 1 })).json()
  assert.equal(items.length, 1)
  assert.ok(tasks[0].objectiveMore && tasks[0].resultMore && items[0].bodyMore)
  assert.equal(items[0].body, tasks[0].result)
  assert.equal(items[0].body, Array.from(result).slice(0, 800).join(''))
  for (const [field, original] of Object.entries({ objective, result, body: result })) {
    const query = { field, id: field === 'body' ? items[0].id : id, conversationId: owner.id }
    let offset = 0
    let recovered = ''
    do {
      const page = await (await get('task-text', { ...query, offset })).json()
      recovered += page.text
      if (page.nextOffset) assert.equal(page.nextOffset, offset + Array.from(page.text).length)
      offset = page.nextOffset
    } while (offset)
    assert.equal(recovered, original)
    const download = await get('task-text', { ...query, download: 1 })
    assert.match(download.headers.get('content-disposition'), /attachment/)
    assert.equal(await download.text(), original)
  }
  const query = { id, field: 'result', conversationId: owner.id }
  assert.equal((await get('task-text', { ...query, offset: -1 })).status, 400)
  assert.equal((await get('task-text', { ...query, conversationId: 'other', download: 1 })).status, 404)
  const privateItem = peer.tasks.inbox.push({ kind: 'note', recipientId: owner.id, title: 'private', body: result })
  assert.equal((await get('task-text', { id: privateItem.id, field: 'body', download: 1 })).status, 404)
})

test('A read-only Chat reviewer pages through assigned inputs, with bounded history and explicit output failure', async (t) => {
  const store = new CeteStore(testTempDir(t, 'cete-pages-'), { seedDefaults: false })
  const owner = store.saveBot({ name: 'Auditor', kind: 'bot', mode: 'chat' })
  const requests = []
  const calls = []
  const services = {
    agentDefaultModel: { currentSelection: () => ({ provider: 'mock', model: 'm1' }) },
    llm: {
      listProviders: () => [{ id: 'mock' }],
      listModels: async () => [{ provider: 'mock', id: 'm1' }],
      resolveModelInfo: async () => ({ context: { contextWindow: 18000 } }),
      async *stream(opts) {
        if (requests.length > 4) {
          yield { type: 'text-delta', index: 0, text: 'incomplete' }
          if (!JSON.stringify(opts.messages).includes('断流'))
            yield { type: 'finish', reason: { kind: 'max-tokens' } }
          return
        }
        requests.push({ tools: opts.tools?.map((tool) => tool.name), messages: structuredClone(opts.messages) })
        const args = calls.shift()
        if (args) {
          yield {
            type: 'block-end',
            index: 0,
            block: {
              type: 'tool-call',
              id: 'c' + requests.length,
              name: 'cete_task_status',
              arguments: JSON.stringify(args),
            },
          }
          yield { type: 'finish', reason: { kind: 'tool-calls' } }
          return
        }
        yield {
          type: 'text-delta',
          index: 0,
          text: JSON.stringify({ evidence: '核对例外清单', deliverable: '复核完成' }),
        }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  }
  const rt = trackDisposable(
    t,
    new CeteRuntime({ get: (k) => services[k] }, store, { backgroundModelMode: 'off' }),
  )
  const previous = (result) => {
    const task = rt.tasks.createTask({
      requesterId: 'user',
      requesterName: 'User',
      ownerId: owner.id,
      ownerName: owner.name,
      conversationId: owner.id,
      objective: '汇总',
      mode: 'async',
    })
    rt.tasks.markCompleted(task.id, result)
    return task.id
  }
  const upstream = previous('数'.repeat(6000) + '例外清单' + '据'.repeat(18000))
  const unrelated = previous('unassigned-data')
  const objective = '研究开始' + '甲'.repeat(12100) + '中段指令' + rows + '研究结束'
  const review = rt.dispatchAsyncTask({
    ownerIdOrName: owner.id,
    objective,
    inspectOnly: true,
    dependsOnTaskIds: [upstream],
  })
  calls.push(
    { taskId: review.id, field: 'objective', offset: 12000 },
    { taskId: upstream, field: 'result', offset: 6000 },
    { taskId: upstream, field: 'result', offset: 12000 },
    { taskId: unrelated, field: 'result', offset: 0 },
  )
  const done = (id) => !['pending', 'running', 'waiting'].includes(rt.tasks.getTask(id).status)
  await until(() => done(review.id))
  assert.equal(rt.tasks.getTask(review.id).result, '复核完成', rt.tasks.getTask(review.id).error)
  const first = JSON.stringify(requests[0].messages)
  assert.ok(first.includes('研究开始') && first.includes('研究结束') && !first.includes('中段指令'))
  for (const req of requests) assert.deepEqual(req.tools, ['cete_task_status'])
  const last = (n) => requests[n].messages.at(-1).content[0].text
  assert.match(JSON.parse(last(1)).text, /中段指令/)
  assert.match(JSON.parse(last(2)).text, /例外清单/)
  assert.equal(JSON.parse(last(3)).nextOffset, 18000)
  assert.match(last(4), /can be read/)
  assert.doesNotMatch(JSON.stringify(requests.at(-1)), /unassigned-data|中段指令/)
  const second = rt.dispatchAsyncTask({ ownerIdOrName: owner.id, objective: '写出报告' })
  await until(() => done(second.id))
  assert.equal(rt.tasks.getTask(second.id).status, 'failed')
  assert.match(rt.tasks.getTask(second.id).error, /输出上限/)
  const third = rt.dispatchAsyncTask({ ownerIdOrName: owner.id, objective: '断流' })
  await until(() => done(third.id))
  assert.equal(rt.tasks.getTask(third.id).status, 'failed')
  assert.match(rt.tasks.getTask(third.id).error, /结束标记/)
})

test('Native Agent rejects truncated reports but accepts a completed continuation', async (t) => {
  const { runtime, store } = deliveryHost(testTempDir(t, 'cete-ceiling-'), async ({ prompt, finish, emit }) => {
    finish('max-tokens')
    const continued = prompt.includes('continue')
    if (continued) finish('stop')
    emit('turn/end', { reason: { kind: 'max-tokens' } })
    return continued ? 'completed report' : 'partial report'
  })
  trackDisposable(t, runtime)
  const owner = store.saveBot({ name: 'Author', kind: 'bot', mode: 'agent' })
  for (const objective of ['draft', 'continue']) {
    const { id } = runtime.dispatchAsyncTask({ ownerIdOrName: owner.id, objective })
    await until(() => ['failed', 'completed'].includes(runtime.tasks.getTask(id).status))
    const task = runtime.tasks.getTask(id)
    if (objective === 'draft') {
      assert.match(task.error, /输出上限/)
      assert.equal(task.result, undefined)
    } else assert.equal(task.result, 'completed report')
  }
})

test('Task search preserves Unicode offsets, treats punctuation literally and respects review scope', (t) => {
  const { runtime, store } = deliveryHost(testTempDir(t, 'cete-search-'), async () => 'unused')
  trackDisposable(t, runtime)
  const owner = store.saveBot({ kind: 'bot', name: 'Reviewer', mode: 'chat' })
  const query = "a%_['🧬]"
  const source = '🔬'.repeat(52001) + query + ' 中间 ' + query
  const task = runtime.tasks.createTask({
    ownerId: owner.id,
    ownerName: owner.name,
    requesterId: 'user',
    requesterName: 'User',
    conversationId: owner.id,
    objective: source,
    mode: 'async',
  })
  runtime.tasks.markCompleted(task.id, source)
  const ctx = { conversationId: owner.id, reviewOnly: true, taskReadIds: [task.id] }
  const find = (field, offset, term = query) =>
    JSON.parse(runtime.collaboration.queryTaskStatusSummary(task.id, ctx, field, offset, term))
  for (const field of ['objective', 'result']) {
    const first = find(field, 0)
    assert.equal(first.matchOffset, 52001)
    assert.equal(first.startOffset, 51841)
    assert.equal(first.text, Array.from(source).slice(first.startOffset).join(''))
    const second = find(field, first.nextOffset)
    assert.equal(second.matchOffset, 52001 + Array.from(query + ' 中间 ').length)
    assert.deepEqual(find(field, second.nextOffset), { found: false })
    assert.deepEqual(find(field, 0, "' OR 1=1 --"), { found: false })
    for (const term of ['   ', '\0', {}, 'a'.repeat(201)]) assert.throws(() => find(field, 0, term))
    assert.throws(() => find(field, -1))
    assert.throws(() =>
      runtime.collaboration.queryTaskStatusSummary(task.id, { ...ctx, conversationId: 'unrelated' }, field, 0, query),
    )
    assert.match(runtime.collaboration.queryTaskStatusSummary(task.id, { ...ctx, taskReadIds: [] }, field, 0, query), /can be read/)
  }
})

test('A Chat worker cannot publish an intermediate message when the last tool call is unresolved', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-tool-limit-'), { seedDefaults: false })
  const owner = store.saveBot({ name: 'Analyst', kind: 'bot', mode: 'chat' })
  store.saveBot({ name: 'Colleague', kind: 'bot', mode: 'chat' })
  let attempts = 0
  const services = {
    agentDefaultModel: { currentSelection: () => ({ provider: 'mock', model: 'm1' }) },
    llm: {
      listProviders: () => [{ id: 'mock' }],
      listModels: async () => [{ provider: 'mock', id: 'm1' }],
      async *stream(opts) {
        if (attempts === 1) assert.equal(opts.messages.at(-1).isError, true)
        yield { type: 'text-delta', index: 0, text: 'Still checking' }
        yield {
          type: 'block-end', index: 1,
          block: { type: 'tool-call', id: 'c' + ++attempts, name: 'cete_task_status', arguments: attempts === 1 ? '{' : '{}' },
        }
        yield { type: 'finish', reason: { kind: 'tool-calls' } }
      },
    },
  }
  const rt = trackDisposable(t, new CeteRuntime({ get: k => services[k] }, store, { backgroundModelMode: 'off' }))
  const task = rt.dispatchAsyncTask({ ownerIdOrName: owner.id, objective: 'Collect outstanding checks' })
  const current = () => rt.tasks.getTask(task.id)
  await until(() => ['completed', 'failed'].includes(current().status))
  assert.ok(attempts > 1)
  assert.equal(current().status, 'failed')
  assert.match(current().error, /未收到最终回复/)
  assert.equal(current().result, undefined)
})
