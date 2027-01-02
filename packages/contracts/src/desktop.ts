import type { PlanManifest, ViewItem } from './plans.ts'
import { CETE_API_PREFIX } from './route.ts'
import type { AgentPermissionPreset } from './types.ts'
import type { Language } from './language.ts'
import type { Effort, EffortCatalog, EffortInfo } from './reasoning.ts'
import type { ModelOptions } from './model-options.ts'
import type {
  HarnessDraft, HarnessModel, MarketSource, PluginCommand, PluginHarnessState, PluginIcon, PluginPlatform, PluginTheme, ProviderPreset,
} from './plugins.ts'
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

export type QuotaSource = string
export interface QuotaWindow {
  group: string
  name: string
  /** Remaining percentage, from 0 to 100. */
  remaining: number
  /** Unix time in milliseconds. */
  resetAt?: number
}

/** How the model catalog and a request name quicker replies. */
export const FAST_TIER = 'priority'
export type AccountAction =
  /** `cancel` stops waiting for the browser. */
  | { kind: 'login'; client?: string } | { kind: 'cancel'; client?: undefined }
  | { kind: 'logout' | 'select'; client: string }
export type AccountFailure = 'storage' | 'authorization' | 'exchange' | 'identity' | 'models'
export interface AccountState {
  active?: string
  accounts: { client: string; name: string; signedIn: boolean; direct: boolean }[]
  /** In the order the account lists them. */
  models: ({ slug: string; name: string; description?: string; fast?: boolean; contextWindow?: number } & Partial<EffortInfo>)[]
}

export type LocalAction = { kind: 'connect' | 'refresh' | 'disconnect' }
export type LocalStatus = 'ok' | 'missing' | 'unauthenticated' | 'unsupported' | 'failed'
export type PlanAction = AccountAction | LocalAction
export type PlanResult = LocalStatus | AccountFailure | 'local' | 'disabled' | 'error'
export type PlanState = Partial<Pick<AccountState, 'active' | 'accounts'>> & {
  connected?: boolean
  models: (AccountState['models'][number] & Partial<HarnessModel>)[]
}
export type PlanStates = Record<string, PlanState>

export interface DesktopSettings {
  planStates?: PlanStates
  planCatalog?: PlanManifest[]
  /** Configured ACP model engines contributed by installed plugins. */
  pluginHarnesses?: PluginHarnessState[]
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
  /** What the user changed about single models, per provider. */
  providerEfforts?: Record<string, EffortCatalog>
  modelOptions: Record<string, Record<string, ModelOptions>>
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
  effortCatalog?: EffortCatalog
  models?: string[]
  enabled?: string[]
  /** Empty string clears saved key; undefined preserves existing key when baseUrl is unchanged. */
  apiKey?: string
}

export type DeepSeekBalance = {
  status: 'ok'
  available: boolean
  balances: { currency: 'CNY' | 'USD'; total: string }[]
} | { status: 'missing' | 'rejected' | 'failed' }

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
  effortCatalog?: EffortCatalog
  models?: string[]
  /** Optional provider-reported context windows keyed by model ID. */
  contextWindows?: Record<string, number>
  error?: string
}

/** Change one provider without making it the default. */
export interface ProviderUpdate {
  id: ProviderId
  /** Empty string clears the saved key. */
  apiKey?: string
  effortCatalog?: EffortCatalog
  models?: string[]
  enabled?: string[]
  /** Replaces the options of the named models. Null goes back to what is known about them. */
  options?: Record<string, ModelOptions | null>
}

