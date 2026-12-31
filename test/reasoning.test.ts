import { registerPlan } from '../packages/contracts/src/providers.ts'
import { strict as assert } from 'node:assert'
import test from 'node:test'
import { nearestEffort, supportedEfforts, waveCount } from '../packages/contracts/src/reasoning.ts'

test('waves count only actual levels, independent of the host’s off and max spelling', () => {
  for (const top of ['xhigh', 'x-high', 'max']) {
    const levels = ['default', 'none', 'low', 'medium', 'high', top]
    assert.deepEqual(levels.map(id => waveCount(id, levels)), [0, 0, 1, 2, 3, 4])
    assert.equal(waveCount('unknown', levels), 0)
  }
  const ds = supportedEfforts('deepseek-official', 'deepseek-flash')
  assert.deepEqual(ds.map(id => waveCount(id, ds)), [0, 1, 2, 3])
  assert.deepEqual(supportedEfforts('openai', 'gpt-4.1-mini'), [])
  assert.deepEqual(supportedEfforts('openai', 'gpt-5.4-pro'), [])
  assert.deepEqual(supportedEfforts('openrouter', 'gpt-5.4'), [])
})

test('Another model keeps the chosen strength, or the nearest one it has', () => {
  const deepSeek = supportedEfforts('deepseek-official', 'deepseek-flash')
  const gpt = supportedEfforts('openai', 'gpt-5.4')
  const claude = supportedEfforts('anthropic', 'claude-opus-5')
  const cases = [
    [deepSeek, 'low', 'low'], [deepSeek, 'medium', 'high'], [deepSeek, 'xhigh', 'max'], [deepSeek, 'off', 'off'],
    [gpt, 'max', 'xhigh'], [claude, 'max', 'max'],
    // Off is not a strength, so it neither moves to one nor receives one.
    [claude, 'off', undefined], [['off'], 'high', undefined], [['off', 'high'], 'low', 'high'],
    // No choice, a model without levels, and a host's own names.
    [gpt, undefined, undefined], [[], 'high', undefined], [['fast', 'deep'], 'high', undefined], [['fast', 'deep'], 'deep', 'deep'],
  ] as const
  for (const [levels, wanted, expected] of cases) assert.equal(nearestEffort<string>(levels, wanted), expected, `${wanted} in ${levels}`)
})

test('effort levels follow the model and endpoint, including dated versions and sparse choices', () => {
  registerPlan({ id: 'fixture_account', name: 'Example', mode: 'account', version: '1.0.0', apiVersion: 1,
    url: 'https://example.invalid', link: 'https://example.invalid', quotaSource: 'fixture', copy: {} })
  for (const provider of ['openai', 'fixture_account'] as const) {
    assert.deepEqual(supportedEfforts(provider, 'gpt-5.3-codex'), ['low', 'medium', 'high', 'xhigh'])
    assert.deepEqual(supportedEfforts(provider, 'gpt-5.4-mini-2026-04-01'), ['off', 'low', 'medium', 'high', 'xhigh'])
    assert.deepEqual(supportedEfforts(provider, 'gpt-6.3-astra'), ['low', 'medium', 'high', 'xhigh', 'max'])
  }
  assert.deepEqual(supportedEfforts('gemini', 'gemini-3-flash-preview'), ['minimal', 'low', 'medium', 'high'])
  assert.deepEqual(supportedEfforts('gemini', 'gemini-3-pro-preview'), ['low', 'high'])
  assert.deepEqual(supportedEfforts('gemini', 'gemini-helium'), ['minimal', 'low', 'medium', 'high', 'xhigh'])
  assert.deepEqual(supportedEfforts('gemini', 'unknown'), [])
  assert.deepEqual(supportedEfforts('deepseek-official', 'deepseek-flash'), ['off', 'low', 'high', 'max'])
})
