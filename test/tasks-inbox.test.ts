import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { CeteRuntime, CeteStore, createCeteFetchRoutes } from '../lib/index.js'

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
      roomMode: 'relay',
      maxTurns: 4,
    })

    // 1. Explicit cete_handoff in relay mode transfers public floor cleanly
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
      const query = (handoffRuntime as unknown as {queryTaskStatusSummary(id: string, ctx: {conversationId:string}):string})
      assert.match(query.queryTaskStatusSummary(task.id, {conversationId: botA.id}), /未找到任务/)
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
                    arguments: JSON.stringify({ bot: 'Orca', objective: '后台调研竞品定价策略并输出要点' }),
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
              yield { type: 'text-delta', index: 0, text: '竞品调研完成：A 方案按席位收费，B 方案按用量计费。' }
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
      assert.match(tasks[0]!.result ?? '', /竞品调研完成/)

      const inbox = asyncRuntime.tasks.listInbox({ recipientId: 'user' })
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
  const dir = createTempDir()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const store = new CeteStore(dir, { seedDefaults: false })
  const writer = store.saveBot({ name: 'Writer', kind: 'bot', mode: 'chat' })
  store.saveBot({ name: 'Reader', kind: 'bot', mode: 'agent', deniedTools: ['web_search'] })
  store.saveBot({ name: 'Researcher', kind: 'bot', mode: 'agent', deniedTools: ['web_fetch'] })
  let system = ''
  const runtime = new CeteRuntime({
    get(key: string) {
      if (key === 'tools') return { definitions: () => [{name:'web_fetch'}, {name:'web_search'}] }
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
  t.after(() => runtime.dispose())
  await runtime.ask({botIdOrName: writer.id, text:'查一下最新天气'})
  assert.match(system, /@Reader .Agent · 支持读取指定网页\)/)
  assert.match(system, /Verified search teammates: @Researcher\n|Verified search teammates: @Researcher$/)
  assert.match(system, /Wait for consent/)
})
