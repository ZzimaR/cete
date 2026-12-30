import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { autostartEntry, commandFrom } from '../src/main/launch.ts'
import { iconAt, placePeek, placeWindow, trackPeek, WindowMemory } from '../src/main/placement.ts'
import { testTempDir } from '../../../test/fixtures/cleanup.ts'

const main = { x: 0, y: 0, width: 1920, height: 1040 }
const second = { x: 1920, y: 0, width: 1280, height: 984 }

const peek = { width: 324, height: 288 }

/** An icon of 24 pixels around a point. */
const icon = ({ x, y }: { x: number; y: number }) => ({ x: x - 12, y: y - 12, width: 24, height: 24 })

test('The peek opens right above its icon, also among the hidden icons of Windows', () => {
  for (const x of [1566, 1700]) for (const y of [846, 1004]) {
    const panel = placePeek(icon({ x, y }), main, peek)
    assert.equal(panel.x + peek.width / 2, x)
    assert.equal(panel.y + peek.height, y - 12 - 8)
  }
})

test('An icon without a usable position is taken to be under the pointer', () => {
  const pointer = { x: 1700, y: 900 }
  const real = { x: 1690, y: 880, width: 32, height: 40 }
  assert.deepEqual(iconAt(pointer, real), real)
  for (const wrong of [{ x: 0, y: 0, width: 0, height: 0 }, { ...real, x: 100 }]) assert.deepEqual(iconAt(pointer, wrong), icon(pointer))
})

test('A slow approach keeps the peek open, but stopping, retreating and jitter do not', () => {
  const anchor = { x: 1774, y: 1004 }
  const tray = icon(anchor)
  // Far away on the left, so the pointer has a long way to go.
  const panel = { ...peek, x: 1200, y: 720 }
  const keepOpen = trackPeek(anchor, panel, 0)
  for (let step = 1; step <= 12; step++) {
    assert.ok(keepOpen({ ...anchor, x: anchor.x - step * 24 }, tray, step * 120))
  }
  assert.ok(keepOpen({ ...anchor, x: anchor.x - 288 }, tray, 3000))
  assert.equal(keepOpen({ ...anchor, x: anchor.x - 100 }, tray, 3720), false)
  const paused = trackPeek(anchor, panel, 0)
  assert.ok(paused({ ...anchor, x: 1700 }, tray, 120))
  assert.ok(paused({ ...anchor, x: 1701 }, tray, 600))
  assert.equal(paused({ ...anchor, x: 1700 }, tray, 840), false)
})

test('Peeks stay on their display and close to the bar at any edge', () => {
  assert.deepEqual(placePeek(icon({ x: 1900, y: 1060 }), main, peek), { x: 1590, y: 1040 - 6 - peek.height })
  assert.deepEqual(placePeek(icon({ x: 1600, y: 12 }), main, peek), { x: 1438, y: 32 })
  const left = placePeek(icon({ x: -1270, y: 730 }), { ...second, x: -1280, y: -200 }, peek)
  assert.equal(left.x, -1274)
})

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
