import assert from 'node:assert/strict'
import test from 'node:test'
import { CeteRuntime, CeteStore } from '../packages/dsh-plugin/lib/index.js'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { officialPrice } from '../packages/core/src/usage.ts'

test('legacy UTC receipts stay intact and new session totals, calendar and budgets share a local day', t => {
  const dir = testTempDir(t, 'cete-usage-')
  const before = new DatabaseSync(join(dir, 'tasks.sqlite'))
  before.exec(`CREATE TABLE cete_usage(day TEXT, bot TEXT, room TEXT, task TEXT, chain TEXT, kind TEXT, model TEXT,
    input INTEGER, cached INTEGER, output INTEGER, cost REAL, saved REAL, missing INTEGER);
    INSERT INTO cete_usage VALUES('2026-02-28','b','','','','agent','a/b',7,0,3,1,0,0)`)
  before.close()
  const local = new Date(2026, 2, 1, 0, 5)
  t.mock.timers.enable({ apis: ['Date'], now: local })
  const runtime = trackDisposable(t, new CeteRuntime({ get: () => undefined } as never, new CeteStore(dir, { seedDefaults: false })))
  const ledger = runtime.usage
  ledger.change({ budget: { scope: '*', period: 'month', limit: .5, block: true } })
  ledger.change({ price: { model: 'a/b', input: 1, cached: 0, output: 0 } })
  const meter = ledger.meter({ source: 'dsh', provider: 'a', model: 'b' }, { session: 'work', kind: 'chat' })
  meter()({ inputTokens: 500000, outputTokens: 1 })
  assert.throws(() => meter(), /预算/)
  const report = ledger.report('all')
  assert.ok(report.legacyDates)
  assert.equal(report.firstSessionDay, '2026-03-01')
  assert.equal(report.groups.session.length, 1)
  assert.equal(report.groups.session[0]?.label, 'work')
  assert.equal(report.calendar.length, 2)
  assert.equal(ledger.report('2026-02-28').totals.input, 7)
  assert.equal(ledger.report('month').totals.cost, .5)
  assert.equal(ledger.report('today').trend[0]?.tokens, 500001)
  // The order of models, and so their colors, does not depend on the period.
  runtime.tasks.database.prepare("INSERT INTO cete_usage(day,kind,model,input,cached,output,saved,missing) VALUES('2026-01-05','chat','a/older',900000,0,0,0,0)").run()
  assert.deepEqual(ledger.report('today').topModels, ['a/older', 'a/b'])
  assert.deepEqual(ledger.report('all').topModels, ['a/older', 'a/b'])
})

test('DeepSeek pricing distinguishes UTC peaks, weekends, aliases and unpriced providers', () => {
  const weekday = new Date('2026-12-14T01:00:00Z')
  assert.equal(officialPrice('deepseek-official/deepseek-flash', weekday)?.cached, .006)
  assert.equal(officialPrice('deepseek-official/deepseek-v4-flash', new Date('2026-12-14T04:00:00Z'))?.input, .15)
  assert.equal(officialPrice('deepseek-official/deepseek-v4-pro', new Date('2026-12-13T07:00:00Z'))?.output, 1.98)
  assert.equal(officialPrice('custom/deepseek-flash', weekday), undefined)
})

test('Usage snapshots preserve costs and enforce shared room budgets without blocking unrelated calls', t => {
  const dir = testTempDir(t, 'cete-usage-')
  const open = () => trackDisposable(t, new CeteRuntime({ get: () => undefined } as never, new CeteStore(dir, { seedDefaults: false })))
  const first = open()
  const second = open()
  const route = { source: 'dsh' as const, model: 'demo', provider: 'test' }
  const scope = { kind: 'chat', room: 'room', bot: 'a' }
  const meter = first.usage.meter(route, scope)
  const price = { model: 'test/demo', input: 1, cached: .5, output: 2 }
  first.usage.change({ price })
  second.usage.change({ budget: { scope: 'room', period: 'day', limit: 1, block: true } })
  meter()({ inputTokens: 400000, cacheReadTokens: 400000, outputTokens: 100000 })
  assert.equal(second.tasks.inbox.list().length, 1)
  second.usage.change({ price: { ...price, input: 2 } })
  meter()({ inputTokens: 100000, outputTokens: 0 })
  const report = second.usage.report('week')
  assert.equal(report.totals.cost, 1)
  assert.equal(report.totals.saved, .2)
  assert.equal(report.groups.bot[0]?.input, 500000)
  assert.equal(report.groups.room[0]?.cached, 400000)
  assert.equal(second.tasks.inbox.list().length, 2)
  assert.throws(() => second.usage.meter(route, scope)(), /预算/)
  first.usage.meter(route, { ...scope, room: 'other' })()()
  assert.equal(first.usage.report('today').totals.missing, 1)
  assert.throws(() => second.usage.change({ price: { ...price, cached: -1 } }))
  first.usage.change({ budget: { scope: 'room', period: 'day', limit: 0, block: false } })
  assert.doesNotThrow(() => meter())
})

test('OpenAI-compatible cached prompt is counted once and task budgets reset for each task', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-usage-stream-'), { seedDefaults: false })
  const runtime = trackDisposable(t, new CeteRuntime({ get: () => undefined } as never, store, { backgroundModelMode: 'off' }))
  const bot = store.saveBot({ kind: 'bot', name: 'Demo', mode: 'chat', modelConfig: {
    source: 'custom', model: 'test', baseUrl: 'https://example.com/v1',
  } })
  t.mock.method(globalThis, 'fetch', async () => new Response('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: {"usage":{"prompt_tokens":100,"completion_tokens":5,"prompt_tokens_details":{"cached_tokens":70}}}\n\ndata: [DONE]\n\n',
    { headers: { 'content-type': 'text/event-stream' } }))
  await runtime.ask({ botIdOrName: bot.id, text: 'sample' })
  const { totals } = runtime.usage.report('all')
  assert.equal(totals.input, 30)
  assert.equal(totals.cached, 70)
  assert.equal(totals.output, 5)
  assert.equal(totals.unknown, 1)
  runtime.usage.change({ price: { model: 'custom/test', input: 1, cached: 0, output: 1 } })
  runtime.usage.change({ budget: { scope: '*', period: 'task', limit: .01, block: true } })
  const task = (id: string) => runtime.usage.meter({ source: 'custom', provider: 'custom', model: 'test' }, { kind: 'task', task: id })()
  task('first')({ inputTokens: 10000, outputTokens: 0 })
  assert.throws(() => task('first'), /预算/)
  assert.doesNotThrow(() => task('second'))
})
