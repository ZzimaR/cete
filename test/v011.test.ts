import { afterTest, testTempDir } from './fixtures/cleanup.ts'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { CeteRuntime, CeteStore, createCeteFetchRoutes } from '../packages/core/src/host.ts'

function fixture(t: TestContext) {
  const dir = testTempDir(t, 'cete-v011-test-')
  const store = new CeteStore(dir)
  return { dir, store }
}

test('history search covers older pages and clear and stays scoped to the requested conversation', t => {
  const { store } = fixture(t)
  store.openStarter('bot-scribe')
  const [first, second] = store.listBots()
  assert.ok(first && second)
  store.appendMessage(first.id, { text: 'The answer is TIDE-47', role: 'user', status: 'done' })
  for (let i = 1; i <= 100; i++) store.appendMessage(first.id, { text: `Unrelated message ${i}`, role: 'bot', status: 'done' })
  store.appendMessage(second.id, { text: 'TIDE-47 is a shared fixture', role: 'user', status: 'done' })
  assert.equal(store.searchHistory('tide-47').length, 2)
  assert.equal(store.searchHistory('tide-47', first.id).at(0)?.seq, 1)
  assert.equal(store.listPublicBots().find(item => item.id === first.id)?.messageCount, 101)
  store.clearMessages(first.id)
  assert.equal(store.listPublicBots().find(item => item.id === first.id)?.messageCount, 0)
  assert.deepEqual(store.searchHistory('tide-47', first.id), [])
})

test('a previewed team writes all roles together and a conflicting name writes none', t => {
  const { store } = fixture(t)
  const draft = {
    name: 'Release team', description: 'Weekly project team',
    channelMemory: 'Keep the release reproducible.',
    roles: [
      { name: 'RD fixture', mode: 'agent' as const, description: 'Writes the module', systemPrompt: 'Verify changes.' },
      { name: 'QA fixture', mode: 'agent' as const, description: 'Checks the module', systemPrompt: 'Independently verify.' },
    ],
  }
  const saved = store.saveTeamDraft(draft)
  assert.deepEqual(saved[2]?.memberIds, [saved[0]?.id, saved[1]?.id])
  assert.equal(saved[2]?.channelMemory, draft.channelMemory)
  assert.ok(!('roomMode' in saved[2]!))
  assert.ok(saved.slice(0, 2).every(role => !role.channelMemory && !role.systemPrompt.includes('release reproducible')))
  const number = store.listBots().length
  assert.throws(() => store.saveTeamDraft({
    ...draft,
    name: 'Duplicate test',
    roles: [{ ...draft.roles[0]!, name: 'Would have been created' }, draft.roles[1]!],
  }), /already exists/)
  assert.equal(store.listBots().length, number)
})

test('manual runs record a failed outcome when the host has no model and stop persisting duplicates', async t => {
  const { dir, store } = fixture(t)
  const runtime = new CeteRuntime({ get() { return undefined } } as never, store)
  const routes = createCeteFetchRoutes(runtime)
  const schedules = routes.find(route => route.path === '/api/cete/schedules')
  assert.ok(schedules)
  const get = async () => (await schedules.fetch(new Request('http://localhost/api/cete/schedules'))).json()
  const post = async (body: unknown) => schedules.fetch(new Request('http://localhost/api/cete/schedules', { method: 'POST', body: JSON.stringify(body) }))
  const target = store.listBots()[0]!
  try {
    const invalid = await post({ action: 'save', task: { name: 'fixture', botId: target.id, prompt: 'Say TIDE', intervalMinutes: 2 } })
    assert.equal(invalid.status, 400)
    assert.ok((await post({ action: 'save', task: { name: 'fixture', botId: target.id, prompt: 'Say TIDE', intervalMinutes: 5, enabled: false } })).ok)
    const id = (await get()).tasks[0].id
    assert.ok((await post({ action: 'run', id })).ok)
    const deadline = Date.now() + 20_000
    let data = await get()
    while (data.runs[0].status === 'running' && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 30))
      data = await get()
    }
    assert.equal(data.runs[0].status, 'failed')
    assert.equal(data.runs[0].taskId, id)
    assert.ok(data.runs[0].conversationRunId)
    assert.equal(data.runs.length, 1)
    assert.equal(new CeteStore(dir).getMessages(target.id).filter(item => item.role === 'user').length, 1)
    assert.ok((await post({ action: 'remove', id })).ok)
    assert.equal((await get()).tasks.length, 0)
    assert.equal((await get()).runs.length, 1)
  } finally {
    runtime.dispose()
  }
})