export type SettingsPatch = Partial<Omit<DesktopSettings, 'planCatalog' | 'planStates' | 'hasKey' | 'credentialStorage' | 'dataDir' | 'configuredProviders' | 'keyStorage' | 'providerModels' | 'enabledModels' | 'providerEfforts' | 'modelOptions' | 'customProviders'>> & {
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

export type DesktopAppearance = {
  language: Language
  /** Null follows the system. Omission preserves the stored startup choice. */
  languageOverride?: Language | null
  theme: 'light' | 'dark' | 'system'
  palette: string
}

export interface TerminalOpen { id: string; target: string; session?: string; cols: number; rows: number }
/** `text` is what a terminal showed before its panel was closed, `code` is set once it has ended. */
export interface TerminalState { text?: string; code?: number; failed?: boolean }
export interface TerminalBridge {
  open(input: TerminalOpen): Promise<TerminalState>
  write(id: string, data: string): void
  resize(id: string, cols: number, rows: number): void
  close(id: string): void
  onOutput(callback: (id: string, data: string) => void): () => void
  onExit(callback: (id: string, code: number) => void): () => void
}

/** Storage for pages in the side panel, apart from everything of Cete's own. */
export const browserPartition = 'persist:cete-pages'
/** The only addresses those pages may use. */
export const webAddress = (url: string) => {
  try { return /^https?:$/.test(new URL(url).protocol) } catch { return false }
}
/** Paths and addresses of other programs. They may be private, so they never become a search. */
const elsewhere = /^(?:[a-z][a-z\d+.-]*:\/\/|(?:file|data|blob|about|javascript|chrome|view-source):|[a-z]:[\\/]|\\\\|~?\/|\.{1,2}[\\/])/i
/** Turns what someone typed into a web address. Other words are searched for, and local paths are refused. */
export function pageAddress(typed: string): string | undefined {
  const text = typed.trim()
  if (!text) return
  if (/^https?:\/\//i.test(text)) return webAddress(text) ? new URL(text).href : undefined
  if (elsewhere.test(text)) return
  const host = /^(localhost|\[[\da-f:]+\]|(?:\d{1,3}\.){3}\d{1,3}|(?:[\p{L}\d-]+\.)+[\p{L}]{2,})(?::\d{1,5})?(?:[/?#]\S*)?$/iu.exec(text)?.[1]
  // Programs on this computer rarely offer a secure connection.
  const local = host && /^(?:localhost|\[|\d)/i.test(host)
  const url = host ? (local ? 'http://' : 'https://') + text : 'https://www.bing.com/search?q=' + encodeURIComponent(text)
  return webAddress(url) ? new URL(url).href : undefined
}

/** What the menus outside the window can ask the workbench to do. */
export type WindowCommand = 'new' | 'settings'

export type UpdateCheck = { version: string; tag?: string; url?: string; failed?: boolean }
/** Asked by the main process and shown as one of Cete's own dialogs. */
export type DesktopQuestion = { id: number; kind: 'quit' } | { id: number; kind: 'link'; url: string }
export interface StorageUsage {
  bytes: Record<'history' | 'attachments' | 'workspaces' | 'pages' | 'backups' | 'other', number>
  partial: boolean
}
export interface DesktopBridge {
  storageUsage(): Promise<StorageUsage>
  version(): Promise<string>
  feedback(): Promise<void>
  checkRelease(): Promise<UpdateCheck>
  capture(): Promise<string>
  setAppearance(appearance: DesktopAppearance): Promise<void>
  backupStatus(): Promise<BackupStatus | undefined>
  backupPreview(mode: BackupMode): Promise<BackupPreview | undefined>
  backupQueue(token: string): Promise<BackupStatus>
  backupCancel(): Promise<void>
  pluginViews(change?: { id: string; install: boolean }): Promise<ViewItem[]>
  planCatalog(): Promise<PlanManifest[]>
  plan(id: string, action: PlanAction | { kind: 'install' | 'uninstall' }): Promise<PlanResult>
  extensions(input: ExtensionAction): Promise<ExtensionDashboard>
  getSettings(): Promise<DesktopSettings>
  saveSettings(patch: SettingsPatch): Promise<DesktopSettings>
  /** Shows Cete's own data folder in the file manager. */
  openDataFolder(): Promise<void>
  saveTranscript(format: 'json' | 'md', content: string): Promise<boolean>
  chooseFolder(): Promise<string | undefined>
  testConnection(input?: TestConnectionInput): Promise<TestConnectionResult>
  deepSeekBalance(): Promise<DeepSeekBalance>
  planUsage(source: QuotaSource): Promise<QuotaWindow[] | undefined>
  /** Asked for from the tray, the taskbar or the menu bar. */
  onCommand(callback: (command: WindowCommand) => void): () => void
  terminal: TerminalBridge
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
  tools: { name: string; description: string; uiResourceUri?: string; toolName?: string }[]
  enabled: boolean
  selected: string[]
  roles: string[]
  hasKey: boolean
}
export interface SandboxAppContent {
  serverId: string
  uri: string
  mimeType: string
  html: string
}
export interface SandboxAppToolResult {
  text: string
  isError?: boolean
}
export interface PluginBundle {
  schemaVersion?: 1
  id: string
  name: string
  version: string
  /** One or two sentences about what it is for. */
  description?: string
  /** Display only. The canonical name remains part of package identity. */
  locales?: Partial<Record<Language, { name?: string; description?: string }>>
  author?: string
  homepage?: string
  platforms?: PluginPlatform[]
  icon?: PluginIcon
  services: ServiceDraft[]
  /** Declarative ACP model engines. */
  harnesses?: HarnessDraft[]
  /** Declarative OpenAI/Anthropic-compatible API provider presets. */
  providers?: ProviderPreset[]
  skills: { name: string; instructions: string }[]
  agents: { name: string; systemPrompt: string }[]
  /** Declarative `/name` slash commands. */
  commands?: PluginCommand[]
  /** Declarative pure-JSON color themes. */
  themes?: PluginTheme[]
}
export type MarketItem = Pick<PluginBundle, 'id' | 'name' | 'version' | 'description' | 'locales' | 'author' | 'platforms' | 'icon'> & {
  sha256: string
  url: string
  sourceId?: string
  sourceName?: string
  local?: boolean
}
export type ExtensionAction =
  | { action: 'list' | 'market' | 'folder' | 'program' | 'folder-source' }
  | { action: 'add-source'; name: string; url: string }
  | { action: 'remove-source'; id: string }
  | { action: 'test'; draft: ServiceDraft; key?: string; values?: Record<string, string> }
  | { action: 'save'; ticket: string; roles: string[]; selected: string[] }
  | { action: 'set'; id: string; enabled: boolean; roles: string[]; selected: string[] }
  | { action: 'test-harness'; draft: HarnessDraft; values?: Record<string, string> }
  | { action: 'save-harness'; ticket: string }
  | { action: 'set-harness'; id: string; enabled: boolean }
  | { action: 'refresh-harness' | 'delete-harness'; id: string }
  | { action: 'delete' | 'uninstall' | 'download' | 'export'; id: string; sourceId?: string }
  | { action: 'install'; ticket: string }
  | { action: 'read-app'; serverId: string; uri: string }
  | { action: 'call-app-tool'; serverId: string; tool: string; args: Record<string, unknown> }
export interface ExtensionDashboard {
  servers: ServiceSummary[]
  harnesses?: PluginHarnessState[]
  plugins: PluginBundle[]
  sources?: MarketSource[]
  market?: MarketItem[]
  program?: string
  ticket?: string
  tested?: ServiceSummary
  testedHarness?: PluginHarnessState
  preview?: PluginBundle
  appContent?: SandboxAppContent
  appToolResult?: SandboxAppToolResult
  error?: string
  /** What a local program wrote before it failed. */
  detail?: string
}
