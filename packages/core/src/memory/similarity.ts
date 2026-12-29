import type { DatabaseSync } from 'node:sqlite'
import type { MemoryScope } from '@cete/contracts/types.ts'

/** Compare new text with what the same audience already has saved or waiting. */
export function matchSaved(db: DatabaseSync, scope: MemoryScope, scopeId: string | undefined, content: string, lessonSource?: string, dmOnly = false, projectId?: string): 'same' | 'similar' | { id: string; content: string } | undefined {
  const normalize = (s: string) => s.replace(/[\s，。！？、；：“”‘’（）()\[\]【】,.!?;:'"-]+/g, '').toLowerCase()
  const bigrams = (s: string): Set<string> => {
    const set = new Set<string>()
    for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2))
    return set
  }
  const norm = normalize(content)
  if (!norm) return
  const normGrams = bigrams(norm)
  // Exact equality must not depend on the size or ordering of the fuzzy shortlist.
  const visible = `scope = ? AND scope_id IS ? AND status IN ('active','pending')
    AND dm_only = ? AND (expires_at_ms IS NULL OR expires_at_ms > ?)
    AND (lesson_kind IS NULL AND ? IS NULL OR source_conversation_id = ?)`
  const params = [scope, scopeId ?? null, Number(dmOnly), Date.now(), lessonSource ?? null, lessonSource ?? null]
  // The same words already count here when the whole scope has them. Only wording of the same project is compared further.
  if (db.prepare(`SELECT 1 FROM memories WHERE ${visible} AND (project_id IS NULL OR project_id = ?) AND content = ? LIMIT 1`)
    .get(...params, projectId ?? '', content.trim())) return 'same'
  if (lessonSource) return
  const rows = db.prepare(`SELECT id, content, status FROM memories WHERE ${visible} AND project_id IS ? LIMIT 200`)
    .all(...params, projectId ?? null) as Array<{ id: string; content: string; status: string }>
  const similar = rows.filter(r => {
    const existing = normalize(r.content)
    if (!existing) return false
    if (existing === norm) return true
    if (norm.length >= 8 && (existing.includes(norm) || norm.includes(existing))) return true
    if (normGrams.size >= 4) {
      const exGrams = bigrams(existing)
      let overlap = 0
      for (const g of normGrams) if (exGrams.has(g)) overlap++
      const union = normGrams.size + exGrams.size - overlap
      if (union > 0 && overlap / union >= 0.55) return true
    }
    return false
  })
  const [only] = similar
  if (only && similar.length === 1 && only.status === 'active') return { id: only.id, content: only.content }
  return similar.length ? 'similar' : undefined
}
