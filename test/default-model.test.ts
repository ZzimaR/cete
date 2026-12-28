import assert from 'node:assert/strict'
import test from 'node:test'
import { effectiveSelection } from '../packages/core/src/model-routing.ts'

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
