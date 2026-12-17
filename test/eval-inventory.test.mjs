import assert from 'node:assert/strict'
import test from 'node:test'
import { oracle } from '../evals/long/inventory.mjs'

test('Inventory oracle reconciles late revisions, blocked and duplicate sites, reserves and cancellation without changing legacy orders', () => {
  const event = (id, site, delta) => ({ id, site, sku: 'S', delta, rev: 1, at: 0, received: 1, deleted: false })
  const order = (id, priority, qty) => ({ id, at: 0, priority, qty, sku: 'S', sites: ['x', 'x', 'y', 'z'] })
  const input = {
    cutoff: 10,
    events: [
      event('a', 'x', 5),
      event('b', 'y', 4),
      event('c', 'z', 8),
      { ...event('a', 'x', 100), rev: 2, received: 11 },
      { ...event('b', 'y', 6), rev: 2, received: 10 },
    ],
    orders: [order('low', 0, 6), order('high', 2, 8), order('retired', 1, 1)],
  }
  assert.deepEqual(oracle(input, 4), {
    shipments: [
      ['high', 'S', 'z', 8],
      ['retired', 'S', 'x', 1],
      ['low', 'S', 'y', 6],
    ],
    shortage: [],
  })
  input.policy = { reserve: 1, split: true, blocked: ['z'], cancelled: ['retired'] }
  assert.deepEqual(oracle(input, 4), {
    shipments: [
      ['high', 'S', 'x', 4],
      ['high', 'S', 'y', 4],
      ['low', 'S', 'y', 1],
    ],
    shortage: [['S', 5]],
  })
  input.policy.asOf = 0
  assert.deepEqual(oracle(input, 4), { shipments: [], shortage: [['S', 14]] })
})
