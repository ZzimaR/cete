import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { autostartEntry, commandFrom } from '../src/main/launch.ts'
import { placePeek, placeWindow, trackPeek, WindowMemory } from '../src/main/placement.ts'
import { testTempDir } from '../../../test/fixtures/cleanup.ts'

const main = { x: 0, y: 0, width: 1920, height: 1040 }
const second = { x: 1920, y: 0, width: 1280, height: 984 }

const peek = { width: 324, height: 316 }

test('The Windows peek clears the hidden icons even when hovering the last column or bottom row', () => {
  const flyout = { x: 1540, y: 820, width: 260, height: 210 }
  for (const x of [1566, 1774]) {
    for (const y of [846, 1004]) {
      const panel = placePeek({ x, y }, main, peek, true)
      assert.ok(panel.x + peek.width < flyout.x)
      assert.ok(panel.y <= y && y < panel.y + peek.height)
      assert.ok(panel.y + peek.height <= main.height)
    }
  }
})

test('A slow approach keeps the peek open, but stopping, retreating and jitter do not', () => {
  const anchor = { x: 1774, y: 1004 }
  const tray = { x: 1762, y: 992, width: 24, height: 24 }
  const panel = { ...peek, ...placePeek(anchor, main, peek, true) }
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

test('Overflow on the left of a secondary display opens to the right, or above on a narrow display', () => {
  const area = { ...second, x: -1280, y: -200 }
  const anchor = { x: -1200, y: 730 }
  const right = placePeek(anchor, area, peek, true)
  assert.ok(right.x > anchor.x + 260 && right.x + peek.width <= 0)
  const above = placePeek(anchor, { ...area, width: 420 }, peek, true)
  assert.ok(above.y >= area.y && above.y + peek.height < anchor.y - 260)
  assert.ok(above.x >= area.x && above.x + peek.width <= area.x + 420)
})

test('Ordinary taskbar and menu bar peeks stay close to their icons', () => {
  assert.deepEqual(placePeek({ x: 1900, y: 1060 }, main, peek, true), { x: 1590, y: 718 })
  assert.deepEqual(placePeek({ x: 1600, y: 12 }, main, peek, false), { x: 1438, y: 28 })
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
