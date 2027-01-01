import assert from 'node:assert/strict'
import test from 'node:test'
import { CeteMemoryService } from '../packages/core/src/memory/service.ts'
import { CeteRuntime, CeteStore } from '../packages/core/src/host.ts'
import { recallMemories, searchMemories } from '../packages/core/src/memory/recall/retrieval.ts'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

const setup = t => trackDisposable(t, new CeteMemoryService(testTempDir(t, 'cete-recall-')))
const room = { scope: 'room', scopeId: 'print' }
const lookup = { botId: 'editor', roomId: room.scopeId }

test('A rare pair late in a Chinese request survives a crowded pool, without matching a lone character', t => {
  const db = setup(t)
  const queryText = '能不能帮忙查一下之前说到的活动现场材料和工作安排中有哪些需要交给印厂烫金处理'
  const gold = db.create({ ...room, content: '请将邀请函封面送去烫金。' })
  const partial = db.create({ ...room, content: '金色纸张' })
  for (let i = 0; i < 130; i++) db.create({ ...room, content: '活动现场材料和工作安排 ' + i })
  const recall = () => recallMemories(db, { ...lookup, queryText }).memories.map(r => r.id)
  const first = recall()
  assert.ok(first.includes(gold.id))
  assert.ok(!first.includes(partial.id))
  db.create({ ...room, scopeId: 'private', content: '印厂烫金处理' })
  db.create({ scope: 'bot', scopeId: 'editor', dmOnly: true, content: '烫金处理' })
  assert.deepEqual(recall(), first)
  db.update(gold.id, { expiresAtMs: 1 })
  assert.ok(!recall().includes(gold.id))
})

test('When two slots are contested, an association alone cannot win a tie with a direct hit', t => {
  const db = setup(t)
  const add = content => db.create({ scope: 'bot', scopeId: 'editor', content })
  const primary = add('旧城展览布展安排：云杉剧场，周一交接。')
  add('云杉剧场侧门钥匙交接找小任。')
  const direct = add('剧院演出交接安排等通知。')
  for (const text of ['展览结束统一退票。', '大厅展览照片明天归档。', '夏季展览海报是蓝色。',
    '交接日期还未确认。', '上次的展览已经结束。']) add(text)
  const result = recallMemories(db, { botId: 'editor', queryText: '旧城展览布展安排和交接找谁？', maxRegular: 2 })
  assert.deepEqual(result.memories.map(m => m.id), [primary.id, direct.id])
})

test('Separate Chinese clues can support each other without promoting a nonmatch or a private copy', t => {
  const db = setup(t)
  const scope = { scope: 'bot', scopeId: 'editor' }
  const add = content => db.create({ ...scope, content })
  const primary = add('旧城展览布展安排：云杉剧场，周一交接。')
  const linked = add('云杉剧场侧门钥匙交接找小任。')
  const other = add('剧院演出交接安排等通知。')
  for (const text of ['夜市交接安排月底发布。', '本月展览交接地点。', '交接安排按展览开幕时间定。',
    '下周展览布展安排延后。', '交接找谁安排尚未通知。', '周末展览交接由主办方负责。',
    '首次展览布展的预算。', '年底交接。', '上次的展览已经结束。']) add(text)
  const ids = extra => recallMemories(db, { botId: 'editor', queryText: '旧城展览布展安排和交接找谁？',
    maxRegular: 6, ...extra }).memories.map(m => m.id)
  const ranked = ids()
  assert.equal(ranked[0], primary.id)
  assert.ok(ranked.includes(linked.id))
  assert.deepEqual(ids({ maxRegular: 1 }), [primary.id])
  const semanticMatches = new Map([[other.id, { rank: 0, content: other.content }]])
  assert.equal(ids({ semanticMatches })[0], other.id)
  add('云杉剧场侧门钥匙保管处。')
  db.create({ scope: 'room', scopeId: 'foreign', content: other.content })
  assert.deepEqual(ids(), ranked)
  db.archive(linked.id)
  assert.ok(!ids({ maxRegular: 20 }).includes(linked.id))
})

test('Late identifiers and filenames remain searchable in a long request', t => {
  const db = setup(t)
  const match = db.create({ ...room, content: 'The internal owner is Nightingale.' })
  const queryText = 'Could you summarize every recent outstanding decision concerning our planned autumn migration including design delivery audit testing performance dependencies Nightingale'
  assert.deepEqual(recallMemories(db, { ...lookup, queryText }).memories.map(m => m.id), [match.id])
  const file = db.create({ ...room, content: 'Archive the results in review.v2.json' })
  db.create({ ...room, content: 'The review references v2 and JSON' })
  assert.deepEqual(recallMemories(db, { ...lookup, queryText: 'review.v2.json' }).memories.map(m => m.id), [file.id])
})

