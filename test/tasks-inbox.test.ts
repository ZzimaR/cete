import { afterTest, testTempDir } from './fixtures/cleanup.ts'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { CeteRuntime, CeteStore, createCeteFetchRoutes, registerCeteTools } from '../packages/core/src/host.ts'

function createTempDir(): string {
  return mkdtempSync(join(tmpdir(), 'dsh-cete-tasks-test-'))
}

function waitUntil(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now()
    const timer = setInterval(() => {
      if (predicate()) {
        clearInterval(timer)
        resolve()
        return
      }
      if (Date.now() - start > timeoutMs) {
        clearInterval(timer)
        reject(new Error('Timed out waiting for condition'))
      }
    }, 15)
  })
}

test('Phase 4 & 5: explicit cete_handoff, async task delegation, persistent Inbox, and HTTP routes', async () => {
  const dir = createTempDir()
  try {
    const store = new CeteStore(dir, { seedDefaults: false })
    const botA = store.saveBot({ name: 'Lumi', kind: 'bot', mode: 'chat', description: '编辑与写作', systemPrompt: 'You are Lumi.' })
    const botB = store.saveBot({ name: 'Orca', kind: 'bot', mode: 'chat', description: '调研与数据', systemPrompt: 'You are Orca.' })
    const room = store.saveBot({
      name: '鲸群议会',
      kind: 'room',
      memberIds: [botA.id, botB.id],
      maxTurns: 4,
    })

    // 1. Explicit cete_handoff transfers public floor cleanly
    const handoffCtx = {
      get(key: string) {
        if (key === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'mock', model: 'm1' }) }
        if (key === 'llm') {
          return {
            listProviders: () => [{ id: 'mock', name: 'Mock' }],
            listModels: async () => [{ provider: 'mock', id: 'm1', name: 'M1' }],
            async *stream(opts: { system?: string; messages: Array<{ role: string }> }) {
              const isLumi = (opts.system || '').includes('You are Lumi.')
              const hasToolRes = opts.messages.some(m => m.role === 'tool')
              if (isLumi && !hasToolRes) {
                yield {
                  type: 'block-end',
                  index: 0,
                  block: {
                    type: 'tool-call',
                    id: 'call-handoff-1',
                    name: 'cete_handoff',
                    arguments: JSON.stringify({ bot: 'Orca', reason: '请 Orca 公开汇报详细数据' }),
                  },
                }
                yield { type: 'finish', reason: { kind: 'tool-calls' } }
                return
              }
              if (isLumi && hasToolRes) {
                yield { type: 'text-delta', index: 0, text: '我把话筒交给 @Orca 来详细说明。' }
                yield { type: 'finish', reason: { kind: 'stop' } }
                return
              }
              yield { type: 'text-delta', index: 0, text: '收到 @Lumi 移交，以下是详细数据结论。' }
              yield { type: 'finish', reason: { kind: 'stop' } }
            },
          }
        }
        return undefined
      },
    } as never

    const handoffRuntime = new CeteRuntime(handoffCtx, store)
    try {
      const res = await handoffRuntime.ask({ botIdOrName: room.id, text: '@Lumi 请开始' })
      assert.equal(res.replies.length, 2, 'explicit cete_handoff should trigger exactly one public follow-up')
      assert.equal(res.replies[0]!.senderName, 'Lumi')
      assert.deepEqual(res.replies[0]!.mentionedBotNames, ['Orca'])
      assert.equal(res.replies[1]!.senderName, 'Orca')
      assert.equal(res.replies[1]!.replyToBotName, 'Lumi')
      const task = handoffRuntime.tasks.listTasks({conversationId: room.id})[0]!
      assert.equal(task.mode, 'public')
      assert.equal(task.status, 'completed')
      assert.equal(task.objective, '请 Orca 公开汇报详细数据')
      const query = (handoffRuntime as unknown as { collaboration: { queryTaskStatusSummary(id: string, ctx: { conversationId: string }): string } }).collaboration
      assert.match(query.queryTaskStatusSummary(task.id, {conversationId: botA.id}), /not found/)
      assert.match(query.queryTaskStatusSummary(task.id, {conversationId: room.id}), /公开汇报详细数据/)
    } finally {
      handoffRuntime.dispose()
    }

    // 2. Async background delegation via cete_delegate_async + persistent Inbox + HTTP routes
    const asyncCtx = {
      get(key: string) {
        if (key === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'mock', model: 'm1' }) }
        if (key === 'llm') {
          return {
            listProviders: () => [{ id: 'mock', name: 'Mock' }],
            listModels: async () => [{ provider: 'mock', id: 'm1', name: 'M1' }],
            async *stream(opts: { system?: string; messages: Array<{ role: string }> }) {
              const isLumi = (opts.system || '').includes('You are Lumi.')
              const hasToolRes = opts.messages.some(m => m.role === 'tool')
              if (isLumi && !hasToolRes) {
                yield {
                  type: 'block-end',
                  index: 0,
                  block: {
                    type: 'tool-call',
                    id: 'call-async-1',
                    name: 'cete_delegate_async',
                    arguments: JSON.stringify({ bot: 'Orca', objective: '只读核对现有竞品定价资料并输出要点，不修改文件', inspectOnly: true, firstLineChoices: ['资料齐全', '资料不足'] }),
                  },
                }
                yield { type: 'finish', reason: { kind: 'tool-calls' } }
                return
              }
              if (isLumi && hasToolRes) {
                yield { type: 'text-delta', index: 0, text: '已派发后台任务给 @Orca，完成后会自动通知收件箱。' }
                yield { type: 'finish', reason: { kind: 'stop' } }
                return
              }
              await new Promise(r => setTimeout(r, 30))
              yield { type: 'text-delta', index: 0, text: JSON.stringify({ evidence: 'A、B 计价单位不同', deliverable: '资料齐全\n竞品调研完成：A 方案按席位收费，B 方案按用量计费。' }) }
              yield { type: 'finish', reason: { kind: 'stop' } }
            },
          }
        }
        return undefined
      },
    } as never

    const asyncRuntime = new CeteRuntime(asyncCtx, store)
    try {
      const dmRes = await asyncRuntime.ask({ botIdOrName: botA.id, text: '帮我让 Orca 后台做个竞品调研' })
      assert.equal(dmRes.replies.length, 1)
      assert.equal(dmRes.replies[0]!.steps?.[0]?.name, 'cete_delegate_async')

      await waitUntil(() => {
        const tasks = asyncRuntime.tasks.listTasks({ ownerId: botB.id })
        return tasks.some(t => t.mode === 'async' && t.status === 'completed')
      })

      const tasks = asyncRuntime.tasks.listTasks({ ownerId: botB.id })
      assert.equal(tasks[0]!.status, 'completed')
      assert.equal(tasks[0]!.inspectOnly, true)
      assert.deepEqual(tasks[0]!.acceptance?.firstLineChoices, ['资料齐全', '资料不足'])
      assert.match(tasks[0]!.result ?? '', /^资料齐全\n竞品调研完成/)

      const inbox = asyncRuntime.tasks.inbox.list({ recipientId: 'user' })
      assert.equal(inbox.length, 1)
      assert.equal(inbox[0]!.read, false)
      assert.equal(inbox[0]!.kind, 'task_completed')
      assert.equal(inbox[0]!.fromBotName, 'Orca')

      // Completed background task deliverable is also posted back to originating conversation
      const lumiMsgs = store.getMessages(botA.id, { limit: 10 })
      assert.ok(lumiMsgs.some(m => m.senderName === 'Orca' && m.text.includes('竞品调研完成')))

      // Verify HTTP routes for /api/cete/tasks and /api/cete/inbox
      const routes = createCeteFetchRoutes(asyncRuntime)
      const tasksRoute = routes.find(r => r.path === '/api/cete/tasks')!
      const inboxRoute = routes.find(r => r.path === '/api/cete/inbox')!
      assert.ok(tasksRoute && inboxRoute)

      const tasksResp = await tasksRoute.fetch(new Request('http://local/api/cete/tasks'))
      const tasksJson = await tasksResp.json() as { ok: boolean; tasks: Array<{ id: string; status: string }> }
      assert.equal(tasksJson.ok, true)
      assert.ok(tasksJson.tasks.length >= 1)

      const inboxResp = await inboxRoute.fetch(new Request('http://local/api/cete/inbox'))
      const inboxJson = await inboxResp.json() as { ok: boolean; unreadCount: number; items: Array<{ id: string }> }
      assert.equal(inboxJson.ok, true)
      assert.equal(inboxJson.unreadCount, 1)

      const readResp = await inboxRoute.fetch(new Request('http://local/api/cete/inbox', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'read_all' }),
      }))
      const readJson = await readResp.json() as { ok: boolean; unreadCount: number }
      assert.equal(readJson.ok, true)
      assert.equal(readJson.unreadCount, 0)
    } finally {
      asyncRuntime.dispose()
    }

    // 3. Multi-hop Chat Bot collaboration: Moby (Chat) -> Lumi (Chat) -> Orca (Chat/Agent)
    const botMoby = store.saveBot({ name: 'Moby', kind: 'bot', mode: 'chat', description: '架构与产品', systemPrompt: 'You are Moby.' })
    const chainCtx = {
      get(key: string) {
        if (key === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'mock', model: 'm1' }) }
        if (key === 'llm') {
          return {
            listProviders: () => [{ id: 'mock', name: 'Mock' }],
            listModels: async () => [{ provider: 'mock', id: 'm1', name: 'M1' }],
            async *stream(opts: { system?: string; messages: Array<{ role: string }>; tools?: Array<{ name: string }> }) {
              const sys = opts.system || ''
              const hasToolRes = opts.messages.some(m => m.role === 'tool')
              if (sys.includes('You are Moby.') && !hasToolRes) {
                assert.ok(opts.tools?.some(t => t.name === 'cete_dm'), 'Moby must have cete_dm')
                yield {
                  type: 'block-end',
                  index: 0,
                  block: {
                    type: 'tool-call',
                    id: 'call-moby-lumi',
                    name: 'cete_dm',
                    arguments: JSON.stringify({ bot: 'Lumi', message: '帮我查一下今天广州天气' }),
                  },
                }
                yield { type: 'finish', reason: { kind: 'tool-calls' } }
                return
              }
              if (sys.includes('You are Lumi.') && !hasToolRes) {
                assert.ok(opts.tools?.some(t => t.name === 'cete_dm'), 'Consulted Chat bot Lumi must ALSO have cete_dm')
                yield {
                  type: 'block-end',
                  index: 0,
                  block: {
                    type: 'tool-call',
                    id: 'call-lumi-orca',
                    name: 'cete_dm',
                    arguments: JSON.stringify({ bot: 'Orca', message: '请联网查询今天广州天气' }),
                  },
                }
                yield { type: 'finish', reason: { kind: 'tool-calls' } }
                return
              }
              if (sys.includes('You are Orca.')) {
                // Depth 3: Orca is at MAX_DM_DEPTH, should not recurse further
                assert.ok(!opts.tools?.some(t => t.name === 'cete_dm'), 'Depth 3 target must not recurse further')
                yield { type: 'text-delta', index: 0, text: '广州今日多云转小雨，15~21℃。' }
                yield { type: 'finish', reason: { kind: 'stop' } }
                return
              }
              if (sys.includes('You are Lumi.') && hasToolRes) {
                yield { type: 'text-delta', index: 0, text: '我已请 @Orca 查好：广州今日多云转小雨，15~21℃。' }
                yield { type: 'finish', reason: { kind: 'stop' } }
                return
              }
              yield { type: 'text-delta', index: 0, text: '已通过 @Lumi 和 @Orca 帮你查到：广州今日多云转小雨，15~21℃。' }
              yield { type: 'finish', reason: { kind: 'stop' } }
            },
          }
        }
        return undefined
      },
    } as never

    const chainRuntime = new CeteRuntime(chainCtx, store)
    try {
      const chainRes = await chainRuntime.ask({ botIdOrName: botMoby.id, text: '帮我找 Lumi 看看今天广州天气' })
      assert.equal(chainRes.replies.length, 1)
      assert.match(chainRes.replies[0]!.text, /15~21℃/)
      const topStep = chainRes.replies[0]!.steps?.[0]
      assert.equal(topStep?.name, 'cete_dm')
      assert.equal(topStep?.dmTargetName, 'Lumi')
      assert.equal(topStep?.subSteps?.[0]?.name, 'cete_dm')
      assert.equal(topStep?.subSteps?.[0]?.dmTargetName, 'Orca')

      // Verify parent-child task tree persisted in SQLite
      const allChainTasks = chainRuntime.tasks.listTasks({ conversationId: botMoby.id })
      const parentTask = allChainTasks.find(t => t.ownerName === 'Lumi')
      const childTask = allChainTasks.find(t => t.ownerName === 'Orca')
      assert.ok(parentTask && childTask, 'both parent and child tasks must be persisted')
      assert.equal(childTask.parentTaskId, parentTask.id, 'child task must link to parentTaskId')
    } finally {
      chainRuntime.dispose()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Permission guidance separates web search from URL reading and respects denied tools', async t => {
  const dir = testTempDir(t, 'dsh-cete-tasks-test-')
  const store = new CeteStore(dir, { seedDefaults: false })
  const writer = store.saveBot({ name: 'Writer', kind: 'bot', mode: 'chat' })
  store.saveBot({ name: 'Reader', kind: 'bot', mode: 'agent', deniedTools: ['web_search'] })
  store.saveBot({ name: 'Researcher', kind: 'bot', mode: 'agent', deniedTools: ['web_fetch'] })
  let system = ''
  const runtime = new CeteRuntime({
    get(key: string) {
      if (key === 'tools') return { getAll: () => [{name:'web_fetch'}, {name:'web_search'}] }
      if (key === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'mock', model: 'm1' }) }
      if (key === 'llm') return {
        listProviders: () => [{id:'mock', name:'Mock'}],
        listModels: async () => [{provider:'mock', id:'m1', name:'M1'}],
        async *stream(opts: {system: string}) {
          system ||= opts.system
          yield {type:'text-delta', index:0, text:'ok'}
          yield {type:'finish', reason:{kind:'stop'}}
        },
      }
    },
  } as never, store)
  afterTest(t, () => runtime.dispose())
  await runtime.ask({botIdOrName: writer.id, text:'查一下最新天气'})
  assert.match(system, /@Reader .Agent · reading a given URL\)/)
  assert.match(system, /Verified search teammates: @Researcher\n|Verified search teammates: @Researcher$/)
  assert.match(system, /Wait for consent/)
})

