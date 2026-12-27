import assert from 'node:assert/strict'
import test from 'node:test'
import { linkSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { normalizeProviderBaseUrl, providers, validModel, type CustomProvider } from '../../../src/shared/providers.ts'
import { checkConnection, DeepSeek, parseStream, type Input } from '../src/deepseek.ts'
import { workspaceTools, checkedPath, guardProfile } from '../src/files.ts'
import { localAgents, permissions } from '../src/agent.ts'

function stream(...frames: object[]) {
  const body = ': keepalive\r\n' + frames.map(frame => 'data: ' + JSON.stringify(frame) + '\r\n\r\n').join('') + 'data: [DONE]'
  return new ReadableStream({ start(controller) {
    for (const byte of new TextEncoder().encode(body)) controller.enqueue(new Uint8Array([byte]))
    controller.close()
  } })
}
const choice = (delta: object, finish_reason?: string) => ({ choices: [{ delta, finish_reason }] })
const model = 'deepseek-flash'
const llm = new DeepSeek(() => ({ model, reasoningEffort: 'off', maxToolSteps: 3 }), () => 'test-only')
const request: Input = { messages: [], model }

test('DeepSeek assembles fragmented SSE, Unicode, indexed tool calls and usage', async t => {
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(url, 'https://api.deepseek.com/chat/completions')
    assert.equal(options.redirect, 'error')
    assert.equal(JSON.parse(String(options.body)).reasoning_effort, 'max')
    return new Response(stream(
      choice({ reasoning_content: '分析' }),
      choice({ content: '鲸鱼 🐋' }),
      choice({ tool_calls: [{ index: 0, id: 'a', function: { name: 'list', arguments: '{"path":' } }] }),
      choice({ tool_calls: [{ index: 0, function: { arguments: '"."}' } }] }, 'tool_calls'),
      { usage: { prompt_tokens: 20, completion_tokens: 4, prompt_cache_hit_tokens: 6 } },
    ))
  })
  const chunks = await Array.fromAsync(llm.stream({ ...request, reasoningEffort: 'max' }))
  assert.deepEqual(chunks.map(c => c.type), ['reasoning-delta', 'text-delta', 'usage', 'block-end', 'finish'])
  assert.equal(chunks[1].text, '鲸鱼 🐋')
  assert.deepEqual(chunks[2].usage, { inputTokens: 14, cacheReadTokens: 6, outputTokens: 4 })
  assert.equal(chunks[3].block.arguments, '{"path":"."}')
})

test('desktop reasoning levels follow the model and send the chosen wire value', async t => {
  let payload: Record<string, unknown> = {}
  t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
    payload = JSON.parse(String(options.body))
    return new Response(stream(choice({ content: 'ok' }, 'stop')))
  })
  for (const [provider, model, levels] of [
    ['deepseek-official', 'deepseek-flash', ['off', 'low', 'high', 'max']],
    ['deepseek-official', 'deepseek-v4-pro', ['off', 'low', 'high', 'max']],
    ['openai', 'gpt-5.4', ['off', 'low', 'medium', 'high', 'xhigh']],
    ['openai', 'gpt-5.2', ['off', 'low', 'medium', 'high', 'xhigh']],
  ] as const) {
    const client = new DeepSeek(() => ({ model, provider, reasoningEffort: 'off', maxToolSteps: 3 }), () => 'test-only')
    assert.deepEqual(client.resolveModelInfo().reasoning?.efforts.map(opt => opt.id), levels)
    for (const reasoningEffort of levels) {
      await Array.fromAsync(client.stream({ model, messages: [], reasoningEffort }))
      const deepSeek = provider === 'deepseek-official'
      assert.deepEqual(payload.thinking, deepSeek ? { type: reasoningEffort === 'off' ? 'disabled' : 'enabled' } : undefined)
      assert.equal(payload.reasoning_effort, reasoningEffort !== 'off' ? reasoningEffort : deepSeek ? undefined : 'none')
    }
  }
})