test('Inflections match across turns, exact tool search stays literal and a new audience sees a clean index', t => {
  const db = setup(t)
  const id = db.create({ ...room, content: 'We delivered the package on Friday.' }).id
  const q = { ...lookup, queryText: 'delivering' }
  assert.deepEqual(recallMemories(db, q).memories.map(m => m.id), [id])
  assert.equal(searchMemories(db, q).length, 0)
  assert.deepEqual(recallMemories(db, { ...q, roomId: 'elsewhere' }).memories, [])
  assert.equal(db.database().prepare("SELECT count(*) n FROM sqlite_temp_master WHERE name LIKE 'recall_%'").get().n, 0)
  db.update(id, { content: 'Package cancelled' })
  assert.equal(recallMemories(db, q).items.length, 0)
})

test('Surplus budget completes leading records before extending partial quotes', t => {
  const db = setup(t)
  const records = ['海报', '立牌', '画册'].map(name =>
    db.create({ ...room, content: name + '烫金'.repeat(52) + '交付' }))
  const semanticMatches = new Map(records.map(({ id, content }, rank) => [id, { content, rank }]))
  const result = recallMemories(db, { ...lookup, semanticMatches, queryText: '烫金', tokenBudget: 180 })
  assert.equal(result.items.length, 3)
  assert.equal(result.items[0].content, records[0].content)
  assert.ok(result.items[1].truncated && result.items[2].truncated)
  assert.ok(result.estimatedTokens <= 180)
})

test('A long observation leaves space for independent evidence and a complete preference', t => {
  const db = setup(t)
  const long = db.create({ ...room, importance: 5, content: '记录' + '旧'.repeat(170) + '窑温要求' + '纸'.repeat(2400) + '尾注' })
  const pref = db.create({ ...room, type: 'preference', importance: 4, content: '窑温用摄氏度表示，出口订单除外。' })
  const other = db.create({ ...room, content: '第二批窑温上限九百度' })
  const request = { ...lookup, queryText: '窑温', tokenBudget: 160,
    semanticMatches: new Map([[long.id, { rank: 0, content: long.content }]]) }
  const found = recallMemories(db, request)
  assert.ok(found.estimatedTokens <= request.tokenBudget)
  assert.match(found.items[0].content, /^记录.*窑温要求.*尾注$/)
  assert.equal(found.items.find(i => i.record.id === pref.id).content, pref.content)
  assert.equal(found.items.find(i => i.record.id === other.id).content, other.content)
  assert.ok(!recallMemories(db, { ...request, originalsOnly: true }).memories.some(m => m.id === long.id))
})

test('Uneditable defaults cannot crowd out a DM preference before extraction, even in auto mode', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-pref-'), { seedDefaults: false })
  const calls = []
  let originalId
  const llm = {
    listProviders: () => [{ id: 'test', models: [{ id: 'm', name: 'm' }], available: true }],
    async *stream(req) {
      calls.push(JSON.stringify(req.messages))
      if (calls[0].includes(originalId)) {
        yield { type: 'text-delta', text: JSON.stringify({ suggestions: [{
          scope: 'bot', type: 'preference', action: 'UPDATE', content: '海报默认尺寸为 A3', targetMemoryId: originalId,
        }] }) }
      }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const runtime = trackDisposable(t, new CeteRuntime({ get: k => k === 'llm' ? llm : undefined }, store, { memoryWritePolicy: 'learn' }))
  const bot = store.saveBot({ name: 'Editor', kind: 'bot', mode: 'chat', modelConfig: { source: 'dsh', provider: 'test', model: 'm' } })
  const db = runtime.memory
  const pref = db.create({ scope: 'bot', scopeId: bot.id, dmOnly: true, type: 'preference', content: '海报默认尺寸为 A4' })
  originalId = pref.id
  // These documents are useful at reply time but are not editable by this DM.
  for (let i = 0; i < 3; i++) db.create({
    scope: 'user', pinned: true, type: 'summary', content: ('全局海报制作手册第' + i + '册。').repeat(150),
  })
  db.create({ scope: 'bot', scopeId: bot.id, content: '角色海报默认尺寸为 A2' })
  await runtime.extractMemoriesForRun(bot,
    store.appendMessage(bot.id, { role: 'user', status: 'done', text: '请记住今后海报默认尺寸统一用 A3。' }),
    [store.appendMessage(bot.id, { role: 'bot', senderId: bot.id, status: 'done', text: '收到' })], { force: true })
  assert.equal(calls.length, 1)
  assert.ok(calls[0].includes(pref.id))
  assert.doesNotMatch(calls[0], /角色海报|全局海报/)
  assert.equal(db.get(pref.id).content, pref.content)
  const [revision] = db.list({ status: 'pending' })
  assert.equal(revision.targetMemoryId, pref.id)
  assert.equal(revision.suggestedAction, 'update')
  assert.equal(db.confirmPending(revision.id, { action: 'approve' }).applied.id, pref.id)
  assert.equal(db.get(pref.id).content, '海报默认尺寸为 A3')
})
