import type { DatabaseSync } from 'node:sqlite'
import { quotesOf } from '@cete/contracts/quote.ts'
import { containsSecretPattern } from '@cete/contracts/secret-patterns.ts'
import { historyTarget } from '@cete/contracts/sessions/catalog.ts'
import type { BotRecord, CollabTaskRecord, MessageRecord } from '@cete/contracts/types.ts'
import type { ResolvedCeteConfig } from '../../config.ts'
import type { CeteStore } from '../../store.ts'
import { ROOM_REVIEW } from '../../tasks/acceptance.ts'
import { deliveryReceiptText, PUBLIC_DELIVERY_LIMIT, publicDeliveryText, taskMessageId } from '../../tasks/delivery.ts'
import type { CeteTaskInboxService } from '../../tasks/service.ts'
import { isDisputed, type LessonRef } from '../learning/evidence.ts'
import { isUserCorrection } from '../learning/extraction.ts'
import { fingerprint } from '../learning/feedback.ts'
import { bm25, memoryExcerpt, recallTerms } from '../recall/retrieval.ts'
import { codaEnabled } from './request.ts'
import { permitsRecall } from './source.ts'
import { roomCorrection, roomForget } from './decision.ts'

interface Host {
  store: CeteStore
  tasks: Pick<CeteTaskInboxService, 'getTask' | 'canReuseResult'>
  getConfig: () => ResolvedCeteConfig
}

type Pointer = { task: string; room: string; project: string; session: string; digest: string; version: number; held: string | null }
interface Audience {
  room: string
  session?: string
  speaker: string
  currentTaskId?: string
  beforeSeq?: number
}
export type ProjectEvidence = { source: LessonRef; refs: LessonRef[]; data: string; preview: string }
const prefix = 'review:'
export function isProjectEvidence(ref: LessonRef) { return typeof ref.id === 'string' && ref.id.startsWith(prefix) }