test('compatible providers use fixed origins and reject stale routes before sending', async t => {
  const endpoints = {
    moonshot: 'https://api.moonshot.cn/v1', openrouter: 'https://openrouter.ai/api/v1',
    qwen: 'https://dashscope.aliyuncs.com/compatible-mode/v1', zhipu: 'https://open.bigmodel.cn/api/paas/v4',
    siliconflow: 'https://api.siliconflow.cn/v1', openai: 'https://api.openai.com/v1',
    gemini: 'https://generativelanguage.googleapis.com/v1beta/openai', groq: 'https://api.groq.com/openai/v1',
  }
  const mock = t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    const payload = JSON.parse(String(options.body))
    assert.equal(url, endpoints[payload.model as keyof typeof endpoints] + '/chat/completions')
    assert.equal(options.redirect, 'error')
    const modern = ['openai', 'groq'].includes(payload.model)
    assert.equal(payload.max_tokens, modern ? undefined : 128)
    assert.equal(payload.max_completion_tokens, modern ? 128 : undefined)
    assert.equal(payload.thinking, undefined)
    assert.equal(payload.reasoning_effort, undefined)
    assert.equal(new Headers(options.headers).get('Authorization'), 'Bearer test-' + payload.model)
    return new Response(stream(choice({ content: 'ok' }, 'stop')))
  })
  for (const id of Object.keys(endpoints) as (keyof typeof endpoints)[]) {
    assert.ok(validModel(id, providers[id].model))
    const client = new DeepSeek(() => ({ provider: id, model: id, reasoningEffort: 'max', maxToolSteps: 3 }), () => 'test-' + id)
    assert.equal(client.listProviders()[0]?.id, id)
    assert.equal(client.listModels()[0]?.id, id)
    await assert.rejects(Array.fromAsync(client.stream({ messages: [], provider: 'deepseek-official', model: id })))
    await assert.rejects(Array.fromAsync(client.stream({ messages: [], provider: id, model: '../invalid' })))
    await Array.fromAsync(client.stream({ messages: [], provider: id, model: id, maxTokens: 128 }))
  }
  assert.equal(mock.mock.callCount(), Object.keys(endpoints).length)
})

test('connection test lists distinct valid IDs without generating text or passing through response data', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(url, 'https://api.openai.com/v1/models')
    assert.equal(options.redirect, 'error')
    assert.equal(options.body, undefined)
    assert.equal(new Headers(options.headers).get('Authorization'), 'Bearer test-only')
    return Response.json({ data: ['gpt-4.1-mini', '../invalid', 'gpt-4.1-mini', '', 'test-only', 'other'].map(id => ({ id })) })
  })
  await assert.rejects(checkConnection('', 'unused', 'openai'))
  assert.equal(mock.mock.callCount(), 0)
  assert.deepEqual(await checkConnection('test-only', 'gpt-4.1-mini', 'openai'),
    { status: 'listed', models: ['gpt-4.1-mini', 'other'] })
  assert.equal((await checkConnection('test-only', 'unlisted', 'openai')).status, 'unlisted')
  mock.mock.mockImplementation(async () => new Response('', { status: 405 }))
  assert.equal((await checkConnection('test-only', 'other', 'openai')).status, 'unsupported')
  mock.mock.mockImplementation(async () => new Response('', { status: 401 }))
  await assert.rejects(checkConnection('test-only', 'other', 'openai'), { message: /无效/, cause: 'rejected' })
})

test('provider boundary, broken streams and API errors fail closed', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(stream(choice({ content: 'partial' }))))
  await assert.rejects(Array.fromAsync(llm.stream({ ...request, provider: 'other' })))
  await assert.rejects(Array.fromAsync(llm.stream({ ...request, model: 'unsupported' })))
  assert.equal(fetch.mock.callCount(), 0)
  await assert.rejects(Array.fromAsync(llm.stream(request)), /中断/)
  await assert.rejects(Array.fromAsync(parseStream(stream({ error: 'sensitive' }))), /流式错误/)
  fetch.mock.mockImplementation(async () => new Response('sensitive', { status: 401 }))
  await assert.rejects(Array.fromAsync(llm.stream(request)), /无效/)
})

function workspace(t: test.TestContext) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'cete-workspace-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

test('file tools require per-write consent and reject path escapes, hardlinks and stale edits', async t => {
  const root = workspace(t)
  for (const name of ['../outside', '.git/config', '.env.local', 'file:stream', 'secret.key']) {
    assert.throws(() => checkedPath(root, name))
  }
  let allow = false
  let before = () => {}
  let prompts = 0
  const tools = workspaceTools(root, async () => { prompts++; before(); return allow }, () => true)
  const file_path = 'note.md'
  const path = join(root, file_path)
  const run = (name: string, args: object, signal = new AbortController().signal) =>
    tools.find(tool => tool.name === name)!.execute({ file_path, ...args }, { signal, name, agent: { id: 'a' }, arguments: {}, callId: 'b' })
  await assert.rejects(run('write', { content: 'first' }), /批准/)
  allow = true
  await run('write', { content: 'first' })
  await run('edit', { old_string: 'first', new_string: 'second' })
  assert.equal(readFileSync(path, 'utf8'), 'second')
  await assert.rejects(run('write', { content: 'cancelled' }, AbortSignal.abort()))
  before = () => writeFileSync(path, 'external')
  await assert.rejects(run('write', { content: 'stale' }), /变动/)
  assert.equal(readFileSync(path, 'utf8'), 'external')
  linkSync(path, join(root, 'hardlink'))
  assert.throws(() => checkedPath(root, 'hardlink'))
  assert.equal(prompts, 4)
  const profile = join(root, 'profile')
  const leaf = join(profile, 'data', 'workspaces', 'bots', 'moby')
  assert.throws(() => guardProfile(join(profile, 'settings.json'), root, profile))
  assert.throws(() => guardProfile(leaf, root, profile))
  assert.equal(guardProfile(leaf, leaf, profile), leaf)
})

