import { afterTest, testTempDir, trackDisposable } from './fixtures/cleanup.ts'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

import {
  CeteError,
  CeteRuntime,
  CeteStore,
  Config,
  createCeteFetchRoutes,
  extractExplicitRoomMentions,
  normalizeAndValidateCwd,
  registerCeteTools,
  resolveRoomMentionedMembers,
} from '../packages/dsh-plugin/lib/index.js'

const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../packages/dsh-plugin')

test('the plugin ships its own public API without private workspace imports', async () => {
  const plugin = await import('../packages/dsh-plugin/lib/index.js')
  const shared = await import('../packages/contracts/src/types.ts')
  for (const name of Object.keys(shared)) {
    assert.ok(Object.hasOwn(plugin, name), `Missing runtime export ${name}`)
    assert.equal(typeof plugin[name], typeof shared[name], name)
  }
  const root = resolve(PLUGIN_ROOT, '../..')
  assert.equal(existsSync(join(root, 'src')), false)
  assert.equal(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).private, true)
  const pkg = JSON.parse(readFileSync(join(PLUGIN_ROOT, 'package.json'), 'utf8'))
  for (const file of pkg.files.filter(name => name.startsWith('lib/'))) {
    const source = readFileSync(join(PLUGIN_ROOT, file), 'utf8')
    assert.doesNotMatch(source, /(?:from\s*|(?:import|require)\s*\(?\s*)['"]@cete\//, file)
  }
  const declarations = readFileSync(join(PLUGIN_ROOT, pkg.types), 'utf8')
  assert.match(declarations, /\bAcceptancePolicy\b/)
  assert.doesNotMatch(declarations, /['"]\.\.\//)
})

function createMockCtx(overrides = {}) {
  const registeredTools = []
  const services = {
    llm: overrides.llm ?? {
      listProviders: () => [{ id: 'mock-provider', name: 'Mock Provider' }],
      listModels: async () => [{ provider: 'mock-provider', id: 'mock-1', name: 'Mock Model 1', inputModalities: ['text'] }],
      async *stream(opts) {
        if (opts.signal?.aborted) {
          yield { type: 'finish', reason: { kind: 'aborted', failure: { message: 'aborted', code: 'ABORTED' } } }
          return
        }
        const lastMsg = opts.messages.at(-1)
        const lastText = Array.isArray(lastMsg?.content)
          ? lastMsg.content.filter(b => b.type === 'text').map(b => b.text).join('')
          : ''
        yield { type: 'reasoning-delta', index: 0, text: 'thinking step' }
        yield { type: 'text-delta', index: 1, text: `Echo(${opts.model}): ${lastText}` }
        yield { type: 'usage', usage: { inputTokens: 12, outputTokens: 8 } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
    agentDefaultModel: overrides.agentDefaultModel ?? {
      currentSelection: () => ({ provider: 'mock-provider', model: 'mock-1' }),
    },
    agents: overrides.agents,
    permissionPresets: overrides.permissionPresets,
    jobs: overrides.jobs,
  }

  return {
    tools: {
      register(tool) {
        registeredTools.push(tool)
        return () => {}
      },
    },
    get(key) {
      return services[key]
    },
    effect() {},
    registeredTools,
  }
}

function permissionFixture(t) {
  const dir = testTempDir(t, 'cete-permissions-')
  const store = new CeteStore(dir, { seedDefaults: false })
  const started = []
  const disposed = []
  const presets = {
    names: ['read-only', 'workspace-write', 'danger-full-access', 'custom'],
    resolve(name) {
      return { sandbox: name === 'auto' ? 'danger-full-access' : name, approval: name === 'danger-full-access' ? 'never' : 'ask' }
    },
    set(session, name) { session.permission = name },
    current(session) { return session.permission },
  }
  const ctx = createMockCtx({
    permissionPresets: presets,
    agents: {
      async create(opts) {
        const session = { id: opts.sessionId, permission: 'host-default' }
        return {
          agent: {
            session, ctx: {},
            followup() { started.push({ ...session }) },
            async whenIdle() {},
          },
          dispose() { disposed.push(session.id) },
        }
      },
    },
  })
  const runtime = trackDisposable(t, new CeteRuntime(ctx, store, { backgroundModelMode: 'off' }))
  const saveRoute = createCeteFetchRoutes(runtime).find(route => route.path === '/api/cete/bots-save')
  const save = body => saveRoute.fetch(new Request('http://localhost/api/cete/bots-save', {
    method: 'POST', body: JSON.stringify(body),
  }))
  return { store, runtime, presets, started, disposed, save, dir }
}

test('Agent permissions are host-advertised, persisted, scoped to each new session and resettable', async t => {
  const { store, runtime, presets, started, save, dir } = permissionFixture(t)
  assert.deepEqual((await runtime.getStatus()).permissionPresets, ['read-only', 'workspace-write', 'danger-full-access'])
  const input = { name: 'Reader', mode: 'agent', permissionPreset: 'read-only' }
  const saved = await save(input)
  assert.equal(saved.status, 200)
  const { bot } = await saved.json()
  assert.equal(bot.permissionPreset, 'read-only')
  store.saveBot({ id: bot.id, name: bot.name, description: 'updated' })
  assert.equal(new CeteStore(dir, { seedDefaults: false }).requireBot(bot.id).permissionPreset, 'read-only')
  const writer = store.saveBot({ name: 'Writer', mode: 'agent', permissionPreset: 'workspace-write' })
  const room = store.saveBot({ name: 'Room', kind: 'room', memberIds: [bot.id, writer.id], roomMode: 'once' })
  await runtime.ask({ botIdOrName: room.id, text: 'Use your own settings' })
  assert.deepEqual(started.map(s => s.permission), ['read-only', 'workspace-write'])
  assert.notEqual(started[0].id, started[1].id)
  presets.names.push('auto')
  assert.ok((await runtime.getStatus()).permissionPresets.includes('auto'))
  for (const permissionPreset of ['danger-full-access', 'auto', null]) {
    const result = await save({ ...input, id: bot.id, permissionPreset })
    assert.equal(result.status, 200)
    await runtime.ask({ botIdOrName: bot.id, text: 'Check' })
    assert.equal(started.at(-1).permission, permissionPreset ?? 'host-default')
  }
  assert.equal(store.requireBot(bot.id).permissionPreset, undefined)
  assert.equal(store.requireBot(writer.id).permissionPreset, 'workspace-write')
})

test('Unavailable or unconfirmed permissions prevent execution without falling back to broader access', async t => {
  const { store, runtime, presets, started, disposed, save } = permissionFixture(t)
  const input = { name: 'Review', mode: 'agent', permissionPreset: 'auto' }
  assert.equal((await save(input)).status, 400)
  assert.equal((await save({ ...input, permissionPreset: 'custom' })).status, 400)
  assert.equal((await save({ ...input, mode: 'chat', permissionPreset: 'read-only' })).status, 400)
  assert.equal((await save({ ...input, kind: 'room', permissionPreset: 'workspace-write' })).status, 400)
  presets.names.push('auto')
  assert.equal((await save(input)).status, 200)
  presets.names.pop()
  const bot = store.requireBot('Review')
  const ask = () => runtime.ask({ botIdOrName: bot.id, text: 'Check' })
  await assert.rejects(ask, { code: 'CETE_AGENT_UNAVAILABLE' })
  presets.names.push('auto')
  presets.set = () => {}
  await assert.rejects(ask, { code: 'CETE_AGENT_UNAVAILABLE' })
  assert.equal(started.length, 0)
  presets.set = () => { throw new Error('service failed') }
  await assert.rejects(ask, /智能体的执行权限/)
  assert.equal(disposed.length, 3)
  presets.resolve = () => ({ sandbox: 'danger-full-access', approval: 'never' })
  assert.deepEqual(runtime.getPermissionPresets(), ['danger-full-access'])
})

test('package manifest & cordis.patch.yml match DSH bundle/client contract', () => {
  const pkg = JSON.parse(readFileSync(join(PLUGIN_ROOT, 'package.json'), 'utf8'))
  assert.equal(pkg.name, 'dsh-cete')
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh?.client?.platform, 'web')
  assert.equal(pkg.exports?.['./client'], './lib/client.js')
  assert.ok(pkg.engines?.dsh, 'engines.dsh must be declared for dsh plugin add')
  const patch = readFileSync(join(PLUGIN_ROOT, 'cordis.patch.yml'), 'utf8')
  assert.match(patch, /id:\s*cete/)
  assert.match(patch, /name:\s*dsh-cete/)
  assert.ok(Config, 'Schemastery Config schema must be exported')
})

test('CeteStore starts with the butler, redacts secrets, and manages history & attachments', t => {
  const dir = testTempDir(t, 'dsh-cete-test-')
  const store = new CeteStore(dir)
  const initial = store.listPublicBots()
  assert.deepEqual(initial.map(bot => bot.id), ['bot-assistant'])

  const created = store.saveBot({
    name: 'SQL Expert',
    kind: 'bot',
    mode: 'chat',
    description: 'Database optimization specialist',
    systemPrompt: 'Optimize SQL queries.',
    modelConfig: {
      source: 'custom',
      baseUrl: 'http://127.0.0.1:9999/v1',
      model: 'sql-1',
      apiKey: 'sk-super-secret-value',
    },
  })
  const pub = store.listPublicBots().find(b => b.id === created.id)
  assert.ok(pub)
  assert.equal(pub.modelConfig.hasApiKey, true)
  assert.equal('apiKey' in pub.modelConfig, false, 'apiKey must never leak to public view')

  store.appendMessage(created.id, {
    role: 'assistant',
    text: '| 维度 | REST |\n|---|---|\n| 传输 | **`HTTP/1.1`** 见 [spec](<./a.md>) |\n```ts\nx\n```',
  })
  assert.equal(
    store.listPublicBots().find(b => b.id === created.id)?.lastMessagePreview,
    '维度 · REST 传输 · HTTP/1.1 见 spec [代码]',
  )

  const room = store.saveBot({
    name: 'DB Room',
    kind: 'room',
    memberIds: [created.id],
  })
  assert.deepEqual(room.memberIds, [created.id])

  // Attachments: upload, read, size limit
  const att = store.saveAttachmentBuffer('../evil/report.txt', Buffer.from('hello world'), 1024)
  assert.equal(att.fileName, 'report.txt')
  assert.equal(att.isText, true)
  assert.equal(att.isImage, false)
  const { buffer } = store.readAttachmentBytes(att.id)
  assert.equal(buffer.toString('utf8'), 'hello world')

  assert.throws(
    () => store.saveAttachmentBuffer('big.bin', Buffer.alloc(2048), 1024),
    (err) => err instanceof CeteError && err.code === 'CETE_ATTACHMENT_ERROR',
  )

  // Deleting bot removes it from room.memberIds
  store.deleteBot(created.id)
  const updatedRoom = store.getBot(room.id)
  assert.deepEqual(updatedRoom?.memberIds, [])
})

test('CeteRuntime runs DSH chat turns, room @mentions, custom OpenAI SSE, agent mode, and ctx.jobs', async t => {
  const dir = testTempDir(t, 'dsh-cete-test-')
  let customServer
  try {
    // Spin up a local mock OpenAI-compatible SSE server
    customServer = createServer((req, res) => {
      if (req.url === '/v1/chat/completions' && req.method === 'POST') {
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: 'plan' } }] })}\n\n`)
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Custom ' } }] })}\n\n`)
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'SSE Reply' } }] })}\n\n`)
        res.write('data: [DONE]\n\n')
        res.end()
        return
      }
      res.writeHead(404)
      res.end()
    })
    await new Promise(r => customServer.listen(0, '127.0.0.1', r))
    const port = customServer.address().port

    let agentDisposed = false
    const agentRestrictions = []
    const mockAgents = {
      async create(opts) {
        const listeners = new Map()
        let promptSeen = ''
        const agent = {
          id: opts.sessionId,
          ctx: {
            on(event, fn) {
              listeners.set(event, fn)
              return () => listeners.delete(event)
            },
            get(k) {
              if (k === 'systemPrompt') return { section: () => () => {} }
              if (k === 'tools') return { restrict: (f) => { agentRestrictions.push(f); return () => {} } }
              return undefined
            },
          },
          followup(msg) {
            promptSeen = msg.content.map(b => b.text).join('')
          },
          async whenIdle() {
            const onStream = listeners.get('agent/assistant-stream')
            const emitFrame = (frame) => onStream?.({ agent, frame })
            emitFrame({ type: 'start', step: 1 })
            emitFrame({ type: 'chunk', chunk: { type: 'reasoning-delta', text: 'inspect' } })
            emitFrame({ type: 'chunk', chunk: { type: 'text-delta', text: 'Working' } })
            emitFrame({ type: 'end' })
            emitFrame({ type: 'start', step: 2 })
            emitFrame({ type: 'chunk', chunk: { type: 'text-delta', text: 'Done' } })
            emitFrame({ type: 'end' })
            const onEvent = listeners.get('session/event')
            onEvent?.(null, {
              type: 'assistant/message',
              data: { message: { content: [{ type: 'text', text: `AgentDone: ${promptSeen}` }] } },
            })
          },
          cancel() {},
        }
        await opts.setup?.(agent.ctx, agent)
        return {
          agent,
          async dispose() { agentDisposed = true },
        }
      },
    }

    const startedJobs = []
    const mockJobs = {
      start(spec) {
        const jobId = `cete-test-${startedJobs.length + 1}`
        const hooks = spec.run({
          id: jobId,
          append() {},
          updateProgress() {},
        })
        startedJobs.push({ jobId, spec, hooks })
        return jobId
      },
    }

    const ctx = createMockCtx({ agents: mockAgents, jobs: mockJobs })
    const store = new CeteStore(dir, { seedDefaults: false })
    const runtime = trackDisposable(t, new CeteRuntime(ctx, store))

    const botA = store.saveBot({ name: 'Alpha', kind: 'bot', mode: 'chat', systemPrompt: 'Be brief.' })
    const botB = store.saveBot({
      name: 'Beta',
      kind: 'bot',
      mode: 'chat',
      modelConfig: { source: 'custom', baseUrl: `http://127.0.0.1:${port}/v1`, model: 'custom-v1' },
    })
    const botAgent = store.saveBot({ name: 'Worker', kind: 'bot', mode: 'agent', systemPrompt: 'Use tools.' })
    const room = store.saveBot({ name: 'Council', kind: 'room', memberIds: [botA.id, botB.id] })

    // 1. DSH chat mode
    const res1 = await runtime.ask({ botIdOrName: botA.id, text: 'hello alpha' })
    assert.equal(res1.replies.length, 1)
    assert.equal(res1.replies[0].text, 'Echo(mock-1): hello alpha')
    assert.equal(res1.replies[0].reasoning, 'thinking step')

    // 2. Custom OpenAI SSE mode
    const res2 = await runtime.ask({ botIdOrName: botB.id, text: 'ping custom' })
    assert.equal(res2.replies[0].text, 'Custom SSE Reply')
    assert.equal(res2.replies[0].reasoning, 'plan')

    // 3. Agent mode via ctx.agents.create
    const agentEvents = []
    const res3 = await runtime.ask({ botIdOrName: botAgent.id, text: 'check repo', onEvent: ev => agentEvents.push(ev) })
    assert.equal(res3.replies[0].text, 'AgentDone: check repo')
    assert.equal(agentEvents.filter(e => e.type === 'text-delta').map(e => e.delta).join(''), 'Working\n\nDone')
    assert.equal(agentEvents.filter(e => e.type === 'reasoning-delta').map(e => e.delta).join(''), 'inspect')
    assert.equal(agentDisposed, true)
    assert.deepEqual(agentRestrictions, [{ deny: ['cete_ask', 'cete_ask_team', 'cete_bot_manage', 'ask_user_question', 'wait_agent'] }])

    // 4. Room targeted @mention vs broadcast
    assert.deepEqual(resolveRoomMentionedMembers('问一下 @Beta 这个怎么看', [botA, botB]).map(b => b.name), ['Beta'])
    const roomTargeted = await runtime.ask({ botIdOrName: room.id, text: '@Beta 请回答' })
    assert.equal(roomTargeted.replies.length, 1)
    assert.equal(roomTargeted.replies[0].senderName, 'Beta')

    const roomAll = await runtime.ask({ botIdOrName: room.id, text: '大家怎么看？' })
    assert.deepEqual(roomAll.replies.map(r => r.senderName), ['Alpha'], 'invalid router response falls back to one member')

    // 5. Background ctx.jobs dispatch
    const bg = runtime.tryStartBackgroundJob({ botIdOrName: botA.id, text: 'async task' })
    assert.ok(bg?.jobId)
    const outcome = await startedJobs[0].hooks.done
    assert.equal(outcome.status, 'completed')
    assert.match(outcome.result, /Echo\(mock-1\): async task/)
  } finally {
    if (customServer?.listening) {
      await new Promise((resolve, reject) => {
        customServer.close(error => error ? reject(error) : resolve())
        customServer.closeAllConnections()
      })
    }
  }
})

