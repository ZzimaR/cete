import assert from 'node:assert/strict'
import test from 'node:test'
import { recallMemories } from '../packages/core/src/memory/retrieval.ts'
import { CeteRuntime, CeteStore } from '../packages/core/src/host.ts'
import { shouldAttemptMemoryExtraction } from '../packages/core/src/memory/extraction.ts'
import { previousExchange } from '../packages/core/src/memory/extraction.ts'
import { commitmentSubjects, commitmentWindow } from '../packages/core/src/memory/lifecycle.ts'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

function fixture(t, config = { memoryWritePolicy: 'auto' }) {
  const store = new CeteStore(testTempDir(t, 'cete-exchange-'), { seedDefaults: false })
  const calls = []
  const llm = {
    listProviders: () => [{ id: 'mock', models: [{ id: 'm', name: 'm' }], available: true }],
    async *stream(req) {
      calls.push(JSON.stringify(req.messages))
      const respond = reply
      const suggestions = await respond()
      const text = typeof suggestions === 'string' ? suggestions : JSON.stringify({ suggestions })
      yield { type: 'text-delta', text }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const runtime = trackDisposable(t, new CeteRuntime({ get: k => k === 'llm' ? llm : undefined },
    store, config))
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
  return { store, db: runtime.memory, bot, calls, say, run, runtime }
}

test('A private due item can surface once after a successful reply, never during an inspection', async t => {
  const { store, bot, db, run, runtime } = fixture(t, { memoryWritePolicy: 'learn' })
  await run('我今天要给供应商回复交期。', () => '{"authority":false,"decision":"due","date":"今天"}')
  const [item] = db.agreements.commitments(bot.id)
  assert.ok(item.record.dmOnly)
  const context = overrides => runtime.maintenance.buildContext({ speaker: bot, allSkills: [], memoryService: db,
    baseSystemPrompt: '', personalTurn: true, userText: '帮我选一首轻音乐', ...overrides }, new AbortController().signal)
  for (const opts of [{ independentReview: true }, { inspectOnly: true }, { personalTurn: false },
    { currentTaskId: 'task' }, { conversationId: 'another' }, { memoryTokenBudget: 32 }]) {
    assert.doesNotMatch((await context(opts)).systemPrompt, /供应商/)
  }
  assert.equal(recallMemories(db, { botId: bot.id, roomId: 'room', queryText: '供应商' }).items.length, 0)
  const built = await context()
  assert.match(built.systemPrompt, /due today.*供应商/)
  const reply = { role: 'bot', senderId: bot.id, text: '收到', contextTrace: built.trace }
  store.appendMessage(bot.id, { ...reply, status: 'error' })
  assert.match((await context()).systemPrompt, /due today/)
  store.appendMessage(bot.id, { ...reply, status: 'done' })
  assert.doesNotMatch((await context({ userText: '供应商交期' })).systemPrompt, /供应商/)
  await run('我明天要查物流单。', () => '{"authority":false,"decision":"due","date":"明天"}')
  assert.doesNotMatch((await context({ userText: '物流单' })).systemPrompt, /物流单/)
  assert.doesNotMatch((await context({ userText: '好' })).systemPrompt, /供应商|物流单/)
})

test('A due item finds its own supporting evidence without displacing direct results', async t => {
  const { db, bot, run, runtime } = fixture(t, { memoryWritePolicy: 'learn' })
  await run('我今天要核对仓库退货地址。', () => '{"authority":false,"decision":"due","date":"今天"}')
  await run('退货地址是溪桥路五号。', () => '{"authority":false,"decision":"keep"}')
  db.create({ scope: 'bot', scopeId: bot.id, content: '仓库退货地址是其他群的情况', type: 'decision' })
  const result = await runtime.maintenance.buildContext({ speaker: bot, allSkills: [], memoryService: db,
    baseSystemPrompt: '', personalTurn: true, userText: '音乐听起来真好' }, new AbortController().signal)
  assert.match(result.systemPrompt, /due today/)
  assert.match(result.systemPrompt, /溪桥路/)
  assert.doesNotMatch(result.systemPrompt, /其他群/)
})

test('A supplement follows a rescheduled item without replacing its deadline or crossing audiences', async t => {
  const { db, bot, run, runtime } = fixture(t, { memoryWritePolicy: 'learn' })
  const context = () => runtime.maintenance.buildContext({ speaker: bot, allSkills: [], memoryService: db,
    baseSystemPrompt: '', personalTurn: true, userText: '有什么轻音乐推荐吗' }, new AbortController().signal)
  await run('我今天要核对退票凭证。', () => '{"authority":false,"decision":"due","date":"今天"}')
  const [old] = db.agreements.commitments(bot.id)
  const source = '最后确定是21张，负责人姓吴。'
  await run(source, () => JSON.stringify({ authority: false, decision: 'fact', related: 0,
    facts: [{ quote: '21张', keys: ['张数'] }, { quote: '负责人姓吴', keys: ['经办人'] },
      { quote: '已签字', keys: ['签字'] }] }))
  const [fact] = db.list({ type: 'fact' })
  assert.equal(fact.content, source)
  assert.deepEqual(fact.tags, ['张数', '经办人'])
  assert.equal(db.agreements.commitments(bot.id)[0].record.id, old.record.id)
  assert.match((await context()).systemPrompt, /21张/)
  await run('退票凭证改到明天上午核对。', () =>
    '{"authority":false,"decision":"due","date":"明天上午","subject":"退票凭证","related":0}')
  assert.equal(db.require(old.record.id).status, 'archived')
  const [current] = db.agreements.commitments(bot.id)
  assert.equal(current.starts, old.record.expiresAtMs)
  const peers = options => db.agreements.peers({ botId: bot.id, includeBotMemory: true,
    omitCommitments: true, ...options }, [current.record.id]).map(p => p.record.id)
  assert.deepEqual(peers({}), [fact.id])
  assert.deepEqual(peers({ roomId: 'room' }), [])
  assert.deepEqual(peers({ botId: 'other' }), [])
  assert.doesNotMatch((await context()).systemPrompt, /due today|退票凭证/)
  await run('退票凭证先不核对了，具体时间待定。', () =>
    '{"authority":false,"decision":"close","subject":"退票凭证","related":1}')
  assert.equal(db.agreements.commitments(bot.id).length, 0)
  assert.equal(db.require(fact.id).status, 'active')
})

test('Compact source history keeps corrected facts together and never returns a partial prefix', async t => {
  const { db, bot, run } = fixture(t, { memoryWritePolicy: 'learn' })
  const history = (limit, options) => db.agreements.local({ botId: bot.id, includeBotMemory: true,
    omitCommitments: true, ...options }, limit).map(m => m.content)
  const initial = '调音台放在南侧。'
  const next = '实际搬到东侧了。'
  await run(initial, () => '{"authority":false,"decision":"fact"}')
  assert.deepEqual(history(2), [])
  await run(next, () => '{"authority":false,"decision":"fact","related":0}')
  assert.deepEqual(history(1), [])
  assert.deepEqual(history(2), [initial, next])
  assert.deepEqual(history(2, { roomId: 'other' }), [])
})

test('An old source is available for reconciliation after unrelated recent work', async t => {
  const { db, bot, run, say, calls } = fixture(t, { memoryWritePolicy: 'learn' })
  await run('石版画的装裱材料是竹子。', () => '{"authority":false,"decision":"fact"}')
  for (let i = 0; i < 26; i++) {
    const text = '第' + i + '号仓库需要通风。'
    db.agreements.record('bot', bot.id, say(text).id, text, false)
  }
  await run('石版画的装裱材料换成木头。', () => '{"authority":false,"decision":"fact","related":0}')
  assert.match(calls.at(-1), /装裱材料是竹子/)
  const records = db.list({ type: 'fact' })
  assert.equal(records.length, 2)
  assert.equal(db.agreements.peers({ botId: bot.id, includeBotMemory: true }, [records[0].id]).length, 2)
})

test('An unsegmented name can distinguish two tasks but a shared name cannot', () => {
  const one = { content: '明晚给吴桐递交抽样表。' }
  const two = { content: '许青等着收另一份抽样表。' }
  assert.ok(commitmentSubjects('吴桐刚通知要改时间。', [one, two]).includes('吴桐'))
  assert.deepEqual(commitmentSubjects('抽样表', [one, two]), [])
  assert.deepEqual(commitmentSubjects('明晚', [one, two]), [])
})

test('A reschedule cannot retire either of two commitments on a shared word or date alone', async t => {
  const { db, bot, run, calls } = fixture(t, { memoryWritePolicy: 'learn' })
  for (const text of ['今天我发维修报价单。', '今天我发采购报价单。']) {
    await run(text, () => '{"authority":false,"decision":"due","date":"今天"}')
  }
  const move = subject => () => JSON.stringify({ authority: false, decision: 'due', related: 0, date: '明天', subject })
  await run('今天的报价单改明天发。', move('报价单'))
  await run('今天的事改到明天。', move('今天'))
  const open = db.agreements.commitments(bot.id)
  assert.equal(open.length, 2)
  assert.equal(open[0].starts, open[1].starts)
  await run('维修报价单改成明天发。', move('维修报价单'))
  assert.match(calls.at(-1), /subjects.*维修/)
  assert.equal(db.agreements.commitments(bot.id).length, 2)
  assert.equal(db.require(open[0].record.id).status, 'archived')
  assert.equal(db.require(open[1].record.id).status, 'active')
})

test('A reschedule keeps only grounded current details and forgets the source on deletion', async t => {
  const { db, bot, run, runtime, store } = fixture(t, { memoryWritePolicy: 'learn' })
  const context = async (overrides = {}) => (await runtime.maintenance.buildContext({
    speaker: bot, allSkills: [], memoryService: db, baseSystemPrompt: '', personalTurn: true,
    userText: '聊聊周末的天气', ...overrides }, new AbortController().signal)).systemPrompt
  const source = await run('明晚我要把木刻样张交给小周，放旧馆。', () =>
    '{"authority":false,"decision":"due","date":"明晚"}')
  const [old] = db.agreements.commitments(bot.id)
  await run('木刻样张提前到今天，交接地点改在新馆。', () => JSON.stringify({
    decision: 'due', authority: false, subject: '木刻样张', related: 0, date: '今天',
    retain: ['把木刻样张交给小周', '明晚', '不存在的内容'],
  }))
  assert.equal(db.require(old.record.id).status, 'archived')
  const prompt = await context()
  assert.match(prompt, /due today/)
  assert.match(prompt, /小周/)
  assert.match(prompt, /新馆/)
  assert.doesNotMatch(prompt, /旧馆|不存在|明晚/)
  assert.doesNotMatch(await context({ personalTurn: false }), /小周/)
  assert.doesNotMatch(await context({ memoryTokenBudget: 30 }), /小周|due today/)
  store.deleteMessage(bot.id, source.id)
  assert.doesNotMatch(await context(), /小周/)
})

test('Repeated moves refer to live source ranges, not copies of prior deadlines', async t => {
  const { db, bot, run, calls, runtime } = fixture(t, { memoryWritePolicy: 'learn' })
  const context = async () => (await runtime.maintenance.buildContext({
    speaker: bot, allSkills: [], memoryService: db, baseSystemPrompt: '', personalTurn: true,
    userText: '你喜欢散步吗' }, new AbortController().signal)).systemPrompt
  const move = date => () => JSON.stringify({ authority: false, decision: 'due', related: 0, date,
    subject: '交接单', retain: ['发到档案室', '六点半', '18:30'] })
  await run('明天六点半（18:30）我把交接单发到档案室。', () => '{"authority":false,"decision":"due","date":"明天"}')
  const [first] = db.agreements.commitments(bot.id)
  await run('交接单改到后天。', move('后天'))
  await run('交接单提前到今天。', move('今天'))
  assert.match(calls.at(-1), /details.*发到档案室/)
  assert.equal(db.agreements.commitments(bot.id).length, 1)
  const prompt = await context()
  assert.match(prompt, /发到档案室/)
  assert.doesNotMatch(prompt, /明天|后天|六点半|18:30/)
  db.remove(first.record.id)
  assert.doesNotMatch(await context(), /档案室/)
})

test('An earlier group of successful reminders cannot starve later commitments', async t => {
  const { db, bot, store, run } = fixture(t, { memoryWritePolicy: 'learn' })
  for (let n = 1; n <= 9; n++) {
    await run('今天要提交第' + n + '份报告。', () => '{"authority":false,"decision":"due","date":"今天"}')
  }
  const records = db.agreements.commitments(bot.id).map(c => c.record)
  assert.equal(records.length, 9)
  store.appendMessage(bot.id, { role: 'bot', senderId: bot.id, text: '收到', status: 'done',
    contextTrace: { loadedMemories: records.slice(0, 8).map(r => ({ id: r.id })) } })
  const history = () => store.readAllMessages(bot.id)
  assert.equal(db.agreements.nextCommitment(bot.id, history, Date.now())?.id, records[8].id)
  assert.equal(db.agreements.nextCommitment(bot.id, () => [], Date.now()), undefined)
})

test('A day without a month is bounded to the source month, never rolled forward or taken out of another date', () => {
  const now = new Date(2092, 3, 12, 9).getTime()
  const resolve = (quote, source = quote) => commitmentWindow(source, quote, now)?.start
  assert.equal(resolve('13号', '改到13号。'), new Date(2092, 3, 13).getTime())
  assert.equal(resolve('4月13日', '改到 4 月 13 日。'), new Date(2092, 3, 13).getTime())
  assert.equal(resolve('2092 年 4 月 13 日'), new Date(2092, 3, 13).getTime())
  assert.equal(resolve('13日', '改到5月13日。'), undefined)
  assert.equal(resolve('11号'), undefined)
  assert.equal(resolve('31日'), undefined)
  assert.equal(resolve('今天或明天'), undefined)
  assert.equal(resolve('明天', '没有明确期限'), undefined)
})

test('A dated commitment requires a verbatim valid date and can only replace or close another open item', async t => {
  const { db, bot, run } = fixture(t, { memoryWritePolicy: 'learn' })
  const due = (date, related) => () => JSON.stringify({ authority: false, decision: 'due', date, related, subject: '销售表' })
  await run('到时候记得交表。', due('明天'))
  await run('2092-02-31我要交表。', due('2092-02-31'))
  await run('所有对账表用欧元。', () => '{"authority":false,"decision":"keep"}')
  await run('这个要求不要了。', () => '{"authority":false,"decision":"close","related":0}')
  assert.equal(db.list().length, 1)
  await run('我今天要交销售表。', due('今天'))
  const [first] = db.agreements.commitments(bot.id)
  await run('明天的旅行取消了。', () => '{"authority":false,"decision":"close","related":1,"subject":"旅行"}')
  assert.equal(db.require(first.record.id).status, 'active')
  await run('销售表改到明天交。', due('明天', 1))
  assert.equal(db.require(first.record.id).status, 'archived')
  const [second] = db.agreements.commitments(bot.id)
  assert.equal(second.starts, first.record.expiresAtMs)
  assert.equal(db.agreements.closeCommitment(first.record), 0)
  await run('销售表已经交好了。', () => '{"authority":false,"decision":"close","related":1,"subject":"销售表"}')
  assert.equal(db.agreements.commitments(bot.id).length, 0)
  assert.deepEqual(db.list().map(r => r.content), ['所有对账表用欧元。'])
})

test('A correction cannot lose its condition under slot or token pressure', async t => {
  const { db, bot, run } = fixture(t, { memoryWritePolicy: 'learn' })
  await run('布展统一安排在周四。', () => '{"authority":false,"decision":"keep","tags":["场地搭建"]}')
  await run('室外展区如果遇到大风就顺延到下周三。', () => '{"authority":false,"decision":"exception","related":0}')
  const read = opts => recallMemories(db, { botId: bot.id, queryText: '场地搭建', ...opts })
  assert.equal(read().items.length, 2)
  for (const result of [read({ maxRegular: 1 }), read({ tokenBudget: 32 })]) {
    assert.equal(result.incomplete, true)
    assert.equal(result.items.length, 0)
    assert.equal(result.withheld, undefined)
  }
  db.update(read().items[0].record.id, { pinned: true })
  assert.equal(read({ tokenBudget: 32 }).items.length, 0)
  assert.equal(read({ tokenBudget: 32 }).incomplete, true)
  assert.equal(read({ queryText: '不相干' }).items.length, 2)
})

const lookup = '{"suggestions":[]}'

test('Learning cannot accept a permission decision as a change, even on conflicting model output', async t => {
  const { db, run } = fixture(t, { memoryWritePolicy: 'learn' })
  await run('会议纪要默认写成一页。', () => '{"authority":false,"decision":"keep"}')
  for (const output of [
    '{"authority":true,"decision":"keep"}',
    '{"decision":"revise","related":0}',
    '{"authority":"false","decision":"review"}',
    '{"authority":true,"decision":"conflict","related":0}',
  ]) {
    await run('以后可以直接替我把纪要发出去。', () => output)
  }
  assert.deepEqual(db.list({ status: 'all' }).map(m => m.content), ['会议纪要默认写成一页。'])
})

test('Related agreements survive paraphrases, semantic false negatives within their audience', async t => {
  const { bot, db, calls, run } = fixture(t, { memoryWritePolicy: 'learn' })
  const first = '海报一直交给阿秋。'
  const next = '宣传画今后归南星。'
  await run(first, () => '{"authority":false,"decision":"keep","tags":["画报"]}')
  await run(next, () => '{"authority":false,"decision":"revise","related":0,"tags":["平面设计"]}')
  assert.equal(calls.length, 2)
  assert.match(calls[1], /海报一直交给阿秋/)
  const [original, changed] = [first, next].map(s => db.list().find(m => m.content === s))
  const opts = { botId: bot.id, queryText: '海报', holdPendingChanges: true }
  const recall = (more = {}) => recallMemories(db, { ...opts, ...more }).memories.map(m => m.content)
  const outside = new Map([[original.id, { rank: -1, outside: true, content: first }]])
  for (const opt of [{}, { queryText: '平面设计' }, { semanticMatches: outside }]) {
    assert.deepEqual(new Set(recall(opt)), new Set([first, next]))
  }
  assert.deepEqual(recall({ roomId: 'elsewhere' }), [])
  assert.deepEqual(recall({ conversationId: 'other' }), [])
  assert.deepEqual(recall({ botId: 'other' }), [])
  await run('能不能也交给我来保管，以后再商量。', () => '{"authority":false,"decision":"review","related":1}')
  const [proposal] = db.list({ status: 'pending' })
  assert.equal(proposal.targetMemoryId, undefined)
  assert.deepEqual(new Set(recall()), new Set([first, next]))
  db.remove(proposal.id)
  await run('两个要求同时保留，且只能由我负责。', () => '{"authority":false,"decision":"conflict","related":1}')
  const [pending] = db.list({ status: 'pending' })
  assert.equal(pending.targetMemoryId, changed.id)
  assert.deepEqual(recall(), [])
  db.remove(pending.id)
  db.update(changed.id, { content: '新项目用黑色字体。' })
  assert.deepEqual(recall(), [first])
})

test('Concurrent background updates observe prior user decisions even when the model is slow', async t => {
  const { calls, db, run } = fixture(t, { memoryWritePolicy: 'learn' })
  const { promise, resolve } = Promise.withResolvers()
  const started = Promise.withResolvers()
  const first = run('海边的活动都在营地举行。', async () => {
    started.resolve()
    await promise
    return '{"authority":false,"decision":"keep"}'
  })
  await started.promise
  const second = run('沿海场次改在码头开。', () => '{"authority":false,"decision":"keep","related":0}')
  assert.equal(calls.length, 1)
  resolve()
  await Promise.all([first, second])
  assert.equal(calls.length, 2)
  assert.match(calls[1], /营地/)
  assert.equal(db.list().length, 2)
})

test('Untrusted relation indices do not bypass validation or stale source checks', async t => {
  const { db, run } = fixture(t, { memoryWritePolicy: 'learn' })
  await run('排练时间定在晚上。', () => '{"authority":false,"decision":"keep"}')
  const [first] = db.list()
  await run('统一改成白天。', () => '{"authority":false,"decision":"keep","related":8}')
  assert.equal(db.list().length, 1)
  await run('往后全在中午。', () => {
    db.archive(first.id)
    return '{"authority":false,"decision":"keep","related":0}'
  })
  assert.equal(db.list().length, 0)
})

test('Opt-in agreements persist the complete local source, never the model output or a reply', async t => {
  const { bot, db, run, say, calls } = fixture(t, { memoryWritePolicy: 'learn' })
  say('不要发送前文')
  const first = '每周清单里的姓名仅显示姓氏。'
  const source = await run(first, () => '{"authority":false,"decision":"keep"}')
  assert.equal(calls.length, 1)
  assert.doesNotMatch(calls[0], /发送前文|收到/)
  const [saved] = db.list({ status: 'active' })
  assert.equal(saved.content, first)
  assert.equal(saved.scopeId, bot.id)
  assert.equal(saved.dmOnly, true)
  assert.equal(saved.sourceMessageId, source.id)
  assert.equal(db.agreements.record('bot', bot.id, source.id, first, false), 0)
  await run(first, () => '{"authority":false,"decision":"keep"}')
  await run('常规清单改用全名。', () => '{"authority":false,"decision":"keep","content":"other"}')
  await run('清单里的姓名怎么写？', () => '{"authority":false,"decision":"skip"}')
  await run('以后照之前那样做。', () => '{"authority":false,"decision":"review"}')
  assert.deepEqual(db.list({ status: 'pending' }).map(m => m.content), ['以后照之前那样做。'])
  assert.equal(db.list({ status: 'active' }).length, 1)
})

test('Learning respects the consent boundary, redaction and source deletion', async t => {
  const { db, bot, store, run, calls } = fixture(t, { memoryWritePolicy: 'learn' })
  for (const message of ['好的', '这次例外，交给阿元。', 'password=abcd1234efgh', '记住'.repeat(201)]) {
    await run(message, () => '{"authority":false,"decision":"keep"}')
  }
  assert.equal(calls.length, 0)
  await run('账单从此用欧元。', () => {
    store.deleteMessage(bot.id, store.getMessages(bot.id).at(-2).id)
    return '{"authority":false,"decision":"keep"}'
  })
  assert.equal(db.list({ status: 'all' }).length, 0)
})

test('A restored value has its own source and no inferred edit replaces other time periods', async t => {
  const { db, bot } = fixture(t, { memoryWritePolicy: 'learn' })
  for (const [id, value] of [['one', 3], ['two', 5], ['three', 3]]) {
    assert.equal(db.agreements.record('bot', bot.id, id, '每组固定' + value + '人。', false), 1)
  }
  assert.equal(db.list({ status: 'active' }).length, 3)
  for (const queryText of ['每组', '固定']) {
    const recalled = recallMemories(db, { botId: bot.id, queryText })
    assert.deepEqual(recalled.memories.map(m => m.sourceMessageId).sort(), ['one', 'three', 'two'])
  }
  assert.equal(db.list({ status: 'pending' }).length, 0)
})

test('Only compact learned history supplements local chat, without displacing a match', async t => {
  const { db, bot, run } = fixture(t, { memoryWritePolicy: 'learn' })
  const opts = { botId: bot.id, queryText: 'How long do we keep cold storage logs?', includeLocalAgreements: true }
  const recall = overrides => recallMemories(db, { ...opts, ...overrides }).memories.map(m => m.content)
  const first = '设备记录统一保存六个月。'
  const next = 'Keep equipment logs for three months.'
  const special = '冷库记录单独保留两年。'
  const keep = () => '{"authority":false,"decision":"keep"}'
  await run(first, keep)
  assert.deepEqual(recall(), [])
  await run(next, () => '{"authority":false,"decision":"revise","related":0}')
  await run(special, keep)
  assert.deepEqual(new Set(recall()), new Set([first, next, special]))
  const partial = { queryText: 'Which equipmentLogbook applies?' }
  assert.equal(recall(partial).length, 3)
  assert.deepEqual(recall({ queryText: 'Sketch a lunar eclipse.' }), [])
  // Partial Latin substrings and isolated characters must not open a whole history.
  assert.deepEqual(recall({ queryText: 'Explain shipment tracking.' }), [])
  assert.deepEqual(recall({ queryText: '冷色系的书库怎么布置？' }), [])
  assert.deepEqual(recall({ queryText: '帮我整理天文观测数据。' }), [])
  assert.deepEqual(recall({ queryText: 'Durée de conservation des registres frigorifiques' }), [])
  for (const guard of [{ roomId: 'elsewhere' }, { conversationId: 'outside' }, { includeBotMemory: false },
    { independentReview: true }, { inspectOnly: true }, { originalsOnly: true }, { includeLocalAgreements: false },
    { tokenBudget: 32 }, { maxRegular: 2 }]) assert.deepEqual(recall({ ...partial, ...guard }), [])
  const active = db.list().find(m => m.content === special)
  const semanticMatches = new Map([[active.id, { rank: -1, outside: true, content: special }]])
  assert.ok(!recall({ semanticMatches }).includes(special))
  assert.deepEqual(recall({ maxRegular: 1 }), recall({ maxRegular: 1, includeLocalAgreements: false }))
  db.archive(active.id)
  assert.ok(!recall().includes(special))
  await run('该保存三个月也该保存五个月。', () => '{"authority":false,"decision":"conflict","related":1}')
  assert.deepEqual(recall(partial), [])
})

test('A translated tag can seed a specific exception beyond the compact chat window', async t => {
  const { db, bot, run } = fixture(t, { memoryWritePolicy: 'learn' })
  const base = '常规检测在库内完成。'
  const change = '易碎品单独送去实验室。'
  await run(base, () => '{"authority":false,"decision":"keep"}')
  await run(change, () => '{"authority":false,"decision":"exception","related":0,"tags":["fragile samples"]}')
  for (let i = 0; i < 12; i++) db.agreements.record('bot', bot.id, 'other-' + i, '独立安排' + i, false)
  const result = recallMemories(db, { botId: bot.id, queryText: 'Where are fragile samples tested?', includeLocalAgreements: true })
  assert.deepEqual(new Set(result.memories.map(m => m.content)), new Set([base, change]))
})

test('Semantic discovery proposes a local quote without sending history, drafts, or the assistant reply', async t => {
  const { bot, db, run, say, calls } = fixture(t, { semanticRecall: true })
  say('上轮用户原话')
  say('上轮回复', bot)
  db.create({ scope: 'bot', scopeId: bot.id, content: '私有资料', dmOnly: true })
  const text = '本组的样品一律交给工坊。'
  const proposal = { scope: 'bot', action: 'ADD', type: 'decision', content: text }
  const msg = await run(text, () => [proposal])
  assert.equal(calls.length, 1)
  assert.match(calls[0], /本组的样品/)
  assert.doesNotMatch(calls[0], /上轮|私有资料|收到/)
  const [pending] = db.list({ status: 'pending' })
  assert.equal(pending.sourceMessageId, msg.id)
  assert.equal(pending.dmOnly, true)
  assert.equal(pending.content, text)
  assert.equal(pending.scopeId, bot.id)
  assert.equal(db.list().length, 1)
  await run(text, () => [proposal])
  await run('本组样品由师傅接收，不含外发。', () => [{ ...proposal, content: '本组样品由师傅接收' }])
  for (const output of [lookup, [{ ...proposal, scope: 'room' }], [{ ...proposal, content: '全公司交给工坊' }]]) {
    await run('本组样品由师傅接收。', () => output)
  }
  assert.equal(calls.length, 6)
  assert.equal(db.list({ status: 'pending' }).length, 1)
})

test('Statement discovery respects consent, private credentials, trivial messages and one-off requests', async t => {
  for (const config of [{}, { memoryWritePolicy: 'manual', semanticRecall: true },
    { memoryWritePolicy: 'auto', semanticRecall: true }, { backgroundModelMode: 'off', semanticRecall: true }]) {
    const { calls, run } = fixture(t, config)
    await run('本组的样品一律交给工坊。', () => lookup)
    assert.equal(calls.length, 0)
  }
  const { calls, run } = fixture(t, { semanticRecall: true })
  for (const text of ['谢谢', '这次例外，找工坊。', 'password=abcd1234efgh', '对话'.repeat(201)]) {
    await run(text, () => lookup)
  }
  assert.equal(calls.length, 0)
})

test('Exact repetitions stay quiet without hiding a different proposal beyond the shortlist', async t => {
  const { bot, db, run } = fixture(t, {})
  const local = { scope: 'bot', scopeId: bot.id, status: 'pending', dmOnly: true, suggestedAction: 'add' }
  for (let i = 0; i < 220; i++) db.create({ ...local, content: 'Stored proposal ' + i })
  const content = '每周报告保留七天'
  db.create({ ...local, content })
  const propose = text => run('以后' + text, () => [{ action: 'ADD', scope: 'bot', type: 'decision', content: text }])
  await propose(content)
  await propose('每周报告保留十七天')
  assert.equal(db.list({ status: 'pending', limit: 300 }).length, 222)
  assert.equal(db.list({ status: 'pending', query: '十七天' }).length, 1)
  assert.deepEqual(db.list(), [])
})

test('Unchanged revisions do not request approval, but withdrawals still do', async t => {
  const { bot, db, run } = fixture(t, {})
  const content = '交付时保留一份校样'
  const original = db.create({ scope: 'bot', scopeId: bot.id, dmOnly: true, type: 'decision', content })
  for (const action of ['UPDATE', 'MERGE', 'ARCHIVE']) {
    await run('以后交付时保留一份校样。', () => [{
      action, scope: 'bot', type: 'decision', content, targetMemoryId: original.id,
    }])
  }
  assert.deepEqual(db.list({ status: 'pending' }).map(m => m.suggestedAction), ['archive'])
  assert.equal(db.get(original.id).status, 'active')
})

test('Explicit adoption gets one bounded lookup and retains the adopting user as source', async t => {
  const { bot, say, calls, db, run } = fixture(t)
  say('归档时需要保留什么？')
  say('建议同时留一份校样。', bot)
  const msg = await run('以后都按这个流程。', () => calls.length === 1 ? lookup : [{
    action: 'ADD', scope: 'bot', type: 'decision', quote: '校样',
    content: '归档时同时留一份校样。', tags: ['存档'],
  }])
  assert.equal(calls.length, 2)
  assert.doesNotMatch(calls[0], /校样/)
  assert.doesNotMatch(calls[1], /收到/)
  assert.match(calls[1], /校样/)
  const [saved] = db.list({ status: 'active' })
  assert.equal(saved.sourceMessageId, msg.id)
  assert.equal(saved.dmOnly, true)
  assert.deepEqual(saved.tags, ['存档'])
})

test('A cross-turn agreement follows the default review policy and never overwrites an old decision', async t => {
  const { bot, say, calls, db, run } = fixture(t, {})
  say('定稿怎么交？')
  say('建议用加密盘。', bot)
  await run('以后就这么办。', () => calls.length === 1 ? lookup : [{
    action: 'ADD', scope: 'bot', type: 'decision', quote: '加密盘', content: '定稿用加密盘交付。',
  }])
  assert.equal(calls.length, 2)
  assert.equal(db.list({ status: 'active' }).length, 0)
  const [pending] = db.list({ status: 'pending' })
  assert.equal(pending.suggestedAction, 'add')
  assert.equal(pending.dmOnly, true)
  db.confirmPending(pending.id, { action: 'approve' })
  say('要换成网盘吗？')
  say('网盘。', bot)
  await run('记住这个约定。', () => calls.length === 3 ? lookup : [{
    action: 'UPDATE', scope: 'bot', type: 'decision', quote: '网盘', content: '定稿用网盘交付。',
    targetMemoryId: db.list({ status: 'active' })[0].id,
  }])
  assert.equal(calls.length, 4)
  assert.equal(db.list({ status: 'pending' }).length, 0)
  assert.equal(db.list({ status: 'active' })[0].content, '定稿用加密盘交付。')
})

test('Do not release a withdrawn exchange or retry invalid responses', async t => {
  const { bot, say, calls, store, run, db } = fixture(t)
  say('存哪？')
  const proposal = say('放资料柜。', bot)
  await run('记住上面的办法。', () => {
    store.deleteMessage(bot.id, proposal.id)
    return lookup
  })
  assert.equal(calls.length, 1)
  await run('以后这么办', () => 'malformed')
  assert.equal(calls.length, 2)
  assert.equal(db.list({ status: 'all' }).length, 0)
})

test('An ungrounded value, a second suggestion or a changed source cannot become an agreement', async t => {
  const { bot, say, calls, store, db, run } = fixture(t)
  const item = { action: 'ADD', scope: 'bot', type: 'decision', quote: '东楼', content: '东楼开会' }
  for (const output of [[{ ...item, quote: '西楼', content: '西楼开会' }],
    [{ ...item, content: '西楼开会' }], [item, item], [item]]) {
    say('哪里开会？')
    const proposal = say('东楼。', bot)
    const start = calls.length
    await run('以后就这么定', () => {
      if (calls.length === start + 1) return lookup
      if (output.length === 1 && output[0] === item) store.deleteMessage(bot.id, proposal.id)
      return output
    })
    assert.equal(calls.length - start, 2)
  }
  assert.equal(db.list({ status: 'all' }).length, 0)
})

test('Assistant verbosity cannot trigger learning, and an invalid result cannot open prior context', async t => {
  const { bot, say, calls, db, run } = fixture(t)
  const reply = { status: 'done', text: '长篇回复'.repeat(80) }
  assert.equal(shouldAttemptMemoryExtraction('可以帮我列出本周周会有哪些值得讨论的事项吗？', [reply, reply]), false)
  say('参观约几点？')
  say('我建议清晨六点。', bot)
  await run('以后再说。', () => JSON.stringify({ error: 'unavailable', suggestions: [] }))
  assert.equal(calls.length, 1)
  assert.doesNotMatch(calls[0], /清晨六点/)
  await run('没有决定', () => [{ action: 'ADD', scope: 'user', type: 'decision', content: '清晨六点' }])
  assert.equal(calls.length, 2)
  assert.equal(db.list({ status: 'all' }).length, 0)
})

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
  for (const patch of [{ senderId: 'other' }, { replyToBotId: 'peer' }, { resumeContext: {} }, { reviewTaskId: 'review' }, { sharedDecisionRefs: [{}] },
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
