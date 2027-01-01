import { historyTarget } from '@cete/contracts/sessions/catalog.ts'
import { createHash, randomUUID } from 'node:crypto'
import { extractExplicitRoomMentions, isDirectAssignment } from '@cete/contracts/mentions.ts'
import { quoteFields, quotesOf } from '@cete/contracts/quote.ts'
import { reviewAssignment, validateSequence } from '../collaboration/router.ts'
import type { DatabaseSync } from 'node:sqlite'
import { DISPATCH_MODES, type BotRecord, type CeteStreamEvent, type DeliverySnapshot, type OutgoingMessage } from '@cete/contracts/types.ts'
import type { AskOptions } from '../collaboration/conversation.ts'
import { withStoreLock } from '../persistence.ts'
import type { CeteStore } from '../store.ts'
import { unfinishedEvents } from './replay.ts'
import { CeteError, errorMessage } from '../errors.ts'

interface Subscription {
  emit: (event: CeteStreamEvent) => void
  close: () => void
}

interface Delivery {
  token: string
  controller: AbortController
  events: CeteStreamEvent[]
  subscribers: Set<Subscription>
}

interface Row {
  id: string
  token: string
  payload: string
  status: string
  error?: string
  waiting?: string
  expires: number | null
}

const leaseMs = 90_000
const heartbeatMs = 2_000

// Keep the original submission identity across edits and payload disposal.
function submissionHash(item: OutgoingMessage): string {
  return createHash('sha256').update(JSON.stringify([
    ...(item.sessionId ? [item.sessionId] : []), item.text.trim(), item.attachmentIds, item.explicitSkillIds ?? [], item.dispatchMode ?? 'chat',
    ...(item.dispatchMode === 'review' ? [item.reviewReworks ?? 1] : []),
    ...quotesOf(item).map(quote => quote.messageId),
    ...(item.replyOrder ? [{ replyOrder: item.replyOrder }] : []),
  ])).digest('hex')
}

// Older queued messages may request the retired lead arrangement. Keep their original submission hash.
function readQueuedMessage(payload: string): OutgoingMessage {
  const item = JSON.parse(payload)
  if (item.dispatchMode === 'coordinator') delete item.dispatchMode
  return item
}

export class MessageOutbox {
  private readonly startedAt = Date.now()
  private nextExpiry = Infinity
  private readonly live = new Map<string, Delivery>()
  private readonly timer: ReturnType<typeof setInterval>
  private disposed = false

  private readonly db: DatabaseSync
  private readonly store: CeteStore
  private readonly ask: (options: AskOptions) => Promise<unknown>
  private readonly dispatchParallel: (room: BotRecord, members: BotRecord[], item: OutgoingMessage) => void
  private readonly activeRun: (target: string, sessionId?: string) => { sessionId?: string } | undefined

  constructor(
    db: DatabaseSync,
    store: CeteStore,
    ask: (options: AskOptions) => Promise<unknown>,
    dispatchParallel: (room: BotRecord, members: BotRecord[], item: OutgoingMessage) => void,
    activeRun: (target: string, sessionId?: string) => { sessionId?: string } | undefined,
  ) {
    this.db = db
    this.store = store
    this.ask = ask
    this.dispatchParallel = dispatchParallel
    this.activeRun = activeRun
    db.exec(`
      CREATE TABLE IF NOT EXISTS outbox (
        id TEXT PRIMARY KEY, target TEXT NOT NULL, payload TEXT, status TEXT NOT NULL,
        priority INTEGER NOT NULL DEFAULT 0, token TEXT, expires INTEGER, waiting TEXT, error TEXT,
        cancelled INTEGER DEFAULT 0, updated INTEGER NOT NULL, submission_hash TEXT, session_id TEXT
      );
      CREATE INDEX IF NOT EXISTS outbox_queue ON outbox(target, status, priority);
    `)
    withStoreLock(store.dataDir, () => {
      const columns = new Set(db.prepare('PRAGMA table_info(outbox)').all().map(column => column.name))
      if (!columns.has('session_id')) db.exec('ALTER TABLE outbox ADD COLUMN session_id TEXT')
      if (!columns.has('token')) db.exec('ALTER TABLE outbox ADD COLUMN token TEXT')
      if (!columns.has('submission_hash')) {
        db.exec('ALTER TABLE outbox ADD COLUMN submission_hash TEXT')
      }
      // Migrate legacy target-wide unique index to per-(target, session) active index.
      db.exec(`
        DROP INDEX IF EXISTS outbox_active;
        CREATE UNIQUE INDEX IF NOT EXISTS outbox_active_session
          ON outbox(target, COALESCE(session_id, '')) WHERE status='running';
      `)
      const backfill = db.prepare('UPDATE outbox SET submission_hash=? WHERE id=? AND submission_hash IS NULL')
      for (const row of db.prepare('SELECT id,payload FROM outbox WHERE submission_hash IS NULL AND payload IS NOT NULL').all()) {
        backfill.run(submissionHash(JSON.parse(String(row.payload))), String(row.id))
      }
    })
    this.timer = setInterval(() => {
      try {
        for (const [id, delivery] of this.live) {
          const row = db.prepare("UPDATE outbox SET expires=? WHERE id=? AND token=? AND status='running' RETURNING cancelled")
            .get(Date.now() + leaseMs, id, delivery.token)
          if (!row || row.cancelled) delivery.controller.abort()
        }
        // Only recover after the runtime has injected its execution services.
        if (Date.now() >= this.nextExpiry) this.recover()
      } catch (err) { console.warn('[cete] delivery heartbeat failed', err) }
    }, heartbeatMs)
    this.timer.unref()
  }