test('overdue schedules coalesce missed intervals and an active claim prevents duplicate runs', async t => {
  const { store } = fixture(t)
  const ctx = { get() { return undefined } } as never
  const primary = new CeteRuntime(ctx, store)
  const contender = new CeteRuntime(ctx, store)
  let now = 1_800_000_000_000
  t.mock.method(Date, 'now', () => now)
  try {
    const bot = store.listBots()[0]!
    const task = primary.schedules.save({ name: 'Clock test', prompt: 'Check tomorrow’s sample', botId: bot.id, intervalMinutes: 5, enabled: true })
    assert.equal(primary.schedules.tick(), undefined)
    now += 30 * 60_000
    assert.ok(primary.schedules.tick())
    assert.equal(contender.schedules.tick(), undefined)
    const deadline = performance.now() + 20_000
    while (primary.schedules.list().runs[0]?.status === 'running' && performance.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 15))
    }
    const state = primary.schedules.list()
    assert.equal(state.runs.length, 1)
    assert.equal(state.runs[0]?.taskId, task.id)
    assert.equal(state.tasks[0]?.nextAtMs, now + 5 * 60_000)
    assert.equal(primary.schedules.tick(), undefined)
  } finally {
    primary.dispose()
    contender.dispose()
  }
})

test('a cold store invalidates the on-disk history summary after a different store writes', t => {
  const { dir, store } = fixture(t)
  const bot = store.listBots()[0]!
  store.appendMessage(bot.id, { text: 'first', status: 'done', role: 'user' })
  const cold = new CeteStore(dir)
  assert.equal(cold.getMessageCount(bot.id), 1)
  store.appendMessage(bot.id, { text: 'second', status: 'done', role: 'user' })
  assert.equal(cold.getMessageCount(bot.id), 2)
  assert.equal(cold.listPublicBots().find(item => item.id === bot.id)?.lastMessagePreview, 'second')
})

test('the tool catalog shows names and descriptions and omits Cete internals', t => {
  const { store } = fixture(t)
  const ctx = {
    get(key: string) {
      if (key === 'tools') return { getAll: () => [
        { name: 'sample_report', description: 'Read an external sample report', run() {} },
        { name: 'cete_ask' },
      ] }
    },
  } as never
  const runtime = new CeteRuntime(ctx, store)
  afterTest(t, () => runtime.dispose())
  assert.deepEqual(runtime.listTools(), [{ name: 'sample_report', description: 'Read an external sample report' }])
})

test('sync cursor detects clear, sequence reuse and a gap larger than a page', t => {
  const { store } = fixture(t)
  const id = store.listBots()[0]!.id
  const add = (text: string) => store.appendMessage(id, { role: 'user', text, status: 'done' })
  const first = add('first')
  const sync = () => store.getMessagePage(id, { cursorId: first.id, limit: 2 })
  assert.deepEqual(sync().messages, [])
  const second = add('second')
  assert.deepEqual(sync().messages, [second])
  add('third')
  add('fourth')
  assert.equal(sync().reset, true)
  assert.equal(sync().hasMore, true)
  store.clearMessages(id)
  assert.equal(sync().reset, true)
  assert.deepEqual(sync().messages, [])
  const replacement = add('replacement')
  assert.equal(replacement.seq, first.seq)
  assert.deepEqual(sync().messages, [replacement])
  assert.equal(sync().reset, true)
})

