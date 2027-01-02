import assert from 'node:assert/strict'
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { testTempDir, trackDisposable } from '../../../test/fixtures/cleanup.ts'
import type { DesktopPolicy } from '@cete/contracts/desktop.ts'
import type { ToolProgress } from '@cete/core/turns/steps.ts'
import type { Block, Call, Input, Message } from '@cete/core/runtime/model.ts'
import { localAgents } from '../src/runtime/agent.ts'
import { projectInstructions } from '../src/runtime/instructions.ts'
import { workspaceScope } from '../src/runtime/workspace.ts'

const words = (message: Message | undefined) => message?.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('\n') ?? ''
type Reply = { text?: string; calls?: [string, object][] }

/** `answer` decides by looking at who asks: the main agent has no subagent prompt. */
async function run(t: TestContext, answer: (who: string, input: Input) => Reply | Promise<Reply>, options: {
  permission?: DesktopPolicy
  maxSubagents?: () => number
  subagentChanges?: EventTarget
  deny?: string[]
  signal?: AbortSignal
  files?: Record<string, string>
} = {}) {
  const cwd = realpathSync.native(testTempDir(t, 'cete-subagents-'))
  for (const [name, text] of Object.entries(options.files ?? {})) writeFileSync(join(cwd, name), text)
  let ids = 0
  const events: { type: string; data: any }[] = []
  const model = { async *stream(input: Input) {
    const who = /You are a subagent/.test(input.system ?? '') ? words(input.messages[0]) : 'main'
    const reply = await answer(who, input)
    if (reply.text) yield { type: 'text-delta' as const, text: reply.text }
    for (const [name, args] of reply.calls ?? []) {
      yield { type: 'block-end' as const, block: { type: 'tool-call', id: `c${++ids}`, name, arguments: JSON.stringify(args) } satisfies Call as Block }
    }
  } }
  const service = localAgents(model, async () => false, () => 20, { maxSubagents: options.maxSubagents, subagentChanges: options.subagentChanges })
  const { agent } = trackDisposable(t, await service.create({
    sessionId: 'host', meta: { cwd, cetePermission: options.permission }, agentOptions: { model: 'm' }, signal: options.signal ?? new AbortController().signal,
    async setup(ctx: any) {
      if (options.deny) ctx.get('tools').restrict({ deny: options.deny })
      ctx.on('session/event', (_session: unknown, event: { type: string; data: unknown }) => events.push(structuredClone(event)))
    },
  }))
  return { agent, cwd, events }
}

const asTool = (input: Input) => input.tools?.map(tool => tool.name) ?? []

test('subagents run at the same time, start fresh, and the reply waits for every report', { timeout: 20_000 }, async t => {
  const started = Promise.withResolvers<void>()
  const seen: string[] = []
  let running = 0, peak = 0
  const f = await run(t, async (who, input) => {
    if (who === 'main') {
      const reports = input.messages.map(words).filter(text => text.startsWith('[Subagent report]'))
      if (input.messages.length <= 1) return { calls: [1, 2, 3, 4, 5].map(n => ['subagent', { kind: 'explore', description: `Part ${n}`, prompt: `task ${n}` }]) }
      return { text: reports.length === 5 ? 'all in' : 'waiting' }
    }
    seen.push(who)
    assert.equal(input.messages.length, 1, 'a subagent does not see the conversation')
    peak = Math.max(peak, ++running)
    if (seen.length === 3) started.resolve()
    await started.promise
    await new Promise(resolve => setTimeout(resolve, 20))
    running--
    return { text: `report for ${who}` }
  })
  f.agent.steer({ role: 'user', content: [{ type: 'text', text: 'SECRET-CONTEXT' }] })
  await f.agent.whenIdle()
  assert.deepEqual(seen, [1, 2, 3, 4, 5].map(n => `task ${n}`))
  assert.equal(peak, 3)
  assert.deepEqual(f.events.filter(e => e.data.queued).map(e => e.data.callId), ['c4', 'c5'])
  const last = f.events.filter(event => event.type === 'assistant/message').at(-1)!
  assert.equal(words(last.data.message), 'all in')
  const done = f.events.filter(event => event.type === 'tool/progress').map(event => event.data as ToolProgress).filter(item => item.status === 'done')
  assert.deepEqual(done.map(item => item.text).sort(), [1, 2, 3, 4, 5].map(n => `report for task ${n}`))
})

