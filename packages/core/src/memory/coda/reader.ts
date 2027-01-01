import { localConsent, statementView } from './source.ts'
import { personalSource } from '../sources.ts'
import { quotesOf } from '@cete/contracts/quote.ts'
import { containsSecretPattern } from '@cete/contracts/secret-patterns.ts'
import type { ContextTraceMemoryItem, MemoryRecord, MessageRecord } from '@cete/contracts/types.ts'
import { CodaCorpus, type Passage } from './corpus.ts'
import { opportunity } from './contribution.ts'
import { reviewEvidence } from './evidence.ts'
import { confidential, withdrawing, refusesHistory, DecisionIndex, type Claim } from './decision.ts'
import type { LocalRecall } from '../recall/hybrid.ts'
import type { CeteMemoryService } from '../service.ts'

type Audience = {
  bot: string
  session: string
  history: () => MessageRecord[]
  active: () => boolean
  revision?: () => string | undefined
  beforeSeq?: number
  afterSeq?: number
  window?: number
  projectId?: string
  options?: import('../recall/retrieval.ts').RecallMemoriesOptions
  proactive?: boolean
  localSources?: boolean
}
type Snapshot = ReturnType<typeof snapshot>
type Partition = { rows: Passage[]; index: CodaCorpus }
type Turn = { recorded: boolean; user?: string; assistant?: string; messages: MessageRecord[] }
export type CodaRead = () => ReturnType<typeof project> | undefined

export { personalSource, refusesHistory }

function version(service: CeteMemoryService, audience: Audience) {
  return JSON.stringify([audience.revision?.(), service.sources.version()])
}

const PLACEHOLDER = '(This message is already listed in this turn’s memory or was corrected by a later message.)'