test('scheduled team run reports partial success with failed speaker', async t => {
  const { store } = fixture(t)
  const runtime = new CeteRuntime({ get() { return undefined } } as never, store)
  afterTest(t, () => runtime.dispose())
  const room = store.openStarter('room-council')
  t.mock.method(runtime, 'ask', async () => ({ replies: [
    { status: 'done', senderName: 'Orca' },
    { status: 'error', senderName: 'Moby', error: '未收到任何回复' },
  ] }))
  const task = runtime.schedules.save({ name: 'Mixed', prompt: 'Review', botId: room.id, intervalMinutes: 5, enabled: false })
  runtime.schedules.tick(task.id)
  await new Promise(resolve => setImmediate(resolve))
  const run = runtime.schedules.list().runs[0]!
  assert.equal(run.status, 'partial')
  assert.equal(run.detail, '1 succeeded, 1 failed, 0 aborted. Failed agents: Moby. Reason: 未收到任何回复')
  assert.deepEqual(run.notice?.params?.reason, { key: '. Reason: {reason}', params: { reason: '未收到任何回复' } })
})

test('disposing a host releases its active schedule claim for the next host', async t => {
  const { store } = fixture(t)
  const ctx = { get() { return undefined } } as never
  const primary = new CeteRuntime(ctx, store)
  afterTest(t, () => primary.dispose())
  const next = new CeteRuntime(ctx, store)
  afterTest(t, () => next.dispose())
  t.mock.method(primary, 'ask', ({ signal }: { signal: AbortSignal }) =>
    new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })),
  )
  const task = primary.schedules.save({ name: 'Restart', prompt: 'Check', botId: store.listBots()[0]!.id, intervalMinutes: 5, enabled: false })
  assert.ok(primary.schedules.tick(task.id))
  primary.dispose()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(next.schedules.list().runs[0]?.status, 'interrupted')
  assert.ok(next.schedules.tick(task.id))
  // The second run must release its conversation before the directory is removed.
  await new Promise(resolve => setImmediate(resolve))
})

test('four independent writers retain all messages and allocate unique sequence numbers', async t => {
  const { dir, store } = fixture(t)
  const bot = store.listBots()[0]!
  const worker = `
    import { CeteStore } from ${JSON.stringify(new URL('../packages/core/src/host.ts', import.meta.url).href)}
    const [directory, botId, writer] = process.argv.slice(1)
    const store = new CeteStore(directory)
    for (let i = 0; i < 50; i++) {
      store.appendMessage(botId, { role: 'user', text: writer + '-' + i, status: 'done' })
    }
  `
  const run = promisify(execFile)
  await Promise.all(Array.from({ length: 4 }, (_, index) =>
    run(process.execPath, ['--experimental-strip-types', '--no-warnings', '--input-type=module', '-e', worker, dir, bot.id, String(index)]),
  ))
  const history = store.readAllMessages(bot.id)
  assert.deepEqual(history.map(message => message.seq), Array.from({ length: 200 }, (_, i) => i + 1))
  assert.equal(new Set(history.map(message => message.text)).size, 200)
})

test('hosts that write without pause take turns', async t => {
  const { dir } = fixture(t)
  const log = join(dir, 'order.txt')
  writeFileSync(log, '')
  const worker = `
    import { appendFileSync, readFileSync } from 'node:fs'
    import { withStoreLock } from ${JSON.stringify(new URL('../packages/core/src/persistence.ts', import.meta.url).href)}
    const [directory, log, writer] = process.argv.slice(1)
    const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
    appendFileSync(log, writer.toUpperCase())
    while (!/(?=.*A)(?=.*B)(?=.*C)/.test(readFileSync(log, 'utf8'))) pause(5)
    for (let i = 0; i < 12; i++) withStoreLock(directory, () => { appendFileSync(log, writer); pause(60) })
  `
  await Promise.all(['a', 'b', 'c'].map(writer => promisify(execFile)(process.execPath,
    ['--experimental-strip-types', '--no-warnings', '--input-type=module', '-e', worker, dir, log, writer])))
  const order = readFileSync(log, 'utf8').replace(/[A-Z]/g, '')
  assert.equal(order.length, 36)
  // Someone else is always next in line, until the others have finished.
  const contested = order.slice(0, Math.min(...['a', 'b', 'c'].map(writer => order.lastIndexOf(writer))))
  const repeats = [...contested].filter((writer, i) => writer === contested[i - 1]).length
  assert.ok(repeats <= 3, `${repeats} repeated turns in ${order}`)
})

