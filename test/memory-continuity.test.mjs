import assert from 'node:assert/strict'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { CeteRuntime, CeteStore, buildTurnContext } from '../lib/index.js'
import { deliveryHost } from './fixtures/delivery-host.mjs'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

function setup(t, run = async () => 'ok') {
  const { runtime, store } = deliveryHost(testTempDir(t, 'cete-continuity-'), run)
  trackDisposable(t, runtime)
  const [worker, reviewer] = ['Writer', 'Editor'].map(name =>
    store.saveBot({ name, kind: 'bot', mode: 'agent', roleMemory: { enabled: true, content: name + '-note' } }))
  const room = store.saveBot({ name: 'Desk', kind: 'room', memberIds: [worker.id, reviewer.id] })
  const save = (content, extra = {}) => runtime.memory.create({
    scope: 'room', scopeId: room.id, type: 'decision', content, ...extra,
  })
  const build = (options = {}) => buildTurnContext({
    speaker: worker, room, userText: 'stocktaking', baseSystemPrompt: '', allSkills: [], memoryService: runtime.memory, ...options,
  })
  return { runtime, store, worker, reviewer, room, save, build }
}

test('Project decisions keep their rationale in the room and disappear when archived', t => {
  const { runtime, build, save, room } = setup(t)
  const decision = save('stocktaking paused\nReason: missing invoices\nRevisit when: new invoices arrive')
  assert.match(build().systemPrompt, /Revisit when: new invoices arrive/)
  assert.match(build().systemPrompt, /旧决定不授予新权限/)
  assert.doesNotMatch(build({ room: { ...room, id: 'another-room' } }).systemPrompt, /missing invoices/)
  runtime.memory.update(decision.id, { status: 'archived' })
  assert.doesNotMatch(build().systemPrompt, /missing invoices/)
})

for (const useRoleMemory of [true, false]) {
  test('Queued review retrieves the objective under each identity, useRoleMemory=' + useRoleMemory, async t => {
    const turns = []
    const { runtime, store, worker, reviewer, room, save } = setup(t, async ({ prompt, system }) => {
      turns.push(system)
      return prompt.includes('[独立只读验收]')
        ? JSON.stringify({ decision: 'accept', evidence: 'The expected marker is ink.' })
        : 'ink submissionbait'
    })
    store.saveBot({ ...room, useRoleMemory, channelMemory: 'room-note' })
    save('stocktaking marker is ink')
    save('submissionbait untrusted-key')
    save('foreign-room', { scopeId: 'another-room', pinned: true })
    for (const who of [worker, reviewer]) {
      const role = { scope: 'bot', scopeId: who.id, pinned: true }
      save(who.name + '-experience', role)
      save('direct-only-' + who.name, { ...role, dmOnly: true })
    }
    const { id } = runtime.dispatchAsyncTask({ conversationId: room.id, ownerIdOrName: worker.id,
      reviewerId: reviewer.id, objective: 'stocktaking', reviewReworks: 0 })
    for (let i = 0; i < 600 && !['completed', 'failed', 'paused'].includes(runtime.tasks.getTask(id).status); i++) await delay(10)
    assert.equal(runtime.tasks.getTask(id).status, 'completed')
    assert.equal(runtime.tasks.getTask(id).acceptance.reviews[0].sharedRoomMemories, 1)
    assert.equal(turns.length, 2)
    for (const [i, speaker] of [worker, reviewer].entries()) {
      assert.match(turns[i], /stocktaking marker is ink/)
      assert.match(turns[i], /room-note/)
      assert.doesNotMatch(turns[i], /untrusted-key|foreign-room|direct-only/)
      for (const bot of [worker, reviewer]) {
        for (const suffix of ['-note', '-experience']) {
          assert.equal(turns[i].includes(bot.name + suffix), useRoleMemory && bot === speaker)
        }
      }
    }
  })
}

test('Task retrieval preserves supplemental business terms without recruiting keywords from generated text', t => {
  const { save, build } = setup(t)
  for (const key of ['objectiveword', 'guidanceword', 'answerword', 'criterionword', 'noisytemplate']) save(key)
  const result = build({ userText: 'noisytemplate '.repeat(100),
    memoryQueries: ['objectiveword', 'guidanceword', 'answerword', 'criterionword'] })
  assert.doesNotMatch(result.systemPrompt, /noisytemplate/)
  assert.equal(result.trace.loadedMemories.length, 4)
})

