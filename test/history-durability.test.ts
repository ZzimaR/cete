import test from 'node:test'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CeteStore } from '../packages/dsh-plugin/lib/index.js'
import { testTempDir } from './fixtures/cleanup.ts'

const msg = (text: string) => ({ role: 'user', text, status: 'done' } as const)

test('migrate once, retain more than 1000 rows, search and page across the old boundary', t => {
  const dir = testTempDir(t, 'history-migrate-')
  const store = new CeteStore(dir)
  const id = store.listBots()[0]!.id
  const path = join(dir, 'history', id + '.json')
  const original = JSON.stringify(Array.from({ length: 1000 }, (_, i) => ({
    ...msg(i ? 'entry ' + i : 'Alpha "Case" 中文测试'), id: 'm' + i, seq: i + 1, timestampMs: i,
  })))
  writeFileSync(path, original)
  const previous = store.getMessagePage(id, { limit: 1 })
  assert.equal(readFileSync(path, 'utf8'), original)
  assert.equal(store.appendMessage(id, msg('next')).seq, 1001)
  assert.equal(readFileSync(path + '.pre-sqlite', 'utf8'), original)
  assert.equal(existsSync(path), false)
  const peer = new CeteStore(dir)
  assert.equal(peer.getMessageCount(id), 1001)
  assert.equal(peer.getMessages(id, { limit: 1, beforeSeq: 2 })[0]?.id, 'm0')
  for (const needle of ['alpha', '"Case"', '中文测', '测试']) assert.equal(peer.searchHistory(needle, id)[0]?.messageId, 'm0')
  const delta = peer.getMessagePage(id, { cursorId: 'm999', prefix: previous.prefix })
  assert.equal(delta.messages.at(-1)?.seq, 1001)
  assert.equal(peer.appendMessage(id, msg('another')).seq, 1002)
  const cursor = store.getMessagePage(id)
  peer.deleteMessage(id, 'm0')
  assert.equal(store.getMessagePage(id, { cursorId: cursor.messages.at(-1)!.id, prefix: cursor.prefix }).reset, true)
  assert.equal(store.getMessageCount(id), 1001)
  assert.deepEqual(store.searchHistory('中文测', id), [])
  assert.equal(store.clearMessages(id).cleared, 1001)
  assert.equal(peer.getMessageCount(id), 0)
})

test('malformed migration and duplicate IDs never replace a readable history', t => {
  const dir = testTempDir(t, 'history-failed-')
  const store = new CeteStore(dir)
  const id = store.listBots()[0]!.id
  const path = join(dir, 'history', id + '.json')
  const broken = JSON.stringify([{ ...msg('old'), id: 'duplicate', seq: 2 }, { ...msg('old'), id: 'duplicate', seq: 3 }])
  writeFileSync(path, broken)
  assert.throws(() => store.appendMessage(id, msg('new')))
  assert.equal(readFileSync(path, 'utf8'), broken)
  assert.equal(existsSync(join(dir, 'history', id + '.sqlite')), false)
  writeFileSync(path, '[]')
  store.appendMessage(id, { ...msg('first'), id: 'first' })
  assert.throws(() => store.appendMessage(id, { ...msg('second'), id: 'first' }))
  assert.equal(store.getMessages(id)[0]!.text, 'first')
})

test('a broken room and named session stay visible without blocking healthy targets or accepting writes', t => {
  const dir = testTempDir(t, 'history-isolated-')
  const store = new CeteStore(dir)
  const id = store.listBots()[0]!.id
  const healthy = store.saveBot({ name: 'Healthy' })
  const ref = { targetId: id, sessionId: store.createSession(id, { title: 'Review' }).id }
  for (const target of [id, ref, healthy.id]) store.appendMessage(target, msg('searchable'))
  const root = join(dir, 'sessions')
  const named = join(root, readdirSync(root)[0]!, ref.sessionId + '.sqlite')
  for (const path of [named, join(dir, 'history', id + '.sqlite')]) {
    assert.ok(existsSync(path))
    writeFileSync(path, 'damaged')
  }
  assert.equal(store.listPublicBots().length, 2)
  assert.equal(store.listSessions(id).length, 2)
  assert.equal(store.listAllSessions().length, 3)
  assert.equal(store.searchHistory('searchable')[0]?.botId, healthy.id)
  assert.throws(() => store.appendMessage(ref, msg('no')))
  assert.throws(() => store.appendMessage(id, msg('no')))
  assert.equal(readFileSync(named, 'utf8'), 'damaged')
  assert.equal(store.appendMessage(healthy.id, msg('yes')).seq, 2)
})

test('after process loss with dirty pages, reopen on the last committed turn and append exactly once', t => {
  const dir = testTempDir(t, 'history-rollback-')
  const store = new CeteStore(dir)
  const id = store.listBots()[0]!.id
  store.appendMessage(id, msg('committed'))
  const path = join(dir, 'history', id + '.sqlite')
  const child = spawnSync(process.execPath, ['-e', `
    const db = new (require('node:sqlite').DatabaseSync)(process.argv[1])
    db.exec("PRAGMA cache_size=2; BEGIN IMMEDIATE; UPDATE messages SET data=zeroblob(2000000)")
    process.exit(23)
  `, path], { windowsHide: true, timeout: 15000 })
  assert.equal(child.status, 23)
  const restarted = new CeteStore(dir)
  assert.equal(restarted.getMessagePage(id).messages[0]?.text, 'committed')
  assert.equal(restarted.appendMessage(id, msg('next')).seq, 2)
  assert.deepEqual(store.readAllMessages(id).map(row => row.text), ['committed', 'next'])
})
