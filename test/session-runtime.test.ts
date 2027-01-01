import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { CeteRuntime, CeteStore, createCeteFetchRoutes, registerCeteTools } from '../packages/core/src/host.ts'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

function fixture(t: TestContext) {
  const store = new CeteStore(testTempDir(t, 'cete-runtime-session-'), { seedDefaults: false })
  const seen: string[] = []
  const services = {
    llm: {
      listProviders: () => [{ id: 'mock', name: 'Mock' }],
      listModels: async () => [{ provider: 'mock', id: 'm1', name: 'M1', inputModalities: ['text'] }],
      async *stream(req: { system?: string; messages: unknown[] }) {
        seen.push(JSON.stringify([req.system, req.messages]))
        yield { type: 'text-delta', index: 0, text: 'checked' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
    agentDefaultModel: { currentSelection: () => ({ provider: 'mock', model: 'm1' }) },
  }
  const runtime = trackDisposable(t, new CeteRuntime({
    get: (key: keyof typeof services) => services[key],
    effect() {},
  } as never, store, { memoryWritePolicy: 'manual' }))
  const routes = createCeteFetchRoutes(runtime)
  const request = (path: string, body?: object) => {
    const route = routes.find(r => r.path === '/api/cete/' + path.split('?')[0])
    assert.ok(route)
    return route.fetch(new Request('http://localhost/api/cete/' + path,
      body ? { method: 'POST', body: JSON.stringify(body) } : {}))
  }
  const bot = store.saveBot({ name: 'Reviewer', mode: 'chat', roleMemory: { enabled: true, content: 'ROLE-MARKER' } })
  const room = store.saveBot({ name: 'Team', kind: 'room', memberIds: [bot.id], channelMemory: 'ROOM-MARKER' })
  return { bot, room, runtime, store, seen, request }
}

async function eventually(ready: () => boolean) {
  const deadline = Date.now() + 20_000
  while (!ready() && Date.now() < deadline) await delay(20)
  assert.ok(ready())
}

for (const kind of ['bot', 'room'] as const) {
  test(`${kind} sessions isolate the actual model prompt, streaming events and route mutations`, async t => {
    const f = fixture(t)
    const { request, store, seen, runtime } = f
    const botId = f[kind].id
    const create = async (mode: 'standard' | 'clean') => {
      const response = await request('sessions', { botId, action: 'create', title: 'Same', contextMode: mode })
      assert.equal(response.status, 200)
      return (await response.json()).session.id as string
    }
    const a = await create('standard')
    const b = await create('clean')
    const ref = { targetId: botId, sessionId: b }
    const params = '?botId=' + botId + '&sessionId=' + b
    assert.equal((await (await request('sessions?botId=' + botId)).json()).sessions.length, 3)
    runtime.memory.create({ scope: kind, scopeId: botId, type: 'constraint', content: 'LONG-TERM-MARKER', pinned: true })
    store.appendMessage(botId, { role: 'user', text: 'LEGACY-ONLY', status: 'done' })
    const first = await request('send', { botId, sessionId: a, text: '@Reviewer FIRST-ONLY', stream: false })
    assert.equal(first.status, 200)
    assert.match(seen[0]!, /FIRST-ONLY/)
    assert.match(seen[0]!, /LONG-TERM-MARKER/)
    assert.match(seen[0]!, /ROLE-MARKER/)
    if (kind === 'room') assert.match(seen[0]!, /ROOM-MARKER/)
    assert.doesNotMatch(seen[0]!, /LEGACY-ONLY/)
    const response = await request('send', { botId, sessionId: b, text: '@Reviewer CLEAN-ONLY' })
    assert.equal(response.status, 200)
    const events = (await response.text()).trim().split('\n\n').map(line => JSON.parse(line.slice(6)))
    assert.equal(events[0].type, 'run-start')
    assert.equal(events.at(-1).type, 'run-done')
    assert.ok(events.every((ev, i) => ev.sessionId === b && ev.targetId === botId && ev.eventSeq === i + 1))
    const last = await request('send', { botId, sessionId: b, text: '@Reviewer FOLLOW-UP', stream: false })
    assert.equal(last.status, 200)
    assert.match(seen.at(-1)!, /CLEAN-ONLY/)
    for (const prompt of seen.slice(1)) assert.doesNotMatch(prompt, /FIRST-ONLY|LEGACY-ONLY|ROLE-MARKER|ROOM-MARKER|LONG-TERM-MARKER/)
    const page = await (await request('messages' + params)).json()
    assert.equal(page.messages.length, 4)
    const hits = await (await request('history-search' + params + '&q=CLEAN-ONLY')).json()
    assert.equal(hits.hits[0].sessionId, b)
    assert.equal((await request('messages-delete', { botId, sessionId: b, messageId: page.messages[3].id })).status, 200)
    assert.equal(store.getMessageCount(ref), 3)
    assert.equal((await request('sessions', { botId, action: 'archive', sessionId: b })).status, 200)
    assert.equal((await request('send', { botId, sessionId: b, text: 'blocked' })).status, 409)
    assert.equal((await request('sessions', { botId, action: 'restore', sessionId: b })).status, 200)
    assert.equal((await request('messages-clear', { botId, sessionId: b })).status, 200)
    assert.equal(store.getMessageCount(ref), 0)
    assert.equal(store.getMessageCount({ targetId: botId, sessionId: a }), 2)
    assert.equal(store.getMessageCount(botId), 1)
  })
}

test('Team activity links room replies and consultations to their visible source session', async t => {
  const { bot, room, store, request } = fixture(t)
  const sessionId = store.createSession(room.id, { title: 'Release' }).id
  const direct = store.createSession(bot.id, { title: 'Private' }).id
  const source = { targetId: room.id, sessionId }
  const reply = { role: 'bot', senderId: bot.id, senderName: bot.name, status: 'done' } as const
  store.appendMessage(room.id, { ...reply, text: 'Original', timestampMs: 100 })
  store.appendMessage(source, { ...reply, text: 'Named', timestampMs: 200 })
  store.appendMessage({ targetId: bot.id, sessionId: direct }, { ...reply, text: 'Private', timestampMs: 300 })
  store.appendMessage(source, {
    role: 'bot', senderId: 'peer', status: 'done', text: 'Peer', timestampMs: 500,
    steps: [{ callId: 'one', name: 'cete_dm', dmTargetId: bot.id, argsPreview: '{}',
      resultPreview: 'Consulted', startedAtMs: 400, status: 'done' }],
  })
  const activity = async () => (await request('bot-team-activity?botId=' + bot.id)).json()
  const result = await activity()
  assert.equal(result.total, 3)
  assert.deepEqual(result.items.map((item: { text: string }) => item.text), ['Consulted', 'Named', 'Original'])
  assert.equal(result.items[0].viaDm, true)
  for (const item of result.items.slice(0, 2)) {
    assert.equal(item.roomId, room.id)
    assert.equal(item.sessionId, sessionId)
  }
  assert.ok(!Object.hasOwn(result.items[2], 'sessionId'))
  store.archiveSession(room.id, sessionId)
  assert.equal((await activity()).total, 1)
  store.restoreSession(room.id, sessionId)
  assert.equal((await activity()).total, 3)
})

test('Queued messages retain session ownership across busy retries and duplicate submissions', async t => {
  const { bot, runtime, store, request } = fixture(t)
  const targetId = bot.id
  const sessionId = store.createSession(targetId, { title: 'Buffered' }).id
  const release = store.claimConversation(targetId)
  const item = { id: 'queue-session-1', action: 'submit', text: 'private', sessionId }
  const url = 'outbox?botId=' + targetId
  try {
    assert.equal((await request(url, item)).status, 200)
    assert.equal((await request(url, item)).status, 200)
    assert.equal((await request(url, { ...item, sessionId: undefined })).status, 409)
    assert.deepEqual(runtime.outbox.snapshot(targetId).queued, [])
    assert.equal(runtime.outbox.snapshot(targetId).active, undefined)
    assert.equal((await request(url, { action: 'remove', id: item.id })).status, 404)
    assert.equal((await request('send', { botId: targetId, sessionId, text: 'busy' })).status, 409)
  } finally {
    release()
  }
  await eventually(() => store.getMessageCount({ targetId, sessionId }) === 2)
  assert.equal(store.getMessageCount(targetId), 0)
})

test('An asynchronous worker, its task dependencies and inbox notice stay in the originating clean session', async t => {
  const { bot, room, runtime, store, seen, request } = fixture(t)
  const targetId = room.id
  const sessionId = store.createSession(targetId, { title: 'New', contextMode: 'clean' }).id
  const other = store.createSession(targetId, { title: 'Other' }).id
  const task = runtime.dispatchAsyncTask({
    ownerIdOrName: bot.id, conversationId: targetId, sessionId, objective: 'Work independently.',
  })
  assert.equal(task.sessionId, sessionId)
  await eventually(() => store.getMessageCount({ targetId, sessionId }) > 0)
  const posted = store.getMessages({ targetId, sessionId })
  assert.match(posted[0]!.text, /checked/)
  assert.equal(store.getMessageCount(targetId), 0)
  assert.equal(store.getMessageCount({ targetId, sessionId: other }), 0)
  assert.equal(runtime.tasks.inbox.list().find(i => i.taskId === task.id)?.sessionId, sessionId)
  assert.ok(seen.length > 0)
  for (const prompt of seen) assert.doesNotMatch(prompt, /ROLE-MARKER|ROOM-MARKER/)
  const list = 'tasks?conversationId=' + targetId + '&sessionId='
  assert.equal((await (await request(list + sessionId)).json()).tasks[0].sessionId, sessionId)
  assert.equal((await (await request(list + other)).json()).tasks.length, 0)
  assert.throws(() => runtime.dispatchAsyncTask({
    ownerIdOrName: bot.id, conversationId: targetId, sessionId: other, objective: 'No cross-session dependencies.',
    dependsOnTaskIds: [task.id],
  }), { code: 'CETE_INVALID_ARGS' })
})

test('A scheduled prompt uses its stored working session after reloading', async t => {
  const { bot, store, request } = fixture(t)
  const sessionId = store.createSession(bot.id, { title: 'Routine' }).id
  const saved = await request('schedules', { action: 'save', task: {
    name: 'Sample', botId: bot.id, sessionId, prompt: 'Daily review', intervalMinutes: 5, enabled: false,
  } })
  const schedule = (await saved.json()).tasks[0]
  assert.equal(schedule.sessionId, sessionId)
  assert.equal((await request('schedules', { action: 'run', id: schedule.id })).status, 200)
  await eventually(() => store.getMessageCount({ targetId: bot.id, sessionId }) === 2)
  assert.equal(store.getMessageCount(bot.id), 0)
  assert.equal((await (await request('schedules')).json()).runs[0].sessionId, sessionId)
})

test('Branch takes a bounded public transcript without replaying work, copying private data or sharing state', async t => {
  const { request, store, bot, room, seen } = fixture(t)
  const targetId = bot.id
  const sessionId = store.createSession(bot.id, { title: 'Source', contextMode: 'clean' }).id
  const source = { targetId, sessionId }
  const append = (role: 'user' | 'bot', text: string, extras: object = {}) =>
    store.appendMessage(source, { role, text, status: 'done', ...extras })
  const first = append('user', 'Question', { explicitSkillIds: ['hidden-skill'], attachments: [{ id: 'hidden-file' }] })
  append('bot', 'Reply', { senderId: bot.id, senderName: bot.name, reasoning: 'hidden', steps: [{ text: 'hidden' }] })
  append('user', 'hidden request', { dmFromBotId: 'agent' })
  const privateReply = append('bot', 'hidden answer')
  append('user', 'Next')
  append('bot', 'hidden review', { reviewTaskId: 'hidden-review' })
  append('bot', 'hidden abort', { status: 'aborted' })
  append('bot', 'hidden decision', { sharedDecisionRefs: [{ id: 's', updatedAtMs: 1 }] })
  const last = append('bot', 'Final')
  append('user', 'Later')
  const body = {
    action: 'branch', botId: targetId, sessionId, title: 'Branch',
    messageId: last.id, clientRequestId: 'branch-1',
  }
  const branch = (change: object = {}) => request('sessions', { ...body, ...change })
  assert.equal((await branch({ botId: room.id })).status, 404)
  assert.equal((await branch({ messageId: privateReply.id })).status, 400)
  assert.equal((await branch({ messageId: 'absent' })).status, 404)
  assert.equal((await branch({ contextMode: 'standard' })).status, 400)
  assert.equal(store.listSessions(targetId).length, 2)
  const result = await branch()
  assert.equal(result.status, 200)
  const { session } = await result.json()
  assert.equal(session.parentSessionId, sessionId)
  assert.equal(session.parentMessageId, last.id)
  assert.equal(session.contextMode, 'clean')
  const destination = { targetId, sessionId: session.id }
  const copy = store.readAllMessages(destination)
  assert.deepEqual(copy.map(m => m.text), ['Question', 'Reply', 'Next', 'Final'])
  assert.deepEqual(copy.map(m => m.seq), [1, 2, 3, 4])
  assert.equal(copy[1]!.senderId, bot.id)
  assert.notEqual(copy[0]!.id, first.id)
  assert.doesNotMatch(JSON.stringify(copy), /hidden/)
  store.appendMessage(destination, { role: 'user', text: 'new', status: 'done' })
  assert.equal((await (await branch()).json()).session.id, session.id)
  assert.equal((await branch({ messageId: first.id })).status, 400)
  assert.equal(store.getMessageCount(destination), 5)
  assert.equal(store.getMessageCount(source), 10)
  assert.equal(seen.length, 0)
  await request('send', { botId: targetId, sessionId: session.id, text: 'Continue', stream: false })
  assert.match(seen[0]!, /Final/)
  assert.doesNotMatch(seen[0]!, /hidden|Later|ROLE-MARKER/)
})

test('Agent history is bound to the work session and clean turns expose no memory tools', async t => {
  const { bot, store } = fixture(t)
  const skill = store.saveSkill({ name: 'Style', description: 'Writing', instructions: 'Be concise.' })
  store.saveBot({ ...bot, mode: 'agent', skillBindings: [{ skillId: skill.id, mode: 'manual' }] })
  const a = store.createSession(bot.id, { title: 'Ordinary' }).id
  const b = store.createSession(bot.id, { title: 'Isolated', contextMode: 'clean' }).id
  store.appendMessage({ targetId: bot.id, sessionId: a }, { role: 'user', text: 'elsewhere', status: 'done' })
  store.appendMessage(bot.id, { role: 'user', text: 'old', status: 'done' })
  const registered = new Set<string>()
  const tools = new Map<string, { execute(args: unknown, exec: unknown): Promise<{ messages: { text: string }[] }> }>()
  const agentCreated = Promise.withResolvers<string>()
  const unblock = Promise.withResolvers<void>()
  const runtime = trackDisposable(t, new CeteRuntime({
    get(key: string) {
      if (key === 'llm') return {
        listProviders: () => [{ id: 'mock' }],
        listModels: async () => [{ provider: 'mock', id: 'm1', inputModalities: ['text'] }],
      }
      if (key === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'mock', model: 'm1' }) }
      if (key === 'agents') return {
        async create(options: { sessionId: string; setup(ctx: unknown): Promise<void> }) {
          await options.setup({ on() {}, get: (name: string) => name === 'tools' ? {
            getAll: () => [], register(tool: { name: string }) { registered.add(tool.name); return () => {} },
          } : undefined })
          agentCreated.resolve(options.sessionId)
          return {
            agent: { ctx: {}, followup() {}, cancel: unblock.resolve, whenIdle: () => unblock.promise },
            dispose() {},
          }
        },
      }
    },
  } as never, store))
  registerCeteTools({ tools: { register(tool: { name: string; execute: never }) { tools.set(tool.name, tool) } } } as never, runtime)
  const work = runtime.ask({ botIdOrName: bot.id, sessionId: b, text: 'active' })
  try {
    const id = await Promise.race([agentCreated.promise, work.then(() => { throw new Error('Agent did not start') })])
    const read = (sessionId?: string) => tools.get('cete_history')!.execute(
      { bot: bot.id, ...(sessionId ? { sessionId } : {}) }, { agent: { id } })
    assert.deepEqual((await read()).messages.map(m => m.text), ['active'])
    await assert.rejects(read(a), { code: 'CETE_INVALID_ARGS' })
    await assert.rejects(read(store.getSession(bot.id).id), { code: 'CETE_INVALID_ARGS' })
    assert.ok(registered.has('cete_skill_read'))
    assert.equal([...registered].some(n => n.startsWith('cete_memory_')), false)
    unblock.resolve()
    await work
    await assert.rejects(read(), { code: 'CETE_INVALID_ARGS' })
  } finally {
    unblock.resolve()
    await work
  }
})

test('A running legacy room permits a read-only snapshot but keeps the original run exclusive', t => {
  const { room, store } = fixture(t)
  const msg = store.appendMessage(room.id, { role: 'user', text: 'public snapshot', status: 'done' })
  const claim = store.claimRun(room.id)
  try {
    const sid = store.getSession(room.id).id
    const snapshot = store.branchSession(room.id, sid, msg.id, { permission: 'read-only' })
    assert.equal(snapshot.permission, 'read-only')
    assert.equal(store.getMessages({ targetId: room.id, sessionId: snapshot.id })[0]?.text, msg.text)
    assert.throws(() => store.claimRun(room.id), /already active/)
    assert.throws(() => store.branchSession(room.id, sid, msg.id, {}), /already active/)
    assert.throws(() => store.clearMessages(room.id), /already active/)
  } finally { claim.release() }
})
