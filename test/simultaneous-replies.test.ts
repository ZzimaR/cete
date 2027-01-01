import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { CeteRuntime, CeteStore, createCeteFetchRoutes } from '../packages/core/src/host.ts'
import { unfinishedEvents } from '../packages/core/src/messages/replay.ts'
import { inAddressedOrder } from '../packages/contracts/src/sessions/reply-group.ts'
import type { CeteStreamEvent, MessageRecord } from '../packages/contracts/src/types.ts'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

interface Call {
  name: string
  input: string
  tools: string[]
  reply: (text: string) => void
  fail: (message: string) => void
  handoff: (bot: string) => void
}

/** Every model call waits until the test answers it, so overlap is observed instead of timed. */
function setup(t: TestContext, maxTurns = 8) {
  const calls: Call[] = []
  let routed = 0
  const llm = {
    listProviders: () => [{ id: 'mock', name: 'Mock' }],
    listModels: async () => [{ provider: 'mock', id: 'mock-1', name: 'Mock 1', inputModalities: ['text'] }],
    async *stream(input: { system?: string; messages: unknown[]; tools?: { name: string }[]; signal?: AbortSignal }) {
      if (input.system?.includes('silent message router')) {
        routed++
        yield { type: 'text-delta', index: 0, text: 'not json' }
        yield { type: 'finish', reason: { kind: 'stop' } }
        return
      }
      const name = /You are bot (\w+)\./.exec(input.system ?? '')![1]!
      yield { type: 'text-delta', index: 0, text: `${name} partial` }
      const answer = await new Promise<{ text?: string; error?: string; handoff?: string }>(resolve => {
        input.signal?.addEventListener('abort', () => resolve({}), { once: true })
        calls.push({
          name, input: JSON.stringify(input.messages), tools: (input.tools ?? []).map(tool => tool.name),
          reply: text => resolve({ text }), fail: error => resolve({ error }), handoff: bot => resolve({ handoff: bot }),
        })
      })
      if (answer.error) throw new Error(answer.error)
      if (answer.handoff) {
        yield { type: 'block-end', index: 1, block: { type: 'tool-call', id: 'transfer', name: 'cete_handoff',
          arguments: JSON.stringify({ bot: answer.handoff, reason: 'Please review' }) } }
        yield { type: 'finish', reason: { kind: 'tool-calls' } }
        return
      }
      if (input.signal?.aborted) {
        yield { type: 'finish', reason: { kind: 'aborted' } }
        return
      }
      yield { type: 'text-delta', index: 0, text: ` ${answer.text}` }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const services: Record<string, unknown> = {
    llm, agentDefaultModel: { currentSelection: () => ({ provider: 'mock', model: 'mock-1' }) },
  }
  const store = new CeteStore(testTempDir(t, 'cete-together-'), { seedDefaults: false })
  const runtime = trackDisposable(t, new CeteRuntime({
    get: (key: string) => services[key], on: () => () => {}, effect: () => () => {},
  } as never, store, { backgroundModelMode: 'off' }))
  const ids = Object.fromEntries(['Moby', 'Lumi', 'Orca'].map(name =>
    [name, store.saveBot({ name, kind: 'bot', mode: 'chat', systemPrompt: `You are bot ${name}.` }).id]))
  const room = store.saveBot({ name: 'Room', kind: 'room', memberIds: Object.values(ids), maxTurns })
  const waitFor = async (count: number) => {
    const deadline = Date.now() + 20_000
    while (calls.length < count) {
      assert.ok(Date.now() < deadline, `expected ${count} model calls, saw ${calls.map(call => call.name).join(', ')}`)
      await new Promise(resolve => setTimeout(resolve, 5))
    }
    // Give a call that must not happen the chance to show up.
    await new Promise(resolve => setTimeout(resolve, 30))
    assert.equal(calls.length, count, calls.map(call => call.name).join(', '))
    return calls
  }
  const saved = () => store.getMessages(room.id).filter(message => message.role === 'bot')
  return { calls, store, runtime, room, ids, waitFor, saved, routed: () => routed }
}

for (const roomMode of ['coordinator', 'roundtable', 'once', 'relay']) {
  test('saved ' + roomMode + ' rooms keep their history and use smart routing', async t => {
    const { store, room, runtime, waitFor, routed, calls } = setup(t, 4)
    const previous = store.appendMessage(room.id, { role: 'user', text: 'Keep this history', status: 'done' })
    const file = join(store.dataDir, 'bots.json')
    const legacy = JSON.stringify(store.listBots().map(bot => bot.id === room.id
      ? { ...bot, roomMode, channelMemory: 'Keep the agreement', timeoutSec: 60 } : bot))
    writeFileSync(file, legacy)
    const loaded = store.requireBot(room.id)
    assert.deepEqual(loaded.memberIds, room.memberIds)
    assert.equal(loaded.channelMemory, 'Keep the agreement')
    assert.equal(loaded.timeoutSec, 60)
    assert.equal(loaded.maxTurns, 4)
    assert.ok(!('roomMode' in loaded))
    assert.ok(!('roomMode' in store.listPublicBots().find(bot => bot.id === room.id)!))
    assert.equal(readFileSync(file, 'utf8'), legacy, 'reading leaves the original file alone')

    const asked = runtime.ask({ botIdOrName: room.id, text: 'Check the update', signal: AbortSignal.timeout(5000) })
    const [first] = await waitFor(1)
    assert.equal(routed(), 1)
    first!.reply('Done')
    assert.equal((await asked).replies.length, 1)
    assert.equal(calls.length, 1)
    assert.equal(store.getMessages(room.id)[0]?.id, previous.id)
    store.saveBot({ ...loaded, name: 'Renamed' })
    assert.ok(!readFileSync(file, 'utf8').includes('"roomMode"'))
  })
}

test('members addressed together overlap and do not see each other', async t => {
  const { runtime, room, waitFor, saved, routed } = setup(t, 2)
  const events: CeteStreamEvent[] = []
  const asked = runtime.ask({ botIdOrName: room.id, text: '@Moby、@Lumi 比较方案', onEvent: event => events.push(event) })
  const calls = await waitFor(2)
  assert.deepEqual(calls.map(call => call.name).sort(), ['Lumi', 'Moby'])
  const [moby, lumi] = ['Moby', 'Lumi'].map(name => calls.find(call => call.name === name)!)
  for (const call of [moby!, lumi!]) {
    assert.deepEqual(call.tools, [], 'a busy teammate cannot be consulted')
    assert.match(call.input, new RegExp(`Reply only as ${call.name}`))
  }
  // The last one addressed finishes first.
  lumi!.reply('second')
  while (!events.some(event => event.type === 'bot-done')) await new Promise(resolve => setTimeout(resolve, 5))
  assert.deepEqual(saved().map(message => message.senderName), ['Lumi'], 'a finished reply is saved right away')
  moby!.reply('first')
  const result = await asked
  assert.deepEqual(result.replies.map(reply => reply.senderName), ['Moby', 'Lumi'])
  assert.deepEqual(saved().map(message => message.senderName), ['Lumi', 'Moby'])
  assert.deepEqual(inAddressedOrder(saved()).map(message => message.senderName), ['Moby', 'Lumi'])
  const active = events.flatMap(event => event.type === 'queue-update' ? [event.activeBotIds?.length] : [])
  assert.deepEqual(active, [2, 1])
  assert.equal(routed(), 0, 'mentions never go through the router')
})

test('room routing cannot fall back to a member the user excluded', async t => {
  const { runtime, room, waitFor } = setup(t)
  const asked = runtime.ask({ botIdOrName: room.id, text: 'Fix login without @Moby and @Lumi' })
  const [call] = await waitFor(1)
  assert.equal(call!.name, 'Orca')
  call!.reply('done')
  assert.deepEqual((await asked).replies.map(reply => reply.senderName), ['Orca'])
})

test('a public handoff cannot bring back an excluded teammate, even on retry', async t => {
  const { runtime, room, calls, waitFor } = setup(t)
  const asked = runtime.ask({ botIdOrName: room.id, text: '@Moby fix login without @Lumi', signal: AbortSignal.timeout(5000) })
  const attempt = async (offset: number) => {
    await waitFor(offset + 1)
    const call = calls[offset]!
    assert.equal(call.name, 'Moby')
    assert.ok(call.tools.includes('cete_handoff'))
    call.handoff('Lumi')
    await waitFor(offset + 2)
    assert.match(calls[offset + 1]!.input, /teammate not found/)
    return calls[offset + 1]!
  }
  ;(await attempt(0)).fail('HTTP 503')
  const failed = (await asked).replies[0]!
  const retry = runtime.ask({ botIdOrName: room.id, text: '', resumeFromMessageId: failed.id, signal: AbortSignal.timeout(5000) })
  ;(await attempt(2)).reply('done')
  assert.deepEqual((await retry).replies.map(m => m.senderName), ['Moby'])
})

test('retrying a reply does not invite an excluded first member to summarize', async t => {
  const { runtime, room, calls, waitFor } = setup(t)
  const asked = runtime.ask({ botIdOrName: room.id, text: '@Lumi fix login without @Moby' })
  await waitFor(1)
  calls[0]!.fail('HTTP 503')
  const failed = (await asked).replies[0]!
  const retry = runtime.ask({ botIdOrName: room.id, text: '', resumeFromMessageId: failed.id, signal: AbortSignal.timeout(5000) })
  await waitFor(2)
  calls[1]!.reply('done')
  assert.deepEqual((await retry).replies.map(m => m.senderName), ['Lumi'])
})

test('excluding the entire room fails before saving or routing', async t => {
  const { runtime, store, room, calls, routed } = setup(t)
  await assert.rejects(runtime.ask({
    botIdOrName: room.id, text: '不要让 @Moby、@Lumi 和 @Orca 参与', signal: AbortSignal.timeout(2000),
  }), { code: 'CETE_INVALID_ARGS' })
  assert.equal(routed(), 0)
  assert.equal(calls.length, 0)
  assert.equal(store.getMessages(room.id).length, 0)
})

test('a stated order runs in stages and later members read earlier results', async t => {
  const { runtime, room, waitFor } = setup(t)
  const asked = runtime.ask({ botIdOrName: room.id, text: '@Moby 和 @Lumi 分别写方案，最后请 @Orca 汇总' })
  let calls = await waitFor(2)
  calls[0]!.reply('plan one')
  calls[1]!.reply('plan two')
  calls = await waitFor(3)
  assert.equal(calls[2]!.name, 'Orca')
  assert.ok(calls[2]!.input.includes('plan one') && calls[2]!.input.includes('plan two'))
  assert.match(calls[2]!.input, /Build on their results/)
  calls[2]!.reply('summary')
  const { replies } = await asked
  assert.deepEqual(replies.map(reply => reply.senderName), ['Moby', 'Lumi', 'Orca'])
  assert.deepEqual(replies.map(reply => reply.together?.index), [0, 1, undefined])
  assert.equal(replies[0]!.together!.id, replies[1]!.together!.id)
})

test('the chosen order wins over the wording', async t => {
  const { runtime, room, waitFor } = setup(t)
  const asked = runtime.ask({ botIdOrName: room.id, text: '@Moby @Lumi 比较方案', replyOrder: 'in-order' })
  let calls = await waitFor(1)
  calls[0]!.reply('plan one')
  calls = await waitFor(2)
  assert.ok(calls[1]!.input.includes('plan one'))
  calls[1]!.reply('done')
  assert.equal((await asked).replies.length, 2)
})

test('one failure keeps the other reply, is reported, and retries without the sibling reply', async t => {
  const { runtime, store, room, waitFor, saved } = setup(t)
  const asked = runtime.ask({ botIdOrName: room.id, text: '@Moby @Lumi 比较方案' })
  let calls = await waitFor(2)
  calls.find(call => call.name === 'Moby')!.fail('HTTP 503')
  while (!saved().length) await new Promise(resolve => setTimeout(resolve, 5))
  calls.find(call => call.name === 'Lumi')!.reply('fine')
  await asked
  assert.deepEqual(saved().map(message => [message.senderName, message.status]), [['Moby', 'error'], ['Lumi', 'done']])
  assert.equal(store.listFailures().length, 1, 'the failure counts even though another reply came last')

  const failed = saved()[0]!
  const retry = runtime.ask({ botIdOrName: room.id, text: '', resumeFromMessageId: failed.id })
  calls = await waitFor(3)
  assert.ok(!calls[2]!.input.includes('Lumi partial fine'), 'the retry stays independent')
  calls[2]!.reply('recovered')
  const { replies } = await retry
  assert.deepEqual(replies[0]!.together, failed.together)
  assert.deepEqual(inAddressedOrder(saved()).map(message => [message.senderName, message.status]), [['Moby', 'done'], ['Lumi', 'done']])
  assert.equal(store.listFailures().length, 0)
})

test('retry rejects a former room member without replacing the original failure', async t => {
  const { runtime, store, room, ids, waitFor, saved, calls } = setup(t)
  const asked = runtime.ask({ botIdOrName: room.id, text: '@Moby @Lumi 比较方案' })
  await waitFor(2)
  calls.find(call => call.name === 'Lumi')!.reply('kept')
  calls.find(call => call.name === 'Moby')!.fail('HTTP 503')
  await asked
  const before = saved()
  const failed = before.find(reply => reply.status === 'error')!
  assert.equal(failed.senderId, ids.Moby)
  store.saveBot({ ...room, memberIds: room.memberIds.filter(id => id !== failed.senderId) })
  assert.ok(store.getBot(ids.Moby!))

  await assert.rejects(runtime.ask({
    botIdOrName: room.id, text: '', resumeFromMessageId: failed.id, signal: AbortSignal.timeout(2000),
  }), { code: 'CETE_NOT_FOUND' })
  assert.equal(calls.length, 2)
  assert.deepEqual(saved(), before)
})

test('stopping ends every live reply and keeps what each had written', async t => {
  const { runtime, room, waitFor, saved } = setup(t)
  let runId = ''
  const asked = runtime.ask({
    botIdOrName: room.id, text: '@Moby @Lumi 写方案，然后 @Orca 汇总',
    onEvent: event => { if (event.type === 'run-start') runId = event.runId },
  })
  await waitFor(2)
  runtime.cancelRun(runId)
  await assert.rejects(asked, { code: 'CETE_ABORTED' })
  await waitFor(2)
  assert.deepEqual(saved().map(message => [message.senderName, message.status, message.text]).sort(),
    [['Lumi', 'aborted', 'Lumi partial'], ['Moby', 'aborted', 'Moby partial']])
})

test('one long conversation is summarized once for members who answer together', async t => {
  const { runtime, store, room, waitFor } = setup(t)
  for (let i = 0; i < 60; i++) store.appendMessage(room.id, { role: 'user', text: `old ${i}`, status: 'done' })
  let compactions = 0
  const maintenance = (runtime as unknown as { maintenance: { compactHistory: () => Promise<void> } }).maintenance
  maintenance.compactHistory = async () => {
    compactions++
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  const asked = runtime.ask({ botIdOrName: room.id, text: '@Moby @Lumi 比较方案' })
  for (const call of await waitFor(2)) call.reply('ok')
  await asked
  assert.equal(compactions, 1)
})

test('the outbox accepts a reply order and rejects reusing an ID with another one', async t => {
  const { runtime, room, waitFor } = setup(t)
  const route = createCeteFetchRoutes(runtime).find(item => item.path === '/api/cete/outbox')!
  const submit = (replyOrder: string) => route.fetch(new Request(`http://localhost/api/cete/outbox?botId=${room.id}`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'submit', id: 'message-0001', text: '@Moby @Lumi 比较方案', replyOrder }),
  }))
  assert.equal((await submit('in-order')).status, 200)
  const calls = await waitFor(1)
  assert.equal((await submit('together')).status, 409)
  calls[0]!.reply('one')
  ;(await waitFor(2))[1]!.reply('two')
  while (runtime.outbox.snapshot(room.id).active) await new Promise(resolve => setTimeout(resolve, 5))
})

