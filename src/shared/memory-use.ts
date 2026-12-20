import type { MemoryRecord } from './types.ts'
import { readRule } from './lesson-rules.ts'

export type MemoryUse =
  | { action: 'use'; reason: 'agreement' | 'supported' | 'historical' | 'durable' }
  | { action: 'verify'; reason: 'disputed' | 'condition' | 'excerpt' | 'observation' | 'inference' }

export type MemoryGap = { action: 'ask' | 'verify'; reason: 'conflict' | 'current' }

// Applicability is independent of search rank, pinning, and how often a record was loaded.
export function defaultUse(record: MemoryRecord, options: {
  conditional?: boolean; truncated?: boolean; consolidated?: boolean; supported?: boolean
} = {}): MemoryUse {
  if (options.truncated) return { action: 'verify', reason: 'excerpt' }
  if (options.conditional ?? (record.lessonKind && readRule(record.content).exceptions.length)) {
    return { action: 'verify', reason: 'condition' }
  }
  if (options.consolidated) return options.supported
    ? { action: 'use', reason: 'supported' } : { action: 'verify', reason: 'inference' }
  if (record.lessonKind === 'rework') return options.supported || record.supportCount
    ? { action: 'use', reason: 'supported' } : { action: 'verify', reason: 'inference' }
  if (record.type === 'fact') return { action: 'verify', reason: 'observation' }
  if (record.type === 'summary') return { action: 'verify', reason: 'inference' }
  if (options.supported || record.supportCount) return { action: 'use', reason: 'supported' }
  return { action: 'use', reason: 'agreement' }
}
