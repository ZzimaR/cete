import type { MemorySource } from './consolidation.ts'
import type { CreateSessionInput, SessionAccess } from './sessions/catalog.ts'
import type { ReplyOrder } from './speaker-plan.ts'
import type { StarterId } from './starters.ts'
import type {
  ApprovalDecision, BotKind, BotMode, BotModelConfig, DispatchMode, MemoryScope, MemoryStatus, MemoryType,
  MessageQuote, PublicBotRecord, RoleMemoryConfig, RoomMode, ScheduledTask, SkillBinding, SkillInput,
  SkillSource, TaskTextField,
} from './types.ts'

export interface SkillSavePayload {
  id?: string
  name: string
  description?: string
  instructions: string
  triggers?: string[]
  tags?: string[]
  inputs?: SkillInput[]
  outputFormat?: string
  validation?: string[]
  requiredTools?: string[]
  source?: SkillSource
}

export type SkillDraftPayload = Required<Pick<SkillSavePayload,
  'name' | 'description' | 'triggers' | 'tags' | 'instructions' | 'inputs' | 'outputFormat' | 'validation'>>

export interface SkillDraftRequest {
  botId: string
  sessionId?: string
  messageId?: string
  scope?: 'turn' | 'recent3'
  hint?: string
}

export interface SkillImportPayload {
  markdown: string
  overwrite?: boolean
}

export interface MemorySavePayload {
  idleDays?: number | null
  expectedUpdatedAtMs?: number
  id?: string
  scope: MemoryScope
  scopeId?: string
  /** Null uses the memory in every project. */
  projectId?: string | null
  type?: MemoryType
  content: string
  tags?: string[]
  sourceMessageId?: string
  sourceConversationId?: string
  sourceSessionId?: string
  importance?: number
  pinned?: boolean
  dmOnly?: boolean
  status?: MemoryStatus
  expiresAtMs?: number | null
}

export interface BotSavePayload {
  id?: string
  name: string
  kind?: BotKind
  mode?: BotMode
  description?: string
  systemPrompt?: string
  avatarColor?: string
  avatarEmoji?: string
  avatarPreset?: string
  /** A new photo as base64. It takes the place of avatarPreset. */
  avatarPhoto?: string
  modelConfig?: Partial<Pick<BotModelConfig,
    'source' | 'provider' | 'model' | 'baseUrl' | 'apiKeyEnv' | 'temperature' | 'maxTokens' | 'reasoningEffort'>> & {
    /** Write-only credential for the configured custom endpoint. */
    apiKey?: string
    clearApiKey?: boolean
  }
  memberIds?: string[]
  memberModels?: PublicBotRecord['memberModels']
  skillIds?: string[]
  skillBindings?: SkillBinding[]
  deniedTools?: string[]
  permissionPreset?: PublicBotRecord['permissionPreset'] | null
  roleMemory?: Partial<RoleMemoryConfig>
  channelMemory?: string
  useRoleMemory?: boolean
  roomMode?: RoomMode
  maxTurns?: number
  cwd?: string
  extraCwds?: string[]
  workspaceWriteCwds?: string[]
  timeoutSec?: number | null
  canManageBots?: boolean
}

export interface BotDeletePayload {
  id: string
  deleteWorkspace?: boolean
}

export interface StarterPayload {
  id: StarterId
}

export interface TeamDraftRequest {
  prompt: string
  singleRole?: boolean
}

export interface ApprovalPayload {
  id: string
  decision: ApprovalDecision
}

export interface CommandPayload {
  /** Id of the background command to stop. */
  stop: string
}

export interface SchedulePayload {
  action: 'save' | 'remove' | 'run'
  id?: string
  task?: Omit<ScheduledTask, 'id' | 'nextAtMs'> & { id?: string }
}

