import assert from 'node:assert/strict'
import test from 'node:test'
import { transcript } from '../packages/workbench/src/features/sessions/transcript.ts'
import { legacySessionId, SessionCatalog, type SessionCatalogData } from '../packages/contracts/src/sessions/catalog.ts'
import { AGENT_PERMISSION_PRESETS } from '../packages/contracts/src/types.ts'

test('organization persists without changing activity, validation runs before writing', () => {
  const { catalog, open } = fixture()
  const row = catalog.create({ title: 'Source' })
  const tags = [{ color: 1, name: 'Bug' }, { color: 5, name: 'Later' }]
  catalog.organize(row.id, { tags })
  catalog.organize(row.id, { muted: true })
  assert.deepEqual(open().get(row.id), { ...row, tags, muted: true })
  for (const invalid of [[...tags, ...tags], [{ color: 7, name: '' }], [{ color: 1, name: 'a'.repeat(33) }]]) {
    assert.throws(() => catalog.organize(row.id, { tags: invalid }))
  }
  assert.deepEqual(catalog.organize(row.id, { tags: [], muted: false }), row)
})

test('transcripts omit internal fields and redact each included string before JSON serialization', () => {
  const key = 'sk-' + 'a'.repeat(26)
  const rows = [{ role: 'bot', timestampMs: 0, id: 'internal', seq: 1, status: 'done', text: key,
    reasoning: 'thought ' + key, steps: [{ name: 'read', argsPreview: 'private', resultPreview: 'output ' + key,
      callId: 'x', status: 'done', startedAtMs: 0 }] }] satisfies Parameters<typeof transcript>[1]
  for (const format of ['md', 'json'] as const) {
    const basic = transcript(key, rows, { format, reasoning: false, tools: false })
    assert.doesNotMatch(basic, /sk-|private|thought|output|internal/)
    const detail = transcript(key, rows, { format, reasoning: true, tools: true })
    assert.doesNotMatch(detail, /sk-|private|internal/)
    assert.match(detail, /thought/)
    assert.match(detail, /output/)
    if (format === 'json') assert.equal(JSON.parse(detail).messages.length, 1)
  }
})

function fixture(targetId = 'bot-a') {
  const disk = { data: undefined as unknown, writes: 0 }
  const open = () => new SessionCatalog({
    targetId, createdAtMs: 123,
    read: () => disk.data,
    write: data => { disk.data = data; disk.writes++ },
    error: (message, code) => Object.assign(new Error(message), { code }),
  })
  return { disk, open, catalog: open() }
}

test('The original conversation is a lazy, stable session for its target', () => {
  const { disk, open, catalog } = fixture()
  const legacy = {
    id: legacySessionId('bot-a'), targetId: 'bot-a', title: '', legacy: true, createdAtMs: 123, updatedAtMs: 123,
  }
  assert.deepEqual(catalog.list(), [legacy])
  assert.deepEqual(open().get(), legacy)
  assert.throws(() => catalog.archive(legacy.id), { code: 'CETE_INVALID_ARGS' })
  assert.equal(disk.writes, 0)
  catalog.rename(legacy.id, 'Existing discussion')
  assert.equal(open().get().title, 'Existing discussion')
  assert.equal(catalog.get().id, legacy.id)
})

test('Creation retries preserve subsequent edits without exposing the retry key', () => {
  const { catalog, open, disk } = fixture('room-a')
  const input = { title: '  Login  ', clientRequestId: 'draft:123' }
  const a = catalog.create(input)
  const b = catalog.create({ title: 'Login' })
  assert.equal(a.title, b.title)
  assert.notEqual(a.id, b.id)
  assert.equal('clientRequestId' in a, false)
  open().rename(a.id, 'Login review')
  const archived = catalog.archive(a.id)
  assert.ok(archived.archivedAtMs && archived.archivedAtMs >= a.createdAtMs)
  assert.equal(archived.title, 'Login review')
  assert.deepEqual(open().create(input), archived)
  assert.deepEqual(open().archive(a.id), archived)
  assert.equal(disk.writes, 4)
  assert.equal(catalog.restore(a.id).archivedAtMs, undefined)
  assert.deepEqual(open().get(b.id), b)
  assert.ok(catalog.list().every(row => !('clientRequestId' in row)))
  assert.equal(catalog.list().length, 3)
})

