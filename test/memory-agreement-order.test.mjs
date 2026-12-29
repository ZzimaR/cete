import assert from 'node:assert/strict'
import test from 'node:test'
import { CeteRuntime, CeteStore } from '../packages/dsh-plugin/lib/index.js'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

function setup(t, group = false) {
  const store = new CeteStore(testTempDir(t, 'cete-order-'), { seedDefaults: false })
  const runtime = trackDisposable(t, new CeteRuntime({ get: () => undefined }, store, { semanticRecall: false }))
  const speaker = store.saveBot({ kind: 'bot', name: 'Editor', mode: 'chat' })
  const room = group ? store.saveBot({ kind: 'room', name: 'Studio', memberIds: [speaker.id] }) : undefined
  const { id, kind } = room ?? speaker
  const say = (text, extra) => store.appendMessage(id, { role: 'user', status: 'done', text, ...extra })
  const save = (msg, extra) => runtime.memory.create({
    scope: kind, scopeId: id, sourceConversationId: id, sourceMessageId: msg.id,
    type: 'decision', content: msg.text, dmOnly: !room, pinned: true, ...extra,
  })
  const build = (extra = {}) => runtime.maintenance.buildContext({
    speaker, room, baseSystemPrompt: '', userText: '请整理出图要求', allSkills: [], memoryService: runtime.memory, ...extra,
  }, new AbortController().signal)
  return { store, runtime, say, save, build, id }
}

for (const group of [false, true]) {
  test(`Returning to the first decision preserves both events but not copies (${group ? 'room' : 'DM'})`, async t => {
    const { say, save, build } = setup(t, group)
    const a = say('Use matte paper.')
    const b = say('Use glossy paper.')
    const c = say('Use matte paper.')
    for (const msg of [c, a, b, a]) save(msg, { pinned: false })
    const { systemPrompt, trace } = await build({ userText: 'Which paper did we first choose?' })
    assert.equal(trace.loadedMemories.length, 3)
    assert.match(systemPrompt, /\[quoted\] Use matte paper\.[\s\S]*Use glossy paper\.[\s\S]*Use matte paper\./)
  })

  test(`Verbatim agreements follow the local conversation, not pin or insertion order (${group ? 'room' : 'DM'})`, async t => {
    const { say, save, build, runtime } = setup(t, group)
    const first = say('出图默认用横版。')
    say('unselected private text')
    const second = say('出图默认用竖版。')
    const newer = save(second)
    const older = save(first)
    const { systemPrompt, trace } = await build()
    assert.match(systemPrompt, /earliest to latest[\s\S]*\[quoted\].*横版[\s\S]*\[quoted\].*竖版/)
    assert.doesNotMatch(systemPrompt, /unselected private text|msg-/)
    assert.deepEqual(new Set(trace.loadedMemories.map(m => m.id)), new Set([older.id, newer.id]))
    runtime.memory.update(older.id, { content: '出图现在用方形。' })
    const edited = await build()
    assert.doesNotMatch(edited.systemPrompt, /横版/)
    assert.match(edited.systemPrompt, /\[summarized\].*方形/)
  })
}

test('Do not attribute a teammate, failed turn, paraphrase or foreign link to the user', async t => {
  const { say, save, build } = setup(t)
  save(say('出图用横版。'))
  save(say('出图用宽幅。', { role: 'bot' }))
  save(say('出图用圆形。', { dmFromBotId: 'peer' }))
  save(say('出图用小图。', { status: 'aborted' }))
  save(say('出图用白底。'), { sourceConversationId: 'other' })
  save(say('additional private text 出图用方形。'), { content: '出图用方形。' })
  const { systemPrompt, trace } = await build()
  assert.equal(trace.loadedMemories.length, 6)
  const [unlinked, ordered] = systemPrompt.split('The items below follow')
  assert.match(unlinked, /宽幅/)
  assert.doesNotMatch(ordered, /白底|圆形|宽幅|小图/)
  assert.match(ordered, /\[summarized\].*方形/)
  assert.doesNotMatch(systemPrompt, /additional private text/)
})

test('No history read for a lone agreement or an unrelated conversation', async t => {
  const { store, say, save, build } = setup(t)
  const a = say('出图用蓝色。')
  const b = say('出图用黑色。')
  save(a)
  const read = t.mock.method(store, 'readAllMessages')
  assert.doesNotMatch((await build()).systemPrompt, /from earliest to latest/)
  save(b)
  await build({ conversationId: 'unrelated' })
  assert.equal(read.mock.callCount(), 0)
  read.mock.mockImplementation(() => [])
  assert.doesNotMatch((await build()).systemPrompt, /from earliest to latest/)
  assert.equal(read.mock.callCount(), 1)
})
