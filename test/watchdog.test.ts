import assert from 'node:assert/strict'
import test from 'node:test'
import { combineSignalsWithWatchdog } from '../packages/core/src/watchdog.ts'

test('Activity postpones the stall deadline without moving the absolute ceiling', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const watch = combineSignalsWithWatchdog(undefined, 1000, 2500)
  t.after(watch.cleanup)
  for (let i = 0; i < 3; i++) {
    t.mock.timers.tick(800)
    assert.equal(watch.controller.signal.aborted, false)
    watch.touch()
  }
  t.mock.timers.tick(100)
  assert.equal(watch.timedOut(), true)
  assert.match(watch.controller.signal.reason.message, /ceiling/)
})

test('Watchdog distinguishes inactivity, explicit cancellation and cleanup', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const parent = new AbortController()
  const cancelled = combineSignalsWithWatchdog(parent.signal, 1000)
  const disposed = combineSignalsWithWatchdog(parent.signal, 1000)
  const stalled = combineSignalsWithWatchdog(undefined, 1000)
  disposed.cleanup()
  disposed.touch()
  parent.abort(new Error('user stopped'))
  t.mock.timers.tick(1001)
  assert.equal(cancelled.controller.signal.reason, parent.signal.reason)
  assert.equal(cancelled.timedOut(), false)
  assert.equal(disposed.controller.signal.aborted, false)
  assert.equal(stalled.timedOut(), true)
  assert.match(stalled.controller.signal.reason.message, /stalled/)
  cancelled.cleanup()
  stalled.cleanup()
})
