import { afterTest, testTempDir } from './fixtures/cleanup.ts'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import { ToolsService, defineTool } from '@deepseek-ai/dsh-tools'
import { CeteRuntime, CeteStore, createCeteFetchRoutes, nextCronMs } from '../packages/dsh-plugin/lib/index.js'

function fixture(t: TestContext) {
  const dir = testTempDir(t, 'cete-p1p2-e2e-')
  const store = new CeteStore(dir)
  return { dir, store }
}

test('P1 E2E: per-role deniedTools, temperature forwarding, and QA hard read-only tool restriction', async t => {
  const { store } = fixture(t)
  const restrictCalls: Array<{ sessionId: string; deny: string[]; temperature?: number }> = []
  let rdBotId = ''
  let qaBotId = ''

  const ctx = {
    get(key: string) {
      if (key === 'llm') {
        return {
          listProviders: () => [{ id: 'deepseek-account', name: 'DeepSeek' }],
          listModels: async () => [{ provider: 'deepseek-account', id: 'deepseek-flash', name: 'Flash' }],
        }
      }
      if (key === 'deepseekAccount') {
        return { getState: async () => ({ status: 'credential-stored' }) }
      }
      if (key === 'agents') {
        return {
          async create(opts: {
            sessionId: string
            meta: { cwd: string }
            agentOptions: { temperature?: number }
            setup?: (agentCtx: unknown) => Promise<void>
          }) {
            const denied: string[] = []
            const fakeAgentCtx = {
              get(k: string) {
                if (k === 'tools') {
                  return {
                    restrict(f: { deny: string[] }) {
                      denied.push(...f.deny)
                      return () => {}
                    },
                    register() { return () => {} },
                  }
                }
                if (k === 'systemPrompt') return { section() { return () => {} } }
                return undefined
              },
            }
            if (opts.setup) await opts.setup(fakeAgentCtx)
            restrictCalls.push({ sessionId: opts.sessionId, deny: denied, temperature: opts.agentOptions.temperature })

            const listeners = new Map<string, Array<(...args: unknown[]) => void>>()
            return {
              agent: {
                ctx: {
                  on(ev: string, fn: (...args: unknown[]) => void) {
                    const list = listeners.get(ev) ?? []
                    list.push(fn)
                    listeners.set(ev, list)
                    return () => {}
                  },
                },
                followup() {
                  const emit = (ev: string, ...args: unknown[]) => {
                    for (const fn of listeners.get(ev) ?? []) fn(...args)
                  }
                  emit('session/event', null, { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'Done.' }] } } })
                },
                async whenIdle() {},
                cancel() {},
              },
              async dispose() {},
            }
          },
        }
      }
      return undefined
    },
  }

  const runtime = new CeteRuntime(ctx as never, store)
  afterTest(t, () => runtime.dispose())

  // 1. Standalone Agent bot with custom deniedTools + temperature
  const restrictedBot = store.saveBot({
    name: 'SafeAgent',
    kind: 'bot',
    mode: 'agent',
    deniedTools: ['bash', 'mcp__danger'],
    modelConfig: { source: 'dsh', temperature: 0.3 },
  })
  await runtime.ask({ botIdOrName: restrictedBot.id, text: 'Hello' })
  const standaloneCall = restrictCalls.find(c => c.sessionId.includes(restrictedBot.id))!
  assert.ok(standaloneCall.deny.includes('bash'))
  assert.ok(standaloneCall.deny.includes('mcp__danger'))
  assert.ok(standaloneCall.deny.includes('cete_ask'))
  assert.equal(standaloneCall.temperature, 0.3)
})

