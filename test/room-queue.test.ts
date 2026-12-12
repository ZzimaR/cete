import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { planRoomContinuation, selectHandoffTargets } from '../src/host/collaboration/room-queue.ts'
import { buildAgentPrompt, buildChatHistory } from '../src/host/context/conversation.ts'
import type { BotRecord } from '../src/shared/types.ts'

const lead = { id: 'lead', name: 'Lead' } as BotRecord
const alpha = { id: 'alpha', name: 'Alpha' } as BotRecord
const beta = { id: 'beta', name: 'Beta' } as BotRecord
const gamma = { id: 'gamma', name: 'Gamma' } as BotRecord

test('agent and chat prompts preserve the handoff assignment alongside the original request', () => {
  const input = {
    speaker: alpha, isRoom: true, originalTaskContent: 'Build a site',
    assignment: 'Implement login only', replyToBotName: lead.name,
    entries: [
      { kind: 'user', authorName: 'User', content: 'Build a site', isCurrentUserTask: true },
      { kind: 'peer', authorName: lead.name, content: 'Over to Alpha', isCurrentUserTask: false },
    ] as const,
  }
  for (const entries of [input.entries, input.entries.slice(0, 1)]) {
    const turn = { ...input, entries }
    for (const prompt of [buildAgentPrompt(turn), JSON.stringify(buildChatHistory(turn))]) {
      assert.match(prompt, /Build a site/)
      assert.equal(prompt.split('Implement login only').length, 2)
    }
  }
})

test('coordinator handoffs reserve a synthesis slot and skip already queued speakers', () => {
  const queue = [{ bot: alpha, round: 2 }]
  const handoffs = selectHandoffTargets('coordinator', queue, 3, [alpha, beta, gamma])
  assert.deepEqual(handoffs, [beta])
  assert.deepEqual(planRoomContinuation({
    mode: 'coordinator',
    current: { bot: lead, round: 1 },
    queue,
    initialSpeakers: [lead],
    turnsRemaining: 3,
    coordinator: lead,
    pendingSynthesis: false,
    outcome: { kind: 'reply', handoffs, assignments: new Map([[beta.id, 'Review']]) },
  }), {
    added: [{ bot: beta, replyTo: { id: lead.id, name: lead.name }, round: 2, objective: 'Review' }],
    pendingSynthesis: true,
  })
})

test('the last failed specialist schedules coordinator synthesis when a turn remains', () => {
  const input = {
    mode: 'coordinator' as const,
    current: { bot: alpha, round: 2 },
    queue: [],
    initialSpeakers: [lead],
    turnsRemaining: 1,
    coordinator: lead,
    pendingSynthesis: true,
    outcome: { kind: 'error' as const },
  }
  assert.deepEqual(planRoomContinuation(input), {
    added: [{ bot: lead, replyTo: { id: alpha.id, name: alpha.name }, round: 3, isSynthesis: true }],
    pendingSynthesis: false,
  })
  assert.deepEqual(planRoomContinuation({ ...input, turnsRemaining: 0 }).added, [])
})

test('roundtable starts another round after a pass within the remaining budget', () => {
  const input = {
    mode: 'roundtable' as const,
    current: { bot: beta, round: 1 },
    queue: [],
    initialSpeakers: [alpha, beta],
    turnsRemaining: 1,
    pendingSynthesis: false,
    outcome: { kind: 'pass' as const },
  }
  assert.deepEqual(planRoomContinuation(input).added, [{ bot: alpha, round: 2 }])
  assert.deepEqual(planRoomContinuation({ ...input, outcome: { kind: 'error' } }).added, [])
})

test('Workbench CSS custom properties resolve locally or have a fallback', () => {
  const css = readFileSync(new URL('../src/client/styles.ts', import.meta.url), 'utf8')
  const definitions = new Set([...css.matchAll(/(--cete-[\w-]+)\s*:/g)].map(match => match[1]))
  const missing = [...css.matchAll(/var\((--cete-[\w-]+)\)/g)].filter(match => !definitions.has(match[1]))
  assert.deepEqual(missing.map(match => match[1]), [])
})