test('local agent never executes a denied or read-only tool, even if requested by name', async t => {
  const root = workspace(t)
  let step = 0
  const modelClient = { async *stream(input: Input) {
    assert.deepEqual(input.tools?.map(t => t.name).sort(), ['grep', 'list'])
    if (!step++) {
      for (const name of ['write', 'read']) yield { type: 'block-end', block: { name, id: name, type: 'tool-call', arguments: '{}' } }
    } else {
      assert.equal(input.messages.filter(m => m.role === 'tool').length, 2)
      yield { type: 'text-delta', text: 'OK' }
    }
  } }
  const service = localAgents(modelClient as unknown as DeepSeek, async () => assert.fail('must not prompt'), () => 3)
  const { agent, dispose } = await service.create({
    sessionId: 'sample', meta: { cwd: root }, agentOptions: { model }, signal: new AbortController().signal,
    async setup(ctx: any) { ctx.get('tools').restrict({ deny: ['read'] }) },
  })
  permissions.set(agent.session, 'read-only')
  await agent.whenIdle()
  assert.equal(step, 2)
  agent.cancel()
  await assert.rejects(agent.whenIdle(), { name: 'AbortError' })
  dispose()
})

test('custom providers normalize URLs, support optional keys, and never override built-in origins', async t => {
  assert.equal(normalizeProviderBaseUrl('https://api.example.com/v1/chat/completions/'), 'https://api.example.com/v1')
  assert.equal(normalizeProviderBaseUrl('http://localhost:11434/v1/models'), 'http://localhost:11434/v1')
  assert.equal(normalizeProviderBaseUrl('https://user:pass@api.example.com/v1'), undefined)
  assert.equal(normalizeProviderBaseUrl('https://api.example.com/v1#frag'), undefined)
  assert.equal(normalizeProviderBaseUrl('https://api.example.com/v1?x=1'), undefined)
  assert.equal(normalizeProviderBaseUrl('file:///etc/passwd'), undefined)

  const custom: CustomProvider = {
    id: 'custom:ollama',
    name: 'Local Ollama',
    baseUrl: 'http://localhost:11434/v1',
    model: 'qwen2.5:14b',
  }
  const seenUrls: string[] = []
  const seenAuth: Array<string | null> = []
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    seenUrls.push(url)
    seenAuth.push(new Headers(options.headers).get('Authorization'))
    assert.equal(options.redirect, 'error')
    if (url.endsWith('/models')) {
      return Response.json({ data: [{ id: 'qwen2.5:14b' }, { id: 'llama3.3:70b' }, { id: '../bad' }] })
    }
    return new Response(stream(choice({ content: 'hello from custom' }, 'stop')))
  })

  // Built-in provider ignores customUrl and keeps fixed origin.
  const builtInCheck = await checkConnection('sk-built-in-key', 'gpt-4.1-mini', 'openai', 'https://evil.example/v1')
  assert.equal(seenUrls.at(-1), 'https://api.openai.com/v1/models')
  assert.equal(builtInCheck.status, 'unlisted')

  // Custom local provider works with empty API key (no Authorization header).
  const localCheck = await checkConnection('', 'qwen2.5:14b', custom.id, custom.baseUrl)
  assert.equal(seenUrls.at(-1), 'http://localhost:11434/v1/models')
  assert.equal(seenAuth.at(-1), null)
  assert.deepEqual(localCheck, { status: 'listed', models: ['llama3.3:70b', 'qwen2.5:14b'] })

  const client = new DeepSeek(
    () => ({
      provider: custom.id,
      model: custom.model,
      reasoningEffort: 'off',
      maxToolSteps: 3,
      customProviders: [custom],
      providerModels: { [custom.id]: ['qwen2.5:14b', 'llama3.3:70b'] },
    }),
    () => '',
  )
  assert.deepEqual(client.listProviders(), [{ id: 'custom:ollama', name: 'Local Ollama' }])
  assert.deepEqual(client.listModels().map(m => m.id), ['qwen2.5:14b', 'llama3.3:70b'])

  const chunks = await Array.fromAsync(client.stream({ messages: [], provider: custom.id, model: 'llama3.3:70b' }))
  assert.equal(seenUrls.at(-1), 'http://localhost:11434/v1/chat/completions')
  assert.equal(seenAuth.at(-1), null)
  assert.equal(chunks.find(c => c.type === 'text-delta')?.text, 'hello from custom')
  await assert.rejects(Array.fromAsync(client.stream({ messages: [], provider: custom.id, model: 'not-cached' })), /未知的模型/)
})
