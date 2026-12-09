import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { CeteRuntime, CeteStore, createCeteFetchRoutes, parseAndValidateQaVerdict, snapshotWorkspace } from '../lib/index.js'

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'cete-v011-test-'))
  const store = new CeteStore(dir)
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return { dir, store }
}

test('history search covers older pages and clear and stays scoped to the requested conversation', t => {
  const { store } = fixture(t)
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
    roles: [
      { name: 'RD fixture', mode: 'agent' as const, description: 'Writes the module', systemPrompt: 'Verify changes.', projectRoles: ['rd' as const] },
      { name: 'QA fixture', mode: 'agent' as const, description: 'Checks the module', systemPrompt: 'Independently verify.' },
    ],
  }
  const saved = store.saveTeamDraft(draft)
  assert.deepEqual(saved[2]?.memberIds, [saved[0]?.id, saved[1]?.id])
  const number = store.listBots().length
  assert.throws(() => store.saveTeamDraft({
    ...draft,
    name: 'Duplicate test',
    roles: [{ ...draft.roles[0]!, name: 'Would have been created' }, draft.roles[1]!],
  }), /already exists/)
  assert.equal(store.listBots().length, number)
})

test('acceptance scopes exclude only selected paths and retain file hashes for comparisons', t => {
  const { dir } = fixture(t)
  const workspace = join(dir, 'workspace')
  mkdirSync(join(workspace, 'generated'), { recursive: true })
  const source = join(workspace, 'main.ts')
  const generated = join(workspace, 'generated', 'output.txt')
  writeFileSync(source, 'first')
  writeFileSync(generated, 'old')
  const first = snapshotWorkspace(workspace, ['generated/'])
  writeFileSync(generated, 'new')
  assert.equal(snapshotWorkspace(workspace, ['generated']).hash, first.hash)
  assert.ok(snapshotWorkspace(workspace).files.includes('generated/output.txt'))
  writeFileSync(source, 'second')
  const next = snapshotWorkspace(workspace, ['generated'])
  assert.notEqual(next.hash, first.hash)
  assert.notEqual(next.fileDigests?.['main.ts'], first.fileDigests?.['main.ts'])
  assert.throws(() => snapshotWorkspace(workspace, ['../private']), /relative/)
})

test('passing per-criterion evidence rejects missing, failed, and duplicate checks', () => {
  const basic = { verdict: 'pass', reviewedRevision: 'abc', summary: 'Verified', evidence: ['ran test'] }
  const first = { criterion: 1, outcome: 'pass', evidence: 'primary result matched' }
  const second = { criterion: 2, outcome: 'pass', evidence: 'edge case passed' }
  const parse = (checks: Array<typeof first>) => parseAndValidateQaVerdict(JSON.stringify({ ...basic, checks }), 'abc', 2)
  assert.equal(parse([first, second]).ok, true)
  assert.equal(parse([first]).ok, false)
  assert.equal(parse([first, first]).ok, false)
  assert.equal(parse([first, { ...second, outcome: 'fail' }]).ok, false)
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
    const deadline = Date.now() + 4000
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
    const deadline = performance.now() + 4000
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

test('the host tool catalog projects visible registration metadata and omits Cete internals', t => {
  const { store } = fixture(t)
  const ctx = {
    get(key: string) {
      if (key === 'tools') return { definitions: () => [
        { name: 'sample_report', description: 'Read an external sample report', run() {} },
        { name: 'cete_ask' },
      ] }
    },
  } as never
  const runtime = new CeteRuntime(ctx, store)
  assert.deepEqual(runtime.listHostTools(), [{ name: 'sample_report', description: 'Read an external sample report' }])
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
  t.after(() => runtime.dispose())
  const room = store.listBots().find(bot => bot.kind === 'room')!
  t.mock.method(runtime, 'ask', async () => ({ replies: [
    { status: 'done', senderName: 'Orca' },
    { status: 'error', senderName: 'Moby', error: 'review failed' },
  ] }))
  const task = runtime.schedules.save({ name: 'Mixed', prompt: 'Review', botId: room.id, intervalMinutes: 5, enabled: false })
  runtime.schedules.tick(task.id)
  await new Promise(resolve => setImmediate(resolve))
  const run = runtime.schedules.list().runs[0]!
  assert.equal(run.status, 'partial')
  assert.match(run.detail!, /成功 1 条，失败 1 条.*Moby.*review failed/)
})