export type SessionChangePayload = { botId: string } & SessionAccess & (
  | { action: 'configure'; sessionId: string }
  | ({ action: 'create' } & CreateSessionInput)
  | { action: 'effort'; sessionId: string; reasoningEffort: string }
  | { action: 'fast'; sessionId: string; fast: boolean }
  | ({ action: 'organize'; sessionId: string } & import('./sessions/catalog.ts').SessionOrganization)
  | { action: 'plan'; sessionId: string; planMode: boolean }
  | { action: 'rename'; sessionId: string; title: string }
  | ({ action: 'branch'; sessionId: string; messageId: string } & Partial<CreateSessionInput>)
  | { action: 'archive' | 'restore'; sessionId: string }
)

export interface ConversationPayload {
  botId: string
  sessionId?: string
}

export interface CompactPayload extends ConversationPayload {
  keepRecent?: number
}

export interface MessageDeletePayload extends ConversationPayload {
  messageId: string
  truncateAfter?: boolean
}

export interface WorkspaceChangePayload {
  action: 'undo' | 'redo'
  confirm: string
}

export interface StorageCleanupPayload {
  clearHistory?: boolean
  clearAttachments?: boolean
  clearWorkspaces?: boolean
}

interface MessageOptions {
  text?: string
  attachmentIds?: string[]
  explicitSkillIds?: string[]
  replyTo?: MessageQuote
  moreQuotes?: MessageQuote[]
  dispatchMode?: DispatchMode
  reviewReworks?: number
  replyOrder?: ReplyOrder
}

export interface OutboxPayload extends MessageOptions {
  action: 'submit' | 'edit' | 'remove' | 'promote' | 'interrupt' | 'resume' | 'stop'
  id: string
  sessionId?: string
  /** Abort any active run in this session and send this message immediately. */
  interrupt?: boolean
}

export interface SendPayload extends ConversationPayload, MessageOptions {
  stream?: boolean
  timeoutSec?: number
  roomMode?: RoomMode
  maxTurns?: number
  asyncDispatch?: boolean
  watchId?: string
  resumeFromMessageId?: string
}

export type MemoryFeedbackPayload =
  | { action: 'reset'; id: string; version: number }
  | { action: 'misused' | 'withdraw'; sessionId?: string; id: string; conversationId: string; messageId: string }

export type MemoryConsolidationPayload =
  | { action: 'draft'; sources: MemorySource[] }
  | { action: 'save'; sources: MemorySource[]; summary: string }
  | { action: 'release' | 'dismiss'; id: string }

export interface MemoryPublishPayload {
  id: string
  updatedAtMs: number
  roomId: string
  content: string
  pinned?: boolean
}

export interface MemoryActionPayload {
  id: string
  action?: 'archive' | 'restore' | 'remove'
}

export interface MemoryConfirmPayload {
  id: string
  action: 'approve' | 'dismiss' | 'replace'
  scope?: MemoryScope
  scopeId?: string
  projectId?: string | null
  type?: MemoryType
  content?: string
  pinned?: boolean
}

export interface TaskTextTarget {
  id: string
  field: TaskTextField
  conversationId?: string
}

export interface TaskCreatePayload {
  action: 'create'
  ownerIdOrName: string
  objective: string
  conversationId?: string
  sessionId?: string
  dependsOnTaskIds?: string[]
  reviewerId?: string
  reviewReworks?: number
  notifyBotId?: string
  notifyBotName?: string
  firstLineChoices?: string[]
  inspectOnly?: boolean
  postResultToConversation?: boolean
}

export type TaskActionPayload = TaskCreatePayload | ({ taskId: string; sessionId?: string } & (
  | { action: 'cancel' | 'delete' | 'pause' | 'resume' }
  | { action: 'answer'; conversationId: string; questionId: string; message?: string; quiet?: boolean }
  | { action: 'steer' | 'steer-dm'; message: string }
  | { action: 'retry-review'; reviewAtMs: number }
))

export type InboxPayload =
  | { action: 'read' | 'delete'; id: string }
  | { action: 'read_all' }
