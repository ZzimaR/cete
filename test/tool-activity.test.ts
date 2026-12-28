import assert from 'node:assert/strict'
import test from 'node:test'
import { installLocaleBridge } from '../packages/workbench/src/i18n/index.ts'
import { activityCountLabel, activityCounts, speakerToolLabel, stepActionLabel, toolActivity } from '../packages/workbench/src/features/conversation/toolActivity.ts'
import type { ToolStep } from '../packages/contracts/src/types.ts'

function step(name: string, status: ToolStep['status'] = 'done'): ToolStep {
  return { callId: name, name, status, startedAtMs: 0, argsPreview: '{}' }
}

test('activity summaries count only successful top-level invocations by category', () => {
  const running = step('bash', 'running')
  const error = step('subagent_fork', 'error')
  const { active, failed, done } = activityCounts([
    step('pwsh'), step('bash'), step('exec_command'), running,
    step('subagent'), error, step('web_search'), step('view_image'),
    { ...step('cete_dm'), subSteps: [step('bash')] },
    step('cete_delegate_async'), step('third_party'),
  ])
  assert.deepEqual(active, [running])
  assert.deepEqual(failed, [error])
  assert.deepEqual(Object.fromEntries(done), {
    command: 3, child: 1, web: 1, image: 1, consult: 1, delegate: 1, other: 1,
  })
})

test('a status query or a partial name is not a new subagent dispatch', () => {
  assert.equal(toolActivity('subagent_fork'), 'child')
  assert.equal(toolActivity('cete_handoff'), 'handoff')
  for (const name of ['wait_agent', 'cete_task_status', 'other_subagent', 'readiness', 'constructor']) {
    assert.equal(toolActivity(name), 'other')
  }
})

test('shared tool labels follow the active language and preserve the display context', () => {
  const labels = () => [
    speakerToolLabel('cete_delegate_async'), stepActionLabel('cete_delegate_async', false),
    activityCountLabel('delegate', 2), speakerToolLabel('cete_dm'), stepActionLabel('cete_dm', true),
    stepActionLabel('mcp__files__find', false), speakerToolLabel('constructor'),
  ]
  assert.deepEqual(labels(), [
    '派发后台任务', '派发后台任务', '派发任务 2 次', '正在私信其他智能体…', '请教队友', 'files · find', '调用 constructor',
  ])

  const dispose = installLocaleBridge({ getLocale: () => 'en', subscribe: () => () => {} })
  try {
    assert.deepEqual(labels(), [
      'Dispatch a background task', 'Dispatch a background task', 'Tasks dispatched × 2',
      'Messaging another agent…', 'Consulting other agents', 'files · find', 'Using constructor',
    ])
  } finally {
    dispose()
    installLocaleBridge()()
  }
})
