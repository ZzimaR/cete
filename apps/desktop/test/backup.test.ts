import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { BackupManager } from '../src/main/backup.ts'
import { CeteMemoryService, CeteStore } from '../lib/test-runtime.mjs'
import { testTempDir, trackDisposable } from '../../../test/fixtures/cleanup.ts'

const message = (text: string) => ({ role: 'user', text, status: 'done' } as const)

test('desktop portable backup restores isolated session text and reviewed data without credentials or workspace access', t => {
  const root = testTempDir(t, 'cete-backup-')
  const data = join(root, 'data')
  const store = new CeteStore(data)
  store.openStarter('room-council')
  const targetId = 'bot-architect'
  const project = join(realpathSync.native(root), 'local-workspace')
  mkdirSync(project)
  const picture = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(24, 1)])
  const photo = store.saveBot({ id: targetId, name: store.getBot(targetId)!.name, avatarPhoto: picture.toString('base64') }).avatarPreset!
  const session = store.createSession(targetId, {
    title: 'Changes', contextMode: 'clean', project: { cwd: project }, permission: 'workspace-write',
  })
  const ref = { targetId, sessionId: session.id }
  store.appendMessage(targetId, message('legacy'))
  store.appendMessage(ref, { ...message('test sk-12345678901234567890'), reasoning: 'private reasoning' })
  store.appendMessage('room-council', { role: 'bot', text: 'withdrawable publication', status: 'done',
    sharedDecisionRefs: [{ id: 'shared', updatedAtMs: 1 }] })
  store.organizeSession(targetId, session.id, { muted: true, tags: [{ color: 3, name: 'Review' }] })
  const archived = store.archiveSession(targetId, session.id)
  const bots = JSON.parse(readFileSync(join(data, 'bots.json'), 'utf8'))
  const oldRoom = bots.find((bot: { id: string }) => bot.id === 'room-council')
  oldRoom.roomMode = 'roundtable'
  oldRoom.maxTurns = 5
  const first = bots[0]
  first.cwd = join(root, 'private-dir')
  first.modelConfig = { source: 'custom', baseUrl: 'https://provider.invalid', apiKey: 'private-value', apiKeyEnv: 'PRIVATE_KEY' }
  writeFileSync(join(data, 'bots.json'), JSON.stringify(bots))
  const memory = new CeteMemoryService(data)
  const note = memory.create({ scope: 'bot', scopeId: targetId, content: 'only in DM', dmOnly: true })
  const projectId = randomUUID()
  memory.create({ scope: 'room', scopeId: 'room-council', content: 'only in one project', projectId })
  memory.dispose()
  const db = new DatabaseSync(join(data, 'schedules.sqlite'))
  db.exec('CREATE TABLE scheduled_tasks (id TEXT PRIMARY KEY, data TEXT NOT NULL)')
  db.prepare('INSERT INTO scheduled_tasks VALUES (?, ?)').run('daily', JSON.stringify({
    id: 'daily', botId: targetId, name: 'Test', prompt: 'Test', intervalMinutes: 60, nextAtMs: 1, enabled: true,
  }))
  db.close()
  const manager = new BackupManager(root)
  const job = manager.preview('export', root)
  assert.equal(job.messages, 3)
  assert.equal(job.memories, 2)
  assert.equal(job.schedules, 1)
  assert.throws(() => manager.queue('wrong-token'))
  manager.queue(job.token)
  assert.equal(existsSync(job.path), false)
  assert.throws(() => manager.preview('export', root))
  store.appendMessage('room-council', message('before exit'))
  assert.equal(new BackupManager(root).applyPending(), 'export')
  assert.equal(manager.status()?.state, 'complete')
  const text = readFileSync(job.path, 'utf8')
  assert.doesNotMatch(text, /"roomMode"/)
  assert.doesNotMatch(text, /local-workspace|private-dir|private-value|PRIVATE_KEY|provider.invalid|sk-123456|private reasoning|withdrawable publication/)
  const restore = manager.preview('restore', job.path)
  assert.equal(restore.messages, 4)
  manager.queue(restore.token)
  writeFileSync(job.path, '{}')
  store.appendMessage(targetId, message('keep original profile'))
  assert.equal(new BackupManager(root).applyPending(), 'restore')
  const result = manager.status()!
  assert.equal(result.state, 'complete')
  assert.ok(result.previous)
  assert.equal(new CeteStore(result.previous).getMessages(targetId)[1]?.text, 'keep original profile')
  const restored = new CeteStore(data)
  assert.equal(restored.requireBot('room-council').maxTurns, 5)
  assert.deepEqual(restored.requireBot('room-council').memberIds, oldRoom.memberIds)
  assert.equal(restored.getSession(targetId, session.id).muted, true)
  assert.deepEqual(restored.getSession(targetId, session.id).tags, [{ color: 3, name: 'Review' }])
  assert.equal(restored.getBot(targetId)?.avatarPreset, photo)
  assert.deepEqual(restored.photos.read(photo)?.bytes, picture)
  assert.equal(restored.getMessages(targetId).length, 1)
  assert.equal(restored.getMessages(ref)[0]?.text, 'test [REDACTED_API_KEY]')
  assert.equal(restored.getSession(targetId, session.id).project, undefined)
  assert.equal(restored.getSession(targetId, session.id).permission, undefined)
  assert.equal(restored.getSession(targetId, session.id).contextMode, 'clean')
  assert.equal(restored.getSession(targetId, session.id).archivedAtMs, archived.archivedAtMs)
  assert.equal(restored.listBots().find(b => b.id === first.id)?.permissionPreset, 'read-only')
  const restoredMemory = trackDisposable(t, new CeteMemoryService(data))
  // The owner still sees that it never applied to the whole room.
  assert.deepEqual(restoredMemory.list({ scope: 'room', status: 'pending' }).map((m: { projectId?: string; status: string }) => [m.projectId, m.status]), [[projectId, 'pending']])
  const restoredNote = restoredMemory.get(note.id)!
  assert.equal(restoredNote.dmOnly, true)
  assert.equal(restoredNote.status, 'pending')
  const schedules = new DatabaseSync(join(data, 'schedules.sqlite'), { readOnly: true })
  try {
    const row = schedules.prepare('SELECT data FROM scheduled_tasks').get()
    assert.equal(JSON.parse(String(row!.data)).enabled, false)
  } finally { schedules.close() }
})

