import assert from 'node:assert/strict'
import test from 'node:test'
import { groupByPlace, placeOf } from '../packages/workbench/src/features/memory/places.ts'
import type { MemoryRecord } from '../packages/contracts/src/types.ts'

let count = 0
const memory = (fields: Partial<MemoryRecord>): MemoryRecord => ({
  id: 'm' + ++count, scope: 'bot', scopeId: 'lin', type: 'fact', content: '', importance: 3, pinned: false,
  status: 'active', createdAtMs: 0, updatedAtMs: 0, ...fields,
})

test('each memory is listed under the place that uses it', () => {
  const kinds = ([
    [{ scope: 'user', scopeId: undefined }, 'everyone'],
    [{ scope: 'room', scopeId: 'team' }, 'room'],
    [{ dmOnly: true, sessionOnly: true, sourceSessionId: 's1' }, 'session'],
    [{ dmOnly: true }, 'dm'],
    [{ dmOnly: true, lessonKind: 'correction' }, 'dm'],
    [{ lessonKind: 'rework', sourceConversationId: 'team' }, 'member'],
    [{}, 'agent'],
  ] as [Partial<MemoryRecord>, string][])
  for (const [fields, kind] of kinds) assert.equal(placeOf(memory(fields)).kind, kind)
})

test('shared memories lead and the places of one agent stay together', () => {
  const list = [
    memory({ dmOnly: true, sessionOnly: true, sourceSessionId: 'trip' }),
    memory({ scope: 'room', scopeId: 'team' }),
    memory({ scope: 'user', scopeId: undefined }),
    memory({ dmOnly: true, sessionOnly: true, sourceSessionId: 'home' }),
    memory({ dmOnly: true, sessionOnly: true, sourceSessionId: 'trip', sourceSession: { title: '三亚旅行', legacy: false } }),
  ]
  const groups = groupByPlace(list.map(item => ({ item, value: item.id })))
  assert.deepEqual(groups.map(g => g.place.key), ['everyone', 'session:lin:trip', 'session:lin:home', 'room:team'])
  assert.deepEqual(groups[1]!.values, [list[0]!.id, list[4]!.id])
  // Another project of the same room is another place.
  assert.notEqual(placeOf(memory({ scope: 'room', scopeId: 'team', projectId: 'p' })).key, 'room:team')
  // One message was deleted, so only the other knows the session title.
  assert.equal(groups[1]!.place.session?.title, '三亚旅行')
})
