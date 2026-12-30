import type { MemoryRecord, MemoryType } from './types.ts'

/**
 * One folder people work in. Agents and rooms share it, together with its notes. The id outlives the
 * path, so sessions and memories stay attached when the folder is moved.
 */
export interface ProjectRecord {
  id: string
  cwd: string
  createdAtMs: number
  /** Missing when the project was removed from the recent list. */
  openedAtMs?: number
}

export interface ProjectNotes {
  notes: string
  /** Versions agents and rooms wrote separately before notes were shared. Saving replaces them. */
  copies?: ProjectNotesCopy[]
}

export interface ProjectNotesCopy {
  targetId: string
  notes: string
}

export type ProjectPayload =
  | { action: 'open'; cwd: string; targetId?: string }
  | { action: 'hide'; id: string; targetId?: string }
  | { action: 'move'; id: string; cwd: string }
  | ({ action: 'notes' } & ProjectNotesPayload)

export interface ProjectNotesPayload {
  id: string
  /** Whose version to show while the separate ones have not been merged. */
  targetId: string
  notes?: string
  /** The text the edit started from. */
  expected?: string
}

type Audience = Pick<MemoryRecord, 'scope' | 'dmOnly'>

/** Only memory that stays in one room or one direct chat can belong to a project. The rest travels between them. */
export function canBelongToProject(memory: Audience) {
  return memory.scope === 'room' || (memory.scope === 'bot' && Boolean(memory.dmOnly))
}

/** What is decided while working on a project counts there. Preferences describe the user, not the project. */
export function defaultProject(memory: Audience & { type?: MemoryType }, projectId?: string) {
  return canBelongToProject(memory) && memory.type !== 'preference' ? projectId : undefined
}