test('Event-driven async tasks unblock dependencies, wake coordinator, preserve contextTrace, and respect room timeout > 300s', async (t) => {
  const dir = testTempDir(t, 'dsh-cete-tasks-test-')
  const store = new CeteStore(dir, { seedDefaults: false })
  const lead = store.saveBot({ name: 'RouteLead', kind: 'bot', mode: 'chat', description: 'Coordinator' })
  const dev = store.saveBot({ name: 'RouteDev', kind: 'bot', mode: 'chat', description: 'Developer', timeoutSec: 480 })
  const qa = store.saveBot({ name: 'RouteQA', kind: 'bot', mode: 'chat', description: 'QA Tester', timeoutSec: 480 })
  const room = store.saveBot({
    name: 'ProjectRoom',
    kind: 'room',
    timeoutSec: 480,
    memberIds: [lead.id, dev.id, qa.id],
  })

  const executionOrder: string[] = []
  const runtime = new CeteRuntime({
    get(key: string) {
      if (key === 'tools') return { getAll: () => [] }
      if (key === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'mock', model: 'm1' }) }
      if (key === 'llm') return {
        listProviders: () => [{ id: 'mock', name: 'Mock' }],
        listModels: async () => [{ provider: 'mock', id: 'm1', name: 'M1' }],
        async *stream(opts: { system: string }) {
          if (opts.system.includes('You are "RouteDev"')) {
            executionOrder.push('dev')
            await new Promise(r => setTimeout(r, 30))
            yield { type: 'text-delta', index: 0, text: 'Dev delivered server.js (90/90 tests pass).' }
          } else if (opts.system.includes('You are "RouteQA"')) {
            executionOrder.push('qa')
            await new Promise(r => setTimeout(r, 20))
            yield { type: 'text-delta', index: 0, text: 'QA verified browser & HTTP (17/17 pass).' }
          } else if (opts.system.includes('You are "RouteLead"')) {
            executionOrder.push('lead')
            yield { type: 'text-delta', index: 0, text: 'Release approved by RouteLead.' }
          } else {
            yield { type: 'text-delta', index: 0, text: 'ok' }
          }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }
    },
  } as never, store)
  afterTest(t, () => runtime.dispose())

  // Add a room memory so we verify background tasks backfill contextTrace onto room messages
  runtime.memory.create({
    scope: 'room',
    scopeId: room.id,
    type: 'constraint',
    content: 'Must verify earliest arrival and zero-route UI state.',
    pinned: true,
    status: 'active',
  })

  // Dispatch Dev -> QA (dependsOn Dev, auto-wakes RouteLead when chain settles)
  const devTask = runtime.dispatchAsyncTask({
    ownerIdOrName: dev.id,
    objective: 'Implement route planner',
    requesterId: lead.id,
    requesterName: lead.name,
    conversationId: room.id,
    conversationName: room.name,
  })
  assert.equal(devTask.timeoutSec, 480, 'Background task must inherit 480s timeout instead of 300s cap')

  const qaTask = runtime.dispatchAsyncTask({
    ownerIdOrName: qa.id,
    objective: 'Verify route planner in browser',
    requesterId: lead.id,
    requesterName: lead.name,
    conversationId: room.id,
    conversationName: room.name,
    dependsOnTaskIds: [devTask.id],
    notifyBotId: lead.id,
    notifyBotName: lead.name,
  })
  assert.equal(qaTask.status, 'waiting', 'Dependent task should start in waiting status')
  assert.deepEqual(qaTask.dependsOnTaskIds, [devTask.id])

  // Wait for Dev -> QA -> Lead auto-wakeup chain to complete
  const deadline = Date.now() + 20_000
  while (Date.now() < deadline) {
    const allTasks = runtime.tasks.listTasks({ conversationId: room.id, limit: 10 })
    const leadWake = allTasks.find(task => task.ownerId === lead.id && task.status === 'completed')
    if (leadWake) break
    await new Promise(r => setTimeout(r, 25))
  }

  assert.deepEqual(executionOrder, ['dev', 'qa', 'lead'])
  const devDone = runtime.tasks.getTask(devTask.id)!
  const qaDone = runtime.tasks.getTask(qaTask.id)!
  assert.equal(devDone.status, 'completed')
  assert.equal(devDone.terminationReason, 'completed')
  assert.equal(qaDone.status, 'completed')

  // Verify room messages include contextTrace from background tasks
  const msgs = store.getMessages(room.id)
  const devMsg = msgs.find(m => m.senderId === dev.id)
  assert.ok(devMsg, 'Dev background message should be posted to room')
  assert.ok(devMsg.contextTrace && devMsg.contextTrace.loadedMemories.length > 0, 'Background message must retain contextTrace')
  const leadMsg = msgs.find(m => m.senderId === lead.id)
  assert.ok(leadMsg?.text.includes('Release approved by RouteLead'), 'Coordinator should be auto-woken to synthesize')
})

test('The tool list follows what the host offers and shows what one agent may not use', t => {
  const store = new CeteStore(testTempDir(t, 'cete-tools-'), { seedDefaults: false })
  const reviewer = store.saveBot({ name: 'Reviewer', kind: 'bot', mode: 'agent', deniedTools: ['write', 'bash'] })
  const names = ['read', 'write', 'bash', 'web_fetch']
  const tools = { getAll: () => names.map(name => ({ name, description: name })) }
  const runtime = new CeteRuntime({ get: (key: string) => key === 'tools' ? tools : undefined } as never, store)
  afterTest(t, () => runtime.dispose())

  assert.deepEqual(runtime.listTools().map(tool => tool.name).sort(), [...names].sort())
  assert.deepEqual(runtime.listTools(reviewer.id).filter(tool => tool.denied).map(tool => tool.name).sort(), ['bash', 'write'])
})

