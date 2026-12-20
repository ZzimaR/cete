import { CETE_CSS } from '../src/client/styles.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { planRoomContinuation, selectHandoffTargets } from '../src/host/collaboration/room-queue.ts'
import { buildAgentPrompt, buildChatHistory } from '../src/host/context/conversation.ts'
import type { BotRecord } from '../src/shared/types.ts'
import { lastBlockedOperation, permissionIssue, showWindowsGrantHint, workspaceAdvice } from '../src/shared/permissionIssues.ts'
import { executionHint } from '../src/host/turns/shell.ts'
import { describeBotCapabilities } from '../src/host/collaboration/router.ts'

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
