import assert from 'node:assert/strict'
import test from 'node:test'
import { formatNotice, notice } from '../packages/contracts/src/notice.ts'
import { CeteTaskInboxService } from '../packages/core/src/tasks/service.ts'
import { tFor } from '../packages/workbench/src/i18n/translate.ts'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

test('Inbox notices survive a database upgrade and reload without changing body access or preview bounds', t => {
  const dir = testTempDir(t, 'cete-inbox-locale-')
  const old = trackDisposable(t, new CeteTaskInboxService(dir))
  const legacy = old.inbox.push({ kind: 'note', title: '验收记录', body: '原文里的 {reason}' })
  old.database.exec('ALTER TABLE inbox_items DROP COLUMN body_notice_json')
  old.dispose()

  const tasks = trackDisposable(t, new CeteTaskInboxService(dir))
  const file = 'No replies received'
  const body = notice('Review did not pass: {reason}', {
    reason: notice("Could not find {file}. Create it in the group's main workspace before submitting again.", { file }),
  })
  const plain = formatNotice(body)
  const result = tasks.inbox.push({ kind: 'note', title: 'Review', body, recipientId: 'reviewer', sessionId: 'review-session' })
  const long = tasks.inbox.push({ kind: 'note', title: 'Long result', body: notice('Reason: {reason}', { reason: 'x'.repeat(1600) }), recipientId: 'reviewer' })
  tasks.dispose()

  const reopened = trackDisposable(t, new CeteTaskInboxService(dir))
  assert.deepEqual(reopened.inbox.list({ recipientId: 'user', preview: true }), [legacy])
  const preview = reopened.inbox.list({ recipientId: 'reviewer', preview: true })
  assert.equal(preview.find(item => item.id === result.id)?.sessionId, 'review-session')
  assert.deepEqual(preview.find(item => item.id === result.id)?.bodyNotice, body)
  assert.equal(formatNotice(body, key => tFor('zh', key)), '验收未通过：找不到 No replies received。请在群聊主工作区创建文件后再提交。')
  assert.deepEqual(reopened.readText(result.id, 'reviewer', 'body', 0, true), { text: plain })
  assert.throws(() => reopened.readText(result.id, 'user', 'body', 0), { code: 'CETE_NOT_FOUND' })
  const truncated = preview.find(item => item.id === long.id)!
  assert.equal(truncated.bodyMore, true)
  assert.equal(truncated.bodyNotice, undefined)
  assert.ok(truncated.body.length < long.body.length)
})
