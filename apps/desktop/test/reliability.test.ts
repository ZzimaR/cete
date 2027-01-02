import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { join, dirname } from 'node:path'
import test from 'node:test'
import { createTurnRunner } from '@cete/core/runtime/agent.ts'
import { createToolRegistry } from '@cete/core/tools/registry.ts'
import { requestRetries, temporary, temporaryStatus } from '@cete/core/runtime/retry.ts'
import { testTempDir } from '../../../test/fixtures/cleanup.ts'
import { CeteStore } from '../lib/test-runtime.mjs'
import { ModelClient } from '../src/runtime/providers.ts'
import { snapshotProfile } from '../src/storage/snapshots.ts'
import { BackupManager } from '../src/main/backup.ts'
import { recordFailure, exportReport, RestartBudget } from '../src/main/recovery.ts'

const model = 'deepseek-flash'
const provider = () => new ModelClient(() => ({ model, reasoningEffort: 'off', maxToolSteps: 3 }), () => 'test-only')
const reply = (...lines: string[]) => new Response(lines.map(line => `data: ${line}\n\n`).join(''))
const words = (content: string) => JSON.stringify({ choices: [{ delta: { content } }] })
const stop = JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })

test('retry waits double and stop after five attempts', () => {
  const retries = requestRetries()
  const waits: number[] = []
  for (let notice = retries.next(new TypeError('fetch failed')); notice; notice = retries.next(new TypeError('fetch failed'))) {
    assert.equal(notice.attempt, waits.push(notice.delayMs))
    assert.equal(notice.maxAttempts, 5)
  }
  assert.equal(waits.length, 5)
  waits.forEach((wait, index) => assert.ok(wait >= 1000 * 2 ** index && wait <= 1250 * 2 ** index, `wait ${index}: ${wait}`))
})

test('only failures that can recover are retried', () => {
  const retried = (error: unknown, response?: Response) => {
    if (response) temporary(error as Error, response)
    return requestRetries().next(error)?.delayMs
  }
  const network = (code: string) => new TypeError('fetch failed', { cause: Object.assign(Error(code), { code }) })
  for (const code of ['ECONNRESET', 'ENOTFOUND', 'ENETDOWN', 'UND_ERR_BODY_TIMEOUT']) assert.ok(retried(network(code)), code)
  for (const code of ['CERT_HAS_EXPIRED', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'ERR_INVALID_URL']) assert.equal(retried(network(code)), undefined, code)
  for (const status of [408, 409, 429, 500, 502, 503, 504, 520, 529]) assert.ok(temporaryStatus(status), String(status))
  for (const status of [400, 401, 402, 403, 404, 413, 422]) assert.ok(!temporaryStatus(status), String(status))
  assert.equal(retried(Error('unknown')), undefined)
  // A cooldown is honoured in full or not at all.
  const cooldown = (seconds: string) => retried(Error('busy'), new Response('', { status: 429, headers: { 'Retry-After': seconds } }))
  assert.equal(cooldown('45'), 45_000)
  assert.equal(cooldown('120'), undefined)
})

test('permanent errors, spent accounts and cancellation send one request', async t => {
  let calls = 0
  let answer = () => new Response('', { status: 401 })
  t.mock.method(globalThis, 'fetch', async () => { calls++; return answer() })
  const run = async (signal?: AbortSignal) => { for await (const _ of provider().stream({ model, messages: [], signal })); }
  for (const status of [400, 401, 402, 403]) {
    answer = () => new Response('', { status })
    await assert.rejects(run())
  }
  answer = () => new Response('{"error":{"code":"insufficient_quota"}}', { status: 429 })
  await assert.rejects(run(), /insufficient balance/)
  answer = () => reply('{"choices":[{"delta":{},"finish_reason":"content_filter"}]}')
  await assert.rejects(run(), /content filter blocked/)
  assert.equal(calls, 6)
  answer = () => new Response('', { status: 502 })
  const controller = new AbortController()
  setTimeout(() => controller.abort(), 30)
  await assert.rejects(run(controller.signal), { name: 'AbortError' })
  assert.equal(calls, 7)
})

test('a reply that breaks off starts over without repeating its first half', async t => {
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    if (++calls === 1) return reply(words('first'), '{"choi')
    return reply(words('whole'), stop, '[DONE]')
  })
  const seen: string[] = []
  const messages: string[] = []
  const turn = createTurnRunner({
    model: provider(), agentOptions: { model }, tools: createToolRegistry(() => true), sessionId: 'test',
    signal: new AbortController().signal, maxToolSteps: () => 2, systemPrompt: () => '', middleware: () => [],
    emit: (type, data) => { if (type === 'assistant/message') messages.push(JSON.stringify((data as { message: unknown }).message)) },
    frame: value => { if (value.type === 'chunk') seen.push('text' in value.chunk ? value.chunk.text : value.chunk.type) },
  })
  turn.followup({ role: 'user', content: [{ type: 'text', text: 'go' }] })
  await turn.whenIdle()
  assert.deepEqual(seen, ['first', 'retry', 'whole', 'finish'])
  assert.equal(messages.length, 1)
  assert.doesNotMatch(messages[0]!, /first/)
})