test('reconnecting replays the unfinished reply after another member is done', () => {
  const event = (type: string, botId: string, extra = {}) => ({ type, runId: 'r', botId, ...extra }) as unknown as CeteStreamEvent
  const events = [
    event('run-start', 'room'),
    { type: 'queue-update', runId: 'r', currentBotId: 'a', activeBotIds: ['a', 'b'], queuedBotIds: [], turnIndex: 2, maxTurns: 8 } as CeteStreamEvent,
    event('bot-start', 'a'), event('bot-start', 'b'), event('text-delta', 'b', { delta: 'hi' }), event('text-delta', 'a', { delta: 'yo' }),
  ]
  const left = unfinishedEvents(events, 'a')
  assert.deepEqual(left.map(item => [item.type, 'botId' in item ? item.botId : '']),
    [['run-start', 'room'], ['queue-update', ''], ['bot-start', 'b'], ['text-delta', 'b']])
  assert.deepEqual(unfinishedEvents([...left, event('bot-done', 'a')], 'b').map(item => item.type), ['run-start'])
})

test('members shown together keep other messages in place', () => {
  const message = (id: string, index?: number) => ({ id, ...(index === undefined ? {} : { together: { id: 'g', index } }) }) as MessageRecord
  const order = inAddressedOrder([message('user'), message('c', 2), message('notice'), message('a', 0), message('b', 1), message('next')])
  assert.deepEqual(order.map(item => item.id), ['user', 'a', 'notice', 'b', 'c', 'next'])
})