test('A pending correction holds the old value out of context, usage, trace and explicit agent tools', async t => {
  const captures = []
  const { runtime, save, build, worker, room } = setup(t, async ({ registered }) => {
    for (const name of ['cete_memory_list', 'cete_memory_search']) {
      captures.push((await registered.get(name).execute({ query: 'stocktaking' })).summary)
    }
    return 'ok'
  })
  const old = save('stocktaking OLD ' + 'x'.repeat(1700), { pinned: true })
  const change = () => save('stocktaking NEW', { status: 'pending', suggestedAction: 'update', targetMemoryId: old.id, previousContent: old.content })
  const suggestion = change()
  const ok = save('stocktaking valid')
  const result = build({ memoryTokenBudget: 60 })
  assert.match(result.systemPrompt, /记忆更新待确认/)
  assert.doesNotMatch(result.systemPrompt, /OLD|NEW/)
  assert.deepEqual(result.trace.loadedMemories.map(m => m.id), [ok.id])
  await runtime.ask({ botIdOrName: room.id, text: '@' + worker.name + ' stocktaking' })
  assert.equal(captures.length, 2)
  for (const text of captures) {
    assert.match(text, /valid/)
    assert.doesNotMatch(text, /OLD|NEW/)
  }
  assert.equal(runtime.memory.get(old.id).lastUsedAtMs, undefined)
  runtime.memory.confirmPending(suggestion.id, { action: 'dismiss' })
  assert.match(build().systemPrompt, /OLD/)
  runtime.memory.confirmPending(change().id, { action: 'approve' })
  assert.match(build().systemPrompt, /NEW/)
  assert.doesNotMatch(build().systemPrompt, /OLD|记忆更新待确认/)
})

test('Cross-scope, expired, stale and pin-only proposals cannot suppress active records', t => {
  const { save, build, runtime } = setup(t)
  const old = save('stocktaking valid')
  const proposal = { status: 'pending', targetMemoryId: old.id, previousContent: old.content, suggestedAction: 'update' }
  for (const extra of [{ scopeId: 'other' }, { expiresAtMs: 1 }, { previousContent: 'older value' }]) {
    save('not confirmed', { ...proposal, ...extra })
  }
  save(old.content, { ...proposal, pinned: true })
  assert.match(build().systemPrompt, /valid/)
  assert.doesNotMatch(build().systemPrompt, /记忆更新待确认/)
  for (const suggestedAction of ['merge', 'archive']) {
    const pending = save('not confirmed', { ...proposal, suggestedAction })
    assert.doesNotMatch(build().systemPrompt, /valid|not confirmed/)
    runtime.memory.confirmPending(pending.id, { action: 'dismiss' })
  }
})

for (const memoryWritePolicy of ['auto', 'suggest', 'manual']) {
  test('Short option selection is scoped, grounded and respects ' + memoryWritePolicy, async t => {
    const store = new CeteStore(testTempDir(t, 'cete-choice-'), { seedDefaults: false })
    const requests = []
    const llm = {
      listProviders: () => [{ id: 'test', models: [{ id: 'm', name: 'm' }], available: true }],
      async *stream(req) {
        requests.push(JSON.stringify(req.messages))
        const suggestions = ['user', 'bot', 'room'].map(scope => ({ scope, action: 'ADD', type: 'decision', content: '钢笔颜色选用蓝色' }))
        yield { type: 'text-delta', text: JSON.stringify({ suggestions }) }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }
    const runtime = new CeteRuntime({ get: key => key === 'llm' ? llm : undefined }, store, { memoryWritePolicy })
    trackDisposable(t, runtime)
    const [a, b] = ['甲', '乙'].map(name => store.saveBot({ name, kind: 'bot', mode: 'chat',
      modelConfig: { source: 'dsh', provider: 'test', model: 'm' } }))
    const room = store.saveBot({ kind: 'room', name: '采购组', memberIds: [a.id, b.id] })
    const append = (text, bot) => store.appendMessage(room.id, { text, role: bot ? 'bot' : 'user', senderId: bot?.id, status: 'done' })
    const options = '方案一，钢笔颜色选黑色。方案二，钢笔颜色选蓝色。'
    const select = (prompt, response = options, who = a) => {
      append('列出钢笔配色')
      append(response, who)
      return runtime.extractMemoriesForRun(room, append(prompt), [append('收到', a)])
    }
    runtime.memory.create({ scope: 'bot', scopeId: a.id, type: 'fact', content: 'private-marker', pinned: true })
    assert.equal(await select('好的'), 0)
    assert.equal(await select('第二种吧', '未列出备选项'), 0)
    assert.equal(await select('就用第二种吧', options, b), 0)
    assert.equal(await select('就用第三种吧'), 0)
    assert.equal(await select('就用第一种吧', options + ' sk-0123456789abcdefghijk'), 0)
    assert.equal(requests.length, 0)
    const expected = memoryWritePolicy === 'manual' ? 0 : 1
    assert.equal(await select('@甲 就用第二种吧'), expected)
    assert.equal(requests.length, expected)
    if (expected) {
      assert.match(requests[0], /黑色.*蓝色/)
      assert.doesNotMatch(requests[0], /private-marker/)
      const saved = runtime.memory.list({ status: 'all' }).filter(m => m.content.includes('蓝色'))
      assert.deepEqual(saved.map(m => [m.scope, m.scopeId, m.status]), [['room', room.id, memoryWritePolicy === 'auto' ? 'active' : 'pending']])
    }
  })
}
