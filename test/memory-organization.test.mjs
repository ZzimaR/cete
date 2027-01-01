import assert from 'node:assert/strict'
import test from 'node:test'
import { CeteMemoryService } from '../packages/core/src/memory/service.ts'
import { buildTurnContext } from '../packages/core/src/context/builder.ts'
import { CeteStore, CeteRuntime } from '../packages/core/src/host.ts'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

const room = { scope: 'room', scopeId: 'studio', sourceConversationId: 'studio', lessonKind: 'correction' }
const role = { scope: 'bot', scopeId: 'alex', sourceConversationId: 'studio', lessonKind: 'rework' }
const dbFor = (t, dir = testTempDir(t, 'cete-discovery-')) => trackDisposable(t, new CeteMemoryService(dir))
const defaults = ['Depot orders use Northgate.\n例外「雪天」：东门库房', 'Depot usually uses Northgate.\n例外「夜间」：西门库房']
const add = (db, texts = defaults, extra = room) => texts.map(content => db.create({ ...extra, content }))
const proposed = { kind: 'merge', indices: [0,1], text: 'Depot default Northgate' }
const dispute = { kind: 'conflict', indices: [2,3], text: 'Conflicting opening times.' }
const respond = (...findings) => JSON.stringify({ findings })
const scan = (db, records, ...findings) => db.organization.discover(records, () => true, async () => respond(...findings))

test('Only complete, same-chat user quotations establish order. Genuine conflicts still hold both records', async t => {
  for (const foreign of [false, true]) {
    const db = dbFor(t)
    const turns = ['Only blue covers.', 'Keep the restriction and also require red covers.']
      .map((text, i) => ({ id: 'msg-' + i, role: 'user', status: 'done', text }))
    const records = turns.map(m => db.create({ scope: 'room', scopeId: 'work', sourceConversationId: 'work',
      sourceMessageId: m.id, type: 'decision', content: m.text }))
    if (foreign) turns[0].dmFromBotId = 'peer'
    let calls = 0
    await db.organization.discover([...records].reverse(), () => true, async (raw, system) => {
      calls++
      assert.equal(system.includes('[Agreement timeline]'), !foreign)
      assert.doesNotMatch(raw, /private|msg-/)
      if (!foreign) assert.deepEqual(JSON.parse(raw).map(r => r.content), turns.map(m => m.text))
      return respond({ ...dispute, indices: [0, 1] })
    }, () => [{ id: 'not-saved', text: 'private' }, ...turns])
    assert.equal(calls, 1)
    assert.equal(db.pendingChangeIds(records).size, 2)
  }
})
const context = (db, changes = {}) => buildTurnContext({ memoryService: db, speaker: { id: 'alex' }, room: { id: 'studio' },
  userText: 'Depot', baseSystemPrompt: '', allSkills: [], ...changes })
const task = (id, changes = {}, review = {}) => ({
  id, status: 'completed', objective: 'Which depot to use?', ownerId: 'alex', conversationId: 'studio', result: 'Northgate',
  acceptance: { criteria: [], reviewer: { id: 'bo' }, reworks: [], reviews: [
    { outcome: 'accepted', atMs: Date.now(), reason: 'Northgate confirmed', ...review },
  ] }, ...changes,
})

test('Discovery deduplicates concurrent hosts and restarts. Only confirmation applies a versioned rule', async t => {
  const dir = testTempDir(t, 'cete-organize-')
  const a = dbFor(t, dir), b = dbFor(t, dir)
  const records = add(a)
  let calls = 0
  const request = async () => { calls++; return respond(proposed) }
  await Promise.all([a,b].map(db => db.organization.discover(records, () => true, request)))
  assert.equal(calls, 1)
  assert.equal(context(a).consolidationIds.length, 0)
  assert.deepEqual(a.organization.visible(records.slice(0,1)), [])
  const [f] = b.organization.visible(records)
  assert.equal(f.text, proposed.text)
  const group = a.consolidations.save(f.sources, f.text)
  assert.deepEqual(b.organization.visible(records), [])
  const result = context(b)
  assert.deepEqual(result.consolidationIds, [group.id])
  assert.deepEqual(result.lessonRefs, [])
  assert.match(result.systemPrompt, /东门库房/)
  assert.match(result.systemPrompt, /西门库房/)
  assert.deepEqual(context(a, { independentReview: true }).consolidationIds, [])
  assert.equal(context(a, { independentReview: true }).lessonRefs.length, 2)
  b.consolidations.release(group.id)
  await dbFor(t, dir).organization.discover([...records].reverse(), () => true, request)
  assert.equal(calls, 1)
})

