import test from 'node:test'
import assert from 'node:assert/strict'
import { CeteRuntime, CeteStore } from '../packages/core/src/host.ts'
import { correctedQuotes } from '../packages/core/src/memory/coda/reader.ts'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'
import { wireText } from './fixtures/wire.ts'

const plans = '方案一西湖骑行。方案二灵隐徒步。方案三良渚看展。'

function fixture(t) {
  const store = new CeteStore(testTempDir(t, 'cete-window-'), { seedDefaults: false })
  const cfg = { memoryWritePolicy: 'learn' }
  const calls = []
  let answer = plans
  const llm = {
    listProviders: () => [{ id: 'mock', models: [{ id: 'm', name: 'm' }], available: true }],
    async *stream(request) {
      calls.push(request)
      const background = JSON.stringify(request.messages).includes('prior')
      yield { type: 'text-delta', text: background ? '{"authority":false,"decision":"none"}' : answer }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const runtime = trackDisposable(t, new CeteRuntime({ get: k => k === 'llm' ? llm : undefined }, store, cfg))
  const bot = store.saveBot({ name: 'Mika', kind: 'bot', mode: 'chat',
    modelConfig: { source: 'dsh', provider: 'mock', model: 'm' } })
  /** Sends one message and returns the conversation the model received. */
  const say = async (text, reply = '好的。') => {
    answer = reply
    const from = calls.length
    const { replies } = await runtime.ask({ botIdOrName: bot.id, text })
    const request = calls.slice(from).find(c => !JSON.stringify(c.messages).includes('prior'))
    return { trace: replies[0].contextTrace, wire: wireText(request.messages), system: wireText(request.system) }
  }
  const save = text => {
    const source = store.getMessages(bot.id, { limit: 50 }).filter(m => m.role === 'user' && m.text === text).at(-1)
    assert.equal(runtime.memory.agreements.record('bot', bot.id, source.id, text, false, undefined, undefined, undefined, 'fact'), 1)
    return runtime.memory.list().find(m => m.sourceMessageId === source.id)
  }
  return { store, cfg, runtime, bot, say, save, db: runtime.memory }
}

test('A reply that used a pinned memory stays in the conversation', async t => {
  const { say, db } = fixture(t)
  db.create({ scope: 'user', type: 'preference', pinned: true, content: '请用短句' })
  await say('给我三个杭州周末行程方案', plans)
  assert.match((await say('第二个展开说说')).wire, /灵隐徒步/)
})

test('Saving a message does not remove the exchange that followed it', async t => {
  const { say, save } = fixture(t)
  const text = '以后方案都按人均三百元以内来做'
  await say(text, '明白，那我推荐灵隐徒步加素斋。')
  save(text)
  assert.match((await say('你刚推荐的那个要走多久？')).wire, /灵隐徒步加素斋/)
})

test('Turns without recall keep the conversation and say why memory was left out', async t => {
  const { say, save } = fixture(t)
  await say('给我三个杭州周末行程方案', plans)
  await say('我对花生过敏')
  save('我对花生过敏')
  for (const [text, reason] of [
    ['把刚才的方案整理成文案，帮我发给客户', 'sharing'],
    ['帮我把方案写清楚。' + '背景资料很多。'.repeat(240), 'long'],
  ]) {
    const { trace, wire, system } = await say(text)
    assert.equal(trace.coda?.mode, 'closed')
    assert.equal(trace.coda?.reason, reason)
    assert.match(wire, /灵隐徒步/)
    assert.doesNotMatch(system, /花生/)
  }
  const only = await say('仅根据以下内容回答，苹果是什么颜色？')
  assert.equal(only.trace.coda?.reason, 'current_only')
  assert.doesNotMatch(only.wire, /灵隐徒步/)
})

test('No notice when there was no memory to leave out', async t => {
  const { say } = fixture(t)
  await say('给我三个杭州周末行程方案', plans)
  const { trace } = await say('把刚才的方案整理成文案，帮我发给客户')
  assert.equal(trace.coda?.reason, undefined)
})

test('Deleted, archived, edited and confidential quotes leave the window with their replies', async t => {
  for (const change of ['remove', 'archive', 'edit', 'secret']) {
    const { say, save, db } = fixture(t)
    const text = '我的取书编号是7723。' + (change === 'secret' ? '记得保密。' : '')
    await say(text, '记下了，取书编号 7723。')
    const saved = save(text)
    if (change === 'remove') db.remove(saved.id)
    if (change === 'archive') db.archive(saved.id)
    if (change === 'edit') db.update(saved.id, { content: '取书编号改用新的' })
    const { wire } = await say('今天有点累，陪我聊聊')
    assert.doesNotMatch(wire, /7723/, change)
  }
})

test('Pinning a cited memory keeps earlier replies, deleting it drops them', async t => {
  const { say, db } = fixture(t)
  const pref = db.create({ scope: 'user', type: 'preference', pinned: true, content: '称呼我为小禾' })
  await say('给我三个杭州周末行程方案', '小禾，' + plans)
  db.update(pref.id, { importance: 5 })
  assert.match((await say('第二个展开说说')).wire, /灵隐徒步/)
  db.remove(pref.id)
  assert.doesNotMatch((await say('第三个呢')).wire, /小禾/)
})

test('A corrected value does not return through an old message or reply', async t => {
  const { say, save } = fixture(t)
  const old = '我买的海岛套票实付320元。入场要走西门。', correction = '更正，我买的海岛套票实付230元。'
  await say(old, '收到，套票实付320元。')
  save(old)
  await say('我的海岛套票实付多少？', '你实付320元。')
  await say(correction, '已更正。')
  save(correction)
  const { wire, system } = await say('我的海岛套票实付多少，走哪个门？')
  assert.doesNotMatch(wire + system, /320/)
  assert.equal((wire + system).match(/230元/g)?.length, 1)
  assert.match(system, /走西门/)
})

test('The memory page can tell a replaced quote from a current one', async t => {
  const { say, save, db } = fixture(t)
  const old = '我买的海岛套票实付320元。入场要走西门。', correction = '更正，我买的海岛套票实付230元。'
  for (const text of [old, correction, '我对花生过敏。']) { await say(text); save(text) }
  const marks = correctedQuotes(db, db.list())
  assert.deepEqual([...marks.keys()], [db.list().find(m => m.content === old).id])
  const [mark] = marks.values()
  assert.equal(mark.content, '我买的海岛套票实付230元。')
  // Only the outdated sentence is struck through.
  assert.deepEqual(mark.spans.map(([start, end]) => old.slice(start, end)), ['我买的海岛套票实付320元。'])
})

test('A reply that quoted a confidential memory before Coda was on leaves with its source', async t => {
  const { say, save } = fixture(t)
  const prevCoda = process.env.CETE_CODA
  t.after(() => { if (prevCoda === undefined) delete process.env.CETE_CODA; else process.env.CETE_CODA = prevCoda })
  const text = '书店的仓库编号是8841，这个要保密。'
  await say(text, '好的，不外传。')
  save(text)
  process.env.CETE_CODA = '0'
  const asked = await say('书店的仓库编号是多少？', '仓库编号是8841。')
  delete process.env.CETE_CODA
  assert.ok(asked.trace.loadedMemories.length)
  const { wire, system } = await say('写一段介绍书店的文案，我要发给客户')
  assert.doesNotMatch(wire + system, /8841/)
})