function snapshot(service: CeteMemoryService, audience: Audience) {
  const now = Date.now()
  const { bot, session } = audience
  const stamp = version(service, audience)
  const records = service.sources.records(bot, now, session, { id: audience.projectId })
  const protectedIds = service.sources.protectedIds(bot, session)
  const pointers = audience.localSources
    ? service.coda.pointers(bot, session, audience.projectId) : undefined
  const sources = new Map<string, MemoryRecord[]>()
  for (const record of records) {
    const id = record.sourceMessageId!
    const group = sources.get(id) ?? []
    group.push(record)
    sources.set(id, group)
  }
  const rows: Passage[] = []
  const bySeq = new Map<number, MemoryRecord>()
  const seq = new Map<string, number>()
  const delivered = new Set<number>()
  const edited = new Set<string>()
  const excluded = new Set<string>()
  const history = audience.history()
  const states = service.sources.states(bot, session, now)
  const withheldText = new Set<string>()
  const withhold = (text: string) => {
    withheldText.add(text.trim())
    for (const part of text.split(/(?<=[。！？!?；;\n])/u)) if (part.trim()) withheldText.add(part.trim())
  }
  const quoted = new Map<string, Passage>()
  let visible = 0
  const before = audience.beforeSeq ?? (history.at(-1)?.seq ?? 0) + 1
  // Restrict first, then filter. Removing a saved message must not pull
  // an older unsaved turn back across the active window or checkpoint.
  const floor = Math.max(audience.afterSeq ?? 0, before - (audience.window ?? 0))
  const recent: Array<{ message: MessageRecord; recorded: boolean }> = []
  let protectedTurn = false
  let withheldTurn = false
  let skippedTurn = false
  for (const m of history) {
    if (m.seq >= before || m.timestampMs > now) continue
    if (m.role === 'user') {
      protectedTurn = protectedIds.has(m.id)
      const state = states.get(m.id)
      // An edited record replaces its source. A shorter note saved alongside the message does not.
      withheldTurn = withdrawing(m.text) || !!state?.withheld || !!state?.edited?.some(content => content !== m.text.trim()) ||
        protectedTurn && confidential.test(m.text)
      if (withheldTurn) withhold(m.text)
      skippedTurn = !!m.dmFromBotId || !!m.reviewTaskId || !!m.handoffObjective || !!m.outdatedBasis || m.status !== 'done'
    }
    const loaded = m.contextTrace?.loadedMemories ?? []
    if (m.role === 'bot' && m.status === 'done' && m.senderId === bot &&
        new Date(now).toDateString() === new Date(m.timestampMs).toDateString()) {
      for (const ref of loaded) {
        const id = seq.get(ref.id)
        if (id !== undefined) delivered.add(id)
      }
    }
    // The conversation stays readable after a message is saved or cited. The decision
    // core still sees only unmanaged turns, so its choices do not depend on this window.
    if (m.seq > floor && !withheldTurn && !m.dmFromBotId &&
        !quotesOf(m).some(quote => states.get(quote.messageId)?.withheld) &&
        !m.reviewTaskId && !m.handoffObjective && !m.outdatedBasis && m.status === 'done' &&
        (m.role === 'user' || m.senderId === bot && !skippedTurn)) {
      recent.push({ message: m, recorded: protectedTurn || !!loaded.length ||
        quotesOf(m).some(quote => protectedIds.has(quote.messageId)) })
    }
    const group = sources.get(m.id)
    const pointer = !protectedIds.has(m.id) && pointers?.get(m.id)
    if (!group && !pointer && m.seq <= floor) continue
    if (!personalSource(m, bot, now) || quotesOf(m).length) continue
    visible++
    if (pointer && !withheldTurn && localConsent(m, bot, now)) {
      const r = service.coda.resolve(pointer, bot, session, audience.projectId, m)
      const user = r && statementView(m)
      if (r && user) {
        protectedIds.add(m.id)
        bySeq.set(m.seq, { ...r, content: user.trim() })
        seq.set(r.id, m.seq)
        rows.push({ seq: m.seq, at: m.timestampMs, user, referenced: true })
        quoted.set(m.id, rows.at(-1)!)
        excluded.add(r.content)
      }
    }
    if (!group) continue
    // Editing a saved note detaches its agreement membership. Existing
    // approved summaries can also carry a source ID without being quotes.
    const text = m.text.trim()
    for (const r of group) {
      if (r.content !== text && !service.agreements.has(r.id)) edited.add(r.id)
    }
    if (withheldTurn) continue
    const record = group.find(r => r.content === text)
    if (!record) continue
    bySeq.set(m.seq, record)
    seq.set(record.id, m.seq)
    rows.push({ seq: m.seq, at: m.timestampMs, user: record.content })
    quoted.set(m.id, rows.at(-1)!)
    excluded.add(record.content.trim())
    for (const part of record.content.split(/(?<=[。！？!?；;\n])/u)) if (part.trim()) excluded.add(part.trim())
  }
  const messages = audience.window && audience.window > 1 ? recent.slice(1 - audience.window) : []
  const cited = service.sources.cited([...new Set(messages.flatMap(({ message: m }) =>
    (m.contextTrace?.loadedMemories ?? []).flatMap(ref => ref.sourceIds ?? [ref.id])))], now)
  // Mask invalid clauses before ranking and preserve UTF-16 source positions.
  for (const r of bySeq.values()) if (r.id.startsWith('ref-')) cited.set(r.id, r)
  const changes = new DecisionIndex()
  for (const row of rows) changes.add(row)
  const retired = new Set<number>()
  const hidden = new Set<string>()
  for (const claim of changes.retired()) {
    retired.add(claim.seq)
    const record = bySeq.get(claim.seq)!
    const row = quoted.get(record.sourceMessageId!)!
    row.correctedBy = changes.replacement(claim)?.seq
    row.user = row.user.slice(0, claim.start) + ' '.repeat(claim.end - claim.start) + row.user.slice(claim.end)
    hidden.add(record.sourceMessageId!)
    withhold(claim.text)
    bySeq.set(claim.seq, { ...record, content: row.user.trim(), tags: undefined })
  }
  const visibleRows = rows.filter(row => row.user.trim())
  const echoes = (text: string) => [...withheldText].some(part => {
    const term = part.replace(/[。.!！？?；;]+$/u, '')
    return term.length >= 4 && text.includes(term)
  })
  // A reply may repeat what it was given. Drop it once that memory is gone, edited or corrected, or if it was told in confidence.
  const citesCurrent = (m: MessageRecord) => (m.contextTrace?.loadedMemories ?? []).every(ref =>
    (ref.sourceIds ?? [ref.id]).every(id => {
      const record = cited.get(id)
      if (!record || confidential.test(record.content) || !ref.sourceIds && record.updatedAtMs > m.timestampMs && !unchanged(ref, record)) return false
      return !retired.has(seq.get(id) ?? Infinity)
    }))
  const turns: Turn[] = []
  let corrected = false
  let repeated = false
  for (const { message: m, recorded } of messages) {
    // A repeat of a withdrawn message takes its reply with it.
    if (m.role === 'user') repeated = withheldText.has(m.text.trim())
    if (repeated || withheldText.has(m.text.trim())) continue
    if (quotesOf(m).some(q => hidden.has(q.messageId))) continue
    const managed = recorded || excluded.has(m.text.trim())
    if (m.role === 'user') {
      const row = quoted.get(m.id)
      corrected = !!row && retired.has(row.seq)
      turns.push({ recorded: managed, user: m.text, messages: [corrected ? { ...m, text: PLACEHOLDER } : m] })
      continue
    }
    const last = turns.at(-1)
    if (corrected || echoes(m.text) || !citesCurrent(m)) {
      if (last?.user && last.messages.length === 1 && last.messages[0]!.seq + 1 === m.seq) turns.pop()
      continue
    }
    if (!last || last.messages.at(-1)!.seq + 1 !== m.seq) {
      turns.push({ recorded: true, messages: [m] })
      continue
    }
    if (!managed) last.assistant = m.text
    last.messages.push(m)
  }
  const tail = turns.filter((t): t is Turn & { user: string } => !t.recorded && t.user !== undefined)
  return { stamp, now, quoted, rows: visibleRows, bySeq, hidden, states, echoes, seq, delivered, edited, excluded, turns, tail, visible, bot, session, protectedIds }
}

