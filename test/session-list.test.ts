import test from 'node:test'
import assert from 'node:assert/strict'
import { groupByProject, inlineOriginal, limitSessions, sessionWindow, visibleSessions, isUnusedOriginal, orderedSessions, type SessionFilter } from '../packages/workbench/src/features/sessions/sessionList.ts'
import type { WorkSession } from '../packages/workbench/src/features/sessions/useWorkSessions.ts'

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
function sessionList(rows: readonly WorkSession[], target: string, selected: string, pins: ReadonlySet<string>, filter: SessionFilter,
  { recentLimit, ...prefs }: { sessionSort: 'activity' | 'created' | 'title'; recentLimit: number }, title: (row: WorkSession) => string) {
  return limitSessions(orderedSessions(rows, target, selected, pins, filter, prefs, title), selected, recentLimit)
}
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

test('work outside the recent limit stays reachable without revealing filtered sessions', () => {
  const ordered = orderedSessions(rows, 'moby', 'draft', pins, 'active', { sessionSort: 'activity' }, r => r.title)
  const activity = new Map(['zeta', 'alpha', 'closed', 'foreign'].map(id => [id, [{ state: 'working' as const, ownerId: 'moby', label: 'Reading' }]]))
  for (const grouped of [true, false]) {
    const groups = groupByProject(ordered, '', 'draft', 2, grouped, activity)
    assert.deepEqual(groups.flatMap(group => group.shown.map(r => r.id)), ['pinned', 'zeta', 'draft', 'alpha'])
  }
})

test('busy session windows protect the selected row and give older questions priority', () => {
  const busy = Array.from({ length: 40 }, (_, i) => row(String(i), i))
  const activity = new Map(busy.map(r => [r.id, [{ state: r.id === '39' ? 'attention' as const : 'working' as const, ownerId: 'moby', label: 'Running' }]]))
  const window = sessionWindow(busy, '32', 3, activity, false)
  assert.deepEqual(window.shown.map(r => r.id), ['0', '1', '2', '32', '39'])
  assert.equal(window.overflow, 35)
  assert.deepEqual(sessionWindow(busy, '32', 3, activity, true).shown, busy)
})

test('a sole original stays on the roster row only while it needs no separate labels', () => {
  const plain = row('legacy:moby', 0, { legacy: true, title: '' })
  assert.equal(inlineOriginal([plain], pins), plain)
  assert.equal(inlineOriginal([plain], pins, plain.id), plain)
  assert.equal(inlineOriginal([plain], pins, 'archived'), undefined)
  assert.equal(inlineOriginal([plain, row('new', 1)], pins), undefined)
  assert.equal(inlineOriginal([plain], new Set([plain.id])), undefined)
  const typing = { ...plain, hasDraft: true }
  assert.equal(inlineOriginal([typing], pins), typing)
  for (const detail of [{ title: 'My project' }, { muted: true }, { project: { cwd: 'D:/work' } }])
    assert.equal(inlineOriginal([{ ...plain, ...detail }], pins), undefined)
})

test('global recent sessions suppress untouched empty legacy rows and keep row count stable across target switches', () => {
  const crossRows: WorkSession[] = [
    row('lead-1', 10, { targetId: 'lead', messageCount: 5, lastAtMs: 500 }),
    row('lead-2', 9, { targetId: 'lead', messageCount: 3, lastAtMs: 400 }),
    row('lead-3', 8, { targetId: 'lead', messageCount: 2, lastAtMs: 300 }),
    row('moby-1', 7, { targetId: 'moby', messageCount: 1, lastAtMs: 200 }),
    row('legacy:orca', 20, { targetId: 'orca', legacy: true, title: '', messageCount: 0, updatedAtMs: 999 }),
  ]
  const pick = (selected: string) => sessionList(crossRows, '*', selected, new Set(), 'active', { sessionSort: 'activity', recentLimit: 3 }, r => r.title || '原有会话').map(r => r.id)
  // Switching from lead (3 sessions) to idle orca (0 messages) keeps the exact same 3 rows.
  assert.deepEqual(pick('lead-1'), ['lead-1', 'lead-2', 'lead-3'])
  assert.deepEqual(pick('legacy:orca'), ['lead-1', 'lead-2', 'lead-3'])
  // Switching to moby (1 real session outside top 3) swaps slot 3 so count stays 3.
  assert.deepEqual(pick('moby-1'), ['lead-1', 'lead-2', 'moby-1'])
  // Fresh workspace with zero substantive sessions falls back to the active session (always 1 row).
  const emptyRows: WorkSession[] = [
    row('legacy:lead', 1, { targetId: 'lead', legacy: true, title: '', messageCount: 0 }),
    row('legacy:moby', 2, { targetId: 'moby', legacy: true, title: '', messageCount: 0 }),
  ]
  assert.deepEqual(
    sessionList(emptyRows, '*', 'legacy:moby', new Set(), 'active', { sessionSort: 'activity', recentLimit: 3 }, r => r.title || '原有会话').map(r => r.id),
    ['legacy:moby'],
  )
})

