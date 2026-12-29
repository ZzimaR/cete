import { CETE_CSS } from '../packages/workbench/src/styles/index.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { planRoomContinuation, selectHandoffTargets } from '../packages/core/src/collaboration/room-queue.ts'
import { buildAgentPrompt, buildChatHistory, fitConversation } from '../packages/core/src/context/conversation.ts'
import { estimateTokens, textBudget } from '../packages/core/src/context/budget.ts'
import { buildDmRosterHint, buildRoomContextHint } from '../packages/core/src/collaboration/prompts.ts'
import type { BotRecord } from '../packages/contracts/src/types.ts'
import { lastBlockedOperation, permissionIssue, showWindowsGrantHint, workspaceAdvice } from '../packages/contracts/src/permissionIssues.ts'
import { executionHint } from '../packages/core/src/turns/shell.ts'
import { describeBotCapabilities } from '../packages/core/src/collaboration/router.ts'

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
      assert.equal(prompt.split('Build a site').length, 2)
      assert.equal(prompt.split('Implement login only').length, 2)
    }
  }
  const fallback = buildChatHistory({ ...input, entries: input.entries.slice(1) })
  assert.match(fallback.at(-1)!.content, /Build a site[\s\S]*Implement login only/)
})

test('only current peer contributions trigger a single field check in Chat and Agent prompts', () => {
  const history = { kind: 'peer', authorName: 'Lead', content: 'OLD_CODE', isCurrentUserTask: false } as const
  const task = { kind: 'user', authorName: 'User', content: 'CURRENT_REQUEST', isCurrentUserTask: true } as const
  const current = { ...history, content: 'NEW_CODE|137' }
  const review = { ...history, authorName: 'Beta', content: 'NEW_CODE|R45|137' }
  for (const entries of [[history, task], [history, task, current, review]]) {
    const input = { speaker: alpha, isRoom: true, entries, originalTaskContent: task.content, assignment: 'FINAL_ONLY' }
    for (const prompt of [buildAgentPrompt(input), buildChatHistory(input).map(m => m.content).join('\n')]) {
      assert.equal(prompt.split(task.content).length, 2)
      assert.equal(prompt.split('FINAL_ONLY').length, 2)
      assert.equal(prompt.match(/Match values to fields/g)?.length ?? 0, entries.includes(current) ? 1 : 0)
      if (entries.includes(current)) {
        assert.match(prompt, /\[Teammate Lead\]: NEW_CODE\|137[\s\S]*\[Teammate Beta\]: NEW_CODE\|R45\|137[\s\S]*Match values to fields/)
        assert.equal(prompt.split(current.content).length, 2)
      }
    }
  }
})

test('a tight window protects recent short handoffs while bounding large replies and keeping history', () => {
  const peer = { kind: 'peer', authorName: 'Lead', content: '前'.repeat(100) + 'MIDDLE_RULE' + '后'.repeat(100), isCurrentUserTask: false } as const
  const long = { ...peer, content: 'FIRST' + '文'.repeat(3500) + 'LAST' }
  const task = { kind: 'user', authorName: 'User', content: 'CURRENT_REQUEST', isCurrentUserTask: true } as const
  const entries = [peer, ...Array.from({ length: 12 }, () => ({ ...long })), task, long, { ...peer }]
  const input = { speaker: alpha, isRoom: true, entries, originalTaskContent: task.content }
  const route = { source: 'dsh' as const, provider: 'fixture', model: 'test', contextWindow: 2048, maxTokens: 512 }
  const fitted = fitConversation(input, route, '')
  assert.equal(fitted.entries.at(-1)!.content, peer.content)
  assert.doesNotMatch(fitted.entries[0]!.content, /MIDDLE_RULE/)
  assert.match(fitted.entries.at(-2)!.content, /FIRST[\s\S]*middle omitted[\s\S]*LAST/)
  assert.equal(fitted.entries.at(-3)!.content, task.content)
  assert.ok(fitted.entries.reduce((sum, e) => sum + estimateTokens(e.content), 0) <= textBudget(route)!)
  assert.equal(entries.at(-2)!.content, long.content)
  assert.equal(fitConversation(input, { ...route, contextWindow: 128_000 }, ''), input)
})