  recover() {
    // Retire cancelled retries left by older hosts and stops whose owner exited.
    const now = Date.now()
    this.db.prepare(`UPDATE outbox SET status='done',payload=NULL,updated=?,waiting=NULL
      WHERE cancelled=1 AND (status='queued' OR (status='running' AND (expires IS NULL OR expires <= ?)))`).run(now, now)
    this.db.prepare(`UPDATE outbox SET status='interrupted', error='应用中断，请核对历史后决定是否重发'
      WHERE status IN ('running','dispatching') AND cancelled=0 AND (expires IS NULL OR expires <= ?)`).run(now)
    // Recheck at the lease deadline instead of waiting for the next 30s task sweep.
    const next = this.db.prepare("SELECT MIN(expires) AS deadline FROM outbox WHERE status IN ('running','dispatching')").get()
    this.nextExpiry = Number(next?.deadline ?? Infinity)
    this.db.prepare("DELETE FROM outbox WHERE status='done' AND updated < ?").run(Date.now() - 7 * 86400000)
    for (const row of this.db.prepare("SELECT DISTINCT target, session_id FROM outbox WHERE status='queued'").all()) {
      this.drain(String(row.target), row.session_id == null ? undefined : String(row.session_id))
    }
  }

  private validate(target: string, item: OutgoingMessage) {
    const bot = this.store.listBots().find(bot => bot.id === target)
    if (!bot) throw new CeteError('目标会话已删除。', 'CETE_NOT_FOUND')
    this.store.resolveSessionId(target, item.sessionId, true)
    if (!item.text.trim() && !item.attachmentIds.length) throw new CeteError('消息不能为空。', 'CETE_INVALID_ARGS')
    if (item.dispatchMode !== undefined && !DISPATCH_MODES.includes(item.dispatchMode)) {
      throw new CeteError('未知派活方式。', 'CETE_INVALID_ARGS')
    }
    if (item.dispatchMode === 'review') {
      reviewAssignment(item.text, (bot.memberIds ?? []).map(id => this.store.requireBot(id)), item.reviewReworks)
    }
    if (item.dispatchMode === 'sequence') {
      validateSequence(item.text, (bot.memberIds ?? []).map(id => this.store.requireBot(id)))
    }
    return bot
  }

  private cancelActive(target: string, exceptId: string, now: number, sessionId?: string): string[] {
    const active = this.db.prepare(`SELECT id FROM outbox
      WHERE target=? AND session_id IS ? AND id!=? AND status='running'`)
      .all(target, sessionId ?? null, exceptId) as Array<{ id: string }>
    this.db.prepare(`UPDATE outbox SET cancelled=1,updated=?,
      status=CASE WHEN status='queued' THEN 'done' ELSE status END,
      payload=CASE WHEN status='queued' THEN NULL ELSE payload END
      WHERE target=? AND session_id IS ? AND id!=? AND (status='running' OR (status='queued' AND token IS NOT NULL))`)
      .run(now, target, sessionId ?? null, exceptId)
    return active.map(row => String(row.id))
  }