test('damaged history or roster remains untouched on attempted mutation', t => {
  const { dir, store } = fixture(t)
  const bot = store.listBots()[0]!
  for (const [path, mutate] of [
    [join(dir, 'history', bot.id + '.json'), () => store.appendMessage(bot.id, { role: 'user', text: 'new', status: 'done' })],
    [join(dir, 'bots.json'), () => store.saveBot({ name: 'new' })],
  ] as const) {
    for (const damaged of ['[{"incomplete":', '{}']) {
      writeFileSync(path, damaged)
      assert.throws(mutate, /无法读取数据文件/)
      assert.equal(readFileSync(path, 'utf8'), damaged)
    }
  }
})

test('a surviving cursor detects an earlier deletion across hosts, including while paging back', t => {
  const { dir, store } = fixture(t)
  const other = new CeteStore(dir)
  const bot = store.listBots()[0]!
  const messages = ['first', 'middle', 'last'].map(text =>
    store.appendMessage(bot.id, { role: 'user', status: 'done', text }),
  )
  const initial = other.getMessagePage(bot.id)
  const cursor = { cursorId: messages[2]!.id, prefix: initial.prefix }
  assert.equal(other.getMessagePage(bot.id, cursor).reset, false)
  store.deleteMessage(bot.id, messages[0]!.id)
  for (const beforeSeq of [undefined, 2]) {
    const page = other.getMessagePage(bot.id, { ...cursor, beforeSeq })
    assert.equal(page.reset, true)
    assert.deepEqual(page.messages.map(m => m.text), ['middle', 'last'])
  }
})

test('manual schedule starts respect the shared concurrency limit across hosts', async t => {
  const { dir, store } = fixture(t)
  const ctx = { get() {} } as never
  const primary = new CeteRuntime(ctx, store)
  const contender = new CeteRuntime(ctx, new CeteStore(dir))
  t.mock.method(primary, 'ask', ({ signal }: { signal: AbortSignal }) =>
    new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })),
  )
  try {
    const tasks = Array.from({ length: 5 }, (_, index) => {
      const name = `Worker ${index}`
      const bot = store.saveBot({ name, kind: 'bot', mode: 'chat', systemPrompt: name })
      return primary.schedules.save({ name, botId: bot.id, prompt: 'Wait', intervalMinutes: 5, enabled: false })
    })
    for (const task of tasks.slice(0, 4)) assert.ok(primary.schedules.tick(task.id))
    assert.throws(() => contender.schedules.tick(tasks[4]!.id), { code: 'CETE_RUN_ACTIVE' })
    assert.equal(contender.schedules.list().runs.length, 4)
  } finally {
    primary.dispose()
    await new Promise(resolve => setImmediate(resolve))
    contender.dispose()
  }
})

test('an overdue live schedule stays claimed across hosts until it finishes', async t => {
  const { dir, store } = fixture(t)
  const ctx = { get() {} } as never
  const primary = new CeteRuntime(ctx, store)
  const contender = new CeteRuntime(ctx, new CeteStore(dir))
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  t.mock.method(primary, 'ask', ({ signal }: { signal: AbortSignal }) =>
    new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })),
  )
  try {
    const task = primary.schedules.save({ name: 'Long', prompt: 'Wait', botId: store.listBots()[0]!.id, intervalMinutes: 5, enabled: true })
    primary.schedules.tick(task.id)
    now += 16 * 60_000
    assert.equal(contender.schedules.tick(), undefined)
    assert.throws(() => contender.schedules.tick(task.id), /already active/)
    assert.deepEqual(contender.schedules.list().runs.map(run => run.status), ['running'])
  } finally {
    primary.dispose()
    await new Promise(resolve => setImmediate(resolve))
    contender.dispose()
  }
})

