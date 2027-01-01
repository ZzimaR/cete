import test from 'node:test'
import assert from 'node:assert/strict'
import { CeteMemoryService } from '../packages/core/src/memory/service.ts'
import { recallMemories } from '../packages/core/src/memory/recall/retrieval.ts'
import { fuseRanks, LocalRecall } from '../packages/core/src/memory/recall/hybrid.ts'
import { selectSemanticMatches } from '../packages/core/src/memory/recall/semantic.ts'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

const scope = { botId: 'member', roomId: 'board', includeBotMemory: false }
const options = { ...scope, queryText: '客人入场找谁领通行证', holdPendingChanges: true }
const setup = t => trackDisposable(t, new CeteMemoryService(testTempDir(t, 'cete-hybrid-')))
const room = { scope: 'room', scopeId: 'board', type: 'decision' }
const local = (encode, current = () => true) => ({
  encoder: new LocalRecall(encode), signal: new AbortController().signal, current,
})

test('Fusion rewards agreement and breaks equal ranks in lexical order', () => {
  assert.deepEqual(fuseRanks(['A', 'B', 'C'], ['D', 'B', 'E']), ['B', 'A', 'D', 'C', 'E'])
  assert.deepEqual(fuseRanks(['a', 'b'], []), ['a', 'b'])
})

test('Local embeddings can nominate an older paraphrase without indexing inaccessible material', async t => {
  const db = setup(t)
  const target = db.create({ ...room, content: '访客胸卡由阿宁发放' })
  for (let i = 0; i < 125; i++) db.create({ ...room, content: 'Record ' + i })
  db.create({ ...room, content: '入场门票请在楼下买' })
  for (const extra of [{ scopeId: 'elsewhere' }, { scope: 'bot', scopeId: 'member', dmOnly: true },
    { scope: 'bot', scopeId: 'member' }, { status: 'pending' }, { status: 'archived' }, { expiresAtMs: 1 }]) {
    db.create({ ...room, ...extra, content: 'excluded' })
  }
  db.create({ ...room, content: 'token: sk-abcdefghij1234567890' })
  const held = db.create({ ...room, content: 'disputed' })
  db.create({ ...room, content: 'replacement', targetMemoryId: held.id, previousContent: held.content,
    status: 'pending', suggestedAction: 'update' })
  const encoded = []
  const provider = local(async text => {
    encoded.push(text)
    return text.includes(options.queryText) || text === target.content ? [1, 0] : [0, 1]
  })
  const rank = async raw => {
    assert.doesNotMatch(raw, /excluded|disputed|replacement|sk-/)
    const index = JSON.parse(raw).entries.findIndex(r => r.text === target.content)
    return index < 0 ? '[]' : JSON.stringify([index])
  }
  const find = async source => {
    const semanticMatches = await selectSemanticMatches(db, options, rank, undefined, source)
    return recallMemories(db, { ...options, semanticMatches }).memories.map(r => r.id)
  }
  assert.ok(!(await find()).includes(target.id))
  assert.ok((await find(provider)).includes(target.id))
  assert.ok((await find(provider)).includes(target.id))
  assert.equal(encoded.filter(text => text === target.content).length, 1)
  assert.doesNotMatch(encoded.join('\n'), /excluded|disputed|replacement|sk-/)
  db.archive(target.id)
  assert.ok(!(await find(provider)).includes(target.id))
})

test('Changes during local inference are checked before calling the background model', async t => {
  const db = setup(t)
  const target = db.create({ ...room, content: 'stale' })
  const provider = local(async text => {
    if (text === 'stale') db.update(target.id, { content: 'new version' })
    return [1]
  })
  await selectSemanticMatches(db, options, async raw => {
    assert.doesNotMatch(raw, /stale/)
    return '[]'
  }, undefined, provider)
  const changed = local(async () => [1], () => false)
  const unexpected = () => assert.fail('do not release the prompt')
  assert.equal(await selectSemanticMatches(db, options, unexpected, undefined, changed), undefined)
  assert.equal(await selectSemanticMatches(db, { ...options, queryText: 'password=abcdefgh123456' },
    unexpected, undefined, local(unexpected)), undefined)
})

test('Missing runtime, cancellation and disposal preserve the original fallback', async t => {
  const db = setup(t)
  const record = db.create({ ...room, content: '入场先领票' })
  const bad = local(async () => { throw Error('model unavailable') })
  const result = await selectSemanticMatches(db, options, async () => '[0]', undefined, bad)
  assert.equal(result.get(record.id).rank, 0)
  const idle = local(() => assert.fail('no inference expected'))
  assert.deepEqual(await idle.encoder.search(db, scope, options.queryText, AbortSignal.abort()), [])
  idle.encoder.dispose()
  assert.deepEqual(await idle.encoder.search(db, scope, options.queryText, idle.signal), [])
})
