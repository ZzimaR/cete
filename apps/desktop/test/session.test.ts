import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CeteRuntime, CeteStore, registerCeteTools } from '../lib/test-runtime.mjs'
import { testTempDir, trackDisposable } from '../../../test/fixtures/cleanup.ts'
import { defaultDesktopPolicy, desktopPolicies, type DesktopPolicy } from '@cete/contracts/desktop.ts'
import { desktopApproval } from '../src/runtime/policy.ts'
import { localAgents } from '../src/runtime/agent.ts'
import type { Tool } from '../src/runtime/files.ts'
import type { Input } from '@cete/core/runtime/model.ts'
import { ModelClient } from '../src/runtime/providers.ts'
import { official as provider } from '@cete/contracts/providers.ts'

test('Desktop honors clean history and effective file permissions on the actual provider request', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-profile-'), { seedDefaults: false })
  const cwd = testTempDir(t, 'cete-files-')
  const other = testTempDir(t, 'cete-extra-')
  const file = join(other, 'test.md')
  const model = 'deepseek-flash'
  const llm = new ModelClient(() => ({ model, reasoningEffort: 'off', maxToolSteps: 3 }), () => 'test-only')
  let approvals = 0
  const tools: Tool[] = []
  const services = {
    agents: localAgents(llm, async () => { approvals++; return true }, () => 3, { tools }),
    agentDefaultModel: { currentSelection: () => ({ provider, model }) },
    llm,
  }
  const context = {
    tools: { register(tool: Tool) {
      if (tool.name === 'cete_history') tools.push(tool)
      return () => {}
    } },
    get: (name: keyof typeof services) => services[name], effect() {},
  }
  const runtime = trackDisposable(t, new CeteRuntime(context as never, store, {
    memoryWritePolicy: 'suggest', backgroundModelMode: 'off',
  }))
  registerCeteTools(context as never, runtime)
  const bot = store.saveBot({
    name: 'Reader', mode: 'agent', permissionPreset: 'read-only', deniedTools: ['read'], cwd,
    extraCwds: [other], workspaceWriteCwds: [other],
    roleMemory: { enabled: true, content: 'ROLE-MARKER' },
  })
  const isolated = store.createSession(bot.id, { title: 'Independent', contextMode: 'clean' }).id
  const shared = store.createSession(bot.id, { title: 'Main' }).id
  store.appendMessage(bot.id, { role: 'user', text: 'LEGACY-MARKER', status: 'done' })
  runtime.memory.create({ scope: 'bot', scopeId: bot.id, type: 'constraint', content: 'PERSISTED-MARKER', pinned: true })

  type RequestBody = { messages: { content: string }[]; tools: { function: { name: string; parameters: { type: string } } }[] }
  const requests: RequestBody[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
    requests.push(JSON.parse(String(options.body)))
    const invoke = requests.length % 2 === 1
    // Deliberately request write even when not advertised. Only the authorized turn can reach approval.
    const call = (index: number, name: string, args: object) => ({
      index, id: 'call-' + index, function: { name, arguments: JSON.stringify(args) },
    })
    const delta = invoke ? { tool_calls: [
      call(0, 'write', { file_path: file, content: 'done' }),
      call(1, 'cete_history', { bot: bot.id }),
      call(2, 'cete_history', { bot: bot.id, sessionId: requests.length === 1 ? store.getSession(bot.id).id : isolated }),
    ] } : { content: 'OK' }
    const frame = { choices: [{ delta, finish_reason: invoke ? 'tool_calls' : 'stop' }] }
    return new Response('data: ' + JSON.stringify(frame) + '\n\ndata: [DONE]\n\n')
  })
  const ask = (sessionId: string, text: string) => runtime.ask({ botIdOrName: bot.id, sessionId, text })
  const names = (index: number) => requests[index]!.tools.map(t => t.function.name)
  await ask(isolated, 'CLEAN-MARKER')
  assert.equal(requests.length, 2)
  assert.ok(names(0).includes('list'))
  assert.ok(!names(0).some(name => ['read', 'write', 'edit'].includes(name) || name.startsWith('cete_memory_')))
  assert.doesNotMatch(JSON.stringify(requests[0]!.messages), /ROLE-MARKER|LEGACY-MARKER|PERSISTED-MARKER|写入文件|编辑文件/)
  assert.equal(approvals, 0)
  assert.equal(existsSync(file), false)
  const steps = (sessionId: string) => store.readAllMessages({ targetId: bot.id, sessionId }).at(-1)?.steps
  assert.deepEqual(steps(isolated)?.map(step => step.status), ['error', 'done', 'error'])
  assert.match(requests[1]!.messages.at(-2)!.content, /CLEAN-MARKER/)
  assert.doesNotMatch(JSON.stringify(requests[1]!.messages), /LEGACY-MARKER/)

  store.saveBot({ ...bot, permissionPreset: 'workspace-write' })
  await ask(shared, 'Write now')
  assert.equal(requests.length, 4)
  assert.ok(names(2).includes('write') && !names(2).includes('read'))
  assert.ok(names(2).some(name => name.startsWith('cete_memory_')))
  for (const tool of requests[2]!.tools) assert.equal(tool.function.parameters.type, 'object', tool.function.name)
  const prompt = JSON.stringify(requests[2]!.messages)
  assert.ok(requests[2]!.messages[0]!.content.includes(JSON.stringify(realpathSync.native(other))))
  assert.ok(requests[2]!.messages[0]!.content.includes('Primary (read-only)'))
  assert.match(prompt, /ROLE-MARKER/)
  assert.match(prompt, /PERSISTED-MARKER/)
  assert.doesNotMatch(prompt, /CLEAN-MARKER|LEGACY-MARKER/)
  assert.equal(approvals, 1, steps(shared)?.[0]?.resultPreview)
  assert.equal(readFileSync(file, 'utf8'), 'done')
  assert.deepEqual(steps(shared)?.map(step => step.status), ['done', 'done', 'error'])
  assert.match(requests[3]!.messages.at(-2)!.content, /Write now/)
  assert.doesNotMatch(JSON.stringify(requests[3]!.messages), /CLEAN-MARKER|LEGACY-MARKER/)
})

