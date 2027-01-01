import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { CeteRuntime, CeteStore, createCeteFetchRoutes } from '../packages/core/src/host.ts'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

const message = (text: string) => ({ role: 'user', text, status: 'done' } as const)
const checkpoint = (summary: string) => ({ upToSeq: 1, summarizedCount: 1, summary, updatedAtMs: 123 })

function sessionFixture(dir: string) {
  const store = new CeteStore(dir)
  store.openStarter('room-council')
  return store
}

for (const targetId of ['bot-architect', 'room-council']) {
  test(`${targetId} keeps old files intact while two same-title sessions have independent histories`, t => {
    const dir = testTempDir(t, 'cete-session-store-')
    const store = sessionFixture(dir)
    const history = join(dir, 'history', targetId + '.json')
    const compaction = join(dir, 'history', targetId + '.compaction.json')
    const oldMessages = JSON.stringify([{ ...message('original'), id: 'old', seq: 1, timestampMs: 123 }])
    const oldCheckpoint = JSON.stringify(checkpoint('old summary'))
    writeFileSync(history, oldMessages)
    writeFileSync(compaction, oldCheckpoint)

    const legacy = store.getSession(targetId)
    assert.equal(legacy.legacy, true)
    assert.equal(legacy.targetId, targetId)
    assert.equal(existsSync(join(dir, 'sessions')), false)
    const original = { targetId, sessionId: legacy.id }
    assert.deepEqual(store.getMessages(original), store.getMessages(targetId))
    assert.equal(store.getCompaction(original)?.summary, 'old summary')
    const input = { title: 'Review', clientRequestId: 'retry-1' }
    const a = { targetId, sessionId: store.createSession(targetId, input).id }
    const peer = new CeteStore(dir)
    assert.equal(peer.createSession(targetId, input).id, a.sessionId)
    const b = { targetId, sessionId: peer.createSession(targetId, { title: input.title }).id }
    assert.notEqual(a.sessionId, b.sessionId)
    assert.equal(store.listSessions(targetId).length, 3)
    assert.equal(store.getMessageCount(a), 0)
    assert.equal(store.getCompaction(b), null)

    const first = store.appendMessage(a, message('alpha'))
    assert.equal(first.seq, 1)
    assert.equal(peer.appendMessage(b, message('beta')).seq, 1)
    store.saveCompaction(a, checkpoint('summary A'))
    peer.saveCompaction(b, checkpoint('summary B'))
    assert.equal(peer.getMessages(a)[0]?.text, 'alpha')
    assert.equal(store.searchHistory('beta', b).length, 1)
    assert.deepEqual(store.searchHistory('beta', a), [])
    assert.deepEqual(store.searchHistory('beta', targetId), [])
    assert.deepEqual(store.searchHistory('beta'), [])
    assert.equal(store.getMessagePage(b, { cursorId: first.id }).reset, true)
    assert.throws(() => peer.deleteMessage(b, first.id), { code: 'CETE_NOT_FOUND' })
    peer.renameSession(targetId, a.sessionId, 'Revised')
    const record = store.listSessions(targetId).find(row => row.id === a.sessionId)
    assert.equal(record?.title, 'Revised')
    assert.equal(record?.messageCount, 1)
    assert.equal(record?.lastPreview, 'alpha')
    assert.equal(record?.lastAtMs, first.timestampMs)
    assert.equal(store.listPublicBots().find(bot => bot.id === targetId)?.lastMessagePreview, 'original')

    peer.archiveSession(targetId, a.sessionId)
    assert.ok(store.listSessions(targetId).find(row => row.id === a.sessionId)?.archivedAtMs)
    assert.throws(() => store.appendMessage(a, message('stale append')))
    assert.equal(store.getMessageCount(a), 1)
    assert.equal(store.getCompaction(a)?.summary, 'summary A')
    store.restoreSession(targetId, a.sessionId)
    assert.equal(peer.appendMessage(a, message('restored')).seq, 2)
    assert.deepEqual(store.clearMessages(a), { cleared: 2 })
    assert.equal(peer.getCompaction(a), null)
    assert.equal(peer.getCompaction(b)?.summary, 'summary B')
    assert.equal(store.getMessageCount(b), 1)
    assert.equal(readFileSync(history, 'utf8'), oldMessages)
    assert.equal(readFileSync(compaction, 'utf8'), oldCheckpoint)
  })
}

