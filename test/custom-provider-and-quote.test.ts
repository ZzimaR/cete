import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { testCustomModelEndpoint } from '../packages/core/src/custom-model.ts'
import { buildConversationEntries } from '../packages/core/src/context/conversation.ts'
import { CeteRuntime, CeteStore } from '../packages/dsh-plugin/lib/index.js'
import { addQuote, buildQuotePreview, formatQuotedContext, MAX_QUOTES, quotesOf, sanitizeMessageQuote, sanitizeQuotes } from '../packages/contracts/src/quote.ts'
import { countTokens } from '../packages/contracts/src/token-count.ts'
import type { MessageRecord } from '../packages/contracts/src/types.ts'

test('testCustomModelEndpoint scopes saved keys to exact URL and filters invalid/leaked IDs', async t => {
  const calls: Array<{ url: string; auth: string | null }> = []
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    calls.push({ url, auth: new Headers(init?.headers).get('Authorization') })
    assert.equal(init?.redirect, 'error')
    return Response.json({
      data: [{ id: 'gpt-4.1-mini' }, { id: 'secret-saved-key-echo' }, { id: '../escape' }, { id: 'deepseek-chat' }],
    })
  })

  // Matching savedBaseUrl uses savedApiKey and strips any echoed secret from model IDs.
  const ok = await testCustomModelEndpoint({
    baseUrl: 'https://api.example.com/v1',
    savedBaseUrl: 'https://api.example.com/v1/chat/completions',
    savedApiKey: 'secret-saved-key',
    model: 'deepseek-chat',
  })
  assert.equal(calls.at(-1)?.url, 'https://api.example.com/v1/models')
  assert.equal(calls.at(-1)?.auth, 'Bearer secret-saved-key')
  assert.deepEqual(ok, { status: 'listed', models: ['deepseek-chat', 'gpt-4.1-mini'] })

  // Changed baseUrl NEVER receives savedApiKey.
  const changed = await testCustomModelEndpoint({
    baseUrl: 'https://other.example.com/v1',
    savedBaseUrl: 'https://api.example.com/v1',
    savedApiKey: 'secret-saved-key',
    model: 'gpt-4.1-mini',
  })
  assert.equal(calls.at(-1)?.url, 'https://other.example.com/v1/models')
  assert.equal(calls.at(-1)?.auth, null)
  assert.equal(changed.status, 'listed')
})

test('quote helpers sanitize, preview, and format safely', () => {
  assert.equal(buildQuotePreview('Hello\n```ts\nconst x = 1\n```\nworld'), 'Hello [代码片段] world')
  assert.equal(buildQuotePreview('', ['report.pdf', 'chart.png']), '[附件] report.pdf, chart.png')

  const clean = sanitizeMessageQuote({
    messageId: 'msg-123',
    role: 'bot',
    senderId: 'moby',
    senderName: '  Moby  ',
    preview: '第一行\n\n第二行',
  })
  assert.deepEqual(clean, {
    messageId: 'msg-123',
    role: 'bot',
    senderId: 'moby',
    senderName: 'Moby',
    preview: '第一行 第二行',
  })
  assert.equal(formatQuotedContext({ replyTo: clean }), '[引用 Moby 的消息]: "第一行 第二行"')
  assert.equal(sanitizeMessageQuote({ messageId: '', role: 'bot', senderName: 'Moby', preview: 'x' }), undefined)
  assert.equal(sanitizeMessageQuote({ messageId: 'm1', role: 'system', senderName: 'Moby', preview: 'x' }), undefined)
})

test('quoted messages persist cleanly and inject quoted context into LLM conversation entries and runtime.ask()', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'cete-quote-test-'))

  const store = new CeteStore(dir)
  const bot = store.saveBot({
    name: 'Moby',
    kind: 'bot',
    mode: 'chat',
    description: 'Helper',
    systemPrompt: 'Be concise.',
  })

  const capturedPrompts: string[] = []
  const fakeLlm = {
    listProviders: () => [{ id: 'mock', name: 'Mock' }],
    listModels: () => [{ id: 'mock-1', name: 'Mock 1', provider: 'mock', inputModalities: ['text'] }],
    resolveModelInfo: () => ({}),
    async *stream(input: { messages: Array<{ role: string; content: Array<{ type: string; text?: string }> }> }) {
      const userTexts = input.messages
        .filter(m => m.role === 'user')
        .flatMap(m => m.content.filter(b => b.type === 'text').map(b => b.text ?? ''))
      capturedPrompts.push(userTexts.join('\n---\n'))
      yield { type: 'text-delta', text: '收到引用，已按要求调整。' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const fakeCtx = {
    get: (name: string) => {
      if (name === 'llm') return fakeLlm
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'mock', model: 'mock-1' }) }
      return undefined
    },
    effect: () => {},
  }
  const runtime = new CeteRuntime(fakeCtx as never, store)
  t.after(() => {
    runtime.dispose()
    try { rmSync(dir, { recursive: true, force: true }) } catch {}
  })

  const first = await runtime.ask({ botIdOrName: bot.id, text: '先给一个初步方案' })
  const botReply = first.replies[0]!
  assert.ok(botReply?.id)

  const second = await runtime.ask({
    botIdOrName: bot.id,
    text: '把这里改成两步走',
    replyTo: {
      messageId: botReply.id,
      role: 'bot',
      senderId: bot.id,
      senderName: 'Moby',
      preview: botReply.text,
    },
  })

  // Stored message keeps raw user text clean while preserving structured replyTo.
  assert.equal(second.userMessage.text, '把这里改成两步走')
  assert.deepEqual(second.userMessage.replyTo, {
    messageId: botReply.id,
    role: 'bot',
    senderId: bot.id,
    senderName: 'Moby',
    preview: '收到引用，已按要求调整。',
  })

  // LLM turn receives the quoted context right above the user text.
  const lastPrompt = capturedPrompts.at(-1) ?? ''
  assert.match(lastPrompt, /\[引用 Moby 的消息\]: "收到引用，已按要求调整。"/)
  assert.match(lastPrompt, /把这里改成两步走/)

  // Also verify buildConversationEntries directly.
  const entries = buildConversationEntries(store, [second.userMessage as MessageRecord], {
    speaker: bot,
    isRoom: false,
    currentUserMessageId: second.userMessage.id,
  })
  assert.equal(entries.length, 1)
  assert.equal(entries[0]!.content, '[引用 Moby 的消息]: "收到引用，已按要求调整。"\n\n把这里改成两步走')
})