/** A Desktop runtime whose model plays a script, one entry for each request. */
function scripted(t: TestContext, script: (input: Input, index: number) => { text?: string; calls?: [string, object][] }) {
  const store = new CeteStore(testTempDir(t, 'cete-profile-'), { seedDefaults: false })
  const cwd = realpathSync.native(testTempDir(t, 'cete-files-'))
  const inputs: Input[] = []
  const model = { async *stream(input: Input) {
    inputs.push({ ...input, messages: structuredClone(input.messages) })
    const { text, calls } = script(input, inputs.length - 1)
    if (text) yield { type: 'text-delta' as const, text }
    for (const [index, [name, args]] of (calls ?? []).entries()) {
      yield { type: 'block-end' as const, block: { type: 'tool-call' as const, id: `c${inputs.length}-${index}`, name, arguments: JSON.stringify(args) } }
    }
  }, listModels: async () => [], listProviders: () => [] }
  const approvals: string[] = []
  let standing: DesktopPolicy | undefined
  const services: Record<string, unknown> = {
    agents: localAgents(model, async ask => { approvals.push(ask.kind); return true }, () => 5, { defaultPolicy: () => standing ?? defaultDesktopPolicy }), llm: model,
    agentDefaultModel: { currentSelection: () => ({ provider, model: 'deepseek-flash' }) },
  }
  const runtime = trackDisposable(t, new CeteRuntime({
    tools: { register: () => () => {} }, get: (name: string) => services[name], effect() {},
  } as never, store, { memoryWritePolicy: 'manual', backgroundModelMode: 'off' }))
  const bot = store.saveBot({ name: 'Worker', mode: 'agent', permissionPreset: 'workspace-write', cwd, workspaceWriteCwds: [cwd] })
  return { store, cwd, inputs, runtime, bot, approvals, standing: (policy: DesktopPolicy) => { standing = policy } }
}

test('each desktop policy separates file edits, commands, web, extensions and roster changes', () => {
  const expected = {
    'read-only': ['deny', 'deny', 'ask', 'ask', 'ask'],
    'workspace-write': ['ask', 'ask', 'ask', 'ask', 'ask'],
    auto: ['allow', 'ask', 'allow', 'ask', 'ask'],
    'danger-full-access': ['allow', 'allow', 'allow', 'ask', 'ask'],
  }
  for (const policy of desktopPolicies) {
    const check = (kind: Parameters<typeof desktopApproval>[1]['kind'], tool: string) => desktopApproval(policy, { kind, tool })
    assert.deepEqual([check('edit', 'edit'), check('tool', 'pwsh'), check('web', 'web_fetch'),
      check('tool', 'ext_demo'), check('roster', 'cete_bot_manage')], expected[policy])
    assert.equal(check('create', 'write'), check('edit', 'edit'))
    assert.equal(check('tool', 'bash'), check('tool', 'pwsh'))
    assert.equal(check('tool', 'unknown'), 'ask')
  }
})

