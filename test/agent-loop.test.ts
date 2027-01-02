import assert from 'node:assert/strict'
import test from 'node:test'
import { createTurnRunner } from '../packages/core/src/runtime/agent.ts'
import { compactable, compactionLimit, compactMessages } from '../packages/core/src/runtime/compaction.ts'
import { contextOverflow, type Block, type Call, type Input, type Message } from '../packages/core/src/runtime/model.ts'
import type { Tool } from '../packages/core/src/tools/registry.ts'
import { createToolRegistry } from '../packages/core/src/tools/registry.ts'
import { readPlan, TODO_TOOL } from '../packages/contracts/src/plan.ts'
import { StepLog } from '../packages/core/src/turns/steps.ts'

type Reply = { text?: string; calls?: [string, object?][]; inputTokens?: number }
const words = (message: Message | undefined) => message?.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('\n') ?? ''
const request = (text: string): Message => ({ role: 'user', content: [{ type: 'text', text }] })

function loop(answer: (input: Input, index: number) => Reply, tools: Tool[], options: { steps?: number; window?: number } = {}) {
  const inputs: Input[] = []
  const events: { type: string; data: any }[] = []
  let ids = 0
  const model = { async *stream(input: Input) {
    inputs.push({ ...input, messages: structuredClone(input.messages) })
    const reply = answer(input, inputs.length - 1)
    if (reply.text) yield { type: 'text-delta' as const, text: reply.text }
    for (const [name, args] of reply.calls ?? []) {
      yield { type: 'block-end' as const, block: { type: 'tool-call', id: `c${++ids}`, name, arguments: JSON.stringify(args ?? {}) } satisfies Call as Block }
    }
    if (reply.inputTokens) yield { type: 'usage' as const, usage: { inputTokens: reply.inputTokens } }
  } }
  const registry = createToolRegistry(() => true)
  for (const tool of tools) registry.register(tool)
  const turn = createTurnRunner({
    model, agentOptions: { model: 'm' }, tools: registry, sessionId: 'test', signal: new AbortController().signal, contextWindow: options.window,
    maxToolSteps: () => options.steps ?? 20, systemPrompt: () => 'SYSTEM', middleware: () => [], frame() {},
    emit: (type, data) => events.push({ type, data }),
  })
  turn.steer(request('the request'))
  return { turn, inputs, events }
}
const tool = (name: string, execute: Tool['execute'], concurrent?: boolean): Tool =>
  ({ name, description: name, parameters: { type: 'object' }, execute, ...(concurrent ? { concurrent } : {}) })

test('neighboring reads overlap while a write waits for everything before it', async () => {
  const log: string[] = []
  const slow = (name: string) => async () => {
    log.push('+' + name)
    await new Promise(resolve => setTimeout(resolve, 20))
    log.push('-' + name)
    return name
  }
  const f = loop((_input, index) => index ? { text: 'done' } : { calls: [['a', { n: 1 }], ['b'], ['save'], ['a', { n: 2 }]] },
    [tool('a', slow('a'), true), tool('b', slow('b'), true), tool('save', slow('save'))])
  await f.turn.whenIdle()
  assert.deepEqual(log.slice(0, 2), ['+a', '+b'])
  assert.deepEqual(log.slice(4), ['+save', '-save', '+a', '-a'])
  assert.deepEqual(f.inputs[1]!.messages.slice(-4).map(message => message.toolCallId), ['c1', 'c2', 'c3', 'c4'])
})

test('the last step has no tools and asks for a summary instead of failing', async () => {
  const f = loop(input => input.tools?.length ? { calls: [['next', { at: input.messages.length }]] } : { text: 'here is what is left' },
    [tool('next', async () => 'ok')], { steps: 2 })
  await f.turn.whenIdle()
  assert.equal(f.inputs.length, 3)
  assert.match(words(f.inputs[2]!.messages.at(-1)), /\[Step limit\]/)
  assert.equal(f.events.at(-1)!.type, 'assistant/message')
})

