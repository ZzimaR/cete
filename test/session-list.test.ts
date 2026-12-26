import test from 'node:test'
import assert from 'node:assert/strict'
import { sessionList, type SessionFilter } from '../src/client/workbench/sessionList.ts'
import type { WorkSession } from '../src/client/workbench/useWorkSessions.ts'

function row(id: string, createdAtMs: number, changes: Partial<WorkSession> = {}): WorkSession {
  return { id, targetId: 'moby', legacy: false, title: id, createdAtMs, updatedAtMs: 8, messageCount: 1, ...changes }
}

const rows = [
  row('foreign', 8, { targetId: 'orca' }),
  row('pinned', 1),
  row('closed', 6, { archivedAtMs: 8 }),
  row('zeta', 2),
  row('draft', 7, { title: '', draft: true }),
  row('alpha', 3, { legacy: true }),
]
const original = structuredClone(rows)
const pins = new Set(['foreign', 'pinned'])
function list(filter: SessionFilter, sessionSort: 'activity' | 'created' | 'title' = 'activity', recentLimit = 8, selected = '') {
  return sessionList(rows, 'moby', selected, pins, filter, { sessionSort, recentLimit }, r => r.title || 'beta').map(r => r.id)
}

test('sidebar status is scoped to the selected conversation before capping results', () => {
  assert.deepEqual(list('active'), ['pinned', 'zeta', 'draft', 'alpha'])
  assert.deepEqual(list('all'), ['pinned', 'closed', 'zeta', 'draft', 'alpha'])
  assert.deepEqual(list('archived', 'activity', 1, 'zeta'), ['closed'])
  assert.deepEqual(list('drafts', 'activity', 1, 'closed'), ['draft'])
  assert.deepEqual(list('pinned'), ['pinned'])
})

test('alternate sorts keep pins first, use draft titles and preserve global search order', () => {
  assert.deepEqual(list('active', 'title'), ['pinned', 'alpha', 'draft', 'zeta'])
  assert.deepEqual(list('active', 'created'), ['pinned', 'draft', 'alpha', 'zeta'])
  assert.deepEqual(rows, original)
})

test('a matching active session remains visible even when outside the configured limit', () => {
  assert.deepEqual(list('active', 'activity', 1, 'alpha'), ['alpha'])
  assert.deepEqual(list('active', 'title', 2, 'zeta'), ['pinned', 'zeta'])
  assert.deepEqual(list('active', 'created', 2, 'foreign'), ['pinned', 'draft'])
})
