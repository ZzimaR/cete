import assert from 'node:assert/strict'
import test from 'node:test'
import { SessionHistory, type HistoryIO, type HistorySummary } from '../packages/core/src/sessions/history.ts'
import type { CompactionSummary, MessageRecord } from '../packages/contracts/src/types.ts'

function memoryIO(): HistoryIO {
  let messages: MessageRecord[] = []
  let revision = 0
  let summary: HistorySummary | null = null
  let compaction: CompactionSummary | null = null
  return {
    readMessages: () => structuredClone(messages),
    writeMessages(next) {
      messages = structuredClone(next)
      return String(++revision)
    },
    revision: () => revision ? String(revision) : undefined,
    readSummary: () => summary,
    writeSummary(next) { summary = next },
    readCompaction: () => compaction,
    writeCompaction(next) { compaction = next },
    clearCompaction() { compaction = null },
    error: (message, code) => Object.assign(new Error(message), { code }),
  }
}

const checkpoint = { upToSeq: 2, summarizedCount: 2, summary: 'summary', updatedAtMs: 1 }

test('Sessions with matching message IDs and revisions resolve their own previews, checkpoints and retries', () => {
  const a = new SessionHistory(memoryIO())
  const b = new SessionHistory(memoryIO())
  for (const [history, text] of [[a, 'alpha'], [b, 'beta']] as const) {
    history.appendMessage({ id: 'question', role: 'user', text, status: 'done' })
    history.appendMessage({ id: 'reply', role: 'bot', text: '**' + text + '**', status: 'error' })
    history.saveCompaction({ ...checkpoint, summary: text })
  }
  assert.equal(a.historySummary().preview, 'alpha')
  assert.equal(b.historySummary().preview, 'beta')
  assert.equal(a.getResumeContext('reply').prevUser.text, 'alpha')
  assert.equal(b.getResumeContext('reply').prevUser.text, 'beta')
  const replacement = a.appendMessage({ role: 'bot', text: 'completed', status: 'done' }, { replaceMessageId: 'reply' })
  assert.equal(replacement.seq, 3)
  assert.equal(a.getCompaction(), null)
  assert.throws(() => a.getResumeContext('reply'), { code: 'CETE_NOT_FOUND' })
  assert.deepEqual(a.clearMessages(), { cleared: 2 })
  assert.equal(b.getCompaction()?.summary, 'beta')
  assert.equal(b.getMessageCount(), 2)
})

test('Stale readers reject obsolete compactions and rebuild unavailable derived indexes from history', () => {
  const io = memoryIO()
  const first = new SessionHistory(io)
  const second = new SessionHistory(io)
  first.appendMessage({ id: 'q', role: 'user', text: 'question', status: 'done' })
  first.appendMessage({ id: 'a', role: 'bot', text: 'answer', status: 'done' })
  const { prefix } = first.getMessagePage()
  const revision = first.historyRevision()
  io.writeSummary = () => { throw new Error('index write failed') }
  second.deleteMessage('q')
  assert.equal(first.commitCompaction(revision, checkpoint, 2).summarizedNow, 0)
  assert.equal(first.getCompaction(), null)
  assert.equal(first.getMessagePage({ cursorId: 'a', prefix }).reset, true)
  io.readSummary = () => { throw new Error('corrupt index') }
  const reopened = new SessionHistory(io)
  assert.equal(reopened.getMessageCount(), 1)
  assert.equal(reopened.historySummary().preview, 'answer')
})
