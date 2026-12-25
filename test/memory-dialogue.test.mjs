import assert from 'node:assert/strict'
import test from 'node:test'
import { CeteRuntime, CeteStore, shouldAttemptMemoryExtraction } from '../lib/index.js'
import { previousExchange } from '../src/host/memory/extraction.ts'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

function fixture(t) {
  const store = new CeteStore(testTempDir(t, 'cete-exchange-'), { seedDefaults: false })
  const calls = []
  const llm = {
    listProviders: () => [{ id: 'mock', models: [{ id: 'm', name: 'm' }], available: true }],
    async *stream(req) {
      calls.push(JSON.stringify(req.messages))
      const suggestions = await reply()
      yield { type: 'text-delta', text: JSON.stringify({ suggestions }) }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const runtime = trackDisposable(t, new CeteRuntime({ get: k => k === 'llm' ? llm : undefined },
    store, { memoryWritePolicy: 'auto' }))
  const bot = store.saveBot({ name: 'Mika', kind: 'bot', mode: 'chat',
    modelConfig: { source: 'dsh', provider: 'mock', model: 'm' } })
  let reply
  const say = (text, sender) => store.appendMessage(bot.id, {
    role: sender ? 'bot' : 'user', senderId: sender?.id, status: 'done', text,
  })
  const run = async (text, generate) => {
    reply = generate
    const msg = say(text)
    await runtime.extractMemoriesForRun(bot, msg, [say('收到。', bot)])
    return msg
  }
  return { store, db: runtime.memory, bot, calls, say, run }
}

test('Brief preferences pass the durable-signal filter without enabling trivial, private or one-off messages', () => {
  assert.equal(shouldAttemptMemoryExtraction('默认横屏', []), true)
  for (const text of ['嗯', '下班啦', '这次例外用横屏', '记住 sk-12345678901234567890']) {
    assert.equal(shouldAttemptMemoryExtraction(text, []), false)
  }
})

test('Only a completed pair from the same speaker can supply a referent', () => {
  const user = { role: 'user', status: 'done', text: '纸张规格？' }
  const bot = { role: 'bot', status: 'done', text: 'A5', senderId: 'print' }
  assert.ok(previousExchange([user, bot], 'print'))
  assert.equal(previousExchange([{ ...user, dmFromBotId: 'other' }, bot], 'print'), undefined)
  for (const patch of [{ senderId: 'other' }, { reviewTaskId: 'review' }, { sharedDecisionRefs: [{}] },
    { attachments: [{}] }, { steps: [{}] }, { text: 'sk-12345678901234567890' }, { status: 'aborted' }]) {
    assert.equal(previousExchange([user, { ...bot, ...patch }], 'print'), undefined)
  }
})

test('A revision is attributed to the user who supplied it, only after approval', async t => {
  const { db, run, calls } = fixture(t)
  const source = await run('默认横版，另有无关说明', () => [
    { action: 'ADD', type: 'preference', scope: 'bot', content: '默认横版' },
  ])
  const [original] = db.list({ status: 'active' })
  assert.equal(original.sourceMessageId, source.id)
  assert.equal(original.dmOnly, true)
  db.create({ scope: original.scope, scopeId: original.scopeId, dmOnly: true, content: '无关条目', importance: 1 })
  const revision = await run('以后改用竖版', () => [
    { action: 'UPDATE', scope: 'bot', targetMemoryId: original.id, type: 'preference', content: '默认竖版' },
  ])
  assert.ok(calls.at(-1).includes(original.id))
  assert.doesNotMatch(calls.at(-1), /无关说明|无关条目/)
  const [pending] = db.list({ status: 'pending' })
  assert.equal(pending.targetMemoryId, original.id)
  assert.equal(db.get(original.id).sourceMessageId, source.id)
  const approved = db.confirmPending(pending.id, { action: 'approve' }).applied
  assert.equal(approved.sourceMessageId, revision.id)
  assert.equal(approved.content, '默认竖版')
})

test('Deleting an exchange during extraction invalidates the result, appending a new turn does not', async t => {
  const { db, bot, say, store, run } = fixture(t)
  say('对账单怎么寄？')
  const earlier = say('可以用快递。', bot)
  await run('纠正，应该用快递。', () => {
    store.deleteMessage(bot.id, earlier.id)
    return [{ action: 'ADD', scope: 'bot', type: 'decision', content: '对账单寄快递' }]
  })
  assert.equal(db.list({ status: 'all' }).length, 0)
  await run('默认短信通知', () => {
    say('这周什么时候交货？')
    return [{ action: 'ADD', scope: 'bot', type: 'preference', content: '默认短信通知' }]
  })
  assert.equal(db.list({ status: 'active' })[0].content, '默认短信通知')
})
test('A late reply cannot recreate a deleted user request', async t => {
  const { db, bot, store, run } = fixture(t)
  await run('以后用公制', () => {
    const [user] = store.getMessages(bot.id)
    store.deleteMessage(bot.id, user.id)
    return [{ action: 'ADD', type: 'preference', scope: 'bot', content: user.text }]
  })
  assert.equal(db.list({ status: 'all' }).length, 0)
})
