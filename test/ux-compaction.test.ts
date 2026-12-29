import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { CeteRuntime, createCeteFetchRoutes, CeteStore } from '../packages/dsh-plugin/lib/index.js'
import { readCeteConfig } from '../packages/core/src/config.ts'
import { estimateTokens } from '../packages/core/src/context/budget.ts'
import { BUTLER_NAME, BUTLER_SYSTEM_PROMPT } from '../packages/contracts/src/butler.ts'

function createMockCtx(replyFn?: (input: { system?: string; messages: unknown[] }) => string) {
  const llm = {
    listProviders: () => [{ id: 'mock-provider', name: 'Mock Provider' }],
    listModels: async () => [{ provider: 'mock-provider', id: 'mock-1', name: 'Mock 1', inputModalities: ['text'] }],
    stream: async function* (input: { system?: string; messages: Array<{ role: string; content: unknown }>; signal?: AbortSignal }) {
      const text = replyFn ? replyFn(input) : `Mock reply (${input.messages.length} msgs)`
      yield { type: 'text-delta', index: 0, text }
      if (input.signal?.aborted) {
        yield { type: 'finish', reason: { kind: 'aborted' } }
        return
      }
      yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 10 } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const services: Record<string, unknown> = {
    llm,
    agentDefaultModel: {
      currentSelection: () => ({ provider: 'mock-provider', model: 'mock-1' }),
    },
  }
  return {
    get: (name: string) => services[name],
    effect: () => {},
  }
}

test('a late model reply cannot succeed after the run is cancelled', async t => {
  const dir = testTempDir(t, 'cete-ux-compaction-')
  const store = new CeteStore(dir, { seedDefaults: false })
  const ctx = createMockCtx()
  const llm = ctx.get('llm') as {
    stream: (input: { signal?: AbortSignal }) => AsyncGenerator<unknown>
  }
  t.mock.method(llm, 'stream', async function* () {
    yield { type: 'text-delta', index: 0, text: 'Late reply' }
    yield { type: 'finish', reason: { kind: 'stop' } }
  })
  const runtime = new CeteRuntime(ctx as never, store, { backgroundModelMode: 'off' })
  try {
    const bot = store.saveBot({ name: 'Cancel test', kind: 'bot', mode: 'chat' })
    const events: string[] = []
    const controller = new AbortController()
    await assert.rejects(runtime.ask({
      botIdOrName: bot.id,
      text: 'Question',
      signal: controller.signal,
      onEvent(event) {
        events.push(event.type)
        if (event.type === 'bot-start') controller.abort()
      },
    }), { code: 'CETE_ABORTED' })
    const reply = store.getMessages(bot.id).at(-1)
    assert.equal(reply?.status, 'aborted')
    assert.equal(reply?.text, '')
    assert.ok(!events.includes('text-delta'))
    assert.ok(!events.includes('bot-done'))
    assert.ok(!events.includes('run-done'))
  } finally {
    runtime.dispose()
  }
})

test('three-member roundtable preserves independent votes and stops after verbatim repeats', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-rounds-'), { seedDefaults: false })
  let calls = 0
  const runtime = trackDisposable(t, new CeteRuntime(createMockCtx(() => {
    calls++
    return calls % 3 === 0 ? 'Capacity is 120.' : 'Budget is 6000.'
  }) as never, store, { backgroundModelMode: 'off' }))
  const memberIds = ['A', 'B', 'C'].map(name => store.saveBot({ name, kind: 'bot', mode: 'chat' }).id)
  const room = store.saveBot({ name: 'Votes', kind: 'room', memberIds, roomMode: 'roundtable', maxTurns: 12 })
  const result = await runtime.ask({ botIdOrName: room.id, text: 'Review' })
  assert.deepEqual(result.replies.map(reply => reply.senderId), memberIds)
  assert.equal(calls, 6)
  assert.equal(store.getMessages(room.id).length, 4)
})

test('a roundtable retry that passes removes only the failed reply and reports its ID', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-pass-'), { seedDefaults: false })
  const runtime = trackDisposable(t, new CeteRuntime(createMockCtx(() => '[PASS]') as never, store))
  const bot = store.saveBot({ name: 'Peer', kind: 'bot', mode: 'chat' })
  const room = store.saveBot({ name: 'Roundtable', kind: 'room', memberIds: [bot.id], roomMode: 'roundtable' })
  const user = store.appendMessage(room.id, { role: 'user', text: 'Discuss', status: 'done' })
  const failed = store.appendMessage(room.id, { role: 'bot', senderId: bot.id, text: '', status: 'error' })
  const later = store.appendMessage(room.id, { role: 'user', text: 'Later', status: 'done' })
  let replaced: string | undefined
  const result = await runtime.ask({
    botIdOrName: room.id, resumeFromMessageId: failed.id,
    onEvent(event) {
      if (event.type === 'bot-pass') replaced = event.replacesMessageId
    },
  })
  assert.equal(replaced, failed.id)
  assert.deepEqual(result.replies, [])
  assert.deepEqual(store.getMessages(room.id), [user, later])
  assert.equal(store.isConversationBusy(room.id), false)
})

