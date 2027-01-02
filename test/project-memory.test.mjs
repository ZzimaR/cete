import assert from 'node:assert/strict'
import { mkdirSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { CeteMemoryService } from '../packages/core/src/memory/service.ts'
import { CeteRuntime, CeteStore, createCeteFetchRoutes } from '../packages/core/src/host.ts'
import { registerAgentExperienceTools } from '../packages/core/src/agent-tools.ts'
import { recallMemories, searchMemories } from '../packages/core/src/memory/recall/retrieval.ts'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

/** One room working in two folders, with a model that answers with `reply`. */
function fixture(t, config = {}) {
  const root = realpathSync.native(testTempDir(t, 'cete-project-memory-'))
  const folder = name => { const dir = join(root, name); mkdirSync(dir); return dir }
  const store = new CeteStore(join(root, 'data'))
  const model = { reply: '{}' }
  const llm = {
    listProviders: () => [{ id: 'mock', models: [{ id: 'm', name: 'm' }], available: true }],
    async *stream() {
      yield { type: 'text-delta', text: model.reply }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const runtime = trackDisposable(t, new CeteRuntime({ get: k => k === 'llm' ? llm : undefined }, store, config))
  const bot = store.saveBot({ name: 'Mika', mode: 'chat', modelConfig: { source: 'dsh', provider: 'mock', model: 'm' } })
  const room = store.saveBot({ name: 'Team', kind: 'room', memberIds: [bot.id] })
  const open = cwd => {
    const session = store.createSession(room.id, { title: 'Work', project: { cwd } })
    return { sessionId: session.id, projectId: session.project.id }
  }
  const [alpha, beta] = [open(folder('alpha')), open(folder('beta'))]
  const say = async (text, { sessionId }, opts = {}) => {
    const ref = { targetId: room.id, sessionId }
    const user = store.appendMessage(ref, { role: 'user', status: 'done', text })
    const reply = store.appendMessage(ref, { role: 'bot', senderId: bot.id, status: 'done', text: '收到。' })
    return runtime.extractMemoriesForRun(room, user, [reply], { sessionId, ...opts })
  }
  const prompt = async ({ sessionId } = {}) => (await runtime.maintenance.buildContext({
    speaker: bot, room, conversationId: room.id, sessionId, userText: '包管理器用什么', baseSystemPrompt: '',
    allSkills: [], memoryService: runtime.memory,
  }, new AbortController().signal)).systemPrompt
  return { store, runtime, db: runtime.memory, bot, room, alpha, beta, say, prompt, model }
}

test('A decision made in one project never reaches another one', async t => {
  const { db, bot, room, alpha, beta, prompt } = fixture(t)
  const add = (content, extra) => db.create({ scope: 'room', scopeId: room.id, type: 'decision', content, ...extra })
  add('包管理器用 pnpm', { projectId: alpha.projectId })
  add('包管理器用 npm', { projectId: beta.projectId, pinned: true })
  add('包管理器要锁定版本')
  assert.match(await prompt(alpha), /\[this project\].*包管理器用 pnpm/)
  assert.doesNotMatch(await prompt(alpha), /用 npm/)
  assert.match(await prompt(alpha), /they win inside this project/)
  assert.match(await prompt(beta), /用 npm/)
  assert.doesNotMatch(await prompt(beta), /用 pnpm/)
  for (const place of [alpha, beta, undefined]) assert.match(await prompt(place), /要锁定版本/)
  // The original conversation has no folder, so it only sees what the whole room decided.
  assert.doesNotMatch(await prompt(), /用 p?npm/)
  const options = { botId: bot.id, roomId: room.id, queryText: '包管理器' }
  assert.equal(searchMemories(db, { ...options, projectId: beta.projectId }).length, 2)
  assert.equal(recallMemories(db, options).memories.length, 1)
})

test('Agent tools save to the project, and cannot read or change another one', async t => {
  const { db, bot, room, alpha, beta } = fixture(t)
  const tools = new Map()
  const mount = projectId => registerAgentExperienceTools({ tools: { register: tool => tools.set(tool.name, tool) }, bot, room, projectId,
    conversationId: room.id, deniedTools: new Set(), memoryService: db, memoryWritePolicy: 'learn', allSkills: [] })
  const call = (name, args) => tools.get('cete_memory_' + name).execute(args)
  mount(alpha.projectId)
  await call('save', { content: '接口用 REST', type: 'decision' })
  await call('save', { content: '回复要简短', type: 'preference' })
  for (const p of db.list({ status: 'pending' })) db.confirmPending(p.id, { action: 'approve' })
  const [decision] = db.list({ type: 'decision' })
  assert.equal(decision.projectId, alpha.projectId)
  assert.equal(db.list({ type: 'preference' })[0].projectId, undefined)
  assert.match((await call('list', {})).summary, /this project only.*接口用 REST/)
  mount(beta.projectId)
  assert.doesNotMatch((await call('list', {})).summary, /REST/)
  assert.match((await call('list', {})).summary, /回复要简短/)
  await assert.rejects(call('update', { id: decision.id, content: '接口用 gRPC' }), { code: 'CETE_INVALID_ARGS' })
})

test('Learning keeps a new decision in its project instead of rewriting the one of the whole room', async t => {
  const { db, room, alpha, beta, say, model } = fixture(t, { memoryWritePolicy: 'learn', backgroundModelMode: 'follow_bot' })
  const shared = db.create({ scope: 'room', scopeId: room.id, type: 'decision', content: '构建脚本用 npm 运行' })
  const update = content => JSON.stringify({ suggestions: [{ action: 'update', targetMemoryId: shared.id, scope: 'room', type: 'decision', content, importance: 4 }] })
  model.reply = update('构建脚本用 pnpm 运行')
  assert.equal(await say('以后构建脚本改用 pnpm 运行，记住这个决定', alpha, { force: true }), 1)
  const [pending] = db.list({ status: 'pending' })
  assert.deepEqual([pending.suggestedAction, pending.projectId, pending.targetMemoryId], ['add', alpha.projectId, undefined])
  db.confirmPending(pending.id, { action: 'approve' })
  assert.equal(db.get(shared.id).content, '构建脚本用 npm 运行')
  // The user can still decide that it counts for the whole room.
  model.reply = update('构建脚本用 bun 运行')
  await say('以后构建脚本改用 bun 运行，记住这个决定', beta, { force: true })
  const [other] = db.list({ status: 'pending' })
  assert.equal(other.projectId, beta.projectId)
  assert.equal(db.confirmPending(other.id, { action: 'approve', projectId: null }).applied.projectId, undefined)
})

test('Agreements quoted by the learning policy belong to the project they were made in', async t => {
  const { db, alpha, say, model, prompt, beta } = fixture(t, { memoryWritePolicy: 'learn', backgroundModelMode: 'follow_bot' })
  model.reply = '{"authority":false,"decision":"keep"}'
  assert.equal(await say('以后包管理器统一用 pnpm', alpha), 1)
  assert.equal(db.list()[0].projectId, alpha.projectId)
  assert.match(await prompt(alpha), /统一用 pnpm/)
  assert.doesNotMatch(await prompt(beta), /统一用 pnpm/)
})

test('A project only narrows memory that stays in one conversation', t => {
  const db = new CeteMemoryService(testTempDir(t, 'cete-project-scope-'))
  trackDisposable(t, db)
  const add = extra => db.create({ content: 'x' + Math.random(), projectId: 'p1', ...extra })
  assert.equal(add({ scope: 'user' }).projectId, undefined)
  assert.equal(add({ scope: 'bot', scopeId: 'b' }).projectId, undefined)
  assert.equal(add({ scope: 'bot', scopeId: 'b', dmOnly: true }).projectId, 'p1')
  const memory = add({ scope: 'room', scopeId: 'r1' })
  assert.equal(db.update(memory.id, { pinned: true }).projectId, 'p1')
  assert.equal(db.update(memory.id, { scopeId: 'r2' }).projectId, undefined)
  assert.equal(db.update(memory.id, { projectId: 'p2' }).projectId, 'p2')
  assert.equal(db.update(memory.id, { projectId: null }).projectId, undefined)
})

test('Memory saved before projects existed still counts everywhere', t => {
  const dir = testTempDir(t, 'cete-project-upgrade-')
  const old = new CeteMemoryService(dir)
  old.create({ scope: 'room', scopeId: 'r', type: 'decision', content: '旧决定' })
  old.dispose()
  const raw = new DatabaseSync(join(dir, 'memory.sqlite'))
  raw.exec('ALTER TABLE memories DROP COLUMN project_id')
  raw.close()
  const db = new CeteMemoryService(dir)
  trackDisposable(t, db)
  for (const projectId of [undefined, 'p1']) {
    assert.equal(recallMemories(db, { botId: 'b', roomId: 'r', projectId, queryText: '旧决定' }).memories.length, 1)
  }
})

test('A restored memory of a missing project is never widened without asking', async t => {
  const { runtime, db, room } = fixture(t)
  const memory = db.create({ scope: 'room', scopeId: room.id, content: '只用在旧项目', projectId: 'gone', status: 'pending' })
  const route = createCeteFetchRoutes(runtime).find(item => item.path === '/api/cete/memories-confirm')
  const confirm = async body => (await route.fetch(new Request('http://127.0.0.1' + route.path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: memory.id, action: 'approve', ...body }),
  }))).json()
  const rejected = await confirm()
  assert.equal(rejected.code, 'CETE_INVALID_ARGS')
  assert.deepEqual(rejected.notice, { key: 'Its project is not on this computer. Edit it and choose the projects first.' })
  assert.equal(db.get(memory.id).status, 'pending')
  assert.equal((await confirm({ projectId: null })).ok, true)
  assert.deepEqual([db.get(memory.id).status, db.get(memory.id).projectId], ['active', undefined])
})
