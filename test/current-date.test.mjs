import test from 'node:test'
import assert from 'node:assert/strict'
import { CeteRuntime, CeteStore } from '../packages/core/src/host.ts'
import { deliveryHost } from './fixtures/delivery-host.mjs'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

const date = /Current local date: (\d{4}-\d\d-\d\d) \((\w+)/

function chatHost(t, reply = () => undefined) {
  const store = new CeteStore(testTempDir(t, 'cete-date-'), { seedDefaults: false })
  const systems = []
  const llm = {
    listProviders: () => [{ id: 'mock', models: [{ id: 'm', name: 'm' }], available: true }],
    async *stream(request) {
      systems.push(request.system)
      const call = reply(request)
      if (call) yield { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'call-1', ...call } }
      else yield { type: 'text-delta', index: 0, text: '好的。' }
      yield { type: 'finish', reason: { kind: call ? 'tool-calls' : 'stop' } }
    },
  }
  const runtime = trackDisposable(t, new CeteRuntime({ get: k => k === 'llm' ? llm : undefined }, store, { backgroundModelMode: 'off' }))
  const add = (name, extra) => store.saveBot({ name, kind: 'bot', mode: 'chat', systemPrompt: `You are ${name}.`,
    modelConfig: { source: 'dsh', provider: 'mock', model: 'm' }, ...extra })
  return { store, runtime, systems, add }
}

test('Chat turns carry the local date and pick up a new day', async t => {
  const { runtime, systems, add } = chatHost(t)
  const bot = add('Mika')
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 31, 23, 59) })
  await runtime.ask({ botIdOrName: bot.id, text: '今天几号？' })
  assert.deepEqual(date.exec(systems.at(-1)).slice(1), ['2026-12-31', 'Thursday'])
  t.mock.timers.setTime(new Date(2027, 0, 1, 0, 1).getTime())
  await runtime.ask({ botIdOrName: bot.id, text: '今天几号？' })
  assert.deepEqual(date.exec(systems.at(-1)).slice(1), ['2027-01-01', 'Friday'])
})

test('Room members and consulted teammates get the date once', async t => {
  const { store, runtime, systems, add } = chatHost(t, request =>
    request.system.includes('You are Ann.') && request.tools?.some(tool => tool.name === 'cete_dm') &&
    !request.messages.some(m => m.role === 'tool')
      ? { name: 'cete_dm', arguments: JSON.stringify({ bot: 'Ben', message: '明天开放吗？' }) } : undefined)
  const ann = add('Ann'), ben = add('Ben')
  const room = store.saveBot({ kind: 'room', name: 'Team', memberIds: [ann.id, ben.id], roomMode: 'once' })
  await runtime.ask({ botIdOrName: ann.id, text: '帮我问问 Ben' })
  assert.ok(systems.some(s => s.includes('[Private Teammate DM Context]')))
  await runtime.ask({ botIdOrName: room.id, text: '@Ann @Ben 明天有什么安排？' })
  assert.ok(systems.some(s => s.includes('[Room Context]')))
  for (const system of systems) assert.equal(system.split('Current local date:').length, 2, system)
})

test('A custom endpoint and an agent with tools get the date once', async t => {
  const { runtime, add } = chatHost(t)
  const sent = []
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    sent.push(JSON.parse(init.body))
    return new Response('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n',
      { headers: { 'content-type': 'text/event-stream' } })
  })
  const custom = add('Custom', { modelConfig: { source: 'custom', model: 'fixture', baseUrl: 'https://example.com/v1', apiKey: 'test' } })
  await runtime.ask({ botIdOrName: custom.id, text: '今天几号？' })
  assert.match(sent[0].messages[0].content, date)

  const agentSystems = []
  const agent = deliveryHost(testTempDir(t, 'cete-date-agent-'), async ({ system }) => { agentSystems.push(system); return 'ready' })
  trackDisposable(t, agent.runtime)
  const worker = agent.store.saveBot({ name: 'Worker', mode: 'agent' })
  await agent.runtime.ask({ botIdOrName: worker.id, text: '今天几号？' })
  assert.equal(agentSystems.length, 1)
  assert.equal(agentSystems[0].split('Current local date:').length, 2)
})
