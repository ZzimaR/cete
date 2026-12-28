import assert from 'node:assert/strict'
import test from 'node:test'
import { runCustomOpenAiTurn } from '../packages/core/src/turns/custom-openai.ts'
import { taskActivity, type TaskProgress } from '../packages/core/src/tasks/progress.ts'

const words = (content: string) => JSON.stringify({ choices: [{ delta: { content } }] })
const stop = JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })

test('a custom endpoint retries and takes back what it had streamed', async t => {
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    const body = ++calls === 1 ? `data: ${words('half')}\n\n` : `data: ${words('whole')}\n\ndata: ${stop}\n\n`
    return new Response(body, { headers: { 'content-type': 'text/event-stream' } })
  })
  let shown = ''
  const output = await runCustomOpenAiTurn({ readAttachmentBytes: () => { throw Error('unused') } },
    { source: 'custom', provider: 'custom', model: 'local', baseUrl: 'https://example.invalid/' } as never, '', [],
    new AbortController().signal, {
      onTextDelta: delta => { shown += delta },
      onRetry: (notice, discarded) => {
        assert.equal(notice.attempt, 1)
        shown = shown.slice(0, shown.length - discarded.text)
      },
    })
  assert.equal(output.text, 'whole')
  assert.equal(shown, 'whole')
})

test('a planned retry counts as activity and clears the task preview', () => {
  const live: TaskProgress = { startedAtMs: 0, lastActivityAtMs: 0, stepCount: 0, recentSteps: [], previewText: '' }
  const touched: (number | undefined)[] = []
  const callbacks = taskActivity(live, wait => touched.push(wait), () => {})
  callbacks.onTextDelta!('half a reply')
  callbacks.onRetry!({ attempt: 4, maxAttempts: 5, delayMs: 8000 }, { text: 12, reasoning: 0 })
  assert.equal(live.previewText, '')
  assert.equal(touched.at(-1), 8000)
})
