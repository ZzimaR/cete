import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { autostartEntry, commandFrom } from '../src/main/launch.ts'
import { placeWindow, WindowMemory } from '../src/main/placement.ts'
import { testTempDir } from '../../../test/fixtures/cleanup.ts'

const main = { x: 0, y: 0, width: 1920, height: 1040 }
const second = { x: 1920, y: 0, width: 1280, height: 984 }

test('The window reopens where it was, on a screen that still exists', () => {
  const saved = { x: 2000, y: 80, width: 1100, height: 800, maximized: false }
  assert.deepEqual(placeWindow(saved, [main, second]), saved)
  // The second screen is unplugged: keep the size and let the system center it.
  assert.deepEqual(placeWindow(saved, [main]), { width: 1100, height: 800, maximized: false })
  assert.deepEqual(placeWindow({ ...saved, x: -1050, y: 80 }, [main]), { width: 1100, height: 800, maximized: false })
  assert.deepEqual(placeWindow({ ...saved, maximized: true }, [main, second]), { ...saved, maximized: true })
})

test('A window never opens larger than its screen or smaller than it can be used', () => {
  assert.deepEqual(placeWindow(undefined, [{ x: 0, y: 0, width: 1280, height: 680 }]), { width: 1280, height: 680, maximized: false })
  assert.deepEqual(placeWindow({ x: 10, y: 10, width: 90, height: 1 }, [main]), { x: 10, y: 10, width: 420, height: 530, maximized: false })
  assert.deepEqual(placeWindow({ width: Number.NaN, height: 'tall' as never }, [main]), { width: 1290, height: 860, maximized: false })
})

test('A damaged window file is replaced instead of stopping the launch', t => {
  const folder = testTempDir(t, 'cete-window-')
  writeFileSync(join(folder, 'window.json'), '{"x":')
  const memory = new WindowMemory(folder)
  assert.deepEqual(memory.value, {})
  memory.save({ width: 900 })
  memory.save({ trayExplained: true })
  assert.deepEqual(JSON.parse(readFileSync(join(folder, 'window.json'), 'utf8')), { width: 900, trayExplained: true })
  assert.deepEqual(new WindowMemory(folder).value, { width: 900, trayExplained: true })
})

test('A second launch names what it was started for', () => {
  assert.equal(commandFrom(['Cete.exe', '--allow-file-access', '--new-session']), 'new')
  assert.equal(commandFrom(['Cete.exe', '--settings']), 'settings')
  assert.equal(commandFrom(['Cete.exe', '--hidden']), undefined)
})

test('The Linux sign-in entry quotes every argument', () => {
  const entry = autostartEntry(['/opt/My Apps/50% off $HOME/cete', '--hidden'])
  assert.match(entry, /^\[Desktop Entry\]\n/)
  assert.ok(entry.includes('Exec="/opt/My Apps/50%% off \\\\$HOME/cete" "--hidden"\n'))
})