test('a cancelled retry keeps the original reply until a replacement is committed', async t => {
  const dir = testTempDir(t, 'cete-ux-compaction-')
  const store = new CeteStore(dir, { seedDefaults: false })
  const runtime = new CeteRuntime(createMockCtx(() => 'Recovered') as never, store, { backgroundModelMode: 'off' })
  try {
    const bot = store.saveBot({ name: 'Retry', kind: 'bot', mode: 'chat' })
    const user = store.appendMessage(bot.id, { role: 'user', text: 'Original question', status: 'done' })
    const failed = store.appendMessage(bot.id, { role: 'bot', text: '', status: 'error', error: 'Original failure' })
    const controller = new AbortController()
    await assert.rejects(runtime.ask({
      botIdOrName: bot.id,
      resumeFromMessageId: failed.id,
      signal: controller.signal,
      onEvent(event) {
        if (event.type === 'run-start') controller.abort()
      },
    }), { code: 'CETE_ABORTED' })
    assert.deepEqual(store.getMessages(bot.id), [user, failed])

    let replaced: string | undefined
    const result = await runtime.ask({
      botIdOrName: bot.id,
      resumeFromMessageId: failed.id,
      onEvent(event) {
        if (event.type === 'bot-done') replaced = event.replacesMessageId
      },
    })
    assert.equal(replaced, failed.id)
    assert.equal(result.replies[0]?.text, 'Recovered')
    assert.ok(result.replies[0]!.seq > failed.seq)
    assert.deepEqual(store.getMessages(bot.id), [user, ...result.replies])
  } finally {
    runtime.dispose()
  }
})

test('repeated retries of an old reply use its original conversation context', async t => {
  const dir = testTempDir(t, 'cete-ux-compaction-')
  const store = new CeteStore(dir, { seedDefaults: false })
  const prompts: unknown[][] = []
  const runtime = new CeteRuntime(createMockCtx(({ messages }) => {
    prompts.push(messages.map(message => (message as { content: unknown }).content))
    return 'Retry output'
  }) as never, store, { backgroundModelMode: 'off' })
  try {
    const bot = store.saveBot({ name: 'Retry', kind: 'bot', mode: 'chat' })
    const original = store.appendMessage(bot.id, { role: 'user', text: 'Original question', status: 'done' })
    const failed = store.appendMessage(bot.id, { role: 'bot', text: '', status: 'error' })
    store.appendMessage(bot.id, { role: 'user', text: 'Unrelated follow-up', status: 'done' })
    const controller = new AbortController()
    await assert.rejects(runtime.ask({
      botIdOrName: bot.id,
      resumeFromMessageId: failed.id,
      signal: controller.signal,
      onEvent(event) {
        if (event.type === 'text-delta') controller.abort()
      },
    }), { code: 'CETE_ABORTED' })

    const checkpoint = store.getMessages(bot.id).at(-1)!
    assert.equal(checkpoint.status, 'aborted')
    assert.notEqual(checkpoint.id, failed.id)
    const result = await runtime.ask({ botIdOrName: bot.id, resumeFromMessageId: checkpoint.id })
    assert.equal(result.userMessage.id, original.id)
    assert.equal(prompts.length, 2)
    assert.deepEqual(prompts[1], prompts[0])
  } finally {
    runtime.dispose()
  }
})

test('a roster update failure after history is saved does not fail the retry', async t => {
  const dir = testTempDir(t, 'cete-ux-compaction-')
  const store = new CeteStore(dir, { seedDefaults: false })
  const runtime = new CeteRuntime(createMockCtx(() => 'Recovered') as never, store, { backgroundModelMode: 'off' })
  try {
    const bot = store.saveBot({ name: 'Retry', kind: 'bot', mode: 'chat' })
    const original = store.appendMessage(bot.id, { role: 'user', text: 'Original question', status: 'done' })
    const failed = store.appendMessage(bot.id, { role: 'bot', text: '', status: 'error' })
    const events: string[] = []
    let attemptedRosterUpdate = false
    const result = await runtime.ask({
      botIdOrName: bot.id,
      resumeFromMessageId: failed.id,
      onEvent(event) {
        events.push(event.type)
        if (event.type === 'text-delta') {
          t.mock.method(store, 'listBots', () => {
            attemptedRosterUpdate = true
            throw new Error('Injected roster I/O failure')
          }, { times: 1 })
        }
      },
    })
    assert.ok(attemptedRosterUpdate)
    assert.equal(result.replies[0]?.text, 'Recovered')
    assert.deepEqual(store.getMessages(bot.id), [original, ...result.replies])
    assert.deepEqual(events.slice(-2), ['bot-done', 'run-done'])
  } finally {
    runtime.dispose()
  }
})