test('sessions sit under their project, and each project keeps its own limit', () => {
  const at = (id: string, cwd?: string) => row(id, 1, cwd === undefined ? {} : { project: { cwd, grants: [] } })
  const ordered = [at('a1', 'D:\\Alpha'), at('b1', 'D:/beta'), at('managed', ''), at('a2', 'd:/alpha/'), at('a3', 'D:/alpha')]
  const shape = (home: string, selected = '') => groupByProject(ordered, home, selected, 2).map(group => [group.cwd, group.shown.map(r => r.id), group.rows.length])
  const flat = groupByProject(ordered, '', 'a3', 2, false)
  assert.equal(flat.length, 1)
  assert.deepEqual(flat[0]?.shown.map(item => item.id), ['a1', 'a3'])
  assert.deepEqual(flat[0]?.rows, ordered)
  assert.deepEqual(groupByProject([], '', '', 3, false), [])
  // Different spellings of one folder are one project. Sessions without a project come first.
  assert.deepEqual(shape(''), [['', ['managed'], 1], ['D:\\Alpha', ['a1', 'a2'], 3], ['D:/beta', ['b1'], 1]])
  assert.deepEqual(shape('', 'a3')[1], ['D:\\Alpha', ['a1', 'a3'], 3])
  // A session without its own project works in the default folder.
  assert.deepEqual(groupByProject([at('own', 'D:/alpha'), at('default')], 'D:/alpha', '', 3).map(group => group.rows.length), [2])
})

test('an unused original session is hidden only when another one can be shown', () => {
  const empty = row('legacy:moby', 1, { legacy: true, title: '', messageCount: 0 })
  const other = row('second', 2)
  const hidden = (all: WorkSession[], selected = '', pinned: string[] = []) => isUnusedOriginal(all[0]!, all, selected, new Set(pinned))
  assert.equal(hidden([empty, other]), true)
  assert.equal(hidden([empty]), false)
  assert.equal(hidden([empty, { ...other, archivedAtMs: 8 }]), false)
  assert.equal(hidden([empty, { ...other, targetId: 'orca' }]), false)
  assert.equal(hidden([empty, other], empty.id), false)
  assert.equal(hidden([empty, other], '', [empty.id]), false)
  for (const used of [{ messageCount: 2 }, { draft: true }, { title: 'Plan' }]) assert.equal(hidden([{ ...empty, ...used }, other]), false)
})

test('Saved sessions with local drafts stay visible without becoming provisional sends', () => {
  const first = row('old', 1, { legacy: true, title: '', messageCount: 0 })
  const state = { sorted: [row('new', 2), first], key: 'new', pins: new Set<string>() }
  const visible = visibleSessions(state, id => id === 'old')
  assert.equal(visible.length, 2)
  assert.equal(visible[1]?.hasDraft, true)
  assert.equal(visible[1]?.draft, undefined)
  assert.deepEqual(sessionList(visible, '*', 'new', state.pins, 'drafts', { sessionSort: 'activity', recentLimit: 3 }, r => r.title), [visible[1]])
  assert.deepEqual(visibleSessions(state, () => false), [state.sorted[0]])
  assert.equal(first.hasDraft, undefined)
})
