import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HarnessError } from '@deepseek-ai/dsh-llm'
import { apply, CeteError, CeteRuntime, CeteStore, registerCeteTools } from '../packages/dsh-plugin/lib/index.js'
import type { LlmRuntime } from '../packages/core/src/turns/protocol.ts'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'
import { deliveryHost } from './fixtures/delivery-host.mjs'

test('plugin binds scoped host approvals to the original call and cancels late host consent', async t => {
  const observed: string[] = []
  const { store, runtime } = deliveryHost(testTempDir(t, 'cete-approval-bridge-'), async ({ tool, requestApproval }) => {
    await tool('example', { path: 'review.md', text: 'sk-' + 'x'.repeat(24) }, async () => {
      const details = { toolName: 'example', callId: '1', displayReason: { zh: '检查', en: 'Check' } }
      observed.push(await requestApproval(details, async () => 'unavailable'))
      const controller = new AbortController()
      observed.push(await requestApproval({ ...details, signal: controller.signal }, async () => {
        controller.abort()
        return 'allowed-once'
      }))
    })
    return 'Done'
  })
  trackDisposable(t, runtime)
  const bot = store.saveBot({ name: 'Approval check', mode: 'agent' })
  runtime.approvals.markSeen()
  const views = []
  runtime.approvals.onPending(item => {
    views.push(item)
    runtime.approvals.decide(item.id, 'allow')
  })
  await runtime.ask({ botIdOrName: bot.id, text: 'Check' })
  assert.deepEqual(observed, ['allowed-once', 'cancelled'])
  assert.equal(views.length, 1)
  assert.equal(views[0].botId, bot.id)
  assert.equal(views[0].path, 'review.md')
  assert.match(views[0].detail, /REDACTED/)
  assert.equal(views[0].reason.en, 'Check')
})

test('DSH Chat retains SDK message identity and source across a tool call', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-turn-protocol-'), { seedDefaults: false })
  const model = { provider: 'local', id: 'fixture', name: 'Fixture' }
  const calls: Parameters<LlmRuntime['stream']>[0][] = []
  const llm: LlmRuntime = {
    listProviders: () => [{ id: model.provider, name: 'Local' }],
    listModels: () => [model],
    async *stream(input) {
      if (input.system?.includes('Primary role.')) {
        calls.push({ ...input, messages: input.messages.slice() })
        if (calls.length === 1) {
          yield { type: 'block-end', index: 0, block: {
            type: 'tool-call', id: 'call-1', name: 'cete_dm', arguments: '{"bot":"Teammate","message":"Check status"}',
          } }
        } else {
          yield { type: 'text-delta', text: 'Done' }
        }
      } else {
        yield { type: 'text-delta', text: 'Task is ready.' }
      }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const ctx = { get: (name: string) => name === 'llm' ? llm : undefined }
  const runtime = trackDisposable(t, new CeteRuntime(ctx as never, store, { backgroundModelMode: 'off' }))
  store.saveBot({ name: 'Teammate', kind: 'bot', mode: 'chat' })
  const primary = store.saveBot({
    name: 'Primary', kind: 'bot', mode: 'chat', systemPrompt: 'Primary role.',
    modelConfig: { source: 'dsh', provider: model.provider, model: model.id, reasoningEffort: 'high' },
  })
  const output = await runtime.ask({ botIdOrName: primary.id, text: 'Check with Teammate.' })

  assert.equal(output.replies[0]?.text, 'Done')
  assert.equal(calls.length, 2)
  assert.equal(calls[0]!.reasoningEffort, 'high')
  const messages = calls[1]!.messages
  assert.deepEqual(messages.map(message => message.role), ['user', 'assistant', 'tool'])
  assert.deepEqual(messages.map(message => Reflect.get(message, 'source')), [
    { kind: 'user' },
    { kind: 'model', provider: model.provider, model: model.id },
    { kind: 'tool', callId: 'call-1' },
  ])
  const ids = messages.map(message => Reflect.get(message, 'id'))
  assert.ok(ids.every(id => typeof id === 'string' && id.length))
  assert.equal(new Set(ids).size, messages.length)
  assert.equal(Reflect.get(calls[0]!.messages[0]!, 'id'), ids[0])
  assert.ok(messages.every(message => Object.isFrozen(message) && Object.isFrozen(message.content)))
  const result = messages[2]
  assert.ok(result?.role === 'tool')
  assert.deepEqual(result.content, [{ type: 'text', text: '[Reply from Teammate]:\nTask is ready.' }])
  assert.equal(result.toolCallId, 'call-1')
})

test('plugin keeps host error identity for middleware and invalid tool arguments', async t => {
  const denied = new CeteError('Restricted', 'CETE_INVALID_ARGS')
  assert.ok(denied instanceof HarnessError)
  assert.equal(denied.code, 'CETE_INVALID_ARGS')
  const store = new CeteStore(testTempDir(t, 'cete-dsh-errors-'), { seedDefaults: false })
  const tools = new Map<string, { execute: (input: unknown, context: object) => Promise<unknown> }>()
  const ctx = { tools: { register(tool: { name: string; execute: never }) { tools.set(tool.name, tool); return () => {} } } }
  const runtime = trackDisposable(t, new CeteRuntime(ctx as never, store))
  registerCeteTools(ctx as never, runtime)
  await assert.rejects(tools.get('cete_history')!.execute({ bot: 7 }, {}), error =>
    error instanceof HarnessError && error.code === 'INVALID_ARGS')
})

test('queued execution follows the Cordis execution scope and root effects clean up', t => {
  type Dispose = () => void
  type Effect = (start: () => Dispose) => void
  const rootEffects: Dispose[] = []
  const injections = new Map<string, (ctx: { effect: Effect }) => void>()
  const tools = new Set<string>()
  const ctx = {
    effect: (start: () => Dispose) => { rootEffects.push(start()) },
    inject: (deps: string[], mount: (scope: { effect: Effect }) => void) => { injections.set(deps.join(','), mount) },
    tools: {
      register(tool: { name: string }) {
        tools.add(tool.name)
        return () => { tools.delete(tool.name) }
      },
    },
  }
  t.after(() => { for (const dispose of rootEffects.reverse()) dispose() })
  const runtimeStarts = t.mock.method(CeteRuntime.prototype, 'startTaskRecovery')
  const runtimeStops = t.mock.method(CeteRuntime.prototype, 'stopTaskRecovery')
  apply(ctx as never, { dataDir: testTempDir(t, 'cete-dsh-lifecycle-') })

  assert.equal(tools.size, 8)
  assert.equal(runtimeStarts.mock.callCount(), 0)
  const mount = injections.get('agentLoop,agentPresets,llm')
  assert.ok(mount)
  const effects: Dispose[] = []
  const scope = { effect: (start: () => Dispose) => { effects.push(start()) } }
  mount(scope)
  const runtime = runtimeStarts.mock.calls[0]!.this as CeteRuntime
  const startSchedules = t.mock.method(runtime.schedules, 'start')
  const pauseSchedules = t.mock.method(runtime.schedules, 'pause')
  effects.pop()!()
  assert.equal(runtimeStops.mock.callCount(), 1)
  assert.equal(pauseSchedules.mock.callCount(), 1)

  mount(scope)
  assert.equal(runtimeStarts.mock.callCount(), 2)
  assert.equal(startSchedules.mock.callCount(), 1)
  effects.pop()!()
  for (const dispose of rootEffects.splice(0).reverse()) dispose()
  assert.equal(tools.size, 0)
  assert.equal(pauseSchedules.mock.callCount(), 3)
})
