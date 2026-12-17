import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { deliveryHost } from './delivery-host.mjs'

const [directory, room, owner, count, pace] = process.argv.slice(2)
const { runtime } = deliveryHost(directory, async ({ cwd, progress, tool }) => {
  for (let i = 0; i < Number(count); i++) {
    const rows = Array.from({ length: 64 }, (_, j) => {
      const id = i * 64 + j
      return JSON.stringify({ id, cents: (id * 97) % 10007, region: id % 7 })
    })
    progress('batch-' + i + ' password=fixture_secret_123456\n')
    await tool('edit', { file_path: 'ledger.ndjson' }, async () => {
      appendFileSync(join(cwd, 'ledger.ndjson'), rows.join('\n') + '\n')
    })
    if (i % 10 === 0) process.send({ batch: i })
    if (Number(pace)) await delay(Number(pace))
  }
  await tool('write', { file_path: './ledger.ndjson' }, async () => {
    process.send({ holding: true })
    await delay(240_000)
  })
  throw new Error('The parent should terminate this process inside the write')
})
const task = runtime.dispatchAsyncTask({ ownerIdOrName: owner, conversationId: room, objective: 'import ledger in batches' })
process.send({ id: task.id })
