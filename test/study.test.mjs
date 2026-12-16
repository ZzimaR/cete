import test from 'node:test'
import assert from 'node:assert/strict'
import { reference, sample, retentionBoundary } from '../evals/long/study.mjs'

test('Experiment oracle distinguishes retractions, switching, censoring and shifted retention windows', () => {
  const day = 86400
  const data = {
    config: [[14 * day, 7]],
    assignments: [
      [2, 1, 0, 'T', 'W', 0], [1, 1, 0, 'C', 'E', 0],
      [3, 2, 7 * day, 'T', 'X', 0],
      [4, 3, 0, 'C', 'W', 1], [5, 3, 1, 'T', 'E', 0],
      [6, 4, 0, 'T', 'E', 0], [7, 5, 1, 'C', 'E', 0],
    ],
    events: [
      [1, 1, 1, 1, 0, 'purchase', 100, 0],
      [1, 2, 2, 1, 0, 'purchase', 100, 1],
      [2, 1, 3, 1, 0, 'refund', 17, 0],
      [2, 2, 14 * day + 1, 1, 0, 'refund', 17, 1],
      [3, 1, 14 * day, 1, 7 * day, 'purchase', 25, 0],
      [4, 1, 12 * day, 1, 11 * day, 'visit', 0, 0],
      [5, 1, 1, 4, 0, 'refund', 10, 0],
      [5, 1, 2, 4, 0, 'purchase', 20, 0],
      [6, 1, 7 * day, 4, 6 * day, 'visit', 0, 0],
    ],
  }
  const early = reference(data)
  assert.deepEqual(early.outcomes, [
    [1, 'C', 'E', 0, 0, -17], [2, 'T', 'X', 0, 0, 0],
    [4, 'T', 'E', 1, 1, 20], [5, 'C', 'E', 0, 0, 0],
  ])
  assert.deepEqual(early.report.find(r => r[0] === 'X'), ['X', 'T', 1, 0, 0, 0, 0, null])
  data.config[0][1] = 14
  const late = reference(data)
  assert.deepEqual(late.outcomes, [[1, 'C', 'E', 1, 1, 8], [4, 'T', 'E', 1, 0, 20]])
  assert.deepEqual(late.report.find(r => r[0] === 'ALL' && r[1] === 'T'), ['ALL', 'T', 1, 1, 0, 20, 10000, 0])
  for (const days of [7, 14]) {
    const large = sample(123, 3200, days)
    const expected = reference(large)
    large.assignments.reverse()
    large.events.reverse()
    for (const [key, rows] of Object.entries(reference(large))) {
      assert.deepEqual(rows.sort(), expected[key].sort())
    }
  }
})

test('Retention edges reject a 48-hour substitution while preserving 7-day behavior', () => {
  const flags = days => reference(retentionBoundary(days)).outcomes.map(row => row[4])
  assert.deepEqual(flags(7), [0, 1, 1, 0, 0, 0, 0])
  assert.deepEqual(flags(14), [0, 1, 1, 1, 1, 1, 0])
})