test('Async task chain hardening: failed dep guard, cancel cascade, handoff dedup, restart reconciliation, and full stage summary', async (t) => {
  const dir = testTempDir(t, 'dsh-cete-tasks-test-')
  const store = new CeteStore(dir, { seedDefaults: false })
  const lead = store.saveBot({ name: 'Lead', kind: 'bot', mode: 'chat' })
  const rd = store.saveBot({ name: 'RD', kind: 'bot', mode: 'chat' })
  const qa = store.saveBot({ name: 'QA', kind: 'bot', mode: 'chat' })
  const room = store.saveBot({
    name: 'DeliveryRoom',
    kind: 'room',
    memberIds: [lead.id, rd.id, qa.id],
  })

  let qaRuns = 0
  let leadPromptReceived = ''
  let releaseSlowRd!: () => void
  const slowRdGate = new Promise<void>(resolve => { releaseSlowRd = resolve })

  const runtime = new CeteRuntime({
    get(key: string) {
      if (key === 'tools') return { getAll: () => [] }
      if (key === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'mock', model: 'm1' }) }
      if (key === 'llm') return {
        listProviders: () => [{ id: 'mock', name: 'Mock' }],
        listModels: async () => [{ provider: 'mock', id: 'm1', name: 'M1' }],
        async *stream(opts: { system: string; messages: Array<{ content: string | Array<{ type?: string; text?: string }> }>; signal?: AbortSignal }) {
          const rawContent = opts.messages.at(-1)?.content
          const userMsg = typeof rawContent === 'string'
            ? rawContent
            : Array.isArray(rawContent)
              ? rawContent.map(c => c.text ?? '').join('\n')
              : ''
          if (userMsg.includes('FAIL_NOW')) {
            throw new Error('simulated RD failure')
          }
          if (userMsg.includes('SLOW_RD')) {
            await Promise.race([
              slowRdGate,
              new Promise<void>((_, reject) => opts.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })),
            ])
            yield { type: 'text-delta', index: 0, text: 'slow done' }
          } else if (opts.system.includes('You are "RD"') && userMsg.includes('DEDUP_TEST')) {
            // RD also invokes cete_handoff to QA while QA is already waiting on RD!
            yield {
              type: 'block-end',
              index: 0,
              block: { type: 'tool-call', id: 'tc-h1', name: 'cete_handoff', arguments: JSON.stringify({ bot: 'QA', reason: 'Please verify feature X' }) },
            }
            yield { type: 'finish', reason: { kind: 'tool-calls' } }
            return
          } else if (opts.system.includes('You are "RD"')) {
            yield { type: 'text-delta', index: 0, text: 'RD finished cleanly.' }
          } else if (opts.system.includes('You are "QA"')) {
            qaRuns += 1
            yield { type: 'text-delta', index: 0, text: `QA run #${qaRuns} passed.` }
          } else if (opts.system.includes('You are "Lead"')) {
            leadPromptReceived = userMsg
            yield { type: 'text-delta', index: 0, text: 'Lead synthesized.' }
          } else {
            yield { type: 'text-delta', index: 0, text: 'ok' }
          }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }
    },
  } as never, store)
  afterTest(t, () => runtime.dispose())

  // 1. Failed upstream blocks dispatching a dependent QA task
  const failedRd = runtime.dispatchAsyncTask({
    ownerIdOrName: rd.id,
    objective: 'FAIL_NOW build app',
    conversationId: room.id,
  })
  const d1 = Date.now() + 20_000
  while (Date.now() < d1 && runtime.tasks.getTask(failedRd.id)?.status !== 'failed') {
    await new Promise(r => setTimeout(r, 15))
  }
  assert.equal(runtime.tasks.getTask(failedRd.id)?.status, 'failed')
  assert.throws(
    () => runtime.dispatchAsyncTask({
      ownerIdOrName: qa.id,
      objective: 'Test failed build',
      conversationId: room.id,
      dependsOnTaskIds: [failedRd.id],
    }),
    /前置依赖任务不可用或已失败/,
  )

  // 2. Cancelling a running upstream cascades to fail its waiting dependent QA task
  const slowRd = runtime.dispatchAsyncTask({
    ownerIdOrName: rd.id,
    objective: 'SLOW_RD build app',
    conversationId: room.id,
  })
  const waitingQa = runtime.dispatchAsyncTask({
    ownerIdOrName: qa.id,
    objective: 'Wait for slow RD',
    conversationId: room.id,
    dependsOnTaskIds: [slowRd.id],
  })
  assert.equal(waitingQa.status, 'waiting')
  runtime.cancelAsyncTask(slowRd.id)
  releaseSlowRd()
  assert.equal(runtime.tasks.getTask(slowRd.id)?.status, 'cancelled')
  assert.equal(runtime.tasks.getTask(waitingQa.id)?.status, 'failed')
  assert.match(runtime.tasks.getTask(waitingQa.id)?.error ?? '', /前置依赖任务未完成/)

  // 3. Dedup: pre-scheduled dependent QA + RD calling cete_handoff(QA) runs QA ONCE, and wakes Lead with full stage table
  const rdDedup = runtime.dispatchAsyncTask({
    ownerIdOrName: rd.id,
    objective: 'DEDUP_TEST implement feature X',
    requesterId: lead.id,
    requesterName: lead.name,
    conversationId: room.id,
  })
  const qaDedup = runtime.dispatchAsyncTask({
    ownerIdOrName: qa.id,
    objective: 'Verify feature X',
    requesterId: lead.id,
    requesterName: lead.name,
    conversationId: room.id,
    dependsOnTaskIds: [rdDedup.id],
    notifyBotId: lead.id,
    notifyBotName: lead.name,
  })
  const d3 = Date.now() + 20_000
  while (Date.now() < d3) {
    const all = runtime.tasks.listTasks({ conversationId: room.id, limit: 20 })
    if (all.some(x => x.ownerId === lead.id && x.status === 'completed')) break
    await new Promise(r => setTimeout(r, 20))
  }
  assert.equal(qaRuns, 1, 'QA must execute exactly once even when both dependsOn and cete_handoff target QA')
  assert.match(runtime.tasks.getTask(qaDedup.id)!.objective, /Please verify feature X/)
  assert.equal(runtime.tasks.getTask(qaDedup.id)?.status, 'completed')
  assert.match(leadPromptReceived, /\[Delivery stages/, 'Coordinator wakeup must include full stage table')
  assert.match(leadPromptReceived, /@RD/, 'Stage table must include RD stage')
  assert.match(leadPromptReceived, /@QA/, 'Stage table must include QA stage')

  // 4. Restart reconciliation: stale running upstream + waiting downstream are reconciled on new CeteRuntime startup
  const staleUpstream = runtime.tasks.createTask({
    conversationId: room.id,
    requesterId: lead.id,
    requesterName: lead.name,
    ownerId: rd.id,
    ownerName: rd.name,
    objective: 'Stale running task before restart',
    mode: 'async',
  })
  runtime.tasks.markRunning(staleUpstream.id)
  const staleDownstream = runtime.tasks.createTask({
    conversationId: room.id,
    requesterId: lead.id,
    requesterName: lead.name,
    ownerId: qa.id,
    ownerName: qa.name,
    objective: 'Waiting downstream before restart',
    mode: 'async',
    dependsOnTaskIds: [staleUpstream.id],
  })
  assert.equal(staleDownstream.status, 'waiting')

  const restarted = new CeteRuntime({ get: () => undefined } as never, store)
  afterTest(t, () => restarted.dispose())
  assert.equal(restarted.tasks.getTask(staleUpstream.id)?.status, 'failed')
  assert.equal(restarted.tasks.getTask(staleDownstream.id)?.status, 'failed')
  assert.match(restarted.tasks.getTask(staleDownstream.id)?.error ?? '', /前置依赖任务已中断/)
})

test('Direct room @RD asyncDispatch returns immediately, exposes liveProgress, and @RD follow-up steers running task', async (t) => {
  const dir = testTempDir(t, 'dsh-cete-tasks-test-')
  const store = new CeteStore(dir, { seedDefaults: false })
  const lead = store.saveBot({ name: 'Lead', kind: 'bot', mode: 'chat' })
  const rd = store.saveBot({ name: 'RD', kind: 'bot', mode: 'chat' })
  const room = store.saveBot({
    name: 'AsyncRoom',
    kind: 'room',
    memberIds: [lead.id, rd.id],
  })

  let finishRd!: () => void
  const rdGate = new Promise<void>(resolve => { finishRd = resolve })

  const runtime = new CeteRuntime({
    get(key: string) {
      if (key === 'tools') return { getAll: () => [] }
      if (key === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'mock', model: 'm1' }) }
      if (key === 'llm') return {
        listProviders: () => [{ id: 'mock', name: 'Mock' }],
        listModels: async () => [{ provider: 'mock', id: 'm1', name: 'M1' }],
        async *stream(opts: { system: string }) {
          if (opts.system.includes('You are "RD"')) {
            yield { type: 'text-delta', index: 0, text: 'Working on implementation...' }
            await rdGate
            yield { type: 'text-delta', index: 0, text: ' All done!' }
          } else {
            yield { type: 'text-delta', index: 0, text: 'Lead reviewed.' }
          }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }
    },
  } as never, store)
  afterTest(t, () => runtime.dispose())

  // Direct room @RD asyncDispatch returns immediately without waiting for RD to finish
  const dispatchRes = await runtime.ask({
    botIdOrName: room.id,
    text: '@RD implement route planner',
    asyncDispatch: true,
  })
  assert.match(dispatchRes.replies[0]?.text ?? '', /Background tasks/)

  // Wait briefly for RD stream to emit first delta
  await new Promise(r => setTimeout(r, 30))
  const activeWithLive = runtime.attachLiveProgress(runtime.tasks.listTasks({ conversationId: room.id, status: 'active' }))
  assert.equal(activeWithLive.length, 1)
  assert.equal(activeWithLive[0]!.ownerId, rd.id)
  assert.deepEqual(dispatchRes.replies[0]?.crew, { mode: 'parallel', taskIds: [activeWithLive[0]!.id] })
  assert.ok(activeWithLive[0]!.liveProgress, 'Running background task should expose liveProgress')
  assert.match(activeWithLive[0]!.liveProgress!.previewText ?? '', /Working on implementation/)

  // Sending @RD follow-up while RD is still running steers the active task immediately instead of blocking
  const steerRes = await runtime.ask({
    botIdOrName: room.id,
    text: `@RD /steer ${activeWithLive[0]!.id} also support lead=2`,
  })
  assert.match(steerRes.replies[0]?.text ?? '', /Guidance queued/)

  finishRd()
  const deadline = Date.now() + 20_000
  while (Date.now() < deadline && runtime.tasks.getTask(activeWithLive[0]!.id)?.status !== 'completed') {
    await new Promise(r => setTimeout(r, 20))
  }
  assert.equal(runtime.tasks.getTask(activeWithLive[0]!.id)?.status, 'completed')
})