test('Explicit session references never fall back to the default or another target', t => {
  const store = sessionFixture(testTempDir(t, 'cete-session-owner-'))
  const targetId = 'bot-architect'
  store.appendMessage(targetId, message('private'))
  const foreign = store.createSession('room-council', { title: 'Channel' })
  for (const sessionId of [undefined, '', '../history', foreign.id, store.getSession('room-council').id]) {
    const ref = { targetId, sessionId } as { targetId: string; sessionId: string }
    assert.throws(() => store.getMessages(ref))
    assert.throws(() => store.appendMessage(ref, message('wrong destination')))
    assert.throws(() => store.clearMessages(ref))
  }
  assert.deepEqual(store.getMessages(targetId).map(row => row.text), ['private'])
  assert.equal(store.getMessageCount({ targetId: foreign.targetId, sessionId: foreign.id }), 0)
})

test('Claims serialize named and legacy operations, cleanup includes archives and deletion invalidates handles', t => {
  const dir = testTempDir(t, 'cete-session-cleanup-')
  const store = sessionFixture(dir)
  const peer = new CeteStore(dir)
  const targetId = 'bot-architect'
  const ref = { targetId, sessionId: store.createSession(targetId, { title: 'Review' }).id }
  const room = { targetId: 'room-council', sessionId: store.createSession('room-council', { title: 'Plan' }).id }
  store.appendMessage(targetId, message('old'))
  store.appendMessage(ref, message('new'))
  store.saveCompaction(ref, checkpoint('new'))
  const release = store.claimConversation(targetId)
  try {
    assert.throws(() => peer.clearMessages(ref), { code: 'CETE_RUN_ACTIVE' })
    assert.throws(() => peer.deleteBot(targetId), { code: 'CETE_RUN_ACTIVE' })
    peer.appendMessage(room, message('other target'))
  } finally {
    release()
  }
  store.archiveSession(targetId, ref.sessionId)
  assert.equal(peer.cleanupStorage({ clearHistory: true }).historyCleared, 3)
  assert.equal(store.getMessageCount(ref), 0)
  assert.equal(store.getCompaction(ref), null)
  assert.equal(store.getMessageCount(targetId), 0)
  store.restoreSession(targetId, ref.sessionId)
  store.appendMessage(ref, message('to remove'))
  peer.appendMessage(room, message('to keep'))
  peer.deleteBot(targetId)
  assert.equal(existsSync(join(dir, 'history', targetId + '.json')), false)
  assert.throws(() => store.getMessages(ref))
  assert.throws(() => store.appendMessage(ref, message('stale write')))
  assert.equal(store.getMessages(room)[0]?.text, 'to keep')
})

test('An explicit original session excludes both legacy callers and whole-target maintenance', t => {
  const dir = testTempDir(t, 'cete-session-legacy-')
  const store = sessionFixture(dir)
  const other = new CeteStore(dir)
  const targetId = 'bot-architect'
  const original = { targetId, sessionId: store.getSession(targetId).id }
  const claim = store.claimRun(original)
  try {
    assert.equal(other.isConversationBusy(targetId), true)
    assert.throws(() => other.claimRun(targetId), { code: 'CETE_RUN_ACTIVE' })
    assert.throws(() => other.claimConversation(targetId), { code: 'CETE_RUN_ACTIVE' })
  } finally {
    claim.release()
  }
  const legacy = other.claimRun(targetId)
  try {
    assert.throws(() => store.claimRun(original), { code: 'CETE_RUN_ACTIVE' })
  } finally {
    legacy.release()
  }
  assert.equal(store.isConversationBusy(original), false)
})

test('Cursor prefixes and an in-flight claim stay bound to the original session even with reused message ids', t => {
  const store = sessionFixture(testTempDir(t, 'cete-session-cursor-'))
  const targetId = 'bot-architect'
  const make = () => ({ targetId, sessionId: store.createSession(targetId, { title: 'Review' }).id })
  const a = make()
  const b = make()
  store.appendMessage(a, { ...message('first'), id: 'duplicate' })
  store.appendMessage(b, { ...message('second'), id: 'duplicate' })
  const { prefix } = store.getMessagePage(a)
  assert.equal(store.getMessagePage(b, { cursorId: 'duplicate', prefix }).reset, true)
  const selection = { ...a }
  const claim = store.claimRun(selection)
  try {
    selection.sessionId = b.sessionId
    assert.throws(() => store.archiveSession(targetId, a.sessionId), { code: 'CETE_RUN_ACTIVE' })
    assert.throws(() => store.deleteMessage(a, 'duplicate'), { code: 'CETE_RUN_ACTIVE' })
    store.deleteMessage(selection, 'duplicate')
    assert.equal(store.getMessageCount(a), 1)
    assert.equal(store.getMessageCount(b), 0)
  } finally {
    claim.release()
  }
  assert.throws(() => store.claimRun({ targetId, sessionId: 'unknown' }), { code: 'CETE_NOT_FOUND' })
  assert.equal(store.isConversationBusy(targetId), false)
})