test('the same call over and over is refused, and a different one still runs', async () => {
  let ran = 0
  const f = loop((_input, index) => index < 5 ? { calls: [['poll', { id: 1 }]] } : index === 5 ? { calls: [['poll', { id: 2 }]] } : { text: 'done' },
    [tool('poll', async () => { ran++; return 'same' })])
  await f.turn.whenIdle()
  assert.equal(ran, 4)
  const failed = f.events.filter(event => event.type === 'tool/result').map(event => event.data.message.isError)
  assert.deepEqual(failed, [false, false, false, true, true, false])
})

test('repeated identical batches of inspections get a warning and a final reply', async () => {
  const f = loop(input => input.tools?.length ? { calls: [['list', { path: 'a' }], ['list', { path: 'b' }]] } : { text: 'Blocked' },
    [tool('list', async () => 'same')])
  await f.turn.whenIdle()
  assert.equal(f.inputs.length, 5)
  assert.match(words(f.inputs[3]!.messages.at(-1)), /Repeated inspection/)
  assert.match(words(f.inputs[4]!.messages.at(-1)), /Step limit/)
})

test('fresh inspection results and incoming instructions reset the warning', async () => {
  let reads = 0
  const f = loop((_input, i) => i < 8 ? { calls: [['list', { path: 'a' }], ['list', { path: 'b' }]] } : { text: 'done' },
    [tool('list', async () => {
      if (++reads === 6) f.turn.steer(request('Check both directories again'))
      return reads <= 10 ? 'initial' : 'updated'
    })])
  await f.turn.whenIdle()
  assert.equal(reads, 16)
  assert.ok(f.inputs.every(input => input.tools?.length))
  assert.equal(f.inputs.filter(input => words(input.messages.at(-1)).includes('Repeated inspection')).length, 1)
})

test('a long turn is summarized before the model runs out of room, keeping the request and the newest steps', async () => {
  const summaries: string[] = []
  const f = loop((input, index) => {
    if (/compacting the record/.test(input.system ?? '')) {
      summaries.push(words(input.messages[0]))
      return { text: '## Goal\nSUMMARY' }
    }
    return index < 7 ? { calls: [['look', { index }]] } : { text: 'done' }
  }, [tool('look', async (args: any) => `result ${args.index} ` + 'word '.repeat(1500))], { window: 12_000 })
  await f.turn.whenIdle()
  assert.ok(summaries.length >= 1)
  assert.match(summaries[0]!, /\[The request\]\nthe request/)
  assert.match(summaries[0]!, /\[called look\]/)
  const after = f.inputs.find(input => words(input.messages[0]).includes('SUMMARY'))!
  assert.match(words(after.messages[0]), /^the request\n[\s\S]*SUMMARY/)
  assert.equal(words(after.messages[0]).split('SUMMARY').length, 2, 'a later summary replaces the earlier one')
  assert.ok(after.messages.length < 8)
  for (const { messages } of f.inputs) {
    const known = new Set(messages.flatMap(message => message.content.flatMap(block => block.type === 'tool-call' ? [block.id] : [])))
    for (const message of messages) if (message.role === 'tool') assert.ok(known.has(message.toolCallId!), 'no result without its call')
  }
  assert.ok(f.events.some(event => event.type === 'tool/call' && event.data.name === 'compact_context'))
})

test('a request the provider calls too long is shortened and sent once more', async () => {
  let refused = 0
  const f = loop((input, index) => {
    if (/compacting the record/.test(input.system ?? '')) return { text: 'SUMMARY' }
    if (index < 3) return { calls: [['look', { index }]] }
    if (!words(input.messages[0]).includes('SUMMARY')) { refused++; throw contextOverflow('too long') }
    return { text: 'done' }
  }, [tool('look', async () => 'word '.repeat(12_000))])
  await f.turn.whenIdle()
  assert.equal(refused, 1)

  const hopeless = loop(() => { throw contextOverflow('too long') }, [])
  await assert.rejects(hopeless.turn.whenIdle(), /too long/)
})

test('a reply cut off at the output limit fails instead of counting as finished', async () => {
  const events: string[] = []
  const turn = createTurnRunner({
    model: { async *stream() {
      yield { type: 'text-delta' as const, text: 'half a rep' }
      yield { type: 'finish' as const, reason: { kind: 'max-tokens' } }
    } },
    agentOptions: { model: 'm' }, tools: createToolRegistry(() => true), sessionId: 'test', signal: new AbortController().signal,
    maxToolSteps: () => 5, systemPrompt: () => '', middleware: () => [], frame() {}, emit: type => events.push(type),
  })
  turn.steer(request('write it'))
  await assert.rejects(turn.whenIdle(), /The model reached its output limit/)
  assert.equal(events.includes('assistant/message'), false)
})

