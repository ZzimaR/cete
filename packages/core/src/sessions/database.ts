import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { latestReplies } from '@cete/contracts/sessions/reply-group.ts'
import { summarizeUsage, type SessionUsage } from '@cete/contracts/sessions/telemetry.ts'
import type { MessageRecord } from '@cete/contracts/types.ts'
import { fileRevision, readJsonFile } from '../persistence.ts'
import { markdownPreview, type HistoryPageOptions, type HistorySummary } from './history.ts'

const schema = `
  CREATE TABLE messages (
    seq INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, data TEXT NOT NULL,
    prefix TEXT NOT NULL, totals TEXT NOT NULL, role TEXT NOT NULL, folded TEXT NOT NULL
  );
  CREATE INDEX roles ON messages(role,seq);
  CREATE TABLE state (singleton INTEGER PRIMARY KEY CHECK(singleton=1), revision TEXT NOT NULL);
`

/** Absent when this SQLite build has no trigram tokenizer. Search then scans the messages. */
function createTerms(db: DatabaseSync) {
  try { db.exec("CREATE VIRTUAL TABLE terms USING fts5(folded, tokenize='trigram')") }
  catch (error) {
    if (!/no such (module|tokenizer)/i.test(String(error))) throw error
  }
}

function plainFile(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (stat && (!stat.isFile() || stat.nlink !== 1)) throw Error('Unsafe history file')
  return Boolean(stat)
}

function decode(row: { data?: unknown }) {
  const message = JSON.parse(String(row.data)) as MessageRecord
  if (!message || typeof message.text !== 'string' || typeof message.id !== 'string' ||
      !message.id || !Number.isSafeInteger(message.seq) || message.seq < 1 ||
      !['user', 'bot', 'assistant'].includes(message.role)) throw Error('Invalid history record')
  return message
}

function all(db: DatabaseSync) {
  return db.prepare('SELECT data FROM messages ORDER BY seq').all().map(decode)
}

function last(db: DatabaseSync) {
  return db.prepare('SELECT seq,prefix,totals FROM messages ORDER BY seq DESC LIMIT 1').get()
}

// A rolling cursor and cumulative usage make the cost of a page independent of its depth.
function insert(db: DatabaseSync, records: MessageRecord[], scope: string) {
  const tail = last(db)
  let seq = Number(tail?.seq ?? 0)
  let prefix = String(tail?.prefix ?? scope)
  let usage = tail ? JSON.parse(String(tail.totals)) as SessionUsage : undefined
  const put = db.prepare('INSERT INTO messages VALUES (?,?,?,?,?,?,?)')
  const indexed = db.prepare("SELECT 1 FROM sqlite_master WHERE name='terms'").get()
  const add = indexed && db.prepare('INSERT INTO terms(rowid,folded) VALUES (?,?)')
  for (const message of records) {
    if (message.seq <= seq || !Number.isSafeInteger(message.seq) || !message.id ||
        typeof message.text !== 'string' || !['user', 'bot', 'assistant'].includes(message.role)) throw Error('Invalid history sequence')
    seq = message.seq
    prefix = createHash('sha256').update(prefix).update('\0').update(message.id).digest('hex')
    usage = summarizeUsage([message], usage)
    const folded = message.text.toLocaleLowerCase()
    put.run(seq, message.id, JSON.stringify(message), prefix, JSON.stringify(usage), message.role, folded)
    add?.run(seq, folded)
  }
  db.prepare('INSERT OR REPLACE INTO state VALUES (1,?)').run(randomUUID())
}

