import assert from 'node:assert/strict'
import test from 'node:test'
import { clearPanelEntries, panelEntry, panelKey, panelStorageKey, rememberPanel } from '../packages/workbench/src/features/workspace/panelHistory.ts'

test('panel history stays scoped and bounded, tolerates damaged storage and clears independently', t => {
  const storage = new Map([[panelStorageKey, '{broken'], ['unrelated', 'keep']])
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  })
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => storage.get(key),
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  } })
  const id = panelKey('tree', 'first', 'private/folder')
  assert.deepEqual(panelEntry(id), {})
  rememberPanel(id, { top: 17 })
  assert.equal(panelEntry(id).top, 17)
  assert.equal(panelEntry(panelKey('tree', 'second', 'private/folder')).top, undefined)
  assert.doesNotMatch(storage.get(panelStorageKey)!, /private|first/)
  for (let index = 0; index < 220; index++) rememberPanel(panelKey('flow', String(index)), { selected: String(index) })
  assert.equal(JSON.parse(storage.get(panelStorageKey)!).length, 200)
  assert.equal(panelEntry(id).top, undefined)
  for (let index = 0; index < 80; index++) rememberPanel(panelKey('page', String(index)), { selected: 'x'.repeat(2000) })
  assert.ok(Buffer.byteLength(storage.get(panelStorageKey)!) <= 128 * 1024)
  assert.equal(panelEntry(panelKey('page', '79')).selected?.length, 2000)
  clearPanelEntries()
  assert.deepEqual(panelEntry(panelKey('page', '79')), {})
  assert.deepEqual([...storage], [['unrelated', 'keep']])
})