test('compaction leaves room for the reply and does nothing when there is nothing old', async () => {
  assert.equal(compactionLimit(200_000), 170_000)
  assert.equal(compactionLimit(32_000), 16_000)
  assert.equal(compactionLimit(8000), 4000)
  assert.equal(compactionLimit(200_000, 60), 120_000)
  assert.equal(compactionLimit(undefined, 50), compactionLimit(undefined, 100) / 2)
  assert.equal(compactable([request('x')]), false)
  const signal = new AbortController().signal
  const silent = { async *stream() {} }
  await assert.rejects(compactMessages([request('x'), { role: 'assistant', content: [{ type: 'text', text: 'y '.repeat(60_000) }] }],
    { model: silent, agentOptions: { model: 'm' }, signal }))
})

test('a checklist is read from its call, and only the newest one stays on the reply', () => {
  const log = new StepLog({ args: 80, result: 20 })
  const write = (todos: unknown) => log.call({ name: TODO_TOOL, arguments: { todos } })
  const first = write([{ content: 'Find it', status: 'in_progress' }, { content: 'Fix it', status: 'pending' }])
  assert.deepEqual(first.todos?.map(item => item.status), ['in_progress', 'pending'])
  const second = write([{ content: 'Find it', status: 'completed' }, { content: 'use sk-abcdefghijklmnopqrstuvwxyz123456', status: 'cancelled' },
    { content: 'Key sk-abcdefghijklmnopqrstuvwxyz123456', status: 'in_progress' }])
  assert.equal(first.todos, undefined)
  assert.equal(second.todos?.length, 2)
  assert.doesNotMatch(JSON.stringify(second.todos), /abcdefghijkl/)
  for (const broken of ['Find it', [{ content: 'x', status: 'maybe' }], [{ content: ' ', status: 'pending' }], [null]]) {
    assert.equal(write(broken).todos, undefined)
    assert.ok(second.todos, 'a call that fails leaves the list as it was')
  }
  assert.equal(log.call({ name: 'other', arguments: { todos: [{ content: 'x', status: 'pending' }] } }).todos, undefined)
})

test('a plan needs a title, which may follow a short introduction but not sit in a code block', () => {
  assert.deepEqual(readPlan('I read the form.\n\n## Fix `send` twice ##\n\nOne mail.\n\n1. Edit\n## Check\nRun it.'),
    { intro: 'I read the form.', title: 'Fix send twice', body: 'One mail.\n\n1. Edit\n## Check\nRun it.' })
  assert.equal(readPlan('Which of the two should stay?'), undefined)
  assert.equal(readPlan('```sh\n# install\nnpm i\n```\nWhich one?'), undefined)
  assert.equal(readPlan('#hashtag'), undefined)
})

test('shown steps are redacted, stay readable as arguments and keep reporting after the call returned', () => {
  const log = new StepLog({ args: 80, result: 20 })
  log.call({ callId: 'a', name: 'write', arguments: JSON.stringify({ path: 'a.ts', content: 'x'.repeat(500), key: 'sk-abcdefghijklmnopqrstuvwxyz123456' }) })
  const preview = JSON.parse(log.steps[0]!.argsPreview) as { path: string }
  assert.equal(preview.path, 'a.ts')
  assert.doesNotMatch(log.steps[0]!.argsPreview, /abcdefghijkl/)
  log.result({ message: { toolCallId: 'a', content: [{ type: 'text', text: 'Started' }] } }, () => false)
  assert.equal(log.steps[0]!.status, 'done')
  log.progress({ callId: 'a', status: 'running', steps: [{ ...log.steps[0]!, callId: 'b' }] })
  assert.deepEqual([log.steps[0]!.status, log.steps[0]!.endedAtMs, log.steps[0]!.subSteps?.length], ['running', undefined, 1])
  log.progress({ callId: 'a', status: 'done', text: 'report' })
  assert.deepEqual([log.steps[0]!.status, log.steps[0]!.resultPreview], ['done', 'report'])
})