test('an event callback failure leaves a single successful reply', async t => {
  const dir = testTempDir(t, 'cete-ux-compaction-')
  const store = new CeteStore(dir, { seedDefaults: false })
  const runtime = new CeteRuntime(createMockCtx(() => 'Success') as never, store, { backgroundModelMode: 'off' })
  try {
    const bot = store.saveBot({ name: 'Observer', kind: 'bot', mode: 'chat' })
    const events: string[] = []
    const result = await runtime.ask({
      botIdOrName: bot.id,
      text: 'Question',
      onEvent(event) {
        events.push(event.type)
        if (event.type === 'bot-done') throw new Error('Observer failed')
      },
    })
    assert.deepEqual(result.replies.map(reply => reply.status), ['done'])
    assert.deepEqual(store.getMessages(bot.id), [result.userMessage, ...result.replies])
    assert.equal(events.at(-1), 'run-done')
    assert.ok(!events.includes('bot-error'))
    assert.equal(runtime.getActiveRunsCount(), 0)
  } finally {
    runtime.dispose()
  }
})

test('unique avatars for AI-created team bots and rooms, plus 300s default timeout', t => {
  const dir = testTempDir(t, 'cete-ux-compaction-')
  const cfg = readCeteConfig()
  assert.equal(cfg.defaultTimeoutSec, 300)

  const store = new CeteStore(dir)
  store.openStarter('room-council')
  const createdBots = [
    store.saveBot({ name: '产品经理', kind: 'bot', mode: 'agent' }),
    store.saveBot({ name: '设计师', kind: 'bot', mode: 'chat' }),
    store.saveBot({ name: '增长顾问', kind: 'bot', mode: 'chat' }),
    store.saveBot({ name: '架构师', kind: 'bot', mode: 'chat' }),
  ]
  const presets = new Set(createdBots.map(b => b.avatarPreset))
  assert.equal(presets.size, 4, `Expected 4 distinct avatar presets, got: ${[...presets].join(', ')}`)
  assert.equal(presets.has(''), false)

  const room = store.saveBot({
    name: '产品策划组',
    kind: 'room',
    memberIds: createdBots.map(b => b.id),
    timeoutSec: 420,
  })
  assert.equal(room.avatarPreset, 'pod-calf')
  const otherRoom = store.saveBot({ name: '第二个项目', kind: 'room', memberIds: createdBots.map(b => b.id) })
  assert.notEqual(otherRoom.avatarPreset, room.avatarPreset)

  const whale = store.saveBot({ name: '蓝鲸 · 代码审查', kind: 'bot' })
  assert.equal(whale.avatarPreset, 'blue-whale')
  const customAvatar = store.saveBot({ name: '独角鲸 · 复核', kind: 'bot', avatarPreset: 'orca' })
  assert.equal(customAvatar.avatarPreset, 'orca')
  assert.equal(room.timeoutSec, 420)

  const butler = store.getBot('bot-assistant')
  assert.ok(butler, 'Seeded Cete 管家 must exist')
  assert.equal(butler.systemPrompt, BUTLER_SYSTEM_PROMPT.zh)
  assert.match(butler.systemPrompt, /cete_bot_manage/)
  assert.match(butler.systemPrompt, /群聊/)
  assert.match(butler.systemPrompt, /ask_user_question/)
})

test('renames the previous Butler branding without replacing its history or custom roles', t => {
  const dir = testTempDir(t, 'cete-ux-compaction-')
  const store = new CeteStore(dir)
  const oldName = '鲸歌管家'
  const oldPrompt = BUTLER_SYSTEM_PROMPT.zh.replace('Cete 管家」，Cete ', `${oldName}（Cete Butler）」，鲸歌（Cete）`)
    .replace('（Cete 面板内', '（鲸歌面板内')
  const butler = store.saveBot({ id: 'bot-assistant', name: oldName, systemPrompt: oldPrompt })
  const message = store.appendMessage(butler.id, { role: 'user', text: 'Keep this conversation', status: 'done' })
  const room = store.saveBot({ kind: 'room', name: 'Project', memberIds: [butler.id] })
  const custom = store.saveBot({ name: '鲸集管家', systemPrompt: 'A custom role created by the user.' })

  const reopened = new CeteStore(dir)
  const migrated = reopened.requireBot(butler.id)
  assert.equal(migrated.name, BUTLER_NAME)
  assert.equal(migrated.systemPrompt, BUTLER_SYSTEM_PROMPT.zh)
  assert.equal(reopened.getMessages(butler.id)[0]?.id, message.id)
  assert.deepEqual(reopened.requireBot(room.id).memberIds, [butler.id])
  assert.deepEqual(reopened.requireBot(custom.id), custom)
  assert.deepEqual(new CeteStore(dir).requireBot(butler.id), migrated)
})