for (const permission of desktopPolicies) test(`desktop project grants and restrictions under ${permission}`, async t => {
  const folder = realpathSync.native(testTempDir(t, 'cete-directory-'))
  const other = realpathSync.native(testTempDir(t, 'cete-other-'))
  const f = scripted(t, (_input, index) => index ? { text: 'done' } : { calls: [
    ['write', { file_path: 'ok.txt', content: 'done' }],
    ['write', { file_path: join(other, 'outside.txt'), content: 'no' }],
    ['write', { file_path: '.env', content: 'no' }],
    ['read', { file_path: '.env' }],
  ] })
  const session = f.store.createSession(f.bot.id, { title: 'Work', project: { cwd: folder }, permission })
  await f.runtime.ask({ botIdOrName: f.bot.id, sessionId: session.id, text: 'write' })
  assert.match(f.inputs[0]!.system!, /Desktop permissions/)
  assert.equal(existsSync(join(folder, 'ok.txt')), permission !== 'read-only')
  assert.equal(existsSync(join(other, 'outside.txt')), false)
  assert.equal(existsSync(join(folder, '.env')), false)
  assert.deepEqual(f.approvals, permission === 'workspace-write' ? ['create'] : [])
  const reply = f.store.readAllMessages({ targetId: f.bot.id, sessionId: session.id }).at(-1)!
  assert.deepEqual(reply.steps!.map(step => step.status), [permission === 'read-only' ? 'error' : 'done', 'error', 'error', 'error'])
})

test('Auto room members can read references and edit writable roots without approval', async t => {
  const other = realpathSync.native(testTempDir(t, 'cete-reference-'))
  const f = scripted(t, (_input, index) => index ? { text: 'done' } : { calls: [
    ['read', { file_path: join(other, 'notes.md') }],
    ['write', { file_path: 'result.md', content: 'done' }],
    ['write', { file_path: join(other, 'notes.md'), content: 'blocked' }],
    ['read', { file_path: join(other, '.env') }],
  ] })
  writeFileSync(join(other, 'notes.md'), 'ref')
  writeFileSync(join(other, '.env'), 'private')
  const room = f.store.saveBot({ name: 'Team', kind: 'room', memberIds: [f.bot.id], roomMode: 'once' })
  const session = f.store.createSession(room.id, { title: 'Task', workspace: { cwd: f.cwd, extraCwds: [other], writeCwds: [f.cwd] },
    memberPermissions: { [f.bot.id]: 'auto' } })
  const run = () => f.runtime.ask({ botIdOrName: room.id, sessionId: session.id, text: '@Worker Check' })
  await run()
  const reply = f.store.readAllMessages({ targetId: room.id, sessionId: session.id }).at(-1)!
  assert.deepEqual(reply.steps!.map(step => step.status), ['done', 'done', 'error', 'error'])
  assert.deepEqual(f.approvals, [])
  assert.equal(readFileSync(join(f.cwd, 'result.md'), 'utf8'), 'done')
  assert.equal(readFileSync(join(other, 'notes.md'), 'utf8'), 'ref')
  f.store.configureSession(room.id, session.id, { workspace: { cwd: f.cwd, extraCwds: [other], writeCwds: [] } })
  await run()
  assert.match(f.inputs.at(-1)!.system!, /Web tools: allow/)
  assert.ok(!f.inputs.at(-1)!.tools?.some(tool => tool.name === 'write'))
  f.store.configureSession(room.id, session.id, { permission: 'read-only' })
  await run()
  assert.match(f.inputs.at(-1)!.system!, /Web tools: ask/)
})

test('an agent without a choice of its own follows the default permission', async t => {
  let index = 0
  const f = scripted(t, () => index++ % 2 ? { text: 'done' } : { calls: [['write', { file_path: `${index}.txt`, content: 'x' }]] })
  f.store.saveBot({ ...f.bot, permissionPreset: null })
  await f.runtime.ask({ botIdOrName: f.bot.id, text: 'write' })
  assert.deepEqual(f.approvals, [])
  f.standing('workspace-write')
  await f.runtime.ask({ botIdOrName: f.bot.id, text: 'write' })
  assert.deepEqual(f.approvals, ['create'])
  f.store.saveBot({ ...f.bot, permissionPreset: 'auto' })
  await f.runtime.ask({ botIdOrName: f.bot.id, text: 'write' })
  assert.deepEqual(f.approvals, ['create'], 'a saved choice wins')
})