test('channelMemory and roleMemory inject into DM and project channel turns, and listWorkspaceFiles lists files', async t => {
  const { store } = fixture(t)
  const seenSystems: string[] = []
  const ctx = {
    get(key: string) {
      if (key === 'llm') {
        return {
          listProviders: () => [{ id: 'mock', name: 'Mock' }],
          listModels: async () => [{ provider: 'mock', id: 'm1', name: 'M1', inputModalities: ['text'] }],
          stream: async function* (req: { system?: string }) {
            seenSystems.push(req.system ?? '')
            yield { type: 'text-delta', index: 0, text: 'ok' }
            yield { type: 'finish', reason: { kind: 'stop' } }
          },
        }
      }
      if (key === 'agentDefaultModel') {
        return { currentSelection: () => ({ provider: 'mock', model: 'm1' }) }
      }
      return undefined
    },
  }
  const runtime = new CeteRuntime(ctx as never, store)
  try {
    const bot = store.saveBot({
      name: '记忆测试角色',
      kind: 'bot',
      mode: 'chat',
      systemPrompt: '基础人设',
      roleMemory: { enabled: true, content: '回答务必使用中文要点' },
    })
    const room = store.saveBot({
      name: '示例项目频道',
      kind: 'room',
      mode: 'chat',
      memberIds: [bot.id],
      channelMemory: '本项目目标：交付清爽的频道体验',
    })

    // DM turn receives roleMemory
    await runtime.ask({ botIdOrName: bot.id, text: '你好' })
    assert.match(seenSystems[0] ?? '', /回答务必使用中文要点/)
    assert.doesNotMatch(seenSystems[0] ?? '', /交付清爽的频道体验/)

    // Project channel turn receives BOTH roleMemory and channelMemory
    await runtime.ask({ botIdOrName: room.id, text: '@记忆测试角色 同步一下进展' })
    assert.match(seenSystems[1] ?? '', /回答务必使用中文要点/)
    assert.match(seenSystems[1] ?? '', /交付清爽的频道体验/)

    // Workspace file listing works cleanly for managed room workspace
    const wsDir = store.ensureManagedWorkspaceDir('room', room.id)
    writeFileSync(join(wsDir, 'notes.md'), '# hello\n')
    const snap = store.listWorkspaceFiles(room.id)
    assert.equal(snap.exists, true)
    assert.equal(snap.isCustomCwd, false)
    assert.ok(snap.files.some(f => f.name === 'notes.md' && f.kind === 'file'))

    // In-room private DM consultation (cete_dm) also receives BOTH roleMemory and channelMemory
    const dmCaller = store.saveBot({ name: '总管测试', kind: 'bot', mode: 'chat' })
    store.saveBot({ ...room, memberIds: [bot.id, dmCaller.id] })
    const dmSystems: string[] = []
    const dmRuntime = new CeteRuntime({
      get(key: string) {
        if (key !== 'llm') return ctx.get(key)
        return {
          ...ctx.get('llm'),
          async *stream(req: { system: string; messages: Array<{ role: string }> }) {
            if (req.system.includes('[Private Teammate DM Context]')) {
              dmSystems.push(req.system)
            } else if (!req.messages.some(m => m.role === 'tool')) {
              yield { type: 'block-end', index: 0, block: {
                type: 'tool-call', id: 'dm-memory', name: 'cete_dm',
                arguments: JSON.stringify({ bot: bot.name, message: '帮我核对数据' }),
              } }
              yield { type: 'finish', reason: { kind: 'tool-calls' } }
              return
            }
            yield { type: 'text-delta', index: 0, text: 'checked' }
            yield { type: 'finish', reason: { kind: 'stop' } }
          },
        }
      },
    } as never, store)
    try {
      await dmRuntime.ask({ botIdOrName: room.id, text: '@总管测试 请私下核对数据' })
      assert.match(dmSystems[0] ?? '', /回答务必使用中文要点/)
      assert.match(dmSystems[0] ?? '', /交付清爽的频道体验/)
    } finally {
      dmRuntime.dispose()
    }
  } finally {
    runtime.dispose()
  }
})
