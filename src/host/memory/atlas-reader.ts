import { containsSecretPattern } from '../../shared/secret-patterns.ts'
import type { MemoryRecord, MessageRecord } from '../../shared/types.ts'
import { Atlas, type Passage } from './atlas.ts'
import { opportunity } from './atlas-contribution.ts'
import { reviewEvidence } from './atlas-evidence.ts'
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
export type AtlasRead = () => ReturnType<typeof project> | undefined

// From journal-recall. Only a user can supply a personal fact.
export function personalSource(m: MessageRecord, bot: string, now: number) {
  return m.status === 'done' && m.role === 'user' && m.timestampMs <= now &&
    (!('conversationId' in m) || m.conversationId === bot) && !m.dmFromBotId &&
    !m.handoffObjective && !m.reviewTaskId && !m.sharedDecisionRefs?.length && !m.outdatedBasis &&
    !m.steps?.length && !m.attachments?.length && !!m.text.trim() && m.text.trim().length <= 800 &&
    !containsSecretPattern(m.text)
}

function version(service: CeteMemoryService, audience: Audience) {
  return JSON.stringify([audience.revision?.(), service.evidenceVersion()])
}

function snapshot(service: CeteMemoryService, audience: Audience) {
  const now = Date.now()
  const { bot, session } = audience
  const stamp = version(service, audience)
  const records = service.evidenceRecords(bot, now, session)
  const protectedIds = service.protectedSources(bot, session)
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
  let visible = 0
  const before = audience.beforeSeq ?? (history.at(-1)?.seq ?? 0) + 1
  // Restrict first, then filter. Removing a saved message must not pull
  // an older unsaved turn back across the active window or checkpoint.
  const floor = Math.max(audience.afterSeq ?? 0, before - (audience.window ?? 0))
  const recent: MessageRecord[] = []
  let protectedTurn = false
  for (const m of history) {
    if (m.seq >= before || m.timestampMs > now) continue
    if (m.role === 'user') protectedTurn = protectedIds.has(m.id)
    const loaded = m.contextTrace?.loadedMemories ?? []
    if (m.role === 'bot' && m.status === 'done' && m.senderId === bot &&
        new Date(now).toDateString() === new Date(m.timestampMs).toDateString()) {
      for (const ref of loaded) {
        const id = seq.get(ref.id)
        if (id !== undefined) delivered.add(id)
      }
    }
    // Neither the chat window nor an old model answer is a second copy
    // of the memory bank. The remaining live window is transient only.
    if (m.seq > floor && !protectedTurn && !loaded.length && !m.dmFromBotId &&
        !(m.replyTo && protectedIds.has(m.replyTo.messageId)) &&
        !m.reviewTaskId && !m.handoffObjective && !m.outdatedBasis && m.status === 'done' &&
        (m.role === 'user' || m.senderId === bot)) recent.push(m)
    const group = sources.get(m.id)
    if (!group && m.seq <= floor) continue
    if (!personalSource(m, bot, now)) continue
    visible++
    if (!group) continue
    // Editing a saved note detaches its agreement membership. Existing
    // approved summaries can also carry a source ID without being quotes.
    const text = m.text.trim()
    for (const r of group) {
      if (r.content !== text && !service.isAgreement(r.id)) edited.add(r.id)
    }
    const record = group.find(r => r.content === text)
    if (!record) continue
    bySeq.set(m.seq, record)
    seq.set(record.id, m.seq)
    rows.push({ seq: m.seq, at: m.timestampMs, user: record.content })
    excluded.add(record.content.trim())
    for (const part of record.content.split(/(?<=[。！？!?；;\n])/u)) if (part.trim()) excluded.add(part.trim())
  }
  const messages = audience.window && audience.window > 1 ? recent.slice(1 - audience.window) : []
  const tail: Array<{ user: string; assistant?: string; messages: MessageRecord[] }> = []
  for (const m of messages) {
    if (excluded.has(m.text.trim())) continue
    if (m.role === 'user') tail.push({ user: m.text, messages: [m] })
    else {
      const last = tail.at(-1)
      if (last && last.messages.at(-1)!.seq + 1 === m.seq) {
        last.assistant = m.text
        last.messages.push(m)
      }
    }
  }
  return { stamp, now, rows, bySeq, seq, delivered, edited, excluded, tail, visible, bot, session, protectedIds }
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
    history: tailIndices.flatMap(i => live.tail[i]!.messages),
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
