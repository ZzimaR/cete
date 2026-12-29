import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CeteRuntime, CeteStore } from '../packages/core/src/host.ts'
import type { LlmRuntime } from '../packages/core/src/turns/protocol.ts'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

test('A chat sends a tool call and its result back to the model with the chosen effort', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-turn-protocol-'), { seedDefaults: false })
  const calls: Parameters<LlmRuntime['stream']>[0][] = []
  const llm: LlmRuntime = {
    listProviders: () => [{ id: 'local', name: 'Local' }],
    listModels: () => [{ provider: 'local', id: 'fixture', name: 'Fixture' }],
    async *stream(input) {
      if (input.system?.includes('Primary role.')) {
        calls.push({ ...input, messages: input.messages.slice() })
        if (calls.length === 1) {
          yield { type: 'block-end', index: 0, block: {
            type: 'tool-call', id: 'call-1', name: 'cete_dm', arguments: '{"bot":"Teammate","message":"Check status"}',
          } }
        } else {
          yield { type: 'text-delta', text: 'Done' }
        }
      } else {
        yield { type: 'text-delta', text: 'Task is ready.' }
      }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const ctx = { get: (name: string) => name === 'llm' ? llm : undefined }
  const runtime = trackDisposable(t, new CeteRuntime(ctx as never, store, { backgroundModelMode: 'off' }))
  store.saveBot({ name: 'Teammate', kind: 'bot', mode: 'chat' })
  const primary = store.saveBot({
    name: 'Primary', kind: 'bot', mode: 'chat', systemPrompt: 'Primary role.',
    modelConfig: { source: 'dsh', provider: 'local', model: 'fixture', reasoningEffort: 'high' },
  })
  const output = await runtime.ask({ botIdOrName: primary.id, text: 'Check with Teammate.' })

  assert.equal(output.replies[0]?.text, 'Done')
  assert.equal(calls.length, 2)
  assert.equal(calls[0]!.reasoningEffort, 'high')
  const messages = calls[1]!.messages
  assert.deepEqual(messages.map(message => message.role), ['user', 'assistant', 'tool'])
  const result = messages[2]
  assert.ok(result?.role === 'tool')
  assert.deepEqual(result.content, [{ type: 'text', text: '[Reply from Teammate]:\nTask is ready.' }])
  assert.equal(result.toolCallId, 'call-1')
})
