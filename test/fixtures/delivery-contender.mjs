import assert from 'node:assert/strict'
import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { deliveryHost } from './delivery-host.mjs'

const [directory, id, count] = process.argv.slice(2)
const { runtime } = deliveryHost(directory, async ({ cwd, prompt, progress, tool }) => {
  assert.ok(prompt.includes('batch-' + (Number(count) - 1)))
  assert.match(prompt, /preserve manual adjustment/)
  assert.doesNotMatch(prompt, /fixture_secret/)
  const ledger = join(cwd, 'ledger.ndjson')
  const tail = JSON.parse(readFileSync(ledger, 'utf8').trim().split('\n').at(-1))
  assert.equal(tail.id, 'manual')
  await tool('edit', { file_path: ledger }, async () => {
    appendFileSync(ledger, JSON.stringify({ id: 'correction', cents: 77, region: 1 }) + '\n')
  })
  progress('correction committed by ' + process.pid + ' password=fixture_secret_987654')
  await tool('read', { file_path: ledger }, async () => readFileSync(ledger))
  process.send({ committed: process.pid })
  await delay(180000)
  throw new Error('Expected a second host interruption before finalization')
})
process.on('message', action => {
  if (action === 'close') {
    runtime.dispose()
    process.disconnect()
    return
  }
  try {
    runtime.setTaskPaused(id, false)
  } catch (error) {
    if (error.code !== 'CETE_INVALID_ARGS') throw error
  }
  process.send({ attempted: true })
})
process.send({ ready: true })