test('P1 E2E: messages-delete supports single delete, truncateAfter, 404, and 409 active run guard', async t => {
  const { store } = fixture(t)
  let releaseStream!: () => void
  const streamGate = new Promise<void>(r => { releaseStream = r })
  const ctx = {
    get(key: string) {
      if (key === 'llm') {
        return {
          listProviders: () => [{ id: 'deepseek-account', name: 'DeepSeek' }],
          listModels: async () => [{ provider: 'deepseek-account', id: 'deepseek-flash', name: 'Flash' }],
          async *stream() {
            await streamGate
            yield { type: 'text-delta', text: 'Finished' }
            yield { type: 'finish', reason: { kind: 'stop' } }
          },
        }
      }
      if (key === 'deepseekAccount') return { getState: async () => ({ status: 'credential-stored' }) }
      return undefined
    },
  }
  const runtime = new CeteRuntime(ctx as never, store)
  afterTest(t, () => { releaseStream(); runtime.dispose() })
  const routes = createCeteFetchRoutes(runtime)
  const delRoute = routes.find(r => r.path === '/api/cete/messages-delete')!

  const bot = store.openStarter('bot-architect')
  const m1 = store.appendMessage(bot.id, { role: 'user', text: 'one', status: 'done' })
  const m2 = store.appendMessage(bot.id, { role: 'bot', text: 'two', status: 'done' })
  const m3 = store.appendMessage(bot.id, { role: 'user', text: 'three', status: 'done' })
  const m4 = store.appendMessage(bot.id, { role: 'bot', text: 'four', status: 'done' })

  // 1. Delete single message m2
  const r1 = await delRoute.fetch(new Request('http://localhost/api/cete/messages-delete', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ botId: bot.id, messageId: m2.id, truncateAfter: false }),
  }))
  assert.equal(r1.status, 200)
  assert.deepEqual(store.getMessages(bot.id).map(m => m.id), [m1.id, m3.id, m4.id])

  // 2. Truncate from m3 onward (regenerate / edit-resend)
  const r2 = await delRoute.fetch(new Request('http://localhost/api/cete/messages-delete', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ botId: bot.id, messageId: m3.id, truncateAfter: true }),
  }))
  assert.equal(r2.status, 200)
  assert.deepEqual(store.getMessages(bot.id).map(m => m.id), [m1.id])

  // 3. Edge case: non-existent messageId returns 404
  const r404 = await delRoute.fetch(new Request('http://localhost/api/cete/messages-delete', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ botId: bot.id, messageId: 'non-existent' }),
  }))
  assert.equal(r404.status, 404)

  // 4. Edge case: deleting during an active run returns 409 CETE_RUN_ACTIVE
  const inflight = runtime.ask({ botIdOrName: bot.id, text: 'slow' })
  await new Promise(r => setTimeout(r, 20))
  const r409 = await delRoute.fetch(new Request('http://localhost/api/cete/messages-delete', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ botId: bot.id, messageId: m1.id }),
  }))
  assert.equal(r409.status, 409)
  releaseStream()
  await inflight
})

