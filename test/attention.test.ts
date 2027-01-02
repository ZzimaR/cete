import assert from 'node:assert/strict'
import test, { after } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { CeteRuntime, CeteStore } from '../packages/core/src/host.ts'
import { failureCause } from '../packages/workbench/src/features/attention/failure.ts'
import { activityCounts } from '../packages/workbench/src/features/conversation/toolActivity.ts'
import { ApprovalDesk, type ApprovalOutcome } from '../packages/core/src/approvals.ts'
import type { ToolStep } from '../packages/contracts/src/types.ts'
import { afterTest, testTempDir } from './fixtures/cleanup.ts'

// The desk never keeps a host process alive by itself.
const alive = setInterval(() => {}, 1000)
after(() => clearInterval(alive))

const scope = { botId: 'bot-moby', botName: 'Moby', targetId: 'room-web', targetName: 'Web', sessionId: 'ws-1' }
const edit = { hostSessionId: 'host-1', callId: 'call-1', tool: 'write', kind: 'edit' as const, path: '/a.ts', detail: '+ x', canRemember: true }
const command = { hostSessionId: 'host-1', callId: 'call-2', tool: 'bash', kind: 'tool' as const, detail: 'rm -rf build' }

function desk() {
  const value = new ApprovalDesk({ tickMs: 5 })
  value.enter('host-1', scope)
  return value
}

test('An approval names its conversation, applies once, and reports a refusal by call', async () => {
  const approvals = desk()
  const seen: string[] = []
  approvals.onPending(item => seen.push(item.botName))
  const first = approvals.request(edit)
  const [item] = approvals.list()
  assert.deepEqual([item?.botId, item?.targetId, item?.sessionId, item?.path, item?.canRemember], ['bot-moby', 'room-web', 'ws-1', '/a.ts', true])
  assert.equal('hostSessionId' in item!, false)
  assert.deepEqual(seen, ['Moby'])
  assert.equal(approvals.decide(item!.id, 'deny'), true)
  assert.equal(await first, 'rejected')
  assert.equal(approvals.wasDeclined('host-1', 'call-1'), true)
  assert.equal(approvals.decide(item!.id, 'allow'), false)

  const second = approvals.request(edit)
  approvals.decide(approvals.list()[0]!.id, 'allow')
  assert.equal(await second, 'allowed-once')
  void approvals.request(edit)
  assert.equal(approvals.list().length, 1, 'one approval must not cover the next call')
  approvals.dispose()
})

test('A session grant for a command covers that command only, and web access is separate from files', async () => {
  const approvals = desk()
  const status = { ...command, path: '/first', detail: 'git status', canRemember: true, rememberFor: 'git status' }
  const web = { ...command, tool: 'web_fetch', kind: 'web' as const, detail: 'https://example.com', canRemember: true }
  const first = approvals.request(status)
  assert.equal(approvals.list()[0]!.rememberFor, 'git status')
  approvals.decide(approvals.list()[0]!.id, 'allow-session')
  assert.equal(await first, 'allowed-once')
  assert.equal(await approvals.request({ ...status, detail: 'git status -s' }), 'allowed-once')
  for (const other of [{ ...status, path: '/second' }, { ...status, tool: 'pwsh' }]) {
    const request = approvals.request(other)
    approvals.decide(approvals.list()[0]!.id, 'deny')
    assert.equal(await request, 'rejected')
  }
  for (const other of [{ ...status, detail: 'git push', rememberFor: 'git push' }, web, edit]) void approvals.request(other)
  assert.deepEqual(approvals.list().map(item => item.detail), ['git push', 'https://example.com', '+ x'])
  approvals.decide(approvals.list()[1]!.id, 'allow-session')
  assert.equal(await approvals.request({ ...web, tool: 'web_search', detail: 'weather' }), 'allowed-once')
  assert.equal(approvals.list().length, 2)
  approvals.dispose()
})

test('A session grant covers file edits of that agent and conversation only', async () => {
  const approvals = desk()
  approvals.enter('host-2', { ...scope, sessionId: 'ws-2' })
  approvals.enter('host-3', { ...scope, botId: 'bot-lumi' })
  const parallel = [approvals.request(edit), approvals.request({ ...edit, callId: 'call-9' })]
  approvals.decide(approvals.list()[0]!.id, 'allow-session')
  assert.deepEqual(await Promise.all(parallel), ['allowed-once', 'allowed-once'])
  assert.equal(await approvals.request(edit), 'allowed-once')
  const others = [
    approvals.request({ ...edit, hostSessionId: 'host-2' }),
    approvals.request({ ...edit, hostSessionId: 'host-3' }),
    approvals.request(command),
    approvals.request({ ...edit, hostSessionId: 'unknown' }),
  ]
  assert.equal(approvals.list().length, 4)
  const shell = approvals.list().find(item => item.tool === 'bash')!
  assert.equal(approvals.decide(shell.id, 'allow-session'), false, 'a command can never be remembered')
  approvals.dispose()
  assert.deepEqual(new Set(await Promise.all(others)), new Set(['cancelled']))
})