test('all 8 cete_* tools execute cleanly and produce structured outputs & presentationMeta', async t => {
  const dir = testTempDir(t, 'dsh-cete-test-')
  const ctx = createMockCtx()
  const store = new CeteStore(dir)
  const runtime = trackDisposable(t, new CeteRuntime(ctx, store))
  registerCeteTools(ctx, runtime)

  assert.equal(ctx.registeredTools.length, 8)
  const byName = new Map(ctx.registeredTools.map(t => [t.name, t]))

  const status = await byName.get('cete_status').execute({}, { signal: new AbortController().signal })
  assert.equal(status.ok, true)
  assert.equal(status.botsCount, 1)

  const created = await byName.get('cete_bot_manage').execute({
    action: 'create',
    name: 'QA Bot',
    mode: 'chat',
    description: 'Test engineer',
  }, { signal: new AbortController().signal })
  assert.equal(created.name, 'QA Bot')

  const asked = await byName.get('cete_ask').execute({
    bot: 'QA Bot',
    text: 'write a test',
    wait: true,
  }, { signal: new AbortController().signal })
  assert.equal(asked.status, 'done')
  assert.match(asked.reply, /Echo\(mock-1\): write a test/)

  const meta = byName.get('cete_ask').output.presentationMeta({ text: 'write a test' }, asked)
  assert.equal(meta.card, 'cete_ask')
  assert.equal(meta.botName, 'QA Bot')

  const tmpFile = join(dir, 'sample.txt')
  writeFileSync(tmpFile, 'sample file body', 'utf8')
  const uploaded = await byName.get('cete_attachment_upload').execute({ filePath: tmpFile }, { signal: new AbortController().signal })
  assert.equal(uploaded.fileName, 'sample.txt')

  const downloaded = await byName.get('cete_attachment_download').execute({ attachmentId: uploaded.id }, { signal: new AbortController().signal })
  assert.equal(downloaded.previewText, 'sample file body')
})

test('attachment saves reject local collisions and preserve native version checks', async t => {
  const dir = testTempDir(t, 'dsh-cete-files-')
  const ctx = createMockCtx()
  const store = new CeteStore(dir)
  registerCeteTools(ctx, trackDisposable(t, new CeteRuntime(ctx, store)))
  const attachment = store.saveAttachmentBuffer('example.txt', Buffer.from('first'), 100)
  const download = ctx.registeredTools.find(tool => tool.name === 'cete_attachment_download')
  const args = { attachmentId: attachment.id, saveTo: join(dir, 'target.txt') }
  await download.execute(args, {})
  writeFileSync(args.saveTo, 'someone else')
  await assert.rejects(download.execute(args, {}), /文件冲突/)
  assert.equal(readFileSync(args.saveTo, 'utf8'), 'someone else')
  const intents = []
  const fs = {
    async resolve(displayPath) { return { displayPath } },
    async writeText(_path, _content, intent) { intents.push(intent) },
  }
  const exec = { agent: { ctx: { get: key => key === 'fs' ? fs : undefined }, session: { meta: { cwd: dir } } } }
  await download.execute(args, exec)
  ctx.waterfall = async () => ({ kind: 'replaceIfVersion', version: 'v1' })
  await download.execute(args, exec)
  assert.deepEqual(intents, [{ kind: 'createIfAbsent' }, { kind: 'replaceIfVersion', version: 'v1' }])
})

test('Connection Fetch routes serve JSON, SSE streaming, and safe SVG attachment headers', async t => {
  const dir = testTempDir(t, 'dsh-cete-test-')
  const ctx = createMockCtx()
  const store = new CeteStore(dir)
  const runtime = trackDisposable(t, new CeteRuntime(ctx, store))
  const routes = createCeteFetchRoutes(runtime)
  const byPath = new Map(routes.map(r => [r.path, r]))

  assert.equal(byPath.size, routes.length, "route paths must be unique")

  const statusRes = await byPath.get('/api/cete/status').fetch(new Request('http://127.0.0.1/api/cete/status'))
  assert.equal(statusRes.status, 200)
  const statusJson = await statusRes.json()
  assert.equal(statusJson.ok, true)

  const preview = byPath.get('/api/cete/workbench-preview')
  for (const lang of ['zh', 'en']) {
    const response = await preview.fetch(new Request(`http://localhost/api/cete/workbench-preview?lang=${lang}`))
    assert.equal(response.headers.get('content-type'), 'image/png')
    const file = new URL(`../docs/screenshots/${lang === 'en' ? 'en/' : ''}butler-home.png`, import.meta.url)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), readFileSync(file))
  }

  const diagram = await byPath.get('/api/cete/diagram').fetch(new Request('http://localhost/api/cete/diagram'))
  assert.match(diagram.headers.get('content-type'), /^text\/javascript/)
  assert.match(await diagram.text(), /ceteDrawDiagram/)

  // Upload SVG and verify sandbox CSP + nosniff + attachment disposition
  const svgBase64 = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64')
  const upRes = await byPath.get('/api/cete/attachment-upload').fetch(new Request('http://127.0.0.1/api/cete/attachment-upload', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ fileName: 'xss.svg', base64: svgBase64 }),
  }))
  const upJson = await upRes.json()
  assert.equal(upJson.ok, true)

  const fileRes = await byPath.get('/api/cete/attachment-file').fetch(
    new Request(`http://127.0.0.1/api/cete/attachment-file?id=${encodeURIComponent(upJson.attachment.id)}`),
  )
  assert.equal(fileRes.status, 200)
  assert.equal(fileRes.headers.get('x-content-type-options'), 'nosniff')
  assert.match(fileRes.headers.get('content-security-policy') || '', /sandbox/)
  assert.match(fileRes.headers.get('content-disposition') || '', /attachment/)

  // SSE send stream
  const chat = store.openStarter('bot-architect')
  const sendRes = await byPath.get('/api/cete/send').fetch(new Request('http://127.0.0.1/api/cete/send', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ botId: chat.id, text: 'hello sse', stream: true }),
  }))
  assert.equal(sendRes.status, 200)
  assert.match(sendRes.headers.get('content-type') || '', /text\/event-stream/)
  const sseText = await sendRes.text()
  assert.match(sseText, /"type":"run-start"/)
  assert.match(sseText, /"type":"text-delta"/)
  assert.match(sseText, /"type":"run-done"/)
})