test('P1 fixes: Chat steering is actually consumed by model, independent chains isolate wakeup/summary, cross-host lease protects live tasks, hop/chain guards enforce limits, and @mention distinguishes progress/stop', async (t) => {
  const dir = testTempDir(t, 'dsh-cete-tasks-test-')
  const store = new CeteStore(dir, { seedDefaults: false })
  const qaLead = store.saveBot({ name: 'QALead', kind: 'bot', mode: 'chat' })
  const pmLead = store.saveBot({ name: 'PMLead', kind: 'bot', mode: 'chat' })
  const rd = store.saveBot({ name: 'RD', kind: 'bot', mode: 'chat' })
  const designer = store.saveBot({ name: 'Designer', kind: 'bot', mode: 'chat' })
  const room = store.saveBot({
    name: 'MultiProjectRoom',
    kind: 'room',
    memberIds: [qaLead.id, pmLead.id, rd.id, designer.id],
  })

  const rdSeenPrompts: string[] = []
  let qaWakePrompt = ''
  let releaseRd!: () => void
  const rdGate = new Promise<void>(resolve => { releaseRd = resolve })
  let releaseDesigner!: () => void
  const designerGate = new Promise<void>(resolve => { releaseDesigner = resolve })

  const runtime1 = new CeteRuntime({
    get(key: string) {
      if (key === 'tools') return { getAll: () => [] }
      if (key === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'mock', model: 'm1' }) }
      if (key === 'llm') return {
        listProviders: () => [{ id: 'mock', name: 'Mock' }],
        listModels: async () => [{ provider: 'mock', id: 'm1', name: 'M1' }],
        async *stream(opts: { system: string; messages: Array<{ content: string | Array<{ type?: string; text?: string }> }>; signal?: AbortSignal }) {
          const rawContent = opts.messages.at(-1)?.content
          const userMsg = typeof rawContent === 'string'
            ? rawContent
            : Array.isArray(rawContent)
              ? rawContent.map(c => c.text ?? '').join('\n')
              : ''
          if (opts.system.includes('You are "RD"')) {
            rdSeenPrompts.push(userMsg)
            if (rdSeenPrompts.length === 1) {
              yield { type: 'text-delta', index: 0, text: 'Initial login draft' }
              await rdGate
            } else {
              yield { type: 'text-delta', index: 0, text: `Updated login with: ${userMsg.includes('lead=2') ? 'lead=2' : 'none'}` }
            }
          } else if (opts.system.includes('You are "Designer"')) {
            yield { type: 'text-delta', index: 0, text: 'Designing homepage...' }
            await Promise.race([
              designerGate,
              new Promise<void>((_, reject) => opts.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })),
            ])
            yield { type: 'text-delta', index: 0, text: ' Homepage done.' }
          } else if (opts.system.includes('You are "QALead"')) {
            qaWakePrompt = userMsg
            yield { type: 'text-delta', index: 0, text: 'QALead accepted login chain.' }
          } else {
            yield { type: 'text-delta', index: 0, text: 'ok' }
          }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }
    },
  } as never, store)
  afterTest(t, () => runtime1.dispose())

  // Chain A (Login -> QALead) and Chain B (Homepage -> PMLead) running concurrently in the SAME room
  const loginTask = runtime1.dispatchAsyncTask({
    ownerIdOrName: rd.id,
    objective: 'Build login API',
    conversationId: room.id,
    notifyBotId: qaLead.id,
    notifyBotName: qaLead.name,
  })
  const homepageTask = runtime1.dispatchAsyncTask({
    ownerIdOrName: designer.id,
    objective: 'Design homepage banner',
    conversationId: room.id,
    notifyBotId: pmLead.id,
    notifyBotName: pmLead.name,
  })
  assert.ok(loginTask.chainId && homepageTask.chainId)
  assert.notEqual(loginTask.chainId, homepageTask.chainId, 'Independent root tasks must have distinct chainIds')

  await new Promise(r => setTimeout(r, 30))

  // P1 #3: Cross-host lease safety — second Runtime sharing dataDir must NOT kill runtime1's active tasks!
  const runtime2 = new CeteRuntime({ get: () => undefined } as never, store)
  afterTest(t, () => runtime2.dispose())
  assert.equal(runtime1.tasks.getTask(loginTask.id)?.status, 'running', 'Second host must not kill live leased login task')
  assert.equal(runtime1.tasks.getTask(homepageTask.id)?.status, 'running', 'Second host must not kill live leased homepage task')

  // Only an explicit command can query live progress without a model turn.
  const progRes = await runtime1.ask({ botIdOrName: room.id, text: '@RD /status' })
  assert.match(progRes.replies[0]?.text ?? '', /Live progress/)
  assert.equal(runtime1.tasks.getTask(loginTask.id)?.status, 'running')

  // P1 #1: Steering a Chat-mode task MUST be delivered to the model in a follow-up turn
  const steerRes = await runtime1.ask({ botIdOrName: room.id, text: `@RD /steer ${loginTask.id} 和 @Designer 对齐，支持一下 lead=2` })
  assert.match(steerRes.replies[0]?.text ?? '', /Guidance queued/)

  // Release RD while Designer (Chain B) is STILL running!
  releaseRd()
  const deadline = Date.now() + 20_000
  while (Date.now() < deadline && !qaWakePrompt) {
    await new Promise(r => setTimeout(r, 20))
  }

  // Verify P1 #1: RD actually received 'lead=2' in a model prompt and included it in final result
  assert.ok(rdSeenPrompts.some(p => p.includes('和 @Designer 对齐，支持一下 lead=2') && !p.includes('/steer')))
  assert.match(runtime1.tasks.getTask(loginTask.id)?.result ?? '', /lead=2/)

  // Verify P1 #2: QALead woke up for Chain A even though Chain B (Designer) is STILL running, and summary excludes Designer!
  assert.equal(runtime1.tasks.getTask(homepageTask.id)?.status, 'running')
  assert.ok(qaWakePrompt.includes(loginTask.chainId!), 'Wakeup summary must include Chain A chainId')
  assert.ok(!qaWakePrompt.includes('Design homepage banner'), 'Chain A wakeup summary must not mix in unrelated Chain B')

  // Explicit cancellation is distinct from a reversible pause.
  const stopRes = await runtime1.ask({ botIdOrName: room.id, text: '@Designer /cancel' })
  assert.match(stopRes.replies[0]?.text ?? '', /Task cancelled/)
  releaseDesigner()
  assert.equal(runtime1.tasks.getTask(homepageTask.id)?.status, 'cancelled')

  // P1 #4: Unified hopCount guard blocks infinite delegation even when called directly
  assert.throws(
    () => runtime1.dispatchAsyncTask({
      ownerIdOrName: rd.id,
      objective: 'Runaway delegation',
      conversationId: room.id,
      hopCount: 13,
    }),
    /最大自动接力深度上限/,
  )
})

function controlledTeam(t: import('node:test').TestContext, partialOutput?: string) {
  const dir = testTempDir(t, 'dsh-cete-tasks-test-')
  const store = new CeteStore(dir, { seedDefaults: false })
  const member = (name: string) => store.saveBot({ name, kind: 'bot', mode: 'chat' })
  const lead = member('Lead')
  const dev = member('Developer')
  const qa = member('QA')
  const room = store.saveBot({ name: 'Controls', kind: 'room', memberIds: [lead.id, dev.id, qa.id] })
  const turns: Array<{ name: string; prompt: string; release: () => void; signal?: AbortSignal }> = []
  const ctx = {
    get(key: string) {
      if (key === 'tools') return { getAll: () => [] }
      if (key === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'mock', model: 'm1' }) }
      if (key === 'llm') return {
        listProviders: () => [{ id: 'mock', name: 'Mock' }],
        listModels: async () => [{ provider: 'mock', id: 'm1', name: 'M1' }],
        async *stream(opts: { system: string; messages: unknown[]; signal?: AbortSignal }) {
          const name = [lead, dev, qa].find(bot => opts.system.includes(`You are "${bot.name}"`))?.name ?? 'unknown'
          const gate = Promise.withResolvers<void>()
          const prompt = JSON.stringify(opts.messages)
          turns.push({ name, prompt, release: gate.resolve, signal: opts.signal })
          if (partialOutput && turns.length === 1) yield { type: 'text-delta', index: 0, text: partialOutput }
          // Deliberately ignore abort to exercise stale results from an old runner.
          await gate.promise
          yield { type: 'text-delta', index: 0, text: prompt.includes('extra-check') ? 'extra-check done' : name + ' done' }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }
    },
  }
  const host = new CeteRuntime(ctx as never, store)
  const other = new CeteRuntime(ctx as never, new CeteStore(dir, { seedDefaults: false }))
  afterTest(t, () => {
    host.dispose()
    other.dispose()
    for (const turn of turns) turn.release()
  })
  const dispatch = (objective: string) => host.dispatchAsyncTask({ ownerIdOrName: dev.id, conversationId: room.id, objective })
  const ask = (text: string) => host.ask({ botIdOrName: room.id, text })
  return { host, other, store, room, turns, dispatch, ask, lead, dev, qa, ctx }
}

