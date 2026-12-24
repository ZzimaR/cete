// Stream a separate, increasing prefix per persona. Never index exam answers.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

const [file, oldHost, newHost, output] = process.argv.slice(2)
const panels = JSON.parse(readFileSync(file))
const results = new Map()
const now = Date.now
Date.now = () => 1800000000000
const dir = mkdtempSync(join(tmpdir(), 'cete-chinese-'))
try {
  for (const [arm, bundle] of [
    ['old', oldHost],
    ['beta', newHost],
  ]) {
    console.log(arm, createHash('sha256').update(readFileSync(bundle)).digest('hex'))
    const api = await import(pathToFileURL(bundle))
    for (const [index, { history, questions }] of panels.entries()) {
      const memory = new api.CeteMemoryService(join(dir, arm + index))
      try {
        const db = memory.database()
        db.exec('PRAGMA synchronous=OFF')
        const add = db.prepare(
          "INSERT INTO memories(id,scope,scope_id,content,created_at_ms,updated_at_ms) VALUES(?, 'bot', 'reader', ?, ?, ?)",
        )
        const fts = db.prepare("INSERT INTO memories_fts(id,content,tags) VALUES(?, ?, '')")
        let i = 0
        for (const { id, cutoff, question, extra } of questions) {
          assert.ok(i <= cutoff && cutoff <= history.length)
          db.exec('BEGIN')
          while (i < cutoff) {
            const text = history[i++]
            const t = Date.now() - history.length + i
            add.run(String(i), text, t, t)
            fts.run(String(i), text)
          }
          db.exec('COMMIT')
          const tail = extra?.[arm] ?? []
          if (tail.length) {
            db.exec('SAVEPOINT probe')
            tail.forEach((text, j) => {
              const n = cutoff + j + 1
              const t = Date.now() - history.length + n
              add.run(String(n), text, t, t)
              fts.run(String(n), text)
            })
          }
          const rank = api
            .recallMemories(memory, {
              botId: 'reader',
              queryText: question,
              maxRegular: 8,
              tokenBudget: 100000,
            })
            .memories.map((r) => Number(r.id))
          assert.ok(rank.length <= 8 && rank.every((n) => n > 0 && n <= cutoff + tail.length))
          if (tail.length) db.exec('ROLLBACK TO probe; RELEASE probe')
          if (!results.has(id)) results.set(id, { id })
          const row = results.get(id)
          assert.equal(row[arm], undefined)
          row[arm] = rank
        }
      } finally {
        memory.dispose()
      }
    }
  }
  writeFileSync(output, Array.from(results.values(), (r) => JSON.stringify(r) + '\n').join(''), {
    flag: 'wx',
  })
  console.log('questions', results.size)
} finally {
  Date.now = now
  rmSync(dir, { recursive: true, force: true })
}