test('an explorer cannot change files and no subagent gets more than the agent that started it', { timeout: 20_000 }, async t => {
  const tools: Record<string, string[]> = {}
  const f = await run(t, (who, input) => {
    if (who === 'main') {
      return input.messages.length > 1 ? { text: 'ok' } : { calls: [
        ['subagent', { kind: 'explore', description: 'look', prompt: 'look' }],
        ['subagent', { description: 'do', prompt: 'do' }],
      ] }
    }
    tools[who] ??= asTool(input)
    if (who === 'look' && input.messages.length === 1) return { calls: [['write', { file_path: 'x.txt', content: 'x' }]] }
    if (who === 'do' && input.messages.length === 1) return { calls: [['subagent', { description: 'deeper', prompt: 'deeper' }]] }
    return { text: input.messages.some(message => message.role === 'tool' && message.isError) ? 'refused' : 'done' }
  }, { deny: ['edit'] })
  f.agent.steer({ role: 'user', content: [{ type: 'text', text: 'go' }] })
  await f.agent.whenIdle()
  assert.ok(tools.look!.includes('read') && !tools.look!.includes('write') && !tools.look!.includes('subagent'))
  assert.ok(tools.do!.includes('write') && !tools.do!.includes('subagent') && !tools.do!.includes('edit'))
  assert.equal(tools.deeper, undefined, 'children cannot start more subagents')
  const refused = f.events.filter(event => event.type === 'tool/progress').map(event => event.data as ToolProgress).find(item => item.text === 'refused')
  assert.equal(refused?.steps?.[0]?.status, 'error')
})

test('general children inherit the approval preset and explorers remain read-only even with full access', async t => {
  for (const permission of ['read-only', 'workspace-write', 'auto', 'danger-full-access'] as const) {
    const f = await run(t, (who, input) => {
      if (input.messages.length > 1) return { text: 'done' }
      if (who === 'main') return { calls: ['general', 'explore'].map(kind => ['subagent', { kind, description: kind, prompt: kind }]) }
      return { calls: [['write', { file_path: who, content: 'x' }]] }
    }, { permission })
    f.agent.steer({ role: 'user', content: [{ type: 'text', text: 'go' }] })
    await f.agent.whenIdle()
    assert.equal(existsSync(join(f.cwd, 'explore')), false)
    assert.equal(existsSync(join(f.cwd, 'general')), permission === 'auto' || permission === 'danger-full-access')
  }
})

test('raising the limit drains queued tasks immediately and failure frees a slot', { timeout: 5000 }, async t => {
  const changes = new EventTarget()
  let limit = 1
  const seen: string[] = []
  const started = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const f = await run(t, async (who, input) => {
    if (who === 'main') return input.messages.length > 1 ? { text: 'ok' } :
      { calls: ['one', 'two', 'three'].map(prompt => ['subagent', { description: prompt, prompt }]) }
    seen.push(who)
    if (who === 'one') { started.resolve(); await release.promise }
    if (who === 'two') throw Error('failed')
    if (who === 'three') release.resolve()
    return { text: 'done' }
  }, { maxSubagents: () => limit, subagentChanges: changes })
  f.agent.steer({ role: 'user', content: [{ type: 'text', text: 'go' }] })
  const idle = f.agent.whenIdle()
  await started.promise
  while (!f.events.some(e => e.data.queued)) await new Promise(resolve => setTimeout(resolve, 5))
  assert.deepEqual(seen, ['one'])
  limit = 2
  changes.dispatchEvent(new Event('change'))
  await idle
  assert.deepEqual(seen, ['one', 'two', 'three'])
  assert.ok(f.events.some(e => e.data.status === 'error' && e.data.text === 'failed'))
})