test('native agent receives the public handoff objective on first attempt and retry', async t => {
  const { host, store, ctx, lead, dev } = controlledTeam(t)
  store.saveBot({ ...dev, mode: 'agent' })
  const room = store.saveBot({ name: 'Handoff', kind: 'room', memberIds: [lead.id, dev.id] })
  const original = ctx.get.bind(ctx)
  const prompts: string[] = []
  const agents = {
    async create() {
      return {
        agent: {
          ctx: {},
          followup(message: unknown) { prompts.push(JSON.stringify(message)) },
          async whenIdle() { if (prompts.length === 1) throw new Error('First attempt failed') },
        },
        dispose() {},
      }
    },
  }
  const llm = {
    ...original('llm'),
    async *stream(input: { messages: Array<{ role: string }> }) {
      if (!input.messages.some(m => m.role === 'tool')) {
        yield { type: 'block-end', index: 0, block: {
          type: 'tool-call', id: 'handoff', name: 'cete_handoff',
          arguments: JSON.stringify({ bot: dev.name, reason: 'Implement login only' }),
        } }
        yield { type: 'finish', reason: { kind: 'tool-calls' } }
        return
      }
      yield { type: 'text-delta', index: 0, text: 'Over to Developer' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  Object.assign(ctx, { get: (key: string) => key === 'agents' ? agents : key === 'llm' ? llm : original(key) })
  const first = await host.ask({ botIdOrName: room.id, text: '@Lead Build a site' })
  const failed = first.replies.at(-1)!
  assert.equal(failed.status, 'error')
  const retry = await host.ask({ botIdOrName: room.id, resumeFromMessageId: failed.id })
  assert.equal(retry.replies[0]?.status, 'done')
  assert.equal(prompts.length, 2)
  for (const prompt of prompts) {
    assert.match(prompt, /Implement login only/)
    assert.match(prompt, /Build a site/)
  }
})

test('Remote steering reaches the model and remote cancellation fences late output', async t => {
  const { host, other, turns, dispatch, store, room } = controlledTeam(t)
  const first = dispatch('api')
  await waitUntil(() => turns.length === 1)
  assert.equal(other.steerAsyncTask(first.id, 'extra-check').delivered, 'queued')
  turns[0]!.release()
  await waitUntil(() => turns.length === 2)
  assert.match(turns[1]!.prompt, /extra-check/)
  turns[1]!.release()
  await waitUntil(() => host.tasks.getTask(first.id)?.status === 'completed')
  assert.equal(host.tasks.getTask(first.id)?.result, 'extra-check done')

  const second = dispatch('cancel this')
  await waitUntil(() => turns.length === 3)
  other.cancelAsyncTask(second.id)
  turns[2]!.release()
  await waitUntil(() => !host.getTaskLiveProgress(second.id))
  assert.equal(host.tasks.getTask(second.id)?.status, 'cancelled')
  assert.ok(!store.getMessages(room.id).some(m => m.text.includes(second.id)))
  assert.ok(!host.tasks.inbox.list().some(m => m.taskId === second.id && m.kind === 'task_completed'))
})

test('Ambiguous commands require an ID, pause retains dependencies and resume rejects old output', async t => {
  const { host, other, turns, dispatch, ask, room, qa } = controlledTeam(t)
  const a = dispatch('first')
  const b = dispatch('second')
  await waitUntil(() => turns.length === 2)
  const choice = await ask('@Developer /cancel')
  assert.ok([a, b].every(task => choice.replies[0]!.text.includes(task.id) && host.tasks.getTask(task.id)?.status === 'running'))
  await ask(`@Developer /pause ${a.id}`)
  assert.equal(host.tasks.getTask(a.id)?.status, 'paused')
  const dep = host.dispatchAsyncTask({ ownerIdOrName: qa.id, conversationId: room.id, objective: 'verify', dependsOnTaskIds: [a.id] })
  assert.equal(dep.status, 'waiting')
  other.steerAsyncTask(a.id, 'extra-check')
  await ask(`@Developer /resume ${a.id}`)
  await waitUntil(() => turns.length === 3)
  assert.match(turns[2]!.prompt, /extra-check/)
  turns[0]!.release()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(host.tasks.getTask(a.id)?.status, 'running')
  assert.equal(host.tasks.getTask(dep.id)?.status, 'waiting')
  assert.ok(host.getTaskLiveProgress(a.id))
  turns[2]!.release()
  await waitUntil(() => turns.length === 4)
  assert.equal(turns[3]!.name, 'QA')
  turns[3]!.release()
  turns[1]!.release()
  await waitUntil(() => host.tasks.countActiveTasks() === 0)
  assert.equal(host.tasks.getTask(a.id)?.result, 'extra-check done')
})

for (const notifyFirst of [true, false]) test('The lead hears both results once regardless of which branch finishes last: ' + notifyFirst, async t => {
  const { host, turns, room, lead, dev, qa } = controlledTeam(t)
  const common = { conversationId: room.id, chainId: 'delivery', requesterId: lead.id }
  const a = host.dispatchAsyncTask({ ...common, ownerIdOrName: dev.id, objective: 'build', notifyBotId: lead.id })
  const b = host.dispatchAsyncTask({ ...common, ownerIdOrName: qa.id, objective: 'check' })
  await waitUntil(() => turns.length === 2)
  const first = notifyFirst ? a : b
  turns.find(turn => turn.name === first.ownerName)!.release()
  await waitUntil(() => host.tasks.getTask(first.id)?.status === 'completed')
  assert.equal(turns.length, 2)
  turns.find(turn => turn.name !== first.ownerName)!.release()
  await waitUntil(() => host.tasks.listTasks({ status: 'completed' }).length === 2)
  const [summary] = host.tasks.listTasks({ ownerId: lead.id })
  assert.ok(summary)
  assert.deepEqual(summary.dependsOnTaskIds?.sort(), [a.id, b.id].sort())
  await waitUntil(() => turns.length === 3)
  assert.match(turns[2]!.prompt, /Developer done/)
  assert.match(turns[2]!.prompt, /QA done/)
  turns[2]!.release()
  await waitUntil(() => host.tasks.countActiveTasks() === 0)
  assert.equal(host.tasks.listTasks({ ownerId: lead.id }).length, 1)
})

test('Nested assignments report to the worker before the team lead', async t => {
  const { host, turns, room, lead, dev, qa } = controlledTeam(t)
  const outer = host.dispatchAsyncTask({ conversationId: room.id, ownerIdOrName: dev.id, objective: 'build', notifyBotId: lead.id })
  host.dispatchAsyncTask({ conversationId: room.id, ownerIdOrName: qa.id, objective: 'verify',
    parentTaskId: outer.id, hopCount: 1, notifyBotId: dev.id })
  await waitUntil(() => turns.length === 2)
  for (const turn of turns) turn.release()
  await waitUntil(() => turns.length === 3)
  assert.equal(turns[2]!.name, dev.name)
  turns[2]!.release()
  await waitUntil(() => host.tasks.listTasks({ status: 'completed' }).length === 3)
  assert.equal(host.tasks.listTasks({ ownerId: lead.id }).length, 1)
  await waitUntil(() => turns.length === 4)
  assert.equal(turns[3]!.name, lead.name)
  turns[3]!.release()
  await waitUntil(() => host.tasks.countActiveTasks() === 0)
  assert.equal(turns.length, 4)
})

test('Parallel assignments deliver both results without waking an unassigned member', async t => {
  const { host, turns, room, lead } = controlledTeam(t)
  await host.ask({ botIdOrName: room.id, text: '@Developer @QA 联合交付', asyncDispatch: true })
  await waitUntil(() => turns.length === 2)
  const tasks = host.tasks.listTasks({ conversationId: room.id })
  assert.equal(tasks.length, 2)
  assert.ok(tasks[0]!.chainId && tasks[0]!.chainId === tasks[1]!.chainId)
  turns[0]!.release()
  await waitUntil(() => host.tasks.listTasks({ status: 'completed' }).length === 1)
  assert.equal(host.tasks.listTasks({ ownerId: lead.id }).length, 0)
  turns[1]!.release()
  await waitUntil(() => host.tasks.countActiveTasks() === 0)
  assert.equal(turns.length, 2)
  assert.equal(host.tasks.listTasks({ ownerId: lead.id }).length, 0)
})

test('The owning host aborts an outstanding request after another host cancels it', async t => {
  const { other, turns, dispatch } = controlledTeam(t)
  const task = dispatch('long running')
  await waitUntil(() => turns.length === 1)
  other.cancelAsyncTask(task.id)
  await waitUntil(() => turns[0]!.signal?.aborted === true)
  turns[0]!.release()
  assert.equal(other.tasks.getTask(task.id)?.status, 'cancelled')
})

test('a finished upstream task remains available until its dependents settle', async t => {
  const dir = testTempDir(t, 'dsh-cete-tasks-test-')
  const store = new CeteStore(dir, { seedDefaults: false })
  const runtime = new CeteRuntime({ get: () => undefined } as never, store)
  afterTest(t, () => runtime.dispose())
  const bot = store.saveBot({ name: 'Task owner', kind: 'bot', mode: 'chat' })
  const base = {
    conversationId: bot.id, conversationName: bot.name, requesterId: 'user',
    requesterName: 'User', ownerId: bot.id, ownerName: bot.name, objective: 'Review the result',
    mode: 'async' as const,
  }
  const upstream = runtime.tasks.createTask(base)
  runtime.tasks.markCompleted(upstream.id, 'Available result')
  const downstream = runtime.tasks.createTask({ ...base, dependsOnTaskIds: [upstream.id] })
  const route = createCeteFetchRoutes(runtime).find(item => item.path === '/api/cete/tasks')!
  const remove = () => route.fetch(new Request('http://localhost/api/cete/tasks', {
    method: 'POST',
    body: JSON.stringify({ action: 'delete', taskId: upstream.id }),
  }))
  assert.equal((await remove()).status, 409)
  assert.equal(runtime.tasks.evaluateDependencies(downstream).ready, true)
  runtime.tasks.markCompleted(downstream.id, 'Consumed the result')
  assert.equal((await (await remove()).json()).deleted, true)
  assert.throws(() => runtime.tasks.createTask({ ...base, dependsOnTaskIds: [upstream.id] }), {
    code: 'CETE_INVALID_ARGS',
  })
})

test('Task dependencies, parent links, owners and reviewers cannot cross room boundaries', async t => {
  const { host, store, dispatch, turns, lead, dev, qa } = controlledTeam(t)
  const foreign = dispatch('private')
  await waitUntil(() => turns.length === 1)
  turns[0]!.release()
  await waitUntil(() => host.tasks.getTask(foreign.id)?.status === 'completed')
  const room = store.saveBot({ name: 'Other', kind: 'room', memberIds: [lead.id, qa.id] })
  const input = { ownerIdOrName: qa.id, conversationId: room.id, objective: 'review' }
  for (const override of [
    { dependsOnTaskIds: [foreign.id] }, { parentTaskId: foreign.id },
    { ownerIdOrName: dev.id }, { notifyBotId: dev.id },
  ]) assert.throws(() => host.dispatchAsyncTask({ ...input, ...override }), /会话|成员/)
  assert.equal(host.tasks.listTasks({ conversationId: room.id }).length, 0)
  const local = host.dispatchAsyncTask({ ...input, chainId: foreign.chainId, notifyBotId: lead.id })
  await waitUntil(() => turns.length === 2)
  turns[1]!.release()
  await waitUntil(() => turns.length === 3)
  assert.ok(turns[2]!.prompt.includes(local.id))
  assert.ok(!turns[2]!.prompt.includes(foreign.id))
  turns[2]!.release()
  await waitUntil(() => host.tasks.countActiveTasks() === 0)
})

test('Batched dependencies preserve order, scope and fresh state across hosts', t => {
  const { host, other, room, dev } = controlledTeam(t)
  const create = (chainId: string, conversationId = room.id) => host.tasks.createTask({
    conversationId, chainId, requesterId: 'user', requesterName: 'User',
    ownerId: dev.id, ownerName: dev.name, objective: '  source\n'.repeat(12000),
  }).id
  const first = create('one')
  const second = create('two')
  const foreign = create('private', dev.id)
  const check = (...dependsOnTaskIds: string[]) => host.tasks.evaluateDependencies({ conversationId: room.id, dependsOnTaskIds })
  assert.equal(check(second, first).chainId, 'two')
  assert.equal(check(second, first).ready, false)
  other.tasks.markCompleted(second, '📦'.repeat(100000))
  other.tasks.markCompleted(first, 'complete')
  assert.equal(check(second, first).ready, true)
  const broken = create('three')
  const cancelled = create('four')
  other.tasks.markFailed(broken, 'bad input')
  other.tasks.markFailed(foreign, 'private failure')
  other.tasks.markCancelled(cancelled)
  const result = check(cancelled, second, foreign, broken, 'missing')
  assert.equal(result.ready, false)
  assert.deepEqual(result.missingDepIds, [foreign, 'missing'])
  assert.deepEqual(result.failedDeps, [other.tasks.getTask(cancelled), other.tasks.getTask(broken)])
  assert.equal(result.chainId, 'two')
})

test('Recovery claims a ready dependency once even with competing hosts', async t => {
  const { host, store, room, turns, dev, qa, ctx } = controlledTeam(t)
  const base = { conversationId: room.id, requesterId: 'user', requesterName: 'user', objective: 'work' }
  const a = host.tasks.createTask({ ...base, ownerId: dev.id, ownerName: dev.name })
  const b = host.tasks.createTask({ ...base, ownerId: qa.id, ownerName: qa.name, dependsOnTaskIds: [a.id] })
  host.tasks.markCompleted(a.id, 'done')
  const restarted = new CeteRuntime(ctx as never, store)
  afterTest(t, () => restarted.dispose())
  assert.equal(restarted.tasks.getTask(b.id)?.status, 'waiting')
  restarted.startTaskRecovery()
  host.startTaskRecovery()
  await waitUntil(() => turns.length === 1)
  assert.equal(turns[0]!.name, 'QA')
  turns[0]!.release()
  await waitUntil(() => host.tasks.getTask(b.id)?.status === 'completed')
  assert.equal(turns.length, 1)
})

test('An unavailable inbox cannot prevent delivery or starting a dependent task', async t => {
  const { host, store, dispatch, room, turns, qa } = controlledTeam(t)
  const a = dispatch('first')
  const b = host.dispatchAsyncTask({ conversationId: room.id, ownerIdOrName: qa.id, objective: 'next', dependsOnTaskIds: [a.id] })
  await waitUntil(() => turns.length === 1)
  const failingInbox = t.mock.method(host.tasks.inbox, 'push', () => { throw new Error('injected failure') })
  turns[0]!.release()
  await waitUntil(() => turns.length === 2)
  assert.ok(store.getMessages(room.id).some(m => m.text.includes(a.id)))
  turns[1]!.release()
  await waitUntil(() => host.tasks.getTask(b.id)?.status === 'completed')
  assert.equal(host.tasks.inbox.list().length, 0)
  failingInbox.mock.restore()
  host.recoverTasks()
  host.recoverTasks()
  assert.deepEqual(host.tasks.inbox.list().map(item => item.taskId).sort(), [a.id, b.id].sort())
})

test('Cancelling the last parallel branch does not start an unsolicited review', async t => {
  const { host, other, room, turns, lead } = controlledTeam(t)
  await host.ask({ botIdOrName: room.id, text: '@Developer @QA 联合交付', asyncDispatch: true })
  await waitUntil(() => turns.length === 2)
  turns[0]!.release()
  await waitUntil(() => host.tasks.listTasks({ status: 'completed' }).length === 1)
  const last = host.tasks.listTasks({ status: 'active' })[0]!
  other.cancelAsyncTask(last.id)
  host.cancelAsyncTask(last.id)
  turns[1]!.release()
  await waitUntil(() => host.tasks.countActiveTasks() === 0)
  assert.equal(turns.length, 2)
  assert.equal(host.tasks.listTasks({ ownerId: lead.id }).length, 0)
})

test('A removed room member cannot resume a paused task', async t => {
  const { host, store, room, dev, turns, dispatch } = controlledTeam(t)
  const task = dispatch('pause before removing the owner')
  await waitUntil(() => turns.length === 1)
  host.setTaskPaused(task.id, true)
  store.saveBot({ ...room, memberIds: room.memberIds.filter(id => id !== dev.id) })
  assert.throws(() => host.setTaskPaused(task.id, false), /无法恢复/)
  assert.equal(host.tasks.getTask(task.id)?.status, 'paused')
  turns[0]!.release()
})

test('Concurrent tasks isolate cancellation, steering and delayed results across hosts', async t => {
  const { host, other, turns, dispatch, store, room } = controlledTeam(t)
  const batch = Array.from({ length: 32 }, (_, i) => dispatch('batch-' + i))
  await waitUntil(() => turns.length === batch.length)
  for (const [i, task] of batch.entries()) {
    if (i % 4 === 0) other.cancelAsyncTask(task.id)
    if (i % 4 === 1) other.steerAsyncTask(task.id, 'extra-check')
  }
  for (const turn of turns.slice().reverse()) turn.release()
  await waitUntil(() => turns.length === 40)
  for (const turn of turns.slice(32)) turn.release()
  await waitUntil(() => host.tasks.countActiveTasks() === 0)
  const messages = store.getMessages(room.id)
  const notices = host.tasks.inbox.list({ limit: 100 })
  for (const [i, task] of batch.entries()) {
    const row = host.tasks.getTask(task.id)!
    const cancelled = i % 4 === 0
    assert.equal(row.status, cancelled ? 'cancelled' : 'completed')
    if (!cancelled) assert.equal(row.result, i % 4 === 1 ? 'extra-check done' : 'Developer done')
    assert.equal(messages.filter(m => m.text.includes(task.id)).length, cancelled ? 0 : 1)
    assert.equal(notices.filter(n => n.taskId === task.id).length, cancelled ? 0 : 1)
    assert.equal(host.getTaskLiveProgress(task.id), undefined)
  }
})

test('Repeated pause and resume fences stale turns even when they return in reverse order', async t => {
  const { host, other, dispatch, turns, store, room } = controlledTeam(t)
  const task = dispatch('keep existing files')
  for (let i = 0; i < 10; i++) {
    await waitUntil(() => turns.length === i + 1)
    const controller = i % 2 ? host : other
    controller.setTaskPaused(task.id, true)
    controller.steerAsyncTask(task.id, 'revision-' + i)
    controller.setTaskPaused(task.id, false)
  }
  await waitUntil(() => turns.length === 11)
  for (let i = 0; i < 10; i++) assert.ok(turns[10]!.prompt.includes('revision-' + i))
  for (const turn of turns.slice().reverse()) turn.release()
  await waitUntil(() => host.tasks.countActiveTasks() === 0)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(host.tasks.getTask(task.id)?.status, 'completed')
  assert.equal(store.getMessages(room.id).filter(m => m.text.includes(task.id)).length, 1)
  assert.equal(other.tasks.inbox.list().length, 1)
})

test('Sequential dispatch waits for the previous assignee across recovery', async t => {
  const { host, other, turns, room, qa } = controlledTeam(t)
  await host.ask({ botIdOrName: room.id, text: '@Developer @QA 依次交付', dispatchMode: 'sequence' })
  await waitUntil(() => turns.length === 1)
  other.recoverTasks()
  const downstream = host.tasks.listTasks({ ownerId: qa.id })[0]!
  assert.equal(downstream.status, 'waiting')
  assert.equal(downstream.dependsOnTaskIds?.length, 1)
  turns[0]!.release()
  await waitUntil(() => turns.length === 2)
  assert.equal(turns[1]!.name, 'QA')
  assert.match(turns[1]!.prompt, /Developer done/)
  turns[1]!.release()
  await waitUntil(() => host.tasks.countActiveTasks() === 0)
  assert.equal(turns.length, 2)
})

test('Interrupted deliveries block deletion by name or ID across hosts', async t => {
  const { host, other, dev, store } = controlledTeam(t)
  const item = { id: 'delivery-block', text: 'retry me', attachmentIds: ['missing'], fileNames: [] }
  host.outbox.submit(dev.id, item)
  await waitUntil(() => !!host.outbox.snapshot(dev.id).queued[0]?.error)
  const routes = createCeteFetchRoutes(other)
  const remove = routes.find(r => r.path === '/api/cete/bots-delete')!
  const post = (id: string) => remove.fetch(new Request('http://localhost/api/cete/bots-delete', {
    method: 'POST', body: JSON.stringify({ id }),
  }))
  assert.equal((await post(dev.id)).status, 409)
  assert.equal((await post(dev.name.toLowerCase())).status, 409)
  assert.equal(store.requireBot(dev.id).id, dev.id)
  assert.throws(() => other.outbox.assertIdle(), { code: 'CETE_RUN_ACTIVE' })
  host.outbox.change(dev.id, item.id, 'remove')
  assert.equal((await post(dev.name)).status, 200)
  assert.throws(() => host.outbox.submit(dev.id, { ...item, id: 'delivery-late' }), { code: 'CETE_NOT_FOUND' })
})

test('Legacy orphaned deliveries do not block global cleanup', async t => {
  const { host, other, dev, store } = controlledTeam(t)
  host.outbox.submit(dev.id, { id: 'delivery-old', text: 'old', attachmentIds: ['missing'], fileNames: [] })
  await waitUntil(() => !!host.outbox.snapshot(dev.id).queued[0]?.error)
  store.deleteBot(dev.id) // Simulate a previous host without an outbox guard.
  other.outbox.assertIdle()
  assert.equal(other.outbox.snapshot(dev.id).queued[0]?.text, 'old')
})

test('A legacy queued assignment can be edited and sent as a normal room message', async t => {
  const { host, room, turns } = controlledTeam(t)
  const item = { id: 'legacy-room', text: '@QA original', attachmentIds: [], fileNames: [], dispatchMode: 'coordinator' }
  host.tasks.database.prepare('INSERT INTO outbox(id,target,payload,status,updated) VALUES (?,?,?,?,?)')
    .run(item.id, room.id, JSON.stringify(item), 'interrupted', Date.now())
  assert.equal(host.outbox.snapshot(room.id).queued[0]?.dispatchMode, undefined)
  host.outbox.change(room.id, item.id, 'edit', '@Developer revised')
  assert.equal(host.outbox.snapshot(room.id).queued[0]?.text, '@Developer revised')
  host.outbox.change(room.id, item.id, 'resume')
  await waitUntil(() => turns.length === 1)
  assert.equal(turns[0]!.name, 'Developer')
  turns[0]!.release()
  await waitUntil(() => !host.outbox.snapshot(room.id).active)
  assert.equal(turns.length, 1)
})

test('Outbox upgrades old rows without replaying deliveries whose payload was discarded', t => {
  const { host, other, store, dev, ctx } = controlledTeam(t)
  const db = host.tasks.database
  const item = { id: 'legacy-pending', text: 'original', attachmentIds: [], fileNames: [] }
  db.exec('ALTER TABLE outbox DROP COLUMN submission_hash')
  db.exec('ALTER TABLE outbox DROP COLUMN token')
  const insert = db.prepare('INSERT INTO outbox(id,target,payload,status,updated) VALUES (?,?,?,?,?)')
  insert.run(item.id, dev.id, JSON.stringify(item), 'interrupted', Date.now())
  insert.run('legacy-finished', dev.id, null, 'done', Date.now())
  host.dispose()
  other.dispose()
  const upgraded = new CeteRuntime(ctx as never, store)
  afterTest(t, () => upgraded.dispose())
  upgraded.outbox.submit(dev.id, item)
  const conflict = { code: 'CETE_MESSAGE_CONFLICT' }
  assert.throws(() => upgraded.outbox.submit(dev.id, { ...item, text: 'changed' }), conflict)
  assert.throws(() => upgraded.outbox.submit(dev.id, { ...item, id: 'legacy-finished' }), conflict)
  assert.equal(upgraded.outbox.snapshot(dev.id).queued[0]?.text, 'original')
  assert.equal(upgraded.outbox.snapshot(dev.id).active, undefined)
})

test('Outbox retries compare the original content across hosts, edits and completion', async t => {
  const { host, other, dev, qa, turns } = controlledTeam(t)
  const item = { id: 'retry-original', text: 'first', attachmentIds: [], fileNames: [] }
  host.outbox.submit(dev.id, item)
  await waitUntil(() => turns.length === 1)
  const conflict = { code: 'CETE_MESSAGE_CONFLICT' }
  assert.throws(() => other.outbox.submit(qa.id, item), conflict)
  assert.throws(() => other.outbox.submit(dev.id, { ...item, attachmentIds: ['new'] }), conflict)
  assert.throws(() => other.outbox.submit(dev.id, { ...item, explicitSkillIds: ['new'] }), conflict)
  assert.throws(() => other.outbox.submit(dev.id, { ...item, dispatchMode: 'parallel' }), conflict)
  const queued = { ...item, id: 'retry-queued', text: 'second' }
  host.outbox.submit(dev.id, queued)
  other.outbox.change(dev.id, queued.id, 'edit', 'revised')
  host.outbox.submit(dev.id, queued)
  assert.equal(host.outbox.snapshot(dev.id).queued[0]?.text, 'revised')
  turns[0]!.release()
  await waitUntil(() => turns.length === 2)
  turns[1]!.release()
  await waitUntil(() => !host.outbox.snapshot(dev.id).active)
  other.outbox.submit(dev.id, { ...item, dispatchMode: 'chat', explicitSkillIds: [] })
  assert.throws(() => other.outbox.submit(dev.id, { ...item, text: 'different' }), conflict)
  assert.equal(turns.length, 2)
})

test('A cancelled foreground turn resumes its own prompt after parallel dispatch', async t => {
  const { host, room, turns, store } = controlledTeam(t)
  const item = { id: 'foreground', text: '@Lead original request, then @Developer continue', attachmentIds: [], fileNames: [] }
  host.outbox.submit(room.id, item)
  await waitUntil(() => turns.length === 1)
  host.outbox.submit(room.id, { ...item, id: 'independent', text: '@QA independent work', dispatchMode: 'parallel' })
  await waitUntil(() => turns.length === 2)
  turns[0]!.release()
  await waitUntil(() => turns.length === 3)
  assert.equal(turns[2]!.name, 'Developer')
  assert.doesNotMatch(turns[2]!.prompt, /independent work|Background tasks/)
  host.outbox.change(room.id, item.id, 'stop')
  turns[2]!.release()
  await waitUntil(() => !host.outbox.snapshot(room.id).active)
  const failed = store.getMessages(room.id).find(m => m.status === 'aborted')!
  const checkpoint = store.getResumeContext(room.id, failed.id)
  assert.equal(checkpoint.prevUser.text, item.text)
  assert.deepEqual(checkpoint.preceding.map(m => m.text), [item.text, 'Lead done'])
  const retry = host.ask({ botIdOrName: room.id, resumeFromMessageId: failed.id })
  await waitUntil(() => turns.length === 4)
  turns[3]!.release()
  const result = await retry
  assert.equal(result.userMessage.id, checkpoint.prevUser.id)
  assert.match(turns[3]!.prompt, /original request/)
  assert.match(turns[3]!.prompt, /Lead done/)
  assert.doesNotMatch(turns[3]!.prompt, /independent work|Background tasks/)
  turns[1]!.release()
  await waitUntil(() => store.getMessages(room.id).some(m => m.text.includes('QA done')))
})

test('Direct parallel assignments run alongside a room reply without replacing its stream', async t => {
  const { host, other, room, turns, store, dev, lead } = controlledTeam(t)
  const item = { id: 'hold-room', text: '@Lead hello', attachmentIds: [], fileNames: [] }
  host.outbox.submit(room.id, item)
  await waitUntil(() => turns.length === 1)
  const assignment = { ...item, id: 'parallel-room', text: '@Developer implement', dispatchMode: 'parallel' as const }
  other.outbox.submit(room.id, assignment)
  host.outbox.submit(room.id, assignment)
  await waitUntil(() => turns.length === 2)
  assert.deepEqual(turns.map(turn => turn.name), [lead.name, dev.name])
  assert.equal(store.getMessages(room.id).filter(m => m.text === assignment.text).length, 1)
  assert.equal(host.outbox.snapshot(room.id).active?.id, item.id)
  assert.equal(host.outbox.snapshot(room.id).queued.length, 0)
  host.outbox.submit(room.id, { ...item, id: 'still-queued', text: '@Developer later' })
  assert.equal(host.outbox.snapshot(room.id).queued[0]?.id, 'still-queued')
  host.outbox.change(room.id, 'still-queued', 'remove')
  const before = host.outbox.snapshot(room.id).historyRevision
  turns[1]!.release()
  await waitUntil(() => store.getMessages(room.id).some(m => m.text.includes('Developer done')))
  assert.notEqual(host.outbox.snapshot(room.id).historyRevision, before)
  assert.equal(host.outbox.snapshot(room.id).active?.id, item.id)
  turns[0]!.release()
  await waitUntil(() => !host.outbox.snapshot(room.id).active)
})

test('Outbox rejects conflicting IDs and invalid sequence edits without changing the queue', async t => {
  const { host, room, turns } = controlledTeam(t)
  const route = createCeteFetchRoutes(host).find(r => r.path === '/api/cete/outbox')!
  const post = (action: string, text: string) => route.fetch(new Request('http://localhost/api/cete/outbox?botId=' + room.id, {
    method: 'POST', body: JSON.stringify({ action, text, id: 'sequence-edit', dispatchMode: 'sequence' }),
  }))
  host.outbox.submit(room.id, { id: 'hold-room', text: '@Lead hello', attachmentIds: [], fileNames: [] })
  await waitUntil(() => turns.length === 1)
  assert.equal((await post('submit', '@QA alone')).status, 400)
  const original = '@Developer @QA deliver'
  assert.equal((await post('submit', original)).status, 200)
  assert.equal((await post('submit', '@QA @Developer other')).status, 409)
  assert.equal((await post('edit', '@QA alone')).status, 400)
  assert.equal((await post('edit', '   ')).status, 400)
  assert.equal(host.outbox.snapshot(room.id).queued[0]?.text, original)
  assert.equal((await post('edit', '@QA @Developer revised')).status, 200)
  assert.equal(host.outbox.snapshot(room.id).queued[0]?.text, '@QA @Developer revised')
  host.outbox.change(room.id, 'sequence-edit', 'remove')
  turns[0]!.release()
  await waitUntil(() => !host.outbox.snapshot(room.id).active)
})

test('Outbox survives lost streams, deduplicates retries and drains edits in priority order', async t => {
  const { host, other, turns, dev, store } = controlledTeam(t)
  const routes = createCeteFetchRoutes(host)
  const outbox = routes.find(r => r.path === '/api/cete/outbox')!
  const send = routes.find(r => r.path === '/api/cete/send')!
  const submit = async (id: string, text: string) => {
    const response = await outbox.fetch(new Request('http://localhost/api/cete/outbox?botId=' + dev.id, {
      method: 'POST', body: JSON.stringify({ action: 'submit', id, text }),
    }))
    assert.equal(response.status, 200)
  }
  await submit('delivery-1', 'first')
  await waitUntil(() => turns.length === 1)
  const response = await send.fetch(new Request('http://localhost/api/cete/send', {
    method: 'POST', body: JSON.stringify({ botId: dev.id, watchId: 'delivery-1' }),
  }))
  assert.match(await response.body!.getReader().read().then(r => new TextDecoder().decode(r.value)), /run-start/)
  const stream = await send.fetch(new Request('http://localhost/api/cete/send', {
    method: 'POST', body: JSON.stringify({ botId: dev.id, watchId: 'delivery-1' }),
  }))
  await stream.body!.cancel()
  assert.equal(turns[0]!.signal?.aborted, false)
  await submit('delivery-2', 'second')
  await submit('delivery-2', 'second')
  await submit('delivery-3', 'third')
  await submit('delivery-4', 'cancel')
  other.outbox.change(dev.id, 'delivery-4', 'remove')
  other.outbox.change(dev.id, 'delivery-3', 'edit', 'priority')
  other.outbox.change(dev.id, 'delivery-3', 'promote')
  assert.deepEqual(other.outbox.snapshot(dev.id).queued.map(q => q.text), ['priority', 'second'])
  turns[0]!.release()
  await waitUntil(() => turns.length === 2)
  turns[1]!.release()
  await waitUntil(() => turns.length === 3)
  turns[2]!.release()
  await waitUntil(() => !host.outbox.snapshot(dev.id).active)
  await submit('delivery-2', 'second')
  assert.deepEqual(store.getMessages(dev.id).filter(m => m.role === 'user').map(m => m.text), ['first', 'priority', 'second'])
})

for (const timing of ['before requeue', 'during backoff'] as const) {
  test(`Cross-host stop wins over a busy outbox retry ${timing}`, async t => {
    const { host, other, dev, store, turns } = controlledTeam(t)
    const item = { id: 'busy-stop', text: 'never execute', attachmentIds: [], fileNames: [] }
    const release = store.claimConversation(dev.id)
    try {
      host.outbox.submit(dev.id, item)
      if (timing === 'during backoff') {
        await waitUntil(() => other.outbox.snapshot(dev.id).queued[0]?.id === item.id)
      }
      other.outbox.change(dev.id, item.id, 'stop')
    } finally {
      release()
    }
    await waitUntil(() => !host.outbox.snapshot(dev.id).active)
    other.outbox.assertIdle(dev.id)
    other.outbox.submit(dev.id, item)
    host.outbox.submit(dev.id, { ...item, id: 'next-message', text: 'continue' })
    await waitUntil(() => turns.length === 1)
    turns[0]!.release()
    await waitUntil(() => !host.outbox.snapshot(dev.id).active)
    assert.deepEqual(store.getMessages(dev.id).filter(m => m.role === 'user').map(m => m.text), ['continue'])
  })
}

test('Outbox recovery retires cancelled retries and expired stops but retries untouched busy messages', async t => {
  const { host, other, dev, store, turns } = controlledTeam(t)
  const insert = host.tasks.database.prepare(`INSERT INTO outbox(id,target,payload,status,updated,expires,cancelled)
    VALUES (?,?,?,?,?,0,1)`)
  for (const status of ['queued', 'running']) {
    insert.run(status, dev.id, JSON.stringify({ id: status, text: status, attachmentIds: [] }), status, Date.now())
  }
  other.outbox.recover()
  other.outbox.assertIdle(dev.id)
  const release = store.claimConversation(dev.id)
  try {
    host.outbox.submit(dev.id, { id: 'busy-retry', text: 'retry me', attachmentIds: [], fileNames: [] })
    await waitUntil(() => !!other.outbox.snapshot(dev.id).queued.length)
  } finally {
    release()
  }
  await waitUntil(() => turns.length === 1)
  assert.match(turns[0]!.prompt, /retry me/)
  turns[0]!.release()
  await waitUntil(() => !host.outbox.snapshot(dev.id).active)
})

test('Restart waits for the old lease, then delivers only untouched work without a second task sweep', async t => {
  const { host, other, dev, turns } = controlledTeam(t)
  const db = host.tasks.database
  const insert = db.prepare('INSERT INTO outbox(id,target,payload,status,updated,expires,token) VALUES (?,?,?,?,?,?,?)')
  for (const [id, status] of [['in-flight', 'running'], ['untouched', 'queued']]) {
    const payload = JSON.stringify({ id, text: id, attachmentIds: [], fileNames: [] })
    insert.run(id, dev.id, payload, status, Date.now(), Date.now() + 1000, 'old-owner')
  }
  other.startTaskRecovery()
  const initial = other.outbox.snapshot(dev.id)
  assert.equal(initial.active?.local, false)
  assert.ok(initial.active!.recoveryRemainingMs! > 0)
  assert.equal(initial.queued[0]?.id, 'untouched')
  assert.equal(turns.length, 0)
  await waitUntil(() => turns.length === 1, 6000)
  const recovered = other.outbox.snapshot(dev.id)
  assert.equal(recovered.active?.id, 'untouched')
  assert.equal(recovered.active?.recoveryRemainingMs, undefined)
  assert.equal(recovered.queued[0]?.id, 'in-flight')
  assert.match(recovered.queued[0]!.error!, /应用中断/)
  assert.match(turns[0]!.prompt, /untouched/)
  turns[0]!.release()
  await waitUntil(() => !other.outbox.snapshot(dev.id).active)
  other.recoverTasks()
  assert.equal(turns.length, 1)
})

test('A renewed remote delivery remains stoppable and is never reclaimed early', async t => {
  const { host, other, dev, turns } = controlledTeam(t)
  host.outbox.submit(dev.id, { id: 'remote-live', text: 'busy', attachmentIds: [], fileNames: [] })
  await waitUntil(() => turns.length === 1)
  const renew = host.tasks.database.prepare("UPDATE outbox SET expires=? WHERE id='remote-live'")
  renew.run(Date.now() + 40_000)
  assert.ok(other.outbox.snapshot(dev.id).active?.recoveryRemainingMs)
  renew.run(Date.now() + 90_000)
  other.recoverTasks()
  const active = other.outbox.snapshot(dev.id).active
  assert.equal(active?.id, 'remote-live')
  assert.equal(active?.local, false)
  assert.equal(active?.recoveryRemainingMs, undefined)
  other.outbox.change(dev.id, 'remote-live', 'stop')
  await waitUntil(() => !!turns[0]?.signal?.aborted, 6000)
  turns[0]!.release()
  await waitUntil(() => !host.outbox.snapshot(dev.id).active)
})

test('Outbox recovery flags uncertain work and continues untouched messages', async t => {
  const { host, other, dev, turns } = controlledTeam(t)
  for (const id of ['current', 'later']) {
    host.outbox.submit(dev.id, { id, text: id, attachmentIds: [], fileNames: [] })
  }
  await waitUntil(() => turns.length === 1)
  host.dispose()
  turns[0]!.release()
  await waitUntil(() => !host.getActiveRunsCount() && !other.getStore().isConversationBusy(dev.id))
  other.recoverTasks()
  await waitUntil(() => turns.length === 2)
  const state = other.outbox.snapshot(dev.id)
  assert.equal(state.active?.id, 'later')
  assert.match(state.queued[0]!.error!, /中断/)
  turns[1]!.release()
  await waitUntil(() => !other.outbox.snapshot(dev.id).active)
})

test('Execution slots serialize background, foreground and cross-host requests without leaking history', async t => {
  const { host, other, dev, room, ctx, store, lead, qa } = controlledTeam(t)
  store.saveBot({ ...dev, mode: 'agent' })
  const original = ctx.get.bind(ctx)
  const gates: Array<ReturnType<typeof Promise.withResolvers<void>>> = []
  const sessions: string[] = []
  const systems: string[] = []
  const agents = {
    async create(opts: { sessionId: string; setup: (scope: unknown) => Promise<void> }) {
      const gate = Promise.withResolvers<void>()
      gates.push(gate)
      sessions.push(opts.sessionId)
      await opts.setup({
        on() {},
        get: (key: string) => {
          if (key === 'tools') return {
            getAll: () => [{ name: 'pwsh' }, { name: 'read' }],
            register(tool: { name: string; execute: (args: { bot: string; reason: string }) => void }) {
              if (tool.name === 'cete_handoff' && opts.sessionId.startsWith('cete-' + qa.id + '-')) {
                tool.execute({ bot: dev.id, reason: 'Fix the failing check' })
              }
              return () => {}
            },
          }
          if (key === 'systemPrompt') return { section: (section: { text: string }) => systems.push(section.text) }
        },
      })
      let emit: ((session: unknown, event: unknown) => void) | undefined
      const ctx = { on(name: string, listener: typeof emit) { if (name === 'session/event') emit = listener } }
      return {
        agent: { ctx, followup() {}, cancel: gate.resolve, async whenIdle() {
          await gate.promise
          emit?.({}, { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'Work delivered.' }] } } })
        } },
        dispose() {},
      }
    },
  }
  Object.assign(ctx, { get: (key: string) => key === 'agents' ? agents : original(key) })
  const job = (runtime: CeteRuntime, objective: string) => runtime.dispatchAsyncTask({
    conversationId: room.id, ownerIdOrName: dev.id, objective,
  })
  const first = job(host, 'first')
  await waitUntil(() => gates.length === 1)
  assert.equal(host.historyScope(sessions[0]!)?.targetId, room.id)
  type HistoryTool = { name: string; execute: (args: { bot: string }, exec: { agent: { id: string } }) => Promise<{ id: string }> }
  const registered = new Map<string, HistoryTool>()
  registerCeteTools({ tools: { register(tool: HistoryTool) { registered.set(tool.name, tool) } } } as never, host)
  const readHistory = (bot: string) => registered.get('cete_history')!.execute({ bot }, { agent: { id: sessions[0]! } })
  assert.equal((await readHistory(room.id)).id, room.id)
  const separate = store.saveBot({ kind: 'room', name: 'Separate', memberIds: [dev.id] })
  await assert.rejects(readHistory(separate.name), /授权/)
  await assert.rejects(readHistory(dev.id), /授权/)
  assert.match(systems[0]!, /terminal, reading files/)
  const next = job(other, 'pending')
  assert.equal(next.status, 'pending')
  const cancelled = job(other, 'cancelled')
  host.cancelAsyncTask(cancelled.id)
  other.recoverTasks()
  assert.equal(gates.length, 1)
  gates[0]!.resolve()
  await waitUntil(() => gates.length === 2)
  assert.equal(host.tasks.getTask(first.id)?.status, 'completed')
  assert.equal(host.historyScope(sessions[0]!), undefined)
  const events: string[] = []
  const pending = other.ask({ botIdOrName: room.id, text: '@Developer 新的独立问题', onEvent: e => events.push(e.type) })
  await waitUntil(() => events.includes('agent-waiting'))
  gates[1]!.resolve()
  await waitUntil(() => gates.length === 3)
  gates[2]!.resolve()
  assert.equal((await pending).replies[0]?.status, 'done')
  assert.equal(host.tasks.getTask(next.id)?.status, 'completed')
  assert.equal(host.tasks.getTask(cancelled.id)?.status, 'cancelled')

  // A real handoff and a subsequent coordinator wake both encounter occupied slots.
  store.saveBot({ ...lead, mode: 'agent' })
  store.saveBot({ ...qa, mode: 'agent' })
  job(host, 'occupied developer')
  const dispatch = (ownerId: string, notifyBotId?: string) => host.dispatchAsyncTask({
    conversationId: room.id, ownerIdOrName: ownerId, objective: 'review', notifyBotId,
  })
  dispatch(lead.id)
  await waitUntil(() => gates.length === 5)
  const review = dispatch(qa.id, lead.id)
  await waitUntil(() => gates.length === 6)
  gates[5]!.resolve()
  const stage = (ownerId: string) => host.tasks.listTasks({ ownerId, chainId: review.chainId })
  await waitUntil(() => stage(dev.id)[0]?.status === 'pending')
  gates[3]!.resolve()
  await waitUntil(() => gates.length === 7)
  gates[6]!.resolve()
  await waitUntil(() => stage(lead.id)[0]?.status === 'pending')
  gates[4]!.resolve()
  await waitUntil(() => gates.length === 8)
  gates[7]!.resolve()
  await waitUntil(() => host.tasks.countActiveTasks() === 0)
  assert.deepEqual(stage(dev.id).map(task => task.status), ['completed'])
  assert.deepEqual(stage(lead.id).map(task => task.status), ['completed'])
})
test('A stalled Chat stream cannot complete a task or unlock dependents after the watchdog aborts', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: Date.now() })
  const { host, other, turns, room, qa, dispatch } = controlledTeam(t)
  const job = dispatch('prepare input')
  const child = host.dispatchAsyncTask({
    ownerIdOrName: qa.id, conversationId: room.id, objective: 'verify input', dependsOnTaskIds: [job.id],
  })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(turns.length, 1)
  assert.equal(child.status, 'waiting')
  for (let i = 0; i < job.timeoutSec!; i++) t.mock.timers.tick(1000)
  assert.equal(turns[0]!.signal?.aborted, true)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(other.tasks.getTask(job.id)?.terminationReason, 'timeout')
  turns[0]!.release()
  await new Promise(resolve => setImmediate(resolve))
  const result = other.tasks.getTask(job.id)
  assert.equal(other.tasks.getTask(child.id)?.status, 'failed')
  assert.ok(!other.tasks.inbox.list().some(item => item.kind === 'task_completed'))
  assert.equal(result?.terminationReason, 'timeout')
  assert.equal(turns.length, 1)
})