test('room rosters avoid duplicating the profile and retain it for DMs and unlisted speakers', () => {
  const speaker = { ...alpha, mode: 'chat' as const, modelConfig: { source: 'dsh' as const } }
  const room = { name: 'Team', kind: 'room' } as BotRecord
  const roster = buildRoomContextHint(speaker, room, [speaker], 'once', 1)
  assert.match(roster, /Alpha \(Chat, you; no web, terminal or file access/)
  assert.doesNotMatch(roster, /Your current capability/)
  assert.match(buildRoomContextHint(speaker, room, [], 'once', 1), /Your current capability/)
  assert.match(buildDmRosterHint(speaker, [], new Set(), false), /Your current capability/)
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

test('shell guidance follows the host OS and distinguishes launch errors from test failures', () => {
  const agent = { ...alpha, mode: 'agent', modelConfig: { source: 'dsh' } } as BotRecord
  for (const [platform, tool] of [['win32', 'pwsh'], ['darwin', 'zsh'], ['linux', 'sh']] as const) {
    const hint = executionHint(platform)
    assert.equal(hint.includes('SetNamedSecurityInfoW'), platform === 'win32')
    assert.ok(hint.includes('--test-isolation=none'))
    assert.equal(describeBotCapabilities(agent, new Set([tool])).hasShell, true)
    assert.equal(describeBotCapabilities({ ...agent, deniedTools: [tool] }, new Set([tool])).hasShell, false)
    assert.equal(permissionIssue(tool, 'spawn /path/to/node EACCES'), 'spawn')
    assert.equal(permissionIssue(tool, 'spawn EPERM'), 'spawn')
    assert.equal(permissionIssue(tool, 'AssertionError [ERR_ASSERTION]'), undefined)
  }
  assert.equal(permissionIssue('pwsh', 'SetNamedSecurityInfoW failed (Win32 5): grantWrite'), 'workspace')
  assert.equal(permissionIssue('read', 'EACCES'), 'system')
  assert.equal(permissionIssue('pwsh', 'windows-acl temp grant failed SetNamedSecurityInfoW (Win32 5)'), 'temp')
  assert.equal(permissionIssue('write', 'FS_SANDBOX_DENIED'), 'sandbox')
  assert.equal(permissionIssue('edit', 'file access denied under read-only mode'), 'sandbox')
  assert.equal(permissionIssue('bash', 'APPROVAL_REJECTED: permission denied'), undefined)
})

test('permission notices identify the blocked teammate and ignore successful output', () => {
  const step = { name: 'pwsh', status: 'error', callId: '1', startedAtMs: 1, argsPreview: '', resultPreview: 'spawn EPERM' } as const
  assert.equal(lastBlockedOperation([{ ...step, status: 'done' }]), undefined)
  assert.deepEqual(lastBlockedOperation([{ ...step, name: 'cete_dm', status: 'done', dmTargetId: 'beta', subSteps: [step] }]),
    { tool: 'pwsh', issue: 'spawn', teammateId: 'beta' })
})

test('a roundtable retry with just one selected speaker does not repeat the same turn', () => {
  const next = planRoomContinuation({
    mode: 'roundtable', current: { bot: alpha, round: 2 }, initialSpeakers: [alpha],
    turnsRemaining: 5, queue: [], pendingSynthesis: false, outcome: { kind: 'reply', handoffs: [] },
  })
  assert.deepEqual(next.added, [])
})

test('Workbench CSS custom properties resolve locally or have a fallback', () => {
  const css = CETE_CSS
  const definitions = new Set([...css.matchAll(/(--cete-[\w-]+)\s*:/g)].map(match => match[1]))
  const missing = [...css.matchAll(/var\((--cete-[\w-]+)\)/g)].filter(match => !definitions.has(match[1]))
  assert.deepEqual(missing.map(match => match[1]), [])
})

test('workspace advice follows the host system drive and agent preset', () => {
  const host = { platform: 'win32', systemDrive: 'E:' }
  const paths = ['e:/project', 'C:\\shared']
  assert.equal(showWindowsGrantHint(host, paths, ''), true)
  assert.equal(showWindowsGrantHint(host, paths, 'workspace-write'), true)
  assert.equal(showWindowsGrantHint(host, paths), true)
  assert.equal(showWindowsGrantHint(host, ['e:/project']), false)
  assert.equal(showWindowsGrantHint({ platform: 'win32' }, paths), false)
  for (const mode of ['read-only', 'auto', 'danger-full-access'] as const) {
    assert.equal(showWindowsGrantHint(host, paths, mode), false)
  }
  for (const platform of ['darwin', 'linux']) {
    assert.ok(workspaceAdvice.has(platform))
    assert.equal(showWindowsGrantHint({ ...host, platform }, paths), false)
  }
  assert.equal(permissionIssue('bash', 'touch: Operation not permitted'), 'system')
  assert.equal(permissionIssue('bash', 'touch: Read-only file system'), 'readonly')
  assert.equal(permissionIssue('write', 'EROFS: open'), 'readonly')
  assert.equal(permissionIssue('write', 'FS_SANDBOX_DENIED: EROFS'), 'sandbox')
})
