import type { DesktopAppearance, DesktopSettings } from '@cete/contracts/desktop.ts'
import type { Language } from '@cete/contracts/language.ts'
import type { ThemeName } from '@cete/workbench/themes'

export type TrayAppearance = DesktopAppearance & { palette: ThemeName }

/** What the menu of the tray icon needs to draw one entry. */
export type TrayMenuItem = Pick<Electron.MenuItem, 'id' | 'label' | 'type' | 'checked'>

export type TraySummary = {
  provider: string; input: number; cached: number; output: number; active: number; tasks: number; unread: number
}

export type Command =
  | { kind: 'plan-packages'; packages: Omit<import('./plugins/channel.ts').Installed, 'view'>[] }
  | { kind: 'plan-session'; provider: string; client: string; action: 'refresh' | 'logout' }
  | { kind: 'access'; id: number; token?: string }
  | { kind: 'extensions'; servers: import('./extensions/services.ts').ActiveServer[] }
  | { kind: 'harnesses'; harnesses: import('./extensions/services.ts').ActiveHarness[] }
  | { kind: 'page'; id: number; text?: string }
  | { kind: 'overview' }
  | { kind: 'configure'; settings: DesktopSettings; keys: Record<string, string>; language: Language }
  | { kind: 'request'; id: number; url: string; contentType: string; method: string; body?: Uint8Array }
  | { kind: 'cancel'; id: number }
  | { kind: 'check-exit' }
  | { kind: 'stop' }

/** Characters a terminal keeps, so it can be shown again after its panel was closed. */
export const terminalHistory = 200_000
export type TerminalCommand = { id: string } & (
  | { kind: 'open'; folder: string; cols: number; rows: number }
  | { kind: 'write'; data: string }
  | { kind: 'resize'; cols: number; rows: number }
  | { kind: 'close' })
export type TerminalReply = { id: string } & (
  | { kind: 'opened'; text?: string; code?: number; failed?: boolean }
  | { kind: 'data'; data: string }
  | { kind: 'exit'; code: number })

export type Failure = 'worker' | 'start' | 'settings' | 'roster' | 'database' | 'permission' | 'view' | 'backup' | 'restore'
export type Reply =
  | { kind: 'access'; id: number; provider: string; client: string; model: string }
  | { kind: 'context-window'; provider: string; model: string; size: number }
  | { kind: 'startup-failure'; reason: Failure }
  | { kind: 'snapshot-failed' }
  | { kind: 'browse'; id: number; url: string }
  | { kind: 'browse-cancel'; id: number }
  | { kind: 'extensions-invalid' }
  | { kind: 'overview'; summary?: TraySummary }
  | { kind: 'ready' }
  | { kind: 'activity'; busy: boolean }
  /** An agent cannot continue without the user. The answer comes through the workbench. */
  | { kind: 'attention'; botId: string; name: string; canManageBots?: boolean; path?: string }
  | { kind: 'response'; id: number; status: number; headers: Record<string, string> }
  | { kind: 'chunk'; id: number; value: Uint8Array }
  | { kind: 'end'; id: number }
  | { kind: 'error'; id: number }
  | { kind: 'notify'; event: 'turn-finished' }
