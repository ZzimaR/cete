import './plan-fixture.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { CHATGPT_LIMIT } from '../official/plans/chatgpt/responses.ts'
import { ModelClient } from '../src/runtime/providers.ts'

const code = 'subscription_sharing_usage_limit_exceeded'
const completed = () => new Response('data: {"type":"response.completed"}\n\n')
const limited = new RegExp(CHATGPT_LIMIT)

function fixture() {
  const chatGPT = { active: 'one', accounts: [], models: [] }
  let access = 0
  const client = new ModelClient(() => ({ provider: 'chatgpt', model: 'alpha', maxToolSteps: 4, reasoningEffort: 'off',
    enabledModels: { chatgpt: ['alpha', 'beta'] }, planStates: { chatgpt: chatGPT } }), () => assert.fail('Unexpected API key'),
  async () => { access++; return 'fixture-token' })
  const run = (model = 'alpha') => Array.fromAsync(client.stream({ messages: [], model }))
  return { client, chatGPT, run, accesses: () => access }
}

test('ChatGPT pauses all models for the limited account only until explicit refresh', async t => {
  const { client, chatGPT, run, accesses } = fixture()
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    new Response('data: ' + JSON.stringify({ type: 'response.failed', response: { error: { code } } }) + '\n\n'))
  await assert.rejects(run(), /恢复后刷新模型/)
  fetch.mock.mockImplementation(completed)
  await assert.rejects(run('beta'), limited)
  assert.equal(accesses(), 1)
  chatGPT.active = 'two'
  await run()
  client.resetPlan('chatgpt', 'two', 'refresh')
  chatGPT.active = 'one'
  await assert.rejects(run(), limited)
  assert.equal(fetch.mock.callCount(), 2)
  client.resetPlan('chatgpt', 'one', 'refresh')
  await run()
  assert.equal(fetch.mock.callCount(), 3)
})

test('A plain 429 does not suspend the plan. Explicit retry times permit a later request without automatic retries', async t => {
  const { run } = fixture()
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 429 }))
  await assert.rejects(run(), /请求过于频繁/)
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  for (const hint of [{ resets_in_seconds: 10 }, { retry: '10' }, { resets_at: (now + 30_000) / 1000 }]) {
    fetch.mock.mockImplementation(async () => Response.json({ error: { code, ...hint } },
      { status: 429, headers: hint.retry ? { 'Retry-After': hint.retry } : {} }))
    await assert.rejects(run(), /可重试时间/)
    now += 9999
    await assert.rejects(run('beta'), limited)
    now++
  }
  assert.equal(fetch.mock.callCount(), 4)
  fetch.mock.mockImplementation(completed)
  await run()
})

test('ChatGPT logout cancels only that registration and clears its suspension', async t => {
  const { client, chatGPT, run } = fixture()
  const started = Promise.withResolvers<void>()
  const fetch = t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
    started.resolve()
    return new Promise<Response>((_, reject) => options.signal!.addEventListener('abort', () => reject(options.signal!.reason)))
  })
  const pending = run()
  await started.promise
  chatGPT.active = 'two'
  fetch.mock.mockImplementation(async () => Response.json({ error: { code } }, { status: 429 }))
  await assert.rejects(run(), limited)
  client.resetPlan('chatgpt', 'one', 'logout')
  await assert.rejects(pending, { name: 'AbortError' })
  fetch.mock.mockImplementation(completed)
  await assert.rejects(run(), limited)
  client.resetPlan('chatgpt', 'two', 'logout')
  await run()
  assert.equal(fetch.mock.callCount(), 3)
})

test('Concurrent ChatGPT requests recheck a new limit after waiting for credentials', async t => {
  const waiting = Promise.withResolvers<string>()
  const client = new ModelClient(() => ({ provider: 'chatgpt', model: 'alpha', maxToolSteps: 4, reasoningEffort: 'off',
    planStates: { chatgpt: { active: 'one', accounts: [], models: [] } } }), () => '', async () => {
    if (++count === 1) return waiting.promise
    return 'fixture-token'
  })
  let count = 0
  const run = () => Array.fromAsync(client.stream({ messages: [] }))
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ error: { code } }, { status: 429 }))
  const pending = run()
  await assert.rejects(run(), limited)
  waiting.resolve('fixture-token')
  await assert.rejects(pending, limited)
  assert.equal(fetch.mock.callCount(), 1)
})

test('A late error from before a manual refresh cannot suspend the refreshed session', async t => {
  const { client, run } = fixture()
  const started = Promise.withResolvers<void>()
  const waiting = Promise.withResolvers<Response>()
  const fetch = t.mock.method(globalThis, 'fetch', () => {
    started.resolve()
    return waiting.promise
  })
  const pending = run()
  await started.promise
  client.resetPlan('chatgpt', 'one', 'refresh')
  waiting.resolve(Response.json({ error: { code } }, { status: 429 }))
  await assert.rejects(pending, limited)
  fetch.mock.mockImplementation(completed)
  await run()
  assert.equal(fetch.mock.callCount(), 2)
})