test('One message can quote several passages without repeats, up to a limit', () => {
  const passage = (preview: string, messageId = 'm1') => ({ messageId, role: 'bot' as const, senderName: 'Moby', preview })
  const checked = sanitizeQuotes({
    replyTo: passage('First'),
    moreQuotes: [passage('Second'), passage('First'), { messageId: 'm2' }, passage('First', 'm3')],
  })
  assert.deepEqual(quotesOf(checked).map(quote => [quote.messageId, quote.preview]), [['m1', 'First'], ['m1', 'Second'], ['m3', 'First']])
  assert.equal(formatQuotedContext(checked), '[引用 Moby 的消息]: "First"\n[引用 Moby 的消息]: "Second"\n[引用 Moby 的消息]: "First"')
  assert.deepEqual(sanitizeQuotes({ replyTo: passage('Only') }), { replyTo: passage('Only') })
  assert.deepEqual(sanitizeQuotes({ moreQuotes: 'x' }), {})
  const many = Array.from({ length: 9 }, (_, i) => passage('P' + i))
  assert.equal(quotesOf(sanitizeQuotes({ replyTo: many[0], moreQuotes: many.slice(1) })).length, MAX_QUOTES)
  const full = many.slice(0, MAX_QUOTES)
  assert.equal(addQuote(full, passage('New')), full)
})

test('A session strength reaches the model as its nearest level, and never a teammate', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'cete-effort-test-'))
  const store = new CeteStore(dir)
  const bot = store.saveBot({
    name: 'Moby', kind: 'bot', mode: 'chat', description: '', systemPrompt: '', modelConfig: { source: 'dsh', reasoningEffort: 'low' },
  })
  const used: unknown[] = []
  const llm = {
    listProviders: () => [{ id: 'mock', name: 'Mock' }],
    listModels: () => [{ id: 'mock-1', name: 'Mock 1', provider: 'mock', inputModalities: ['text'] }],
    resolveModelInfo: () => ({ reasoning: { efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }] } }),
    async *stream(input: { reasoningEffort?: string }) {
      used.push(input.reasoningEffort)
      yield { type: 'text-delta', text: 'OK' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const runtime = new CeteRuntime({
    get: (name: string) => name === 'llm' ? llm
      : name === 'agentDefaultModel' ? { currentSelection: () => ({ provider: 'mock', model: 'mock-1' }) } : undefined,
    effect: () => {},
  } as never, store)
  t.after(() => {
    runtime.dispose()
    try { rmSync(dir, { recursive: true, force: true }) } catch {}
  })
  const deep = store.createSession(bot.id, { title: 'Deep', reasoningEffort: 'high' })
  const plain = store.createSession(bot.id, { title: 'Plain' })
  const dmFrom = { id: 'other', name: 'Other', color: '#123456' }
  const ask = (sessionId: string, extra = {}) => runtime.ask({ botIdOrName: bot.id, sessionId, text: 'Hi', ...extra })
  await ask(deep.id)
  await ask(plain.id)
  await ask(deep.id, { dmFrom })
  store.setSessionEffort(bot.id, deep.id, 'ultra')
  await ask(deep.id)
  // Chosen on a model with more levels. The nearest one here is High.
  store.setSessionEffort(bot.id, deep.id, 'max')
  await ask(deep.id)
  store.setSessionEffort(bot.id, deep.id, '')
  await ask(deep.id)
  assert.deepEqual(used, ['high', 'low', 'low', 'low', 'high', 'low'])
})

test('The shown token count stays close to real tokenizer counts', () => {
  // Counts DeepSeek reported for these exact texts.
  for (const [real, text] of [
    [18, '{"id":"ord_1037","amount":"17.35","status":"paid"}'],
    [16, 'Send me a rough outline and I will tell you what to change before Friday.'],
    [15, '酒店要离海近一点，有早餐，预算每人两千五。'],
  ] as const) assert.ok(Math.abs(countTokens(text) - real) <= 6, `${countTokens(text)} for ${real}: ${text}`)
  assert.equal(countTokens(''), 0)
  assert.ok(countTokens('中'.repeat(100)) < 80)
})
