import { quotesOf } from '@cete/contracts/quote.ts'
import { containsSecretPattern } from '@cete/contracts/secret-patterns.ts'
import type { ContextTraceMemoryItem, MemoryRecord, MessageRecord } from '@cete/contracts/types.ts'
import { Atlas, type Passage } from './atlas.ts'
import { opportunity } from './atlas-contribution.ts'
import { reviewEvidence } from './atlas-evidence.ts'
import { DecisionIndex, type Claim } from './atlas-decision.ts'
import type { LocalRecall } from './hybrid.ts'
import type { CeteMemoryService } from './service.ts'

type Audience = {
  bot: string
  session: string
  history: () => MessageRecord[]
  active: () => boolean
  revision?: () => string | undefined
  beforeSeq?: number
  afterSeq?: number
  window?: number
  proactive?: boolean
}
type Snapshot = ReturnType<typeof snapshot>
type Partition = { rows: Passage[]; index: Atlas }
type Turn = { recorded: boolean; user?: string; assistant?: string; messages: MessageRecord[] }
export type AtlasRead = () => ReturnType<typeof project> | undefined

/** The user limited this answer to the material in the message, or refused history outright. */
export function refusesHistory(text: string) {
  return /(?:不要|不用|不准|别|禁止).{0,5}(?:历史|记忆)|(?:仅|只)(?:按|根据|用|看|基于)(?:本次|本轮|以下|下面|这[段条次])/u.test(text)
}

// From journal-recall. Only a user can supply a personal fact.
export function personalSource(m: MessageRecord, bot: string, now: number) {
  return m.status === 'done' && m.role === 'user' && m.timestampMs <= now &&
    (!('conversationId' in m) || m.conversationId === bot) && !m.dmFromBotId &&
    !m.handoffObjective && !m.reviewTaskId && !m.sharedDecisionRefs?.length && !m.outdatedBasis &&
    !m.steps?.length && !m.attachments?.length && !!m.text.trim() && m.text.trim().length <= 800 &&
    !containsSecretPattern(m.text)
}

function version(service: CeteMemoryService, audience: Audience) {
  return JSON.stringify([audience.revision?.(), service.sources.version()])
}

// Same wording the frozen decision module treats as confidential.
const confidential = /保密|别.{0,4}(?:提起|外传|告诉|说出去)|不(?:想|要|准).{0,4}(?:提起|公开|外传|告诉)|仅限私聊/u
const revision = /更正|纠正|说错|记错|改正|改成|改到|改为|改在|改期|推迟|延期|提前到|取消|作废|不再/u
const PLACEHOLDER = '(This message is already listed in this turn’s memory or was corrected by a later message.)'

function pairs(text: string) {
  const keys = new Set<string>()
  for (const [word] of text.matchAll(/[\p{Script=Han}]+/gu)) for (let i = 1; i < word.length; i++) keys.add(word.slice(i - 1, i + 1))
  return keys
}
const values = (text: string) => text.match(/\d+(?:\.\d+)?|[零一二两三四五六七八九十百千万]{2,}/gu) ?? []

/** Values in an older quote that a later saved correction on the same subject no longer contains. */
function retiredValues(text: string, seq: number, revisions: Passage[]) {
  const keys = pairs(text)
  const later = revisions.filter(r => r.seq > seq && [...pairs(r.user)].filter(k => keys.has(k)).length >= 2)
  return { corrected: later.length > 0, values: later.length ? values(text).filter(v => !later.some(r => r.user.includes(v))) : [] }
}

