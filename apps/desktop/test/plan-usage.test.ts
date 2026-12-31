import './plan-fixture.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { connectedPlans, limitAmount, limitLevel, tightestLimit } from '@cete/contracts/plan-limits.ts'
import { antigravityWindows } from '../official/plans/antigravity/index.ts'
import { quotaReader } from '../src/plugins/quota.ts'

test('Antigravity retains only quota windows, including zero and missing reset dates', () => {
  const reset = '2030-01-01T00:00:00Z'
  const buckets = [
    { name: 'Weekly Limit Remaining', remaining_fraction: 0, reset_time: reset, description: 'private' },
    { name: 'Five Hour Limit Remaining', remaining_fraction: 0.375, reset_time: 'invalid' },
    { name: 'sk-fakefixture1234567890', remaining_fraction: 1 },
    { name: 'unsafe\ntext', remaining_fraction: 1 },
    ...[-1, 4, '1', NaN, null].map(remaining_fraction => ({ name: 'bad', remaining_fraction })),
  ]
  const groups = ['Gemini Models', 'private@example.org', '  '].map(name => ({ name, buckets }))
  const command = { name: 'usage', data: { groups } }
  assert.deepEqual(antigravityWindows({ command }), [
    { group: 'Gemini Models', name: 'Weekly Limit Remaining', remaining: 0, resetAt: Date.parse(reset) },
    { group: 'Gemini Models', name: 'Five Hour Limit Remaining', remaining: 37.5 },
  ])
  for (const value of [null, {}, { command: { ...command, name: 'other' } }, { command: { name: 'usage', data: {} } }]) {
    assert.equal(antigravityWindows(value), undefined)
  }
})

test('Usage reads are allowlisted, coalesced, and retried only after the cache expires', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  const calls: string[] = []
  const read = quotaReader(async source => {
    calls.push(source)
    if (source === 'codex') throw Error('offline')
    return [{ group: 'example', name: 'weekly', remaining: 1 }]
  })
  for (const id of ['__proto__', 'codex.exe', null, {}, 'unknown']) assert.equal(read(id), undefined)
  assert.equal(read('antigravity'), read('antigravity'))
  assert.equal(await read('codex'), undefined)
  await read('codex')
  assert.deepEqual(calls, ['antigravity', 'codex'])
  t.mock.timers.tick(60_000)
  await read('codex')
  assert.deepEqual(calls, ['antigravity', 'codex', 'codex'])
})

test('A connected plan shows the limit that runs out first', () => {
  const past = Date.now() - 1000
  const rows = [{ group: 'a', name: '5h', remaining: 64 }, { group: 'a', name: 'week', remaining: 22 }, { group: 'a', name: 'old', remaining: 0, resetAt: past }]
  assert.equal(tightestLimit(rows)?.name, 'week')
  assert.equal(tightestLimit([rows[2]!]), undefined)
  assert.equal(tightestLimit(null), undefined)
  assert.deepEqual([31, 30, 10, 0].map(limitLevel), [undefined, 'low', 'out', 'out'])
  assert.deepEqual([0, 0.4, 37.9].map(limitAmount), ['0%', '<1%', '37%'])
  assert.deepEqual(connectedPlans({ chatgpt: { active: 'one' }, antigravity: { connected: true } }, true), ['codex', 'antigravity'])
  assert.deepEqual(connectedPlans({ chatgpt: { active: 'one' }, antigravity: { connected: true } }, false), [])
})