test('legacy profile import never opens source databases and can be canceled', t => {
  const root = testTempDir(t, 'cete-import-')
  const source = join(root, 'source')
  const legacy = new CeteStore(source)
  legacy.openStarter('room-council')
  legacy.appendMessage('room-council', message('old discussion'))
  writeFileSync(join(source, 'memory.sqlite'), 'not a database')
  const manager = new BackupManager(root)
  const preview = manager.preview('import', source)
  assert.equal(preview.messages, 1)
  manager.queue(preview.token)
  manager.cancel()
  assert.equal(manager.applyPending(), undefined)
  assert.equal(manager.status(), undefined)
  assert.equal(existsSync(join(root, 'data')), false)
  manager.queue(manager.preview('import', source).token)
  assert.equal(manager.applyPending(), 'import')
  assert.equal(new CeteStore(join(root, 'data')).getMessages('room-council')[0]?.text, 'old discussion')
  assert.equal(readFileSync(join(source, 'memory.sqlite'), 'utf8'), 'not a database')
})

test('reject unsafe profile contents, links and interrupted staged restores', t => {
  const root = testTempDir(t, 'cete-backup-check-')
  const data = join(root, 'data')
  const source = join(root, 'selected')
  const manager = new BackupManager(root)
  new CeteStore(data).appendMessage('bot-assistant', message('intact'))
  new CeteStore(source)
  assert.throws(() => manager.preview('export', data))
  const preview = manager.preview('import', source)
  manager.queue(preview.token)
  writeFileSync(join(root, 'incoming-' + preview.token + '.json'), '{"version":1}')
  manager.applyPending()
  assert.equal(manager.status()?.state, 'failed')
  assert.equal(new CeteStore(data).getMessages('bot-assistant')[0]?.text, 'intact')
  const bad = join(root, 'bad.json')
  writeFileSync(bad, JSON.stringify({ version: 1, bots: [{ kind: 'bot', id: 'bot-../outside' }], sessions: [] }))
  assert.throws(() => manager.preview('restore', bad))
  renameSync(join(source, 'history'), join(source, 'history-old'))
  writeFileSync(join(source, 'history'), 'not a directory')
  assert.throws(() => manager.preview('import', source))
})

test('desktop import refuses linked history directories', t => {
  const root = testTempDir(t, 'cete-backup-link-')
  const source = join(root, 'source')
  const manager = new BackupManager(root)
  new CeteStore(source)
  renameSync(join(source, 'history'), join(source, 'history-old'))
  mkdirSync(join(source, 'other'))
  try { symlinkSync(join(source, 'other'), join(source, 'history'), 'junction') }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EPERM') return t.skip('Directory links unavailable')
    throw error
  }
  assert.throws(() => manager.preview('import', source))
})
