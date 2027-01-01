import assert from 'node:assert/strict'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { CeteRuntime, CeteStore } from '../packages/core/src/host.ts'
import { CeteMemoryService } from '../packages/core/src/memory/service.ts'
import { LocalRecall } from '../packages/core/src/memory/recall/hybrid.ts'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'
import { wireText } from './fixtures/wire.ts'

function fixture(t) {
  const dir = testTempDir(t, 'cete-value-')
  const store = new CeteStore(dir, { seedDefaults: false })
  const cfg = { memoryWritePolicy: 'learn' }
  const calls = []
  const llm = {
    listProviders: () => [{ id: 'mock', models: [{ id: 'm', name: 'm' }], available: true }],
    async *stream(request) {
      calls.push(request)
      yield { type: 'text-delta', text: '{"authority":false,"decision":"fact"}' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const open = () => trackDisposable(t, new CeteRuntime({ get: k => k === 'llm' ? llm : undefined }, store, cfg))
  const runtime = open()
  const db = runtime.memory
  const bot = store.saveBot({ name: 'Mika', kind: 'bot', mode: 'chat',
    modelConfig: { source: 'dsh', provider: 'mock', model: 'm' } })
  const source = (text, sessionId, timestampMs = Date.now() - 1000) => {
    const target = sessionId ? { targetId: bot.id, sessionId } : bot.id
    const message = store.appendMessage(target, { role: 'user', status: 'done', text, timestampMs })
    db.agreements.record('bot', bot.id, message.id, text, false, undefined, undefined, undefined, 'fact', sessionId)
    return db.list().find(m => m.sourceMessageId === message.id)
  }
  const read = (userText, opts = {}, host = runtime) => host.maintenance.buildContext({
    speaker: bot, personalTurn: true, userText, baseSystemPrompt: '', allSkills: [], memoryService: host.memory,
    ...opts,
  }, new AbortController().signal)
  const learn = async text => {
    const user = store.appendMessage(bot.id, { role: 'user', status: 'done', text })
    const reply = store.appendMessage(bot.id, { role: 'bot', senderId: bot.id, status: 'done', text: '收到。' })
    return runtime.extractMemoriesForRun(bot, user, [reply])
  }
  return { dir, store, runtime, open, db, bot, cfg, calls, source, read, learn }
}

const question = '我的海岛套票实付多少，走哪个门？'
const old = '我买的海岛套票实付320元。入场要走西门。'
const correction = '更正，我买的海岛套票实付230元。'

test('Authorized writes reach the actual chat request once, with verified offsets and no superseded price', async t => {
  const { bot, calls, runtime, learn, db, cfg } = fixture(t)
  assert.equal(await learn(old), 1)
  assert.equal(await learn(correction), 1)
  assert.equal(await learn('好的'), 0)
  assert.equal(await learn('只限这次，用绿色。'), 0)
  assert.equal(db.list().length, 2)
  db.create({ scope: 'bot', scopeId: bot.id, type: 'fact', content: old })
  db.create({ scope: 'user', type: 'preference', pinned: true, content: '请用短句' })
  cfg.semanticRecall = true
  const offset = calls.length
  const { replies } = await runtime.ask({ botIdOrName: bot.id, text: question })
  const request = calls[offset]
  const wire = JSON.stringify([request.system, request.messages])
  assert.doesNotMatch(wire, /320元/)
  assert.equal(wire.match(/230元/g)?.length, 1)
  assert.equal(wire.match(/走西门/g)?.length, 1)
  assert.match(wire, /请用短句/)
  const trace = replies[0].contextTrace
  assert.equal(trace.coda?.mode, 'requested')
  const sources = trace.loadedMemories.filter(m => m.quote)
  assert.equal(sources.length, 2)
  for (const m of sources) {
    const r = db.require(m.id)
    assert.equal(m.quote.messageId, r.sourceMessageId)
    for (const span of m.quote.spans) {
      assert.equal(span.role, 'user')
      assert.ok(request.system.includes(r.content.slice(span.start, span.end)))
    }
  }
})

test('Privacy, restricted history and insufficient evidence do not fall through to the chat window', async t => {
  const { bot, calls, runtime, source, read, cfg } = fixture(t)
  source('树莓书店的取书编号是7723。记得保密。')
  const q = '树莓书店的取书编号是多少？'
  await runtime.ask({ botIdOrName: bot.id, text: q })
  assert.doesNotMatch(wireText(calls[0]), /7723/)
  const only = await read('仅根据这条信息回答，树莓书店编号？')
  assert.equal(only.trace.coda?.mode, 'closed')
  assert.deepEqual(only.codaHistory, [])
  // Writing for other people keeps the conversation, without the confidential turn.
  const shared = await read('帮我写一条发到群里的树莓书店公告')
  assert.equal(shared.trace.coda?.mode, 'closed')
  assert.equal(shared.codaHistory[0].text, q)
  assert.doesNotMatch(wireText([shared.systemPrompt, shared.codaHistory]), /7723/)
  cfg.memoryWritePolicy = 'manual'
  const manualRes = await read(q)
  assert.doesNotMatch(wireText([manualRes.systemPrompt, manualRes.codaHistory]), /7723/)
  cfg.memoryWritePolicy = 'learn'
  cfg.backgroundModelMode = 'off'
  assert.doesNotMatch(wireText([(await read(q)).systemPrompt, (await read(q)).codaHistory]), /7723/)
})

test('Withdrawals, holds, expiry, source deletion and reopening cannot restore cached evidence', async t => {
  const { db, open, read, store, bot, runtime } = fixture(t)
  const id = bot.id
  const row = store.appendMessage(id, { role: 'user', status: 'done', text: old })
  db.agreements.record('bot', id, row.id, old, false, undefined, undefined, undefined, 'fact')
  const [m] = db.list()
  assert.match((await read(question)).systemPrompt, /320/)
  const hold = db.create({ scope: 'bot', scopeId: id, dmOnly: true, status: 'pending',
    suggestedAction: 'archive', targetMemoryId: m.id, content: old })
  assert.doesNotMatch((await read(question)).systemPrompt, /320/)
  db.confirmPending(hold.id, { action: 'dismiss' })
  db.update(m.id, { expiresAtMs: Date.now() - 1000 })
  assert.doesNotMatch((await read(question)).systemPrompt, /320/)
  db.update(m.id, { expiresAtMs: null })
  db.archive(m.id)
  assert.doesNotMatch((await read(question)).systemPrompt, /320/)
  db.restore(m.id)
  assert.match((await read(question)).systemPrompt, /320/)
  db.remove(m.id)
  runtime.dispose()
  const next = open()
  const result = await read(question, {}, next)
  assert.doesNotMatch(wireText([result.systemPrompt, result.codaHistory]), /320/)
  const msg = store.appendMessage(id, { role: 'user', status: 'done', text: correction })
  next.memory.agreements.record('bot', id, msg.id, correction, false)
  assert.match((await read(question, {}, next)).systemPrompt, /230/)
  store.deleteMessage(id, msg.id)
  assert.doesNotMatch((await read(question, {}, next)).systemPrompt, /230/)
})

test('Calendar opt-in, explicit questions, busy turns, failed delivery and same-day deduplication', async t => {
  const { cfg, store, source, bot, read } = fixture(t)
  const yesterday = new Date()
  yesterday.setDate(yesterday.getDate() - 1)
  const row = source('明天我约好去拿照片。昨天修车花了八百元。', undefined, +yesterday)
  assert.doesNotMatch((await read('早安')).systemPrompt, /照片/)
  assert.match((await read('今天有什么安排？')).systemPrompt, /拿照片/)
  cfg.memoryReminders = true
  assert.doesNotMatch((await read('正在开会，晚点再聊。')).systemPrompt, /照片/)
  const due = await read('早安')
  assert.match(due.systemPrompt, /拿照片/)
  assert.doesNotMatch(due.systemPrompt, /八百元/)
  assert.equal(due.trace.loadedMemories[0].id, row.id)
  const reply = { role: 'bot', text: '收到', senderId: bot.id, contextTrace: due.trace }
  store.appendMessage(bot.id, { ...reply, status: 'error' })
  assert.match((await read('早安')).systemPrompt, /拿照片/)
  store.appendMessage(bot.id, { ...reply, status: 'done' })
  assert.doesNotMatch((await read('早安')).systemPrompt, /拿照片/)
})

test('Sessions, clean chats, English, mixed input, rooms and consultations use the intended audience', async t => {
  const { read, bot, store, source, db } = fixture(t)
  const sessionId = store.createSession(bot.id, { title: 'A' }).id
  const other = store.createSession(bot.id, { title: 'B' }).id
  const clean = store.createSession(bot.id, { title: 'C', contextMode: 'clean' }).id
  source(old, sessionId)
  assert.match((await read(question, { sessionId })).systemPrompt, /320/)
  for (const id of [other, clean, undefined]) assert.doesNotMatch((await read(question, { sessionId: id })).systemPrompt, /320/)
  source('The secret lighthouse reference is LW994.', sessionId)
  assert.doesNotMatch((await read('lighthouse reference', { sessionId: other })).systemPrompt, /LW994/)
  assert.match((await read('lighthouse reference', { sessionId })).systemPrompt, /LW994/)
  store.archiveSession(bot.id, sessionId)
  assert.doesNotMatch((await read(question, { sessionId })).systemPrompt, /320/)
  db.create({ scope: 'bot', scopeId: bot.id, type: 'fact', content: 'The telescope identifier is PN882.' })
  const en = await read('What was the telescope identifier?')
  assert.equal(en.trace.coda?.mode, undefined)
  assert.match(en.systemPrompt, /PN882/)
  assert.match((await read('telescope 的编号是什么？')).systemPrompt, /PN882/)
  const room = store.saveBot({ kind: 'room', name: 'R', memberIds: [bot.id], useRoleMemory: false })
  db.create({ scope: 'room', scopeId: room.id, type: 'decision', content: '群内海岛套票编号 R445' })
  const r = await read(question, { room, personalTurn: false })
  assert.match(r.systemPrompt, /R445/)
  assert.doesNotMatch(r.systemPrompt, /320/)
  assert.equal(r.trace.coda?.mode, undefined)
  assert.doesNotMatch((await read(question, { personalTurn: false, conversationId: room.id })).systemPrompt, /320/)
})

test('A slow encoder cannot authorize a stale snapshot, and a failed encoder uses lexical Value', async t => {
  const { read, source, runtime, db, cfg } = fixture(t)
  const row = source(old)
  runtime.maintenance.localRecall = new LocalRecall(async () => { throw Error('offline') })
  assert.match((await read(question)).systemPrompt, /320/)
  runtime.maintenance.localRecall = new LocalRecall(async () => {
    cfg.memoryWritePolicy = 'manual'
    return Float32Array.of(1)
  })
  assert.equal((await read(question)).trace.coda?.mode, 'closed')
  cfg.memoryWritePolicy = 'learn'
  runtime.maintenance.localRecall = new LocalRecall(async () => {
    db.archive(row.id)
    return Float32Array.of(1)
  })
  const result = await read(question)
  assert.equal(result.trace.coda?.mode, 'unavailable')
  assert.doesNotMatch(result.systemPrompt, /320/)
})

test('Manual edits and imported notes keep their provenance without reviving the original', async t => {
  const { source, db, bot, read } = fixture(t)
  const m = source(old)
  db.update(m.id, { content: '海岛套票调整为 509 元' })
  const imported = db.create({ scope: 'bot', scopeId: bot.id, type: 'fact', content: '海岛套票导入编号 Q773' })
  const summary = db.create({ scope: 'bot', scopeId: bot.id, type: 'fact', dmOnly: true,
    sourceConversationId: bot.id, sourceMessageId: m.sourceMessageId, content: '海岛套票整理记录 J626' })
  const result = await read(question)
  assert.match(result.systemPrompt, /J626/)
  assert.match(result.systemPrompt, /509/)
  assert.match(result.systemPrompt, /Q773/)
  assert.doesNotMatch(result.systemPrompt, /320/)
  assert.deepEqual(new Set(result.trace.loadedMemories.map(r => r.id)), new Set([imported.id, m.id, summary.id]))
  assert.ok(result.trace.loadedMemories.every(r => !r.quote))
  assert.deepEqual(result.codaHistory, [])
})

test('A private commitment written to the existing calendar uses Value timing and preserves its expiry', async t => {
  const { db, bot, store, read, cfg } = fixture(t)
  const now = new Date()
  const start = +new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const day = 86400000
  const text = '明天上午十点约好去看展。'
  const row = store.appendMessage(bot.id, { role: 'user', status: 'done', timestampMs: start - day / 2, text })
  db.agreements.record('bot', bot.id, row.id, text, false, undefined, undefined, { start, end: start + 2 * day })
  assert.doesNotMatch((await read('早安')).systemPrompt, /看展/)
  cfg.memoryReminders = true
  assert.match((await read('早安')).systemPrompt, /看展/)
  assert.equal(db.agreements.commitments(bot.id).length, 1)
  const prevCoda = process.env.CETE_CODA
  t.after(() => { if (prevCoda === undefined) delete process.env.CETE_CODA; else process.env.CETE_CODA = prevCoda })
  process.env.CETE_CODA = '0'
  assert.match((await read('早安')).systemPrompt, /due today.*看展/)
})

test('After local encoding starts, a different host can still revoke the exact source', async t => {
  const { read, source, runtime, dir } = fixture(t)
  const row = source(old)
  const peer = trackDisposable(t, new CeteMemoryService(dir))
  let changed = false
  runtime.maintenance.localRecall = new LocalRecall(async () => {
    if (!changed) peer.archive(row.id)
    changed = true
    return Float32Array.of(1)
  })
  assert.equal((await read(question)).trace.coda?.mode, 'unavailable')
  assert.doesNotMatch((await read(question)).systemPrompt, /320/)
})

test('Existing database, default-off, enable, disable, reopen and restore preserve curated notes', async t => {
  const { db, dir, source, read, cfg, open, runtime } = fixture(t)
  source(old)
  source(correction)
  const note = db.create({ scope: 'bot', scopeId: db.list()[0].scopeId, dmOnly: true, type: 'summary', content: '海岛套票备忘 ABC45' })
  runtime.dispose()
  const sqlite = new DatabaseSync(join(dir, 'memory.sqlite'))
  sqlite.exec('DROP TABLE memory_withdrawals')
  sqlite.close()
  const prevCoda = process.env.CETE_CODA
  t.after(() => { if (prevCoda === undefined) delete process.env.CETE_CODA; else process.env.CETE_CODA = prevCoda })
  process.env.CETE_CODA = '0'
  const upgraded = open()
  assert.match((await read(question, {}, upgraded)).systemPrompt, /320/)
  delete process.env.CETE_CODA
  const result = await read(question, {}, upgraded)
  assert.doesNotMatch(result.systemPrompt, /320/)
  assert.match(result.systemPrompt, /ABC45/)
  assert.equal(result.trace.loadedMemories.find(m => m.id === note.id).quote, undefined)
  process.env.CETE_CODA = '0'
  assert.match((await read(question, {}, upgraded)).systemPrompt, /320/)
  upgraded.dispose()
  const restored = trackDisposable(t, new CeteMemoryService(dir))
  assert.equal(restored.list().length, 3)
  assert.equal(restored.require(note.id).content, note.content)
})
