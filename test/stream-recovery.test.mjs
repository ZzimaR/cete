import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { CeteRuntime, CeteStore } from '../packages/dsh-plugin/lib/index.js'
import { afterTest, testTempDir, trackDisposable } from './fixtures/cleanup.ts'

test('Concurrent HTTP streams resume after a break, fail closed on refused output and only complete deliveries reach review', { timeout: 30000 }, async t => {
  const directory = testTempDir(t, 'cete-http-')
  const store = new CeteStore(directory, { seedDefaults: false })
  const calls = []
  const fragments = Array.from({ length: 3500 }, (_, i) => '分段-' + i + '📦 ')
  const packet = data => 'data: ' + JSON.stringify(data) + '\r\n\r\n'
  const stream = Buffer.from(fragments.map(content => ': heartbeat\r\n' + packet({ choices: [{ delta: { content } }] })).join(''))
  const server = createServer(async (req, res) => {
    const buffers = []
    for await (const b of req) buffers.push(b)
    const { model } = JSON.parse(Buffer.concat(buffers))
    calls.push(model)
    if (model.startsWith('json-')) {
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ choices: [{
        message: { content: model === 'json-empty' ? ' ' : fragments.join('') },
        finish_reason: model === 'json-limit' ? 'length' : 'stop',
      }] }))
    }
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' })
    if (model === 'review') {
      res.end(packet({ choices: [{ delta: { content: 'reviewed' }, finish_reason: 'stop' }] }))
      return
    }
    for (let i = 0; i < stream.length; i += 197) {
      if (res.destroyed) return
      res.write(stream.subarray(i, i + 197))
      if (i % (197 * 8) === 0) await delay(2)
    }
    // A connection that breaks once is retried. The reply must not contain its first half twice.
    const first = calls.filter(name => name === model).length === 1
    if (first && model === 'socket') return res.destroy()
    if (first && model === 'eof') return res.end()
    if (first && model === 'broken') res.write('data: {"choices":[{"delta":\r\n\r\n')
    if (model === 'upstream') res.write(packet({ error: { message: 'upstream unavailable' } }))
    if (model === 'limit') res.write(packet({ choices: [{ delta: {}, finish_reason: 'length' }] }))
    if (['stop', 'socket', 'eof', 'broken'].includes(model)) return res.end(packet({ choices: [{ delta: {}, finish_reason: 'stop' }] }))
    res.end('data: [DONE]\r\n\r\n')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  afterTest(t, () => { server.closeAllConnections(); server.close() })
  const runtime = trackDisposable(t, new CeteRuntime({ get() {} }, store, { backgroundModelMode: 'off' }))
  const member = model => store.saveBot({
    name: model, kind: 'bot', mode: 'chat',
    modelConfig: { source: 'custom', baseUrl: 'http://127.0.0.1:' + server.address().port + '/v1', model },
  })
  const reviewer = member('review')
  const writers = ['json-limit', 'json-empty', 'json-ok', 'eof', 'broken', 'upstream', 'limit', 'socket', 'stop', 'done'].map(member)
  const room = store.saveBot({ name: 'Audit', kind: 'room', memberIds: [...writers, reviewer].map(bot => bot.id) })
  const pairs = writers.map(bot => {
    const job = runtime.dispatchAsyncTask({ ownerIdOrName: bot.id, conversationId: room.id, objective: 'compile report' })
    const check = runtime.dispatchAsyncTask({ ownerIdOrName: reviewer.id, conversationId: room.id, dependsOnTaskIds: [job.id], objective: 'review ' + bot.name })
    return [bot.name, job.id, check.id]
  })
  const deadline = Date.now() + 15000
  while (runtime.tasks.countActiveTasks() && Date.now() < deadline) await delay(20)
  assert.equal(runtime.tasks.countActiveTasks(), 0)
  const inbox = runtime.tasks.inbox.list()
  const broken = ['eof', 'broken', 'socket']
  for (const [name, id, review] of pairs) {
    const accepted = ['json-ok', 'stop', 'done', ...broken].includes(name)
    for (const taskId of [id, review]) {
      const task = runtime.tasks.getTask(taskId)
      assert.equal(task.status, accepted ? 'completed' : 'failed', name + ' / ' + task.ownerName + ' / ' + task.error)
      assert.equal(inbox.filter(i => i.taskId === taskId && i.kind === 'task_completed').length, Number(accepted))
      if (!accepted) assert.equal(task.result, undefined)
    }
    if (accepted) {
      const original = fragments.join('')
      assert.equal(runtime.tasks.getTask(id).result, original)
      assert.equal(inbox.find(i => i.taskId === id).body, original)
    }
  }
  assert.equal(calls.filter(name => name === 'review').length, 3 + broken.length)
  assert.equal(calls.length, writers.length + broken.length + 3 + broken.length)
})