test('breakpoint resume retries only the failed/aborted room speaker without wiping earlier teammates', async t => {
  const dir = testTempDir(t, 'cete-ux-compaction-')
  let runtime: CeteRuntime | undefined
  try {
    const seenSpeakers: string[] = []
    const ctx = createMockCtx(({ system }) => {
      const who = system?.startsWith('You are Alpha') ? 'Alpha' : 'Beta'
      seenSpeakers.push(who)
      return `${who} completed response`
    })
    const store = new CeteStore(dir)
    runtime = new CeteRuntime(ctx as never, store, { backgroundModelMode: 'off' })

    const alpha = store.saveBot({ name: 'Alpha', kind: 'bot', mode: 'chat', systemPrompt: 'You are Alpha' })
    const beta = store.saveBot({ name: 'Beta', kind: 'bot', mode: 'chat', systemPrompt: 'You are Beta' })
    const room = store.saveBot({ name: 'Review Room', kind: 'room', roomMode: 'once', memberIds: [alpha.id, beta.id] })

    const userMsg = store.appendMessage(room.id, { role: 'user', text: 'Plan the release', status: 'done' })
    const alphaMsg = store.appendMessage(room.id, {
      role: 'bot',
      senderId: alpha.id,
      senderName: alpha.name,
      senderColor: alpha.avatarColor,
      text: 'Alpha already finished this long work',
      status: 'done',
    })
    const betaAborted = store.appendMessage(room.id, {
      role: 'bot',
      senderId: beta.id,
      senderName: beta.name,
      senderColor: beta.avatarColor,
      text: '',
      status: 'aborted',
      abortedReason: 'timeout',
      error: '单轮思考/执行超时（已达 300 秒上限）',
    })

    const res = await runtime.ask({
      botIdOrName: room.id,
      text: '',
      resumeFromMessageId: betaAborted.id,
    })

    assert.equal(res.userMessage.id, userMsg.id)
    assert.deepEqual(seenSpeakers, ['Beta'], 'Must ONLY re-run Beta, not Alpha')

    const history = store.getMessages(room.id, { limit: 20 })
    assert.equal(history.length, 3)
    assert.equal(history[0]!.id, userMsg.id)
    assert.equal(history[1]!.id, alphaMsg.id, 'Alpha completed message must remain untouched')
    assert.equal(history[2]!.senderId, beta.id)
    assert.equal(history[2]!.status, 'done')
    assert.match(history[2]!.text, /Beta completed response/)
  } finally {
    runtime?.dispose()
  }
})

test('long-context compaction summarizes older history, injects summary into LLM turns, and exposes /api/cete/compact', async t => {
  const dir = testTempDir(t, 'cete-ux-compaction-')
  let lastMessagesPayload: unknown[] = []
  const ctx = createMockCtx(({ system, messages }) => {
    if (system?.includes('compress conversations')) {
      return '### 核心目标\n完成独立咖啡店小程序 MVP\n### 已达成决策\n采用 149 元/月订阅制'
    }
    lastMessagesPayload = messages
    return 'Understood with summary context.'
  })
  const store = new CeteStore(dir)
  const runtime = trackDisposable(t, new CeteRuntime(ctx as never, store))
  const routes = createCeteFetchRoutes(runtime)

  const bot = store.saveBot({ name: 'Compactor', kind: 'bot', mode: 'chat' })
  for (let i = 1; i <= 10; i += 1) {
    store.appendMessage(bot.id, {
      role: i % 2 === 1 ? 'user' : 'bot',
      senderId: i % 2 === 0 ? bot.id : undefined,
      senderName: i % 2 === 0 ? bot.name : undefined,
      text: `Turn message #${i}`,
      status: 'done',
    })
  }

  const compactRoute = routes.find(r => r.path === '/api/cete/compact')
  const messagesRoute = routes.find(r => r.path === '/api/cete/messages')
  assert.ok(compactRoute && messagesRoute)

  const compactRes = await compactRoute.fetch(new Request('http://127.0.0.1/api/cete/compact', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ botId: bot.id, keepRecent: 4 }),
  }))
  assert.equal(compactRes.status, 200)
  const compactJson = await compactRes.json() as { ok: boolean; summarizedNow: number; compaction: { upToSeq: number; summarizedCount: number; summary: string } }
  assert.equal(compactJson.ok, true)
  assert.equal(compactJson.summarizedNow, 6)
  assert.equal(compactJson.compaction.upToSeq, 6)
  assert.equal(compactJson.compaction.summarizedCount, 6)
  assert.match(compactJson.compaction.summary, /149 元\/月/)

  const pageRes = await messagesRoute.fetch(new Request(`http://127.0.0.1/api/cete/messages?botId=${encodeURIComponent(bot.id)}`))
  const pageJson = await pageRes.json() as { compaction?: { upToSeq: number } }
  assert.equal(pageJson.compaction?.upToSeq, 6)

  // Subsequent ask must inject the compaction summary and skip already-compacted turns
  await runtime.ask({ botIdOrName: bot.id, text: 'Continue with next step' })
  const serialized = JSON.stringify(lastMessagesPayload)
  assert.match(serialized, /Summary of the earlier conversation/)
  assert.match(serialized, /149 元\/月/)
  assert.equal(serialized.includes('Turn message #2'), false, 'Already-compacted message #2 should not be resent verbatim')
  assert.equal(serialized.includes('Turn message #10'), true, 'Recent message #10 should be included verbatim')

  // Clearing messages also clears compaction
  store.clearMessages(bot.id)
  assert.equal(store.getCompaction(bot.id), null)
})

