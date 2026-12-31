import { containsSecretPattern } from '@cete/contracts/secret-patterns.ts'
import { AtlasCalendar, conversationalTail } from './atlas-calendar.ts'
import { DecisionIndex } from './atlas-decision.ts'
import { AtlasEvidence } from './atlas-evidence.ts'

export interface Passage {
  seq: number
  at: number
  user: string
  assistant?: string
  referenced?: boolean
  correctedBy?: number
}
type Link = { seq: number; strength: number }
export interface AtlasQuery {
  text: string
  now: number
  ranked?: number[]
  dense?: number[]
  bridge?: number[]
  delivered?: Set<number>
  quiet?: boolean
  explicitReminders?: boolean
  tail?: readonly Pick<Passage,'user'|'assistant'>[]
  top?: number
}
const DAY = 86400000
function day(at: number) { return new Date(at).setHours(0, 0, 0, 0) }
function terms(text: string) {
  const words = new Map<string, number>()
  function add(k: string) { words.set(k, (words.get(k) ?? 0) + 1) }
  for (const [s] of text.toLowerCase().matchAll(/[\p{Script=Han}]+|[a-z0-9]+/gu)) {
    if (/^[a-z0-9]/u.test(s)) add(s)
    else for (let i = 0; i < s.length; i++) {
      add(s[i]!)
      if (i) add(s.slice(i - 1, i + 1))
    }
  }
  return words
}

// A scope owns a single ordered prefix. Rebuild on an edit, withdrawal or
// audience change. Neither corpus statistics nor lifecycle state are shared.
export class Atlas {
  private readonly docs = new Map<number, Passage>()
  private readonly postings = new Map<string, Link[]>()
  private readonly calendar = new AtlasCalendar()
  private readonly decisions = new DecisionIndex()
  private readonly evidence = new AtlasEvidence()
  private readonly ids: number[] = []
  private readonly positions = new Map<number, number>()
  private readonly dates = new Map<number, number[]>()
  private lastAt = -Infinity
  private lengths = 0
  add(row: Passage) {
    if (!Number.isSafeInteger(row.seq) || !Number.isFinite(row.at) || !row.user.trim() ||
        containsSecretPattern(row.user) || (row.assistant && containsSecretPattern(row.assistant))) return false
    if (row.seq <= (this.ids.at(-1) ?? -Infinity) || row.at < this.lastAt) throw new Error('Unordered history')
    const { seq, user, at } = row
    this.lastAt = at
    this.positions.set(seq, this.ids.length)
    this.ids.push(seq)
    this.docs.set(seq, { ...row })
    const date = day(at)
    const group = this.dates.get(date) ?? []
    group.push(seq)
    this.dates.set(date, group)
    this.lengths += user.length + (row.assistant?.length ?? 0)
    const tokens = terms(user)
    for (const [k, n] of terms(row.assistant?.slice(0, 320) ?? '')) {
      tokens.set(k, (tokens.get(k) ?? 0) + 0.82 * n)
    }
    for (const [k, tf] of tokens) {
      const list = this.postings.get(k) ?? []
      list.push({ seq, strength: tf })
      this.postings.set(k, list)
    }
    this.calendar.ingest(row)
    this.evidence.add(row)
    this.decisions.add(row)
    return true
  }

  decide(q: AtlasQuery) {
    const found = this.search(q)
    return { ...found, tailIndices:conversationalTail(q), ...this.decisions.decide(q,found) }
  }

