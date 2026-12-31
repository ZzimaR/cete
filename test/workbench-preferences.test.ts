import assert from 'node:assert/strict'
import test from 'node:test'
import { completionSounds, defaults, preferenceChoices, recentSessionLimits, rosterSorts, sessionScopes, sessionSorts, sidebarLayouts,
  subscribeWorkbenchPreferences, updatePreferences } from '../packages/workbench/src/preferences/workbenchPreferences.ts'

test('Workbench preference storage accepts the displayed choices and falls back for invalid values', () => {
  const key = 'cete.workbench.preferences.v1'
  const storage = new Map<string, string>()
  const window = new EventTarget()
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'window', { configurable: true, value: window })
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (name: string) => storage.get(name),
    setItem: (name: string, value: string) => storage.set(name, value),
  } })
  const unsubscribe = subscribeWorkbenchPreferences(() => {})
  const reload = (changes: Record<string, unknown>) => {
    storage.set(key, JSON.stringify(changes))
    window.dispatchEvent(Object.assign(new Event('storage'), { key }))
    assert.equal(updatePreferences({}), true)
    return JSON.parse(storage.get(key)!)
  }
  try {
    assert.equal(reload({ soundVolume: 30 }).completionSound, 'pearl')
    const choices = { completionSound: completionSounds, recentLimit: recentSessionLimits, sessionScope: sessionScopes,
      sessionSort: sessionSorts, rosterSort: rosterSorts, sidebarLayout: sidebarLayouts }
    for (const [name, options] of Object.entries(choices)) {
      for (const [value] of options) assert.equal(reload({ [name]: value })[name], value)
    }
    assert.deepEqual(reload({ recentLimit: 999, sessionScope: 'invalid', sessionSort: 'invalid',
      rosterSort: 'invalid', sidebarLayout: 'invalid', completionSound: 'invalid' }), defaults)
    assert.deepEqual(reload({ recentLimit: '5' }), defaults)
    assert.deepEqual(reload({ buttonOrder: ['filters', 'unknown', 'filters'] }).buttonOrder, ['filters', 'collapse', 'locate', 'fold'])
    // The order everyone had saved before the buttons moved follows the new default.
    assert.deepEqual(reload({ buttonOrder: ['locate', 'fold', 'filters', 'collapse'] }).buttonOrder, defaults.buttonOrder)
    assert.equal(reload({ antigravityUsage: true }).antigravity, true)
    assert.equal(reload({ antigravityUsage: true, antigravity: false }).antigravity, false)
    assert.deepEqual(reload({ hiddenButtons: ['fold', 'bad', 'fold'] }).hiddenButtons, ['fold'])
    const customized = reload({ navigationOrder: ['memory', 'invalid', 'memory'],
      hiddenNavigation: ['new', 'fold', 'new', 'search', 'inbox', 'dock'], hiddenButtons: ['fold'] })
    assert.deepEqual(customized.navigationOrder, ['memory', 'new', 'search', 'inbox', 'dock', 'plugins'])
    assert.deepEqual(customized.hiddenNavigation, ['new', 'search', 'inbox', 'dock'])
    assert.deepEqual(customized.hiddenButtons, ['fold'])
    assert.deepEqual(reload({ hiddenNavigation: defaults.navigationOrder }).hiddenNavigation, defaults.navigationOrder)
    assert.deepEqual(preferenceChoices(sessionScopes).map(([value]) => value), ['tree', 'all', 'target'])
  } finally {
    reload({})
    unsubscribe()
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow)
    else Reflect.deleteProperty(globalThis, 'window')
    if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  }
})