  submit(target: string, item: OutgoingMessage, options?: { interrupt?: boolean }) {
    const interrupt = options?.interrupt === true
    let abortIds: string[] = []
    // Serialize validation and insertion with roster deletion across hosts.
    const dispatch = withStoreLock(this.store.dataDir, () => {
      if (item.sessionId !== undefined) item = { ...item, sessionId: this.store.resolveSessionId(target, item.sessionId, true) }
      const hash = submissionHash(item)
      const existing = this.db.prepare('SELECT target,submission_hash FROM outbox WHERE id=?').get(item.id)
      if (existing) {
        if (existing.target !== target || existing.submission_hash !== hash) {
          throw new CeteError('消息编号已使用，无法确认内容一致。', 'CETE_MESSAGE_CONFLICT')
        }
        return
      }
      const bot = this.validate(target, item)
      // A direct background assignment needs no second foreground run or stream.
      if (bot.kind === 'room' && item.dispatchMode === 'parallel' && this.canDispatchParallel(target, item.sessionId)) {
        const members = extractExplicitRoomMentions(item.text, bot.memberIds.map(id => this.store.requireBot(id)))
        if (isDirectAssignment(item.text, members, true)) {
          const now = Date.now()
          this.db.prepare(`INSERT INTO outbox(id,target,session_id,payload,status,updated,submission_hash,expires)
            VALUES (?,?,?,?,'dispatching',?,?,?)`).run(item.id, target, item.sessionId ?? null, JSON.stringify(item), now, hash, now + leaseMs)
          return () => this.dispatchParallel(bot, members, item)
        }
      }
      const now = Date.now()
      this.db.prepare(`INSERT INTO outbox(id,target,session_id,payload,status,priority,updated,submission_hash)
        VALUES (?,?,?,?,'queued',?,?,?)`).run(item.id, target, item.sessionId ?? null, JSON.stringify(item), interrupt ? now : 0, now, hash)
      if (interrupt) abortIds = this.cancelActive(target, item.id, now, item.sessionId)
    })
    for (const activeId of abortIds) this.live.get(activeId)?.controller.abort()
    // Appending messages takes the store lock again. Keep the submission reserved
    // across hosts until the synchronous task creation and acknowledgement finish.
    if (dispatch) {
      try {
        dispatch()
        this.db.prepare("UPDATE outbox SET status='done',payload=NULL,updated=? WHERE id=?").run(Date.now(), item.id)
      } catch (error) {
        this.db.prepare("UPDATE outbox SET status='interrupted',error=?,updated=? WHERE id=?")
          .run(errorMessage(error), Date.now(), item.id)
      }
    }
    this.drain(target, item.sessionId)
  }

  private canDispatchParallel(target: string, sessionId?: string) {
    // An unrelated run on this target/session must never accept a live assignment.
    const run = this.activeRun(target, sessionId)
    if (run) return run.sessionId === sessionId
    const row = this.db.prepare("SELECT session_id FROM outbox WHERE target=? AND session_id IS ? AND status='running'").get(target, sessionId ?? null)
    return !!row && this.store.isConversationBusy(historyTarget(target, sessionId))
  }

  assertIdle(target?: string, scope?: { sessionId?: string }) {
    if (target && scope) {
      const active = this.db.prepare(`SELECT 1 FROM outbox WHERE status!='done'
        AND target=? AND session_id IS ? LIMIT 1`).get(target, scope.sessionId ?? null)
      if (active) throw new CeteError('请先处理待发消息或停止当前任务。', 'CETE_RUN_ACTIVE')
      return
    }
    // Legacy orphaned deliveries must not block cleanup for surviving conversations.
    const ids = target ? [target] : this.store.listBots().map(bot => bot.id)
    const active = this.db.prepare(`SELECT 1 FROM outbox WHERE status!='done'
      AND target IN (SELECT value FROM json_each(?)) LIMIT 1`).get(JSON.stringify(ids))
    if (active) throw new CeteError('请先处理待发消息或停止当前任务。', 'CETE_RUN_ACTIVE')
  }

  snapshot(target: string, sessionId?: string): DeliverySnapshot {
    const rows = this.db.prepare(`SELECT * FROM outbox WHERE target=? AND session_id IS ? AND status!='done'
      ORDER BY priority DESC, rowid`).all(target, sessionId ?? null) as unknown as Row[]
    const snapshot: DeliverySnapshot = {
      queued: [],
      revision: Number(this.db.prepare('SELECT MAX(updated) AS stamp FROM outbox WHERE target=? AND session_id IS ?').get(target, sessionId ?? null)?.stamp ?? 0),
    }
    for (const row of rows) {
      if (row.status === 'running') {
        // A short task can start and finish between two task-panel polls.
        snapshot.historyRevision = this.store.historyRevision(historyTarget(target, sessionId))
        const local = this.live.get(row.id)?.token === row.token
        const lastHeartbeat = (row.expires ?? 0) - leaseMs
        const now = Date.now()
        // A remote lease is not proof that its owner survived our restart.
        const unconfirmed = !local && (lastHeartbeat <= this.startedAt || now - lastHeartbeat > 3 * heartbeatMs)
        snapshot.active = unconfirmed
          ? { id: row.id, local, recoveryRemainingMs: Math.max(0, (row.expires ?? 0) - now) }
          : { id: row.id, local, waitingFor: row.waiting }
      } else if (row.status !== 'dispatching') {
        snapshot.queued.push({ ...readQueuedMessage(row.payload), error: row.error,
          ...(row.status === 'interrupted' && !row.error ? { held: true } : {}) })
      }
    }
    return snapshot
  }

