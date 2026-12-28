import { strict as assert } from 'node:assert'
import test from 'node:test'
import { supportedEfforts, waveCount } from '../packages/contracts/src/reasoning.ts'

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
