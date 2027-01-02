import { claudeWindow } from '@cete/contracts/reasoning.ts'
import { rgPath } from '@vscode/ripgrep'
import assert from 'node:assert/strict'
import test from 'node:test'
import { linkSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { isChatModel, normalizeProviderBaseUrl, providers, suggestedModels, validModel, type CustomProvider } from '@cete/contracts/providers.ts'
import { checkConnection, ModelClient, parseStream, type Input } from '../src/runtime/providers.ts'
import manifest from '../package.json' with { type: 'json' }
import { workspaceTools, checkedPath, guardProfile } from '../src/runtime/files.ts'
import { localAgents } from '../src/runtime/agent.ts'

function stream(...frames: object[]) {
  const body = ': keepalive\r\n' + frames.map(frame => 'data: ' + JSON.stringify(frame) + '\r\n\r\n').join('') + 'data: [DONE]'
  return new ReadableStream({ start(controller) {
    for (const byte of new TextEncoder().encode(body)) controller.enqueue(new Uint8Array([byte]))
    controller.close()
  } })
}
const choice = (delta: object, finish_reason?: string) => ({ choices: [{ delta, finish_reason }] })
const model = 'deepseek-flash'
const llm = new ModelClient(() => ({ model, reasoningEffort: 'off', maxToolSteps: 3 }), () => 'test-only')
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
    ['minimax', 'MiniMax-M4', ['low', 'medium', 'high', 'xhigh', 'max']],
  ] as const) {
    const client = new ModelClient(() => ({ model, provider, reasoningEffort: 'off', maxToolSteps: 3 }), () => 'test-only')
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
    minimax: 'https://api.minimax.cn/v1', siliconflow: 'https://api.siliconflow.cn/v1', openai: 'https://api.openai.com/v1',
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
    assert.equal(new Headers(options.headers).get('User-Agent'), 'cete/' + manifest.version)
    return new Response(stream(choice({ content: 'ok' }, 'stop')))
  })
  for (const id of Object.keys(endpoints) as (keyof typeof endpoints)[]) {
    assert.ok(validModel(id, providers[id].model))
    const client = new ModelClient(() => ({ provider: id, model: id, reasoningEffort: 'max', maxToolSteps: 3 }), () => 'test-' + id)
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
    assert.equal(new Headers(options.headers).get('User-Agent'), 'cete/' + manifest.version)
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
  await assert.rejects(checkConnection('test-only', 'other', 'openai'), { message: /API key is invalid/, cause: 'rejected' })
})

test('provider boundary, broken streams and API errors fail closed', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(stream(choice({ content: 'partial' }))))
  await assert.rejects(Array.fromAsync(llm.stream({ ...request, provider: 'other' })))
  await assert.rejects(Array.fromAsync(llm.stream({ ...request, model: 'unsupported' })))
  assert.equal(fetch.mock.callCount(), 0)
  await assert.rejects(Array.fromAsync(llm.stream(request)), /network connection dropped/)
  await assert.rejects(Array.fromAsync(parseStream(stream({ error: 'sensitive' }))), /returned a streaming error/)
  fetch.mock.mockImplementation(async () => new Response('sensitive', { status: 401 }))
  await assert.rejects(Array.fromAsync(llm.stream(request)), /API key is invalid/)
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
  await assert.rejects(run('write', { content: 'first' }), /did not approve this change/)
  allow = true
  await run('write', { content: 'first' })
  await run('edit', { old_string: 'first', new_string: 'second' })
  assert.equal(readFileSync(path, 'utf8'), 'second')
  await assert.rejects(run('write', { content: 'cancelled' }, AbortSignal.abort()))
  before = () => writeFileSync(path, 'external')
  await assert.rejects(run('write', { content: 'stale' }), /file changed/)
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
    assert.deepEqual(input.tools?.map(t => t.name).sort(), ['glob', 'list', 'subagent', 'todo_write'], 'grep and git_diff show file contents, so they need read')
    if (!step++) {
      for (const name of ['write', 'read']) yield { type: 'block-end', block: { name, id: name, type: 'tool-call', arguments: '{}' } }
    } else {
      assert.equal(input.messages.filter(m => m.role === 'tool').length, 2)
      yield { type: 'text-delta', text: 'OK' }
    }
  } }
  const service = localAgents(modelClient as unknown as ModelClient, async () => assert.fail('must not prompt'), () => 3, { ripgrep: rgPath })
  const { agent, dispose } = await service.create({
    sessionId: 'sample', meta: { cwd: root }, agentOptions: { model }, signal: new AbortController().signal,
    async setup(ctx: any) { ctx.get('tools').restrict({ deny: ['read'] }) },
  })
  agent.session.policy = 'read-only'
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
  const builtInCheck = await checkConnection('sk-built-in-key', 'gpt-4.1-mini', 'openai', 'https://evil.example/v1', 'anthropic')
  assert.equal(seenUrls.at(-1), 'https://api.openai.com/v1/models')
  assert.equal(seenAuth.at(-1), 'Bearer sk-built-in-key')
  assert.equal(builtInCheck.status, 'unlisted')

  // Custom local provider works with empty API key (no Authorization header).
  const localCheck = await checkConnection('', 'qwen2.5:14b', custom.id, custom.baseUrl)
  assert.equal(seenUrls.at(-1), 'http://localhost:11434/v1/models')
  assert.equal(seenAuth.at(-1), null)
  assert.deepEqual(localCheck, { status: 'listed', models: ['llama3.3:70b', 'qwen2.5:14b'] })

  const client = new ModelClient(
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
  await assert.rejects(Array.fromAsync(client.stream({ messages: [], provider: custom.id, model: 'not-cached' })), /Unknown model/)
})