test('Conflict holds only disputed notes, blocks partial matches and manual bypass until resolution', async t => {
  const db = dbFor(t)
  const rows = add(db, [...defaults, 'Depot opening midnight', 'Depot opening noon'])
  await scan(db, rows, proposed, dispute, { ...proposed, indices: [1,2] })
  const [duplicate] = add(db, [rows[2].content])
  const [foreign] = add(db, [rows[2].content], { ...room, scopeId: 'other', sourceConversationId: 'other' })
  const [personal] = add(db, [rows[2].content], role)
  assert.deepEqual([...db.pendingChangeIds([duplicate, foreign, personal])], [duplicate.id])
  db.archive(personal.id)
  const alerts = db.organization.visible(rows)
  assert.deepEqual(alerts.map(f => f.kind), ['conflict','merge'])
  assert.throws(() => db.consolidations.save(rows.slice(2), 'bad override'))
  assert.doesNotMatch(context(db).systemPrompt, /midnight|noon|Conflicting/)
  assert.match(context(db).systemPrompt, /Northgate/)
  assert.doesNotMatch(context(db, { userText: 'midnight' }).systemPrompt, /midnight/)
  assert.deepEqual(db.organization.visible(rows.slice(2,3)), [])
  db.organization.dismiss(alerts[0].id)
  assert.match(context(db).systemPrompt, /midnight/)
  await scan(db, [...rows, ...add(db, ['Extra note'])], dispute)
  assert.deepEqual(db.organization.visible(rows).map(f => f.kind), ['merge'])
  db.archive(rows[0].id)
  assert.deepEqual(db.organization.visible(rows), [])
})

test('Invalid or untrusted model output, conflicting exceptions and single-origin echoes cannot create suggestions', async t => {
  const db = dbFor(t)
  const notes = add(db, [defaults[0], 'Depot\n例外「雪天」：北门库房'])
  await scan(db, notes, proposed, { ...dispute, indices: [-1, 2] }, { ...dispute, indices: [0,0] },
    { ...dispute, indices: [0,1], text: 'token: sk-abcdefghij1234567890' }, { ...dispute, indices: ['0',1] }, null)
  assert.deepEqual(db.organization.visible(notes), [])
  const repeated = add(db, defaults, { ...role, lessonTaskId: 'same' })
  await scan(db, repeated, proposed)
  assert.deepEqual(db.organization.visible(repeated), [])
})

test('No stale model response after edit, pending revision, revocation or superseding scan', async t => {
  for (const mode of ['edited', 'revoked', 'pending', 'superseded']) {
    const db = dbFor(t), rows = add(db)
    let allowed = true
    await db.organization.discover(rows, () => allowed, async () => {
      if (mode === 'edited') db.update(rows[0].id, { content: 'changed' })
      if (mode === 'revoked') allowed = false
      if (mode === 'pending') db.create({ ...room, content: 'replacement', status: 'pending',
        suggestedAction: 'update', targetMemoryId: rows[0].id, previousContent: rows[0].content })
      if (mode === 'superseded') await scan(db, [...rows,...add(db, ['A late addition'])])
      return respond(proposed)
    })
    assert.deepEqual(db.organization.visible(rows), [])
  }
})

test('Private, disabled, held, pinned, expired, global and secret notes never enter another audience batch', async t => {
  const db = dbFor(t)
  const visible = add(db)
  const omit = [
    ...add(db, ['token: sk-abcdefghij1234567890']),
    ...add(db, ['expired'], { ...room, expiresAtMs: Date.now() - 100 }),
    ...add(db, ['pinned'], { ...room, pinned: true }),
    ...add(db, ['global'], { scope: 'user' }),
    ...add(db, ['pending'], { ...room, status: 'pending' }),
  ]
  let calls = 0
  const run = async input => {
    calls++
    assert.deepEqual(JSON.parse(input).map(m => m.content), defaults)
    return respond()
  }
  await db.organization.discover([...visible, ...omit], () => true, run)
  await db.organization.discover([...visible, ...add(db, ['secret DM'], { scope: 'bot', scopeId: 'alex', dmOnly: true })], () => true, run)
  await db.organization.discover([...visible, ...add(db, ['member only'], role)], () => true, run)
  assert.equal(calls, 1)
})

