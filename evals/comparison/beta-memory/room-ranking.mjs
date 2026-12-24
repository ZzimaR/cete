// Offline stress test for the difference between filtering and ranking isolation.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const { CeteMemoryService, recallMemories } = await import(pathToFileURL(process.argv[2]))
const now = Date.now
const root = mkdtempSync(join(tmpdir(), 'cete-room-ranking-'))
const service = new CeteMemoryService(root)
try {
  let clock = 1800000000000
  Date.now = () => clock
  const add = (scopeId, topic, count) => {
    for (let i = 0; i < count; i++) {
      clock++
      service.create({ scope: 'room', scopeId, content: topic + ' memo ' + (1000 + i) })
    }
  }
  const read = () => {
    // Compare identical visible records at the same instant, including their timestamps.
    const saved = clock
    clock = 1800000010000
    try {
      const { memories } = recallMemories(service, {
        roomId: 'reports',
        botId: 'reader',
        queryText: 'shipping banking',
        maxRegular: 8,
      })
      assert.equal(memories.length, 8)
      assert.ok(memories.every((x) => x.scope === 'room' && x.scopeId === 'reports'))
      return memories.map((x) => x.id)
    } finally {
      clock = saved
    }
  }
  for (const topic of ['banking', 'shipping']) add('reports', topic, 132)
  const baseline = read()
  for (const topic of ['shipping', 'banking']) {
    add('second', topic, 300)
    const next = read()
    console.log(topic, 'original IDs retained', next.filter((id) => baseline.includes(id)).length)
    service.archiveByScope('room', 'second')
    assert.deepEqual(read(), baseline)
  }
} finally {
  Date.now = now
  service.dispose()
  rmSync(root, { recursive: true, force: true })
}