function page(db: DatabaseSync, options: HistoryPageOptions) {
  const cursor = options.cursorId && db.prepare('SELECT seq,prefix FROM messages WHERE id=?').get(options.cursorId)
  const reset = Boolean(options.cursorId && (!cursor || (options.prefix && options.prefix !== cursor.prefix)))
  const after = reset ? 0 : cursor && !options.beforeSeq ? Number(cursor.seq) : Number(options.afterSeq || 0)
  const before = reset ? Infinity : options.beforeSeq || Infinity
  const limit = Math.max(1, Math.min(200, Math.trunc(Number(options.limit) || 50)))
  const records = db.prepare('SELECT data FROM messages WHERE seq>? AND seq<? ORDER BY seq DESC LIMIT ?')
    .all(after, before, limit + 1)
  const hasMore = records.length > limit
  const messages = records.slice(0, limit).reverse().map(decode)
  const max = options.maxChars ?? 0
  if (max > 0) for (const m of messages) if (m.text.length > max) m.text = m.text.slice(0, max) + '…'
  const previous = options.includeUsage && !max && hasMore && messages[0] &&
    db.prepare('SELECT totals FROM messages WHERE seq<? ORDER BY seq DESC LIMIT 1').get(messages[0].seq)
  return {
    messages, hasMore, prefix: String(last(db)?.prefix ?? ''),
    reset: reset || Boolean(cursor && !options.beforeSeq && hasMore),
    ...(previous ? { earlierUsage: JSON.parse(String(previous.totals)) as SessionUsage } : {}),
  }
}

function summary(db: DatabaseSync, room: boolean): HistorySummary {
  const revision = String(db.prepare('SELECT revision FROM state').get()!.revision)
  const row = db.prepare('SELECT data,prefix FROM messages ORDER BY seq DESC LIMIT 1').get()
  if (!row) return { revision, count: 0 }
  const m = decode(row)
  const replies = m.together ? db.prepare(`SELECT data FROM messages WHERE seq >
    COALESCE((SELECT MAX(seq) FROM messages WHERE role='user'),0) ORDER BY seq`).all().map(decode) : [m]
  const failed = latestReplies(replies).find(item => item.status === 'error' || item.abortedReason === 'timeout')
  return {
    revision, count: Number(db.prepare('SELECT count(*) AS n FROM messages').get()!.n),
    ...(room && { replyTimes: db.prepare(`SELECT json_extract(data,'$.timestampMs') AS atMs FROM messages
      WHERE role != 'user' AND json_extract(data,'$.status')='done'
        AND json_extract(data,'$.dmFromBotId') IS NULL AND json_extract(data,'$.dmFromBotName') IS NULL
      ORDER BY seq DESC LIMIT 100`).all().map(r => Number(r.atMs)) }),
    prefix: String(row.prefix), lastId: m.id, preview: markdownPreview(m.text), atMs: m.timestampMs,
    ...(failed ? { failure: (failed.error || 'error').slice(0, 300) } : {}),
  }
}

function search(db: DatabaseSync, needle: string) {
  const trigram = Array.from(needle).length >= 3 && !needle.includes('\0') &&
    db.prepare("SELECT 1 FROM sqlite_master WHERE name='terms'").get()
  if (trigram) return db.prepare(`SELECT data FROM messages WHERE seq IN
    (SELECT rowid FROM terms WHERE terms MATCH ?) AND instr(folded,?) ORDER BY seq DESC LIMIT 50`)
    .all('"' + needle.replaceAll('"', '""') + '"', needle).map(decode)
  return db.prepare('SELECT data FROM messages WHERE instr(folded,?) ORDER BY seq DESC LIMIT 50').all(needle).map(decode)
}

function connect<T>(path: string, write: boolean, fn: (db: DatabaseSync) => T): T {
  for (const suffix of ['', '-journal', '-wal', '-shm']) plainFile(path + suffix)
  const sqlite = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite')
  // A killed writer may leave a hot rollback journal. SQLite needs write access to recover it.
  const hot = plainFile(path + '-journal') && plainFile(path)
  const db = new sqlite.DatabaseSync(path, { readOnly: !write && !hot })
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA trusted_schema=OFF')
    // Overwrite removed messages in the file instead of only marking their space as free.
    db.exec(write ? 'PRAGMA synchronous=FULL; PRAGMA secure_delete=ON; BEGIN IMMEDIATE' : 'BEGIN')
    const result = fn(db)
    db.exec('COMMIT')
    return result
  } finally { db.close() }
}

/** Return the space of a cleared history to the disk. */
function shrink(path: string) {
  const sqlite = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite')
  const db = new sqlite.DatabaseSync(path)
  try { db.exec('PRAGMA busy_timeout=5000; PRAGMA trusted_schema=OFF; VACUUM') }
  catch { /* The history is already cleared. */ }
  finally { db.close() }
}

