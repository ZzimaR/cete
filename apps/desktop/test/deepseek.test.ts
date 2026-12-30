import assert from 'node:assert/strict'
import test from 'node:test'
import { queryDeepSeekBalance } from '../src/plugins/deepseek.ts'

const key = 'sk-fixture-official'
const preferences = { credential: (id?: string) => id === 'deepseek-official' ? key : 'other-provider-key' }
const cny = { currency: 'CNY', total_balance: '120.0040', granted_balance: '5.00', extra: key }

test('Balance requests use only the saved official DeepSeek credential and return decimal totals per currency', async t => {
  const request = t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(url, 'https://api.deepseek.com/user/balance')
    assert.equal(options.method ?? 'GET', 'GET')
    assert.equal(options.redirect, 'error')
    assert.ok(options.signal instanceof AbortSignal)
    assert.equal(new Headers(options.headers).get('authorization'), 'Bearer ' + key)
    return Response.json({ is_available: false, balance_infos: [cny, { currency: 'USD', total_balance: '-0.02' }], info: key })
  })
  assert.deepEqual(await queryDeepSeekBalance({ credential: () => '' }), { status: 'missing' })
  assert.equal(request.mock.callCount(), 0)
  assert.deepEqual(await queryDeepSeekBalance(preferences), {
    status: 'ok', available: false, balances: [{ currency: 'CNY', total: '120.0040' }, { currency: 'USD', total: '-0.02' }],
  })
  assert.equal(request.mock.callCount(), 1)
})

test('Balance errors, malformed amounts and stale account data never reach the renderer', async t => {
  const request = t.mock.method(globalThis, 'fetch', async () => { throw Error(key) })
  assert.deepEqual(await queryDeepSeekBalance(preferences), { status: 'failed' })
  for (const status of [302, 401, 403, 429, 500]) {
    request.mock.mockImplementation(async () => new Response(key, { status }))
    assert.deepEqual(await queryDeepSeekBalance(preferences), { status: status === 401 || status === 403 ? 'rejected' : 'failed' })
  }
  for (const items of [[], [null], [cny, cny], [{ ...cny, currency: key }], [{ ...cny, total_balance: key }]]) {
    request.mock.mockImplementation(async () => Response.json({ is_available: true, balance_infos: items }))
    assert.deepEqual(await queryDeepSeekBalance(preferences), { status: 'failed' })
  }
  let current = key
  request.mock.mockImplementation(async () => {
    current = 'replacement'
    return Response.json({ is_available: true, balance_infos: [cny] })
  })
  assert.deepEqual(await queryDeepSeekBalance({ credential: () => current }), { status: 'failed' })
})
