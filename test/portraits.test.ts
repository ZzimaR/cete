import assert from 'node:assert/strict'
import test from 'node:test'
import { PORTRAITS, portraitFor } from '../packages/workbench/src/components/avatars/portraits.ts'
import { AVATAR_PRESETS } from '../packages/workbench/src/components/avatars/presets.ts'
import { zh } from '../packages/workbench/src/i18n/zh-strings.ts'

test('Every user portrait is a complete drawing with a name in both languages', () => {
  assert.equal(new Set(PORTRAITS.map(item => item.id)).size, PORTRAITS.length)
  for (const { id, name, sprite, palette } of PORTRAITS) {
    assert.equal(sprite.length, 16, id)
    for (const row of sprite) assert.match(row, /^[A-Z.]{16}$/, id)
    const used = new Set(sprite.join('').replaceAll('.', ''))
    assert.deepEqual([...used].sort(), Object.keys(palette).sort(), id)
    assert.doesNotMatch(name, /\p{Script=Han}/u, id)
    assert.ok(zh[name], name)
  }
})

test('User portraits never reuse an agent creature, and an unknown choice falls back to the first', () => {
  const creatures = new Set(AVATAR_PRESETS.map(item => item.id))
  assert.ok(PORTRAITS.every(item => !creatures.has(item.id)))
  assert.equal(portraitFor('gone').id, PORTRAITS[0]!.id)
  assert.equal(portraitFor('').id, PORTRAITS[0]!.id)
  assert.equal(portraitFor('crab').id, 'crab')
})