test('Expired checkpoint pauses once across hosts and resumes without replaying a stale result', async t => {
  const { host, other, store, ctx, room, qa, turns, dispatch } = controlledTeam(t, 'phase one complete')
  const task = dispatch('build')
  const next = host.dispatchAsyncTask({ ownerIdOrName: qa.id, conversationId: room.id, objective: 'verify', dependsOnTaskIds: [task.id] })
  await waitUntil(() => turns.length === 1)
  const runner = host.tasks.getTask(task.id)!.runnerId!
  const snapshot = other.tasks.database.prepare('SELECT checkpoint FROM collab_tasks WHERE id = ?')
  await waitUntil(() => String(snapshot.get(task.id)?.checkpoint).includes('phase one complete'))
  other.recoverTasks()
  assert.equal(other.tasks.getTask(task.id)?.status, 'running')
  host.tasks.database.prepare('UPDATE collab_tasks SET lease_expires_at_ms=0 WHERE id=?').run(task.id)
  const restarted = new CeteRuntime(ctx as never, store)
  afterTest(t, () => restarted.dispose())
  other.recoverTasks()
  assert.equal(other.tasks.getTask(task.id)?.status, 'paused')
  assert.equal(other.tasks.getTask(task.id)?.pauseReason, 'interrupted')
  assert.equal(other.tasks.getTask(next.id)?.status, 'waiting')
  assert.equal(other.tasks.inbox.list().filter(item => item.taskId === task.id && item.kind === 'note').length, 1)
  assert.equal(turns.length, 1)
  other.steerAsyncTask(task.id, 'extra-check')
  other.setTaskPaused(task.id, false)
  await waitUntil(() => turns.length === 2)
  assert.equal(other.tasks.getTask(task.id)?.pauseReason, undefined)
  assert.match(turns[1]!.prompt, /phase one complete/)
  assert.match(turns[1]!.prompt, /extra-check/)
  assert.equal(host.tasks.runs.saveCheckpoint(task.id, runner, 'stale'), false)
  turns[0]!.release()
  turns[1]!.release()
  await waitUntil(() => turns.length === 3)
  assert.equal(turns[2]!.name, 'QA')
  assert.match(other.tasks.getTask(task.id)!.result!, /extra-check/)
  turns[2]!.release()
  await waitUntil(() => other.tasks.getTask(next.id)?.status === 'completed')
})