test('agents use models of several connected providers at once', async t => {
  const seen: { url: string; auth: string | null; model: string }[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    seen.push({ url, auth: new Headers(options.headers).get('Authorization'), model: JSON.parse(String(options.body)).model })
    return new Response(stream(choice({ content: 'ok' }, 'stop')))
  })
  const keys: Record<string, string> = { 'deepseek-official': 'key-a', moonshot: 'key-b' }
  const client = new ModelClient(() => ({
    provider: 'deepseek-official', model, reasoningEffort: 'high', maxToolSteps: 3,
    enabledModels: { moonshot: ['kimi-k3.1-pro'], openai: ['gpt-5.4'] },
    providerModels: { moonshot: ['kimi-k3.1-pro', 'kimi-unticked'] },
  }), id => keys[id] ?? '')
  assert.deepEqual(client.listProviders().map(p => p.id), ['deepseek-official', 'moonshot'])
  assert.deepEqual(client.listModels('moonshot').map(m => m.id), ['kimi-k3.1-pro'])
  assert.deepEqual(client.listModels('unknown'), [])
  assert.equal(client.resolveModelInfo('deepseek-official', model).reasoning?.defaultEffort, 'high')
  assert.deepEqual(client.resolveModelInfo('moonshot', 'kimi-k3.1-pro'), {})
  // The size of a model is known even when its strength cannot be changed.
  assert.deepEqual(client.resolveModelInfo('minimax', 'MiniMax-M3'), { context: { contextWindow: 1_000_000 } })
  // The strength chosen for the default provider does not leak to another one.
  assert.equal(client.resolveModelInfo('openai', 'gpt-5.4').reasoning?.defaultEffort, 'off')
  await Array.fromAsync(client.stream({ messages: [], provider: 'moonshot', model: 'kimi-k3.1-pro' }))
  await Array.fromAsync(client.stream({ messages: [], model }))
  // A model that was unticked later keeps working for the agent that uses it.
  await Array.fromAsync(client.stream({ messages: [], provider: 'moonshot', model: 'kimi-unticked' }))
  assert.deepEqual(seen, [
    { url: 'https://api.moonshot.cn/v1/chat/completions', auth: 'Bearer key-b', model: 'kimi-k3.1-pro' },
    { url: 'https://api.deepseek.com/chat/completions', auth: 'Bearer key-a', model },
    { url: 'https://api.moonshot.cn/v1/chat/completions', auth: 'Bearer key-b', model: 'kimi-unticked' },
  ])
  await assert.rejects(Array.fromAsync(client.stream({ messages: [], provider: 'openai', model: 'gpt-5.4' })), /Add an API key for OpenAI/)
  await assert.rejects(Array.fromAsync(client.stream({ messages: [], provider: 'custom:gone', model: 'x' })), /provider was removed/)
  assert.equal(seen.length, 3)
})