function unchanged(ref: ContextTraceMemoryItem, record: MemoryRecord) {
  const flat = record.content.replace(/\s+/gu, ' ').trim()
  return ref.preview.endsWith('…') ? flat.startsWith(ref.preview.slice(0, -1)) : flat === ref.preview ||
    !!ref.quote && flat.includes(ref.preview)
}

/** The live window for one request. A quote delivered as memory is not repeated here. */
function conversation(live: Snapshot, kept: ReadonlySet<Turn>, loaded: readonly ContextTraceMemoryItem[]) {
  const delivered = new Map(loaded.flatMap(ref => ref.quote ? [[ref.quote.messageId, ref.quote.spans] as const] : []))
  return live.turns.filter(t => t.recorded || kept.has(t)).flatMap(turn => {
    const messages = turn.messages.map(m => {
      const spans = m.role === 'user' ? delivered.get(m.id) : undefined
      if (!spans || m.text === PLACEHOLDER) return m
      const text = m.text.trim()
      let rest = '', at = 0
      for (const span of [...spans].sort((a, b) => a.start - b.start)) {
        rest += text.slice(at, Math.max(at, span.start))
        at = Math.max(at, span.end)
      }
      rest = (rest + text.slice(at)).trim()
      return { ...m, text: rest || PLACEHOLDER }
    })
    return messages.length === 1 && messages[0]!.text === PLACEHOLDER ? [] : messages
  })
}

function prefix(a: Passage[], b: Passage[]) {
  return a.length <= b.length && a.every(({ seq, at, user, correctedBy }, i) => b[i]!.correctedBy === correctedBy &&
    b[i]!.seq === seq && b[i]!.at === at && b[i]!.user === user)
}

