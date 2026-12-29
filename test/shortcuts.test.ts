import assert from 'node:assert/strict'
import test from 'node:test'
import { shortcutFor, shortcutKeys } from '../packages/workbench/src/components/ui/shortcuts.ts'
import { holdOrder } from '../packages/workbench/src/components/ui/useSteadyOrder.ts'

const press = (code: string, held: { ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean; shiftKey?: boolean } = {}) => ({
  altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...held, code, key: code.replace(/^(Key|Digit)/, '').toLowerCase(),
})

test('Windows and Linux use Ctrl for every shortcut', () => {
  assert.equal(shortcutFor(press('KeyK', { ctrlKey: true }), false), 'find')
  assert.equal(shortcutFor(press('KeyN', { ctrlKey: true }), false), 'new')
  assert.equal(shortcutFor(press('Comma', { ctrlKey: true }), false), 'settings')
  assert.equal(shortcutFor(press('Digit3', { ctrlKey: true }), false), 3)
  assert.equal(shortcutKeys(3, false), 'Ctrl+3')
})

test('macOS uses Command, and other combinations stay free', () => {
  assert.equal(shortcutFor(press('KeyK', { metaKey: true }), true), 'find')
  assert.equal(shortcutFor(press('KeyK', { ctrlKey: true }), true), undefined)
  assert.equal(shortcutKeys('settings', true), '⌘,')
  // AltGr reports Ctrl+Alt on Windows and types a character.
  assert.equal(shortcutFor(press('KeyN', { ctrlKey: true, altKey: true }), false), undefined)
  assert.equal(shortcutFor(press('KeyK', { ctrlKey: true, shiftKey: true }), false), undefined)
  assert.equal(shortcutFor(press('KeyN'), false), undefined)
})

test('rows keep their place while the pointer is over the list', () => {
  const rows = (...ids: string[]) => ids.map(id => ({ id }))
  assert.deepEqual(holdOrder(rows('c', 'a', 'b'), ['a', 'b', 'c']), rows('a', 'b', 'c'))
  assert.deepEqual(holdOrder(rows('new', 'b', 'a'), ['a', 'b']), rows('new', 'a', 'b'))
  assert.deepEqual(holdOrder(rows('c', 'a'), ['a', 'b', 'c']), rows('a', 'c'))
})