test('a checkpoint preserves user notes without copying revocable room answers into permanent history', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-shared-checkpoint-'))
  let prompt = ''
  const runtime = trackDisposable(t, new CeteRuntime(createMockCtx(input => {
    prompt = JSON.stringify(input.messages)
    return 'Standard meeting notes'
  }) as never, store))
  const speaker = store.saveBot({ name: 'Coordinator', mode: 'chat' })
  const room = store.saveBot({ name: 'Meeting', kind: 'room', memberIds: [speaker.id] })
  const source = runtime.memory.create({ scope: 'bot', scopeId: speaker.id, dmOnly: true, type: 'fact', content: 'PrivateFact' })
  const pub = runtime.memory.publish(source, room.id, 'ShareablePolicy', true)
  store.appendMessage(room.id, { role: 'user', status: 'done', text: 'KeepThisUserNote' })
  store.appendMessage(room.id, {
    role: 'bot', status: 'done', senderId: speaker.id, text: 'DerivedRoomAnswer',
    sharedDecisionRefs: [{ id: pub.id, updatedAtMs: pub.updatedAtMs }],
  })
  for (const text of ['PlainPersistentAnswer', 'recent item one', 'recent item two']) {
    store.appendMessage(room.id, { role: 'bot', status: 'done', senderId: speaker.id, text })
  }
  const result = await runtime.compactHistory(room.id, { keepRecent: 2 })
  assert.equal(result.summarizedNow, 3)
  assert.match(prompt, /KeepThisUserNote/)
  assert.match(prompt, /PlainPersistentAnswer/)
  assert.doesNotMatch(prompt, /DerivedRoomAnswer|PrivateFact|ShareablePolicy/)
  runtime.memory.archive(pub.id)
  assert.equal(store.readAllMessages(room.id)[1]?.text, 'DerivedRoomAnswer')
})

test('compaction covers history beyond one page and invalidates summaries after deletion', async t => {
  const dir = testTempDir(t, 'cete-ux-compaction-')
  let prompt = ''
  const store = new CeteStore(dir)
  const runtime = trackDisposable(t, new CeteRuntime(createMockCtx(input => {
    prompt = JSON.stringify(input.messages)
    return 'Earlier decisions'
  }) as never, store))
  const bot = store.saveBot({ name: 'Long history', mode: 'chat' })
  const messages = Array.from({ length: 205 }, (_, index) =>
    store.appendMessage(bot.id, { role: 'user', status: 'done', text: `decision-${index + 1}!` }),
  )
  const result = await runtime.compactHistory(bot.id, { keepRecent: 5 })
  assert.equal(result.summarizedNow, 200)
  assert.match(prompt, /decision-1!/)
  assert.match(prompt, /decision-200!/)
  assert.doesNotMatch(prompt, /decision-201!/)
  store.deleteMessage(bot.id, messages[204]!.id)
  assert.deepEqual(store.getCompaction(bot.id), result.compaction)
  store.deleteMessage(bot.id, messages[99]!.id, { truncateAfter: true })
  assert.equal(store.getCompaction(bot.id), null)

  const pending = runtime.compactHistory(bot.id)
  store.deleteMessage(bot.id, messages[0]!.id)
  assert.equal((await pending).summarizedNow, 0)
  assert.equal(store.getCompaction(bot.id), null)
})

test('an old reply resumes with its original prompt and failed compaction preserves the checkpoint', async t => {
  const dir = testTempDir(t, 'cete-ux-compaction-')
  let lastPrompt = ''
  const store = new CeteStore(dir)
  const bot = store.saveBot({ name: 'Long thread', mode: 'chat' })
  const runtime = trackDisposable(t, new CeteRuntime(createMockCtx(input => {
    lastPrompt = JSON.stringify(input.messages)
    return 'Recovered'
  }) as never, store))
  const original = store.appendMessage(bot.id, { role: 'user', status: 'done', text: 'original-question' })
  const failure = store.appendMessage(bot.id, { role: 'bot', status: 'error', text: '', senderId: bot.id })
  for (let i = 0; i < 201; i++) {
    store.appendMessage(bot.id, { role: 'user', status: 'done', text: 'later-question-' + i })
  }
  const checkpoint = await runtime.compactHistory(bot.id, { keepRecent: 8 })
  const offline = trackDisposable(t, new CeteRuntime({ get() {} } as never, store))
  await assert.rejects(offline.compactHistory(bot.id, { keepRecent: 2 }))
  assert.deepEqual(store.getCompaction(bot.id), checkpoint.compaction)
  const result = await runtime.ask({ botIdOrName: bot.id, text: '', resumeFromMessageId: failure.id })
  assert.equal(result.userMessage.id, original.id)
  assert.match(lastPrompt, /original-question/)
  assert.doesNotMatch(lastPrompt, /later-question/)
})