test('Cancelling the turn withdraws its request, and waiting counts as progress', async () => {
  const approvals = new ApprovalDesk({ tickMs: 5 })
  let alive = 0
  approvals.enter('host-1', { ...scope, keepAlive: () => { alive++ } })
  const controller = new AbortController()
  const request = approvals.request(edit, controller.signal)
  await wait(30)
  assert.ok(alive > 0)
  controller.abort()
  assert.equal(await request, 'cancelled')
  assert.equal(approvals.list().length, 0)
  assert.equal(await approvals.request(edit, controller.signal), 'cancelled')
})

test('Failures map to one plain cause and a refusal is not a failure', () => {
  const causes = {
    'HTTP 401 Unauthorized': 'key', 'Authentication Fails': 'key', 'DeepSeek API 402: Insufficient Balance': 'balance', 'HTTP 429 Too Many Requests': 'limit',
    terminated: 'connection', 'fetch failed': 'connection', 'read ECONNRESET': 'connection', 'HTTP 503 Service Unavailable': 'service',
    '模型没有返回文本。': 'empty', 'The model returned no text.': 'empty', '请求超时，请重试。': 'timeout', 'Something else': 'other',
  }
  for (const [error, cause] of Object.entries(causes)) assert.equal(failureCause(error), cause, error)
  const step = (status: ToolStep['status'], declined?: boolean) =>
    ({ callId: 'a', name: 'write', argsPreview: '', startedAtMs: 0, status, ...(declined ? { declined } : {}) }) as ToolStep
  const counts = activityCounts([step('error'), step('error', true), step('done')])
  assert.deepEqual([counts.failed.length, counts.declined.length, counts.done.get('edit')], [1, 1, 1])
})

test('Stopping a turn holds later messages until the user resumes them, and failures reach the attention list', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-attention-'), { seedDefaults: false })
  const bot = store.saveBot({ name: 'Moby', kind: 'bot', mode: 'chat' })
  const gates: Array<() => void> = []
  let fail = false
  const ctx = { get(key: string) {
    if (key === 'tools') return { getAll: () => [] }
    if (key === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'mock', model: 'm1' }) }
    if (key === 'llm') return {
      listProviders: () => [{ id: 'mock', name: 'Mock' }],
      listModels: async () => [{ provider: 'mock', id: 'm1', name: 'M1' }],
      async *stream() {
        const gate = Promise.withResolvers<void>()
        gates.push(gate.resolve)
        await gate.promise
        if (fail) throw Error('HTTP 401 Unauthorized')
        yield { type: 'text-delta', index: 0, text: 'ok' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }
  } }
  const host = new CeteRuntime(ctx as never, store)
  afterTest(t, () => { host.dispose(); for (const release of gates) release() })
  const until = async (done: () => boolean) => {
    for (let i = 0; i < 4000 && !done(); i++) await wait(5)
    assert.ok(done())
  }
  const item = (id: string) => ({ id, text: id, attachmentIds: [], fileNames: [] })
  host.outbox.submit(bot.id, item('message-one'))
  await until(() => gates.length === 1)
  assert.deepEqual(host.attention().running, [bot.id])
  host.outbox.submit(bot.id, item('message-two'))
  host.outbox.submit(bot.id, item('message-three'))
  host.outbox.change(bot.id, 'message-one', 'stop')
  gates[0]!()
  await until(() => !host.outbox.snapshot(bot.id).active)
  await wait(30)
  assert.equal(gates.length, 1, 'nothing may start after a stop')
  assert.deepEqual(host.outbox.snapshot(bot.id).queued.map(row => [row.id, row.held]), [['message-two', true], ['message-three', true]])
  assert.deepEqual(host.attention().failures, [], 'a reply the user stopped is not a failure')

  fail = true
  host.outbox.change(bot.id, 'message-two', 'resume')
  await until(() => gates.length === 2)
  assert.equal(host.outbox.snapshot(bot.id).active?.id, 'message-two')
  gates[1]!()
  await until(() => gates.length === 3)
  gates[2]!()
  await until(() => !host.outbox.snapshot(bot.id).active)
  assert.equal(store.listFailures().length, 1)
  assert.equal(store.listFailures()[0]!.targetId, bot.id)
  assert.match(store.listFailures()[0]!.error ?? '', /401/)
})

