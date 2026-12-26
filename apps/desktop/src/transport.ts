import type { DesktopSettings } from '../../../src/shared/desktop.ts'

export type Command =
  | { kind: 'configure'; settings: DesktopSettings; key: string }
  | { kind: 'request'; id: number; url: string; contentType: string; method: string; body?: Uint8Array }
  | { kind: 'cancel'; id: number }
  | { kind: 'approval'; id: number; accept: boolean }
  | { kind: 'check-exit' }
  | { kind: 'stop' }

export type Reply =
  | { kind: 'ready' }
  | { kind: 'activity'; busy: boolean }
  | { kind: 'approve'; id: number; summary: string; detail: string }
  | { kind: 'response'; id: number; status: number; headers: Record<string, string> }
  | { kind: 'chunk'; id: number; value: Uint8Array }
  | { kind: 'end'; id: number }
  | { kind: 'error'; id: number }
  | { kind: 'notify'; text: string }
