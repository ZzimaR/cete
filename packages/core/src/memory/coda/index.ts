import type { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import type { MemoryRecord, MessageRecord } from '@cete/contracts/types.ts'
import { fingerprint } from '../learning/feedback.ts'

type Pointer = { id: string; message: string; digest: string }
const pointerLimit = 2048

// Local chat references contain no conversation text. A message and its
// original permission are both required to resolve a pointer.
export function installCodaIndex(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS coda_sources (
      id TEXT PRIMARY KEY, bot TEXT NOT NULL, session TEXT NOT NULL,
      project TEXT NOT NULL, message TEXT NOT NULL, digest TEXT NOT NULL,
      UNIQUE(bot,session,message)
    );
    CREATE INDEX IF NOT EXISTS coda_scope ON coda_sources(bot,session,project);
    -- Remove only derived data from preview builds. Keep references and tombstones.
    DROP TRIGGER IF EXISTS coda_record_delete;
    DROP TRIGGER IF EXISTS coda_record_edit;
    DROP TRIGGER IF EXISTS coda_source_delete;
    DROP TRIGGER IF EXISTS coda_source_promoted;
    DROP TABLE IF EXISTS coda_vectors;
    CREATE TRIGGER IF NOT EXISTS coda_source_withdraw AFTER INSERT ON memory_withdrawals BEGIN
      DELETE FROM coda_sources WHERE bot=new.bot AND session=new.session AND message=new.message;
    END;
  `)
}

function digest(m: MessageRecord) {
  return fingerprint([m.id, m.timestampMs, m.text])
}

export class CodaIndex {
  private readonly database: () => DatabaseSync
  constructor(database: () => DatabaseSync) { this.database = database }

  remember(bot: string, session: string, project: string | undefined, m: MessageRecord) {
    const db = this.database()
    const result = db.prepare(`INSERT OR IGNORE INTO coda_sources(id,bot,session,project,message,digest)
      SELECT ?,?,?,?,?,? WHERE NOT EXISTS
      (SELECT 1 FROM memory_withdrawals WHERE bot=? AND session=? AND message=?)`)
      .run('ref-' + randomUUID(), bot, session, project ?? '', m.id, digest(m), bot, session, m.id)
    if (result.changes) db.prepare(`DELETE FROM coda_sources WHERE rowid IN (
      SELECT rowid FROM coda_sources WHERE bot=? AND session=? AND project=? ORDER BY rowid DESC LIMIT -1 OFFSET ?
    )`).run(bot, session, project ?? '', pointerLimit)
    return Number(result.changes)
  }

  latest(bot: string, session: string, project?: string) {
    const row = this.database().prepare(`SELECT message FROM coda_sources
      WHERE bot=? AND session=? AND project=? ORDER BY rowid DESC LIMIT 1`).get(bot, session, project ?? '')
    return row?.message as string | undefined
  }

  pointers(bot: string, session: string, project?: string) {
    const rows = this.database().prepare(`SELECT id,message,digest FROM coda_sources
      WHERE bot=? AND session=? AND project=? ORDER BY rowid DESC`).all(bot, session, project ?? '') as Pointer[]
    return new Map(rows.map(row => [row.message, row]))
  }

  resolve(pointer: Pointer, bot: string, session: string, projectId: string | undefined, m: MessageRecord): MemoryRecord | undefined {
    if (pointer.digest !== digest(m)) return
    return { id: pointer.id, scope: 'bot', scopeId: bot, dmOnly: true, projectId, type: 'fact',
      content: m.text.trim(), sourceConversationId: bot, sourceSessionId: session || undefined, sourceMessageId: m.id,
      importance: 3, pinned: false, status: 'active', createdAtMs: m.timestampMs, updatedAtMs: m.timestampMs }
  }

  promoted(record: MemoryRecord) {
    if (record.status === 'active' && record.scope === 'bot' && record.dmOnly &&
        record.scopeId && record.scopeId === record.sourceConversationId && record.sourceMessageId) {
      this.database().prepare('DELETE FROM coda_sources WHERE bot=? AND session=? AND message=? AND project=?')
        .run(record.scopeId, record.sourceSessionId ?? '', record.sourceMessageId, record.projectId ?? '')
    }
  }

  prune(bot: string, session: string, history: MessageRecord[]) {
    const db = this.database()
    const rows = db.prepare('SELECT id,message,digest FROM coda_sources WHERE bot=? AND session=?')
      .all(bot, session) as Pointer[]
    if (!rows.length) return
    const live = new Map(history.map(m => [m.id, m]))
    const stale = rows.filter(p => {
      const m = live.get(p.message)
      return !m || m.status !== 'done' || p.digest !== digest(m)
    })
    if (stale.length) db.prepare('DELETE FROM coda_sources WHERE id IN (SELECT value FROM json_each(?))')
      .run(JSON.stringify(stale.map(p => p.id)))
  }

  forget(bot: string, session: string, message: string) {
    this.database().prepare('INSERT OR IGNORE INTO memory_withdrawals VALUES(?,?,?)').run(bot, session, message)
  }
}
