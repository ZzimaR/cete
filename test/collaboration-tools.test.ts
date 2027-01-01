import { isSoloAssignment } from '../packages/core/src/collaboration/router.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import type { BotRecord } from '../packages/contracts/src/types.ts'
import { chatToolSchema, consultationTool } from '../packages/core/src/collaboration/tool-schemas.ts'
import { CollaborationService } from '../packages/core/src/collaboration/service.ts'
import { collaborationToolAccess, MAX_DM_DEPTH } from '../packages/core/src/collaboration/turn-tools.ts'
import type { CollaborationContext } from '../packages/core/src/tasks/executor.ts'
import { toolParameters } from '../packages/core/src/tools/index.ts'

function bot(id: string, kind: BotRecord['kind'] = 'bot'): BotRecord {
  return {
    id, name: id.toUpperCase(), kind, mode: 'agent', description: '', systemPrompt: '', avatarColor: '', avatarEmoji: '',
    modelConfig: { source: 'dsh' }, memberIds: [], createdAtMs: 0, updatedAtMs: 0,
  }
}

test('chat and agent share consultation and task eligibility', () => {
  const sender = bot('sender')
  const peer = bot('peer')
  const visited = bot('visited')
  const room = bot('room', 'room')
  const stack = [sender.id, visited.id]

  for (const mode of ['agent', 'chat'] as const) {
    const context: CollaborationContext = {
      conversationId: room.id, room, peers: [sender, peer, visited, room], dmBudget: { remaining: 1 },
    }
    const access = () => collaborationToolAccess(mode, sender, context, stack)
    assert.deepEqual(access().peers, [peer])
    assert.equal(access().delegate, true)
    assert.equal(access().browseTaskStatus, true)
    assert.equal(collaborationToolAccess(mode, sender, context, Array(MAX_DM_DEPTH).fill(sender.id)).consult, false)
    assert.equal(collaborationToolAccess(mode, { ...sender, deniedTools: ['cete_dm'] }, context, stack).consult, false)

    context.noShell = true
    assert.equal(access().consult, true)
    assert.equal(access().delegate, false)
    context.noShell = false
    assert.equal(access().delegate, true)

    context.freshEvidence = true
    context.privateConsultation = true
    assert.equal(access().consult, true)
    assert.equal(access().delegate, false)
    assert.equal(access().browseTaskStatus, false)

    context.dmBudget.remaining = 0
    context.taskReadIds = ['task-1']
    assert.equal(access().consult, false)
    assert.equal(access().readAssignedTasks, true)
    assert.equal(collaborationToolAccess(mode, { ...sender, deniedTools: ['cete_task_status'] }, context, stack).readAssignedTasks, false)
  }
})

test('consultation uses shared fields and chat constrains recipient and extra arguments', () => {
  const peers = [bot('peer')]
  const agent = consultationTool(peers)
  const chat = chatToolSchema(consultationTool(peers, true))
  assert.equal(agent.name, chat.name)
  assert.equal(agent.description, chat.description)
  const fields = toolParameters(agent.parameters)
  assert.deepEqual(chat.parameters, {
    ...fields,
    properties: { ...fields.properties, bot: { ...fields.properties?.bot, enum: ['PEER', 'peer'] } },
    additionalProperties: false,
  })
})

test('a direct delegation attempt cannot escape a no-shell turn', () => {
  const sender = bot('sender')
  const peer = bot('peer')
  const service = new CollaborationService({ dispatchAsyncTask: () => assert.fail('Unexpected dispatch') } as never)
  assert.throws(() => service.executeDelegateAsync(sender, peer.name, 'Fix the sum', {
    conversationId: sender.id, peers: [peer], dmBudget: { remaining: 1 }, noShell: true,
  }), { code: 'CETE_INVALID_ARGS', message: /commands/ })
})

test('A named agent can receive explicit delegation requests without loosening direct work', () => {
  const lead = bot('lead')
  const team = [lead, bot('qa-developer'), bot('qa-tester')]
  const direct = (task: string) => isSoloAssignment('@LEAD ' + task, lead, team)
  for (const task of ['请明确安排 QA-Developer 负责实现、QA-Tester 审查', '请安排 QA-Developer 和 QA-Tester 完成', '请安排QA-Tester审查', 'Please delegate to QA-Tester',
    '请先私信 QA-Tester 确认', 'Please hand off to QA-Developer', 'Consult QA-Tester']) {
    assert.equal(direct(task), false, task)
  }
  for (const task of ['请安排一次会议', '不要派工给 QA-Developer', '说明“安排 QA-Tester 审查”的意思', 'Do not delegate this', '修复 QA-Tester 报告的问题']) {
    assert.equal(direct(task), true, task)
  }
})
