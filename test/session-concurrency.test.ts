import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CeteRuntime, CeteStore } from '../packages/dsh-plugin/lib/index.js'
import { acquireDirectoryWriteLock } from '../packages/core/src/execution/dir-lock.ts'
import { coordinateFileWrites } from '../packages/core/src/execution/file-writes.ts'

function deferred<T = void>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(r => { resolve = r })
  return { promise, resolve }
}

async function waitUntil(fn: () => boolean, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs
  while (!fn()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for condition')
    await new Promise(r => setTimeout(r, 15))
  }
}

test('same bot runs two named sessions in parallel while serializing the same session and blocking bot deletion', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'cete-parallel-sess-'))
  const store = new CeteStore(dir)
  const bot = store.saveBot({ name: 'Moby', kind: 'bot', mode: 'chat', description: 'Helper', systemPrompt: 'Be brief.' })
  const sessA = store.createSession(bot.id, { title: 'Task A' }).id
  const sessB = store.createSession(bot.id, { title: 'Task B' }).id
  const sessC = store.createSession(bot.id, { title: 'Idle C' }).id

  let inFlight = 0
  let peak = 0
  const gates = new Map<string, ReturnType<typeof deferred>>()
  const fakeLlm = {
    listProviders: () => [{ id: 'mock', name: 'Mock' }],
    listModels: () => [{ id: 'mock-1', name: 'Mock 1', provider: 'mock', inputModalities: ['text'] }],
    resolveModelInfo: () => ({}),
    async *stream(input: { messages: Array<{ role: string; content: Array<{ type: string; text?: string }> }> }) {
      const prompt = input.messages.at(-1)?.content.find(b => b.type === 'text')?.text ?? ''
      const gate = deferred()
      gates.set(prompt, gate)
      inFlight += 1
      peak = Math.max(peak, inFlight)
      try {
        await gate.promise
        yield { type: 'text-delta', text: `done:${prompt}` }
        yield { type: 'finish', reason: { kind: 'stop' } }
      } finally {
        inFlight -= 1
      }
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
    for (const g of gates.values()) g.resolve()
    runtime.dispose()
    try { rmSync(dir, { recursive: true, force: true }) } catch {}
  })

  // Submit to two different sessions of the same bot via outbox simultaneously.
  runtime.outbox.submit(bot.id, { id: 'msg-sess-a-1', sessionId: sessA, text: 'alpha', attachmentIds: [], fileNames: [] })
  runtime.outbox.submit(bot.id, { id: 'msg-sess-b-1', sessionId: sessB, text: 'beta', attachmentIds: [], fileNames: [] })

  await waitUntil(() => gates.has('alpha') && gates.has('beta'))
  assert.equal(peak, 2, 'Distinct sessions of the same bot must execute concurrently')

  // Same session still rejects concurrent direct ask with CETE_RUN_ACTIVE.
  await assert.rejects(
    runtime.ask({ botIdOrName: bot.id, sessionId: sessA, text: 'conflict' }),
    { code: 'CETE_RUN_ACTIVE' },
  )

  // Deleting the bot while any session is active still fails closed with CETE_RUN_ACTIVE.
  assert.throws(() => store.deleteBot(bot.id), { code: 'CETE_RUN_ACTIVE' })

  // Archiving an unrelated idle session C succeeds while A and B are running!
  assert.equal(store.archiveSession(bot.id, sessC).id, sessC)

  gates.get('alpha')!.resolve()
  gates.get('beta')!.resolve()
  await waitUntil(() => !runtime.outbox.snapshot(bot.id, sessA).active && !runtime.outbox.snapshot(bot.id, sessB).active)

  assert.equal(store.getMessages({ targetId: bot.id, sessionId: sessA }).at(-1)?.text, 'done:alpha')
  assert.equal(store.getMessages({ targetId: bot.id, sessionId: sessB }).at(-1)?.text, 'done:beta')
})

