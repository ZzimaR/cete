import assert from 'node:assert/strict'
import test from 'node:test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { CeteRuntime, CeteStore, createCeteFetchRoutes } from '../packages/dsh-plugin/lib/index.js'
import { deliveryHost } from './fixtures/delivery-host.mjs'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

const accept = JSON.stringify({ decision: 'accept', evidence: 'Matches the request.' })
const question = { question: 'Count orders or payments?', options: ['Orders', 'Payments'] }

async function until(check) {
  for (let i = 0; i < 600; i++) {
    if (check()) return
    await delay(10)
  }
  assert.fail('Timed out: ' + check)
}

function setup(t, execute) {
  const dir = testTempDir(t, 'cete-stages-')
  const open = () => {
    const { runtime, store } = deliveryHost(dir, execute)
    trackDisposable(t, runtime)
    return { runtime, store }
  }
  const { runtime, store } = open()
  const [a, b, reviewer] = ['Alpha', 'Beta', 'Reviewer'].map(name => store.saveBot({ name, kind: 'bot', mode: 'agent' }).id)
  const room = store.saveBot({ name: 'Project', kind: 'room', memberIds: [a, b, reviewer] })
  const dispatch = (owner, objective, extra = {}) => runtime.dispatchAsyncTask({
    conversationId: room.id, ownerIdOrName: owner, reviewerId: reviewer, objective, ...extra,
  }).id
  const task = id => runtime.tasks.getTask(id)
  return { runtime, store, a, b, reviewer, room, dispatch, task, open }
}

function answer(runtime, task, message, extra = {}) {
  const route = createCeteFetchRoutes(runtime).find(r => r.path === '/api/cete/tasks')
  return route.fetch(new Request('http://localhost/api/cete/tasks', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'answer', taskId: task.id, conversationId: task.conversationId,
      questionId: task.question.id, message, ...extra }),
  }))
}

test('A busy reviewer queues a sealed submission without occupying the worker or releasing downstream work', async t => {
  const gate = Promise.withResolvers()
  t.after(gate.resolve)
  let workers = 0, commands = 0, votes = 0, downstream = 0
  const { dispatch, task, runtime, store, room, a, b } = setup(t, async ({ prompt, tool, cwd, registered }) => {
    if (prompt.includes('[Independent read-only review]')) {
      assert.equal(registered.has('cete_ask_user'), false)
      if (++votes === 1) await gate.promise
      else assert.match(prompt, /sealed memo.*exit 0/)
      return accept
    }
    if (prompt.includes('second.txt')) {
      workers++
      writeFileSync(join(cwd, 'second.txt'), 'revision')
      await tool('pwsh', { command: 'check' }, async () => {
        commands++
        return { value: { kind: 'foreground', cwd, exitCode: 0 } }
      })
      return 'sealed memo'
    }
    if (prompt.includes('publish now')) downstream++
    return 'ready'
  })
  dispatch(a, 'first')
  await until(() => votes === 1)
  const id = dispatch(b, 'second\n交付文件：second.txt\n验收命令：check')
  const next = dispatch(a, 'publish now', { reviewerId: undefined, dependsOnTaskIds: [id] })
  await until(() => task(id).reviewPhase === 'review' && task(id).status === 'pending')
  assert.equal(task(next).status, 'waiting')
  assert.equal(task(id).acceptance.reviews, undefined)
  assert.doesNotMatch(JSON.stringify(runtime.tasks.listTasks()), /sealed memo/)
  const other = dispatch(b, 'independent', { reviewerId: undefined })
  await until(() => task(other).status === 'completed')
  runtime.setTaskPaused(id, true)
  gate.resolve()
  await until(() => task(other).status === 'completed' && runtime.tasks.listTasks().filter(x => x.status === 'completed').length === 2)
  assert.equal(task(id).status, 'paused')
  runtime.setTaskPaused(id, false)
  await until(() => task(next).status === 'completed')
  assert.deepEqual([workers, commands, votes, downstream], [1, 1, 2, 1])
  assert.equal(task(id).acceptance.reworks.length, 0)
  const deliveries = store.getMessages(room.id).filter(m => m.reviewTaskId === id)
  assert.equal(deliveries.length, 1)
  assert.equal(deliveries[0].steps[0].name, 'pwsh')
  assert.equal(runtime.tasks.database.prepare('SELECT submission_json FROM collab_tasks WHERE id=?').get(id).submission_json, null)
})