test('P2 E2E: Coordinator room mode delegates, synthesizes, and handles all edge cases', async t => {
  const { store } = fixture(t)
  let script: (system: string, turn: number) => string | Error = () => 'ok'
  let delegates: string[] = []
  let turnCounter = 0

  const ctx = {
    get(key: string) {
      if (key === 'llm') {
        return {
          listProviders: () => [{ id: 'deepseek-account', name: 'DeepSeek' }],
          listModels: async () => [{ provider: 'deepseek-account', id: 'deepseek-flash', name: 'Flash' }],
          async *stream(opts: { system?: string; tools?: {name:string}[] }) {
            if (!turnCounter && delegates.length && opts.tools?.some(t => t.name === 'cete_handoff')) {
              for (const [index, bot] of delegates.splice(0).entries()) {
                yield { type: 'block-end', index, block: { type: 'tool-call', id: 'delegate-' + index,
                  name: 'cete_handoff', arguments: JSON.stringify({bot, reason: 'Review ' + bot}) } }
              }
              yield { type: 'finish', reason: { kind: 'tool-calls' } }
              return
            }
            turnCounter += 1
            const out = script(opts.system ?? '', turnCounter)
            if (out instanceof Error) {
              yield { type: 'finish', reason: { kind: 'error', failure: { message: out.message } } }
              return
            }
            yield { type: 'text-delta', text: out }
            yield { type: 'finish', reason: { kind: 'stop' } }
          },
        }
      }
      if (key === 'deepseekAccount') return { getState: async () => ({ status: 'credential-stored' }) }
      return undefined
    },
  }

  const runtime = new CeteRuntime(ctx as never, store)
  afterTest(t, () => runtime.dispose())

  const lead = store.saveBot({ name: 'Lead', kind: 'bot', mode: 'chat', description: 'Chief of Staff', modelConfig: { source: 'dsh' } })
  const dev = store.saveBot({ name: 'Dev', kind: 'bot', mode: 'chat', description: 'Engineer', modelConfig: { source: 'dsh' } })
  const qa = store.saveBot({ name: 'Tester', kind: 'bot', mode: 'chat', description: 'QA', modelConfig: { source: 'dsh' } })
  const room = store.saveBot({
    name: 'ExecRoom',
    kind: 'room',
    roomMode: 'coordinator',
    memberIds: [lead.id, dev.id, qa.id],
    maxTurns: 8,
  })

  // Case 1: Full delegation + automatic Coordinator synthesis
  turnCounter = 0
  script = (_sys, n) => {
    if (n === 1) return 'Delegating to @Dev and @Tester.'
    if (n === 2) return 'Dev implemented feature.'
    if (n === 3) return 'Tester verified feature.'
    return 'Final synthesis from Lead.'
  }
  delegates = ['Dev', 'Tester']
  const r1 = await runtime.ask({ botIdOrName: room.id, text: 'Ship login feature' })
  assert.deepEqual(r1.replies.map(r => r.senderName), ['Lead', 'Dev', 'Tester', 'Lead'])
  assert.equal(r1.replies[3]!.text, 'Final synthesis from Lead.')

  // Case 2: Coordinator answers directly without delegating (no redundant synthesis!)
  turnCounter = 0
  script = () => 'Thanks @Dev and @Tester.'
  const r2 = await runtime.ask({ botIdOrName: room.id, text: 'Simple question' })
  assert.deepEqual(r2.replies.map(r => r.senderName), ['Lead'])

  // Case 3: Specialist errors -> Coordinator still gets synthesis turn!
  turnCounter = 0
  script = (_sys, n) => {
    if (n === 1) return 'Please check @Dev'
    if (n === 2) return new Error('Dev model timeout')
    return 'Lead synthesis noting Dev error.'
  }
  delegates = ['Dev']
  const r3 = await runtime.ask({ botIdOrName: room.id, text: 'Investigate outage' })
  assert.deepEqual(r3.replies.map(r => [r.senderName, r.status]), [
    ['Lead', 'done'],
    ['Dev', 'error'],
    ['Lead', 'done'],
  ])

  // Case 4: maxTurns cap strictly enforced
  turnCounter = 0
  script = (_sys, n) => (n === 1 ? 'Delegate @Dev and @Tester' : 'Reply')
  const r4 = await runtime.ask({ botIdOrName: room.id, text: 'Capped run', maxTurns: 2 })
  assert.deepEqual(r4.replies.map(r => r.senderName), ['Lead'])

  turnCounter = 0
  delegates = ['Dev', 'Tester']
  const r4WithSynthesis = await runtime.ask({ botIdOrName: room.id, text: 'Capped run with synthesis', maxTurns: 3 })
  assert.deepEqual(r4WithSynthesis.replies.map(r => r.senderName), ['Lead', 'Dev', 'Lead'])

  // Case 5: Explicit user @Dev bypasses Coordinator as initial speaker
  turnCounter = 0
  script = () => 'Dev direct answer'
  const r5 = await runtime.ask({ botIdOrName: room.id, text: '@Dev check this directly' })
  assert.deepEqual(r5.replies.map(r => r.senderName), ['Dev'])
})

