// Offline crossover check. Uses two release bundles and a new, synthetic data directory.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'

const [legacy, beta] = await Promise.all(process.argv.slice(2, 4).map((f) => import(pathToFileURL(f))))
const dir = mkdtempSync(join(tmpdir(), 'cete-upgrade-'))
const active = new Set()
function open(api) {
  const store = new api.CeteStore(dir, { seedDefaults: false })
  const memory = new api.CeteMemoryService(dir)
  active.add(memory)
  return { store, memory }
}
function close(memory) {
  memory.dispose()
  active.delete(memory)
}

try {
  const first = open(legacy)
  const bots = ['Worker', 'Reviewer'].map((name) => first.store.saveBot({ name, kind: 'bot', mode: 'agent' }))
  const rooms = [true, false].map((useRoleMemory, i) =>
    first.store.saveBot({
      name: 'Project ' + i,
      kind: 'room',
      memberIds: bots.map((b) => b.id),
      useRoleMemory,
      roomMode: i ? 'relay' : 'coordinator',
    }),
  )
  const create = (content, scope, owner, dmOnly = false) =>
    first.memory.create({
      scope,
      scopeId: owner?.id,
      content,
      pinned: true,
      type: 'decision',
      dmOnly,
    })
  const rows = [
    create('globalA', 'user'),
    create('roleA', 'bot', bots[0]),
    create('privateA', 'bot', bots[0], true),
    create('privateB', 'bot', bots[1], true),
    create('projectA', 'room', rooms[0]),
    create('projectB', 'room', rooms[1]),
    create('withdrawn', 'room', rooms[1]),
  ]
  first.memory.archive(rows[6].id)
  close(first.memory)
  const matrix = [
    [0, null, ['globalA', 'roleA', 'privateA']],
    [1, null, ['globalA', 'privateB']],
    [0, 0, ['globalA', 'roleA', 'projectA']],
    [1, 0, ['globalA', 'projectA']],
    [0, 1, ['globalA', 'projectB']],
    [1, 1, ['globalA', 'projectB']],
  ]
  for (let pass = 0; pass < 3; pass++) {
    const { store, memory } = open(beta)
    assert.deepEqual(
      store
        .listBots()
        .map((b) => b.id)
        .sort(),
      [...bots, ...rooms].map((b) => b.id).sort(),
    )
    for (const r of rooms) {
      const current = store.getBot(r.id)
      for (const field of ['memberIds', 'useRoleMemory', 'roomMode'])
        assert.deepEqual(current[field], r[field])
    }
    for (const row of rows) {
      const found = memory.require(row.id)
      for (const field of ['content', 'scope', 'scopeId', 'pinned', 'dmOnly'])
        assert.equal(found[field], row[field])
    }
    for (const [b, r, expected] of matrix) {
      const speaker = store.getBot(bots[b].id)
      const room = r === null ? undefined : store.getBot(rooms[r].id)
      const ctx = beta.buildTurnContext({
        speaker,
        room,
        userText: 'status',
        baseSystemPrompt: '',
        allSkills: [],
        memoryService: memory,
      })
      const visible = [...rows.map((row) => row.content), 'published'].filter((tag) =>
        JSON.stringify(ctx).includes(tag),
      )
      assert.deepEqual(
        visible.sort(),
        [...expected, ...(pass === 1 && r === 0 ? ['published'] : [])].sort(),
        'Unexpected audience visibility for ' + [pass, b, r],
      )
    }
    if (pass === 0) memory.publish(rows[2], rooms[0].id, 'published', true)
    if (pass === 1)
      memory.archive(
        memory.list({ scope: 'room', scopeId: rooms[0].id }).find((r) => r.content === 'published').id,
      )
    close(memory)
  }
  console.log('PASS: 2 bots, 2 rooms, 7 existing memories, 3 opens x 6 audiences')
} finally {
  for (const memory of active) close(memory)
  rmSync(dir, { recursive: true, force: true })
}