test('plan mode refuses every change until the user starts the work', async t => {
  const f = scripted(t, (_input, index) => index % 2 ? { text: index === 1 ? '# Add a file\n\n1. Write a.txt' : '# Done\n\nWrote a.txt.' }
    : { calls: [['write', { file_path: 'a.txt', content: 'x' }], ['list', { path: '.' }]] })
  const session = f.store.createSession(f.bot.id, { title: 'Work', planMode: true, permission: 'danger-full-access' })
  const ask = (text: string) => f.runtime.ask({ botIdOrName: f.bot.id, sessionId: session.id, text })
  await ask('change it')
  const names = f.inputs[0]!.tools!.map(tool => tool.name)
  assert.ok(names.includes('read') && names.includes('subagent') && !names.includes('write') && !names.includes('edit') && !names.includes('todo_write'))
  assert.match(f.inputs[0]!.system!, /\[Plan mode\]/)
  assert.equal(existsSync(join(f.cwd, 'a.txt')), false)
  const reply = () => f.store.readAllMessages({ targetId: f.bot.id, sessionId: session.id }).at(-1)!
  assert.deepEqual(reply().steps!.map(step => step.status), ['error', 'done'])
  assert.equal(reply().plan, true)

  f.store.setSessionPlanMode(f.bot.id, session.id, false)
  await ask('go')
  assert.doesNotMatch(f.inputs[2]!.system!, /\[Plan mode\]/)
  assert.equal(readFileSync(join(f.cwd, 'a.txt'), 'utf8'), 'x')
  assert.equal(reply().plan, undefined, 'a title outside plan mode is only a title')
})

test('the agent ticks off its own checklist, and a subagent has none', async t => {
  const list = (done: number) => ['todo_write', { todos: ['Read', 'Write', 'Check'].map((content, index) =>
    ({ content, status: index < done ? 'completed' : index === done ? 'in_progress' : 'pending' })) }] as [string, object]
  const f = scripted(t, input => {
    if (/You are a subagent/.test(input.system ?? '')) return { text: 'report' }
    const calls = input.messages.filter(message => message.role === 'assistant').length
    return calls === 0 ? { calls: [list(0), ['list', { path: '.' }]] }
      : calls === 1 ? { calls: [['subagent', { kind: 'general', description: 'x', prompt: 'y' }], ['todo_write', { todos: 'Read' }]] }
      : calls === 2 ? { calls: [list(3)] } : { text: 'finished' }
  })
  const session = f.store.createSession(f.bot.id, { title: 'Work' })
  await f.runtime.ask({ botIdOrName: f.bot.id, sessionId: session.id, text: 'do it' })
  const { steps } = f.store.readAllMessages({ targetId: f.bot.id, sessionId: session.id }).at(-1)!
  const lists = steps!.filter(step => step.name === 'todo_write')
  assert.deepEqual(lists.map(step => step.status), ['done', 'error', 'done'])
  assert.deepEqual(lists.map(step => step.todos?.map(item => item.status)), [undefined, undefined, ['completed', 'completed', 'completed']])
  assert.match(lists[2]!.resultPreview!, /3 of 3/)
  const offered = (sub: boolean) => f.inputs.filter(input => /You are a subagent/.test(input.system ?? '') === sub)
    .map(input => input.tools?.some(tool => tool.name === 'todo_write'))
  assert.ok(offered(false)[0])
  assert.deepEqual([...new Set(offered(true))], [false])
})

test('a finished command continues its conversation, but not forever without the user', async t => {
  const f = scripted(t, () => ({ text: 'seen' }))
  const session = f.store.createSession(f.bot.id, { title: 'Work' })
  const ref = { targetId: f.bot.id, sessionId: session.id }
  const finish = () => f.runtime.resumeAfterCommand(ref, '[Background command finished] npm test', { command: 'npm test', exitCode: 1 })
  await f.runtime.ask({ botIdOrName: f.bot.id, sessionId: session.id, text: 'run the tests' })
  await finish()
  const messages = f.store.readAllMessages(ref)
  assert.deepEqual(messages.map(message => message.finishedCommand), [undefined, undefined, { command: 'npm test', exitCode: 1 }, undefined])
  assert.match(JSON.stringify(f.inputs[1]!.messages), /Background command finished/)
  for (let index = 0; index < 10; index++) await finish()
  assert.equal(f.store.readAllMessages(ref).filter(message => message.finishedCommand).length, 8)
  await f.runtime.resumeAfterCommand({ targetId: 'gone' }, 'x', { command: 'x' })
})