test('a provider override chooses a model from that provider', async t => {
  const dir = testTempDir(t, 'dsh-cete-test-')
  const store = new CeteStore(dir, { seedDefaults: false })
  const bot = store.saveBot({ name: 'Route override', kind: 'bot', mode: 'chat' })
  const ctx = createMockCtx({
    agentDefaultModel: { currentSelection: () => ({ provider: 'alpha', model: 'alpha-chat' }) },
    llm: {
      listProviders: () => [{ id: 'alpha' }, { id: 'beta' }],
      listModels: async provider => [{ provider, id: `${provider}-chat` }],
      async *stream({ provider, model }) {
        assert.equal(provider, 'beta')
        assert.equal(model, 'beta-chat')
        yield { type: 'text-delta', index: 0, text: 'Route checked' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  })
  const runtime = trackDisposable(t, new CeteRuntime(ctx, store, {
    defaultProvider: 'beta',
    backgroundModelMode: 'off',
  }))
  const result = await runtime.ask({ botIdOrName: bot.id, text: 'Check the override' })
  assert.equal(result.replies[0].modelUsed, 'beta/beta-chat')
})

test('smart route selection falls back from unavailable deepseek-official to signed-in deepseek-account', async t => {
  const dir = testTempDir(t, 'dsh-cete-test-')
  const prevKey = process.env.DEEPSEEK_API_KEY
  delete process.env.DEEPSEEK_API_KEY
  try {
    const calledProviders = []
    const ctx = {
      tools: { register: () => () => {} },
      effect() {},
      get(key) {
        if (key === 'deepseekAccount') {
          return { getState: async () => ({ status: 'credential-stored' }) }
        }
        if (key === 'credentials') {
          return { resolve: async () => undefined }
        }
        if (key === 'agentDefaultModel') {
          return { currentSelection: () => ({ provider: 'deepseek-official', model: 'deepseek-flash' }) }
        }
        if (key === 'llm') {
          return {
            listProviders: () => [
              { id: 'deepseek-official', name: 'DeepSeek' },
              { id: 'deepseek-account', name: 'DeepSeek Account' },
            ],
            listModels: async (provider) => [
              { provider, id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash' },
            ],
            async *stream(opts) {
              calledProviders.push(opts.provider)
              yield { type: 'text-delta', index: 0, text: `ok via ${opts.provider}` }
              yield { type: 'finish', reason: { kind: 'stop' } }
            },
          }
        }
        return undefined
      },
    }

    const store = new CeteStore(dir, { seedDefaults: false })
    const bot = store.saveBot({ name: 'SmartBot', kind: 'bot', mode: 'chat' })
    const runtime = trackDisposable(t, new CeteRuntime(ctx, store))

    const status = await runtime.getStatus()
    assert.equal(status.defaultSelection?.provider, 'deepseek-account')
    const officialModel = status.models.find(m => m.provider === 'deepseek-official')
    const accountModel = status.models.find(m => m.provider === 'deepseek-account')
    assert.equal(officialModel?.available, false)
    assert.equal(accountModel?.available, true)

    const res = await runtime.ask({ botIdOrName: bot.id, text: 'hi' })
    assert.deepEqual(calledProviders, ['deepseek-account'])
    assert.equal(res.replies[0].text, 'ok via deepseek-account')
  } finally {
    if (prevKey !== undefined) process.env.DEEPSEEK_API_KEY = prevKey
  }
})

test('lib/client.js loads via window.__ModuleLoader__ and registers all DSH UI slots', t => {
  const code = readFileSync(join(PLUGIN_ROOT, 'lib', 'client.js'), 'utf8')
  let loaded = null
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(reg) { loaded = reg },
      },
    },
    console,
    setTimeout,
    clearTimeout,
  }
  vm.runInNewContext(code, sandbox)
  assert.ok(loaded, 'window.__ModuleLoader__.load should be called')
  assert.equal(loaded.id, 'dsh-cete')
  assert.equal(typeof loaded.factory, 'function')

  const fakeReact = {
    Fragment: Symbol('Fragment'),
    createElement: () => null,
    createContext: value => ({ Provider: () => null, value }),
    useState: (init) => [init, () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn,
    useRef: (init) => ({ current: init }),
  }
  const fakeJsx = {
    Fragment: fakeReact.Fragment,
    jsx: () => null,
    jsxs: () => null,
  }

  const exportsObj = loaded.factory((id) => {
    if (id === 'react') return fakeReact
    if (id === 'react/jsx-runtime') return fakeJsx
    throw new Error(`Unexpected require in client bundle: ${id}`)
  })

  assert.equal(exportsObj.name, 'dsh-cete')
  assert.deepEqual([...exportsObj.inject], ['slots'])
  assert.equal(typeof exportsObj.apply, 'function')

  const slotRegistrations = []
  const fakeClientCtx = {
    slots: {
      inject(_name, cb) { return cb() },
      register(opts) { slotRegistrations.push(opts); return () => {} },
    },
    effect(fn) { fn() },
    inject() {},
  }
  exportsObj.apply(fakeClientCtx)

  assert.ok(slotRegistrations.some(r => r.name === 'sidebar.panellist' && r.id === 'cete'))
  assert.ok(slotRegistrations.some(r => r.name === 'main' && r.key === 'cete'))
  assert.ok(slotRegistrations.some(r => r.name === 'plugins.bundle.config' && r.key === 'dsh-cete'))
  const toolViews = slotRegistrations.filter(r => r.name === 'tool.call.toolview')
  const ctx = createMockCtx()
  const store = new CeteStore(testTempDir(t, 'cete-tool-cards-'))
  registerCeteTools(ctx, trackDisposable(t, new CeteRuntime(ctx, store)))
  assert.deepEqual(toolViews.map(slot => slot.key).sort(), ctx.registeredTools.map(tool => tool.name).sort())
})

test('Only explicit mentions in prose identify members, in order and without duplicates', () => {
  const members = ['Types', '工程鱼', 'Dev', 'Dev Ops', 'C++', 'X'].map(name => ({ id: name, name }))
  const names = text => extractExplicitRoomMentions(text, members).map(m => m.name)
  assert.deepEqual(names('Types and docs, src/types.ts, 工程鱼, @Types.ts, @TypesExtra'), [])
  assert.deepEqual(names('mail@Types.com a@X @Types/pkg https://test.io/u/@Types'), [])
  assert.deepEqual(names('`@Types`\n```js\n@Dev\n```\n@工程鱼，检查 @DEV OPS、@C++ 和 @X。@工程鱼'), ['工程鱼', 'Dev Ops', 'C++', 'X'])
  assert.deepEqual(names('Ask @Types. Then @dev and @TYPES!'), ['Types', 'Dev'])
  assert.deepEqual(extractExplicitRoomMentions('@Dev Ops go', members, 'Dev Ops'), [])
})

test('Room @relay handoff, maxTurns cap, roundtable [PASS], and Agent cete_dm with cycle guard', async t => {
  const dir = testTempDir(t, 'dsh-cete-test-')
  const store = new CeteStore(dir, { seedDefaults: false })
  const botA = store.saveBot({ name: 'Alpha', kind: 'bot', mode: 'chat', description: '架构师', systemPrompt: 'You are Alpha.' })
  const botB = store.saveBot({ name: 'Beta', kind: 'bot', mode: 'chat', description: '评审员', systemPrompt: 'You are Beta.' })
  const botAgent = store.saveBot({ name: 'Worker', kind: 'bot', mode: 'agent', description: '执行者', systemPrompt: 'You are Worker.' })

  // 1. extractExplicitRoomMentions ordering & self-exclusion
  assert.deepEqual(extractExplicitRoomMentions('hi everyone', [botA, botB]), [])
  assert.deepEqual(
    extractExplicitRoomMentions('@Beta 请看，然后 @Alpha 总结', [botA, botB]).map(b => b.name),
    ['Beta', 'Alpha'],
  )
  assert.deepEqual(
    extractExplicitRoomMentions('@Alpha 自己问自己 @Beta', [botA, botB], botA.id).map(b => b.name),
    ['Beta'],
  )

  // 2. Relay mode: prose @Beta mentions do NOT trigger ping-pong loops; Semantic Router picks natural-language targets
  let turnCount = 0
  const systemsSeen = []
  const offeredTools = []
  const inputs = []
  const routingEfforts = []
  let decision = '{"speakers":["Beta"]}'
  const relayCtx = createMockCtx({
    llm: {
      listProviders: () => [{ id: 'mock-provider', name: 'Mock' }],
      listModels: async () => [{ provider: 'mock-provider', id: 'mock-1', name: 'Mock 1' }],
      resolveModelInfo: async () => ({ reasoning: { efforts: [{ id: 'off', name: 'Off' }] } }),
      async *stream(opts) {
        if ((opts.system || '').includes('You are a silent message router')) {
          routingEfforts.push(opts.reasoningEffort)
          yield { type: 'text-delta', index: 0, text: decision }
          yield { type: 'finish', reason: { kind: 'stop' } }
          return
        }
        turnCount += 1
        systemsSeen.push(opts.system || '')
        inputs.push(JSON.stringify(opts.messages))
        offeredTools.push((opts.tools ?? []).map(tool => tool.name))
        const isAlpha = (opts.system || '').includes('You are Alpha.')
        const reply = isAlpha ? `Alpha turn ${turnCount}, thanks @Beta for the context` : `Beta turn ${turnCount}, credited @Alpha`
        yield { type: 'text-delta', index: 0, text: reply }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  })
  const relayRuntime = trackDisposable(t, new CeteRuntime(relayCtx, store))
  const relayRoom = store.saveBot({
    name: 'Relay Room',
    kind: 'room',
    memberIds: [botA.id, botB.id],
    roomMode: 'relay',
    maxTurns: 3,
  })

  const events = []
  const relayRes = await relayRuntime.ask({
    botIdOrName: relayRoom.id,
    text: '@Alpha 开始讨论',
    onEvent: ev => events.push(ev),
  })
  assert.equal(relayRes.replies.length, 1, 'prose @Beta mention in relay mode must NOT trigger ping-pong loop')
  assert.equal(relayRes.replies[0].senderName, 'Alpha')
  assert.equal(relayRes.replies[0].mentionedBotNames, undefined, 'casual prose mention should not set delegation mentionedBotNames')
  assert.ok(events.some(e => e.type === 'queue-update'), 'should emit queue-update events')
  assert.match(systemsSeen[0], /Alpha \(Chat, you; /, 'roomHint should include full roster, capabilities & descriptions')
  assert.match(systemsSeen[0], /Beta \(Chat; .*\): 评审员/)

  // 2b. Semantic Router routes natural-language request without @ to only the intended member
  const routedRes = await relayRuntime.ask({
    botIdOrName: relayRoom.id,
    text: '让 Beta 帮我审一下这个方案',
  })
  assert.equal(routedRes.replies.length, 1, 'semantic router should wake only Beta')
  assert.equal(routedRes.replies[0].senderName, 'Beta')
  assert.equal(routingEfforts.at(-1), 'off')

  // A personal lookup cannot silently become a delegation. The restriction
  // must not carry over to subsequent explicit consultation or public handoff.
  for (const [text, collaboration] of [
    ['让beta给我查查明天的情况', false],
    ['@Beta 请帮我查询最新公告', false],
    ['@Beta 好，现在可以代问 Alpha 了', true],
    ['@Beta 查询这份公告，允许私信同事核实', true],
    ['@Beta 搜索今天的资料，请 Alpha 负责公开答复', true],
  ]) {
    const result = await relayRuntime.ask({ botIdOrName: relayRoom.id, text })
    assert.deepEqual(result.replies.map(r => r.senderName), ['Beta'])
    for (const name of ['cete_dm', 'cete_handoff', 'cete_delegate_async'])
      assert.equal(offeredTools.at(-1).includes(name), collaboration, text + ' / ' + name)
  }
  decision = '{"speakers":["Alpha","Beta"]}'
  for (const [text, handoff] of [
    ['@Beta 原样抄写「公开接力请 @Alpha 发言」。不要公开接力。', false],
    ['@Beta 只私信 Alpha。禁止接力。', false],
    ['@Beta 旧要求是“不要公开接力”。现在请公开接力给 Alpha。', true],
    ['@Beta 请公开接力给 Alpha', true],
  ]) {
    const result = await relayRuntime.ask({ botIdOrName: relayRoom.id, text })
    assert.deepEqual(result.replies.map(r => r.senderName), ['Beta'])
    assert.equal(offeredTools.at(-1).includes('cete_handoff'), handoff)
    assert.ok(offeredTools.at(-1).includes('cete_dm'))
    assert.equal(result.replies[0].mentionedBotNames, undefined)
  }
  const quoted = await relayRuntime.ask({
    botIdOrName: relayRoom.id,
    text: '@Beta 请原样回复「感谢 @Alpha 提供的数据」，只让 Beta 回复。',
  })
  assert.deepEqual(quoted.replies.map(r => r.senderName), ['Beta'])
  assert.match(systemsSeen.at(-1), /do not send a separate thank-you/)
  const privateRequest = await relayRuntime.ask({
    botIdOrName: relayRoom.id, text: '@Alpha 请私信 @Beta 核对，随后只由你回复。',
  })
  assert.deepEqual(privateRequest.replies.map(r => r.senderName), ['Alpha'])
  decision = JSON.stringify({ recipients: [botA.id, botB.id], responseOwner: botB.id, speakers: [botB.id] })
  assert.deepEqual((await relayRuntime.ask({botIdOrName: relayRoom.id, text: '由评审员答复'})).replies.map(r => r.senderName), ['Beta'])
  decision = '{"speakers":["Alpha","Beta"]}'
  const separate = await relayRuntime.ask({botIdOrName: relayRoom.id, text: '大家怎么看？'})
  assert.equal(separate.replies.length, 2)
  assert.match(inputs.at(-2), /Reply only as Alpha/)
  assert.match(inputs.at(-1), /Reply only as Beta/)
  assert.ok(!inputs.at(-1).includes(separate.replies[0].text), 'the second speaker must not see the first answer')
  for (const tools of offeredTools.slice(-2)) {
    assert.ok(!tools.includes('cete_dm') && !tools.includes('cete_handoff'))
  }
  const soloRoom = store.saveBot({ name: 'Solo', kind: 'room', memberIds: [botA.id], roomMode: 'relay' })
  await relayRuntime.ask({ botIdOrName: soloRoom.id, text: '@Alpha 讲个故事' })
  assert.ok(!offeredTools.at(-1).includes('cete_handoff'))
  decision = '{"speakers":[]}'
  assert.equal((await relayRuntime.ask({botIdOrName: relayRoom.id, text: '谢谢，收到'})).replies.length, 0)
  decision = '{"speakers":["unknown"]}'
  assert.equal((await relayRuntime.ask({botIdOrName: relayRoom.id, text: '继续'})).replies.length, 1)

  // 2c. 1:1 DM Chat-mode bot can call workspace-level cete_dm tool to consult another bot
  let dmToolSeen = false
  const betaPrompts = []
  let liveConsultation
  const chatDmCtx = createMockCtx({
    llm: {
      listProviders: () => [{ id: 'mock-provider', name: 'Mock' }],
      listModels: async () => [{ provider: 'mock-provider', id: 'mock-1', name: 'Mock 1' }],
      async *stream(opts) {
        if (Array.isArray(opts.tools) && opts.tools.some(t => t.name === 'cete_dm')) {
          const recipients = opts.tools.find(t => t.name === 'cete_dm').parameters.properties.bot.enum
          assert.ok(!recipients.includes(botA.id) && !recipients.includes('Alpha'))
          const isCaller = opts.system.includes('You are Alpha.')
          assert.equal(recipients.includes('Beta'), isCaller)
          assert.equal(recipients.includes(botB.id), isCaller)
          dmToolSeen = true
        }
        const isAlpha = (opts.system || '').includes('You are Alpha.')
        const hasToolResult = opts.messages.some(m => m.role === 'tool')
        if (isAlpha && !hasToolResult) {
          yield {
            type: 'block-end',
            index: 0,
            block: {
              type: 'tool-call',
              id: 'call-dm-1',
              name: 'cete_dm',
              arguments: JSON.stringify({ bot: 'Beta', message: '今天天气怎么样？' }),
            },
          }
          yield { type: 'finish', reason: { kind: 'tool-calls' } }
          return
        }
        if (isAlpha && hasToolResult) {
          yield { type: 'text-delta', index: 0, text: '已向 @Beta 确认完毕：一切正常。' }
          yield { type: 'finish', reason: { kind: 'stop' } }
          return
        }
        betaPrompts.push(JSON.stringify(opts.messages))
        yield { type: 'text-delta', index: 0, text: betaPrompts.length === 1 ? 'Beta 收到私信：我当前没有联网权限。' : '请提供城市名称。' }
        if (betaPrompts.length === 1) {
          const tasks = chatDmRuntime.tasks.listTasks({ status: 'running', ownerId: botB.id })
          liveConsultation = chatDmRuntime.attachLiveProgress(tasks).find(task => task.mode === 'sync')
          chatDmRuntime.steerConsultation(liveConsultation.id, '请先询问城市')
        }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  })
  const chatDmRuntime = trackDisposable(t, new CeteRuntime(chatDmCtx, store))
  const dmEvents = []
  const chatDmRes = await chatDmRuntime.ask({
    onEvent: ev => { if (ev.type === 'dm-activity') dmEvents.push([ev.botId, ev.senderName, ev.active]) },
    botIdOrName: botA.id,
    text: '帮我找 Beta 看看情况',
  })
  assert.equal(dmToolSeen, true, 'Chat-mode bot in 1:1 DM should receive workspace-level cete_dm tool')
  assert.match(liveConsultation.liveProgress.previewText, /Beta 收到私信/)
  assert.equal(liveConsultation.liveProgress.canSteer, true)
  assert.equal(betaPrompts.length, 2)
  assert.match(betaPrompts[1], /请先询问城市/)
  assert.match(betaPrompts[1], /我当前没有联网权限/)
  assert.equal(chatDmRuntime.tasks.getTask(liveConsultation.id).result, '请提供城市名称。')
  assert.equal(chatDmRuntime.getTaskLiveProgress(liveConsultation.id), undefined)
  assert.throws(() => chatDmRuntime.steerConsultation(liveConsultation.id, 'late'), /未发送/)
  assert.deepEqual(dmEvents, [[botB.id, botA.name, true], [botB.id, botA.name, false]])
  assert.equal(chatDmRes.replies.length, 1)
  assert.match(chatDmRes.replies[0].text, /@Beta/)
  assert.equal(chatDmRes.replies[0].steps?.[0]?.name, 'cete_dm')
  assert.equal(chatDmRes.replies[0].steps?.[0]?.dmTargetName, 'Beta')
  // Verify Beta's standalone persisted history was NOT polluted by Alpha's 1:1 cete_dm
  assert.equal(store.getMessages(botB.id, { limit: 10 }).length, 0, '1:1 workspace cete_dm must not mutate target bot standalone history')

  // 3. Roundtable mode with [PASS] early termination
  let rtStep = 0
  const rtCtx = createMockCtx({
    llm: {
      listProviders: () => [{ id: 'mock-provider', name: 'Mock' }],
      listModels: async () => [{ provider: 'mock-provider', id: 'mock-1', name: 'Mock 1' }],
      async *stream() {
        rtStep += 1
        const text = rtStep <= 2 ? `Round 1 point ${rtStep}` : '[PASS]'
        yield { type: 'text-delta', index: 0, text }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  })
  const rtRuntime = trackDisposable(t, new CeteRuntime(rtCtx, store))
  const rtRoom = store.saveBot({
    name: 'Roundtable Room',
    kind: 'room',
    memberIds: [botA.id, botB.id],
    roomMode: 'roundtable',
    maxTurns: 6,
  })
  const rtRes = await rtRuntime.ask({ botIdOrName: rtRoom.id, text: '讨论架构' })
  assert.equal(rtRes.replies.length, 2, 'roundtable should stop cleanly after all members [PASS]')

  // 4. Agent mode receives roomHint + scoped cete_dm tool with cycle/self/room guards
  let capturedSystem = ''
  let registeredDmTool = null
  const dmCtx = createMockCtx({
    agents: {
      async create(opts) {
        const listeners = new Map()
        const agent = {
          id: opts.sessionId,
          ctx: {
            on(event, fn) { listeners.set(event, fn); return () => listeners.delete(event) },
            get(k) {
              if (k === 'systemPrompt') return { section: (def) => { capturedSystem = def.text; return () => {} } }
              if (k === 'tools') return {
                restrict: () => () => {},
                register: (tool) => { if (tool.name === 'cete_dm') registeredDmTool = tool; return () => {} },
              }
              return undefined
            },
          },
          followup() {},
          async whenIdle() {
            const onEvent = listeners.get('session/event')
            onEvent?.(null, {
              type: 'assistant/message',
              data: { message: { content: [{ type: 'text', text: 'Agent checked with team.' }] } },
            })
          },
          cancel() {},
        }
        await opts.setup?.(agent.ctx, agent)
        return { agent, async dispose() {} }
      },
    },
  })
  const dmRuntime = trackDisposable(t, new CeteRuntime(dmCtx, store))
  const agentRoom = store.saveBot({
    name: 'Agent Room',
    kind: 'room',
    memberIds: [botAgent.id, botA.id],
    roomMode: 'relay',
  })
  await dmRuntime.ask({ botIdOrName: agentRoom.id, text: '@Worker 请先私下问下 Alpha' })
  assert.match(capturedSystem, /\[Room Context\]/, 'Agent mode in a room must receive roomHint')
  assert.match(capturedSystem, /Alpha \(Chat; .*\): 架构师/)
  assert.ok(registeredDmTool, 'Agent mode should have scoped cete_dm tool mounted')

  // Execute cete_dm to Alpha (in-room teammate)
  const alphaCountBefore = store.getMessages(botA.id, { limit: 10 }).length
  const dmReply = await registeredDmTool.execute({ bot: 'Alpha', message: '帮我确认一下接口' }, { signal: new AbortController().signal })
  assert.equal(dmReply.targetName, 'Alpha')
  assert.match(dmReply.reply, /from teammate Worker/)

  // Verify Alpha's standalone persisted history was NOT polluted by the room DM
  const alphaMsgs = store.getMessages(botA.id, { limit: 10 })
  assert.equal(alphaMsgs.length, alphaCountBefore, 'room DM must not mutate target bot standalone history')

  // Out-of-room bot Beta must NOT be exposed in dmHint and must be rejected by cete_dm
  assert.doesNotMatch(capturedSystem, /Available room teammates for DM:.*Beta/)
  await assert.rejects(
    () => registeredDmTool.execute({ bot: 'Beta', message: 'out of room' }, { signal: new AbortController().signal }),
    (err) => err instanceof CeteError && err.code === 'CETE_INVALID_ARGS',
  )

  // Self-DM and room-DM must be rejected
  await assert.rejects(
    () => registeredDmTool.execute({ bot: 'Worker', message: 'self' }, { signal: new AbortController().signal }),
    (err) => err instanceof CeteError && err.code === 'CETE_INVALID_ARGS',
  )
  await assert.rejects(
    () => registeredDmTool.execute({ bot: agentRoom.id, message: 'room' }, { signal: new AbortController().signal }),
    (err) => err instanceof CeteError && err.code === 'CETE_INVALID_ARGS',
  )
})

test('reasoningEffort metadata is resolved, persisted, and forwarded to DSH chat & agent calls', async t => {
  const dir = testTempDir(t, 'dsh-cete-test-')
  const seenStreamEfforts = []
  const seenAgentEfforts = []
  const ctx = createMockCtx({
    llm: {
      listProviders: () => [{ id: 'mock-provider', name: 'Mock Provider' }],
      listModels: async () => [{ provider: 'mock-provider', id: 'mock-r1', name: 'Mock R1', inputModalities: ['text'] }],
      resolveModelInfo: async (provider, id) => ({
        provider,
        id,
        name: 'Mock R1',
        reasoning: {
          efforts: [
            { id: 'low', name: 'Low' },
            { id: 'medium', name: '中' },
            { id: 'high', name: '高', description: '深度思考' },
          ],
          defaultEffort: 'medium',
        },
      }),
      async *stream(opts) {
        seenStreamEfforts.push(opts.reasoningEffort)
        yield { type: 'text-delta', index: 0, text: `effort=${opts.reasoningEffort ?? 'default'}` }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
    agents: {
      async create(opts) {
        seenAgentEfforts.push(opts.agentOptions?.reasoningEffort)
        const listeners = new Map()
        const agent = {
          id: opts.sessionId,
          ctx: {
            on(event, fn) { listeners.set(event, fn); return () => listeners.delete(event) },
            get(k) {
              if (k === 'systemPrompt') return { section: () => () => {} }
              if (k === 'tools') return { restrict: () => () => {}, register: () => () => {} }
              return undefined
            },
          },
          followup() {},
          async whenIdle() {
            const onEvent = listeners.get('session/event')
            onEvent?.(null, {
              type: 'assistant/message',
              data: { message: { content: [{ type: 'text', text: 'agent ok' }] } },
            })
          },
          cancel() {},
        }
        await opts.setup?.(agent.ctx, agent)
        return { agent, async dispose() {} }
      },
    },
  })

  const store = new CeteStore(dir, { seedDefaults: false })
  const runtime = trackDisposable(t, new CeteRuntime(ctx, store))

  const status = await runtime.getStatus()
  assert.equal(status.models[0].reasoning?.defaultEffort, 'medium')
  assert.deepEqual(status.models[0].reasoning?.efforts.map(e => e.id), ['low', 'medium', 'high'])

  const chatBot = store.saveBot({
    name: 'DeepChat',
    kind: 'bot',
    mode: 'chat',
    modelConfig: { source: 'dsh', provider: 'mock-provider', model: 'mock-r1', reasoningEffort: 'high' },
  })
  assert.equal(chatBot.modelConfig.reasoningEffort, 'high')
  await runtime.ask({ botIdOrName: chatBot.id, text: 'think hard' })
  assert.deepEqual(seenStreamEfforts, ['high'])

  const agentBot = store.saveBot({
    name: 'DeepAgent',
    kind: 'bot',
    mode: 'agent',
    modelConfig: { source: 'dsh', provider: 'mock-provider', model: 'mock-r1', reasoningEffort: 'low' },
  })
  await runtime.ask({ botIdOrName: agentBot.id, text: 'quick check' })
  assert.deepEqual(seenAgentEfforts, ['low'])

  // Clearing reasoningEffort back to empty removes it from persisted config
  const cleared = store.saveBot({
    id: chatBot.id,
    name: 'DeepChat',
    modelConfig: { source: 'dsh', provider: 'mock-provider', model: 'mock-r1', reasoningEffort: '' },
  })
  assert.equal(cleared.modelConfig.reasoningEffort, undefined)
})

test('shared instruction-only skill library, opt-in per-role assignment, and skill routes', async t => {
  const dir = testTempDir(t, 'dsh-cete-test-')
  const seenSystems = []
  const ctx = createMockCtx({
    llm: {
      listProviders: () => [{ id: 'mock-provider', name: 'Mock' }],
      listModels: async () => [{ provider: 'mock-provider', id: 'mock-1', name: 'Mock 1' }],
      async *stream(opts) {
        seenSystems.push(opts.system || '')
        yield { type: 'text-delta', index: 0, text: 'ok' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  })
  const store = new CeteStore(dir, { seedDefaults: false })
  const runtime = trackDisposable(t, new CeteRuntime(ctx, store))
  const routes = createCeteFetchRoutes(runtime)
  const byPath = new Map(routes.map(r => [r.path, r]))

  // Create skill via HTTP route
  const saveRes = await byPath.get('/api/cete/skills-save').fetch(new Request('http://127.0.0.1/api/cete/skills-save', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'Security Checklist',
      description: 'OWASP review rules',
      instructions: 'Always check input validation and auth boundaries.',
    }),
  }))
  assert.equal(saveRes.status, 200)
  const { skill } = await saveRes.json()
  assert.equal(skill.name, 'Security Checklist')

  const listRes = await byPath.get('/api/cete/skills').fetch(new Request('http://127.0.0.1/api/cete/skills'))
  const listJson = await listRes.json()
  assert.equal(listJson.skills.length, 1)

  // Bot A opts into the skill; Bot B does not
  const botA = store.saveBot({ name: 'Reviewer', kind: 'bot', mode: 'chat', skillIds: [skill.id] })
  const botB = store.saveBot({ name: 'Generalist', kind: 'bot', mode: 'chat' })

  // Assigning unknown skill ID is rejected
  assert.throws(
    () => store.saveBot({ name: 'BadBot', kind: 'bot', skillIds: ['skill-nonexistent'] }),
    (err) => err instanceof CeteError && err.code === 'CETE_INVALID_ARGS',
  )

  await runtime.ask({ botIdOrName: botA.id, text: 'review this' })
  await runtime.ask({ botIdOrName: botB.id, text: 'review this' })

  assert.match(seenSystems[0], /\[Assigned Private Skills \(Instruction-Only\)\]/)
  assert.match(seenSystems[0], /Always check input validation and auth boundaries\./)
  assert.doesNotMatch(seenSystems[1], /Security Checklist/, 'unassigned bot must not receive private skill')

  // Deleting skill cleans up bot.skillIds
  const delRes = await byPath.get('/api/cete/skills-delete').fetch(new Request('http://127.0.0.1/api/cete/skills-delete', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: skill.id }),
  }))
  assert.equal(delRes.status, 200)
  assert.deepEqual(store.getBot(botA.id)?.skillIds ?? [], [])
})

test('room explicit shared cwd overrides bot cwd, managed Cete dir fallback, and cwd syntax validation', async t => {
  const dir = testTempDir(t, 'dsh-cete-test-')
  // CWD syntax validation
  assert.equal(normalizeAndValidateCwd(''), undefined)
  assert.equal(normalizeAndValidateCwd('   '), undefined)
  assert.throws(() => normalizeAndValidateCwd('relative/path'), (err) => err instanceof CeteError && err.code === 'CETE_INVALID_ARGS')
  assert.throws(() => normalizeAndValidateCwd('./here'), (err) => err instanceof CeteError && err.code === 'CETE_INVALID_ARGS')
  assert.throws(() => normalizeAndValidateCwd('/tmp/bad\0path'), (err) => err instanceof CeteError && err.code === 'CETE_INVALID_ARGS')
  assert.throws(() => normalizeAndValidateCwd('/tmp/bad\npath'), (err) => err instanceof CeteError && err.code === 'CETE_INVALID_ARGS')

  const botCwd = join(dir, 'bot-explicit')
  const roomCwd = join(dir, 'room-explicit')
  const seenMetas = []
  const seenSystems = []
  const ctx = createMockCtx({
    agents: {
      async create(opts) {
        seenMetas.push(opts.meta)
        const listeners = new Map()
        const agent = {
          id: opts.sessionId,
          ctx: {
            on(event, fn) { listeners.set(event, fn); return () => listeners.delete(event) },
            get(k) {
              if (k === 'systemPrompt') return { section: (def) => { seenSystems.push(def.text); return () => {} } }
              if (k === 'tools') return { restrict: () => () => {}, register: () => () => {} }
              return undefined
            },
          },
          followup() {},
          async whenIdle() {
            listeners.get('session/event')?.(null, {
              type: 'assistant/message',
              data: { message: { content: [{ type: 'text', text: 'ok' }] } },
            })
          },
          cancel() {},
        }
        await opts.setup?.(agent.ctx, agent)
        return { agent, async dispose() {} }
      },
    },
  })
  const store = new CeteStore(dir, { seedDefaults: false })
  const runtime = trackDisposable(t, new CeteRuntime(ctx, store))

  const botWithCwd = store.saveBot({ name: 'AgentA', kind: 'bot', mode: 'agent', cwd: botCwd })
  const botNoCwd = store.saveBot({ name: 'AgentB', kind: 'bot', mode: 'agent' })
  const roomWithCwd = store.saveBot({ name: 'SharedRoom', kind: 'room', memberIds: [botWithCwd.id], cwd: roomCwd })
  const roomManaged = store.saveBot({ name: 'ManagedRoom', kind: 'room', memberIds: [botWithCwd.id] })

  // 1. Standalone bot with explicit cwd uses its own cwd
  await runtime.ask({ botIdOrName: botWithCwd.id, text: 'hi' })
  assert.equal(seenMetas[0].cwd, resolve(botCwd))

  // 2. Standalone bot without cwd falls back to managed Cete bot dir
  await runtime.ask({ botIdOrName: botNoCwd.id, text: 'hi' })
  assert.equal(seenMetas[1].cwd, join(resolve(dir), 'workspaces', 'bots', botNoCwd.id))

  // 3. Room with explicit cwd overrides bot's own cwd
  await runtime.ask({ botIdOrName: roomWithCwd.id, text: 'hi' })
  assert.equal(seenMetas[2].cwd, resolve(roomCwd))
  assert.match(seenSystems[2], /not a security sandbox/i)

  // 4. Room without explicit cwd falls back to managed Cete room dir (overrides bot cwd)
  await runtime.ask({ botIdOrName: roomManaged.id, text: 'hi' })
  assert.equal(seenMetas[3].cwd, join(resolve(dir), 'workspaces', 'rooms', roomManaged.id))
})

test('room author attribution preserves peer authors and original user task across Chat and Agent turns', async t => {
  const dir = testTempDir(t, 'dsh-cete-test-')
  const chatRequests = []
  const agentPrompts = []
  const ctx = createMockCtx({
    llm: {
      listProviders: () => [{ id: 'mock-provider', name: 'Mock' }],
      listModels: async () => [{ provider: 'mock-provider', id: 'mock-1', name: 'Mock 1' }],
      resolveModelInfo: async () => ({ context: { contextWindow: 8192 } }),
      async *stream(opts) {
        chatRequests.push(opts.messages)
        yield { type: 'text-delta', index: 0, text: 'Alpha initial analysis' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
    agents: {
      async create(opts) {
        const listeners = new Map()
        const agent = {
          id: opts.sessionId,
          ctx: {
            on(event, fn) { listeners.set(event, fn); return () => listeners.delete(event) },
            get(k) {
              if (k === 'systemPrompt') return { section: () => () => {} }
              if (k === 'tools') return { restrict: () => () => {}, register: () => () => {} }
              return undefined
            },
          },
          followup(msg) {
            agentPrompts.push(msg.content.map(b => b.text).join(''))
          },
          async whenIdle() {
            listeners.get('session/event')?.(null, {
              type: 'assistant/message',
              data: { message: { content: [{ type: 'text', text: 'Worker checked code.' }] } },
            })
          },
          cancel() {},
        }
        await opts.setup?.(agent.ctx, agent)
        return { agent, async dispose() {} }
      },
    },
  })

  const store = new CeteStore(dir, { seedDefaults: false })
  const runtime = trackDisposable(t, new CeteRuntime(ctx, store))
  const botAlpha = store.saveBot({ name: 'Alpha', kind: 'bot', mode: 'chat' })
  const botBeta = store.saveBot({ name: 'Beta', kind: 'bot', mode: 'chat' })
  const botWorker = store.saveBot({ name: 'Worker', kind: 'bot', mode: 'agent', modelConfig: { source: 'dsh', maxTokens: 1024 } })
  const room = store.saveBot({
    name: 'Attribution Room',
    kind: 'room',
    memberIds: [botAlpha.id, botBeta.id, botWorker.id],
    roomMode: 'once',
  })

  // Seed an older bot message without senderId to ensure it is NOT mislabeled as self
  store.appendMessage(room.id, { role: 'bot', senderName: 'LegacyPeer', text: 'old note', status: 'done' })

  await runtime.ask({ botIdOrName: room.id, text: 'Audit the payment flow' })

  // Beta (2nd chat speaker) must NOT see Alpha or LegacyPeer as assistant/self, and must see original user task
  const betaMsgs = chatRequests[1]
  assert.ok(betaMsgs.every(m => m.role !== 'assistant'), 'peer replies must never be labeled as assistant/self')
  const betaJoined = betaMsgs.map(m => m.content.map(b => b.text).join('')).join('\n')
  assert.match(betaJoined, /\[Teammate LegacyPeer\]: old note/)
  assert.match(betaJoined, /\[Teammate Alpha\]: Alpha initial analysis/)
  assert.match(betaJoined, /Original user request:\nAudit the payment flow/)

  // Worker (3rd agent speaker) must see Original user request AND attributed peer replies
  assert.equal(agentPrompts.length, 1)
  assert.match(agentPrompts[0], /Original user request:\nAudit the payment flow/)
  assert.match(agentPrompts[0], /\[Teammate Alpha\]: Alpha initial analysis/)
  assert.doesNotMatch(agentPrompts[0], /User: \[Alpha\]/)

  // One copy fits with the prior decision and both peers. Charging twice erases all three.
  const task = 'CURRENT_TASK' + '文'.repeat(4200)
  await runtime.ask({ botIdOrName: room.id, text: task })
  assert.equal(agentPrompts[1].split(task).length, 2)
  assert.match(agentPrompts[1], /LegacyPeer\]: old note/)
  assert.match(agentPrompts[1], /\[Teammate Alpha\]: Alpha initial analysis/)
  assert.match(agentPrompts[1], /\[Teammate Beta\]: Alpha initial analysis/)
})

test('route errors stay per-speaker in rooms, DM budget & depth are bounded, cancellation & roundtable [PASS] emit clean events', async t => {
  const dir = testTempDir(t, 'dsh-cete-test-')
  const store = new CeteStore(dir, { seedDefaults: false })
  const brokenBot = store.saveBot({
    name: 'Broken',
    kind: 'bot',
    mode: 'chat',
    modelConfig: { source: 'custom', baseUrl: '', model: '' },
  })
  const healthyBot = store.saveBot({ name: 'Healthy', kind: 'bot', mode: 'chat' })
  const room = store.saveBot({
    name: 'Resilient Room',
    kind: 'room',
    memberIds: [brokenBot.id, healthyBot.id],
    roomMode: 'once',
  })

  const ctx = createMockCtx()
  const runtime = trackDisposable(t, new CeteRuntime(ctx, store))

  // 1. Route error on speaker 1 must not abort speaker 2 in a room
  const roomEvents = []
  const res = await runtime.ask({
    botIdOrName: room.id,
    text: 'check resilience',
    onEvent: ev => roomEvents.push(ev),
  })
  assert.equal(res.replies.length, 2)
  assert.equal(res.replies[0].senderName, 'Broken')
  assert.equal(res.replies[0].status, 'error')
  assert.equal(res.replies[1].senderName, 'Healthy')
  assert.equal(res.replies[1].status, 'done')
  assert.ok(roomEvents.some(e => e.type === 'bot-error' && e.botId === brokenBot.id))
  assert.ok(roomEvents.some(e => e.type === 'bot-done' && e.botId === healthyBot.id))
  assert.ok(roomEvents.some(e => e.type === 'run-done'))

  // 2. SSE route emits exactly one run-error on standalone failure (no duplicate)
  const routes = createCeteFetchRoutes(runtime)
  const sendRoute = routes.find(r => r.path === '/api/cete/send')
  const errRes = await sendRoute.fetch(new Request('http://127.0.0.1/api/cete/send', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ botId: brokenBot.id, text: 'fail once', stream: true }),
  }))
  const errSse = await errRes.text()
  const runErrorMatches = errSse.match(/"type":"run-error"/g) ?? []
  assert.equal(runErrorMatches.length, 1, 'SSE must emit exactly one run-error event')

  // 3. Cancellation preserves partial streamed text and marks message aborted
  let cancelRuntime
  const cancelCtx = createMockCtx({
    llm: {
      listProviders: () => [{ id: 'mock-provider', name: 'Mock' }],
      listModels: async () => [{ provider: 'mock-provider', id: 'mock-1', name: 'Mock 1' }],
      async *stream(opts) {
        yield { type: 'text-delta', index: 0, text: 'Partial output ' }
        await new Promise((resolvePromise) => {
          if (opts.signal?.aborted) return resolvePromise()
          opts.signal?.addEventListener('abort', () => resolvePromise(), { once: true })
        })
        yield { type: 'finish', reason: { kind: 'aborted', failure: { message: 'cancelled' } } }
      },
    },
  })
  cancelRuntime = trackDisposable(t, new CeteRuntime(cancelCtx, store))
  let activeRunId = ''
  await assert.rejects(
    () => cancelRuntime.ask({
      botIdOrName: healthyBot.id,
      text: 'long task',
      onEvent: (ev) => {
        if (ev.type === 'run-start') activeRunId = ev.runId
        if (ev.type === 'text-delta' && activeRunId) cancelRuntime.cancelRun(activeRunId)
      },
    }),
    (err) => err instanceof CeteError && err.code === 'CETE_ABORTED',
  )
  const lastHealthyMsg = store.getMessages(healthyBot.id, { limit: 5 }).at(-1)
  assert.equal(lastHealthyMsg?.status, 'aborted')
  assert.equal(lastHealthyMsg?.text, 'Partial output')

  // 4. Roundtable [PASS] emits bot-pass for live UI draft clearing
  let step = 0
  const passCtx = createMockCtx({
    llm: {
      listProviders: () => [{ id: 'mock-provider', name: 'Mock' }],
      listModels: async () => [{ provider: 'mock-provider', id: 'mock-1', name: 'Mock 1' }],
      async *stream() {
        step += 1
        yield { type: 'text-delta', index: 0, text: step === 1 ? 'Point 1' : '[PASS]' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  })
  const passRuntime = trackDisposable(t, new CeteRuntime(passCtx, store))
  const bot2 = store.saveBot({ name: 'Peer2', kind: 'bot', mode: 'chat' })
  const passRoom = store.saveBot({ name: 'PassRoom', kind: 'room', memberIds: [healthyBot.id, bot2.id], roomMode: 'roundtable', maxTurns: 6 })
  const passEvents = []
  await passRuntime.ask({ botIdOrName: passRoom.id, text: 'discuss', onEvent: ev => passEvents.push(ev) })
  assert.ok(passEvents.some(e => e.type === 'bot-pass'), 'roundtable [PASS] must emit bot-pass event')

  // 5. DM budget cap & recursion depth limit
  const dmAgent1 = store.saveBot({ name: 'DmAgent1', kind: 'bot', mode: 'agent' })
  const dmAgent2 = store.saveBot({ name: 'DmAgent2', kind: 'bot', mode: 'agent' })
  const dmRoom = store.saveBot({ name: 'DmRoom', kind: 'room', memberIds: [dmAgent1.id, dmAgent2.id], roomMode: 'once' })
  const registeredDmToolsByBot = new Map()
  const dmBudgetCtx = createMockCtx({
    agents: {
      async create(opts) {
        const listeners = new Map()
        const agent = {
          id: opts.sessionId,
          ctx: {
            on(event, fn) { listeners.set(event, fn); return () => listeners.delete(event) },
            get(k) {
              if (k === 'systemPrompt') return { section: () => () => {} }
              if (k === 'tools') return {
                restrict: () => () => {},
                register: (tool) => {
                  if (tool.name === 'cete_dm') registeredDmToolsByBot.set(opts.sessionId, tool)
                  return () => {}
                },
              }
              return undefined
            },
          },
          followup() {},
          async whenIdle() {
            listeners.get('session/event')?.(null, {
              type: 'assistant/message',
              data: { message: { content: [{ type: 'text', text: 'dm ok' }] } },
            })
          },
          cancel() {},
        }
        await opts.setup?.(agent.ctx, agent)
        return { agent, async dispose() {} }
      },
    },
  })
  const dmBudgetRuntime = trackDisposable(t, new CeteRuntime(dmBudgetCtx, store))
  await dmBudgetRuntime.ask({ botIdOrName: dmRoom.id, text: '@DmAgent1 start' })
  const rootDmTool = [...registeredDmToolsByBot.values()][0]
  assert.ok(rootDmTool)
  const beforeCount = registeredDmToolsByBot.size
  // Execute 4 DMs (exhausts MAX_DM_CALLS_PER_RUN = 4); nested DmAgent2 must NOT get cete_dm (depth bound)
  for (let i = 0; i < 4; i++) {
    const r = await rootDmTool.execute({ bot: 'DmAgent2', message: `ping ${i}` }, { signal: new AbortController().signal })
    assert.equal(r.reply, 'dm ok')
  }
  assert.equal(registeredDmToolsByBot.size, beforeCount, 'nested DM target must not receive cete_dm at max depth')
  // 5th DM must be rejected by budget guard
  await assert.rejects(
    () => rootDmTool.execute({ bot: 'DmAgent2', message: 'over budget' }, { signal: new AbortController().signal }),
    (err) => err instanceof CeteError && err.code === 'CETE_INVALID_ARGS',
  )
})

test('native DSH approval compatibility: parentSession forwarding, agent/error surfacing, and ApprovalError step detail', async t => {
  const dir = testTempDir(t, 'dsh-cete-test-')
  const seenMetas = []
  let mode = 'approval-denied'
  const ctx = createMockCtx({
    agents: {
      async create(opts) {
        seenMetas.push(opts.meta)
        const listeners = new Map()
        const agent = {
          id: opts.sessionId,
          ctx: {
            on(event, fn) { listeners.set(event, fn); return () => listeners.delete(event) },
            get(k) {
              if (k === 'systemPrompt') return { section: () => () => {} }
              if (k === 'tools') return { restrict: () => () => {}, register: () => () => {} }
              return undefined
            },
          },
          followup() {},
          async whenIdle() {
            const onEvent = listeners.get('session/event')
            if (mode === 'approval-denied') {
              onEvent?.(null, { type: 'tool/call', data: { callId: 'c1', name: 'bash', arguments: '{"cmd":"rm -rf"}' } })
              onEvent?.(null, {
                type: 'tool/result',
                data: {
                  message: { toolCallId: 'c1', isError: true, content: [] },
                  error: { name: 'ApprovalError', code: 'APPROVAL_REJECTED', reason: 'the user rejected tool "bash"' },
                },
              })
              onEvent?.(null, {
                type: 'assistant/message',
                data: { message: { content: [{ type: 'text', text: 'Stopped because user rejected approval.' }] } },
              })
            } else if (mode === 'acl') {
              onEvent(null, { type: 'tool/call', data: { callId: 'acl', name: 'pwsh', arguments: '{}' } })
              onEvent(null, {
                type: 'tool/result',
                data: {
                  message: { toolCallId: 'acl', isError: true, content: 'x'.repeat(600) },
                  error: { code: 'SANDBOX_PREPARATION_FAILED', message: 'SetNamedSecurityInfoW failed (Win32 5): grantWrite' },
                },
              })
              onEvent(null, { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'Done' }] } } })
            } else if (mode === 'turn-error') {
              onEvent?.(null, {
                type: 'turn/end',
                data: { turn: 1, reason: { kind: 'error', error: { message: 'Upstream 503' } } },
              })
            }
          },
          cancel() {},
        }
        await opts.setup?.(agent.ctx, agent)
        return { agent, async dispose() {} }
      },
    },
  })
  const store = new CeteStore(dir, { seedDefaults: false })
  const runtime = trackDisposable(t, new CeteRuntime(ctx, store))
  registerCeteTools(ctx, runtime)
  const bot = store.saveBot({ name: 'OpsBot', kind: 'bot', mode: 'agent' })

  // 1. cete_ask forwards exec.agent.id as parentSession for DSH native approval routing
  const askTool = ctx.registeredTools.find(t => t.name === 'cete_ask')
  const out = await askTool.execute(
    { bot: 'OpsBot', text: 'run task', wait: true },
    { signal: new AbortController().signal, agent: { id: 'parent-session-42' } },
  )
  assert.equal(out.status, 'done')
  assert.equal(seenMetas[0].parentSession, 'parent-session-42')
  assert.equal(seenMetas[0].delegationDepth, 1)
  const savedMsg = store.getMessages(bot.id, { limit: 5 }).at(-1)
  assert.equal(savedMsg?.steps?.[0]?.status, 'error')
  assert.match(savedMsg?.steps?.[0]?.resultPreview || '', /APPROVAL_REJECTED/)

  assert.equal(savedMsg.steps[0].permissionIssue, undefined)
  mode = 'acl'
  await runtime.ask({ botIdOrName: bot.id, text: 'show directory' })
  assert.equal(store.getMessages(bot.id, { limit: 5 }).at(-1).steps[0].permissionIssue, 'workspace')

  // 2. turn/end error must throw CETE_RUN_FAILED instead of silently returning empty completion
  mode = 'turn-error'
  await assert.rejects(
    () => runtime.ask({ botIdOrName: bot.id, text: 'trigger turn error' }),
    (err) => err instanceof CeteError && err.code === 'CETE_RUN_FAILED' && /Upstream 503/.test(err.message),
  )
})

test('conversation claims block same-target runs and history mutations across hosts', async t => {
  const dir = testTempDir(t, 'dsh-cete-test-')
  const gates = new Map()
  const streamStarted = new Map()
  const createGate = (key) => {
    let release
    const promise = new Promise((r) => { release = r })
    gates.set(key, { promise, release })
    let markStarted
    const started = new Promise((r) => { markStarted = r })
    streamStarted.set(key, { started, markStarted })
  }

  createGate('botA-1')
  createGate('botB-1')

  const ctx = createMockCtx({
    llm: {
      listProviders: () => [{ id: 'mock-provider', name: 'Mock' }],
      listModels: async () => [{ provider: 'mock-provider', id: 'mock-1', name: 'Mock 1' }],
      async *stream(opts) {
        const lastMsg = opts.messages.at(-1)
        const lastText = Array.isArray(lastMsg?.content)
          ? lastMsg.content.filter(b => b.type === 'text').map(b => b.text).join('')
          : ''
        const gate = gates.get(lastText)
        if (gate) {
          streamStarted.get(lastText)?.markStarted()
          await gate.promise
        }
        yield { type: 'text-delta', index: 0, text: `Reply: ${lastText}` }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  })

  const store = new CeteStore(dir, { seedDefaults: false })
  const runtime = trackDisposable(t, new CeteRuntime(ctx, store))
  const contender = trackDisposable(t, new CeteRuntime(ctx, new CeteStore(dir)))
  const routes = createCeteFetchRoutes(contender)
  const sendRoute = routes.find(r => r.path === '/api/cete/send')

  const botA = store.saveBot({ name: 'Alpha', kind: 'bot', mode: 'chat' })
  const botB = store.saveBot({ name: 'Beta', kind: 'bot', mode: 'chat' })

  // 1. Start a run on Bot A and wait until it is mid-flight
  const runAPromise = runtime.ask({ botIdOrName: botA.id, text: 'botA-1' })
  await streamStarted.get('botA-1').started
  afterTest(t, () => gates.get('botA-1').release())
  assert.equal(runtime.getActiveRunsCount(), 1)
  assert.equal(store.getMessages(botA.id, { limit: 10 }).length, 1)

  const prompt = store.getMessages(botA.id).at(-1)
  for (const path of ['/api/cete/messages-clear', '/api/cete/messages-delete', '/api/cete/bots-delete']) {
    const route = routes.find(candidate => candidate.path === path)
    const res = await route.fetch(new Request(`http://127.0.0.1${path}`, {
      method: 'POST',
      body: JSON.stringify({ botId: botA.name, id: botA.id, messageId: prompt.id }),
    }))
    assert.equal(res.status, 409, path)
  }
  assert.deepEqual(store.getMessages(botA.id), [prompt])

  // 2. Concurrent ask for the same target (by ID and by name) is rejected before any writes or events
  const tmpFile = join(dir, 'should-not-save.txt')
  writeFileSync(tmpFile, 'unwritten', 'utf8')
  const rejectedEvents = []
  await assert.rejects(
    () => runtime.ask({
      botIdOrName: botA.name,
      text: 'botA-conflict',
      files: [tmpFile],
      onEvent: ev => rejectedEvents.push(ev),
    }),
    (err) => err instanceof CeteError && err.code === 'CETE_RUN_ACTIVE',
  )
  assert.deepEqual(rejectedEvents, [], 'rejected concurrent ask must not emit events')
  assert.equal(store.getMessages(botA.id, { limit: 10 }).length, 1, 'rejected concurrent ask must not append user message')
  assert.deepEqual(readdirSync(join(dir, 'attachments')), [], 'rejected concurrent ask must not persist file attachments')

  // 3. HTTP /api/cete/send returns 409 JSON for both stream:false and stream:true
  for (const stream of [false, true]) {
    const res = await sendRoute.fetch(new Request('http://127.0.0.1/api/cete/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ botId: botA.id, text: `http-conflict-${stream}`, stream }),
    }))
    assert.equal(res.status, 409, `expected HTTP 409 for stream=${stream}`)
    const body = await res.json()
    assert.equal(body.ok, false)
    assert.equal(body.code, 'CETE_RUN_ACTIVE')
  }
  assert.equal(store.getMessages(botA.id, { limit: 10 }).length, 1)

  // 4. Distinct-target concurrency is preserved (Bot B runs concurrently while Bot A is active)
  const runBPromise = runtime.ask({ botIdOrName: botB.id, text: 'botB-1' })
  await streamStarted.get('botB-1').started
  assert.equal(runtime.getActiveRunsCount(), 2)

  gates.get('botB-1').release()
  const resB = await runBPromise
  assert.equal(resB.replies[0].text, 'Reply: botB-1')
  assert.equal(runtime.getActiveRunsCount(), 1)

  gates.get('botA-1').release()
  const resA = await runAPromise
  assert.equal(resA.replies[0].text, 'Reply: botA-1')
  assert.equal(runtime.getActiveRunsCount(), 0)

  // 5. After Bot A finishes, a subsequent run on Bot A succeeds
  const resA2 = await contender.ask({ botIdOrName: botA.id, text: 'botA-2' })
  assert.equal(resA2.replies[0].text, 'Reply: botA-2')
  assert.equal(runtime.getActiveRunsCount(), 0)

  // 6. Already-aborted signal rejects before side effects
  const abortedCtrl = new AbortController()
  abortedCtrl.abort(new Error('already cancelled'))
  const abortedEvents = []
  const beforeAbortCount = store.getMessages(botB.id, { limit: 20 }).length
  await assert.rejects(
    () => runtime.ask({
      botIdOrName: botB.id,
      text: 'should-not-write',
      files: [tmpFile],
      signal: abortedCtrl.signal,
      onEvent: ev => abortedEvents.push(ev),
    }),
    (err) => err instanceof CeteError && err.code === 'CETE_ABORTED',
  )
  assert.deepEqual(abortedEvents, [])
  assert.equal(store.getMessages(botB.id, { limit: 20 }).length, beforeAbortCount)
  assert.equal(runtime.getActiveRunsCount(), 0)

  // 7. Persistence failure (appendMessage throws) must not leak activeRuns or emit run-error
  const origAppend = store.appendMessage.bind(store)
  const persistErrEvents = []
  store.appendMessage = () => {
    throw new Error('disk full')
  }
  try {
    await assert.rejects(
      () => runtime.ask({
        botIdOrName: botB.id,
        text: 'persist-fail',
        onEvent: ev => persistErrEvents.push(ev),
      }),
      /disk full/,
    )
  } finally {
    store.appendMessage = origAppend
  }
  assert.deepEqual(persistErrEvents, [], 'no run-error should be emitted when run-start never fired')
  assert.equal(runtime.getActiveRunsCount(), 0, 'activeRuns must not leak when appendMessage throws')

  // 8. A failed run-start observer must not change the result or leak activeRuns.
  const startThrowEvents = []
  const observed = await runtime.ask({
    botIdOrName: botB.id,
    text: 'start-throw',
    onEvent: ev => {
      startThrowEvents.push(ev.type)
      if (ev.type === 'run-start') throw new Error('listener crashed')
    },
  })
  assert.equal(observed.replies[0].text, 'Reply: start-throw')
  assert.equal(startThrowEvents.at(0), 'run-start')
  assert.equal(startThrowEvents.at(-1), 'run-done')
  assert.ok(!startThrowEvents.includes('run-error'))
  assert.equal(runtime.getActiveRunsCount(), 0, 'activeRuns must not leak when run-start throws')

  // Target remains usable after both error cases
  const recovered = await runtime.ask({ botIdOrName: botB.id, text: 'recovered' })
  assert.equal(recovered.replies[0].text, 'Reply: recovered')
  assert.equal(runtime.getActiveRunsCount(), 0)
})

test('bot team activity route returns bounded, deterministic, read-only room replies with deleted membership safety', async t => {
  const dir = testTempDir(t, 'dsh-cete-test-')
  const ctx = createMockCtx()
  const store = new CeteStore(dir, { seedDefaults: false })
  const runtime = trackDisposable(t, new CeteRuntime(ctx, store))
  const routes = createCeteFetchRoutes(runtime)
  const activityRoute = routes.find(r => r.path === '/api/cete/bot-team-activity')
  assert.ok(activityRoute, 'bot-team-activity route must be registered')

  const alpha = store.saveBot({ name: 'Alpha', kind: 'bot', mode: 'chat' })
  const beta = store.saveBot({ name: 'Beta', kind: 'bot', mode: 'chat' })
  const ghostOld = store.saveBot({ name: 'Ghost', kind: 'bot', mode: 'chat' })

  const roomA = store.saveBot({ name: 'Room A', kind: 'room', memberIds: [alpha.id, beta.id, ghostOld.id] })
  const roomB = store.saveBot({ name: 'Room B', kind: 'room', memberIds: [alpha.id, beta.id] })
  const roomDeleted = store.saveBot({ name: 'Room Deleted', kind: 'room', memberIds: [alpha.id] })

  // Seed room histories (including legacy message without senderId, tool steps with cete_dm, and same-timestamp tie)
  store.appendMessage(roomA.id, { role: 'user', text: 'user prompt', status: 'done', timestampMs: 1000 })
  store.appendMessage(roomA.id, {
    role: 'bot',
    senderId: alpha.id,
    senderName: alpha.name,
    text: 'Alpha in Room A (with dm step)',
    steps: [{ callId: 'c1', name: 'cete_dm', argsPreview: '{"bot":"Beta","message":"secret"}', status: 'done', resultPreview: 'private', startedAtMs: 1010 }],
    status: 'done',
    timestampMs: 2000,
  })
  store.appendMessage(roomA.id, {
    role: 'bot',
    senderName: 'Ghost', // A legacy reply cannot be attributed by display name alone.
    text: 'Old Ghost reply without senderId',
    status: 'done',
    timestampMs: 1500,
  })
  store.appendMessage(roomA.id, {
    role: 'bot',
    senderId: beta.id,
    senderName: beta.name,
    text: 'Beta in Room A',
    status: 'done',
    timestampMs: 2500,
  })
  store.appendMessage(roomA.id, {
    role: 'bot',
    senderId: ghostOld.id,
    senderName: ghostOld.name,
    text: 'Old Ghost reply',
    status: 'done',
    timestampMs: 2600,
  })
  store.appendMessage(roomB.id, {
    role: 'bot',
    senderId: alpha.id,
    senderName: alpha.name,
    text: 'Alpha in Room B (newest)',
    replyToBotName: 'Beta',
    status: 'done',
    timestampMs: 3000,
  })
  store.appendMessage(roomDeleted.id, {
    role: 'bot',
    senderId: alpha.id,
    senderName: alpha.name,
    text: 'Alpha in deleted room',
    status: 'done',
    timestampMs: 4000,
  })

  // Direct 1:1 DM history on Alpha must never appear in team activity
  store.appendMessage(alpha.id, {
    role: 'user',
    dmFromBotId: beta.id,
    dmFromBotName: beta.name,
    text: 'internal DM',
    status: 'done',
    timestampMs: 5000,
  })

  // Delete roomDeleted, remove alpha from roomA membership, and delete ghostOld then recreate a new bot named Ghost
  store.deleteBot(roomDeleted.id)
  store.saveBot({ id: roomA.id, name: roomA.name, kind: 'room', memberIds: [beta.id, ghostOld.id] })
  store.deleteBot(ghostOld.id)
  const ghostNew = store.saveBot({ name: 'Ghost', kind: 'bot', mode: 'chat' })
  store.saveBot({ id: roomA.id, name: roomA.name, kind: 'room', memberIds: [beta.id, ghostNew.id] })

  // 1. Alpha sees its own replies newest first, including replies from rooms it has left.
  const alphaRes = await activityRoute.fetch(
    new Request(`http://127.0.0.1/api/cete/bot-team-activity?botId=${encodeURIComponent(alpha.id)}&limit=10`),
  )
  assert.equal(alphaRes.status, 200)
  const alphaJson = await alphaRes.json()
  assert.equal(alphaJson.ok, true)
  assert.equal(alphaJson.total, 2)
  assert.equal(alphaJson.hasMore, false)
  assert.deepEqual(
    alphaJson.items.map(i => ({ roomId: i.roomId, text: i.text, isCurrentMember: i.isCurrentMember })),
    [
      { roomId: roomB.id, text: 'Alpha in Room B (newest)', isCurrentMember: true },
      { roomId: roomA.id, text: 'Alpha in Room A (with dm step)', isCurrentMember: false },
    ],
  )
  assert.equal('steps' in alphaJson.items[1], false, 'internal tool/DM steps must not be exposed')

  // 2. Bounded limit works and sets hasMore accurately
  const boundedRes = await activityRoute.fetch(
    new Request(`http://127.0.0.1/api/cete/bot-team-activity?botId=${encodeURIComponent(alpha.id)}&limit=1`),
  )
  const boundedJson = await boundedRes.json()
  assert.equal(boundedJson.items.length, 1)
  assert.equal(boundedJson.total, 2)
  assert.equal(boundedJson.hasMore, true)
  assert.equal(boundedJson.items[0].roomId, roomB.id)

  // 3. Re-created bot with same name must NOT inherit deleted member's replies
  const ghostRes = await activityRoute.fetch(
    new Request(`http://127.0.0.1/api/cete/bot-team-activity?botId=${encodeURIComponent(ghostNew.id)}`),
  )
  const ghostJson = await ghostRes.json()
  assert.equal(ghostJson.items.length, 0)

  // 4. Rejects room targets (no aggregation in room view) and missing/deleted bots
  const roomErr = await activityRoute.fetch(
    new Request(`http://127.0.0.1/api/cete/bot-team-activity?botId=${encodeURIComponent(roomA.id)}`),
  )
  assert.equal(roomErr.status, 400)
  const notFoundErr = await activityRoute.fetch(
    new Request(`http://127.0.0.1/api/cete/bot-team-activity?botId=${encodeURIComponent(ghostOld.id)}`),
  )
  assert.equal(notFoundErr.status, 404)

  // 5. Canonical bot 1:1 history was never mutated
  const alphaDirect = store.getMessages(alpha.id, { limit: 20 })
  assert.equal(alphaDirect.length, 1)
  assert.equal(alphaDirect[0].text, 'internal DM')
})

test('custom model credentials are scoped to their configured endpoint', async t => {
  const dir = testTempDir(t, 'dsh-cete-test-')
  const seen = []
  const server = createServer((req, res) => {
    seen.push({ url: req.url, authorization: req.headers.authorization })
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  afterTest(t, () => new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve())
    server.closeAllConnections()
  }))
  const origin = 'http://127.0.0.1:' + server.address().port
  const authorized = origin + '/first'
  const other = origin + '/second'
  const bindingName = 'CETE_TEST_PROVIDER_KEY'
  const savedEnv = { CETE_MODEL_ENV_BINDINGS: process.env.CETE_MODEL_ENV_BINDINGS, [bindingName]: process.env[bindingName] }
  afterTest(t, () => {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  process.env[bindingName] = 'test-host-key'
  process.env.CETE_MODEL_ENV_BINDINGS = JSON.stringify({ [bindingName]: authorized })

  const store = new CeteStore(dir)
  const runtime = trackDisposable(t, new CeteRuntime(createMockCtx(), store))
  let bot = store.saveBot({
    name: 'Credential Test',
    modelConfig: { source: 'custom', model: 'fixture', baseUrl: authorized, apiKey: 'test-local-key', apiKeyEnv: bindingName },
  })
  const save = modelConfig => {
    bot = store.saveBot({ id: bot.id, name: bot.name, modelConfig })
    return bot.modelConfig
  }
  const ask = () => runtime.ask({ botIdOrName: bot.id, text: 'test' })

  assert.equal(save({ baseUrl: authorized + '/' }).apiKey, 'test-local-key')
  await ask()
  assert.deepEqual(seen.at(-1), { url: '/first/chat/completions', authorization: 'Bearer test-local-key' })
  assert.equal(save({ clearApiKey: true }).apiKey, undefined)
  await ask()
  assert.equal(seen.at(-1).authorization, 'Bearer test-host-key')

  assert.equal(save({ baseUrl: other, apiKeyEnv: bindingName }).apiKeyEnv, undefined)
  await ask()
  assert.deepEqual(seen.at(-1), { url: '/second/chat/completions', authorization: undefined })
  save({ apiKeyEnv: bindingName })
  const count = seen.length
  await assert.rejects(ask, /not bound to this endpoint/)
  assert.equal(seen.length, count, 'unauthorized environment reference must fail before network I/O')

  save({ baseUrl: authorized, apiKey: 'replacement' })
  assert.equal(save({ baseUrl: other }).apiKey, undefined)
  await ask()
  assert.equal(seen.at(-1).authorization, undefined)
})

test('history cursor pages are exclusive and remain stable when a message arrives', t => {
  const dir = testTempDir(t, 'dsh-cete-test-')
  const store = new CeteStore(dir)
  const bot = store.saveBot({ name: 'Paging test' })
  for (let i = 1; i <= 8; i++) store.appendMessage(bot.id, { role: 'user', text: String(i) })
  const last = store.getMessagePage(bot.id, { limit: 3 })
  assert.deepEqual(last.messages.map(m => m.seq), [6, 7, 8])
  assert.equal(last.hasMore, true)
  store.appendMessage(bot.id, { role: 'user', text: 'new' })
  const previous = store.getMessagePage(bot.id, { limit: 3, beforeSeq: last.messages[0].seq })
  assert.deepEqual(previous.messages.map(m => m.seq), [3, 4, 5])
  assert.equal(previous.hasMore, true)
  const first = store.getMessagePage(bot.id, { limit: 3, beforeSeq: previous.messages[0].seq })
  assert.deepEqual(first.messages.map(m => m.seq), [1, 2])
  assert.equal(first.hasMore, false)
})

test('Butler creates a specialized team without transferring project context into reusable roles or overwriting custom prompts', async t => {
  const dir = testTempDir(t, 'cete-butler-roles-')
  const ctx = createMockCtx()
  let language = 'zh'
  const store = new CeteStore(dir, { language: () => language })
  const runtime = trackDisposable(t, new CeteRuntime(ctx, store))
  registerCeteTools(ctx, runtime)
  const manage = ctx.registeredTools.find(tool => tool.name === 'cete_bot_manage')
  const invoke = args => manage.execute(args, { signal: new AbortController().signal })
  const create = async (name, roleTemplate, extra) => {
    await invoke({ action: 'create', name, roleTemplate, ...extra })
    return store.requireBot(name)
  }
  const lead = await create('Lead', 'coordinator')
  const dev = await create('Migration', 'developer', { systemPrompt: 'Preserve database constraints.' })
  const reviewer = await create('Audit', 'reviewer', { mode: 'chat', description: 'Inspect supplied diffs.' })
  assert.equal(lead.mode, 'chat')
  assert.equal(dev.mode, 'agent')
  assert.match(dev.systemPrompt, /根因[\s\S]*Preserve database constraints/)
  assert.equal(reviewer.mode, 'chat')
  assert.equal(reviewer.description, 'Inspect supplied diffs.')
  assert.match(reviewer.systemPrompt, /不修改文件/)
  language = 'en'
  const editor = await create('Copy editor', 'editor')
  assert.equal(editor.mode, 'chat')
  assert.doesNotMatch(editor.systemPrompt + editor.description, /\p{Script=Han}/u)
  const members = [lead.id, dev.id, reviewer.id]
  await invoke({ action: 'create', kind: 'room', name: 'Migration review', memberIds: members,
    roomMode: 'coordinator', channelMemory: 'Freeze schema at revision 41.' })
  const room = store.requireBot('Migration review')
  assert.deepEqual(room.memberIds, members)
  assert.equal(room.channelMemory, 'Freeze schema at revision 41.')
  await assert.rejects(async () => invoke({ action: 'update', id: dev.id, roleTemplate: 'editor' }), /新建智能体/)
  await invoke({ action: 'update', id: dev.id, name: 'Migration engineer' })
  store.saveBot({ id: 'bot-assistant', name: 'My Butler', systemPrompt: 'Custom creation rules' })
  const reopened = new CeteStore(dir)
  assert.equal(reopened.requireBot(dev.id).systemPrompt, dev.systemPrompt)
  assert.equal(reopened.requireBot('bot-assistant').systemPrompt, 'Custom creation rules')
  assert.ok(members.every(id => !reopened.requireBot(id).channelMemory))
  await assert.rejects(runtime.draftTeam('Do not send sk-' + 'a'.repeat(36), true, new AbortController().signal), /凭据/)
})
