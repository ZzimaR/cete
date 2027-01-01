import { isAbsolute } from 'node:path'
import type { MemoryRecord } from '@cete/contracts/types.ts'
import { containsSecretPattern } from '@cete/contracts/secret-patterns.ts'
import { fingerprint } from '../learning/feedback.ts'
import type { MemoryAudience } from '../records.ts'
import type { CeteMemoryService } from '../service.ts'

// Equal-weight reciprocal rank fusion. Keep the lexical order on exact ties.
export function fuseRanks(lexical: string[], dense: string[]) {
  const scores = new Map<string, { score: number; best: number }>()
  for (const list of [lexical, dense]) {
    list.forEach((id, i) => {
      const prev = scores.get(id)
      scores.set(id, { score: (prev?.score ?? 0) + 1 / (61 + i), best: Math.min(i, prev?.best ?? i) })
    })
  }
  return [...scores].sort(([, a], [, b]) => b.score - a.score || a.best - b.best).map(([id]) => id)
}

type Encode = (text: string) => Promise<Float32Array>
type Extractor = {
  (text: string, options: { pooling: 'cls'; normalize: true }): Promise<{ data: Float32Array }>
  dispose(): Promise<unknown>
}

async function loadBge(directory: string): Promise<Extractor> {
  // Optional peer, resolved by the host, never from the model directory.
  const peer = '@huggingface/transformers'
  const { pipeline } = await import(peer)
  return pipeline('feature-extraction', directory, {
    device: 'cpu', dtype: 'q8', local_files_only: true, session_options: { intraOpNumThreads: 2 },
  })
}

const capacity = 16_384

export class LocalRecall {
  private readonly vectors = new Map<string, Float32Array>()
  private stopped = false

  private readonly encode: Encode
  private readonly close?: () => void

  constructor(encode: Encode, close?: () => void) {
    this.encode = encode
    this.close = close
  }

  static configured() {
    const directory = process.env.CETE_BGE_ZH_DIR?.trim()
    if (!directory || !isAbsolute(directory)) return
    let model: Promise<Extractor> | undefined
    return new LocalRecall(async text => {
      const extract = await (model ??= loadBge(directory).catch(error => {
        process.emitWarning('Cete local recall unavailable. Check CETE_BGE_ZH_DIR and @huggingface/transformers.')
        throw error
      }))
      const result = await extract(text, { pooling: 'cls', normalize: true })
      return result.data
    }, () => { void model?.then(m => m.dispose()).catch(() => {}) })
  }

  dispose() {
    this.stopped = true
    this.vectors.clear()
    this.close?.()
  }

  // Cache only content-addressed vectors. Rebuild the allowed corpus from
  // live SQL each time. Never search a global index and filter afterwards.
  async search(service: CeteMemoryService, scope: MemoryAudience, query: string, signal: AbortSignal) {
    if (this.stopped || signal.aborted || !/\p{Script=Han}/u.test(query) || containsSecretPattern(query)) return []
    const records = service.scoped.recent(scope, capacity + 1)
    if (!records.length || records.length > capacity) return []
    const held = service.pendingChangeIds(records)
    const paths = await this.paths(records.filter(m => !held.has(m.id)), query, signal, false,
      [scope.botId, scope.roomId, scope.conversationId, scope.privateSession, scope.projectId])
    return paths?.dense.slice(0, 8) ?? []
  }

  async paths(records: MemoryRecord[], query: string, signal: AbortSignal, expand = true, audience: unknown[] = []) {
    if (this.stopped || signal.aborted || !records.length || records.length > capacity ||
        !/\p{Script=Han}/u.test(query) || containsSecretPattern(query)) return
    const until = performance.now() + 350
    const q = await this.encode('为这个句子生成表示以用于检索相关文章：' + query)
    const results: Array<{ record: MemoryRecord; score: number; vector: Float32Array }> = []
    for (const record of records) {
      // Bound cold indexing across turns. A partial index must never vote.
      if (signal.aborted || this.stopped || performance.now() > until) return
      if (containsSecretPattern(record.content)) continue
      const key = fingerprint([audience, record.id, record.updatedAtMs, record.content])
      let vector = this.vectors.get(key)
      if (!vector) {
        vector = await this.encode(record.content)
        if (this.stopped || signal.aborted) return
        if (this.vectors.size >= capacity) this.vectors.delete(this.vectors.keys().next().value!)
        this.vectors.set(key, vector)
      }
      if (!q.length || vector.length !== q.length) return
      let score = 0
      for (let i = 0; i < q.length; i++) score += q[i]! * vector[i]!
      if (Number.isFinite(score)) results.push({ record, score, vector })
    }
    if (!results.length || signal.aborted || this.stopped) return
    results.sort((a, b) => b.score - a.score)
    const dense = results.slice(0, 16).map(r => r.record)
    const top = results[0]!.score
    const bridge: MemoryRecord[] = []
    if (expand) {
      const anchor = results[0]!.vector
      for (const row of results) {
        let neighbor = 0
        for (let j = 0; j < anchor.length; j++) neighbor += anchor[j]! * row.vector[j]!
        row.score = 0.6 * row.score + 0.4 * neighbor
      }
      bridge.push(...results.sort((a, b) => b.score - a.score).slice(0, 12).map(r => r.record))
    }
    return { dense, top, bridge }
  }
}

// Only unchanged, still-visible rows can join the shortlist after inference.
export function hybridCandidates(service: CeteMemoryService, scope: MemoryAudience,
  lexical: MemoryRecord[], dense: MemoryRecord[]) {
  if (!dense.length) return lexical
  const fresh = service.scoped.recent(scope, dense.length, dense.map(m => m.id))
  const valid = dense.filter(m => fresh.some(r => r.id === m.id &&
    r.updatedAtMs === m.updatedAtMs && r.content === m.content))
  const rows = new Map([...valid, ...lexical].map(m => [m.id, m]))
  const ids = fuseRanks(lexical.slice(0, 8).map(m => m.id), valid.map(m => m.id))
  return [...ids.map(id => rows.get(id)!), ...lexical.slice(8)]
}
