// Retrieval experiment only. The answer and turn annotations are never passed into a ranker.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, appendFileSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
const [panel, file, oldHost, newHost, out] = process.argv.slice(2)
const sha = (s) => createHash('sha256').update(s).digest('hex')
const source = readFileSync(file)
assert.equal(
  sha(source),
  {
    oracle: '821a2034d219ab45846873dd14c14f12cfe7776e73527a483f9dac095d38620c',
    s: 'd6f21ea9d60a0d56f34a05b609c79c88a451d2ae03597821ea3d5a9678c3a442',
  }[panel],
)
const hosts = [oldHost, newHost]
const builds = hosts.map((f) => sha(readFileSync(f)))
console.log(panel, builds)
const root = mkdtempSync(join(tmpdir(), 'cete-rank-'))
const engines = []
for (const file of hosts) {
  const api = await import(pathToFileURL(file))
  const memory = new api.CeteMemoryService(join(root, String(engines.length)))
  const db = memory.database()
  db.exec('PRAGMA synchronous=OFF')
  const add = db.prepare(
    "INSERT INTO memories(id,scope,scope_id,content,created_at_ms,updated_at_ms) VALUES(?, 'bot', 'reader', ?, ?, ?)",
  )
  const index = db.prepare("INSERT INTO memories_fts(id,content,tags) VALUES(?, ?, '')")
  engines.push({
    memory,
    rank(records, q) {
      db.exec('BEGIN; DELETE FROM memories_fts; DELETE FROM memories')
      for (const [i, r] of records.entries()) {
        const time = Date.now() - records.length + i
        add.run(String(i), r.text, time, time)
        index.run(String(i), r.text)
      }
      db.exec('COMMIT')
      return api
        .recallMemories(memory, { botId: 'reader', queryText: q, maxRegular: 8, tokenBudget: 100000 })
        .memories.map((m) => Number(m.id))
    },
  })
}
const db = new DatabaseSync(':memory:')
db.exec('CREATE VIRTUAL TABLE words USING fts5(content)')
const add = db.prepare('INSERT INTO words(rowid,content) VALUES(?,?)')
const find = db.prepare('SELECT rowid AS id FROM words WHERE words MATCH ? ORDER BY rank,rowid DESC LIMIT 8')
const clock = Date.now
Date.now = () => 1800000000000
const items = JSON.parse(source)
assert.equal(items.length, 500)
writeFileSync(out, '', { flag: 'wx' })
try {
  for (const item of items) {
    const records = []
    for (const [i, s] of item.haystack_sessions.entries()) {
      for (let j = 0; j < s.length; j++) {
        const start = j
        if (s[j].role === 'user' && s[j + 1]?.role === 'assistant') j++
        const text = s
          .slice(start, j + 1)
          .map((t) => t.role + ': ' + t.content)
          .join('\n')
        records.push({ date: item.haystack_dates[i], i, start, end: j, text })
      }
    }
    records.sort((a, b) => a.date.localeCompare(b.date) || a.i - b.i || a.start - b.start)
    const [old, beta] = engines.map((e) => e.rank(records, item.question))
    db.exec('BEGIN; DELETE FROM words')
    records.forEach((r, i) => add.run(i, r.text))
    db.exec('COMMIT')
    const q = [...new Set(item.question.match(/[\p{L}\p{N}]+/gu) ?? [])]
      .map((t) => '"' + t + '"')
      .join(' OR ')
    const fts = q ? find.all(q).map((r) => r.id) : []
    appendFileSync(out, JSON.stringify({ id: item.question_id, old, beta, fts, n: records.length }) + '\n')
  }
} finally {
  Date.now = clock
  db.close()
  engines.forEach((e) => e.memory.dispose())
}
