import type { DesktopSettings } from '../../../src/shared/desktop.ts'

export type TraySummary = {
  provider: string; input: number; cached: number; output: number; active: number; tasks: number; unread: number
}

export type Command =
  | { kind: 'overview' }
  | { kind: 'configure'; settings: DesktopSettings; keys: Record<string, string> }
  | { kind: 'request'; id: number; url: string; contentType: string; method: string; body?: Uint8Array }
  | { kind: 'cancel'; id: number }
  | { kind: 'check-exit' }
  | { kind: 'stop' }

export type Reply =
  | { kind: 'overview'; summary?: TraySummary }
  | { kind: 'ready' }
  | { kind: 'activity'; busy: boolean }
  /** An agent cannot continue without the user. The answer comes through the workbench. */
  | { kind: 'attention'; name: string; path?: string }
  | { kind: 'response'; id: number; status: number; headers: Record<string, string> }
  | { kind: 'chunk'; id: number; value: Uint8Array }
  | { kind: 'end'; id: number }
  | { kind: 'error'; id: number }
  | { kind: 'notify'; event: 'turn-finished' }