// No second copy of the conversation or the reviewer’s private context. A
// withdrawn reference keeps an empty digest so a delayed retry cannot revive it.
export function installProjectEvidence(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS coda_reviews (
      task TEXT PRIMARY KEY, room TEXT NOT NULL, project TEXT NOT NULL, session TEXT NOT NULL,
      digest TEXT NOT NULL, version INTEGER NOT NULL, held TEXT
    );
    CREATE INDEX IF NOT EXISTS coda_review_scope ON coda_reviews(room, project, version);
  `)
  if (!db.prepare('PRAGMA table_info(coda_reviews)').all().some(c => c.name === 'held')) {
    db.exec('ALTER TABLE coda_reviews ADD COLUMN held TEXT')
  }
}

function safe(text: string) {
  return !containsSecretPattern(text) && !/\[REDACTED/i.test(text) && permitsRecall(text) && !roomForget(text)
}

function publicRequest(m: MessageRecord) {
  return m.role === 'user' && m.status === 'done' && !m.dmFromBotId && !m.dmFromBotName &&
    !m.handoffObjective && !m.finishedCommand && !m.reviewTaskId && !m.outdatedBasis &&
    !m.attachments?.length && !quotesOf(m).length && !m.steps?.length && !m.sharedDecisionRefs?.length
}

function accepted(task: CollabTaskRecord) {
  const state = task.acceptance
  const last = state?.reviews?.at(-1)
  return task.kind !== 'studio' && task.mode === 'async' && task.status === 'completed' && task.verifierId === ROOM_REVIEW &&
    task.postResultToConversation !== false && !task.outdatedBasis && task.requestMessageId &&
    task.requestMessageId === state?.requestMessageId && state.reviewer && state.reviewer.id !== task.ownerId &&
    last?.source === 'reviewer' && last.reviewerId === state.reviewer.id && last.outcome === 'accepted' &&
    !last.interrupted && !last.failedCheck && !isDisputed(last) && !last.findings?.some(f => f.status !== 'pass') &&
    !!last.reason.trim() && last.reason === state.evidence &&
    !!task.result?.trim() && !!task.completedAtMs
}

function version(task: CollabTaskRecord) {
  return [taskMessageId(task), task.updatedAtMs, task.ownerId, task.ownerName, task.objective,
    task.result, task.acceptance, task.answers]
}

const taskId = /\btask-[\w-]+/giu
const scope = "room=? AND project=? AND (project<>'' OR session=?)"

export class ProjectReviews {
  private readonly database: () => DatabaseSync
  private host?: Host
  constructor(database: () => DatabaseSync) { this.database = database }
  connect(host: Host) { this.host = host }

  private room(id: string) {
    if (!this.host || !codaEnabled()) return
    const cfg = this.host.getConfig()
    if (cfg.memoryWritePolicy === 'manual' || cfg.memoryWritePolicy === 'learn' && cfg.backgroundModelMode === 'off') return
    const room = this.host.store.getBot(id)
    if (room?.kind === 'room' && room.useRoleMemory !== false) return room
  }

  private project(id: string, session?: string) {
    const { store } = this.host!
    const entry = store.getSession(id, session)
    if (entry.contextMode !== 'clean' && entry.archivedAtMs === undefined) return store.projectFor(id, session)?.id ?? ''
  }

  private source(room: BotRecord, task: CollabTaskRecord) {
    if (room.id !== task.conversationId || !accepted(task)) return
    const { store, tasks } = this.host!
    const reviewer = task.acceptance!.reviewer!.id
    if (!room.memberIds.includes(task.ownerId) || !room.memberIds.includes(reviewer)) return
    const ref = historyTarget(room.id, task.sessionId)
    const request = store.getMessagesAround(ref, task.requestMessageId!, 0)?.[0]
    if (!request || !publicRequest(request) || !safe(request.text)) return
    const checks: CollabTaskRecord[] = []
    for (const id of task.acceptance!.evidenceTaskIds ?? []) {
      const check = tasks.getTask(id)
      if (!check?.result || check.kind !== 'work' || check.status !== 'completed' || check.postResultToConversation === false ||
          check.conversationId !== room.id || check.sessionId !== task.sessionId || check.chainId !== task.chainId ||
          check.requestMessageId !== request.id || !task.dependsOnTaskIds?.includes(id) ||
          check.ownerId === reviewer || check.ownerId === task.ownerId || !room.memberIds.includes(check.ownerId) ||
          !safe(check.result)) return
      checks.push(check)
    }
    return { checks, digest: fingerprint([request.id, request.timestampMs, request.text, version(task), checks.map(version)]) }
  }

  remember(task: CollabTaskRecord, guidance: string) {
    if (!accepted(task) || ![guidance, task.objective, task.result!, task.ownerName, task.acceptance!.reviewer!.name, task.acceptance!.evidence!,
      ...(task.answers ?? []).map(a => a.answer)].every(safe)) return
    const room = this.room(task.conversationId)
    if (!room) return
    const project = this.project(room.id, task.sessionId)
    if (project === undefined) return
    const source = this.source(room, task)
    if (!source || !this.host!.tasks.canReuseResult(task.id, room.id)) return
    // Publication can still be waiting in the durable outbox. A reference is
    // unusable until the exact reviewed version appears in this room.
    this.database().prepare('INSERT OR IGNORE INTO coda_reviews(task, room, project, session, digest, version) VALUES(?,?,?,?,?,?)')
      .run(task.id, room.id, project, task.sessionId ?? '', source.digest, task.completedAtMs!)
  }

  private receipt(room: BotRecord, task: CollabTaskRecord) {
    const { store } = this.host!
    const posted = store.getMessagesAround(historyTarget(room.id, task.sessionId), taskMessageId(task), 0)?.[0]
    const reviewer = task.acceptance?.reviewer?.id
    if (!posted || posted.role !== 'bot' || posted.status !== 'done' || posted.senderId !== task.ownerId ||
        posted.dmFromBotId || posted.dmFromBotName || posted.outdatedBasis || store.getBot(task.ownerId)?.kind !== 'bot' ||
        posted.reviewerBotId !== reviewer || (reviewer && (posted.reviewTaskId !== task.id ||
          !room.memberIds.includes(reviewer) || store.getBot(reviewer)?.kind !== 'bot')) ||
        posted.text !== deliveryReceiptText(task, task.result!)) return
    return posted
  }

  private resolve(room: BotRecord, p: Pointer) {
    if (!p.digest || p.held || room.id !== p.room || this.project(room.id, p.session || undefined) !== p.project) return
    const task = this.host!.tasks.getTask(p.task)
    if (!task || task.completedAtMs !== p.version || (task.sessionId ?? '') !== p.session) return
    const source = this.source(room, task)
    if (!source || source.digest !== p.digest) return
    const posted = this.receipt(room, task)
    if (!posted || source.checks.some(check => !this.receipt(room, check) ||
        this.database().prepare("SELECT 1 FROM coda_reviews WHERE task=? AND (digest='' OR held IS NOT NULL)").get(check.id))) return
    return { task, posted }
  }

  // References to the source's own decisions travel separately alongside this
  // one. Validation stays flat even across many generations of reviewed work.
  current(roomId: string, ref: LessonRef) {
    try {
      const room = this.room(roomId)
      if (!room) return false
      const pointer = this.database().prepare('SELECT * FROM coda_reviews WHERE task=? AND room=? AND version=?')
        .get(ref.id.slice(prefix.length), roomId, ref.updatedAtMs) as Pointer | undefined
      return !!pointer && !!this.resolve(room, pointer)
    } catch { return false }
  }

  // A deleted source prompt and a correction must also hide the original
  // receipt from the recent history window. The user's transcript stays intact.
  stale(roomId: string, taskId: string) {
    const pointer = this.database().prepare('SELECT * FROM coda_reviews WHERE task=? AND room=?')
      .get(taskId, roomId) as Pointer | undefined
    if (!pointer) return false
    try {
      const room = this.room(roomId)
      return !room || !this.resolve(room, pointer) || !this.host!.tasks.canReuseResult(taskId, roomId)
    } catch { return true }
  }

  private pointers(room: string, project: string, session?: string) {
    // A managed room without a project has no cross-session audience.
    return this.database().prepare(`SELECT * FROM coda_reviews WHERE ${scope}
      AND digest<>'' AND held IS NULL ORDER BY version DESC, rowid DESC LIMIT 48`)
      .all(room, project, session ?? '') as Pointer[]
  }

  revise(roomId: string, session: string | undefined, message: MessageRecord) {
    if (!publicRequest(message) || containsSecretPattern(message.text)) return
    const target = roomForget(message.text)
    if (!target && !isUserCorrection(message.text)) return
    const room = this.room(roomId)
    if (!room) return
    const project = this.project(roomId, session)
    if (project === undefined) return
    const db = this.database()
    const audience = [roomId, project, session ?? '']
    const correction = roomCorrection(message.text)
    const ids = message.text.match(taskId)
    // Only a direct, uniquely addressed command can settle an ambiguous
    // correction. A quoted ID or a shared prefix cannot retire another result.
    if (ids) {
      const id = ids[0]!
      if (ids.length !== 1 || (target !== id && correction?.split(/[\s:：,，。!！]/u, 1)[0] !== id)) return
      db.prepare(`UPDATE coda_reviews SET held=NULL, digest=CASE WHEN task=? THEN '' ELSE digest END
        WHERE ${scope} AND (task=? OR held=(SELECT held FROM coda_reviews WHERE task=? AND ${scope}))`)
        .run(id, ...audience, id, id, ...audience)
      return
    }
    const words = recallTerms(target ?? correction ?? message.text).allTerms
    const rows = this.pointers(roomId, project, session).flatMap(p => {
      try {
        const source = this.resolve(room, p)
        if (!source) return []
        const text = publicDeliveryText(source.task.result!).trim().replace(/[。.!！]+$/u, '')
        return [{ id: p.task, text: text.toLowerCase(), exact: text === target }]
      } catch { return [] }
    })
    // Search can withhold conflicting evidence, never decide which note
    // the user meant to withdraw. Exact copies of a full withdrawal retire.
    const exact = rows.some(row => row.exact)
    const scores = bm25(rows, words, rows.length)
    // Hold every equally specific match. A shared project name alone must
    // not suppress other topics when the user also named the subject.
    const ranked = rows.filter(row => scores.has(row.id)).map(row => ({
      id: row.id, hits: words.filter(word => row.text.includes(word)).length,
    }))
    const best = Math.max(...ranked.map(row => row.hits))
    const matches = (exact ? rows.filter(row => row.exact) : ranked.filter(row => row.hits === best)).map(row => row.id)
    if (!matches.length) return
    db.prepare(`UPDATE coda_reviews SET digest=CASE WHEN ? THEN '' ELSE digest END, held=? WHERE ${scope} AND held IS NULL
      AND task IN (SELECT value FROM json_each(?))`)
      .run(Number(exact), exact ? null : JSON.stringify([session, message.seq]), ...audience, JSON.stringify(matches))
  }

  pending(room: string, session: string | undefined, seq: number) {
    return !!this.room(room) && !!this.database().prepare('SELECT 1 FROM coda_reviews WHERE room=? AND held=?')
      .get(room, JSON.stringify([session, seq]))
  }

  recall({ room: roomId, session, speaker, beforeSeq, currentTaskId }: Audience, query: string, extra: string[] = []) {
    const result: ProjectEvidence[] = []
    const room = this.room(roomId)
    if (!room?.memberIds.includes(speaker) || ![query, ...extra].every(safe)) return result
    const project = this.project(roomId, session)
    if (project === undefined) return result
    const current = currentTaskId ? this.host!.tasks.getTask(currentTaskId, true) : undefined
    if (currentTaskId && (!current || current.conversationId !== roomId || current.sessionId !== session ||
        current.ownerId !== speaker || current.postResultToConversation === false || current.mode !== 'async' ||
        current.kind === 'studio' || current.inspectOnly || current.reviewPhase)) return result
    const words = recallTerms(query, extra).allTerms
    const named = query.match(taskId)
    if (!words.length && !named) return result
    // Rank public excerpts first. Re-open the selected sources before use,
    // skipping stale or withdrawn versions and trying the next match.
    const candidates = this.pointers(roomId, project, session).flatMap(p => {
      if (named && !named.includes(p.task)) return []
      const task = this.host!.tasks.getTask(p.task, true, PUBLIC_DELIVERY_LIMIT + 1)
      if (!task?.result || task.conversationId !== roomId || (task.sessionId ?? '') !== p.session ||
          (current && (task.chainId === current.chainId || task.requestMessageId === current.requestMessageId))) return []
      return [{ id: p.task, text: publicDeliveryText(task.result).toLowerCase(), pointer: p }]
    })
    const ranked = bm25(candidates, words, candidates.length)
    // A source type is searchable like a title. Equal matches keep the
    // database's newest-first order, with no inferred intent or date.
    if (named || !ranked.size && bm25([{ id: 'review', text: 'reviewed delivery 已验收交付' }], words, 1).size) {
      for (const row of candidates) ranked.set(row.id, 0)
    }
    const seen = new Set<string>()
    for (const id of ranked.keys()) {
      try {
        const row = candidates.find(candidate => candidate.id === id)!
        const resolved = this.resolve(room, row.pointer)
        if (!resolved) continue
        const { task, posted } = resolved
        if (task.sessionId === session && beforeSeq !== undefined && posted.seq >= beforeSeq) continue
        const refs: LessonRef[] = []
        if (!this.host!.tasks.canReuseResult(task.id, room.id, refs)) continue
        // Only cite what was publicly posted. An abbreviated delivery does
        // not make the private remainder, review transcript or tool log public.
        const content = publicDeliveryText(task.result!).trim()
        if (!content || seen.has(content)) continue
        seen.add(content)
        const delivery = memoryExcerpt(content, words, 350)
        const source = { id: prefix + id, updatedAtMs: task.completedAtMs! }
        const accepted = new Date(source.updatedAtMs).toISOString()
        const data = JSON.stringify({ task: id, accepted, author: task.ownerName, reviewer: task.acceptance!.reviewer!.name,
          scope: task.acceptance!.plan?.scope ?? 'content',
          excerpt: delivery !== task.result!.trim(), delivery })
        if (containsSecretPattern(data)) continue
        result.push({ source, refs, data, preview: id + ' · ' + accepted.slice(0, 10) })
        if (result.length === 2) break
      } catch { /* A missing session or damaged record cannot authorize a quote. */ }
    }
    return result
  }
}