test('Anthropic requests keep signed thinking only while the conversation before it is unchanged', async t => {
  const bodies: Record<string, any>[] = []
  const events = [
    { type: 'message_start', message: { usage: { input_tokens: 12, cache_read_input_tokens: 5, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: '想一下' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'signed' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: '先看文件' } },
    { type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 'call-1', name: 'list', input: {} } },
    { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '{"path":' } },
    { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '"."}' } },
    { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 9 } },
    { type: 'message_stop' },
  ]
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(url, 'https://api.anthropic.com/v1/messages')
    const headers = new Headers(options.headers)
    assert.equal(headers.get('x-api-key'), 'test-anthropic-key')
    assert.equal(headers.get('User-Agent'), 'cete/' + manifest.version)
    assert.equal(headers.get('Authorization'), null)
    assert.ok(headers.get('anthropic-version'))
    bodies.push(JSON.parse(String(options.body)))
    return new Response(stream(...events))
  })
  const name = 'claude-opus-5-6'
  const client = new ModelClient(() => ({ provider: 'anthropic', model: name, reasoningEffort: 'off', maxToolSteps: 3 }), () => 'test-anthropic-key')
  const tools = [{ name: 'list', description: 'List', parameters: { type: 'object' } }]
  const user = { role: 'user' as const, content: [
    { type: 'text' as const, text: '看图' }, { type: 'image' as const, attachment: { url: 'data:image/png;base64,QUJD' } }] }
  const chunks = await Array.fromAsync(client.stream({ model: name, system: 'S', tools, messages: [user], temperature: 0 }))
  assert.deepEqual(chunks.map(c => c.type), ['reasoning-delta', 'text-delta', 'usage', 'block-end', 'finish'])
  assert.deepEqual(chunks.find(c => c.type === 'usage')!.usage, { inputTokens: 12, cacheReadTokens: 5, outputTokens: 9 })
  const call = chunks.find(c => c.type === 'block-end')!.block
  assert.equal(call.arguments, '{"path":"."}')
  assert.equal(bodies[0]!.temperature, undefined)
  assert.equal(bodies[0]!.system, 'S')
  assert.deepEqual(bodies[0]!.output_config, { effort: 'medium' })
  assert.deepEqual(bodies[0]!.messages[0].content[1], { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'QUJD' } })

  const history = [user, { role: 'assistant' as const, content: [{ type: 'reasoning' as const, text: '想一下' }, { type: 'text' as const, text: '先看文件' }, call] },
    { role: 'tool' as const, toolCallId: call.id, isError: true, content: [{ type: 'text' as const, text: 'failed' }] },
    { role: 'user' as const, content: [{ type: 'text' as const, text: '继续' }] }]
  await Array.fromAsync(client.stream({ model: name, system: 'S', tools, messages: history }))
  const [, answer, reply] = bodies[1]!.messages
  assert.deepEqual(answer.content.map((b: { type: string }) => b.type), ['thinking', 'text', 'tool_use'])
  assert.deepEqual(answer.content[0], { type: 'thinking', thinking: '想一下', signature: 'signed' })
  assert.deepEqual(reply.content.map((b: { type: string }) => b.type), ['tool_result', 'text'])
  assert.equal(reply.content[0].is_error, true)

  // Another system prompt, or no tools left, breaks the signature. The history still has its tool definitions.
  await Array.fromAsync(client.stream({ model: name, system: 'changed', tools, messages: history }))
  await Array.fromAsync(client.stream({ model: name, system: 'S', tools: [], messages: history }))
  for (const body of bodies.slice(2)) assert.ok(body.messages[1].content.every((b: { type: string }) => b.type !== 'thinking'))
  assert.deepEqual(bodies[3]!.tool_choice, { type: 'none' })
  assert.equal(bodies[3]!.tools[0].name, 'list')

  events.splice(1, events.length, { type: 'message_delta', delta: { stop_reason: 'refusal' } } as never)
  await assert.rejects(Array.fromAsync(client.stream({ model: name, messages: [user] })), /model refused/)
})

