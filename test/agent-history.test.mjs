import assert from 'node:assert/strict'
import test from 'node:test'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'
import { deliveryHost } from './fixtures/delivery-host.mjs'

test('Agent preserves the first overflow and attachment tail when the summary service is unavailable', async t => {
  const prompts = []
  const { runtime, store } = deliveryHost(testTempDir(t, 'cete-agent-history-'), async ({ prompt }) => {
    prompts.push(prompt)
    return 'ready'
  })
  trackDisposable(t, runtime)
  const bot = store.saveBot({ name: 'Writer', mode: 'agent' })
  const other = store.saveBot({ name: 'Unrelated', mode: 'agent' })
  store.appendMessage(other.id, { role: 'user', status: 'done', text: 'OTHER_PRIVATE' })
  for (let i = 0; i < 16; i++) {
    store.appendMessage(bot.id, { role: 'user', status: 'done', text: i === 0 ? 'ORIGINAL_CONSTRAINT' : 'item-' + i })
  }
  const file = store.saveAttachmentBuffer('brief.txt', Buffer.from('BEGIN' + 'a'.repeat(30_000) + 'FINAL_EXCEPTION'), 40_000)
  await runtime.ask({ botIdOrName: bot.id, text: 'CURRENT_TASK', attachmentIds: [file.id] })
  assert.equal(prompts.length, 1)
  assert.match(prompts[0], /ORIGINAL_CONSTRAINT[\s\S]*item-15[\s\S]*CURRENT_TASK/)
  assert.match(prompts[0], /BEGIN[\s\S]*middle omitted[\s\S]*FINAL_EXCEPTION/)
  assert.doesNotMatch(prompts[0], /OTHER_PRIVATE/)
  assert.equal(store.getCompaction(bot.id), null)
  assert.equal(store.readAttachmentBytes(file.id).buffer.length, file.size)
})
