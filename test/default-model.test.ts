import assert from 'node:assert/strict'
import test from 'node:test'
import { effectiveSelection, resolveModelRoute } from '../packages/core/src/model-routing.ts'

const model = (provider: string, id: string, available = true) => ({ provider, providerName: provider, id, name: id, available })
const models = [model('official', 'flash'), model('official', 'pro'), model('account', 'flash', false), model('account', 'pro')]
const host = { provider: 'official', model: 'flash', reasoningEffort: 'high' }

test('the status names the model Cete really uses by default', () => {
  const pick = (defaultProvider?: string, defaultModel?: string) => effectiveSelection({ defaultProvider, defaultModel }, models, host)
  assert.equal(pick(), host)
  assert.equal(pick('official', 'flash'), host, 'the same model keeps the thinking level of DSH')
  assert.deepEqual(pick('official', 'pro'), { provider: 'official', model: 'pro' })
  assert.deepEqual(pick(undefined, 'pro'), { provider: 'official', model: 'pro' })
  assert.deepEqual(pick('account'), { provider: 'account', model: 'pro' }, 'a provider alone uses its first model that can answer')
  assert.equal(pick('missing'), host)
})

test('fast mode follows the session only to a model that offers it', async () => {
  const llm = {
    listProviders: () => [{ id: 'account', name: 'Account' }],
    listModels: async () => [{ id: 'quick', name: 'Quick', provider: 'account', fast: true }, { id: 'plain', name: 'Plain', provider: 'account' },
      { id: 'eager', name: 'Eager', provider: 'account', fast: true, fastDefault: true }],
  }
  const ctx = { get: (name: string) => name === 'llm' ? llm : undefined } as unknown as Parameters<typeof resolveModelRoute>[0]
  const route = (modelName: string, fast?: boolean) => resolveModelRoute(ctx, { modelConfig: { source: 'dsh', provider: 'account', model: modelName } },
    {} as Parameters<typeof resolveModelRoute>[2], { fast })
  assert.equal((await route('quick', true)).fast, true)
  assert.equal('fast' in await route('quick'), false)
  assert.equal('fast' in await route('plain', true), false)
  assert.equal((await route('eager')).fast, true)
  assert.equal('fast' in await route('eager', false), false)
})