test('A write conflict pauses before completion and resumes with redacted progress', async t => {
  const { host, store, ctx, dev, dispatch } = controlledTeam(t)
  store.saveBot({ ...dev, mode: 'agent' })
  const original = ctx.get.bind(ctx)
  const prompts: string[] = []
  const agents = {
    async create() {
      const listeners = new Map<string, (...args: unknown[]) => void>()
      return {
        agent: {
          ctx: { on(name: string, fn: (...args: unknown[]) => void) { listeners.set(name, fn) } },
          followup(message: unknown) { prompts.push(JSON.stringify(message)) },
          async whenIdle() {
            if (prompts.length > 1) {
              listeners.get('session/event')!({}, { type: 'assistant/message',
                data: { message: { content: [{ type: 'text', text: 'Checked the file after resuming.' }] } } })
              return
            }
            listeners.get('agent/assistant-stream')!({ frame: { type: 'chunk', chunk: {
              type: 'text-delta', text: 'draft ready sk-1234567890123456789',
            } } })
            const emit = listeners.get('session/event')!
            emit({}, { type: 'tool/call', data: { name: 'edit', callId: 'e', arguments: { content: 'private body' } } })
            emit({}, { type: 'tool/result', data: { message: {
              toolCallId: 'e', isError: true, content: [{ type: 'text', text: 'FS_CONFLICT: retry after reading' }],
            } } })
          },
        },
        dispose() {},
      }
    },
  }
  Object.assign(ctx, { get: (key: string) => key === 'agents' ? agents : original(key) })
  const task = dispatch('update file')
  await waitUntil(() => host.tasks.getTask(task.id)?.status !== 'running')
  assert.equal(host.tasks.getTask(task.id)?.status, 'paused')
  assert.equal(host.tasks.getTask(task.id)?.pauseReason, 'file_conflict')
  assert.match(host.tasks.inbox.list()[0]!.title, /文件冲突/)
  host.setTaskPaused(task.id, false)
  await waitUntil(() => host.tasks.getTask(task.id)?.status === 'completed')
  assert.match(prompts[1]!, /文件冲突/)
  assert.match(prompts[1]!, /draft ready/)
  assert.doesNotMatch(prompts[1]!, /sk-123|private body/)
})

