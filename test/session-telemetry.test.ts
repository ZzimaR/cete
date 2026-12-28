import test from 'node:test'
import assert from 'node:assert/strict'
import { ReplyTelemetry, providerUsage } from '../packages/core/src/turns/telemetry.ts'
import { SessionHistory, type HistoryIO } from '../packages/core/src/sessions/history.ts'
import { generationRate, summarizeUsage } from '../packages/contracts/src/sessions/telemetry.ts'
import type { MessageRecord } from '../packages/contracts/src/types.ts'
import { CeteStore, CeteRuntime, createCeteFetchRoutes } from '../packages/dsh-plugin/lib/index.js'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

test('DeepSeek and compatible cache reads are part of the prompt, never counted twice', () => {
  for (const fields of [{ prompt_cache_hit_tokens: 6 }, { prompt_tokens_details: { cached_tokens: 6 } }]) {
    const counts = providerUsage({ prompt_tokens: 20, completion_tokens: 4, ...fields })
    assert.deepEqual(counts, { inputTokens: 14, outputTokens: 4, cacheReadTokens: 6 })
    const turn = new ReplyTelemetry()
    turn.finish(counts)
    assert.deepEqual(turn.result(), { inputTokens: 20, contextTokens: 20, outputTokens: 4, cacheReadTokens: 6 })
  }
  assert.equal(providerUsage({ prompt_tokens: 4, prompt_cache_hit_tokens: 9 }).cacheReadTokens, undefined)
  assert.equal(providerUsage({ prompt_tokens: 4 }).cacheReadTokens, undefined)
  assert.equal(providerUsage({ prompt_tokens: 4, prompt_cache_hit_tokens: 0 }).cacheReadTokens, 0)
})

test('tool loops sum usage while measuring the last prompt and only observed generation time', () => {
  const turn = new ReplyTelemetry()
  turn.delta(100); turn.delta(500)
  turn.finish({ inputTokens: 10, cacheReadTokens: 50, cacheWriteTokens: 4, outputTokens: 12 }, true)
  turn.delta(16_000); turn.delta(16_500)
  turn.finish({ inputTokens: 20, cacheReadTokens: 54, cacheWriteTokens: 3, outputTokens: 20 })
  const usage = turn.result(4096)
  assert.deepEqual(usage, { inputTokens: 141, cacheReadTokens: 104, cacheWriteTokens: 7, outputTokens: 32,
    contextTokens: 77, contextWindow: 4096, generatedTokens: 20, generationMs: 500 })
  assert.equal(generationRate(usage), 40)
})

test('missing counters and buffered streams stay unknown', () => {
  const turn = new ReplyTelemetry()
  assert.equal(turn.result(), undefined)
  turn.delta(1)
  turn.finish({ inputTokens: 40, cacheReadTokens: 15, outputTokens: 2 })
  assert.equal(generationRate(turn.result()), undefined)
  turn.delta(500); turn.delta(501)
  turn.finish({ inputTokens: 20, outputTokens: 5 })
  assert.equal(generationRate(turn.result()), undefined)
  assert.equal(turn.result()?.cacheReadTokens, undefined)
  turn.finish()
  assert.equal(turn.result()?.contextTokens, undefined)
  assert.equal(turn.result()?.incomplete, true)
})

