import assert from 'node:assert/strict'
import { existsSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { testTempDir, trackDisposable } from '../../../test/fixtures/cleanup.ts'
import { desktopTool, localAgents } from '../src/runtime/agent.ts'
import type { Call, Input, Message } from '../src/runtime/providers.ts'
import type { Approve, Tool } from '../src/runtime/files.ts'
import type { ToolMiddleware } from '@cete/core/runtime/tool-execution.ts'

interface Tools {
  register(tool: Tool): () => void
  restrict(options: { deny: string[] }): void
  getAll(): Tool[]
}

interface Context {
  get(name: 'tools'): Tools
  on(name: 'tools/execute', middleware: ToolMiddleware): () => void
}

function call(id: string, name: string, args = '{}'): Call {
  return { type: 'tool-call', id, name, arguments: args }
}

function customTool(name: string, execute: Tool['execute']): Tool {
  return { name, description: name, parameters: { type: 'object' }, execute }
}

function noApproval(): Promise<boolean> {
  return assert.fail('must not prompt for approval')
}

async function turn(t: TestContext, calls: Call[], options: {
  tools?: Tool[]
  extensions?: () => Tool[]
  allowExtension?: (roleId: string, toolName: string) => boolean
  workspace?: Parameters<ReturnType<typeof localAgents>['create']>[0]['meta']['ceteWorkspace']
  permission?: 'read-only' | 'workspace-write'
  approve?: Approve
  setup?: (ctx: Context) => void
  cwd?: string
  signal?: AbortSignal
} = {}) {
  const results: Message[] = []
  const visible: string[][] = []
  const model = { async *stream(input: Input) {
    visible.push(input.tools?.map(tool => tool.name) ?? [])
    if (visible.length === 1) {
      for (const block of calls) yield { type: 'block-end' as const, block }
    } else {
      results.push(...input.messages.filter(message => message.role === 'tool'))
      yield { type: 'text-delta' as const, text: 'Done' }
    }
  } }
  const service = localAgents(model, options.approve ?? noApproval, () => 3, {
    tools: options.tools, extensions: options.extensions, allowExtension: options.allowExtension,
  })
  const resource = trackDisposable(t, await service.create({
    sessionId: 'test-session', meta: {
      cwd: options.cwd ?? realpathSync.native(testTempDir(t, 'cete-tools-')),
      ceteWorkspace: options.workspace, cetePermission: options.permission,
    },
    agentOptions: { model: 'deepseek-flash' }, signal: options.signal ?? new AbortController().signal,
    async setup(ctx) { options.setup?.(ctx as Context) },
  }))
  return { agent: resource.agent, results, visible }
}

function toolResults(results: Message[]) {
  return results.map(result => {
    const block = result.content[0]
    assert.ok(block?.type === 'text')
    return [result.toolCallId, result.isError, block.text]
  })
}

test('changing access during approval revokes the write and refreshes tools and folders on the next step', async t => {
  const cwd = realpathSync.native(testTempDir(t, 'cete-live-scope-'))
  const extra = realpathSync.native(testTempDir(t, 'cete-live-reference-'))
  const reference = join(extra, 'reference.txt')
  writeFileSync(reference, 'reference')
  let step = 0
  let policy: 'workspace-write' | 'read-only' | 'auto' = 'workspace-write'
  const service = localAgents({ async *stream(input) {
    const writable = input.tools?.some(tool => tool.name === 'write')
    if (++step === 1) {
      assert.ok(writable)
      yield { type: 'block-end' as const, block: call('1', 'write', '{"file_path":"blocked","content":"old"}') }
    } else if (step === 2) {
      assert.equal(writable, false)
      assert.ok(input.system?.includes(JSON.stringify(extra)))
      yield { type: 'block-end' as const, block: call('2', 'read', JSON.stringify({ file_path: reference })) }
    } else if (step === 3) {
      assert.match(JSON.stringify(input.messages.at(-1)), /reference/)
      policy = 'auto'
      yield { type: 'block-end' as const, block: call('3', 'list') }
    } else if (step === 4) {
      assert.ok(writable)
      yield { type: 'block-end' as const, block: call('4', 'write', '{"file_path":"allowed","content":"new"}') }
    } else yield { type: 'text-delta' as const, text: 'Done' }
  } }, async () => {
    assert.equal(policy, 'workspace-write')
    policy = 'read-only'
    return true
  }, () => 6)
  const access = () => {
    const permission = policy
    const primary = permission === 'auto' ? extra : cwd
    return { cwd: primary, permission, writeCwds: permission === 'read-only' ? [] : [primary],
      extraCwds: permission === 'workspace-write' ? [] : [primary === cwd ? extra : cwd], current: () => permission === policy }
  }
  const { agent } = trackDisposable(t, await service.create({
    sessionId: 'live', meta: { cwd, cetePermission: policy, ceteWorkspace: access(), refreshAccess: access },
    agentOptions: { model: 'test' }, signal: new AbortController().signal, async setup() {},
  }))
  await agent.whenIdle()
  assert.equal(step, 5)
  assert.equal(existsSync(join(cwd, 'blocked')), false)
  assert.equal(existsSync(join(cwd, 'allowed')), false)
  assert.equal(existsSync(join(extra, 'allowed')), true)
})

test('desktop rejects duplicate names and a registration disposer removes only its own entry', async t => {
  const probe = customTool('probe', async () => 'first tool')
  const { agent, results, visible } = await turn(t, [call('1', 'probe')], { setup(ctx) {
    const tools = ctx.get('tools')
    assert.throws(() => tools.register(customTool('read', async () => assert.fail('workspace read replaced'))), /already registered/)
    const remove = tools.register(probe)
    assert.throws(() => tools.register(customTool('probe', async () => assert.fail('duplicate tool ran'))), /already registered/)
    remove()
    const removeAgain = tools.register(probe)
    remove()
    assert.ok(tools.getAll().includes(probe))
    removeAgain()
    tools.register(customTool('probe', async () => 'current tool'))
  } })
  await agent.whenIdle()
  assert.equal(visible[0]?.filter(name => name === 'probe').length, 1)
  assert.deepEqual(toolResults(results), [['1', false, 'current tool']])
})

test('desktop rechecks registration identity, deny rules and role permissions at dispatch', async t => {
  let called = 0
  const probe = customTool('probe', async () => { called++; return 'probe' })
  let makeReadOnly: () => void
  const { agent, results, visible } = await turn(t, [
    call('1', 'probe'), call('2', 'git_diff', '{"file_path":"old.txt"}'),
    call('3', 'write', '{"file_path":"new.txt","content":"new"}'), call('4', 'probe'),
  ], { setup(ctx) {
    const tools = ctx.get('tools')
    const remove = tools.register(probe)
    ctx.on('tools/execute', async (exec, next) => {
      await Promise.resolve()
      if (exec.callId === '1') {
        remove()
        tools.register(probe)
      }
      if (exec.callId === '2') tools.restrict({ deny: ['read'] })
      if (exec.callId === '3') makeReadOnly()
      return next()
    })
  } })
  makeReadOnly = () => { agent.session.policy = 'read-only' }
  await agent.whenIdle()
  assert.deepEqual(toolResults(results), [
    ['1', true, 'This tool is not allowed.'], ['2', true, 'This tool is not allowed.'], ['3', true, 'This tool is not allowed.'], ['4', false, 'probe'],
  ])
  assert.equal(called, 1)
  assert.ok(!visible[1]?.some(name => name === 'write' || name === 'read' || name === 'git_diff'))
})

test('desktop validates workspace arguments before middleware and after middleware edits them', async t => {
  const cwd = realpathSync.native(testTempDir(t, 'cete-schema-'))
  writeFileSync(join(cwd, 'note.txt'), 'note 4')
  const seen: string[] = []
  const { agent, results } = await turn(t, [
    call('1', 'read', '{'), call('2', 'read', '[]'), call('3', 'read'),
    call('4', 'read', '{"file_path":24}'), call('5', 'read', '{"file_path":"note.txt","extra":true}'),
    call('6', 'grep', '{"file_path":"note.txt","pattern":4}'),
    call('7', 'read', '{"file_path":"note.txt"}'), call('8', 'read', '{"file_path":"note.txt"}'),
  ], { cwd, setup(ctx) {
    ctx.on('tools/execute', async (exec, next) => {
      seen.push(exec.callId)
      if (exec.callId === '7') exec.arguments.file_path = 4
      return next()
    })
  } })
  await agent.whenIdle()
  assert.deepEqual(seen, ['7', '8'])
  assert.deepEqual(results.map(result => result.isError), [true, true, true, true, true, true, true, false])
  assert.deepEqual(toolResults(results.slice(-1)), [['8', false, '1\tnote 4']])
})

test('desktop checks declared outputs before rendering and disposes only the matching middleware', async t => {
  const probe: Tool = {
    ...customTool('probe', async () => 'bad result'),
    output: { schema: { type: 'number' }, render: () => assert.fail('invalid result reached renderer') },
  }
  let visits = 0
  const { agent, results } = await turn(t, [call('1', 'probe')], { tools: [probe], setup(ctx) {
    const middleware: ToolMiddleware = async (_exec, next) => { visits++; return next() }
    const disposeFirst = ctx.on('tools/execute', middleware)
    ctx.on('tools/execute', middleware)
    disposeFirst()
    disposeFirst()
  } })
  await agent.whenIdle()
  assert.equal(visits, 1)
  assert.equal(results[0]?.isError, true)
  assert.match(String(toolResults(results)[0]?.[2]), /invalid output/)
})

test('a tool timeout reaches in-flight work and waits for it to settle before running the next tool', async t => {
  const timeout = Promise.withResolvers<void>()
  const finish = Promise.withResolvers<void>()
  let drained = false
  let nextInvoked = false
  const slow: Tool = { ...customTool('slow', async (_args, exec) => {
    await new Promise<void>(resolve => exec.signal.addEventListener('abort', () => resolve(), { once: true }))
    assert.equal(exec.signal.reason.name, 'TimeoutError')
    timeout.resolve()
    await finish.promise
    drained = true
    return 'late success'
  }), timeoutMs: 15 }
  const probe = customTool('probe', async (_args, exec) => {
    nextInvoked = true
    assert.ok(drained)
    assert.equal(exec.signal.aborted, false)
    return 'probe'
  })
  const { agent, results } = await turn(t, [call('1', 'slow'), call('2', 'probe')], { tools: [slow, probe] })
  const run = agent.whenIdle()
  await timeout.promise
  assert.equal(nextInvoked, false)
  finish.resolve()
  await run
  assert.deepEqual(toolResults(results), [['1', true, 'Tool execution timed out.'], ['2', false, 'probe']])
})

test('a timed-out middleware cannot dispatch after it resumes', async t => {
  const tool: Tool = { ...customTool('probe', async () => assert.fail('late tool dispatched')), timeoutMs: 15 }
  const { agent, results } = await turn(t, [call('1', 'probe')], { tools: [tool], setup(ctx) {
    ctx.on('tools/execute', async (exec, next) => {
      await new Promise<void>(resolve => exec.signal.addEventListener('abort', () => resolve(), { once: true }))
      return next()
    })
  } })
  await agent.whenIdle()
  assert.deepEqual(toolResults(results), [['1', true, 'Tool execution timed out.']])
})

test('cancelling a desktop turn fences a late write approval and stops subsequent tools', async t => {
  const cwd = realpathSync.native(testTempDir(t, 'cete-cancel-'))
  const approval = Promise.withResolvers<AbortSignal>()
  const decision = Promise.withResolvers<boolean>()
  const probe = customTool('probe', async () => assert.fail('cancelled turn called another tool'))
  const { agent, visible } = await turn(t, [call('1', 'write', '{"file_path":"new.txt","content":"new"}'), call('2', 'probe')], {
    cwd, permission: 'workspace-write', tools: [probe], async approve(_request, signal) {
      approval.resolve(signal)
      return decision.promise
    },
  })
  const idle = agent.whenIdle()
  const signal = await approval.promise
  agent.cancel()
  assert.equal(signal.aborted, true)
  decision.resolve(true)
  await assert.rejects(idle, { name: 'AbortError' })
  assert.equal(existsSync(join(cwd, 'new.txt')), false)
  assert.equal(visible.length, 1)
})

test('a write approval cannot commit after a tool is denied', async t => {
  const cwd = realpathSync.native(testTempDir(t, 'cete-revoke-'))
  let tools: Tools
  const { agent, results } = await turn(t, [call('1', 'write', '{"file_path":"new.txt","content":"new"}')], {
    cwd, permission: 'workspace-write', setup(ctx) { tools = ctx.get('tools') }, async approve() {
      tools.restrict({ deny: ['write'] })
      return true
    },
  })
  await agent.whenIdle()
  assert.equal(existsSync(join(cwd, 'new.txt')), false)
  assert.deepEqual(toolResults(results), [['1', true, 'This tool is not allowed.']])
})

test('desktop roster approval uses the turn deadline and rechecks grants after consent', async t => {
  let committed = false
  let revoke = () => {}
  const roster = desktopTool({
    ...customTool('cete_bot_manage', async () => { committed = true }),
    timeoutMs: 15_000,
  }, async () => {
    revoke()
    return true
  })
  assert.ok(roster)
  assert.equal(roster.timeoutMs, undefined)
  const { agent, results } = await turn(t, [call('1', roster.name, '{"action":"create","name":"Example"}')], {
    tools: [roster],
    setup(ctx) { revoke = () => ctx.get('tools').restrict({ deny: [roster.name] }) },
  })
  await agent.whenIdle()
  assert.equal(committed, false)
  assert.equal(results[0]?.isError, true)
})

test('extension tools are visible and executable only with a current writable role grant', async t => {
  const cwd = realpathSync.native(testTempDir(t, 'cete-extensions-'))
  const tool = customTool('ext_probe', async () => 'authorized')
  const options = {
    cwd, extensions: () => [tool],
    workspace: { roleId: 'role-a', role: 'Name', extraCwds: [], writeCwds: [cwd], current: () => true },
    allowExtension: (roleId: string, name: string) => roleId === 'role-a' && name === tool.name,
  }
  const calls = [call('1', tool.name)]
  const cases = [
    { overrides: {}, allowed: true },
    { overrides: { allowExtension: undefined }, allowed: false },
    { overrides: { workspace: { ...options.workspace, roleId: 'role-b' } }, allowed: false },
    { overrides: { workspace: { ...options.workspace, writeCwds: [] } }, allowed: false },
    { overrides: { permission: 'read-only' as const }, allowed: false },
  ]
  for (const { overrides, allowed } of cases) {
    const { agent, visible, results } = await turn(t, calls, { ...options, ...overrides })
    await agent.whenIdle()
    assert.equal(visible[0]?.includes(tool.name), allowed)
    assert.deepEqual(toolResults(results), [['1', !allowed, allowed ? 'authorized' : 'This tool is not allowed.']])
  }
})

test('extension authorization is rechecked after middleware resumes', async t => {
  const cwd = realpathSync.native(testTempDir(t, 'cete-extension-revoke-'))
  const tool = customTool('ext_probe', async () => assert.fail('revoked tool executed'))
  let current = true
  const { agent, visible, results } = await turn(t, [call('1', tool.name)], {
    cwd, extensions: () => [tool], allowExtension: () => true,
    workspace: { roleId: 'role-a', extraCwds: [], writeCwds: [cwd], current: () => current },
    setup(ctx) {
      ctx.on('tools/execute', async (_exec, next) => {
        current = false
        return next()
      })
    },
  })
  await agent.whenIdle()
  assert.ok(visible[0]?.includes(tool.name))
  assert.ok(!visible[1]?.includes(tool.name))
  assert.deepEqual(toolResults(results), [['1', true, 'This tool is not allowed.']])
})

test('repeated IDs, missing IDs and oversized batches are rejected before dispatch', async t => {
  const tool = customTool('probe', async () => assert.fail('invalid batch executed'))
  const cases = [
    { calls: [call('1', tool.name), call('1', tool.name)], error: /duplicate tool call/ },
    { calls: [call('1', tool.name), call('', tool.name)], error: /invalid tool call/ },
    { calls: Array.from({ length: 65 }, (_, i) => call(String(i), tool.name)), error: /tool call limit/ },
  ]
  for (const entry of cases) {
    const { agent, visible } = await turn(t, entry.calls, { tools: [tool] })
    await assert.rejects(agent.whenIdle(), entry.error)
    assert.equal(visible.length, 1)
  }
})

test('waiting concurrently shares one turn and cancellation closes a stalled model stream', async t => {
  const cwd = realpathSync.native(testTempDir(t, 'cete-model-abort-'))
  const receiving = Promise.withResolvers<void>()
  const closed = Promise.withResolvers<void>()
  const pending = Promise.withResolvers<IteratorResult<never>>()
  let starts = 0
  const service = localAgents({ stream() {
    starts++
    return { [Symbol.asyncIterator]() { return {
      next() { receiving.resolve(); return pending.promise },
      async return() { closed.resolve(); return { done: true, value: undefined } },
    } } }
  } }, noApproval, () => 3)
  const { agent } = trackDisposable(t, await service.create({
    sessionId: 'stalled', meta: { cwd }, agentOptions: { model: 'test' }, signal: new AbortController().signal,
    async setup() {},
  }))
  const idle = agent.whenIdle()
  assert.equal(agent.whenIdle(), idle)
  await receiving.promise
  agent.cancel()
  await assert.rejects(idle, { name: 'AbortError' })
  await closed.promise
  assert.equal(agent.whenIdle(), idle)
  assert.equal(starts, 1)
  pending.resolve({ done: true, value: undefined })
})