test('automatic checkpoints cover the first overflow, keep tail constraints and wait for new history', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-auto-'), { seedDefaults: false })
  const requests: string[] = []
  const summaries: string[] = []
  const ctx = createMockCtx(({ system, messages }) => {
    const text = JSON.stringify(messages)
    if (system?.includes('compress conversations')) {
      summaries.push(text)
      return text.includes('TAIL_RULE') ? 'KEPT_RULE' : 'MISSING_RULE'
    }
    requests.push(text)
    return 'ok'
  })
  const rt = trackDisposable(t, new CeteRuntime(ctx as never, store, { memoryWritePolicy: 'manual' }))
  const bot = store.saveBot({ name: 'Editor', mode: 'chat' })
  const append = (text: string) => store.appendMessage(bot.id, { role: 'user', status: 'done', text })
  append('HEAD_RULE ' + 'long paragraph '.repeat(120) + 'password=SensitiveFixtureOnly TAIL_RULE')
  for (let i = 1; i < 40; i++) append('prior-' + i)
  for (let i = 0; i < 5; i++) await rt.ask({ botIdOrName: bot.id, text: 'current-' + i })
  assert.equal(summaries.length, 1)
  assert.match(summaries[0]!, /HEAD_RULE.*TAIL_RULE/)
  assert.doesNotMatch(summaries[0]!, /SensitiveFixtureOnly/)
  assert.doesNotMatch(summaries[0]!, /current-/)
  assert.equal(requests.length, 5)
  for (const [i, prompt] of requests.entries()) {
    assert.match(prompt, /KEPT_RULE/)
    assert.doesNotMatch(prompt, /HEAD_RULE/)
    assert.ok(prompt.includes('current-' + i))
  }
})

test('a failed automatic checkpoint falls back once per room run and preserves the last good checkpoint', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-compact-fallback-'), { seedDefaults: false })
  const prompts: string[] = []
  let attempts = 0
  const ctx = createMockCtx(({ system, messages }) => {
    if (system?.includes('compress conversations')) {
      attempts++
      throw new Error('offline')
    }
    prompts.push(JSON.stringify(messages))
    return 'peer answer ' + prompts.length
  })
  const rt = trackDisposable(t, new CeteRuntime(ctx as never, store, { maxHistoryMessages: 4, memoryWritePolicy: 'manual' }))
  const memberIds = ['One', 'Two', 'Three', 'Four', 'Five'].map(name => store.saveBot({ name, mode: 'chat' }).id)
  const room = store.saveBot({ kind: 'room', name: 'Study', memberIds, roomMode: 'once' })
  for (const text of ['old', 'BEGIN' + '🌊'.repeat(4000) + 'END', 'B', 'C', 'D']) {
    store.appendMessage(room.id, { role: 'user', status: 'done', text })
  }
  const checkpoint = store.saveCompaction(room.id, { summary: 'previous decision', upToSeq: 1, summarizedCount: 1, updatedAtMs: 1 })
  await rt.ask({ botIdOrName: room.id, text: 'CURRENT_REQUEST' })
  assert.equal(attempts, 1)
  assert.equal(prompts.length, 5)
  assert.deepEqual(store.getCompaction(room.id), checkpoint)
  for (const text of prompts) {
    assert.match(text, /previous decision/)
    assert.match(text, /BEGIN.*END/)
    assert.match(text, /CURRENT_REQUEST/)
    assert.doesNotMatch(text, /\\ud[89a-f][\da-f]{2}/i)
    assert.ok(text.length < 6000)
  }
  assert.match(prompts.at(-1)!, /peer answer 4/)
})

test('deliveries after the user request cannot enter the current checkpoint or live prompt', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-compact-cutoff-'), { seedDefaults: false })
  const bot = store.saveBot({ name: 'One', mode: 'chat' })
  const prompts: string[] = []
  const ctx = createMockCtx(({ system, messages }) => {
    prompts.push(JSON.stringify(messages))
    return system?.includes('compress conversations') ? 'checkpoint' : 'ok'
  })
  const rt = trackDisposable(t, new CeteRuntime(ctx as never, store, { maxHistoryMessages: 4, memoryWritePolicy: 'manual' }))
  for (let i = 0; i < 6; i++) store.appendMessage(bot.id, { role: 'user', status: 'done', text: 'prior-' + i })
  await rt.ask({ botIdOrName: bot.id, text: 'CURRENT_REQUEST', onEvent(event) {
    if (event.type === 'bot-start') {
      for (let i = 0; i < 12; i++) store.appendMessage(bot.id, { role: 'bot', status: 'done', text: 'LATE_RESULT' })
    }
  } })
  assert.equal(prompts.length, 2)
  assert.doesNotMatch(prompts[0]!, /CURRENT_REQUEST|LATE_RESULT/)
  assert.doesNotMatch(prompts[1]!, /LATE_RESULT/)
  assert.match(prompts[1]!, /CURRENT_REQUEST/)
  assert.ok(store.getCompaction(bot.id)!.upToSeq < 7)
})

test('a short thread with large prior messages respects the selected model window without rewriting the request', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-history-size-'), { seedDefaults: false })
  const prompts: string[] = []
  const ctx = createMockCtx(({ messages }) => {
    prompts.push(JSON.stringify(messages))
    return 'ok'
  })
  let contextWindow = 8192
  Object.assign(ctx.get('llm')!, { resolveModelInfo: async () => ({ context: { contextWindow } }) })
  const rt = trackDisposable(t, new CeteRuntime(ctx as never, store, { memoryWritePolicy: 'manual' }))
  const bot = store.saveBot({ name: 'Writer', mode: 'chat', modelConfig: { source: 'dsh', maxTokens: 1024 } })
  const oversized = 'HEAD' + '文'.repeat(20_000) + 'TAIL'
  const task = 'START' + '原'.repeat(1400) + 'END'
  store.appendMessage(bot.id, { role: 'user', status: 'done', text: oversized })
  store.appendMessage(bot.id, { role: 'user', status: 'done', text: 'short decision' })
  await rt.ask({ botIdOrName: bot.id, text: task })
  contextWindow = 128_000
  await rt.ask({ botIdOrName: bot.id, text: 'next' })
  assert.equal(prompts.length, 2)
  const small = prompts[0]!
  assert.ok(small.length < 10_000, 'old text exceeded the small model budget')
  assert.match(small, /HEAD.*middle omitted.*TAIL.*short decision/)
  assert.ok(small.includes(task))
  assert.ok(prompts[1]!.includes(oversized))
  assert.equal(store.getCompaction(bot.id), null)
})