test('Submissions advance in order without manual recovery when the reviewer becomes available', async t => {
  const gate = Promise.withResolvers()
  t.after(gate.resolve)
  const reviews = [], workers = []
  const { a, b, dispatch, task } = setup(t, async ({ prompt }) => {
    const name = prompt.match(/draft-[123]/)[0]
    if (prompt.includes('[Independent read-only review]')) {
      reviews.push(name)
      if (reviews.length === 1) await gate.promise
      return accept
    }
    workers.push(name)
    return name
  })
  dispatch(a, 'draft-1')
  await until(() => reviews.length === 1)
  const second = dispatch(b, 'draft-2')
  await until(() => task(second).reviewPhase === 'review')
  const third = dispatch(b, 'draft-3')
  await until(() => task(third).reviewPhase === 'review')
  assert.equal(task(second).status, 'pending')
  gate.resolve()
  await until(() => task(third).status === 'completed')
  assert.deepEqual(reviews, ['draft-1', 'draft-2', 'draft-3'])
  assert.deepEqual(workers, reviews)
})

test('A Chat reviewer handles one submission at a time across hosts and releases the next on cancellation', async t => {
  const dir = testTempDir(t, 'cete-review-chat-')
  const gate = Promise.withResolvers()
  t.after(gate.resolve)
  let reviews = 0, workers = 0
  const services = {
    agentDefaultModel: { currentSelection: () => ({ provider: 'mock', model: 'm1' }) },
    llm: {
      listProviders: () => [{ id: 'mock' }],
      listModels: async () => [{ provider: 'mock', id: 'm1' }],
      async *stream(opts) {
        const reviewing = JSON.stringify(opts.messages).includes('[Independent read-only review]')
        if (reviewing) {
          assert.ok(!opts.tools?.some(tool => tool.name === 'cete_ask_user'))
          if (++reviews === 1) await gate.promise
        } else workers++
        yield { type: 'text-delta', index: 0, text: reviewing ? accept : 'memo' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  }
  const store = new CeteStore(dir, { seedDefaults: false })
  const [writer, editor] = ['Writer', 'Editor'].map(name => store.saveBot({ name, kind: 'bot', mode: 'chat' }))
  const room = store.saveBot({ name: 'Editorial', kind: 'room', memberIds: [writer.id, editor.id] })
  const open = () => trackDisposable(t, new CeteRuntime({ get: k => services[k] }, new CeteStore(dir), { backgroundModelMode: 'off' }))
  const a = open(), b = open()
  const input = { conversationId: room.id, ownerIdOrName: writer.id, reviewerId: editor.id, objective: 'write' }
  const first = a.dispatchAsyncTask(input)
  await until(() => reviews === 1)
  const second = b.dispatchAsyncTask(input)
  await until(() => b.tasks.getTask(second.id).reviewPhase === 'review')
  assert.equal(a.tasks.getTask(second.id).status, 'pending')
  assert.deepEqual([workers, reviews], [2, 1])
  a.cancelAsyncTask(first.id)
  await until(() => b.tasks.getTask(second.id).status === 'completed')
  assert.equal(a.tasks.getTask(first.id).status, 'cancelled')
  assert.deepEqual([workers, reviews], [2, 2])
})

test('Queued files are rechecked before any reviewer call, and a waiting plan never starts the writer early', async t => {
  const gate = Promise.withResolvers()
  t.after(gate.resolve)
  let votes = 0, plans = 0, writers = 0, file
  const { dispatch, task, a, b } = setup(t, async ({ prompt, cwd }) => {
    if (prompt.includes('[Review plan]')) {
      plans++
      return JSON.stringify({ scope: 'content', summary: 'Read only' })
    }
    if (prompt.includes('[Independent read-only review]')) {
      if (++votes === 1) await gate.promise
      return accept
    }
    if (prompt.includes('memo.txt')) {
      file = join(cwd, 'memo.txt')
      writeFileSync(file, 'original')
    }
    if (prompt.includes('new plan')) writers++
    return 'ready'
  })
  dispatch(a, 'first')
  await until(() => votes === 1)
  const id = dispatch(b, '交付文件：memo.txt')
  await until(() => task(id).reviewPhase === 'review')
  const plan = dispatch(a, 'new plan')
  await until(() => task(plan).reviewPhase === 'plan')
  assert.deepEqual([writers, plans], [0, 0])
  writeFileSync(file, 'modified')
  gate.resolve()
  await until(() => task(id).status === 'paused' && task(plan).status === 'completed')
  assert.match(task(id).acceptance.reviews[0].reason, /等待验收期间/)
  assert.deepEqual([votes, plans, writers], [2, 1, 1])
})

test('Cross-review, queued cancellation and steering cannot deadlock or approve a stale candidate', async t => {
  const gate = Promise.withResolvers()
  t.after(gate.resolve)
  let workers = 0
  const reviewed = []
  const { dispatch, task, runtime, a, b } = setup(t, async ({ prompt }) => {
    if (prompt.includes('[Independent read-only review]')) {
      reviewed.push(prompt)
      if (prompt.includes('hold review')) await gate.promise
      return accept
    }
    workers++
    return prompt.includes('changed scope') ? 'updated version' : 'original'
  })
  const first = dispatch(a, 'one', { reviewerId: b })
  const second = dispatch(b, 'two', { reviewerId: a })
  await until(() => [first, second].every(id => task(id).status === 'completed'))
  dispatch(a, 'hold review')
  await until(() => reviewed.length === 3)
  const cancelled = dispatch(a, 'cancel this')
  const changed = dispatch(b, 'original scope')
  await until(() => [cancelled, changed].every(id => task(id).reviewPhase === 'review'))
  runtime.cancelAsyncTask(cancelled)
  runtime.steerAsyncTask(changed, 'changed scope')
  await until(() => workers === 6 && task(changed).reviewPhase === 'review')
  gate.resolve()
  await until(() => task(changed).status === 'completed')
  assert.equal(task(cancelled).status, 'cancelled')
  assert.equal(reviewed.length, 4)
  assert.match(reviewed.at(-1), /updated version/)
})

test('An expired review lease can be recovered by competing hosts without replaying the worker', async t => {
  const gate = Promise.withResolvers()
  t.after(gate.resolve)
  let votes = 0, workers = 0
  const { dispatch, runtime, a, open, room } = setup(t, async ({ prompt }) => {
    if (prompt.includes('[Independent read-only review]')) {
      if (++votes === 1) await gate.promise
      return accept
    }
    workers++
    return 'memo'
  })
  const id = dispatch(a, 'one')
  await until(() => votes === 1)
  runtime.dispose()
  const { runtime: recovery, store } = open()
  const { runtime: other } = open()
  recovery.tasks.database.prepare('UPDATE collab_tasks SET lease_expires_at_ms=0 WHERE id=?').run(id)
  recovery.recoverTasks()
  other.recoverTasks()
  gate.resolve()
  await until(() => recovery.tasks.getTask(id).status === 'completed')
  assert.deepEqual([workers, votes], [1, 2])
  assert.equal(store.getMessages(room.id).filter(m => m.reviewTaskId === id).length, 1)
})

test('A scoped native question survives restart and resumes the original review chain once', async t => {
  let workers = 0, downstream = 0, reviews = 0
  const { runtime, dispatch, a, b, room, task, open } = setup(t, async ({ prompt, registered, signal }) => {
    if (prompt.includes('[Independent read-only review]')) {
      assert.match(prompt, /Settled payments/)
      reviews++
      return accept
    }
    if (prompt.includes('publish it')) { downstream++; return 'published' }
    if (++workers === 1) {
      const ask = registered.get('cete_ask_user')
      await assert.rejects(ask.execute({ question: ' ' }))
      await assert.rejects(ask.execute({ ...question, options: ['a', 'a'] }))
      await assert.rejects(ask.execute({ question: 'sk-' + 'a'.repeat(44) }))
      await ask.execute(question)
      assert.equal(signal.aborted, true)
      return 'ignore this late response'
    }
    assert.match(prompt, /Settled payments/)
    return 'correct summary'
  })
  const id = dispatch(a, 'report')
  const next = dispatch(b, 'publish it', { reviewerId: undefined, dependsOnTaskIds: [id] })
  await until(() => task(id).question)
  const waiting = task(id)
  assert.equal(waiting.status, 'paused')
  assert.equal(task(next).status, 'waiting')
  assert.throws(() => runtime.setTaskPaused(id, false), /回答/)
  assert.equal(runtime.tasks.runs.resume(id), false)
  assert.equal(runtime.tasks.inbox.list().length, 1)
  assert.equal(runtime.tasks.inbox.list()[0].id, waiting.question.id)
  assert.deepEqual([workers, downstream, reviews], [1, 0, 0])
  runtime.dispose()
  const { runtime: recovered, store } = open()
  const peer = open().runtime
  recovered.recoverTasks()
  assert.deepEqual(recovered.tasks.getTask(id).question, waiting.question)
  assert.equal((await answer(peer, waiting, 'hi', { conversationId: 'wrong' })).status, 409)
  assert.equal((await answer(peer, waiting, 'hi', { questionId: 'wrong' })).status, 409)
  assert.equal((await answer(peer, waiting, ' ')).status, 400)
  assert.equal((await answer(peer, waiting, 'password=not-a-real-credential')).status, 400)
  const results = await Promise.all([recovered, peer].map(host => answer(host, waiting, 'Settled payments')))
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409])
  await until(() => recovered.tasks.getTask(next).status === 'completed')
  assert.deepEqual([workers, downstream, reviews], [2, 1, 1])
  const completed = recovered.tasks.getTask(id)
  assert.equal(completed.answers[0].answer, 'Settled payments')
  assert.equal(completed.acceptance.reworks.length, 0)
  assert.equal(completed.result, 'correct summary')
  assert.equal(recovered.tasks.inbox.list().find(i => i.id === waiting.question.id).read, true)
  assert.doesNotMatch(JSON.stringify(store.getMessages(room.id)), /ignore this late/)
})

test('Questions during a revision keep the same plan, feedback and retry budget', async t => {
  let workers = 0, reviews = 0
  const { dispatch, task, a, runtime } = setup(t, async ({ prompt, registered, tool, cwd }) => {
    if (prompt.includes('[Independent read-only review]')) {
      if (++reviews === 1) return JSON.stringify({ decision: 'return', evidence: 'Missing payment dates' })
      assert.match(prompt, /Use UTC/)
      return accept
    }
    workers++
    if (workers > 1) assert.match(prompt, /Missing payment dates/)
    if (workers === 2) {
      await registered.get('cete_ask_user').execute({ question: 'Time zone?' })
      return 'Not a submission'
    }
    if (workers === 3) assert.match(prompt, /Use UTC/)
    await tool('bash', { command: 'check' }, async () => ({ value: { kind: 'foreground', cwd, exitCode: 0 } }))
    return 'checked ' + workers
  })
  const id = dispatch(a, 'Report\nCheck command: check', { reviewReworks: 1 })
  await until(() => task(id).question)
  assert.equal(task(id).acceptance.reworks.length, 1)
  assert.equal((await answer(runtime, task(id), 'Use UTC')).status, 200)
  await until(() => task(id).status === 'completed')
  assert.deepEqual(task(id).acceptance.reviews.map(r => r.outcome), ['returned', 'accepted'])
  assert.equal(task(id).acceptance.checks.command, 'check')
  assert.equal(task(id).result, 'checked 3')
  assert.deepEqual([workers, reviews], [3, 2])
})

test('Agent tool denial and inspection exclude questions, cancellation closes a question and its dependencies', async t => {
  const { runtime, dispatch, task, store, a, b } = setup(t, async ({ prompt, registered }) => {
    if (prompt.includes('blocked')) {
      await registered.get('cete_ask_user').execute(question)
      return 'ignored'
    }
    assert.equal(registered.has('cete_ask_user'), false)
    return 'okay?'
  })
  store.saveBot({ ...store.getBot(a), deniedTools: ['cete_ask_user'] })
  const denied = dispatch(a, 'ordinary', { reviewerId: undefined })
  const inspect = dispatch(b, 'inspect', { reviewerId: undefined, inspectOnly: true })
  await until(() => [denied, inspect].every(id => task(id).status === 'completed'))
  const id = dispatch(b, 'blocked', { reviewerId: undefined })
  const next = dispatch(a, 'dependent', { reviewerId: undefined, dependsOnTaskIds: [id] })
  await until(() => task(id).question)
  const stale = task(id)
  runtime.cancelAsyncTask(id)
  assert.equal((await answer(runtime, stale, 'Payments')).status, 409)
  assert.equal(task(next).status, 'failed')
})

test('Chat questions use explicit tools, support repeated decisions and reject late answers after cancellation', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-chat-questions-'), { seedDefaults: false })
  const owner = store.saveBot({ name: 'Analyst', kind: 'bot', mode: 'chat' })
  let calls = 0
  const services = {
    agentDefaultModel: { currentSelection: () => ({ provider: 'mock', model: 'm1' }) },
    llm: {
      listProviders: () => [{ id: 'mock' }],
      listModels: async () => [{ provider: 'mock', id: 'm1' }],
      async *stream(opts) {
        if (++calls === 3) {
          assert.ok(!opts.tools?.some(t => t.name === 'cete_ask_user'))
          yield { type: 'text-delta', index: 0, text: 'An ordinary question?' }
          yield { type: 'finish', reason: { kind: 'stop' } }
          return
        }
        assert.ok(opts.tools.some(t => t.name === 'cete_ask_user'))
        yield { type: 'block-end', index: 0, block: {
          type: 'tool-call', id: 'ask', name: 'cete_ask_user', arguments: JSON.stringify(question),
        } }
        yield { type: 'finish', reason: { kind: 'tool-calls' } }
      },
    },
  }
  const rt = trackDisposable(t, new CeteRuntime({ get: k => services[k] }, store, { backgroundModelMode: 'off' }))
  const { id } = rt.dispatchAsyncTask({ ownerIdOrName: owner.id, objective: 'Analyze' })
  const current = () => rt.tasks.getTask(id)
  await until(() => current().question)
  const first = current()
  assert.equal((await answer(rt, first, 'Orders')).status, 200)
  await until(() => current().question && current().question.id !== first.question.id)
  const second = current()
  assert.equal((await answer(rt, first, 'Payments')).status, 409)
  const notice = () => rt.tasks.inbox.list().find(item => item.id === second.question.id)
  assert.equal(notice().read, false)
  rt.cancelAsyncTask(id)
  assert.equal(notice().read, true)
  assert.equal((await answer(rt, second, 'Orders')).status, 409)
  assert.equal(current().question, undefined)
  const plain = rt.dispatchAsyncTask({ ownerIdOrName: owner.id, objective: 'Inspect', inspectOnly: true })
  await until(() => rt.tasks.getTask(plain.id).status === 'completed')
  assert.equal(rt.tasks.getTask(plain.id).result, 'An ordinary question?')
})