function allowNative(live: Snapshot, m: MemoryRecord) {
  if (m.sourceMessageId && m.sourceConversationId === live.bot &&
      (live.hidden.has(m.sourceMessageId) || live.states.get(m.sourceMessageId)?.withheld)) return false
  // A second summary of an attested message is not independent evidence.
  if (m.sourceMessageId && m.sourceConversationId === live.bot && live.quoted.has(m.sourceMessageId) &&
      !m.lessonKind && !m.pinned && !live.states.get(m.sourceMessageId)?.edited?.includes(m.content)) return false
  const edited = m.sourceMessageId && live.states.get(m.sourceMessageId)?.edited?.includes(m.content)
  if (!edited && live.echoes(m.content)) return false
  if (live.excluded.has(m.content.trim())) return false
  if (m.sourceMessageId && live.protectedIds.has(m.sourceMessageId) && m.sourceConversationId === live.bot &&
      !m.pinned && !live.edited.has(m.id) && (m.type === 'fact' || m.type === 'decision')) return false
  if (m.scope !== 'bot' || !m.dmOnly || !m.sourceMessageId || m.sourceConversationId !== live.bot || m.lessonKind) return true
  return (m.sourceSessionId ?? '') === live.session &&
    (m.pinned || live.edited.has(m.id) || m.type !== 'fact' && m.type !== 'decision')
}

function project(live: Snapshot, query: string, result: ReturnType<CodaCorpus['decide']>) {
  const { rank, cue, linked, kind, visible, promote, trace, mode, tailIndices } = result
  const agenda = cue.map(i => live.bySeq.get(i)!)
  const evidence = rank.filter(i => !cue.includes(i)).slice(0, kind === 'aggregate' ? 8 : 4).map(i => live.bySeq.get(i)!)
  const presentation = new Map<string, string>()
  for (const [seq, record] of live.bySeq) presentation.set(record.id, visible.get(seq)?.user ?? '')
  return {
    bot: live.bot, session: live.session, mode, evidence, agenda, presentation, allowNative: (m: MemoryRecord) => allowNative(live, m), result,
    protectedCount: live.protectedIds.size, visibleCount: live.visible, indexedCount: live.rows.length,
    history: (loaded: readonly ContextTraceMemoryItem[] = []) =>
      conversation(live, new Set(tailIndices.map(i => live.tail[i]!)), loaded),
    hint: reviewEvidence(query, [], [], !!agenda.length),
    spans: (m: MemoryRecord) => trace.filter(t => t.seq === live.seq.get(m.id)),
    check: (chosen: MemoryRecord[]) => promote
      ? reviewEvidence(query, chosen.map(m => live.seq.get(m.id)!), linked, false) : '',
  }
}

// Only the disposable index survives a turn. Rebuild all statistics if a
// prefix changes. A separate reader belongs to each runtime/database.
export class CodaReader {
  private readonly partitions = new Map<string, Partition>()

  private refresh(a: Audience, snapshot: Snapshot) {
    const key = JSON.stringify([a.bot, a.session, a.projectId])
    let entry = this.partitions.get(key)
    this.partitions.delete(key)
    if (!entry || !prefix(entry.rows, snapshot.rows)) entry = { rows: [], index: new CodaCorpus() }
    for (const row of snapshot.rows.slice(entry.rows.length)) {
      if (!entry.index.add(row)) throw new Error('Invalid Coda source')
    }
    entry.rows = snapshot.rows
    if (this.partitions.size >= 2) this.partitions.delete(this.partitions.keys().next().value!)
    this.partitions.set(key, entry)
    return entry.index
  }

  clear() { this.partitions.clear() }

  /** Recent conversation without any recall, for turns that must not load saved memories. */
  recent(service: CeteMemoryService, audience: Omit<Audience, 'active'>) {
    const live = snapshot(service, { ...audience, active: () => true })
    return conversation(live, new Set(live.tail), [])
  }

  observe(service: CeteMemoryService, audience: Audience) {
    if (audience.active()) this.refresh(audience, snapshot(service, audience))
  }