  search(q: AtlasQuery) {
    if (q.now < this.lastAt || !Number.isFinite(q.now)) throw new Error('Future history')
    const dueSpans=new Map<number,string[]>()
    const cue = this.calendar.due(q,dueSpans)
    if (q.ranked) {
      const lexical = q.ranked
      const evidence = this.evidence.join(q.text, lexical, [])
      for (const row of this.docs.values()) {
        if (row.correctedBy !== undefined && lexical.includes(row.correctedBy) && !evidence.rank.includes(row.seq)) evidence.rank.push(row.seq)
      }
      return { cue, dueSpans, recent: [], lexical, ...evidence }
    }
    const score = new Map<number, number>()
    const coarse = new Map<number, number>()
    const query = terms(q.text)
    const recent = this.ids.slice(-6).reverse()
    const age = (seq: number) => (q.now - this.docs.get(seq)!.at) / DAY
    const past = /之前|过去|上[个月周次]|那[次天年时]|还记得|当时|以前|原来|曾经|去年|一共|总共|最早|当初/u.test(q.text)
    for (const k of query.keys()) {
      const post = this.postings.get(k)
      if (!post) continue
      const weight = Math.log((this.ids.length + 1) / (post.length + 0.5))
      const avg = this.lengths / this.ids.length
      for (const { seq, strength } of post) {
        const r = this.docs.get(seq)!
        const size = r.user.length + (r.assistant?.length ?? 0)
        const contribution = weight * strength / (strength + 0.375 + 1.125 * size / avg)
        coarse.set(seq, (coarse.get(seq) ?? 0) + contribution)
        score.set(seq, (score.get(seq) ?? 0) + weight * contribution)
      }
    }
    const top = [...coarse].sort((a,b) => b[1] - a[1]).slice(0,160).map(([i]) => i)
    for (const i of top) score.set(i, score.get(i)! * (1 + (past ? 0.6 : 2) / (1 + age(i))))
    top.sort((a,b) => score.get(b)! - score.get(a)!)
    const adjusted = new Map<number, number>()
    const keys = new Map<number, Set<string>>()
    const localDf = new Map<string, number>()
    for (const i of top.slice(0,64)) {
      const grams = new Set([...terms(this.docs.get(i)!.user).keys()].filter(k => k.length > 1))
      keys.set(i, grams)
      for (const k of grams) localDf.set(k,(localDf.get(k) ?? 0) + 1)
    }
    for (const [pos,i] of top.entries()) {
      let specificity = 0
      for (const k of keys.get(i) ?? []) if (query.has(k)) specificity += Math.log(1 + 64 / localDf.get(k)!)
      const base = (1 + specificity / (4 + specificity)) / (4 + pos)
      adjusted.set(i,Math.max(adjusted.get(i) ?? 0, base))
      if (pos >= 16) continue
      for (const gap of [1,-1,2,-2]) {
        const near = this.ids[this.positions.get(i)! + gap]
        if (near === undefined || Math.abs(this.docs.get(near)!.at - this.docs.get(i)!.at) > 1500000) continue
        const grams = keys.get(near) ?? new Set(terms(this.docs.get(near)!.user).keys())
        const common = [...keys.get(i)!].filter(k => grams.has(k) && localDf.get(k)! <= 4)
        if (common.length >= 2 || (common.length && common.some(t => query.has(t)))) {
          adjusted.set(near,Math.max(adjusted.get(near) ?? 0,base * 0.62))
        } else if (pos < 3 && gap === 1 && specificity) {
          adjusted.set(near,Math.max(adjusted.get(near) ?? 0,base * 0.48))
        }
      }
    }
    const lexical = [...adjusted].sort((a,b) => b[1] - a[1]).slice(0,48).map(([i]) => i)
    const ranks = new Map<number, number>()
    const vote = (ids: number[], w: number) => ids.forEach((id,j) => {
      if (this.docs.has(id)) ranks.set(id,(ranks.get(id) ?? 0) + w / (30 + j))
    })
    vote(lexical,1.08)
    vote(q.dense ?? [],1)
    vote(q.bridge ?? [],0.18)
    const date = /(?:(\d{4})年)?(\d{1,2})月(\d{1,2})[日号]?/u.exec(q.text)
    if (date) {
      const now = new Date(q.now)
      const target = new Date(Number(date[1] ?? now.getFullYear()), Number(date[2]) - 1, Number(date[3]))
      if (!date[1] && target.getTime() > q.now) target.setFullYear(target.getFullYear()-1)
      const ids = this.dates.get(+target) ?? []
      vote([...ids].sort((a,b) => (score.get(b) ?? 0) - (score.get(a) ?? 0)).slice(0,8), 1.5)
    }
    const fused = [...ranks].sort((a,b) => b[1] - a[1]).map(([i]) => i)
    const leaders = [...new Set([...fused.slice(0,5), ...lexical.slice(0,8), ...fused])].slice(0,12)
    const nearby: number[] = []
    for (const i of leaders) {
      for (const delta of [1,-1]) {
        const neighbor = this.ids[this.positions.get(i)! + delta]
        if (neighbor !== undefined && !leaders.includes(neighbor) &&
            Math.abs(this.docs.get(i)!.at - this.docs.get(neighbor)!.at) <= 900000) nearby.push(neighbor)
      }
    }
    const rank = [...new Set([...leaders, ...nearby.slice(0,4), ...fused])].slice(0,48)
    const tail = this.lengths / Math.max(1,this.ids.length) < 100 ? 6 : 2
    return { cue, dueSpans, recent: recent.slice(0,tail), lexical, ...this.evidence.join(q.text,rank,q.dense ?? []) }
  }
}
