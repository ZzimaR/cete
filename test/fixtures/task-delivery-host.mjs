import { deliveryHost } from './delivery-host.mjs'

const [dir, stage, conversationId, sessionId, ownerIdOrName, requestMessageId] = process.argv.slice(2)
const { runtime, store } = deliveryHost(dir, () => {
  if (stage === 'recover') process.exit(2)
  if (stage === 'failed') throw Error('Scripted failure')
  return 'Verified evidence'
})
if (stage === 'recover') {
  runtime.recoverTasks()
  runtime.dispose()
} else {
  // Exit abruptly without dispose, at either edge of the history commit.
  const write = store.withMessageDelivery.bind(store)
  store.withMessageDelivery = deliver => write(append => deliver((...args) => {
    if (stage === 'written') append(...args)
    process.exit(0)
  }))
  process.exitCode = 1
  const input = { conversationId, sessionId, ownerIdOrName, requestMessageId, objective: 'Build' }
  if (stage === 'verified') {
    input.verifierId = 'fixture'
    runtime.registerTaskVerifier(input.verifierId, () => ({ ok: true, artifacts: { 'result.txt': 'Verified evidence' } }))
  }
  runtime.dispatchAsyncTask(input)
}