  async prepare(service: CeteMemoryService, scope: Audience & { query: string; signal: AbortSignal },
    encoder?: LocalRecall): Promise<CodaRead | undefined> {
    const { query, signal } = scope
    if (signal.aborted || !scope.active() || !scope.options?.coda && !/\p{Script=Han}/u.test(query) || query.length > 1600 ||
        containsSecretPattern(query)) return
    const start = snapshot(service, scope)
    const index = this.refresh(scope, start)
    if (!start.rows.length && !scope.revision) return
    const coda = scope.options?.coda
    const quotes = start.rows.map(r => start.bySeq.get(r.seq)!)
    if (coda) coda.prepare(service, scope.options!, {
      session: scope.session, quotes, allow: m => allowNative(start, m),
    })
    const paths = await encoder?.paths(quotes, query, signal, true,
      [scope.bot, scope.session]).catch(() => undefined)
    const seqs = (rows: MemoryRecord[]) => rows.flatMap(m => start.seq.get(m.id) ?? [])
    const result = index.decide({
      top: paths?.top, text: query, now: start.now, delivered: start.delivered, tail: start.tail,
      explicitReminders: scope.localSources,
      quiet: scope.proactive === false && opportunity(query) !== 'asked',
      ranked: !paths && coda?.ranking ? seqs(coda.ranking) : undefined,
      dense: seqs(paths?.dense ?? []), bridge: seqs(paths?.bridge ?? []),
    })
    return () => {
      const now = Date.now()
      if (signal.aborted || !scope.active() || now < start.now ||
          new Date(start.now).toDateString() !== new Date(now).toDateString() ||
          version(service, scope) !== start.stamp || coda && !coda.valid(service) ||
          [...start.bySeq.values()].some(m => (m.expiresAtMs ?? Infinity) <= now)) return
      // In-memory adapters without atomic file revisions must re-attest.
      if (!scope.revision) {
        const live = snapshot(service, scope)
        if (live.rows.length !== start.rows.length || !prefix(start.rows, live.rows) ||
            live.delivered.size !== start.delivered.size || [...live.delivered].some(i => !start.delivered.has(i))) return
      }
      return project(start, query, result)
    }
  }
}

/** Older quotes whose value a later explicit correction replaced, using the same rule as recall. */
export function correctedQuotes(service: CeteMemoryService, records: readonly MemoryRecord[]) {
  const result = new Map<string, NonNullable<MemoryRecord['correctedBy']>>()
  const audiences = new Map<string, [string, string, string | undefined]>()
  for (const r of records) {
    if (r.scope === 'bot' && r.dmOnly && r.scopeId && r.sourceMessageId && r.sourceConversationId === r.scopeId) {
      const audience: [string, string, string | undefined] = [r.scopeId, r.sourceSessionId ?? '', r.projectId]
      audiences.set(JSON.stringify(audience), audience)
    }
  }
  for (const [bot, session, projectId] of audiences.values()) {
    const quotes = service.sources.records(bot, Date.now(), session, { id: projectId }).filter(m => m.projectId === projectId).reverse()
    if (!quotes.some(r => /更正|纠正|说错|记错|改正|更新|correction|update/iu.test(r.content))) continue
    const index = new DecisionIndex()
    quotes.forEach((r, seq) => index.add({ seq, at: r.createdAtMs, user: r.content }))
    const retired = new Map<number, Claim[]>()
    for (const claim of index.retired()) retired.set(claim.seq, [...retired.get(claim.seq) ?? [], claim])
    for (const [seq, claims] of retired) {
      const latest = index.replacement(claims.at(-1)!)
      const by = latest && quotes[latest.seq]
      // The page already says it is a correction, so leave out the word that opened it.
      if (by) result.set(quotes[seq]!.id, { id: by.id, content: latest.text.trim().replace(/^(?:更正|纠正|说错|记错|改正|更新)(?:一下|了)?[，,：:\s]*/u, ''),
        spans: claims.map(claim => [claim.start, claim.end]) })
    }
  }
  return result
}
