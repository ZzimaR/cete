import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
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
  registerCeteTools,
  resolveRoomMentionedMembers,
} from '../lib/index.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function createTempDir() {
  return mkdtempSync(join(tmpdir(), 'dsh-cete-test-'))
}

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

test('package manifest & cordis.patch.yml match DSH bundle/client contract', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  assert.equal(pkg.name, 'dsh-cete')
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh?.client?.platform, 'web')
  assert.equal(pkg.exports?.['./client'], './lib/client.js')
  assert.ok(pkg.engines?.dsh, 'engines.dsh must be declared for dsh plugin add')
  const patch = readFileSync(join(ROOT, 'cordis.patch.yml'), 'utf8')
  assert.match(patch, /id:\s*cete/)
  assert.match(patch, /name:\s*dsh-cete/)
  assert.ok(Config, 'Schemastery Config schema must be exported')
})

test('CeteStore seeds starter entries, redacts secrets, and manages history & attachments', () => {
  const dir = createTempDir()
  try {
    const store = new CeteStore(dir)
    const initial = store.listPublicBots()
    assert.ok(initial.length >= 2, 'should seed starter bots and room')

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
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CeteRuntime runs DSH chat turns, room @mentions, custom OpenAI SSE, agent mode, and ctx.jobs', async () => {
  const dir = createTempDir()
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
    const runtime = new CeteRuntime(ctx, store)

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
    assert.deepEqual(agentRestrictions, [{ deny: ['cete_ask', 'cete_ask_team', 'cete_bot_manage'] }])

    // 4. Room targeted @mention vs broadcast
    assert.deepEqual(resolveRoomMentionedMembers('问一下 @Beta 这个怎么看', [botA, botB]).map(b => b.name), ['Beta'])
    const roomTargeted = await runtime.ask({ botIdOrName: room.id, text: '@Beta 请回答' })
    assert.equal(roomTargeted.replies.length, 1)
    assert.equal(roomTargeted.replies[0].senderName, 'Beta')

    const roomAll = await runtime.ask({ botIdOrName: room.id, text: '大家怎么看？' })
    assert.equal(roomAll.replies.length, 2)

    // 5. Background ctx.jobs dispatch
    const bg = runtime.tryStartBackgroundJob({ botIdOrName: botA.id, text: 'async task' })
    assert.ok(bg?.jobId)
    const outcome = await startedJobs[0].hooks.done
    assert.equal(outcome.status, 'completed')
    assert.match(outcome.result, /Echo\(mock-1\): async task/)
  } finally {
    customServer?.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('all 8 cete_* tools execute cleanly and produce structured outputs & presentationMeta', async () => {
  const dir = createTempDir()
  try {
    const ctx = createMockCtx()
    const store = new CeteStore(dir)
    const runtime = new CeteRuntime(ctx, store)
    registerCeteTools(ctx, runtime)

    assert.equal(ctx.registeredTools.length, 8)
    const byName = new Map(ctx.registeredTools.map(t => [t.name, t]))

    const status = await byName.get('cete_status').execute({}, { signal: new AbortController().signal })
    assert.equal(status.ok, true)
    assert.ok(status.botsCount >= 2)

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
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Connection Fetch routes serve JSON, SSE streaming, and safe SVG attachment headers', async () => {
  const dir = createTempDir()
  try {
    const ctx = createMockCtx()
    const store = new CeteStore(dir)
    const runtime = new CeteRuntime(ctx, store)
    const routes = createCeteFetchRoutes(runtime)
    const byPath = new Map(routes.map(r => [r.path, r]))

    assert.equal(routes.length, 10)

    const statusRes = await byPath.get('/api/cete/status').fetch(new Request('http://127.0.0.1/api/cete/status'))
    assert.equal(statusRes.status, 200)
    const statusJson = await statusRes.json()
    assert.equal(statusJson.ok, true)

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
    const bots = store.listBots().filter(b => b.kind === 'bot')
    const sendRes = await byPath.get('/api/cete/send').fetch(new Request('http://127.0.0.1/api/cete/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ botId: bots[0].id, text: 'hello sse', stream: true }),
    }))
    assert.equal(sendRes.status, 200)
    assert.match(sendRes.headers.get('content-type') || '', /text\/event-stream/)
    const sseText = await sendRes.text()
    assert.match(sseText, /"type":"run-start"/)
    assert.match(sseText, /"type":"text-delta"/)
    assert.match(sseText, /"type":"run-done"/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('smart route selection falls back from unavailable deepseek-official to signed-in deepseek-account', async () => {
  const dir = createTempDir()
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
    const runtime = new CeteRuntime(ctx, store)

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
    rmSync(dir, { recursive: true, force: true })
  }
})

test('lib/client.js loads via window.__ModuleLoader__ and registers all DSH UI slots', () => {
  const code = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')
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
  assert.equal(toolViews.length, 8)
})

test('Room @relay handoff, maxTurns cap, roundtable [PASS], and Agent cete_dm with cycle guard', async () => {
  const dir = createTempDir()
  try {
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

    // 2. Relay mode: Alpha -> @Beta -> @Alpha ping-pong capped by maxTurns=3
    let turnCount = 0
    const systemsSeen = []
    const relayCtx = createMockCtx({
      llm: {
        listProviders: () => [{ id: 'mock-provider', name: 'Mock' }],
        listModels: async () => [{ provider: 'mock-provider', id: 'mock-1', name: 'Mock 1' }],
        async *stream(opts) {
          turnCount += 1
          systemsSeen.push(opts.system || '')
          const isAlpha = (opts.system || '').includes('You are Alpha.')
          const reply = isAlpha ? `Alpha turn ${turnCount}, over to @Beta` : `Beta turn ${turnCount}, back to @Alpha`
          yield { type: 'text-delta', index: 0, text: reply }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      },
    })
    const relayRuntime = new CeteRuntime(relayCtx, store)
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
    assert.equal(relayRes.replies.length, 3, 'relay should stop at maxTurns=3')
    assert.equal(relayRes.replies[0].senderName, 'Alpha')
    assert.deepEqual(relayRes.replies[0].mentionedBotNames, ['Beta'])
    assert.equal(relayRes.replies[1].senderName, 'Beta')
    assert.equal(relayRes.replies[1].replyToBotName, 'Alpha')
    assert.equal(relayRes.replies[2].senderName, 'Alpha')
    assert.equal(relayRes.replies[2].replyToBotName, 'Beta')
    assert.ok(events.some(e => e.type === 'queue-update'), 'should emit queue-update events')
    assert.match(systemsSeen[0], /Alpha \(Chat, you\): 架构师/, 'roomHint should include full roster & descriptions')
    assert.match(systemsSeen[0], /Beta \(Chat\): 评审员/)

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
    const rtRuntime = new CeteRuntime(rtCtx, store)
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
    const dmRuntime = new CeteRuntime(dmCtx, store)
    const agentRoom = store.saveBot({
      name: 'Agent Room',
      kind: 'room',
      memberIds: [botAgent.id, botA.id],
      roomMode: 'relay',
    })
    await dmRuntime.ask({ botIdOrName: agentRoom.id, text: '@Worker 请先私下问下 Alpha' })
    assert.match(capturedSystem, /\[Room Context\]/, 'Agent mode in a room must receive roomHint')
    assert.match(capturedSystem, /Alpha \(Chat\): 架构师/)
    assert.ok(registeredDmTool, 'Agent mode should have scoped cete_dm tool mounted')

    // Execute cete_dm to Alpha
    const dmReply = await registeredDmTool.execute({ bot: 'Alpha', message: '帮我确认一下接口' }, { signal: new AbortController().signal })
    assert.equal(dmReply.targetName, 'Alpha')
    assert.match(dmReply.reply, /来自同事 Worker 的私信/)

    // Verify Alpha's persisted history records dmFromBotName
    const alphaMsgs = store.getMessages(botA.id, { limit: 10 })
    assert.ok(alphaMsgs.some(m => m.dmFromBotName === 'Worker'), 'DM should be attributed to Worker in Alpha history')

    // Self-DM and room-DM must be rejected
    await assert.rejects(
      () => registeredDmTool.execute({ bot: 'Worker', message: 'self' }, { signal: new AbortController().signal }),
      (err) => err instanceof CeteError && err.code === 'CETE_INVALID_ARGS',
    )
    await assert.rejects(
      () => registeredDmTool.execute({ bot: agentRoom.id, message: 'room' }, { signal: new AbortController().signal }),
      (err) => err instanceof CeteError && err.code === 'CETE_INVALID_ARGS',
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('reasoningEffort metadata is resolved, persisted, and forwarded to DSH chat & agent calls', async () => {
  const dir = createTempDir()
  try {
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
              { id: 'low', name: '低' },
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
    const runtime = new CeteRuntime(ctx, store)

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
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
