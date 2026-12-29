import type { MemoryRecord } from './types.ts'
import { readRule, type LessonException } from './lesson-rules.ts'

export type MemorySource = Pick<MemoryRecord, 'id' | 'updatedAtMs'>
export interface Finding {
  id: string
  kind: 'merge' | 'conflict'
  text: string
  sources: MemorySource[]
}

export interface ConsolidationCheck {
  taskId: string
  ownerId: string
  outcome: 'supported' | 'challenged'
  atMs: number
}

export interface Consolidation {
  checks?: ConsolidationCheck[]
  id: string
  sources: MemorySource[]
  summary: string
}

export const MAX_SOURCES = 6
export const MAX_SUMMARY = 320

// Keep shared room knowledge, private DMs and a member's room-bound
// experience separate. Global preferences and portable roles stay explicit.
export function consolidationScope(m: MemoryRecord) {
  if (!m.scopeId || m.pinned || m.status !== 'active' || (m.expiresAtMs ?? Infinity) <= Date.now()) return
  const project = m.projectId ? [m.projectId] : []
  if (m.scope === 'room') return JSON.stringify(['room', m.scopeId, ...project])
  if (m.scope !== 'bot') return
  if (m.dmOnly) return JSON.stringify(['dm', m.scopeId, ...project])
  if (m.lessonKind && m.sourceConversationId) return JSON.stringify(['member', m.scopeId, m.sourceConversationId])
}

export function collectExceptions(records: MemoryRecord[]) {
  const actions = new Map<string, string>()
  const exceptions: LessonException[] = []
  for (const record of records) {
    for (const e of readRule(record.content).exceptions) {
      if (actions.has(e.when)) {
        if (actions.get(e.when) !== e.action) return
        continue
      }
      actions.set(e.when, e.action)
      exceptions.push(e)
    }
  }
  return exceptions
}