test('the summary request itself respects small model windows and preserves each message boundary', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-summary-size-'), { seedDefaults: false })
  let submitted = ''
  const ctx = createMockCtx(({ messages }) => {
    submitted = JSON.stringify(messages)
    return 'checkpoint'
  })
  Object.assign(ctx.get('llm')!, { resolveModelInfo: async () => ({ context: { contextWindow: 8192 } }) })
  const rt = trackDisposable(t, new CeteRuntime(ctx as never, store))
  const bot = store.saveBot({ name: 'Editor', mode: 'chat', modelConfig: { source: 'dsh', maxTokens: 1024 } })
  for (let i = 0; i < 7; i++) {
    store.appendMessage(bot.id, { role: 'user', status: 'done', text: 'START-' + i + '文'.repeat(5000) + 'END-' + i })
  }
  const result = await rt.compactHistory(bot.id, { keepRecent: 2 })
  assert.equal(result.summarizedNow, 5)
  assert.ok(estimateTokens(submitted) < 8192 - 1024)
  for (let i = 0; i < 5; i++) {
    assert.ok(submitted.includes('START-' + i) && submitted.includes('END-' + i))
  }
  assert.doesNotMatch(submitted, /START-[56]/)
})

function requestText(messages: unknown[]) {
  return (messages as { content: { text: string }[] }[]).flatMap(m => m.content.map(b => b.text)).join('\n')
}

test('room handoffs keep a large request and its attachment once even after the request leaves the window', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-room-budget-'), { seedDefaults: false })
  const prompts: string[] = []
  const ctx = createMockCtx(({ messages }) => {
    prompts.push(requestText(messages))
    return 'PEER_' + prompts.length
  })
  Object.assign(ctx.get('llm')!, { resolveModelInfo: async () => ({ context: { contextWindow: 8192 } }) })
  const rt = trackDisposable(t, new CeteRuntime(ctx as never, store, { maxHistoryMessages: 4, memoryWritePolicy: 'manual' }))
  const memberIds = ['One', 'Two', 'Three', 'Four', 'Five'].map(name =>
    store.saveBot({ name, mode: 'chat', modelConfig: { source: 'dsh', maxTokens: 1024 } }).id)
  const room = store.saveBot({ name: 'Study', kind: 'room', memberIds, roomMode: 'once' })
  const file = store.saveAttachmentBuffer('note.txt', Buffer.from('FILE_RULE' + '文'.repeat(6300)), 20_000)
  await rt.ask({ botIdOrName: room.id, text: 'CURRENT_TASK', attachmentIds: [file.id] })
  assert.equal(prompts.length, 5)
  for (const [i, prompt] of prompts.entries()) {
    assert.equal(prompt.split('CURRENT_TASK').length, 2)
    assert.equal(prompt.split('FILE_RULE').length, 2)
    if (i) assert.ok(prompt.includes('PEER_' + i))
    assert.ok(estimateTokens(prompt) < 5376)
  }
})

test('early attachments reach checkpoints and fallback excerpts with redacted text and no binary payload', async t => {
  for (const offline of [false, true]) {
    const store = new CeteStore(testTempDir(t, 'cete-summary-files-'), { seedDefaults: false })
    let summary = ''
    let prompt = ''
    const ctx = createMockCtx(({ system, messages }) => {
      if (system?.includes('compress conversations')) {
        summary = requestText(messages)
        if (offline) throw new Error('offline')
        return summary.includes('FINAL_RULE') ? 'KEPT_RULE' : 'MISSING_RULE'
      }
      prompt = requestText(messages)
      return 'ok'
    })
    const rt = trackDisposable(t, new CeteRuntime(ctx as never, store, { maxHistoryMessages: 4, memoryWritePolicy: 'manual' }))
    const body = 'FIRST_RULE password=SensitiveFixtureOnly ' + 'x'.repeat(30_000) + ' FINAL_RULE'
    const file = store.saveAttachmentBuffer('contract.txt', Buffer.from(body), 40_000)
    const binary = store.saveAttachmentBuffer('chart.pdf', Buffer.from('BINARY_PAYLOAD'), 100)
    const bot = store.saveBot({ name: 'Editor', mode: 'chat' })
    await rt.ask({ botIdOrName: bot.id, text: 'Review', attachmentIds: [file.id, binary.id] })
    await rt.ask({ botIdOrName: bot.id, text: 'Continue' })
    await rt.ask({ botIdOrName: bot.id, text: 'Recall' })
    for (const input of offline ? [summary, prompt] : [summary]) {
      assert.match(input, /contract\.txt.*text\/plain/)
      assert.match(input, /FIRST_RULE[\s\S]*middle omitted[\s\S]*FINAL_RULE/)
      assert.match(input, /chart\.pdf/)
      assert.doesNotMatch(input, /SensitiveFixtureOnly|BINARY_PAYLOAD|local path:/)
    }
    if (!offline) assert.match(prompt, /KEPT_RULE/)
    assert.equal(store.readAttachmentBytes(file.id).buffer.toString(), body)
  }
})