test('custom Anthropic endpoints accept addresses with and without a version', async t => {
  const urls: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    urls.push(url)
    return Response.json({ data: [{ id: 'claude-x' }] })
  })
  assert.equal(normalizeProviderBaseUrl('https://gateway.example/v1/messages'), 'https://gateway.example/v1')
  await checkConnection('k', 'claude-x', 'custom:a', 'https://gateway.example/anthropic', 'anthropic')
  await checkConnection('k', 'claude-x', 'custom:a', 'https://gateway.example/v1', 'anthropic')
  assert.deepEqual(urls, ['https://gateway.example/anthropic/v1/models?limit=1000', 'https://gateway.example/v1/models?limit=1000'])
})

test('a saved Anthropic gateway uses the same endpoint and credentials for model discovery and replies', async t => {
  const provider: CustomProvider = {
    id: 'custom:gateway', name: 'Gateway', baseUrl: 'https://gateway.example/anthropic/',
    model: providers.anthropic.model, protocol: 'anthropic',
  }
  const urls: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    urls.push(url)
    const headers = new Headers(options.headers)
    assert.equal(headers.get('x-api-key'), 'gateway-key')
    assert.equal(headers.get('Authorization'), 'Bearer gateway-key')
    assert.ok(headers.get('anthropic-version'))
    assert.equal(options.redirect, 'error')
    if (options.method !== 'POST') return Response.json({ data: [{ id: provider.model }] })
    const body = JSON.parse(String(options.body))
    assert.equal(body.thinking, undefined)
    assert.equal(body.output_config, undefined)
    assert.equal(body.max_tokens, 120)
    return new Response(stream({ type: 'message_delta', delta: { stop_reason: 'end_turn' } }))
  })

  const settings = () => ({
    provider: provider.id, model: provider.model, customProviders: [provider], reasoningEffort: 'high' as const, maxToolSteps: 3,
  })
  const client = new ModelClient(settings, () => 'gateway-key')
  assert.equal((await checkConnection('gateway-key', provider.model, provider.id, provider.baseUrl, provider.protocol)).status, 'listed')
  assert.deepEqual(client.resolveModelInfo(), {})
  await Array.fromAsync(client.stream({ messages: [], reasoningEffort: 'max', maxTokens: 120 }))
  assert.deepEqual(urls, ['https://gateway.example/anthropic/v1/models?limit=1000', 'https://gateway.example/anthropic/v1/messages'])
})

test('official model image admission follows the model catalog', async t => {
  let requests = 0
  t.mock.method(globalThis, 'fetch', async () => {
    requests += 1
    return new Response(stream(choice({ content: 'received' }, 'stop')))
  })
  const client = new ModelClient(() => ({ model, reasoningEffort: 'off', maxToolSteps: 3 }), () => 'official-key')
  const messages: Input['messages'] = [{ role: 'user', content: [{ type: 'image', attachment: { url: 'data:image/png;base64,QUJD' } }] }]
  for (const offer of client.listModels()) {
    const reply = Array.fromAsync(client.stream({ model: offer.id, messages }))
    if (offer.inputModalities?.includes('image')) await reply
    else await assert.rejects(reply, /Choose DeepSeek Flash for messages with images/)
  }
  assert.equal(requests, 1)
})

test('model lists tick what can chat', () => {
  assert.deepEqual(suggestedModels(['qwen-plus', 'text-embedding-v4', 'bge-reranker', 'whisper-1', 'gpt-image-1']), ['qwen-plus'])
  const many = Array.from({ length: 30 }, (_, i) => 'model-' + i)
  assert.deepEqual(suggestedModels(many, 'model-7'), ['model-7'])
  assert.deepEqual(suggestedModels(many, 'missing'), ['model-0'])
  assert.ok(['glm-5.3-flash', 'kimi-k3.1-pro', 'gemini-helium', 'openai/gpt-oss-20b', 'Qwen/Qwen3-32B'].every(isChatModel))
})

test('Claude context sizes follow the model', () => {
  for (const id of ['claude-opus-5-6', 'claude-haiku-5-5', 'claude-sonnet-4-6']) assert.equal(claudeWindow(id), 1_000_000, id)
  for (const id of ['claude-haiku-4-5', 'claude-sonnet-4-5-20250929']) assert.equal(claudeWindow(id), 200_000, id)
})
