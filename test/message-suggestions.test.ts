import assert from 'node:assert/strict'
import test from 'node:test'
import { groupSuggestions } from '../packages/workbench/src/features/conversation/groupSuggestions.ts'

test('suggestions follow paginated messages without duplicates or reordering', () => {
  const first = { id: 'a', sourceMessageId: 'recent' }
  const second = { id: 'b', sourceMessageId: 'recent' }
  const older = { id: 'c', sourceMessageId: 'older' }
  const global = { id: 'd', sourceMessageId: undefined }
  const suggestions = [first, older, global, second]
  const page = groupSuggestions([{ id: 'recent' }], suggestions)
  assert.deepEqual(page.byMessage.get('recent'), [first, second])
  assert.deepEqual(page.unanchored, [older, global])
  const full = groupSuggestions([{ id: 'older' }, { id: 'recent' }], suggestions)
  assert.deepEqual(full.byMessage.get('older'), [older])
  assert.deepEqual(full.unanchored, [global])
  assert.deepEqual(groupSuggestions([], suggestions).unanchored, suggestions)
})
