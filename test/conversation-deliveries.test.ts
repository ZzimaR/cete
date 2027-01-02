import assert from 'node:assert/strict'
import test from 'node:test'
import { notice } from '../packages/contracts/src/notice.ts'
import type { MessageRecord } from '../packages/contracts/src/types.ts'
import { deliveryOf, groupDeliveries, reportPreview } from '../packages/workbench/src/features/conversation/deliveries.ts'

function submission(seq: number, groupId = 'project'): MessageRecord {
  const taskId = 'task-' + seq
  return {
    seq, timestampMs: seq, id: 'msg-' + seq, role: 'bot', senderId: 'worker-' + seq,
    taskReceipt: true, status: 'done', text: 'Result',
    notice: notice('{body}', { id: taskId, body: 'Result' }),
    delivery: { kind: 'contribution', taskId, groupId, length: 6 },
  }
}

test('The thread folds only adjacent contributions to the same request and keeps every message', () => {
  const first = submission(1), second = submission(2), third = submission(3, 'other')
  const answer = submission(4), report = submission(5)
  answer.delivery!.kind = 'answer'
  report.delivery!.kind = 'report'
  const rest = submission(6)
  const messages = [first, second, third, answer, report, rest]
  const rows = groupDeliveries(messages)
  assert.deepEqual(rows, [[first, second], [third], answer, report, [rest]])
  assert.deepEqual(rows.flat(), messages)
  assert.deepEqual(groupDeliveries([first, second], first.seq), [[first], [second]])
  assert.deepEqual(groupDeliveries([first, second], undefined, new Map([[first.id, []]])), [first, [second]])
  assert.deepEqual(groupDeliveries([submission(1, ''), submission(2, '')]), [[submission(1, '')], [submission(2, '')]])
})

test('A snapshot cannot open another task. Advice, warnings and failed submissions stay visible', () => {
  const first = submission(1), last = submission(3)
  const snapshot = { ...submission(2), delivery: undefined }
  const mismatched = { ...submission(2), notice: notice('{body}', { id: 'task-other' }) }
  assert.equal(deliveryOf(snapshot), undefined)
  assert.equal(deliveryOf(mismatched), undefined)
  const blocked = { ...submission(2), steps: [{
    callId: 'read-1', name: 'read', argsPreview: '{}', startedAtMs: 1, status: 'error' as const, permissionIssue: 'sandbox' as const,
  }] }
  const exceptions: MessageRecord[] = [
    snapshot, mismatched, blocked, { ...submission(2), status: 'error' },
    { ...submission(2), status: 'aborted', abortedReason: 'timeout' },
    { ...submission(2), reviewLimited: true }, { ...submission(2), outdatedBasis: true },
    { ...submission(2), role: 'user' }, { ...submission(2), taskReceipt: false },
  ]
  for (const message of exceptions) {
    assert.deepEqual(groupDeliveries([first, message, last]), [[first], message, [last]])
  }
})

test('A document uses a real heading and verbatim opening paragraph, never a generated summary', () => {
  assert.deepEqual(reportPreview('Intro. More detail.\r\n\r\n# Results\r\n\r\nData'), { title: 'Results', excerpt: 'Intro. More detail.' })
  assert.deepEqual(reportPreview('# Results\n\n**Finding**\nsecond line\n\nData'), { title: 'Results', excerpt: '**Finding**\nsecond line' })
  assert.deepEqual(reportPreview('No heading\n\n~~~\n# A code comment\n~~~'), { title: undefined, excerpt: 'No heading' })
})