test('automatic snapshots rotate, capture committed WAL rows and restore without task replay', t => {
  const root = testTempDir(t, 'cete-snapshot-')
  const data = join(root, 'data')
  const store = new CeteStore(data)
  store.appendMessage('bot-assistant', { role: 'user', text: 'saved', status: 'done' })
  const now = Date.now()
  const db = new DatabaseSync(join(data, 'tasks.sqlite'))
  try {
    db.exec("PRAGMA journal_mode=WAL; CREATE TABLE test(value TEXT); INSERT INTO test VALUES ('committed')")
    const path = snapshotProfile(root, now)!
    assert.equal(snapshotProfile(root, now + 1), undefined)
    const copy = new DatabaseSync(join(dirname(path), 'tasks.sqlite'), { readOnly: true })
    try { assert.equal(copy.prepare('SELECT value FROM test').get()!.value, 'committed') } finally { copy.close() }
  } finally { db.close() }
  let latest = ''
  for (let i = 1; i <= 4; i++) latest = snapshotProfile(root, now + i * 86_400_000)!
  assert.equal(readdirSync(join(root, 'recovery')).length, 3)
  writeFileSync(join(data, 'bots.json'), '{')
  assert.throws(() => snapshotProfile(root, now, true))
  const backup = new BackupManager(root)
  backup.queue(backup.preview('restore', latest).token)
  assert.equal(backup.applyPending(), 'restore')
  assert.equal(new CeteStore(data).getMessages('bot-assistant')[0]?.text, 'saved')
  assert.equal(readFileSync(join(backup.status()!.previous!, 'bots.json'), 'utf8'), '{')
})

test('the last snapshot from before a file was damaged is never rotated out', t => {
  const root = testTempDir(t, 'cete-snapshot-damage-')
  const data = join(root, 'data')
  new CeteStore(data)
  const now = Date.now()
  const day = 86_400_000
  snapshotProfile(root, now)
  const before = snapshotProfile(root, now + day)!
  mkdirSync(join(data, 'damaged'))
  writeFileSync(join(data, 'damaged', `${now + day + 1}-memory.sqlite`), 'damaged')
  for (let i = 2; i <= 6; i++) snapshotProfile(root, now + i * day)
  assert.ok(existsSync(before))
  assert.equal(readdirSync(join(root, 'recovery')).length, 4)
})

test('crash loops are bounded and reports contain no arbitrary log contents', t => {
  const root = testTempDir(t, 'cete-report-')
  const budget = new RestartBudget()
  assert.ok(budget.next(1))
  assert.ok(budget.next(2))
  assert.equal(budget.next(3), undefined)
  assert.ok(budget.next(60_100))
  recordFailure(root, 'worker', 1)
  writeFileSync(join(root, 'logs', 'recovery.jsonl'), '{"kind":"worker","time":0,"token":"private"}\n', { flag: 'a' })
  const file = join(root, 'report.json')
  exportReport(root, file, 'test')
  assert.doesNotMatch(readFileSync(file, 'utf8'), /private/)
})

test('chat completions replay failed tool results distinctly even when the text matches a success', async t => {
  const tools = createToolRegistry(() => true)
  tools.register({ name: 'probe', description: 'test', parameters: { type: 'object', properties: {} },
    execute: async () => 'report.txt' })
  tools.register({ name: 'save', description: 'test', parameters: { type: 'object', properties: {} },
    execute: async () => { throw Error('report.txt') } })
  const tool_calls = ['probe', 'save'].map((name, index) => ({ index, id: name, function: { name, arguments: '{}' } }))
  const requests = t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const { messages } = JSON.parse(String(init.body))
    if (messages.length === 1) return reply(JSON.stringify({ choices: [{ delta: { tool_calls }, finish_reason: 'tool_calls' }] }), '[DONE]')
    assert.deepEqual(messages.slice(-2), [
      { role: 'tool', tool_call_id: 'probe', content: 'report.txt' },
      { role: 'tool', tool_call_id: 'save', content: '[Tool failed]\nreport.txt' },
    ])
    return reply(words('done'), stop, '[DONE]')
  })
  const turn = createTurnRunner({
    model: provider(), agentOptions: { model }, tools, sessionId: 'test',
    signal: new AbortController().signal, maxToolSteps: () => 2, systemPrompt: () => '', middleware: () => [], emit() {}, frame() {},
  })
  turn.followup({ role: 'user', content: [{ type: 'text', text: 'probe and save' }] })
  await turn.whenIdle()
  assert.equal(requests.mock.callCount(), 2)
})

test('a throttled follow-up keeps the tool receipt and never repeats the tool', async t => {
  const tools = createToolRegistry(() => true)
  let writes = 0
  tools.register({ name: 'save', description: 'test', parameters: { type: 'object', properties: {} },
    execute: async () => { writes++; return 'saved' } })
  const bodies: string[] = []
  const times: number[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    bodies.push(String(init.body))
    times.push(Date.now())
    if (bodies.length === 2) return new Response('', { status: 429, headers: { 'Retry-After': '1' } })
    const choice = bodies.length === 1
      ? { delta: { tool_calls: [{ index: 0, id: 'one', function: { name: 'save', arguments: '{}' } }] }, finish_reason: 'tool_calls' }
      : { delta: { content: 'done' }, finish_reason: 'stop' }
    return new Response('data: ' + JSON.stringify({ choices: [choice] }) + '\n\ndata: [DONE]\n')
  })
  const turn = createTurnRunner({
    model: provider(),
    agentOptions: { model }, tools, sessionId: 'test', signal: new AbortController().signal,
    maxToolSteps: () => 2, systemPrompt: () => '', middleware: () => [], emit() {}, frame() {},
  })
  turn.followup({ role: 'user', content: [{ type: 'text', text: 'save once' }] })
  await turn.whenIdle()
  assert.equal(writes, 1)
  assert.equal(bodies.length, 3)
  assert.equal(bodies[1], bodies[2])
  assert.match(bodies[2]!, /saved/)
  assert.ok(times[2]! - times[1]! >= 990)
})