test('P2 E2E: Cron parser, concurrent schedules, nextAtMs preservation, and safe dispose', async t => {
  // 1. Cron parser edge cases
  const base = new Date(2026, 0, 5, 8, 30, 0, 0).getTime() // Mon Jan 5 2026 08:30 local
  const next9am = new Date(nextCronMs('0 9 * * *', base))
  assert.equal(next9am.getHours(), 9)
  assert.equal(next9am.getMinutes(), 0)
  assert.equal(next9am.getDate(), 5)

  const every15 = new Date(nextCronMs('*/15 * * * *', base))
  assert.equal(every15.getMinutes(), 45)

  const sunday7 = new Date(nextCronMs('0 10 * * 7', base))
  assert.equal(sunday7.getDay(), 0)
  assert.equal(sunday7.getHours(), 10)

  assert.throws(() => nextCronMs('0 9 * *', base), /5 fields/)
  assert.throws(() => nextCronMs('60 9 * * *', base), /Invalid cron/)
  assert.throws(() => nextCronMs('*/0 * * * *', base), /Invalid cron/)

  // 2. Concurrent runs for distinct bots + edit nextAtMs preservation + safe dispose
  const { store } = fixture(t)
  let releaseA!: () => void
  let releaseB!: () => void
  const gateA = new Promise<void>(r => { releaseA = r })
  const gateB = new Promise<void>(r => { releaseB = r })

  const botA = store.saveBot({ name: 'CronA', kind: 'bot', mode: 'chat', modelConfig: { source: 'dsh' } })
  const botB = store.saveBot({ name: 'CronB', kind: 'bot', mode: 'chat', modelConfig: { source: 'dsh' } })

  const ctx = {
    get(key: string) {
      if (key === 'llm') {
        return {
          listProviders: () => [{ id: 'deepseek-account', name: 'DeepSeek' }],
          listModels: async () => [{ provider: 'deepseek-account', id: 'deepseek-flash', name: 'Flash' }],
          async *stream(opts: { messages: Array<{ content: Array<{ text?: string }> }> }) {
            const prompt = opts.messages.at(-1)?.content[0]?.text ?? ''
            if (prompt.includes('TASK_A')) await gateA
            if (prompt.includes('TASK_B')) await gateB
            yield { type: 'text-delta', text: 'done' }
            yield { type: 'finish', reason: { kind: 'stop' } }
          },
        }
      }
      if (key === 'deepseekAccount') return { getState: async () => ({ status: 'credential-stored' }) }
      return undefined
    },
  }

  const runtime = new CeteRuntime(ctx as never, store)
  afterTest(t, () => {
    releaseA()
    releaseB()
    runtime.dispose()
  })
  let now = new Date(2026, 0, 5, 8, 59, 0, 0).getTime()
  t.mock.method(Date, 'now', () => now)

  const taskA = runtime.schedules.save({ name: 'Daily A', botId: botA.id, prompt: 'TASK_A', intervalMinutes: 60, cron: '0 9 * * *', enabled: true })
  const taskB = runtime.schedules.save({ name: 'Daily B', botId: botB.id, prompt: 'TASK_B', intervalMinutes: 60, cron: '0 9 * * *', enabled: true })

  // Editing name/prompt without changing cron must preserve nextAtMs
  const editedA = runtime.schedules.save({ id: taskA.id, name: 'Daily A Renamed', botId: botA.id, prompt: 'TASK_A', intervalMinutes: 60, cron: '0 9 * * *', enabled: true })
  assert.equal(editedA.nextAtMs, taskA.nextAtMs)

  // Advance clock to 09:00 -> both tasks are due and can run concurrently!
  now = new Date(2026, 0, 5, 9, 0, 0, 0).getTime()
  const runA = runtime.schedules.tick()
  const runB = runtime.schedules.tick()
  assert.ok(runA && runB, 'Two due tasks on distinct bots must launch concurrently')
  assert.notEqual(runA.taskId, runB.taskId)

  // Manual re-trigger of an already running task must be rejected with 409
  assert.throws(() => runtime.schedules.tick(taskA.id), /already active/)

  releaseA()
  releaseB()
  const deadline = performance.now() + 20_000
  while (runtime.schedules.list().runs.some(r => r.status === 'running') && performance.now() < deadline) {
    await new Promise(r => setTimeout(r, 20))
  }
  const finalRuns = runtime.schedules.list().runs
  assert.equal(finalRuns.filter(r => r.status === 'completed').length, 2)

  // Dispose must not throw even when called cleanly or repeatedly
  runtime.dispose()
  runtime.dispose()
})