export function readHistoryDatabase(path: string) {
  return connect(path, false, all)
}

/** A session is the unit of recovery. Only writers holding the cross-host store lock migrate. */
export function historyStorage(json: string, scope: string) {
  const path = json.slice(0, -5) + '.sqlite'
  const backup = json + '.pre-sqlite'
  function exists() {
    if (plainFile(path)) return true
    if (plainFile(backup)) throw Error('Missing migrated history')
    return false
  }
  function legacy() {
    plainFile(json)
    const messages = readJsonFile<MessageRecord[]>(json, [])
    // A different host can commit migration between the path check and this read.
    return plainFile(path) ? readHistoryDatabase(path) : messages
  }
  function write<T>(change: (db: DatabaseSync) => T) {
    if (exists()) return connect(path, true, change)
    const source = legacy()
    const temp = join(dirname(path), randomUUID().slice(0, 16) + '.tmp')
    mkdirSync(dirname(path), { recursive: true })
    try {
      const result = connect(temp, true, db => {
        db.exec(schema)
        createTerms(db)
        insert(db, source, scope)
        if (JSON.stringify(all(db)) !== JSON.stringify(source)) throw Error('History migration mismatch')
        const result = change(db)
        if (db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok') throw Error('History integrity check failed')
        return result
      })
      // Publish only a complete database. The old file is still intact at this point.
      renameSync(temp, path)
      if (plainFile(json)) {
        try { renameSync(json, backup) } catch { /* SQLite already committed. Leave the original untouched. */ }
      }
      return result
    } finally { rmSync(temp, { force: true }) }
  }
  function append(db: DatabaseSync, fields: Omit<MessageRecord, 'seq'>) {
    const record = { ...fields, seq: Number(last(db)?.seq ?? 0) + 1 }
    insert(db, [record], scope)
    return record
  }
  return {
    revision: () => exists() ? connect(path, false, db =>
      String(db.prepare('SELECT revision FROM state').get()!.revision)) : fileRevision(json),
    range: (after: number, before: number) => exists() ? connect(path, false, db =>
      db.prepare('SELECT data FROM messages WHERE seq>? AND seq<? ORDER BY seq').all(after, before).map(decode)) : undefined,
    around: (id: string, maxBefore: number) => exists() ? connect(path, false, db =>
      db.prepare('SELECT data FROM messages WHERE seq <= (SELECT seq FROM messages WHERE id=?) ORDER BY seq DESC LIMIT ?')
        .all(id, maxBefore + 1).reverse().map(decode)) : undefined,
    indexedSummary: (room = false) => exists() ? connect(path, false, db => summary(db, room)) : undefined,
    page: (options: HistoryPageOptions) => exists() ? connect(path, false, db => page(db, options)) : undefined,
    search: (needle: string) => exists() ? connect(path, false, db => search(db, needle)) : undefined,
    readMessages: () => exists() ? readHistoryDatabase(path) : legacy(),
    append: (fields: Omit<MessageRecord, 'seq'>) => write(db => append(db, fields)),
    appendOnce: (fields: Omit<MessageRecord, 'seq'>, requestId?: string) => write(db => {
      if (requestId && !db.prepare("SELECT 1 FROM messages WHERE id=? AND role='user'").get(requestId)) return
      // Keep only the receipt ID across deletes, truncation and clearing the chat.
      // Both it and the visible message commit before the sender can acknowledge.
      db.exec('CREATE TABLE IF NOT EXISTS delivered_messages (id TEXT PRIMARY KEY) WITHOUT ROWID')
      if (!db.prepare('INSERT OR IGNORE INTO delivered_messages VALUES (?)').run(fields.id).changes) return
      return append(db, fields)
    }),
    writeMessages(records: MessageRecord[]) {
      write(db => {
        db.exec('DELETE FROM messages')
        // Deleting rows from a search index leaves their words behind, so build it again.
        if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='terms'").get()) {
          db.exec('DROP TABLE terms')
          createTerms(db)
        }
        insert(db, records, scope)
      })
      if (!records.length) shrink(path)
      return undefined
    },
  }
}
