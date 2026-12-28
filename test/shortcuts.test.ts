import assert from 'node:assert/strict'
import test from 'node:test'
import { shortcutFor, shortcutKeys } from '../packages/workbench/src/components/ui/shortcuts.ts'
import { holdOrder } from '../packages/workbench/src/components/ui/useSteadyOrder.ts'

const press = (code: string, held: { ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean; shiftKey?: boolean } = {}) => ({
  altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...held, code, key: code.replace(/^(Key|Digit)/, '').toLowerCase(),
})
const desktop = { mac: false, desktop: true }
const browser = { mac: false, desktop: false }

test('the desktop app uses Ctrl for every shortcut', () => {
  assert.equal(shortcutFor(press('KeyK', { ctrlKey: true }), desktop), 'find')
  assert.equal(shortcutFor(press('KeyN', { ctrlKey: true }), desktop), 'new')
  assert.equal(shortcutFor(press('Comma', { ctrlKey: true }), desktop), 'settings')
  assert.equal(shortcutFor(press('Digit3', { ctrlKey: true }), desktop), 3)
  assert.equal(shortcutKeys(3, desktop), 'Ctrl+3')
})

test('a browser keeps its own Ctrl+N and Ctrl+1', () => {
  assert.equal(shortcutFor(press('KeyN', { ctrlKey: true }), browser), undefined)
  assert.equal(shortcutFor(press('Digit1', { ctrlKey: true }), browser), undefined)
  assert.equal(shortcutFor(press('KeyN', { altKey: true }), browser), 'new')
  assert.equal(shortcutFor(press('Digit1', { altKey: true }), browser), 1)
  assert.equal(shortcutKeys('new', browser), 'Alt+N')
  assert.equal(shortcutKeys('find', browser), 'Ctrl+K')
})

test('macOS uses Command, and other combinations stay free', () => {
  const mac = { mac: true, desktop: true }
  assert.equal(shortcutFor(press('KeyK', { metaKey: true }), mac), 'find')
  assert.equal(shortcutFor(press('KeyK', { ctrlKey: true }), mac), undefined)
  assert.equal(shortcutKeys('settings', mac), '⌘,')
  // AltGr reports Ctrl+Alt on Windows and types a character.
  assert.equal(shortcutFor(press('KeyN', { ctrlKey: true, altKey: true }), desktop), undefined)
  assert.equal(shortcutFor(press('KeyK', { ctrlKey: true, shiftKey: true }), desktop), undefined)
  assert.equal(shortcutFor(press('KeyN'), desktop), undefined)
})

test('rows keep their place while the pointer is over the list', () => {
  const rows = (...ids: string[]) => ids.map(id => ({ id }))
  assert.deepEqual(holdOrder(rows('c', 'a', 'b'), ['a', 'b', 'c']), rows('a', 'b', 'c'))
  assert.deepEqual(holdOrder(rows('new', 'b', 'a'), ['a', 'b']), rows('new', 'a', 'b'))
  assert.deepEqual(holdOrder(rows('c', 'a'), ['a', 'b', 'c']), rows('a', 'c'))
})