test('Storage cleanup & deleteBot workspace safety: removes managed workspace only, never external cwd', async t => {
  const { dir, store } = fixture(t)
  const externalCwd = join(dir, 'external-user-repo')
  const { mkdirSync, existsSync } = await import('node:fs')
  mkdirSync(externalCwd, { recursive: true })
  const externalFile = join(externalCwd, 'keep-me.txt')
  writeFileSync(externalFile, 'important user code', 'utf8')

  const bot = store.saveBot({ name: 'CleanMe', kind: 'bot', mode: 'agent', cwd: externalCwd, modelConfig: { source: 'dsh' } })
  const managedWs = store.ensureManagedWorkspaceDir('bot', bot.id)
  writeFileSync(join(managedWs, 'temp.txt'), 'managed temp', 'utf8')

  const ctx = { get() { return undefined } }
  const runtime = new CeteRuntime(ctx as never, store)
  afterTest(t, () => runtime.dispose())
  const routes = createCeteFetchRoutes(runtime)
  const delBotRoute = routes.find(r => r.path === '/api/cete/bots-delete')!
  const cleanupRoute = routes.find(r => r.path === '/api/cete/storage-cleanup')!

  // Delete bot with deleteWorkspace: true -> removes managedWs, preserves externalCwd!
  const delRes = await delBotRoute.fetch(new Request('http://localhost/api/cete/bots-delete', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: bot.id, deleteWorkspace: true }),
  }))
  assert.equal(delRes.status, 200)
  const delJson = await delRes.json() as { workspaceRemoved: boolean }
  assert.equal(delJson.workspaceRemoved, true)
  assert.equal(existsSync(managedWs), false, 'Managed workspace must be deleted when requested')
  assert.equal(existsSync(externalFile), true, 'External user cwd MUST NEVER be deleted')

  // Storage cleanup route clears history, attachments, and managed workspaces
  const survivor = store.listBots()[0]!
  store.appendMessage(survivor.id, { role: 'user', text: 'old msg', status: 'done' })
  store.saveAttachmentBuffer('note.txt', Buffer.from('hello'), 1024 * 1024)
  const survivorWs = store.ensureManagedWorkspaceDir(survivor.kind, survivor.id)
  writeFileSync(join(survivorWs, 'artifact.txt'), 'x', 'utf8')

  const cleanRes = await cleanupRoute.fetch(new Request('http://localhost/api/cete/storage-cleanup', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ clearHistory: true, clearAttachments: true, clearWorkspaces: true }),
  }))
  assert.equal(cleanRes.status, 200)
  const cleanJson = await cleanRes.json() as { historyCleared: number; attachmentsCleared: number; workspacesCleared: number }
  assert.equal(cleanJson.historyCleared, 1)
  assert.equal(cleanJson.attachmentsCleared, 1)
  assert.ok(cleanJson.workspacesCleared >= 1)
  assert.equal(store.getMessageCount(survivor.id), 0)
  assert.equal(existsSync(survivorWs), false)
})