function snapshot(service: CeteMemoryService, audience: Audience) {
  const now = Date.now()
  const { bot, session } = audience
  const stamp = version(service, audience)
  const records = service.sources.records(bot, now, session)
  const protectedIds = service.sources.protectedIds(bot, session)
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
      withheldTurn = !!state?.withheld || !!state?.edited?.some(content => content !== m.text.trim()) ||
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
    if (!group && m.seq <= floor) continue
    if (!personalSource(m, bot, now)) continue
    visible++
    if (!group) continue
    // Editing a saved note detaches its agreement membership. Existing
    // approved summaries can also carry a source ID without being quotes.
    const text = m.text.trim()
    for (const r of group) {
      if (r.content !== text && !service.agreements.has(r.id)) edited.add(r.id)
    }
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
  const revisions = rows.filter(r => revision.test(r.user))
  // A reply may repeat what it was given. Drop it once that memory is gone, edited or corrected, or if it was told in confidence.
  const citesCurrent = (m: MessageRecord) => (m.contextTrace?.loadedMemories ?? []).every(ref =>
    (ref.sourceIds ?? [ref.id]).every(id => {
      const record = cited.get(id)
      if (!record || confidential.test(record.content) || !ref.sourceIds && record.updatedAtMs > m.timestampMs && !unchanged(ref, record)) return false
      return !retiredValues(record.content, seq.get(id) ?? Infinity, revisions).values.some(v => m.text.includes(v))
    }))
  const turns: Turn[] = []
  let retired: string[] = []
  let repeated = false
  for (const { message: m, recorded } of messages) {
    // A repeat of a withdrawn message takes its reply with it.
    if (m.role === 'user') repeated = withheldText.has(m.text.trim())
    if (repeated || withheldText.has(m.text.trim())) continue
    const hidden = recorded || excluded.has(m.text.trim())
    if (m.role === 'user') {
      const row = quoted.get(m.id)
      const stale = row ? retiredValues(row.user, row.seq, revisions) : undefined
      retired = stale?.values ?? []
      turns.push({ recorded: hidden, user: m.text, messages: [stale?.corrected ? { ...m, text: PLACEHOLDER } : m] })
      continue
    }
    if (!citesCurrent(m) || retired.some(v => m.text.includes(v))) continue
    const last = turns.at(-1)
    if (!last || last.messages.at(-1)!.seq + 1 !== m.seq) {
      turns.push({ recorded: true, messages: [m] })
      continue
    }
    if (!hidden) last.assistant = m.text
    last.messages.push(m)
  }
  const tail = turns.filter((t): t is Turn & { user: string } => !t.recorded && t.user !== undefined)
  return { stamp, now, rows, bySeq, seq, delivered, edited, excluded, turns, tail, visible, bot, session, protectedIds }
}

function unchanged(ref: ContextTraceMemoryItem, record: MemoryRecord) {
  const flat = record.content.replace(/\s+/gu, ' ').trim()
  return ref.preview.endsWith('…') ? flat.startsWith(ref.preview.slice(0, -1)) : flat === ref.preview ||
    !!ref.atlas && flat.includes(ref.preview)
}

/** The live window for one request. A quote delivered as memory is not repeated here. */
function conversation(live: Snapshot, kept: ReadonlySet<Turn>, loaded: readonly ContextTraceMemoryItem[]) {
  const delivered = new Map(loaded.flatMap(ref => ref.atlas ? [[ref.atlas.messageId, ref.atlas.spans] as const] : []))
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
  return a.length <= b.length && a.every(({ seq, at, user }, i) =>
    b[i]!.seq === seq && b[i]!.at === at && b[i]!.user === user)
}

