import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CeteStore } from '../packages/dsh-plugin/lib/index.js'
import { testTempDir } from './fixtures/cleanup.ts'

for (const desktop of [false, true]) {
  test('Only the butler starts on a new ' + (desktop ? 'desktop' : 'DSH') + ' profile and activation is idempotent', t => {
    const data = testTempDir(t, 'cete-start-')
    const store = new CeteStore(data, { desktop })
    assert.deepEqual(store.listBots().map(b => b.id), ['bot-assistant'])
    assert.throws(() => store.openStarter('../bots'), { code: 'CETE_INVALID_ARGS' })
    const writer = store.openStarter('bot-scribe')
    assert.equal(store.listBots().length, 2)
    store.saveBot({ ...writer, name: 'My editor', systemPrompt: 'Preserve this prompt' })
    const team = store.openStarter('room-acceptance')
    assert.deepEqual(team.memberIds, [writer.id, 'bot-architect'])
    assert.equal(store.listBots().length, 4)
    assert.equal(store.getBot('bot-researcher'), undefined)
    const peer = new CeteStore(data, { desktop })
    assert.deepEqual(peer.openStarter('room-acceptance'), team)
    assert.equal(peer.openStarter('bot-scribe').systemPrompt, 'Preserve this prompt')
    assert.equal(store.listBots().length, 4)
    const orca = store.openStarter('bot-researcher')
    assert.ok(orca.systemPrompt.includes(desktop ? 'Cete Desktop' : 'DeepSeek Harness'))
    assert.equal(store.openStarter('room-board').memberIds[0], orca.id)
    assert.equal(store.listBots().length, 6)
    assert.equal(store.getBot('room-discussion'), undefined)
  })
}

test('Existing teams, customized settings and history survive a restart without seeding extra roles', t => {
  const data = testTempDir(t, 'cete-legacy-')
  const store = new CeteStore(data)
  const room = store.openStarter('room-council')
  store.saveBot({ ...room, name: 'My group', memberIds: room.memberIds.slice(0, 2) })
  store.appendMessage(room.id, { role: 'user', text: 'keep this', status: 'done' })
  const roster = () => readFileSync(join(data, 'bots.json'), 'utf8')
  const before = roster()
  const reopened = new CeteStore(data, { desktop: true })
  assert.equal(reopened.openStarter('room-council').name, 'My group')
  assert.equal(reopened.getMessages(room.id)[0].text, 'keep this')
  assert.equal(roster(), before)
})

test('roles created on the host are written in the interface language', t => {
  const dir = testTempDir(t, 'cete-starters-')
  let language = 'en'
  const store = new CeteStore(dir, { desktop: true, language: () => language })
  const han = /\p{Script=Han}/u
  assert.doesNotMatch(store.requireBot('bot-assistant').systemPrompt, han)
  const orca = store.openStarter('bot-researcher')
  assert.doesNotMatch(orca.systemPrompt, han)
  assert.match(orca.systemPrompt, /Cete Desktop/)
  language = 'zh'
  assert.match(store.openStarter('bot-scribe').systemPrompt, han)
  // Switching language never rewrites a role the user already has.
  assert.equal(store.openStarter('bot-researcher').systemPrompt, orca.systemPrompt)
})