test('Independent acceptance credits a specific loaded group at most once. Unrelated returns and temporary values do not count', t => {
  const db = dbFor(t)
  const notes = add(db, defaults, role)
  const { id } = db.consolidations.save(notes, proposed.text)
  const checks = () => db.consolidations.visible(notes)[0].checks
  for (const patch of [{ ownerId: 'other' }, { ownerId: 'bo' }, { conversationId: 'other' }, { inspectOnly: true },
    { objective: 'Northgate?' }, { result: 'Elsewhere' }]) db.consolidations.recordReview(task('no', patch), '', [id], true)
  db.consolidations.recordReview(task('no'), '', [], true)
  db.consolidations.recordReview(task('no'), '仅限本次', [id], true)
  db.consolidations.recordReview(task('no'), '', [id], false)
  db.consolidations.recordReview(task('no', { status: 'paused' }, { outcome: 'paused', preview: 'Northgate', reason: 'incomplete' }), '', [id], true)
  assert.deepEqual(checks(), [])
  for (let i = 0; i < 2; i++) db.consolidations.recordReview(task('ok'), '', [id], true)
  assert.equal(checks().length, 1)
  assert.equal(db.supportEvents(notes).size, 0)
  db.consolidations.recordReview(task('bad', { status: 'pending' }, { outcome: 'returned', preview: 'Use Northgate instead.',
    reason: 'Northgate conflicts with source' }), '', [id], true)
  assert.deepEqual(checks().map(c => c.outcome), ['challenged','supported'])
  assert.deepEqual(context(db).consolidationIds, [])
  assert.equal(context(db).lessonRefs.length, 2)
  db.consolidations.release(id)
  db.consolidations.save(notes, proposed.text)
  db.consolidations.recordReview(task('late'), '', [id], true)
  assert.deepEqual(checks(), [])
})

test('Automatic scans respect manual, local and off policies, separate room and role, and guard a mid-flight opt-out', async t => {
  for (const config of [{ memoryWritePolicy: 'manual' }, { memoryWritePolicy: 'local' }, { backgroundModelMode: 'off' }, { memoryWritePolicy: 'learn' }]) {
    const store = new CeteStore(testTempDir(t, 'cete-organize-policy-'), { seedDefaults: false })
    const rt = trackDisposable(t, new CeteRuntime({}, store, config))
    const bot = store.saveBot({ kind: 'bot', name: 'one' })
    const peer = store.saveBot({ kind: 'bot', name: 'two' })
    const group = store.saveBot({ kind: 'room', name: 'team', memberIds: [bot.id,peer.id] })
    add(rt.memory, defaults, { ...room, scopeId: group.id, sourceConversationId: group.id })
    add(rt.memory, ['member one','member two'], { ...role, scopeId: bot.id, sourceConversationId: group.id })
    add(rt.memory, ['private','personal'], { scope: 'bot', scopeId: bot.id, dmOnly: true })
    const calls = []
    rt.maintenance.runMemoryModel = async (_, sender, system, prompt) => {
      if (!system.includes('[Memory organization]')) return ''
      calls.push(JSON.parse(prompt).map(r => r.content).sort())
      if (sender) store.saveBot({ ...group, useRoleMemory: false })
      return respond(proposed)
    }
    await rt.extractMemoriesForRun(group, { text: 'Hello', seq: 1 }, [{ status: 'done', text: 'Hi', senderId: bot.id }])
    if (config.memoryWritePolicy === 'learn') {
      assert.deepEqual(calls, [[...defaults].sort(), ['member one','member two']])
      assert.equal(rt.memory.organization.visible(rt.memory.list()).length, 1)
    } else assert.deepEqual(calls, [])
  }
})

test('An exception repeated as a separate observation is not promoted to a new default', async t => {
  const db = dbFor(t)
  const notes = add(db, ['Invoices default to the portal.\n例外「offline」：Postal mail.', 'Offline invoices use postal mail.'])
  await scan(db, notes, { ...proposed, text: 'Invoices via POSTAL MAIL' })
  assert.deepEqual(db.organization.visible(notes), [])
  assert.deepEqual(db.pendingChangeIds(notes), new Set())
  assert.equal(db.get(notes[0].id).content, notes[0].content)
})