test('session counters stay stable when older pages load or a changed cursor resets history', () => {
  const rows: MessageRecord[] = Array.from({ length: 8 }, (_, i) => ({
    id: 'm' + i, seq: i + 1, text: 'not returned in counters', timestampMs: i, role: 'bot', status: 'done',
    usage: { inputTokens: 10, outputTokens: 4, ...(i % 2 ? { cacheReadTokens: 3 } : {}) },
  }))
  rows[0]!.role = 'user'
  rows[1]!.status = 'error'
  delete rows[2]!.usage
  const history = new SessionHistory({ readMessages: () => rows } as HistoryIO)
  const options = { limit: 2, includeUsage: true }
  const latest = history.getMessagePage(options)
  assert.ok('earlierUsage' in latest && latest.earlierUsage)
  assert.equal(JSON.stringify(latest.earlierUsage).includes('not returned'), false)
  const totals = summarizeUsage(latest.messages, latest.earlierUsage)
  assert.deepEqual(totals, { replies: 6, unreported: 1, input: 50, output: 20,
    cached: 9, cacheInput: 30, inputReported: true, outputReported: true })
  const older = history.getMessagePage({ ...options, beforeSeq: 7 })
  assert.ok('earlierUsage' in older && older.earlierUsage)
  assert.deepEqual(summarizeUsage([...older.messages, ...latest.messages], older.earlierUsage), totals)
  rows.splice(3, 1)
  const reset = history.getMessagePage({ ...options, cursorId: 'missing', beforeSeq: 5 })
  assert.ok(reset.reset && 'earlierUsage' in reset)
  assert.deepEqual(summarizeUsage(reset.messages, reset.earlierUsage), summarizeUsage(rows))
})

test('chat telemetry agrees with the ledger and remains scoped to the named session', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-meter-'), { seedDefaults: false })
  const target = store.saveBot({ name: 'Pilot', mode: 'chat', kind: 'bot',
    systemPrompt: 'Answer clearly.', roleMemory: { enabled: true, content: 'Sensitive role note' } })
  const provider = 'example'
  const model = 'local'
  const services: Record<string, unknown> = {
    agentDefaultModel: { currentSelection: () => ({ provider, model }) },
    llm: {
      listProviders: () => [{ id: provider }],
      listModels: () => [{ id: model, name: model, provider, inputModalities: ['text'] }],
      resolveModelInfo: () => ({ context: { contextWindow: 32768 } }),
      stream: async function* () {
        yield { type: 'text-delta', index: 0, text: 'short reply' }
        yield { type: 'usage', usage: { inputTokens: 32, cacheReadTokens: 125, outputTokens: 4 } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  }
  const runtime = trackDisposable(t, new CeteRuntime({ get: (key: string) => services[key], effect() {} } as never, store,
    { backgroundModelMode: 'off' }))
  const session = store.createSession(target.id, { title: 'Private', contextMode: 'clean' })
  const ref = { targetId: target.id, sessionId: session.id }
  store.appendMessage(target.id, { role: 'bot', status: 'done', text: 'legacy', usage: { inputTokens: 700, outputTokens: 500 } })
  store.appendMessage(ref, { role: 'bot', status: 'done', text: 'prior', usage: { inputTokens: 15, outputTokens: 3 } })
  await runtime.ask({ botIdOrName: target.id, sessionId: session.id, text: 'Hello!' })
  const usage = store.getMessages(ref).at(-1)?.usage
  assert.equal(usage?.inputTokens, 157)
  assert.equal(usage?.contextTokens, 157)
  assert.equal(usage?.contextWindow, 32768)
  assert.equal(usage?.cacheReadTokens, 125)
  assert.equal(usage?.promptEstimate?.memory, 0)
  assert.ok(usage?.promptEstimate?.conversation)
  assert.doesNotMatch(JSON.stringify(usage), /Sensitive role note|Hello/)
  const totals = runtime.usage.report('all').totals
  assert.equal(totals.input + totals.cached, usage.inputTokens)
  assert.equal(totals.output, usage.outputTokens)
  const route = createCeteFetchRoutes(runtime).find(route => route.path === '/api/cete/messages')!
  const response = await route.fetch(new Request('http://localhost/api/cete/messages?limit=1&botId=' + target.id + '&sessionId=' + session.id))
  assert.equal(response.status, 200)
  const page = await response.json()
  assert.equal(page.earlierUsage.input, 15)
  assert.equal(summarizeUsage(page.messages, page.earlierUsage).input, 172)
})