test('Unknown IDs never resolve to the original conversation or a session in another target', () => {
  const { catalog, disk } = fixture()
  const room = fixture('room-a').catalog
  const input = { title: 'Login', clientRequestId: 'same-key' }
  const other = room.create(input)
  assert.notEqual(catalog.create(input).id, other.id)
  for (const id of [null, '', ' ', '../x', room.get().id, other.id]) {
    assert.throws(() => catalog.get(id as string), { code: 'CETE_NOT_FOUND' })
    assert.throws(() => catalog.rename(id as string, 'Changed'), { code: 'CETE_NOT_FOUND' })
  }
  for (const title of ['', '  ', 'line\nbreak', 'x'.repeat(161)]) {
    assert.throws(() => catalog.create({ title }), { code: 'CETE_INVALID_ARGS' })
  }
  for (const clientRequestId of ['', ' spaced ', 'x'.repeat(129)]) {
    assert.throws(() => catalog.create({ title: 'Valid', clientRequestId }), { code: 'CETE_INVALID_ARGS' })
  }
  assert.equal(disk.writes, 1)
})

test('Malformed or cross-target catalogs fail closed and cannot be overwritten by mutations', () => {
  const { catalog, disk } = fixture()
  catalog.create({ title: 'A', clientRequestId: 'a' })
  catalog.create({ title: 'B', clientRequestId: 'b' })
  const data = disk.data as SessionCatalogData
  const [legacy, a, b] = data.sessions
  for (const invalid of [
    null, {}, { ...data, version: 2 }, { ...data, targetId: 'room-b' },
    ...[
      [], [a], [legacy, null], [legacy, a, a], [legacy, { ...a, id: '../injected' }],
      [legacy, { ...a, targetId: 'room-b' }], [legacy, a, { ...b, clientRequestId: 'a' }],
      [{ ...legacy, archivedAtMs: 123 }], [legacy, { ...a, updatedAtMs: -1 }],
    ].map(sessions => ({ ...data, sessions })),
  ]) {
    disk.data = invalid
    assert.throws(() => catalog.list(), { code: 'CETE_RUN_FAILED' })
    assert.throws(() => catalog.create({ title: 'Another' }), { code: 'CETE_RUN_FAILED' })
    assert.equal(disk.data, invalid)
  }
  assert.equal(disk.writes, 2)
})

test('A session keeps its own reasoning strength until it follows the agent again', () => {
  const { catalog, open, disk } = fixture()
  const legacy = legacySessionId('bot-a')
  assert.equal(catalog.setEffort(legacy, 'high').reasoningEffort, 'high')
  const created = catalog.create({ title: 'Plan', reasoningEffort: 'low' })
  assert.equal(created.reasoningEffort, 'low')
  assert.equal(catalog.branch(created.id, 'm1', {}, () => {}).reasoningEffort, 'low')
  assert.equal(catalog.create({ title: 'Other' }).reasoningEffort, undefined)
  const before = open().get(created.id).updatedAtMs
  assert.equal('reasoningEffort' in open().setEffort(created.id, ''), false)
  assert.equal(open().get(created.id).updatedAtMs, before)
  assert.equal(open().get(legacy).reasoningEffort, 'high')
  assert.throws(() => catalog.setEffort(created.id, 'very high'), { code: 'CETE_INVALID_ARGS' })
  const saved = disk.data as SessionCatalogData
  disk.data = { ...saved, sessions: saved.sessions.map(row => ({ ...row, reasoningEffort: 3 })) }
  assert.throws(() => open().list(), { code: 'CETE_RUN_FAILED' })
})

test('Fast mode stays with its session and its branches, and off is kept for models that are quick by default', () => {
  const { catalog, open, disk } = fixture()
  const created = catalog.create({ title: 'Plan', fast: true })
  assert.equal(created.fast, true)
  assert.equal(catalog.branch(created.id, 'm1', {}, () => {}).fast, true)
  assert.equal('fast' in catalog.create({ title: 'Other' }), false)
  const before = open().get(created.id).updatedAtMs
  assert.equal(open().setFast(created.id, false).fast, false)
  assert.equal(open().get(created.id).fast, false)
  assert.equal(open().get(created.id).updatedAtMs, before)
  assert.equal(open().setFast(created.id, true).fast, true)
  const saved = disk.data as SessionCatalogData
  disk.data = { ...saved, sessions: saved.sessions.map(row => ({ ...row, fast: 'yes' })) }
  assert.throws(() => open().list(), { code: 'CETE_RUN_FAILED' })
})

test('The session catalog reloads each supported permission and rejects unfamiliar permissions', () => {
  const { catalog, open, disk } = fixture()
  const session = catalog.create({ title: 'Plan' })
  for (const permission of AGENT_PERMISSION_PRESETS) {
    catalog.configure(session.id, permission)
    assert.equal(open().get(session.id).permission, permission)
  }
  const saved = disk.data as SessionCatalogData
  disk.data = { ...saved, sessions: saved.sessions.map(row => ({ ...row, permission: 'toString' })) }
  assert.throws(() => open().get(session.id), { code: 'CETE_RUN_FAILED' })
})
