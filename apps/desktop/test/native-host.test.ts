import assert from 'node:assert/strict'
import test from 'node:test'
import { CeteRuntime, CeteStore, createCeteFetchRoutes, registerCeteTools } from '../lib/test-runtime.mjs'
import { testTempDir, trackDisposable } from '../../../test/fixtures/cleanup.ts'
import type { ToolDefinition } from '@cete/core/tools'

test('native history validates arguments before storage, bounds reads and respects expired scopes', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-native-'), { seedDefaults: false })
  const tools = new Map<string, ToolDefinition>()
  const ctx = {
    get: () => undefined,
    tools: { register(tool: ToolDefinition) { tools.set(tool.name, tool); return () => tools.delete(tool.name) } },
  }
  const runtime = trackDisposable(t, new CeteRuntime(ctx, store, { backgroundModelMode: 'off' }))
  registerCeteTools(ctx, runtime)
  const bot = store.saveBot({ name: 'Test', mode: 'agent' })
  const history = tools.get('cete_history')!
  const run = (args: unknown, actor = 'test') => history.execute(args, {
    name: history.name, callId: 'test', arguments: args, signal: new AbortController().signal, agent: { id: actor },
  })
  const lookup = t.mock.method(store, 'requireBot')
  for (const input of [{}, { bot: 1 }, { bot: bot.id, limit: '3' }, { bot: bot.id, full: 'no' }]) {
    await assert.rejects(run(input), { code: 'INVALID_ARGS' })
  }
  assert.equal(lookup.mock.callCount(), 0)
  await assert.rejects(run({ bot: bot.id }, 'cete-expired'), { code: 'CETE_INVALID_ARGS' }, 'an unbound Cete agent must not read history')
  const session = store.createSession(bot.id, { title: 'Work' })
  t.mock.method(runtime, 'historyScope', (id: string) => id === 'test' ? { targetId: bot.id, sessionId: session.id } : undefined)
  const read = t.mock.method(store, 'getMessages')
  await run({ bot: bot.id, extra: true })
  await run({ bot: bot.id, limit: 250 })
  assert.deepEqual(read.mock.calls.map(call => call.arguments[1].limit), [12, 100])

  const route = createCeteFetchRoutes(runtime).find(item => item.path === '/api/cete/tasks')!
  for (const body of ['null', '[]', 'true', '{']) {
    const response = await route.fetch(new Request('cete://app/api/cete/tasks', { method: 'POST', body }))
    assert.equal(response.status, 400)
  }
})
