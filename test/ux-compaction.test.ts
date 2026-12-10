import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { CeteRuntime, createCeteFetchRoutes, CeteStore } from '../lib/index.js'
import { readCeteConfig } from '../src/host/config.ts'
import { BUTLER_NAME, BUTLER_SYSTEM_PROMPT } from '../src/shared/butler.ts'

function createTempDir(): string {
  return mkdtempSync(join(tmpdir(), 'cete-ux-compaction-'))
}

function createMockCtx(replyFn?: (input: { system?: string; messages: unknown[] }) => string) {
  const llm = {
    listProviders: () => [{ id: 'mock-provider', name: 'Mock Provider' }],
    listModels: async () => [{ provider: 'mock-provider', id: 'mock-1', name: 'Mock 1', inputModalities: ['text'] }],
    stream: async function* (input: { system?: string; messages: Array<{ role: string; content: unknown }> }) {
      const text = replyFn ? replyFn(input) : `Mock reply (${input.messages.length} msgs)`
      yield { type: 'text-delta', index: 0, text }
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

test('unique avatars for AI-created team bots and rooms, plus 300s default timeout', () => {
  const dir = createTempDir()
  try {
    const cfg = readCeteConfig()
    assert.equal(cfg.defaultTimeoutSec, 300)

    const store = new CeteStore(dir)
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
    assert.equal(room.avatarPreset, 'pod-reef')
    const otherRoom = store.saveBot({ name: '第二个项目', kind: 'room', memberIds: createdBots.map(b => b.id) })
    assert.notEqual(otherRoom.avatarPreset, room.avatarPreset)

    const whale = store.saveBot({ name: '蓝鲸 · 代码审查', kind: 'bot' })
    assert.equal(whale.avatarPreset, 'blue-whale')
    const customAvatar = store.saveBot({ name: '独角鲸 · 复核', kind: 'bot', avatarPreset: 'orca' })
    assert.equal(customAvatar.avatarPreset, 'orca')
    assert.equal(room.timeoutSec, 420)

    const butler = store.getBot('bot-assistant')
    assert.ok(butler, 'Seeded Cete 管家 must exist')
    assert.equal(butler.systemPrompt, BUTLER_SYSTEM_PROMPT)
    assert.match(butler.systemPrompt, /cete_bot_manage/)
    assert.match(butler.systemPrompt, /群聊/)
    assert.match(butler.systemPrompt, /ask_user_question/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('renames the previous Butler branding without replacing its history or custom roles', () => {
  const dir = createTempDir()
  try {
    const store = new CeteStore(dir)
    const oldName = '鲸歌管家'
    const oldPrompt = BUTLER_SYSTEM_PROMPT.replace('Cete 管家」，Cete ', `${oldName}（Cete Butler）」，鲸歌（Cete）`)
      .replace('（Cete 面板内', '（鲸歌面板内')
    const butler = store.saveBot({ id: 'bot-assistant', name: oldName, systemPrompt: oldPrompt })
    const message = store.appendMessage(butler.id, { role: 'user', text: 'Keep this conversation', status: 'done' })
    const room = store.saveBot({ kind: 'room', name: 'Project', memberIds: [butler.id] })
    const custom = store.saveBot({ name: '鲸集管家', systemPrompt: 'A custom role created by the user.' })

    const reopened = new CeteStore(dir)
    const migrated = reopened.requireBot(butler.id)
    assert.equal(migrated.name, BUTLER_NAME)
    assert.equal(migrated.systemPrompt, BUTLER_SYSTEM_PROMPT)
    assert.equal(reopened.getMessages(butler.id)[0]?.id, message.id)
    assert.deepEqual(reopened.requireBot(room.id).memberIds, [butler.id])
    assert.deepEqual(reopened.requireBot(custom.id), custom)
    assert.deepEqual(new CeteStore(dir).requireBot(butler.id), migrated)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('breakpoint resume retries only the failed/aborted room speaker without wiping earlier teammates', async () => {
  const dir = createTempDir()
  try {
    const seenSpeakers: string[] = []
    const ctx = createMockCtx(({ system }) => {
      const who = system?.startsWith('You are Alpha') ? 'Alpha' : 'Beta'
      seenSpeakers.push(who)
      return `${who} completed response`
    })
    const store = new CeteStore(dir)
    const runtime = new CeteRuntime(ctx as never, store)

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
    rmSync(dir, { recursive: true, force: true })
  }
})

test('long-context compaction summarizes older history, injects summary into LLM turns, and exposes /api/cete/compact', async () => {
  const dir = createTempDir()
  try {
    let lastMessagesPayload: unknown[] = []
    const ctx = createMockCtx(({ system, messages }) => {
      if (system?.includes('上下文压缩助手')) {
        return '### 核心目标\n完成独立咖啡店小程序 MVP\n### 已达成决策\n采用 149 元/月订阅制'
      }
      lastMessagesPayload = messages
      return 'Understood with summary context.'
    })
    const store = new CeteStore(dir)
    const runtime = new CeteRuntime(ctx as never, store)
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
    assert.match(serialized, /早期对话压缩摘要/)
    assert.match(serialized, /149 元\/月/)
    assert.equal(serialized.includes('Turn message #2'), false, 'Already-compacted message #2 should not be resent verbatim')
    assert.equal(serialized.includes('Turn message #10'), true, 'Recent message #10 should be included verbatim')

    // Clearing messages also clears compaction
    store.clearMessages(bot.id)
    assert.equal(store.getCompaction(bot.id), null)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('compaction covers history beyond one page and invalidates summaries after deletion', async () => {
  const dir = createTempDir()
  try {
    let prompt = ''
    const store = new CeteStore(dir)
    const runtime = new CeteRuntime(createMockCtx(input => {
      prompt = JSON.stringify(input.messages)
      return 'Earlier decisions'
    }) as never, store)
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
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('an old reply resumes with its original prompt and failed compaction preserves the checkpoint', async () => {
  const dir = createTempDir()
  try {
    let lastPrompt = ''
    const store = new CeteStore(dir)
    const bot = store.saveBot({ name: 'Long thread', mode: 'chat' })
    const runtime = new CeteRuntime(createMockCtx(input => {
      lastPrompt = JSON.stringify(input.messages)
      return 'Recovered'
    }) as never, store)
    const original = store.appendMessage(bot.id, { role: 'user', status: 'done', text: 'original-question' })
    const failure = store.appendMessage(bot.id, { role: 'bot', status: 'error', text: '', senderId: bot.id })
    for (let i = 0; i < 201; i++) {
      store.appendMessage(bot.id, { role: 'user', status: 'done', text: 'later-question-' + i })
    }
    const checkpoint = await runtime.compactHistory(bot.id, { keepRecent: 8 })
    const offline = new CeteRuntime({ get() {} } as never, store)
    await assert.rejects(offline.compactHistory(bot.id, { keepRecent: 2 }))
    assert.deepEqual(store.getCompaction(bot.id), checkpoint.compaction)
    const result = await runtime.ask({ botIdOrName: bot.id, text: '', resumeFromMessageId: failure.id })
    assert.equal(result.userMessage.id, original.id)
    assert.match(lastPrompt, /original-question/)
    assert.doesNotMatch(lastPrompt, /later-question/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
