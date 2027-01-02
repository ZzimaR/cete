import { setTimeout as delay } from 'node:timers/promises'
import { deliveryHost } from './delivery-host.mjs'

const [directory, taskId] = process.argv.slice(2)
if (taskId) {
  // Stop exactly after the guarded result write, before delivery or continuation.
  const { runtime } = deliveryHost(directory, () => { throw Error('Unexpected turn') })
  const { runs } = runtime.tasks
  const claim = runs.claim(taskId, 'writer', Date.now() + 60000)
  if (!claim || !runs.finish(taskId, 'writer', '', 'committed evidence')) throw Error('Commit failed')
  process.exit(0)
}

process.send('ready')
process.once('message', async () => {
  const { runtime } = deliveryHost(directory, ({ prompt }) => {
    process.send({ prompt })
    return 'Final report'
  })
  runtime.recoverTasks()
  const deadline = Date.now() + 10000
  while (runtime.tasks.countActiveTasks() && Date.now() < deadline) await delay(20)
  runtime.dispose()
  process.disconnect()
})
