import assert from 'node:assert/strict'
import test from 'node:test'
import { activityCounts, toolActivity } from '../src/client/workbench/toolActivity.ts'
import type { ToolStep } from '../src/shared/types.ts'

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