  change(target: string, id: string, action: string, text?: string, sessionId?: string) {
    const now = Date.now()
    let changed = false
    if (action === 'stop') {
      // A stop may arrive after a busy attempt has already returned to the queue.
      // Keep running claims until their owner exits, but finish pending retries immediately.
      changed = !!this.db.prepare(`UPDATE outbox SET cancelled=1,updated=?,
        status=CASE WHEN status='queued' THEN 'done' ELSE status END,
        payload=CASE WHEN status='queued' THEN NULL ELSE payload END
        WHERE target=? AND session_id IS ? AND id=? AND (status='running' OR (status='queued' AND token IS NOT NULL))`)
        .run(now, target, sessionId ?? null, id).changes
      if (changed) {
        // Stop means stop. Hold later messages until the user sends or resumes them.
        // Reuse 'interrupted' without an error so an older version can still edit, send or remove them.
        this.db.prepare(`UPDATE outbox SET status='interrupted',error=NULL,updated=?
          WHERE target=? AND session_id IS ? AND id!=? AND status='queued' AND cancelled=0`)
          .run(now, target, sessionId ?? null, id)
        this.live.get(id)?.controller.abort()
      }
    } else if (action === 'resume') {
      changed = !!this.db.prepare(`UPDATE outbox SET status='queued',updated=?
        WHERE target=? AND session_id IS ? AND status='interrupted' AND error IS NULL AND cancelled=0`)
        .run(now, target, sessionId ?? null).changes
      if (changed) this.drain(target, sessionId)
    } else if (action === 'remove') {
      changed = !!this.db.prepare("UPDATE outbox SET status='done',payload=NULL,updated=? WHERE target=? AND session_id IS ? AND id=? AND status IN ('queued','interrupted')").run(now, target, sessionId ?? null, id).changes
    } else if (action === 'edit' && typeof text === 'string') {
      changed = withStoreLock(this.store.dataDir, () => {
        const row = this.db.prepare(`SELECT payload FROM outbox WHERE target=? AND session_id IS ? AND id=?
          AND status IN ('queued','interrupted')`).get(target, sessionId ?? null, id)
        if (!row) return false
        const item = { ...readQueuedMessage(String(row.payload)), text: text.trim() }
        this.validate(target, item)
        return !!this.db.prepare(`UPDATE outbox SET payload=?,updated=?
          WHERE target=? AND session_id IS ? AND id=? AND status IN ('queued','interrupted') AND payload=?`)
          .run(JSON.stringify(item), now, target, sessionId ?? null, id, String(row.payload)).changes
      })
    } else if (action === 'promote') {
      changed = !!this.db.prepare(`UPDATE outbox SET priority=?,updated=?,status='queued',error=NULL,cancelled=0
        WHERE target=? AND session_id IS ? AND id=? AND status IN ('queued','interrupted')`).run(now, now, target, sessionId ?? null, id).changes
      if (changed) this.drain(target, sessionId)
    } else if (action === 'interrupt') {
      changed = !!this.db.prepare(`UPDATE outbox SET priority=?,updated=?,status='queued',error=NULL,cancelled=0
        WHERE target=? AND session_id IS ? AND id=? AND status IN ('queued','interrupted')`).run(now, now, target, sessionId ?? null, id).changes
      if (changed) {
        for (const activeId of this.cancelActive(target, id, now, sessionId)) {
          this.live.get(activeId)?.controller.abort()
        }
        this.drain(target, sessionId)
      }
    }
    if (!changed) {
      if (!this.db.prepare('SELECT 1 FROM outbox WHERE target=? AND session_id IS ? AND id=?').get(target, sessionId ?? null, id)) {
        throw new CeteError('Message not found in session.', 'CETE_NOT_FOUND')
      }
      throw new CeteError('消息状态已变化，请刷新队列。', 'CETE_RUN_ACTIVE')
    }
  }

