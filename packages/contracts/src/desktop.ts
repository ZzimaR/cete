import { CETE_API_PREFIX } from './route.ts'
import type { AgentPermissionPreset } from './types.ts'
import type { Language } from './language.ts'
import type { Effort } from './reasoning.ts'
import type { CustomProvider, CustomProviderId, Protocol, ProviderId } from './providers.ts'

export const importPath = CETE_API_PREFIX + 'local-history'
export type HistorySource = 'codex' | 'claude'
export type ImportCandidate = { key: string; title: string; count: number; time: number }
export type ImportScan = { items: ImportCandidate[]; skipped: number; next?: number }
export type ImportResult = { id: string; targetId: string; duplicate: boolean }

export const inspectorPath = CETE_API_PREFIX + 'inspector'
export interface TerminalEntry {
  id: string
  command: string
  running: boolean
  output: string
  exitCode?: number
}
export interface ReviewList { files: string[]; skipped: number; truncated: boolean }

/** Display the supported options even while the current host grants are loading. */
export const desktopPolicies = ['read-only', 'workspace-write', 'auto', 'danger-full-access'] as const satisfies readonly AgentPermissionPreset[]

export type DesktopPolicy = typeof desktopPolicies[number]
/** What agents without a choice of their own may follow. Nothing here skips the question about commands. */
export const standingPolicies = ['workspace-write', 'auto'] as const satisfies readonly DesktopPolicy[]
export type StandingPolicy = typeof standingPolicies[number]
export const defaultDesktopPolicy: StandingPolicy = 'auto'

/** Folder access and approval are separate. A project needs an explicit writable session grant. */
export function grantsWrite(permission?: AgentPermissionPreset) {
  return permission !== undefined && desktopPolicies.some(value => value === permission && value !== 'read-only')
}

export type CredentialStorage = 'system' | 'session' | 'environment' | 'none'

export type ChatGPTAction = { kind: 'login'; client?: string } | { kind: 'logout' | 'select'; client: string }
export interface ChatGPTState {
  active?: string
  accounts: { client: string; name: string; signedIn: boolean; direct: boolean }[]
  models: { slug: string; name: string }[]
}

export interface DesktopSettings {
  chatGPT?: ChatGPTState
  provider: ProviderId
  model: string
  reasoningEffort: Effort
  hasKey: boolean
  credentialStorage: CredentialStorage
  /** Where the key of each provider is kept. */
  keyStorage: Record<string, CredentialStorage>
  /** Per-provider boolean map indicating whether a credential is saved (never exposes keys). */
  configuredProviders: Record<string, boolean>
  /** Cached model IDs per provider (from connection test / model fetch). */
  providerModels: Record<string, string[]>
  /** Models offered to agents, per provider. */
  enabledModels: Record<string, string[]>
  /** Endpoints the user added, including local servers. */
  customProviders: CustomProvider[]
  defaultWorkspace: string
  dataDir: string
  notifications: boolean
  closeToTray: boolean
  startAtLogin: boolean
  /** For agents without a permission of their own. */
  defaultPermission: StandingPolicy
  maxToolSteps: number
  maxSubagents: number
  config: Record<string, unknown>
}

export interface CustomProviderUpsert {
  id?: CustomProviderId
  name: string
  baseUrl: string
  model: string
  protocol?: Protocol
  models?: string[]
  enabled?: string[]
  /** Empty string clears saved key; undefined preserves existing key when baseUrl is unchanged. */
  apiKey?: string
}

export interface TestConnectionInput {
  provider?: ProviderId
  /** Only honored for custom providers; built-in providers always use their fixed origin. */
  baseUrl?: string
  protocol?: Protocol
  apiKey?: string
  model?: string
}

export interface TestConnectionResult {
  status: 'listed' | 'unlisted' | 'unsupported' | 'rejected' | 'failed'
  models?: string[]
  error?: string
}

/** Change one provider without making it the default. */
export interface ProviderUpdate {
  id: ProviderId
  /** Empty string clears the saved key. */
  apiKey?: string
  models?: string[]
  enabled?: string[]
}

