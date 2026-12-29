import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { CeteMemoryService } from '../packages/core/src/memory/service.ts'
import { CeteStore } from '../packages/core/src/host.ts'
import { sessionDirectory } from '../packages/core/src/session-files.ts'
import { damagedFiles } from '../packages/core/src/storage/damaged.ts'
import { testTempDir } from './fixtures/cleanup.ts'

const msg = (text: string) => ({ role: 'user', text, status: 'done' } as const)
const kept = (dir: string) => readdirSync(join(dir, 'damaged')).map(name => readFileSync(join(dir, 'damaged', name), 'utf8'))

test('a damaged memory database is kept aside and memory works again', t => {
  const dir = testTempDir(t, 'damage-memory-')
  writeFileSync(join(dir, 'memory.sqlite'), 'not a database at all')
  const memory = new CeteMemoryService(dir)
  assert.equal(memory.counts().active, 0)
  memory.create({ scope: 'user', content: 'Prefers tea' })
  assert.equal(memory.counts().active, 1)
  assert.deepEqual(kept(dir), ['not a database at all'])
  assert.deepEqual(damagedFiles(dir).map(file => file.kind), ['memory'])
  memory.dispose()
})

test('a memory database with a damaged page is found when it is opened', t => {
  const dir = testTempDir(t, 'damage-page-')
  const first = new CeteMemoryService(dir)
  for (let i = 0; i < 200; i++) first.create({ scope: 'user', content: `Fact ${i} ${'x'.repeat(300)}` })
  first.dispose()
  const path = join(dir, 'memory.sqlite')
  const bytes = readFileSync(path)
  bytes.fill(0xff, 4096, bytes.length - 4096)
  writeFileSync(path, bytes)
  const second = new CeteMemoryService(dir)
  assert.equal(second.counts().active, 0)
  assert.equal(damagedFiles(dir).length, 1)
  second.dispose()
})

test('damaged skills are kept aside, unknown content is left alone', t => {
  const dir = testTempDir(t, 'damage-skills-')
  const store = new CeteStore(dir)
  const path = join(dir, 'skills.json')
  writeFileSync(path, '[{"id":"skill-1","na')
  assert.deepEqual(store.listSkills(), [])
  store.saveSkill({ name: 'New', instructions: 'Do it' })
  assert.equal(store.listSkills().length, 1)
  assert.deepEqual(kept(dir), ['[{"id":"skill-1","na'])
  writeFileSync(path, '{"version":2}')
  assert.throws(() => store.listSkills())
  assert.equal(readFileSync(path, 'utf8'), '{"version":2}')
})

test('a damaged session list is rebuilt from the conversations on disk', t => {
  const dir = testTempDir(t, 'damage-sessions-')
  const store = new CeteStore(dir)
  const bot = store.listBots()[0]!
  const session = store.createSession(bot.id, { title: 'Old title' })
  store.appendMessage({ targetId: bot.id, sessionId: session.id }, msg('Plan the\nautumn trip'))
  const index = join(sessionDirectory(dir, bot.id), 'index.json')
  writeFileSync(index, '\0\0\0')
  const sessions = new CeteStore(dir).listSessions(bot.id)
  assert.equal(sessions.length, 2)
  const found = sessions.find(row => row.id === session.id)!
  assert.equal(found.title, 'Plan the autumn trip')
  assert.equal(found.permission, 'read-only')
  assert.equal(found.messageCount, 1)
  store.appendMessage({ targetId: bot.id, sessionId: session.id }, msg('next'))
  assert.equal(damagedFiles(dir)[0]?.kind, 'sessions')
})

test('an unreadable session list only affects its own agent', t => {
  const dir = testTempDir(t, 'damage-isolated-')
  const store = new CeteStore(dir)
  const healthy = store.listBots()[0]!
  store.appendMessage(healthy.id, msg('hello'))
  const other = store.saveBot({ name: 'Other' } as never)
  store.createSession(other.id, { title: 'x' })
  // A version this build does not know is never replaced.
  const index = join(sessionDirectory(dir, other.id), 'index.json')
  writeFileSync(index, '{"version":9}')
  assert.deepEqual(store.listAllSessions().map(row => row.targetId), [healthy.id])
  assert.deepEqual(store.listFailures(), [])
  assert.throws(() => store.listSessions(other.id))
  assert.equal(readFileSync(index, 'utf8'), '{"version":9}')
})

test('removed messages leave no readable copy in the data folder', t => {
  const dir = testTempDir(t, 'erase-')
  const store = new CeteStore(dir)
  const id = store.listBots()[0]!.id
  const path = join(dir, 'history', id + '.json')
  writeFileSync(path, JSON.stringify([{ ...msg('legacy-secret-phrase'), id: 'm1', seq: 1, timestampMs: 1 }]))
  for (let i = 0; i < 60; i++) store.appendMessage(id, { ...msg(`filler ${i} ` + 'text '.repeat(200)), id: 'f' + i })
  store.appendMessage(id, { ...msg('second-secret-phrase'), id: 'm2' })
  const holds = (text: string) => readdirSync(dirname(path), { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .some(entry => readFileSync(join(entry.parentPath, entry.name)).includes(text))
  assert.ok(holds('legacy-secret-phrase') && holds('second-secret-phrase'))
  store.deleteMessage(id, 'm2')
  assert.equal(holds('second-secret-phrase'), false)
  assert.equal(existsSync(path + '.pre-sqlite'), false)
  assert.equal(store.getMessageCount(id), 61)
  store.clearMessages(id)
  assert.equal(holds('legacy-secret-phrase'), false)
  assert.equal(holds('filler'), false)
  store.appendMessage(id, msg('fresh'))
  assert.equal(store.searchHistory('fresh', id).length, 1)
})