test('Interrupting a running reply aborts it and immediately starts the interrupting message', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-interrupt-'), { seedDefaults: false })
  const bot = store.saveBot({ name: 'Moby', kind: 'bot', mode: 'chat' })
  const started: string[] = []
  const aborted: string[] = []
  const gates = new Map<string, () => void>()
  const ctx = { get(key: string) {
    if (key === 'tools') return { getAll: () => [] }
    if (key === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'mock', model: 'm1' }) }
    if (key === 'llm') return {
      listProviders: () => [{ id: 'mock', name: 'Mock' }],
      listModels: async () => [{ provider: 'mock', id: 'm1', name: 'M1' }],
      async *stream(input: { messages?: Array<{ content?: unknown }>; signal?: AbortSignal }) {
        const serialized = JSON.stringify(input.messages?.at(-1) ?? '')
        const label = serialized.includes('queued-interrupt') ? 'queued-interrupt'
          : serialized.includes('interrupt-direct') ? 'interrupt-direct'
          : serialized.includes('queued-normal') ? 'queued-normal' : 'initial'
        started.push(label)
        await new Promise<void>((resolve, reject) => {
          gates.set(label, resolve)
          input.signal?.addEventListener('abort', () => {
            aborted.push(label)
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
          }, { once: true })
        })
        yield { type: 'text-delta', index: 0, text: 'done:' + label }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }
  } }
  const host = new CeteRuntime(ctx as never, store)
  afterTest(t, () => { host.dispose(); for (const release of gates.values()) release() })
  const until = async (done: () => boolean) => {
    for (let i = 0; i < 4000 && !done(); i++) await wait(5)
    assert.ok(done())
  }
  const item = (id: string) => ({ id, text: id, attachmentIds: [], fileNames: [] })

  // 1. Direct interrupt submit preempts active run and jumps ahead of existing queue.
  host.outbox.submit(bot.id, item('initial'))
  await until(() => started.includes('initial'))
  host.outbox.submit(bot.id, item('queued-normal'))
  host.outbox.submit(bot.id, item('interrupt-direct'), { interrupt: true })
  await until(() => started.includes('interrupt-direct'))
  assert.deepEqual(aborted, ['initial'])
  assert.equal(host.outbox.snapshot(bot.id).active?.id, 'interrupt-direct')

  // 2. Interrupting a queued item preempts the active run and runs that queued item next.
  host.outbox.submit(bot.id, item('queued-interrupt'))
  host.outbox.change(bot.id, 'queued-interrupt', 'interrupt')
  await until(() => started.includes('queued-interrupt'))
  assert.deepEqual(aborted, ['initial', 'interrupt-direct'])
  gates.get('queued-interrupt')?.()
  await until(() => started.includes('queued-normal'))
  gates.get('queued-normal')?.()
  await until(() => !host.outbox.snapshot(bot.id).active)
})

test('Listing failures reads a conversation again only when it changed', t => {
  const dir = testTempDir(t, 'cete-failures-')
  const store = new CeteStore(dir, { seedDefaults: false })
  const other = new CeteStore(dir, { seedDefaults: false })
  const bots = ['A', 'B'].map(name => store.saveBot({ name, kind: 'bot', mode: 'chat' }))
  const fail = (host: CeteStore, id: string) => {
    host.appendMessage(id, { role: 'user', text: 'Go', status: 'done' })
    return host.appendMessage(id, { role: 'bot', senderId: id, text: '', status: 'error', error: 'HTTP 503' })
  }
  const failed = () => store.listFailures().map(item => item.targetId).sort()
  assert.deepEqual(failed(), [])

  const opened: string[] = []
  const read = (store as unknown as { sessionHistory: (session: { targetId: string }) => unknown }).sessionHistory
  Object.assign(store, { sessionHistory(session: { targetId: string }) { opened.push(session.targetId); return read.call(store, session) } })
  failed()
  assert.deepEqual(opened, [], 'nothing changed')

  fail(store, bots[0]!.id)
  assert.deepEqual(failed(), [bots[0]!.id])
  assert.deepEqual([...new Set(opened)], [bots[0]!.id], 'only the changed conversation is read')

  // Another host shares the data folder.
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 5 })
  const remote = fail(other, bots[1]!.id)
  assert.deepEqual(failed(), bots.map(bot => bot.id).sort())
  other.deleteMessage(bots[1]!.id, remote.id)
  t.mock.timers.setTime(Date.now() + 31_000)
  assert.deepEqual(failed(), [bots[0]!.id], 'the rotation finds a deletion made elsewhere')
  store.clearMessages(bots[0]!.id)
  assert.deepEqual(failed(), [], 'a local change shows at once')
})