export type SettingsPatch = Partial<Omit<DesktopSettings, 'chatGPT' | 'hasKey' | 'credentialStorage' | 'dataDir' | 'configuredProviders' | 'keyStorage' | 'providerModels' | 'enabledModels' | 'customProviders'>> & {
  /** Empty string clears the saved key. Never returned to the renderer. */
  apiKey?: string
  expectedProvider?: ProviderId
  /** Save fetched model IDs for the active provider. */
  models?: string[]
  updateProvider?: ProviderUpdate
  /** Create or update a custom provider. */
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

export type DesktopAppearance = { language: Language; theme: 'light' | 'dark' | 'system'; palette: string }

/** What the menus outside the window can ask the workbench to do. */
export type WindowCommand = 'new' | 'settings'

export type UpdateCheck = { version: string; tag?: string; url?: string; failed?: boolean }
/** Asked by the main process and shown as one of Cete's own dialogs. */
export type DesktopQuestion = { id: number; kind: 'quit' } | { id: number; kind: 'link'; url: string }
export interface DesktopBridge {
  version(): Promise<string>
  feedback(): Promise<void>
  checkRelease(): Promise<UpdateCheck>
  capture(): Promise<string>
  setAppearance(appearance: DesktopAppearance): Promise<void>
  backupStatus(): Promise<BackupStatus | undefined>
  backupPreview(mode: BackupMode): Promise<BackupPreview | undefined>
  backupQueue(token: string): Promise<BackupStatus>
  backupCancel(): Promise<void>
  chatGPT(action: ChatGPTAction): Promise<'ok' | 'local' | 'disabled' | 'error'>
  extensions(input: ExtensionAction): Promise<ExtensionDashboard>
  getSettings(): Promise<DesktopSettings>
  saveSettings(patch: SettingsPatch): Promise<DesktopSettings>
  /** Shows Cete's own data folder in the file manager. */
  openDataFolder(): Promise<void>
  saveTranscript(format: 'json' | 'md', content: string): Promise<boolean>
  chooseFolder(): Promise<string | undefined>
  testConnection(input?: TestConnectionInput): Promise<TestConnectionResult>
  /** Asked for from the tray, the taskbar or the menu bar. */
  onCommand(callback: (command: WindowCommand) => void): () => void
  onQuestion(callback: (question: DesktopQuestion) => void): () => void
  answer(id: number, yes: boolean): Promise<void>
  onSettings(callback: (settings: DesktopSettings) => void): () => void
}

declare global {
  interface Window { ceteDesktop: DesktopBridge }
}

export type ServiceDraft = {
  id: string
  /** A full path, or the name of an installed program such as `npx`. */
  command: string
  args: string[]
  /** Names of the variables the program needs. Their values are kept encrypted. */
  env?: string[]
} | { id: string; url: string }
export type ServiceSummary = ServiceDraft & {
  tools: { name: string; description: string }[]
  enabled: boolean
  selected: string[]
  roles: string[]
  hasKey: boolean
}
export interface PluginBundle {
  id: string
  name: string
  version: string
  services: ServiceDraft[]
  skills: { name: string; instructions: string }[]
  agents: { name: string; systemPrompt: string }[]
}
export type MarketItem = Pick<PluginBundle, 'id' | 'name' | 'version'> & { sha256: string; url: string }
export type ExtensionAction =
  | { action: 'list' | 'market' | 'folder' | 'program' }
  | { action: 'test'; draft: ServiceDraft; key?: string; values?: Record<string, string> }
  | { action: 'save'; ticket: string; roles: string[]; selected: string[] }
  | { action: 'set'; id: string; enabled: boolean; roles: string[]; selected: string[] }
  | { action: 'delete' | 'uninstall' | 'download' | 'export'; id: string }
  | { action: 'install'; ticket: string }
export interface ExtensionDashboard {
  servers: ServiceSummary[]
  plugins: PluginBundle[]
  market?: MarketItem[]
  program?: string
  ticket?: string
  tested?: ServiceSummary
  preview?: PluginBundle
  error?: string
  /** What a local program wrote before it failed. */
  detail?: string
}
