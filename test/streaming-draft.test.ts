import assert from 'node:assert/strict'
import test from 'node:test'
import type { CeteStreamEvent, ToolStep } from '../packages/contracts/src/types.ts'
import { advanceReply, latestThought, modelPhase, type ReplyProgress } from '../packages/workbench/src/features/conversation/streamingDraft.ts'

const step: ToolStep = { callId: 'a', name: 'read', argsPreview: '{}', status: 'running', startedAtMs: 0 }
const at = { runId: 'run', botId: 'bot' }

function play(...events: [number, CeteStreamEvent][]) {
  let reply: ReplyProgress = { reasoning: '', text: '', steps: [], startedAt: 0 }
  for (const [now, event] of events) reply = { ...reply, ...advanceReply(reply, event, now) }
  return reply
}

test('a reply never looks finished while the model writes its next call', () => {
  const thinking = play([100, { ...at, type: 'reasoning-delta', delta: 'Look first.' }])
  assert.equal(modelPhase(thinking, 9000), 'thinking')
  const said = play([100, { ...at, type: 'text-delta', delta: 'I will read the file.' }])
  assert.equal(modelPhase(said, 600), 'replying')
  assert.equal(modelPhase(said, 5000), 'preparing')
  // The model reads the result next, although its earlier words are still on screen.
  const called = play([100, { ...at, type: 'text-delta', delta: 'I will read the file.' }],
    [200, { ...at, type: 'tool-call', step }], [300, { ...at, type: 'tool-result', step: { ...step, status: 'done' } }])
  assert.equal(modelPhase(called, 9000), 'thinking')
  assert.deepEqual([called.text, called.steps.map(item => item.status)], ['I will read the file.', ['done']])
})

test('a retry drops only the words of the failed attempt', () => {
  const reply = play([0, { ...at, type: 'reasoning-delta', delta: 'plan' }], [500, { ...at, type: 'text-delta', delta: 'kept lost' }],
    [900, { ...at, type: 'model-retry', notice: { attempt: 1, maxAttempts: 5, delayMs: 1000 }, discarded: { text: 5, reasoning: 0 } }])
  assert.deepEqual([reply.text, reply.reasoning, reply.thinkingMs, reply.reconnect?.retryAt], ['kept', 'plan', 500, 1900])
  assert.equal(play([0, { ...at, type: 'text-delta', delta: 'a' }]).reconnect, undefined)
})

test('new reasoning and tools follow the progress text, and retries leave earlier stages in place', () => {
  const first = { ...at, type: 'text-delta', delta: 'I will check.' } as const
  const called = { ...at, type: 'tool-call', step } as const
  const thought = { ...at, type: 'reasoning-delta', delta: 'A discarded thought.' } as const
  const text = { ...at, type: 'text-delta', delta: 'Discarded text.' } as const
  const reply = play([1, first], [2, called], [3, thought], [4, text],
    [5, { ...at, type: 'tool-result', step: { ...step, status: 'done' } }],
    [6, { ...at, type: 'model-retry', notice: { attempt: 1, maxAttempts: 5, delayMs: 1000 },
      discarded: { text: text.delta.length, reasoning: thought.delta.length } }],
    [7, { ...at, type: 'reasoning-delta', delta: 'The file is ready.' }],
    [8, { ...at, type: 'text-delta', delta: 'Done.' }])
  assert.deepEqual(reply.replyStages, [
    { reasoning: '', text: 'I will check.', calls: [] },
    { reasoning: 'The file is ready.', text: 'Done.', calls: [step.callId] },
  ])
  assert.equal(reply.steps[0]!.status, 'done')
})

test('the status line shows the last finished thought', () => {
  assert.equal(latestThought(''), '')
  assert.equal(latestThought('先看 cart.mjs'), '先看 cart.mjs')
  assert.equal(latestThought('先分成三组。然后称前两'), '先分成三组。')
  assert.equal(latestThought('First read cart.mjs. Then run the te'), 'First read cart.mjs.')
  assert.equal(latestThought('Plan:\n1. **Read** `cart.mjs`.\n- run'), 'Read cart.mjs.')
  assert.equal(latestThought('x'.repeat(700) + '。 完成。继续'), '完成。')
})
