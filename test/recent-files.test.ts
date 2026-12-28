import test from 'node:test'
import assert from 'node:assert/strict'
import { fileLocations, recentFiles } from '../packages/workbench/src/features/workspace/recentFiles.ts'
import type { MessageRecord } from '../packages/contracts/src/types.ts'

function message(id: string, at: number, senderId = 'orca', file = 'README.md'): MessageRecord {
  return { id, timestampMs: at, seq: at, senderId, role: 'bot', status: 'done', text: '',
    changes: [{ id, file, kind: 'edit', added: 1, removed: 1 }] }
}

test('Recent files keep the newest change per project and path, even with equal folder names', async () => {
  const places = fileLocations('orca', ['/one/web', '/two/web', '/one/web'].map((cwd, i) => ({
    targetId: 'orca', id: String(i), legacy: false, title: 'Task ' + i, messageCount: 1,
    createdAtMs: 1, updatedAtMs: i, lastAtMs: i, project: { cwd },
  })), [], row => row.title)
  const { files, incomplete } = await recentFiles('orca', places, async p => [
    message(p.sessionId!, Number(p.sessionId)), message('foreign', 5, 'lumi'),
  ])
  assert.equal(incomplete, false)
  assert.deepEqual(files.map(file => [file.id, file.project, file.sessionId, file.place]),
    [['2', '/one/web', '2', 'web · Task 2'], ['1', '/two/web', '1', 'web · Task 1']])
})

test('Unreadable histories keep other results and unknown project bindings do not merge across sessions', async () => {
  const places = ['a', 'b', 'missing'].map(sessionId => ({ targetId: 'room', sessionId, place: sessionId }))
  const result = await recentFiles('orca', places, async p => {
    if (p.sessionId === 'missing') throw new Error('unavailable')
    return [message('old', 1), message('same', 4), message('nested', 3, 'orca', 'lib/README.md')]
  })
  assert.equal(result.incomplete, true)
  assert.deepEqual(result.files.map(f => f.id), ['same', 'same', 'nested', 'nested'])
  assert.equal(new Set(result.files.map(f => f.key)).size, 4)
})
