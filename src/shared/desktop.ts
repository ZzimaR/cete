import type { Effort } from './reasoning.ts'
import type { CustomProvider, CustomProviderId, ProviderId } from './providers.ts'

export interface DesktopSettings {
  provider: ProviderId
  model: string
  reasoningEffort: Effort
  hasKey: boolean
  credentialStorage: 'system' | 'session' | 'environment' | 'none'
  /** Per-provider boolean map indicating whether a credential is saved (never exposes keys). */
  configuredProviders: Record<string, boolean>
  /** Cached model IDs per provider (from connection test / model fetch). */
  providerModels: Record<string, string[]>
  /** User-defined OpenAI-compatible custom providers. */
  customProviders: CustomProvider[]
  defaultWorkspace: string
  dataDir: string
  notifications: boolean
  closeToTray: boolean
  startAtLogin: boolean
  maxToolSteps: number
  config: Record<string, unknown>
}

export interface CustomProviderUpsert {
  id?: CustomProviderId
  name: string
  baseUrl: string
  model: string
  models?: string[]
  /** Empty string clears saved key; undefined preserves existing key when baseUrl is unchanged. */
  apiKey?: string
}

export interface TestConnectionInput {
  provider?: ProviderId
  /** Only honored for custom providers; built-in providers always use their fixed origin. */
  baseUrl?: string
  apiKey?: string
  model?: string
}

export interface TestConnectionResult {
  status: 'listed' | 'unlisted' | 'unsupported' | 'rejected' | 'failed'
  models?: string[]
  error?: string
}

export type SettingsPatch = Partial<Omit<DesktopSettings, 'hasKey' | 'credentialStorage' | 'dataDir' | 'configuredProviders' | 'providerModels' | 'customProviders'>> & {
  /** Empty string clears the saved key. Never returned to the renderer. */
  apiKey?: string
  expectedProvider?: ProviderId
  /** Save fetched model IDs for the active provider. */
  models?: string[]
  /** Create or update a custom OpenAI-compatible provider. */
  upsertCustomProvider?: CustomProviderUpsert
  /** When upserting a custom provider, immediately switch to it. */
  activateCustomProvider?: boolean
  /** Remove a custom provider by id. */
  deleteCustomProvider?: CustomProviderId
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
  testConnection(input?: TestConnectionInput): Promise<TestConnectionResult>
  onOpenSettings(callback: () => void): () => void
  onSettings(callback: (settings: DesktopSettings) => void): () => void
}

declare global {
  interface Window { ceteDesktop?: DesktopBridge }
}
