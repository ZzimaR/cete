import type { Effort } from './reasoning.ts'
import type { ProviderId } from './providers.ts'

export interface DesktopSettings {
  provider: ProviderId
  model: string
  reasoningEffort: Effort
  hasKey: boolean
  credentialStorage: 'system' | 'session' | 'environment' | 'none'
  defaultWorkspace: string
  dataDir: string
  notifications: boolean
  closeToTray: boolean
  startAtLogin: boolean
  maxToolSteps: number
  config: Record<string, unknown>
}

export type SettingsPatch = Partial<Omit<DesktopSettings, 'hasKey' | 'credentialStorage' | 'dataDir'>> & {
  /** Empty string clears the saved key. Never returned to the renderer. */
  apiKey?: string
  expectedProvider?: ProviderId
}

export type BackupMode = 'export' | 'restore' | 'import'
export interface BackupPreview {
  mode: BackupMode
  token: string
  path: string
  targets: number
  sessions: number
  messages: number
  memories: number
  skills: number
  schedules: number
}
export interface BackupStatus {
  mode: BackupMode
  state: 'queued' | 'complete' | 'failed'
  path: string
  previous?: string
}

export type DesktopAppearance = { language: 'zh' | 'en'; theme: 'light' | 'dark' | 'system' }

export interface DesktopBridge {
  setAppearance(appearance: DesktopAppearance): Promise<void>
  backupStatus(): Promise<BackupStatus | undefined>
  backupPreview(mode: BackupMode): Promise<BackupPreview | undefined>
  backupQueue(token: string): Promise<BackupStatus>
  backupCancel(): Promise<void>
  getSettings(): Promise<DesktopSettings>
  saveSettings(patch: SettingsPatch): Promise<DesktopSettings>
  chooseFolder(): Promise<string | undefined>
  testConnection(): Promise<{ status: 'listed' | 'unlisted' | 'unsupported' | 'failed'; models?: string[] }>
  onOpenSettings(callback: () => void): () => void
  onSettings(callback: (settings: DesktopSettings) => void): () => void
}

declare global {
  interface Window { ceteDesktop?: DesktopBridge }
}
