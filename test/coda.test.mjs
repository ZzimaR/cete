import assert from 'node:assert/strict'
import test from 'node:test'
import { CeteRuntime, CeteStore, createCeteFetchRoutes } from '../packages/core/src/host.ts'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

function fixture(t, overrides = {}) {
  const root = testTempDir(t, 'cete-coda-')
  const store = new CeteStore(root, { seedDefaults: false })
  const config = { memoryWritePolicy: 'local', backgroundModelMode: 'off', ...overrides }
  const calls = []
  const llm = {
    listProviders: () => [{ id: 'mock', models: [{ id: 'm', name: 'm' }], available: true }],
    async *stream(request) {
      calls.push(request)
      yield { type: 'text-delta', text: 'OK' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const open = () => trackDisposable(t, new CeteRuntime({ get: k => k === 'llm' ? llm : undefined }, store, config))
  const runtime = open()
  const bot = store.saveBot({ name: 'Lin', kind: 'bot', mode: 'chat', modelConfig: { source: 'dsh', provider: 'mock', model: 'm' } })
  const db = runtime.memory
  const read = (userText, input = {}, host = runtime, signal = new AbortController().signal) => host.maintenance.buildContext({
    userText, speaker: bot, personalTurn: true, allSkills: [], baseSystemPrompt: '', memoryService: host.memory, ...input,
  }, signal)
  const learn = async (text, reply = 'OK') => {
    const user = store.appendMessage(bot.id, { role: 'user', status: 'done', text })
    const answer = store.appendMessage(bot.id, { role: 'bot', senderId: bot.id, status: 'done', text: reply })
    return runtime.extractMemoriesForRun(bot, user, [answer])
  }
  return { root, store, config, calls, runtime, bot, db, open, read, learn }
}

const wire = built => JSON.stringify([built.systemPrompt, built.codaHistory])

test('Coda uses the normal write and chat path, English, Chinese, mixed IDs, no external calls', async t => {
  const { runtime, calls, bot, db, learn, read, config } = fixture(t)
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected network'))
  const ask = text => runtime.ask({ botIdOrName: bot.id, text })
  await ask('记住，蓝鲸仓库的提货编号是 CX-7409。')
  assert.equal(db.list().length, 1)
  assert.equal(db.list()[0].status, 'active')
  const reply = await ask('蓝鲸仓库的提货编号是什么？')
  assert.match(calls.at(-1).system, /CX-7409/)
  assert.ok(reply.replies[0].contextTrace.loadedMemories[0].quote)
  assert.equal(calls.length, 2)
  assert.equal(await learn('Remember my lighthouse reference LW994.'), 1)
  assert.equal(await learn('Remember my lighthouse reference LW994.'), 0)
  for (const q of ['What was my lighthouse reference?', 'lighthouse 的编号是什么？', 'LW994']) {
    const built = await read(q)
    assert.match(built.systemPrompt, /LW994/)
    assert.doesNotMatch(JSON.stringify(built.trace.coda), /LW994|lighthouse|mem-/)
  }
  for (const text of ['我喜欢咖啡吗？', '我喜欢茶，仅限本次', 'Remember password=abcdefgh123456', '她说“我喜欢咖啡”']) assert.equal(await learn(text), 0)
  config.memoryWritePolicy = 'manual'
  assert.equal(await learn('我喜欢喝牛奶。'), 0)
})

test('The local policy ignores a previously configured optional encoder in direct chats', async t => {
  const { runtime, learn, read } = fixture(t)
  let attempts = 0
  runtime.maintenance.localRecall = {
    paths: async () => { attempts++ },
    search: async () => { attempts++; return [] },
    dispose() {},
  }
  await learn('记住，蓝鲸仓库的提货编号是 CX-7409。')
  assert.match((await read('蓝鲸仓库的编号是什么？')).systemPrompt, /CX-7409/)
  assert.equal(attempts, 0)
})

test('Local withdrawal holds ambiguous matches and never resurrects source, assistant echo or cache', async t => {
  const { runtime, db, open, learn, read } = fixture(t)
  await learn('记住，银湾仓库的编号是7712。', '仓库编号是7712')
  const q = '银湾仓库的编号是多少？'
  assert.match((await read(q)).systemPrompt, /7712/)
  assert.equal(await learn('忘记银湾仓库的编号是7712。'), 1)
  assert.doesNotMatch(wire(await read(q)), /7712/)
  db.remove(db.list({ status: 'archived' })[0].id)
  runtime.dispose()
  assert.doesNotMatch(wire(await read(q, {}, open())), /7712/)
  const other = fixture(t)
  await other.learn('记住，海港代号为XW71。')
  await other.learn('记住，海港代号为XW72。')
  assert.equal(await other.learn('忘掉海港代号'), 2)
  assert.equal(other.db.list({ status: 'pending' }).length, 2)
  assert.doesNotMatch(wire(await other.read('海港代号是什么？')), /XW7/)
})

test('Only the amended project field is removed before indexing, and remaining offsets still bind', async t => {
  const { learn, read, db } = fixture(t)
  await learn('星河项目交付日期是6月2日。星河项目负责人是林岚。星河项目地点是西楼。')
  await learn('远山项目交付日期是6月3日。')
  await learn('更正，星河项目交付日期是6月9日。')
  const result = await read('星河项目交付日期、负责人和地点分别是什么？')
  assert.doesNotMatch(wire(result), /6月2日/)
  for (const value of ['6月9日', '林岚', '西楼']) assert.ok(result.systemPrompt.includes(value))
  for (const item of result.trace.loadedMemories) {
    for (const { start, end } of item.quote.spans) assert.ok(result.systemPrompt.includes(db.require(item.id).content.slice(start, end)))
  }
  assert.match((await read('远山项目交付日期是什么？')).systemPrompt, /6月3日/)
  assert.equal(await learn('忘记星河项目地点'), 1)
  const next = await read('星河项目负责人和地点是什么？')
  assert.doesNotMatch(wire(next), /西楼|6月2日/)
  assert.match(next.systemPrompt, /林岚/)
})

test('Lexical retrieval excludes unrelated rooms, roles, projects and pending records', async t => {
  const { store, bot, db, read } = fixture(t)
  const room = store.saveBot({ name: 'Team', kind: 'room', memberIds: [bot.id], useRoleMemory: false })
  const options = { room, personalTurn: false }
  const q = '访客胸卡由谁发放？'
  db.create({ scope: 'room', scopeId: room.id, content: '访客胸卡由阿宁发放' })
  const first = await read(q, options)
  assert.match(first.systemPrompt, /阿宁/)
  db.create({ scope: 'bot', scopeId: bot.id, content: '访客胸卡 private-B' })
  db.create({ scope: 'room', scopeId: 'other', content: '访客胸卡 private-R' })
  db.create({ scope: 'room', scopeId: room.id, projectId: 'isolated', content: '访客胸卡 private-P' })
  db.create({ scope: 'room', scopeId: room.id, status: 'pending', content: '访客胸卡 private-X' })
  const second = await read(q, options)
  assert.deepEqual(second.trace.loadedMemories, first.trace.loadedMemories)
  assert.doesNotMatch(JSON.stringify(second), /private-[BRPX]/)
})

test('Current-only and changed policy are terminal, including with model selection enabled', async t => {
  const { learn, read, config, runtime, calls } = fixture(t, { semanticRecall: true, backgroundModelMode: 'follow_bot' })
  await learn('Remember the airport code XTR9.')
  runtime.maintenance.localRecall = { paths: () => assert.fail('Unexpected encoder'), dispose() {} }
  for (const q of ['Use only this message. Airport?', 'Do not use previous chats', '只看本轮，机场编号？']) {
    const result = await read(q)
    assert.deepEqual(result.codaHistory, [])
    assert.doesNotMatch(wire(result), /XTR9/)
  }
  const prepare = runtime.maintenance.coda.prepare.bind(runtime.maintenance.coda)
  runtime.maintenance.coda.prepare = async (...args) => {
    const read = await prepare(...args)
    config.memoryWritePolicy = 'manual'
    return read
  }
  assert.doesNotMatch(wire(await read('airport code')), /XTR9/)
  assert.equal(calls.length, 0)
})

test('Strict budgets charge the complete rendered section', async t => {
  const { learn, read, db, bot } = fixture(t)
  await learn('记住，仓库代号是MT23。')
  const q = '仓库代号是什么？'
  const result = await read(q)
  assert.equal(result.trace.coda.route, 'lexical')
  assert.match(result.systemPrompt, /MT23/)
  db.create({ scope: 'user', pinned: true, content: 'PINNED', type: 'constraint' })
  db.create({ scope: 'bot', scopeId: bot.id, content: '仓库允许入场' + '范围'.repeat(700) + '仅在下雨时，其他情况禁止。' })
  for (const memoryTokenBudget of [0, 10, 80, 200, 500]) {
    const built = await read(q, { memoryTokenBudget })
    assert.ok(built.trace.coda.tokens <= memoryTokenBudget)
    assert.doesNotMatch(built.systemPrompt, /允许入场/)
    if (memoryTokenBudget >= 200) assert.match(built.systemPrompt, /PINNED/)
  }
})

test('Rollback keeps deleted evidence out of actual chat and the live history window', async t => {
  const { learn, read, runtime, db, bot, calls } = fixture(t)
  const old = process.env.CETE_CODA
  t.after(() => { if (old === undefined) delete process.env.CETE_CODA; else process.env.CETE_CODA = old })
  await learn('Remember the pavilion reference is ZZ6701.', 'The reference is ZZ6701.')
  const q = 'What was the pavilion reference?'
  assert.match((await read(q)).systemPrompt, /ZZ6701/)
  db.remove(db.list()[0].id)
  process.env.CETE_CODA = '0'
  assert.equal(await learn('The parcel arrived at noon.'), 0)
  const legacy = await read(q)
  assert.equal(legacy.trace.coda, undefined)
  assert.doesNotMatch(wire(legacy), /ZZ6701/)
  await runtime.ask({ botIdOrName: bot.id, text: q })
  assert.doesNotMatch(JSON.stringify(calls.at(-1)), /ZZ6701/)
})

test('A revoked source cannot enter the prompt after preparation', async t => {
  const { runtime, db, learn, read } = fixture(t)
  await learn('Remember the workshop code BB582.')
  const prepare = runtime.maintenance.coda.prepare.bind(runtime.maintenance.coda)
  runtime.maintenance.coda.prepare = async (...args) => {
    const result = await prepare(...args)
    db.remove(db.list()[0].id)
    return result
  }
  const built = await read('What was the workshop code?')
  assert.doesNotMatch(wire(built), /BB582/)
  assert.equal(built.trace.coda?.mode, 'unavailable')
})

test('Reminders require a delegation, a due date, permission and an open opportunity', async t => {
  const { learn, read, config, runtime, bot } = fixture(t)
  assert.equal(await learn('Remind me today to collect the orchid parcel.'), 1)
  await learn('Remind me tomorrow to collect the winter package.')
  assert.equal(await learn('Remind me today if the ferry arrives.'), 0)
  assert.doesNotMatch((await read('Good morning')).systemPrompt, /orchid/)
  config.memoryReminders = true
  const due = await read('Good morning')
  assert.match(due.systemPrompt, /orchid/)
  assert.doesNotMatch(due.systemPrompt, /winter|ferry/)
  for (const q of ['What is the capital of Italy?', 'Use only this message. Good morning']) {
    assert.doesNotMatch((await read(q)).systemPrompt, /orchid/)
  }
  await runtime.ask({ botIdOrName: bot.id, text: 'Good morning' })
  assert.doesNotMatch((await read('Good morning')).systemPrompt, /orchid/)
  for (const status of ['cancelled', 'completed']) {
    const other = fixture(t, { memoryReminders: true })
    await other.learn('Remind me today to collect the orchid parcel.')
    await other.learn('I ' + status + ' the orchid parcel.')
    assert.doesNotMatch((await other.read('Good morning')).systemPrompt, /orchid/)
  }
})

test('English project corrections and withdrawals keep other fields and subjects intact', async t => {
  const { learn, read } = fixture(t)
  assert.equal(await learn('Project Iris deadline is June 2; Project Iris owner is Lin.'), 1)
  assert.equal(await learn('Project Jade deadline is June 3.'), 1)
  assert.equal(await learn('Correction: Project Iris deadline is June 9.'), 1)
  const answer = await read('What is the Project Iris deadline and who is its owner?')
  assert.match(answer.systemPrompt, /June 9/)
  assert.match(answer.systemPrompt, /Lin/)
  assert.doesNotMatch(answer.systemPrompt, /June [23]/)
  assert.equal(await learn('Forget Project Iris owner'), 1)
  assert.doesNotMatch(wire(await read('Who is the Project Iris owner?')), /Lin|June 2/)
})

test('A derived summary cannot vote alongside its verified source or survive its withdrawal', async t => {
  const { learn, read, db, bot } = fixture(t)
  await learn('Remember the lighthouse reference SE7788.')
  const record = db.list()[0]
  db.create({ scope: 'bot', scopeId: bot.id, dmOnly: true, type: 'summary',
    sourceConversationId: bot.id, sourceMessageId: record.sourceMessageId, content: 'Lighthouse derived SE7788' })
  const q = 'What is the lighthouse reference?'
  const result = await read(q)
  assert.equal(result.trace.loadedMemories.length, 1)
  assert.equal(result.trace.loadedMemories[0].id, record.id)
  assert.doesNotMatch(result.systemPrompt, /derived SE7788/)
  db.remove(record.id)
  assert.doesNotMatch(wire(await read(q)), /SE7788/)
})

test('Passive plans do not trigger an unsolicited reminder in Coda', async t => {
  const { learn, read } = fixture(t, { memoryReminders: true })
  const now = new Date()
  const plan = '记住，' + (now.getMonth() + 1) + '月' + now.getDate() + '日约好了去医院复查。'
  assert.equal(await learn(plan), 1)
  const result = await read('早安')
  assert.doesNotMatch(result.systemPrompt, /医院复查/)
  assert.notEqual(result.trace.coda?.mode, 'due')
})

test('Local references preserve statements without trigger words, beyond the recent window', async t => {
  const { learn, db, read, store, bot, config } = fixture(t, { maxHistoryMessages: 2 })
  assert.equal(await learn('周一到周五都是搭渡轮去公司的，路上可以看海。'), 1)
  assert.equal(await learn('What should I pack? The cider press arrived on Thursday. Can you order a spare?'), 1)
  assert.equal(await learn('钢琴在东楼二层，怎么搬上去？'), 1)
  for (const text of ['Do not remember the hidden pier.', '别记录我的车牌。', 'What is my hobby?', '今天喝咖啡吗？']) {
    assert.equal(await learn(text), 0)
  }
  const project = store.projectFor(bot.id)?.id
  assert.equal(db.coda.pointers(bot.id, '', project).size, 3)
  assert.equal(db.coda.pointers(bot.id, 'other', project).size, 0)
  assert.equal(db.coda.pointers(bot.id, '', 'another').size, 0)
  assert.equal(db.list().length, 0)
  assert.match((await read('我怎么去公司？')).systemPrompt, /搭渡轮/)
  assert.match((await read('钢琴在哪里？')).systemPrompt, /东楼二层/)
  const result = await read('When did my cider press arrive?')
  assert.match(result.systemPrompt, /Thursday/)
  assert.doesNotMatch(result.systemPrompt, /should I pack|order a spare/)
  const ref = result.trace.loadedMemories.find(m => m.preview.includes('Thursday')).quote
  const original = store.readAllMessages(bot.id).find(m => m.id === ref.messageId)
  assert.ok(ref.spans.some(s => original.text.slice(s.start, s.end).includes('Thursday')))
  config.memoryWritePolicy = 'manual'
  assert.doesNotMatch(wire(await read('When did my cider press arrive?')), /Thursday/)
})

test('Exact withdrawal survives reopen without a copied note', async t => {
  const { runtime, learn, db, read, open } = fixture(t)
  await learn('车棚钥匙挂在银杏树下。', '银杏树下')
  assert.match((await read('车棚钥匙在哪里？')).systemPrompt, /银杏树下/)
  assert.equal(await learn('忘记车棚钥匙挂在银杏树下。'), 1)
  assert.equal(db.list().length, 0)
  runtime.dispose()
  assert.doesNotMatch(wire(await read('车棚钥匙在哪里？', {}, open())), /银杏树下/)
})

test('Promoting a statement retires its pointer, including on later note deletion', async t => {
  const { learn, read, db, bot, store } = fixture(t)
  const content = 'The Mulberry train stops at platform 12.'
  await learn(content)
  const q = 'Which platform does the Mulberry train use?'
  assert.match((await read(q)).systemPrompt, /platform 12/)
  const projectId = store.projectFor(bot.id)?.id
  const sourceMessageId = db.coda.latest(bot.id, '', projectId)
  assert.ok(sourceMessageId)
  const record = db.create({ scope: 'bot', scopeId: bot.id, dmOnly: true, projectId, sourceConversationId: bot.id,
    sourceMessageId, type: 'fact', content })
  assert.equal(db.coda.latest(bot.id, '', projectId), undefined)
  db.remove(record.id)
  assert.doesNotMatch(wire(await read(q)), /platform 12/)
})

test('A version mismatch never supplies the original or replacement message as memory', async t => {
  const { learn, store, bot, read } = fixture(t, { maxHistoryMessages: 2 })
  await learn('The Mulberry train stops at platform 12.')
  await learn('The bus is green.')
  const history = store.history(bot.id, true)
  const rows = store.readAllMessages(bot.id)
  rows[0].text = 'The Mulberry train stops at platform 26.'
  history.writeMessages(rows)
  assert.doesNotMatch(wire(await read('Which platform does the Mulberry train use?')), /platform (12|26)/)
})

test('Upgrading a preview profile discards derived data while preserving references and withdrawals', async t => {
  const { runtime, learn, db, read, open } = fixture(t, { codaMode: 'enhanced', codaPort: 8089 })
  assert.ok(!createCeteFetchRoutes(runtime).some(r => r.path === '/api/cete/coda'))
  await learn('The Mulberry train stops at platform 12.')
  await learn('The Cedar train stops at platform 34.')
  await learn('Forget the Cedar train stops at platform 34.')
  await learn('Remember my pass is E832.')
  db.database().exec(`
    CREATE TABLE coda_vectors(key TEXT PRIMARY KEY, owner TEXT NOT NULL, data BLOB NOT NULL);
    INSERT INTO coda_vectors VALUES('key', 'unused', x'00');
    CREATE TRIGGER coda_record_edit AFTER UPDATE ON memories BEGIN DELETE FROM coda_vectors; END;
    CREATE TRIGGER coda_record_delete AFTER DELETE ON memories BEGIN DELETE FROM coda_vectors; END;
    CREATE TRIGGER coda_source_delete AFTER DELETE ON coda_sources BEGIN DELETE FROM coda_vectors; END;
  `)
  runtime.dispose()
  const next = open()
  assert.equal(next.memory.database().prepare("SELECT count(*) n FROM sqlite_schema WHERE sql LIKE '%coda_vectors%'").get().n, 0)
  assert.equal(next.memory.list()[0].content, 'Remember my pass is E832.')
  next.memory.remove(next.memory.list()[0].id)
  const result = await read('Which platforms do the Mulberry and Cedar trains use?', {}, next)
  assert.match(result.systemPrompt, /platform 12/)
  assert.doesNotMatch(wire(result), /platform 34/)
  assert.equal(result.trace.coda.route, 'lexical')
})

test('Room local mode only handles explicit remember/forget commands as pending suggestions with zero model calls', async t => {
  const { store, runtime, bot, db, calls } = fixture(t)
  const room = store.saveBot({ name: 'Team', kind: 'room', memberIds: [bot.id] })
  const roomSay = async (text, reply = 'OK') => {
    const user = store.appendMessage(room.id, { role: 'user', status: 'done', text })
    const answer = store.appendMessage(room.id, { role: 'bot', senderId: bot.id, status: 'done', text: reply })
    return runtime.extractMemoriesForRun(room, user, [answer])
  }

  // Ordinary room chatter is never indexed or saved in local mode.
  assert.equal(await roomSay('今天下午三点开站会讨论进度。'), 0)
  assert.equal(db.list({ status: 'all' }).length, 0)

  // Tentative, question, one-off, and secret commands are rejected.
  for (const text of [
    '记住，如果下雨就改成线上。',
    '记住，仅限本次用 CSV 格式。',
    'Remember password=abcdefgh123456',
    '记住，我们是不是改用 GraphQL？',
  ]) {
    assert.equal(await roomSay(text), 0)
  }
  assert.equal(db.list({ status: 'all' }).length, 0)

  // Explicit Chinese and English remember commands create pending room decision proposals.
  assert.equal(await roomSay('记住，所有接口统一返回 UTC 时间戳。'), 1)
  assert.equal(await roomSay('记住，所有接口统一返回 UTC 时间戳。'), 0) // deduped
  assert.equal(await roomSay('@Lin Remember: use pnpm for workspace builds.'), 1)
  const pending = db.list({ status: 'pending', scope: 'room', scopeId: room.id })
  assert.equal(pending.length, 2)
  assert.deepEqual(pending.map(m => m.suggestedAction), ['add', 'add'])
  assert.ok(pending.some(m => m.content === '所有接口统一返回 UTC 时间戳。'))
  assert.ok(pending.some(m => m.content === 'use pnpm for workspace builds.'))
  assert.equal(db.list({ status: 'active', scope: 'room', scopeId: room.id }).length, 0)

  // Confirm one room decision, then test explicit forget creates a pending archive proposal.
  const approved = db.confirmPending(pending.find(m => m.content.includes('UTC')).id, { action: 'approve' }).applied
  assert.equal(approved.status, 'active')
  assert.equal(await roomSay('忘记 UTC 时间戳'), 1)
  const archiveSug = db.list({ status: 'pending', scope: 'room', scopeId: room.id }).find(m => m.suggestedAction === 'archive')
  assert.ok(archiveSug)
  assert.equal(archiveSug.targetMemoryId, approved.id)
  // Original remains active until confirmed (and held from recall while pending).
  assert.equal(db.require(approved.id).status, 'active')
  assert.equal(calls.length, 0)
})