function project(live: Snapshot, query: string, result: ReturnType<Atlas['decide']>) {
  const { rank, cue, linked, kind, visible, promote, trace, mode, tailIndices } = result
  const agenda = cue.map(i => live.bySeq.get(i)!)
  const evidence = rank.filter(i => !cue.includes(i)).slice(0, kind === 'aggregate' ? 8 : 4).map(i => live.bySeq.get(i)!)
  const presentation = new Map<string, string>()
  for (const [seq, record] of live.bySeq) presentation.set(record.id, visible.get(seq)?.user ?? '')
  const allowNative = (m: MemoryRecord) => {
    if (live.excluded.has(m.content.trim())) return false
    if (m.sourceMessageId && live.protectedIds.has(m.sourceMessageId) && m.sourceConversationId === live.bot &&
        !m.pinned && !live.edited.has(m.id) && (m.type === 'fact' || m.type === 'decision')) return false
    if (m.scope !== 'bot' || !m.dmOnly || !m.sourceMessageId || m.sourceConversationId !== live.bot || m.lessonKind) return true
    return (m.sourceSessionId ?? '') === live.session &&
      (m.pinned || live.edited.has(m.id) || m.type !== 'fact' && m.type !== 'decision')
  }
  return {
    bot: live.bot, session: live.session, mode, evidence, agenda, presentation, allowNative, result,
    visibleCount: live.visible, indexedCount: live.rows.length,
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
export class AtlasReader {
  private readonly partitions = new Map<string, Partition>()

  private refresh(a: Audience, snapshot: Snapshot) {
    const key = JSON.stringify([a.bot, a.session])
    let entry = this.partitions.get(key)
    this.partitions.delete(key)
    if (!entry || !prefix(entry.rows, snapshot.rows)) entry = { rows: [], index: new Atlas() }
    for (const row of snapshot.rows.slice(entry.rows.length)) {
      if (!entry.index.add(row)) throw new Error('Invalid Atlas source')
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
    encoder?: LocalRecall): Promise<AtlasRead | undefined> {
    const { query, signal } = scope
    if (signal.aborted || !scope.active() || !/\p{Script=Han}/u.test(query) || query.length > 1600 ||
        containsSecretPattern(query)) return
    const start = snapshot(service, scope)
    const index = this.refresh(scope, start)
    if (!start.rows.length && !scope.revision) return
    const paths = await encoder?.paths([...start.bySeq.values()], query, signal, true,
      [scope.bot, scope.session]).catch(() => undefined)
    const seqs = (rows: MemoryRecord[]) => rows.flatMap(m => start.seq.get(m.id) ?? [])
    const result = index.decide({
      top: paths?.top, text: query, now: start.now, delivered: start.delivered, tail: start.tail,
      quiet: scope.proactive === false && opportunity(query) !== 'asked',
      dense: seqs(paths?.dense ?? []), bridge: seqs(paths?.bridge ?? []),
    })
    return () => {
      const now = Date.now()
      if (signal.aborted || !scope.active() || now < start.now ||
          new Date(start.now).toDateString() !== new Date(now).toDateString() ||
          version(service, scope) !== start.stamp ||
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
  const audiences = new Map<string, [string, string]>()
  for (const r of records) {
    if (r.scope === 'bot' && r.dmOnly && r.scopeId && r.sourceMessageId && r.sourceConversationId === r.scopeId) {
      const audience: [string, string] = [r.scopeId, r.sourceSessionId ?? '']
      audiences.set(JSON.stringify(audience), audience)
    }
  }
  for (const [bot, session] of audiences.values()) {
    const quotes = service.sources.records(bot, Date.now(), session).reverse()
    if (!quotes.some(r => /更正|纠正|说错|记错|改正|更新/u.test(r.content))) continue
    const index = new DecisionIndex()
    quotes.forEach((r, seq) => index.add({ seq, at: r.createdAtMs, user: r.content }))
    const retired = new Map<number, Claim[]>()
    for (const claim of index['superseded']) retired.set(claim.seq, [...retired.get(claim.seq) ?? [], claim])
    for (const [seq, claims] of retired) {
      const latest = index['live'].get(claims.at(-1)!.binding!)
      const by = latest && quotes[latest.seq]
      // The page already says it is a correction, so leave out the word that opened it.
      if (by) result.set(quotes[seq]!.id, { id: by.id, content: latest.text.trim().replace(/^(?:更正|纠正|说错|记错|改正|更新)(?:一下|了)?[，,：:\s]*/u, ''),
        spans: claims.map(claim => [claim.start, claim.end]) })
    }
  }
  return result
}