test('Session routes reject foreign selectors instead of reading or deleting original history', async t => {
  const store = sessionFixture(testTempDir(t, 'cete-session-routes-'))
  const runtime = trackDisposable(t, new CeteRuntime({ get: () => undefined, effect: () => {} } as never, store))
  const routes = createCeteFetchRoutes(runtime)
  const botId = 'bot-architect'
  store.appendMessage(botId, message('must remain private'))
  const sessionId = store.createSession('room-council', { title: 'New' }).id
  for (const path of ['messages', 'messages-delete', 'messages-clear', 'send']) {
    const url = 'http://localhost/api/cete/' + path
    const route = routes.find(route => route.path === '/api/cete/' + path)!
    const request = path === 'messages'
      ? new Request(url + '?botId=' + botId + '&sessionId=' + sessionId)
      : new Request(url, { method: 'POST', body: JSON.stringify({ botId, sessionId, messageId: 'msg-1', text: 'do not send' }) })
    const response = await route.fetch(request)
    assert.equal(response.status, 404)
    assert.equal((await response.json()).code, 'CETE_NOT_FOUND')
  }
  assert.equal(store.getMessages(botId)[0]?.text, 'must remain private')
  assert.equal(store.getMessageCount({ targetId: 'room-council', sessionId }), 0)
})

test('An id wins over a newer agent name and a DM cannot become a shared room in place', t => {
  const store = sessionFixture(testTempDir(t, 'cete-session-name-'))
  const targetId = 'bot-architect'
  const alias = store.saveBot({ name: targetId, kind: 'bot' })
  const session = store.createSession(alias.id, { title: 'Alias history' })
  assert.throws(() => store.saveBot({ id: targetId, name: 'Converted', kind: 'room', memberIds: [alias.id] }),
    { code: 'CETE_INVALID_ARGS' })
  assert.equal(store.deleteBot(targetId).deleted.id, targetId)
  assert.equal(store.getSession(alias.id, session.id).title, 'Alias history')
})

test('Bulk cleanup preflights other hosts before touching the first history', t => {
  const dir = testTempDir(t, 'cete-session-cleanup-')
  const store = sessionFixture(dir)
  const peer = new CeteStore(dir)
  const ref = { targetId: 'bot-architect', sessionId: store.createSession('bot-architect', { title: 'Keep' }).id }
  store.appendMessage(ref, message('keep'))
  const release = peer.claimConversation(store.listBots().at(-1)!.id)
  try {
    assert.throws(() => store.cleanupStorage({ clearHistory: true }), { code: 'CETE_RUN_ACTIVE' })
    assert.equal(store.getMessageCount(ref), 1)
    assert.equal(peer.isConversationBusy(ref.targetId), false)
  } finally {
    release()
  }
})

test('A redirected session history cannot be read or overwritten', t => {
  const dir = testTempDir(t, 'cete-session-link-')
  const store = sessionFixture(dir)
  const targetId = 'bot-architect'
  const ref = { targetId, sessionId: store.createSession(targetId, { title: 'Isolated' }).id }
  const root = join(dir, 'sessions')
  const folder = join(root, readdirSync(root)[0]!)
  const link = join(folder, ref.sessionId + '.json')
  const other = join(dir, 'unrelated.json')
  writeFileSync(other, '[]')
  try {
    symlinkSync(other, link, 'file')
  } catch (error) {
    if (process.platform !== 'win32' || (error as NodeJS.ErrnoException).code !== 'EPERM') throw error
    symlinkSync(join(dir, 'attachments'), link, 'junction')
  }
  assert.throws(() => store.readAllMessages(ref), { code: 'CETE_RUN_FAILED' })
  assert.throws(() => store.appendMessage(ref, message('wrong path')), { code: 'CETE_RUN_FAILED' })
  assert.equal(readFileSync(other, 'utf8'), '[]')
})