  subscribe(target: string, id: string, subscriber: Subscription, sessionId?: string) {
    const current = this.live.get(id)
    if (!current || !this.db.prepare("SELECT 1 FROM outbox WHERE target=? AND session_id IS ? AND id=? AND status='running'").get(target, sessionId ?? null, id)) {
      subscriber.close()
      return
    }
    for (const event of current.events) subscriber.emit(event)
    current.subscribers.add(subscriber)
    return () => current.subscribers.delete(subscriber)
  }

  private drain(target: string, sessionId?: string) {
    if (this.disposed) return
    const sid = sessionId ?? null
    const row = this.db.prepare(`UPDATE outbox SET status='running', token=?, expires=?, updated=?
      WHERE rowid=(SELECT rowid FROM outbox WHERE target=? AND session_id IS ? AND status='queued' AND cancelled=0 ORDER BY priority DESC,rowid LIMIT 1)
      AND NOT EXISTS (SELECT 1 FROM outbox WHERE target=? AND session_id IS ? AND status='running') RETURNING id,payload,token`)
      .get(randomUUID(), Date.now() + leaseMs, Date.now(), target, sid, target, sid) as unknown as Row | undefined
    if (!row) return
    void this.deliver(target, row, sessionId).catch(error => console.warn('[cete] delivery failed', error))
  }

  private async deliver(target: string, row: Row, sessionId?: string) {
    const item = readQueuedMessage(row.payload)
    const delivery: Delivery = { token: row.token, controller: new AbortController(), events: [], subscribers: new Set() }
    this.live.set(row.id, delivery)
    let started = false
    let replied = false
    let retry = false
    let failure: string | undefined
    const onEvent = (event: CeteStreamEvent) => {
      if (this.disposed || delivery.controller.signal.aborted && event.type === 'run-error') return
      if (event.type === 'run-start') started = true
      if (event.type === 'agent-waiting') {
        this.db.prepare('UPDATE outbox SET waiting=? WHERE id=? AND token=?').run(event.botName, row.id, row.token)
      } else if (event.type === 'bot-start') {
        // Another member may still be waiting while this one starts.
        this.db.prepare('UPDATE outbox SET waiting=NULL WHERE id=? AND token=? AND waiting=?').run(row.id, row.token, event.botName)
      }
      if (event.type === 'bot-done' || event.type === 'bot-error') {
        replied = true
        delivery.events = unfinishedEvents(delivery.events, event.botId)
      }
      delivery.events.push(event)
      for (const subscriber of delivery.subscribers) subscriber.emit(event)
    }
    try {
      await this.ask({
        botIdOrName: target, sessionId: item.sessionId, text: item.text, attachmentIds: item.attachmentIds,
        explicitSkillIds: item.explicitSkillIds, ...quoteFields(quotesOf(item)), dispatchMode: item.dispatchMode, reviewReworks: item.reviewReworks,
        replyOrder: item.replyOrder,
        signal: delivery.controller.signal, onEvent,
      })
    } catch (error) {
      retry = !started && error instanceof CeteError && error.code === 'CETE_RUN_ACTIVE'
      if (!replied && !retry && !delivery.controller.signal.aborted) failure = errorMessage(error)
    } finally {
      this.live.delete(row.id)
      for (const subscriber of delivery.subscribers) subscriber.close()
      if (!this.disposed) {
        const status = retry ? 'queued' : failure ? 'interrupted' : 'done'
        // Resolve concurrent stops in the same write that releases the claim.
        const result = this.db.prepare(`UPDATE outbox SET
          status=CASE WHEN cancelled=1 THEN 'done' ELSE ? END,
          payload=CASE WHEN cancelled=1 OR ?='done' THEN NULL ELSE payload END,
          error=CASE WHEN cancelled=1 THEN NULL ELSE ? END,updated=?,waiting=NULL
          WHERE id=? AND token=? AND status='running' RETURNING status`)
          .get(status, status, failure ?? null, Date.now(), row.id, row.token)
        if (result?.status === 'queued') setTimeout(() => {
          try { this.drain(target, sessionId) } catch (error) { console.warn('[cete] delivery retry failed', error) }
        }, 750).unref()
        else this.drain(target, sessionId)
      }
    }
  }

  dispose() {
    this.disposed = true
    clearInterval(this.timer)
    for (const [id, delivery] of this.live) {
      this.db.prepare("UPDATE outbox SET expires=0 WHERE id=? AND token=? AND status='running'").run(id, delivery.token)
      delivery.controller.abort()
      for (const subscriber of delivery.subscribers) subscriber.close()
    }
  }
}