test('summary file reads are bounded, cached and limited to text in the current batch', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-attachment-budget-'), { seedDefaults: false })
  let prompt = ''
  const ctx = createMockCtx(({ messages }) => { prompt = requestText(messages); return 'checkpoint' })
  const rt = trackDisposable(t, new CeteRuntime(ctx as never, store))
  const bot = store.saveBot({ name: 'Editor', mode: 'chat' })
  const max = 4 * 1024 * 1024
  const small = store.saveAttachmentBuffer('small.txt', Buffer.from('KEEP_RULE'), max)
  const large = store.saveAttachmentBuffer('large.txt', Buffer.alloc(max, 97), max)
  const pdf = store.saveAttachmentBuffer('file.pdf', Buffer.from('binary'), max)
  for (const file of [small, small, large, pdf, small, small]) {
    store.appendMessage(bot.id, { role: 'user', status: 'done', text: 'prior', attachments: [{ ...file, url: '' }] })
  }
  const read = t.mock.method(store, 'readAttachmentBytes')
  await rt.compactHistory(bot.id, { keepRecent: 2 })
  assert.deepEqual(read.mock.calls.map(c => c.arguments[0]), [small.id])
  assert.match(prompt, /KEEP_RULE[\s\S]*large\.txt[\s\S]*file\.pdf/)
})

test('small windows compact a contiguous backlog one bounded batch per run and never skip unsent history', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-batches-'), { seedDefaults: false })
  const batches: string[] = []
  const costs: number[] = []
  const ctx = createMockCtx(({ system, messages }) => {
    if (!system?.includes('compress conversations')) return 'ok'
    const text = requestText(messages)
    batches.push(text)
    costs.push(estimateTokens(system) + estimateTokens(text))
    return 'CHECKPOINT_' + batches.length
  })
  Object.assign(ctx.get('llm')!, { resolveModelInfo: async () => ({ context: { contextWindow: 4096 } }) })
  const rt = trackDisposable(t, new CeteRuntime(ctx as never, store, { memoryWritePolicy: 'manual' }))
  const bot = store.saveBot({ name: 'Editor', mode: 'chat', modelConfig: { source: 'dsh', maxTokens: 1024 } })
  for (let i = 1; i <= 140; i++) {
    store.appendMessage(bot.id, { role: 'user', status: 'done', text: 'START-' + i + '文'.repeat(120) + 'END-' + i + '!' })
  }
  let covered = 0
  for (let i = 0; i < 2; i++) {
    await rt.ask({ botIdOrName: bot.id, text: 'CURRENT' })
    assert.equal(batches.length, i + 1)
    assert.ok(costs[i]! <= 2304, 'summary exceeded the available model budget')
    const batch = batches[i]!
    if (i) assert.match(batch, /CHECKPOINT_1/)
    const checkpoint = store.getCompaction(bot.id)!
    assert.ok(checkpoint.upToSeq > covered && checkpoint.upToSeq < 140)
    assert.equal(checkpoint.summarizedCount, checkpoint.upToSeq)
    const expected = Array.from({ length: checkpoint.upToSeq - covered }, (_, j) => covered + j + 1)
    assert.deepEqual([...batch.matchAll(/START-(\d+)/g)].map(m => Number(m[1])), expected)
    assert.deepEqual([...batch.matchAll(/END-(\d+)!/g)].map(m => Number(m[1])), expected)
    covered = checkpoint.upToSeq
  }
})

test('an exhausted summary budget preserves the previous checkpoint without a doomed model call', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-no-space-'), { seedDefaults: false })
  const requests: string[] = []
  const ctx = createMockCtx(({ system }) => { requests.push(system ?? ''); return 'ok' })
  Object.assign(ctx.get('llm')!, { resolveModelInfo: async () => ({ context: { contextWindow: 2048 } }) })
  const rt = trackDisposable(t, new CeteRuntime(ctx as never, store, { maxHistoryMessages: 4, memoryWritePolicy: 'manual' }))
  const bot = store.saveBot({ name: 'Editor', mode: 'chat', modelConfig: { source: 'dsh', maxTokens: 1024 } })
  for (let i = 0; i < 6; i++) store.appendMessage(bot.id, { role: 'user', status: 'done', text: 'prior-' + i })
  const previous = store.saveCompaction(bot.id, { upToSeq: 1, summarizedCount: 1, summary: '文'.repeat(900), updatedAtMs: 1 })
  await rt.ask({ botIdOrName: bot.id, text: 'CURRENT' })
  assert.equal(requests.length, 1)
  assert.doesNotMatch(requests[0]!, /compress conversations/)
  assert.deepEqual(store.getCompaction(bot.id), previous)
})