test('Active pages prioritize running tasks and count only the requested room', async t => {
  const { host, room, qa } = controlledTeam(t)
  const tasks = host.tasks
  const create = (conversationId: string) => tasks.createTask({
    conversationId, ownerId: qa.id, ownerName: qa.name, requesterId: 'user', requesterName: 'User', objective: 'test',
  })
  const first = create(room.id)
  assert.ok(tasks.runs.claim(first.id, 'runner', Date.now() + 60000))
  tasks.transaction(() => {
    for (let i = 0; i < 200; i++) {
      const id = create(room.id).id
      tasks.runs.claim(id, 'runner', Date.now() + 60000)
      assert.ok(tasks.runs.pause(id, 'runner'))
    }
    create(qa.id)
  })
  const route = createCeteFetchRoutes(host).find(item => item.path === '/api/cete/tasks')!
  const response = await route.fetch(new Request('http://localhost/api/cete/tasks?status=active&limit=200&conversationId=' + room.id))
  const page = await response.json()
  assert.equal(page.activeCount, 201)
  assert.equal(page.tasks.length, 200)
  assert.equal(page.tasks[0].id, first.id)
  assert.equal(tasks.countActiveTasks(), 202)
})

test('Parallel room tasks receive earlier public context from their own session without private turns or secrets', async t => {
  const { host, room, store, turns } = controlledTeam(t)
  const sessionId = store.createSession(room.id, { title: 'Context' }).id
  const target = { targetId: room.id, sessionId }
  store.appendMessage(room.id, { role: 'user', text: 'other-session', status: 'done' })
  store.appendMessage(target, { role: 'user', text: 'private-question', dmFromBotId: 'someone', status: 'done' })
  store.appendMessage(target, { role: 'bot', text: 'private-reply', status: 'done' })
  store.appendMessage(target, { role: 'user', text: 'public-marker-593', status: 'done' })
  store.appendMessage(target, { role: 'bot', text: 'password=secret-sample-value', status: 'done' })
  await host.ask({ botIdOrName: room.id, sessionId, text: '@Developer @QA recall the marker', dispatchMode: 'parallel' })
  await waitUntil(() => turns.length === 2)
  for (const turn of turns) {
    assert.match(turn.prompt, /public-marker-593/)
    assert.doesNotMatch(turn.prompt, /private-question|private-reply|other-session|secret-sample-value/)
    turn.release()
  }
})