test('a finished subagent can be asked again and remembers its work', { timeout: 20_000 }, async t => {
  let id = ''
  const f = await run(t, (who, input) => {
    if (who === 'main') {
      const reports = input.messages.map(words).filter(text => text.startsWith('[Subagent report]'))
      if (input.messages.length === 1) return { calls: [['subagent', { kind: 'explore', description: 'first', prompt: 'first' }]] }
      if (reports.length === 1 && !id) {
        id = /sub-\w+/.exec(reports[0]!)![0]
        return { calls: [['subagent', { id, description: 'again', prompt: 'second' }]] }
      }
      if (reports.length) assert.match(reports.at(-1)!, /make it complete on its own/)
      return { text: /^heard .*$/m.exec(reports.at(-1) ?? '')?.[0] ?? 'waiting' }
    }
    return { text: `heard ${input.messages.filter(message => message.role === 'user').map(words).join('+')}` }
  })
  f.agent.steer({ role: 'user', content: [{ type: 'text', text: 'go' }] })
  await f.agent.whenIdle()
  assert.equal(words(f.events.filter(event => event.type === 'assistant/message').at(-1)!.data.message), 'heard first+second')
})

test('stopping the reply stops its subagents, and one that fails reports why', { timeout: 20_000 }, async t => {
  const abort = new AbortController()
  let childSignal: AbortSignal | undefined
  let started = 0
  const f = await run(t, async (who, input) => {
    if (who === 'main') return input.messages.length === 1 ? { calls: ['x', 'y'].map(prompt => ['subagent', { description: prompt, prompt }]) } : { text: 'waiting' }
    started++
    childSignal = input.signal
    await new Promise(() => {})
    return {}
  }, { signal: abort.signal, maxSubagents: () => 1 })
  f.agent.steer({ role: 'user', content: [{ type: 'text', text: 'go' }] })
  const idle = f.agent.whenIdle()
  while (!childSignal || !f.events.some(e => e.data.queued)) await new Promise(resolve => setTimeout(resolve, 5))
  abort.abort()
  await assert.rejects(idle, { name: 'AbortError' })
  assert.equal(childSignal.aborted, true)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(started, 1)

  const failing = await run(t, (who, input) => {
    if (who !== 'main') throw Error('model is down')
    return input.messages.length === 1 ? { calls: [['subagent', { description: 'x', prompt: 'x' }]] }
      : { text: input.messages.map(words).some(text => /stopped early: model is down/.test(text)) ? 'told' : 'waiting' }
  })
  failing.agent.steer({ role: 'user', content: [{ type: 'text', text: 'go' }] })
  await failing.agent.whenIdle()
  assert.equal(words(failing.events.filter(event => event.type === 'assistant/message').at(-1)!.data.message), 'told')
})

test('the rules of each project folder reach the agent and its subagents, without secrets', async t => {
  let system = '', child = ''
  const f = await run(t, (who, input) => {
    if (who === 'main') {
      system = input.system ?? ''
      return input.messages.length === 1 ? { calls: [['subagent', { kind: 'explore', description: 'x', prompt: 'x' }]] } : { text: 'ok' }
    }
    child = input.system ?? ''
    return { text: 'ok' }
  }, { files: { 'AGENTS.md': 'Use tabs. sk-abcdefghijklmnopqrstuvwxyz123456', 'CLAUDE.md': 'Use spaces.' } })
  f.agent.steer({ role: 'user', content: [{ type: 'text', text: 'go' }] })
  await f.agent.whenIdle()
  for (const text of [system, child]) {
    assert.match(text, /\[Project instructions\][\s\S]*Use tabs\./)
    assert.doesNotMatch(text, /Use spaces|abcdefghijkl/)
  }
})

test('project instructions fall back to CLAUDE.md, cover extra folders and stay short', t => {
  const root = realpathSync.native(testTempDir(t, 'cete-rules-'))
  const [main, extra] = ['main', 'extra'].map(name => { const path = join(root, name); mkdirSync(path); return path })
  assert.equal(projectInstructions(workspaceScope(main!)), '')
  writeFileSync(join(main!, 'CLAUDE.md'), 'fallback')
  writeFileSync(join(extra!, 'AGENTS.md'), 'x'.repeat(40_000))
  const text = projectInstructions(workspaceScope(main!, undefined, { extraCwds: [extra!], writeCwds: [] }))
  assert.match(text, /fallback/)
  assert.match(text, /Read AGENTS\.md for the rest/)
  assert.ok(text.length < 34_000)
})