test('same Agent bot runs concurrently in DM and Group Room without blocking each other', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'cete-dm-room-parallel-'))
  const store = new CeteStore(dir)
  const dev = store.saveBot({ name: 'Dev', kind: 'bot', mode: 'agent', description: 'Engineer', systemPrompt: 'Code.' })
  const room = store.saveBot({ name: 'Team', kind: 'room', memberIds: [dev.id], roomMode: 'once' })

  let inFlight = 0
  let peak = 0
  const gates: Array<ReturnType<typeof deferred>> = []
  const fakeAgents = {
    async create({ setup }: { setup: (ctx: unknown) => Promise<void> }) {
      const listeners = new Map<string, Array<(...args: unknown[]) => void>>()
      const ctx = {
        get: () => undefined,
        on: (name: string, fn: (...args: unknown[]) => void) => {
          const list = listeners.get(name) ?? []
          list.push(fn)
          listeners.set(name, list)
          return () => {}
        },
      }
      await setup(ctx)
      const session = {}
      const gate = deferred()
      gates.push(gate)
      const emit = (type: string, data: unknown) => {
        for (const fn of listeners.get('session/event') ?? []) fn(session, { type, data })
      }
      return {
        agent: {
          id: `fake-agent-${gates.length}`,
          ctx,
          session,
          followup() {},
          steer() {},
          cancel() { gate.resolve() },
          async whenIdle() {
            inFlight += 1
            peak = Math.max(peak, inFlight)
            try {
              await gate.promise
              emit('agent/assistant-stream', { frame: { type: 'chunk', chunk: { type: 'text-delta', text: 'ok' } } })
              emit('turn/end', { reason: { kind: 'stop' } })
            } finally {
              inFlight -= 1
            }
          },
        },
        dispose() {},
      }
    },
  }
  const fakeLlm = {
    listProviders: () => [{ id: 'mock', name: 'Mock' }],
    listModels: () => [{ id: 'mock-1', name: 'Mock 1', provider: 'mock', inputModalities: ['text'] }],
    resolveModelInfo: () => ({}),
  }
  const fakeCtx = {
    get: (name: string) => {
      if (name === 'llm') return fakeLlm
      if (name === 'agents') return fakeAgents
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'mock', model: 'mock-1' }) }
      return undefined
    },
    effect: () => {},
  }
  const runtime = new CeteRuntime(fakeCtx as never, store)
  t.after(() => {
    for (const g of gates) g.resolve()
    runtime.dispose()
    try { rmSync(dir, { recursive: true, force: true }) } catch {}
  })

  const dmRun = runtime.ask({ botIdOrName: dev.id, text: 'DM work' })
  const roomRun = runtime.ask({ botIdOrName: room.id, text: '@Dev Room work' })

  await waitUntil(() => gates.length === 2 && peak === 2)
  assert.equal(peak, 2, 'Agent busy in DM must concurrently handle Room requests')

  for (const g of gates) g.resolve()
  const [dmRes, roomRes] = await Promise.all([dmRun, roomRun])
  assert.equal(dmRes.replies[0]?.status, 'done')
  assert.equal(roomRes.replies[0]?.status, 'done')
})

test('same-directory write lock serializes same-directory writes and shell commands while keeping distinct directories parallel', async t => {
  const root = mkdtempSync(join(tmpdir(), 'cete-dirlock-'))
  const dirA = join(root, 'proj-a')
  const dirB = join(root, 'proj-b')
  mkdirSync(dirA, { recursive: true })
  mkdirSync(dirB, { recursive: true })
  t.after(() => rmSync(root, { recursive: true, force: true }))

  // 1. Direct lock test: same directory serializes FIFO; aborting a waiter fails fast.
  const order: string[] = []
  const release1 = await acquireDirectoryWriteLock(root, dirA)
  order.push('1-acquired')

  const waiter2 = acquireDirectoryWriteLock(root, dirA).then(rel => {
    order.push('2-acquired')
    return rel
  })

  const abortCtrl = new AbortController()
  const waiter3 = acquireDirectoryWriteLock(root, dirA, abortCtrl.signal)
  abortCtrl.abort()
  await assert.rejects(waiter3, { name: 'AbortError' })

  // Distinct directory acquires immediately while dirA is locked!
  const releaseB = await acquireDirectoryWriteLock(root, dirB)
  order.push('B-acquired')
  releaseB()

  release1()
  const release2 = await waiter2
  release2()
  assert.deepEqual(order, ['1-acquired', 'B-acquired', '2-acquired'])

  // 2. Through coordinateFileWrites: two different files & shell in same dir serialize cleanly.
  let handler!: (exec: { name: string; arguments: unknown; signal: AbortSignal; agent: object }, next: () => Promise<unknown>) => Promise<unknown>
  const fakeCtx = {
    get: () => undefined,
    on: (name: string, fn: typeof handler) => { if (name === 'tools/execute') handler = fn },
  }
  coordinateFileWrites(fakeCtx as never, root, dirA)

  const timeline: string[] = []
  const gate1 = deferred()
  const p1 = handler(
    { name: 'write', arguments: { file_path: 'a.txt', content: '1' }, signal: new AbortController().signal, agent: {} },
    async () => {
      timeline.push('a-start')
      await gate1.promise
      timeline.push('a-end')
      return 'ok-a'
    },
  )
  await waitUntil(() => timeline.includes('a-start'))

  const p2 = handler(
    { name: 'bash', arguments: { command: 'echo hi' }, signal: new AbortController().signal, agent: {} },
    async () => {
      timeline.push('bash-start')
      timeline.push('bash-end')
      return 'ok-bash'
    },
  )

  // Give p2 a tick to ensure it is waiting behind p1 on the same directory lock.
  await new Promise(r => setTimeout(r, 40))
  assert.deepEqual(timeline, ['a-start'])

  gate1.resolve()
  await Promise.all([p1, p2])
  assert.deepEqual(timeline, ['a-start', 'a-end', 'bash-start', 'bash-end'])
})