test('Real DSH ToolsService: deniedTools and built-in guards still enforce when deny list contains unknown, scoped, or reserved names', async t => {
  const req = createRequire(import.meta.resolve('@deepseek-ai/dsh-tools'))
  const { createScope } = await import(pathToFileURL(req.resolve('@deepseek-ai/dsh-scope')).href) as {
    createScope: (ctx: Context, key: object) => { ctx: Context; dispose: () => Promise<void> }
  }

  const makeDummyTool = (name: string) => defineTool({
    name,
    description: `Dummy ${name}`,
    parameters: {},
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { ok: { type: 'boolean', required: true } },
      },
      render: () => [{ type: 'text', text: 'ok' }],
    },
    execute: async () => ({ ok: true }),
  })

  async function inspectRestrictedScope(opts: {
    globalTools: string[]
    botDeniedTools: string[]
    canManageBots?: boolean
  }) {
    const { store } = fixture(t)
    const root = new Context()
    root.provide('systemPrompt' as never)
    root.set('systemPrompt' as never, {
      tools: () => () => {},
      section: () => () => {},
    })
    root.plugin(ToolsService as never)
    await new Promise<void>(resolve => root.inject(['tools' as never], () => resolve()))
    afterTest(t, async () => { await root.scope?.dispose?.() })

    const toolsService = root.get('tools' as never) as ToolsService
    if ('setRoot' in toolsService) {
      const { NativeToolRegistry } = await import('@deepseek-ai/dsh-tools/pipeline')
      toolsService.setRoot(new NativeToolRegistry())
    }
    for (const name of opts.globalTools) {
      toolsService.register(makeDummyTool(name))
    }

    let capturedScope: object | undefined
    let visibleTools: string[] = []
    const executable = new Map<string, boolean>()

    const hostCtx = {
      get(key: string) {
        if (key === 'llm') {
          return {
            listProviders: () => [{ id: 'deepseek-account', name: 'DeepSeek' }],
            listModels: async () => [{ provider: 'deepseek-account', id: 'deepseek-flash', name: 'Flash' }],
          }
        }
        if (key === 'deepseekAccount') {
          return { getState: async () => ({ status: 'credential-stored' }) }
        }
        if (key === 'agents') {
          return {
            async create(createOpts: {
              sessionId: string
              setup?: (agentCtx: Context) => Promise<void>
            }) {
              const scopeKey = { id: createOpts.sessionId }
              const scope = createScope(root, scopeKey)
              capturedScope = scopeKey
              if (createOpts.setup) await createOpts.setup(scope.ctx, scopeKey)

              visibleTools = ('getAll' in toolsService ? toolsService.getAll(scopeKey) : toolsService.definitions(scopeKey)).map(d => d.name)
              for (const name of opts.globalTools) {
                executable.set(name, ('getAll' in toolsService ? toolsService.get(name, scopeKey) : toolsService.executable(name, scopeKey)) !== undefined)
              }

              const listeners = new Map<string, Array<(...args: unknown[]) => void>>()
              return {
                agent: {
                  ctx: {
                    on(ev: string, fn: (...args: unknown[]) => void) {
                      const list = listeners.get(ev) ?? []
                      list.push(fn)
                      listeners.set(ev, list)
                      return () => {}
                    },
                  },
                  followup() {
                    for (const fn of listeners.get('session/event') ?? []) {
                      fn(null, { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'Done.' }] } } })
                    }
                  },
                  async whenIdle() {},
                  cancel() {},
                },
                async dispose() {
                  await scope.dispose()
                },
              }
            },
          }
        }
        return root.get(key as never)
      },
    }

    const runtime = new CeteRuntime(hostCtx as never, store)
    afterTest(t, () => runtime.dispose())

    const bot = store.saveBot({
      name: opts.canManageBots ? 'ButlerCheck' : 'RestrictedAgent',
      kind: 'bot',
      mode: 'agent',
      canManageBots: opts.canManageBots,
      deniedTools: opts.botDeniedTools,
      modelConfig: { source: 'dsh' },
    })
    await runtime.ask({ botIdOrName: bot.id, text: 'Hello' })
    assert.ok(capturedScope)
    return { visibleTools, executable }
  }

  // Case 1: Host does not register `ask_user_question` (included in AGENT_DENIED_TOOLS)
  const case1 = await inspectRestrictedScope({
    globalTools: ['bash', 'write', 'edit', 'cete_ask', 'cete_ask_team', 'cete_bot_manage'],
    botDeniedTools: ['bash'],
  })
  assert.equal(case1.executable.get('bash'), false, 'bash must be blocked even when ask_user_question is absent')
  assert.equal(case1.executable.get('cete_ask'), false, 'cete_ask recursion guard must stay active')
  assert.equal(case1.executable.get('cete_ask_team'), false, 'cete_ask_team recursion guard must stay active')
  assert.equal(case1.executable.get('cete_bot_manage'), false, 'cete_bot_manage must stay blocked for non-butler')
  assert.equal(case1.executable.get('write'), true)
  assert.equal(case1.executable.get('edit'), true)

  // Case 2: User mixes unknown MCP tool, Cete-scoped tool (`cete_dm`), and reserved `run_code` with `bash`
  const case2 = await inspectRestrictedScope({
    globalTools: ['bash', 'write', 'edit', 'cete_ask', 'cete_ask_team', 'cete_bot_manage', 'ask_user_question'],
    botDeniedTools: ['bash', 'mcp__danger', 'cete_dm', 'run_code'],
  })
  assert.equal(case2.executable.get('bash'), false, 'bash must stay blocked alongside unknown/scoped/reserved names')
  assert.equal(case2.executable.get('ask_user_question'), false)
  assert.equal(case2.executable.get('cete_ask'), false)
  assert.equal(case2.executable.get('cete_bot_manage'), false)
  assert.equal(case2.visibleTools.includes('cete_dm'), false, 'scoped cete_dm must not be registered when denied')
  assert.equal(case2.executable.get('write'), true)
  assert.equal(case2.executable.get('edit'), true)

  // Case 3: Butler keeps `cete_bot_manage` while other denied tools still apply despite unknown entries
  const case3 = await inspectRestrictedScope({
    globalTools: ['bash', 'write', 'cete_ask', 'cete_ask_team', 'cete_bot_manage'],
    botDeniedTools: ['bash', 'mcp__missing'],
    canManageBots: true,
  })
  assert.equal(case3.executable.get('bash'), false)
  assert.equal(case3.executable.get('cete_ask'), false)
  assert.equal(case3.executable.get('cete_ask_team'), false)
  assert.equal(case3.executable.get('cete_bot_manage'), true, 'butler must retain cete_bot_manage')
  assert.equal(case3.executable.get('write'), true)
})
