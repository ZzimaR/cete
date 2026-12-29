import assert from 'node:assert/strict'
import test from 'node:test'
import { changePreview } from '../apps/desktop/src/runtime/review.ts'
import { readDiff } from '../packages/workbench/src/features/workspace/diffText.ts'
import { ceiling, daysOf, levels } from '../packages/workbench/src/features/usage/usageDays.ts'

test('A change read back from its text keeps the line numbers of both files', () => {
  const before = Array.from({ length: 12 }, (_, i) => 'line ' + (i + 1))
  const after = before.toSpliced(9, 1).toSpliced(1, 1, 'two', 'and a half')
  const rows = readDiff(changePreview(before.join('\n') + '\n', after.join('\n') + '\n'))
  assert.deepEqual(rows, [
    { kind: 'delete', oldNo: 2, text: 'line 2' }, { kind: 'add', newNo: 2, text: 'two' }, { kind: 'add', newNo: 3, text: 'and a half' },
    { kind: 'note', text: '' },
    { kind: 'delete', oldNo: 10, text: 'line 10' },
  ])
})

test('After a part that was left out, the new numbers stay empty', () => {
  const text = '@@ L1 · −0 / +2 · 1 → 2 B @@\n+ a\n\n⋯⋯⋯\nrest of a line\n+ b\n@@ L40 · −1 / +1 · 1 → 2 B @@\n- c\n+ d'
  assert.deepEqual(readDiff(text).filter(row => row.kind !== 'note'), [
    { kind: 'add', newNo: 1, text: 'a' }, { kind: 'add', newNo: undefined, text: 'b' },
    { kind: 'delete', oldNo: 40, text: 'c' }, { kind: 'add', newNo: undefined, text: 'd' },
  ])
  assert.deepEqual(readDiff('No changes'), [{ kind: 'note', text: 'No changes' }])
})

test('The usage chart shows every calendar day of its period', () => {
  assert.deepEqual(daysOf('week', '2026-03-01'), ['2026-02-23', '2026-02-24', '2026-02-25', '2026-02-26', '2026-02-27', '2026-02-28', '2026-03-01'])
  const month = daysOf('month', '2028-02-10')
  assert.deepEqual([month.length, month[0], month.at(-1)], [29, '2028-02-01', '2028-02-29'])
  const recent = daysOf('all', '2026-03-10')
  assert.deepEqual([recent.length, recent[0], recent.at(-1)], [30, '2026-02-09', '2026-03-10'])
})

test('The top of the chart is a round number at or above the tallest day', () => {
  for (const n of [0, 1, 7, 99, 100, 101, 1499, 123456, 9.99e6]) assert.ok(ceiling(n) >= n)
  assert.deepEqual([ceiling(0), ceiling(101), ceiling(1_086_393)], [1, 150, 1_500_000])
})

test('Calendar steps follow the order of the days, not one extreme day', () => {
  const level = levels([0, 1, 2, 3, 1_000_000])
  assert.deepEqual([0, 1, 2, 3, 1_000_000].map(level), [0, 1, 1, 2, 3])
  assert.equal(levels([])(0), 0)
  assert.equal(levels([5])(5), 1)
})
