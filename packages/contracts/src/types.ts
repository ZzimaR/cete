import type { ReplyOrder } from './speaker-plan.ts'
import type { Notice } from './notice.ts'
import type { MemoryGap, MemoryUse } from './memory-use.ts'
export type BotKind = 'bot' | 'room'

export type BotMode = 'chat' | 'agent'

export type ModelSource = 'dsh' | 'custom'

export interface RoleMemoryConfig {
  /** Opt-in switch (default false). When enabled, content is injected into this bot's turns. */
  enabled: boolean
  /** Manual editable private instruction memory for this role. */
  content: string
}

export interface BotModelConfig {
  /** 'dsh', a name kept from older data, uses the providers in settings. 'custom' calls an OpenAI-compatible endpoint directly. */
  source: ModelSource
  /** Provider id (e.g. 'deepseek-official', 'openai', ...). Empty means inherit default. */
  provider?: string
  /** Model id. Empty means inherit default. */
  model?: string
  /** Custom OpenAI-compatible base URL (e.g. 'https://api.openai.com/v1'). */
  baseUrl?: string
  /** Environment variable name holding the API key for custom endpoints. */
  apiKeyEnv?: string
  /** Optional direct API key (stored locally in bots.json, never sent to the interface). */
  apiKey?: string
  /** Sampling temperature (0..2). */
  temperature?: number
  /** Max output tokens. */
  maxTokens?: number
  /** Adapter-owned reasoning / thinking effort id (empty = follow model/provider default). */
  reasoningEffort?: string
}

export interface PublicBotModelConfig extends Omit<BotModelConfig, 'apiKey'> {
  hasApiKey: boolean
}

export type MemoryScope = 'user' | 'bot' | 'room'

export type MemoryType = 'preference' | 'fact' | 'decision' | 'constraint' | 'summary'

export type MemoryStatus = 'pending' | 'active' | 'archived'

export type MemorySuggestionAction = 'add' | 'update' | 'merge' | 'archive'

export type LessonKind = 'correction' | 'review' | 'rework'

export type JudgmentSignal = 'accepted' | 'returned' | 'misused' | 'quiet' | 'needed'
export type JudgmentDecision = JudgmentSignal | 'conflict'
export type JudgmentHealth = 'conflict' | 'limited' | 'supported' | 'caution'
export interface JudgmentRef {
  id: string
  updatedAtMs: number
  key: string
}
export interface MemoryRecord {
  /** Owner UI only. Do not expose publication links via agent tools. */
  published?: boolean
  publications?: { id: string; roomId: string }[]
  judgmentHealth?: Partial<Record<JudgmentHealth, number>>
  judgmentCounts?: Partial<Record<JudgmentSignal, number>>
  recallPaused?: boolean
  /** Recalled only in the session it was said in under Coda. */
  sessionOnly?: boolean
  /** The conversation it was saved from, when that message can still be opened. */
  sourceSession?: { title: string; legacy: boolean }
  /** A later quote in the same session replaced these sentences, given as [start, end) offsets into `content`. */
  correctedBy?: { id: string; content: string; spans: [number, number][] }
  hasHistory?: boolean
  supportCount?: number
  lastSupportedAtMs?: number
  lessonKind?: LessonKind
  lessonTaskId?: string
  id: string
  scope: MemoryScope
  scopeId?: string
  /** Used only while working in this project. Missing means the whole scope. */
  projectId?: string
  type: MemoryType
  content: string
  tags?: string[]
  sourceMessageId?: string
  sourceConversationId?: string
  sourceSessionId?: string
  importance: number
  pinned: boolean
  dmOnly?: boolean
  status: MemoryStatus
  suggestedAction?: MemorySuggestionAction
  targetMemoryId?: string
  previousContent?: string
  suggestedPinned?: boolean
  createdAtMs: number
  updatedAtMs: number
  lastUsedAtMs?: number
  idleDays?: number
  expiresAtMs?: number
}

export type SkillLoadMode = 'always' | 'auto' | 'manual'

export type SkillSource = 'builtin' | 'manual' | 'learned' | 'imported'

export interface SkillInput {
  name: string
  description?: string
  required?: boolean
}

export interface SkillBinding {
  skillId: string
  mode: SkillLoadMode
}

export interface SkillVersionSnapshot {
  version: number
  name: string
  description: string
  instructions: string
  triggers?: string[]
  tags?: string[]
  inputs?: SkillInput[]
  outputFormat?: string
  validation?: string[]
  requiredTools?: string[]
  savedAtMs: number
}

export interface SkillRecord {
  id: string
  name: string
  description: string
  instructions: string
  triggers?: string[]
  tags?: string[]
  inputs?: SkillInput[]
  outputFormat?: string
  validation?: string[]
  requiredTools?: string[]
  version?: number
  source?: SkillSource
  history?: SkillVersionSnapshot[]
  createdAtMs: number
  updatedAtMs: number
}

export interface CodaQuoteSource {
  messageId: string
  version: number
  spans: Array<{ seq: number; at: number; role: 'user' | 'assistant'; start: number; end: number; use: string }>
}

export interface ContextTraceMemoryItem {
  quote?: CodaQuoteSource
  judgmentRef?: JudgmentRef
  use?: MemoryUse
  sourceIds?: string[]
  semantic?: boolean
  id: string
  scope: MemoryScope
  type: MemoryType
  preview: string
  pinned?: boolean
  truncated?: boolean
}

export interface ContextTraceSkillItem {
  id: string
  name: string
  mode: SkillLoadMode
  reason: 'always' | 'explicit' | 'matched' | 'invoked'
  truncated?: boolean
}

export type CodaMode = 'closed' | 'background' | 'requested' | 'connected' | 'due' | 'unavailable'
export type CodaReason = 'current_only' | 'asked' | 'sharing' | 'sensitive' | 'long' | 'changed'

export interface CodaTrace {
  route: 'lexical' | 'closed' | 'empty'
  mode?: CodaMode
  /** Why saved memories were left out of this turn. Recent conversation is not affected unless noted. */
  reason?: CodaReason
  lexical: number
  duplicates: number
  filtered: number
  filters?: { held: number; sensitive: number; source: number }
  truncated: number
  tokens: number
  elapsedMs: number
  fallback?: 'changed' | 'restricted' | 'disabled'
}

export interface ContextTrace {
  coda?: CodaTrace
  judgmentSource?: 'cache' | JudgmentDecision
  memoryGap?: MemoryGap
  loadedMemories: ContextTraceMemoryItem[]
  loadedSkills: ContextTraceSkillItem[]
  invokedSkillIds?: string[]
  estimatedTokens: number
}

export const AGENT_PERMISSION_PRESETS = ['read-only', 'workspace-write', 'danger-full-access', 'auto'] as const
export type AgentPermissionPreset = typeof AGENT_PERMISSION_PRESETS[number]

export function isAgentPermissionPreset(value: unknown): value is AgentPermissionPreset {
  return AGENT_PERMISSION_PRESETS.some(preset => preset === value)
}

export interface BotRecord {
  id: string
  name: string
  kind: BotKind
  mode: BotMode
  description: string
  systemPrompt: string
  avatarColor: string
  avatarEmoji: string
  /** Pixel-art sea-creature avatar preset id (see client/avatars). Empty = letter badge. */
  avatarPreset?: string
  modelConfig: BotModelConfig
  /** Member bot IDs when kind === 'room'. */
  memberIds: string[]
  /** Connected model routes for this room only. Never includes endpoint credentials. */
  memberModels?: Record<string, ModelSelection | { provider?: never; model?: never; reasoningEffort: string }>
  /** Assigned private skill IDs from the shared Cete skill library (opt-in, bots only, kept in sync with skillBindings). */
  skillIds?: string[]
  /** Per-skill loading strategy bindings (always / auto / manual, bots only). */
  skillBindings?: SkillBinding[]
  /** Optional list of host/MCP tool names explicitly denied for this Agent role (bots only). */
  deniedTools?: string[]
  /** Omit to follow the default permission in settings. */
  permissionPreset?: AgentPermissionPreset
  /** When true, this Agent bot is allowed to invoke `cete_bot_manage` to create/edit bots and teams on user request. */
  canManageBots?: boolean
  /** Per-role private manual editable instruction memory (opt-in, default disabled, bots only). */
  roleMemory?: RoleMemoryConfig
  /** Shared project/channel memory & notes (rooms only), injected for every teammate in the channel. */
  channelMemory?: string
  /** Whether a room injects member bots' role memory (rooms only, default true). */
  useRoleMemory?: boolean
  /** Maximum bot replies per user prompt in a room (default: 8, range 1..16). */
  maxTurns?: number
  /** Primary working directory for mode === 'agent' bots, or explicit shared working directory for kind === 'room' (overrides member bot cwd; empty falls back to managed Cete workspace dir). Not a security sandbox. */
  cwd?: string
  /** Optional additional working directories for multi-directory projects (absolute paths or ~/...). */
  extraCwds?: string[]
  /** Desktop folders where an agent may request one-time approval to write. Empty means read-only. */
  workspaceWriteCwds?: string[]
  /** Optional per-turn timeout override in seconds (10..1800; empty inherits global defaultTimeoutSec). */
  timeoutSec?: number
  createdAtMs: number
  updatedAtMs: number
}

export interface PublicBotRecord extends Omit<BotRecord, 'modelConfig'> {
  modelConfig: PublicBotModelConfig
  messageCount?: number
  lastMessagePreview?: string
  lastMessageAtMs?: number
}

export interface AttachmentRecord {
  id: string
  fileName: string
  mime: string
  size: number
  isImage: boolean
  isText: boolean
  storedName: string
  createdAtMs: number
}

export interface PublicAttachment extends Omit<AttachmentRecord, 'storedName'> {
  url: string
}

export interface MessageUsage {
  /** Total across this reply's calls, including cache hits and writes. */
  inputTokens?: number
  outputTokens?: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  /** Only measured streaming calls contribute to both of these numbers. */
  generatedTokens?: number
  generationMs?: number
  /** Last call's input, never the sum of multiple tool-loop prompts. */
  contextTokens?: number
  contextWindow?: number
  /** Initial text-only prompt before host wrappers, images and subsequent tool calls. */
  promptEstimate?: { system: number; memory: number; skills: number; conversation: number }
  incomplete?: boolean
}

/** Rolling structured checkpoint summary for compacted conversation history. */
export interface CompactionSummary {
  /** Last message seq covered by this summary (inclusive). */
  upToSeq: number
  /** Total historical messages folded into this summary. */
  summarizedCount: number
  /** Structured checkpoint summary text. */
  summary: string
  updatedAtMs: number
}

/** One tool invocation performed by an Agent-mode bot during a turn. */
export interface ToolStep {
  callId: string
  name: string
  /** Short, truncated preview of the raw JSON arguments. */
  argsPreview: string
  status: 'running' | 'done' | 'error'
  /** Waiting for an available subagent slot. */
  queued?: boolean
  /** Short, truncated preview of the tool result text. */
  resultPreview?: string
  permissionIssue?: import('./permissionIssues.ts').PermissionIssue
  /** The user declined this call. It is a decision, not a malfunction. */
  declined?: boolean
  /** For transparent cete_dm delegation: target teammate identity, reasoning, and nested tool steps. */
  dmTargetId?: string
  dmTargetName?: string
  subReasoning?: string
  subSteps?: ToolStep[]
  /** The checklist this call wrote. Only the newest one of a reply is kept. */
  todos?: import('./plan.ts').TodoItem[]
  startedAtMs: number
  endedAtMs?: number
}

export interface FileChange {
  id: string
  folder?: string
  file: string
  kind: 'add' | 'edit' | 'delete'
  added: number
  removed: number
}

export interface ChangeDetail {
  before: string | null
  after: string | null
  state: 'applied' | 'undone' | 'conflict'
  writable: boolean
  lines: { type: 'add' | 'delete' | 'same'; value: string }[]
}

export interface MessageQuote {
  messageId: string
  role: 'user' | 'bot'
  senderId?: string
  senderName: string
  /** Truncated single-line preview of the quoted message. */
  preview: string
  /** Where the preview contains a generated label. An empty list marks a literal excerpt. */
  previewLabels?: QuotePreviewLabel[]
}

export interface QuotePreviewLabel {
  offset: number
  kind: 'code' | 'attachment'
}

export interface QuotedMessage {
  /** Optional reference to an earlier message quoted/replied to by the user. */
  replyTo?: MessageQuote
  /** Further passages quoted by the same message. Hosts from before several quotes ignore them. */
  moreQuotes?: MessageQuote[]
}

export interface MessageRecord extends QuotedMessage {
  notice?: Notice
  taskReceipt?: boolean
  /** Public result reference. The task owns the full text, the notice holds a snapshot. */
  delivery?: {
    taskId: string
    kind: 'contribution' | 'answer' | 'report'
    groupId?: string
    length: number
  }
  changes?: FileChange[]
  /** Versions of shared room conclusions directly used in this reply. No source IDs or text. */
  sharedDecisionRefs?: Array<{ id: string; updatedAtMs: number }>
  /** Read-time flag only. The original message remains unchanged. */
  outdatedBasis?: boolean
  /** A room dispatch receipt. Older clients still display the original text. */
  crew?: { mode: 'parallel' | 'sequence'; taskIds: string[] }
  reviewTaskId?: string
  reviewLimited?: boolean
  reviewerBotId?: string
  seq: number
  id: string
  role: 'user' | 'bot'
  /** For room replies or bot attribution. */
  senderId?: string
  senderName?: string
  senderColor?: string
  senderAvatar?: string
  /** In a room, which teammate's @mention triggered this reply. */
  replyToBotId?: string
  replyToBotName?: string
  /** Teammates explicitly @mentioned in this message. */
  mentionedBotNames?: string[]
  /** Handoff depth in a room, starting at 1. */
  round?: number
  /** Where a room speaker started, before any overlapping task receipts arrived. */
  replyStart?: { afterSeq: number; atMs: number }
  /** Set when several members answered at the same time. */
  together?: ReplyGroup
  /** Original prompt, history boundary and same-run replies after that boundary. */
  resumeContext?: { userMessageId: string; beforeSeq: number; replyIds?: string[] }
  handoffObjective?: string
  /** When role === 'user' in a bot's DM thread was actually sent by another bot via cete_dm. */
  dmFromBotId?: string
  dmFromBotName?: string
  dmFromColor?: string
  dmFromAvatar?: string
  /** Written by the app when a background command ended. The text is for the model. */
  finishedCommand?: { command: string; exitCode?: number }
  text: string
  reasoning?: string
  /** Ordered visible progress for replies with more than one work stage. */
  replyStages?: import('./sessions/reply-stages.ts').ReplyStage[]
  /** Agent-mode tool steps performed during this reply. */
  steps?: ToolStep[]
  /** This reply is a plan the user can accept. */
  plan?: true
  /** Milliseconds spent in the reasoning phase (first reasoning token → first answer token). */
  thinkingMs?: number
  /** Total wall-clock milliseconds for this reply. */
  durationMs?: number
  attachments?: PublicAttachment[]
  modelUsed?: string
  modeUsed?: BotMode
  usage?: MessageUsage
  /** Explicit skills invoked by the user via /skill menu on this message. */
  explicitSkillIds?: string[]
  /** Context trace recording loaded memories and skills for this bot reply. */
  contextTrace?: ContextTrace
  status: 'done' | 'error' | 'aborted'
  /** Distinguishes a per-turn timeout abort from a user cancellation. */
  abortedReason?: 'timeout' | 'user'
  error?: string
  timestampMs: number
}

export interface BotTeamActivityItem {
  roomId: string
  /** Omitted for activity in the room's original conversation. */
  sessionId?: string
  roomName: string
  roomColor: string
  roomAvatar?: string
  /** Whether this bot is still currently a member of the source room. */
  isCurrentMember: boolean
  messageId: string
  seq: number
  text: string
  replyToBotName?: string
  /** True when this activity item came from an in-room cete_dm consultation/delegation. */
  viaDm?: boolean
  dmPrompt?: string
  mentionedBotNames?: string[]
  round?: number
  modelUsed?: string
  modeUsed?: BotMode
  durationMs?: number
  status: 'done' | 'error' | 'aborted'
  abortedReason?: 'timeout' | 'user'
  error?: string
  timestampMs: number
}

export interface BotTeamActivityResult {
  bot: PublicBotRecord
  items: BotTeamActivityItem[]
  total: number
  hasMore: boolean
}

export interface ReasoningEffortOption {
  id: string
  name: string
  description?: string
}

export interface ModelReasoningInfo {
  efforts: ReasoningEffortOption[]
  defaultEffort?: string
}

export interface AvailableModelInfo {
  provider: string
  providerName: string
  id: string
  name: string
  description?: string
  supportsImages?: boolean
  contextWindow?: number
  /** The percentage of the context at which earlier steps are summarized. */
  compactAt?: number
  reasoning?: ModelReasoningInfo
  /** Offers quicker replies at a higher usage. */
  fast?: boolean
  /** Uses them unless a session says otherwise. */
  fastDefault?: boolean
  available: boolean
  unavailableReason?: string
}

/** A data file that could not be read. The original is kept in the `damaged` folder. */
export interface DamagedFile {
  id: string
  kind: 'memory' | 'skills' | 'sessions' | 'projects'
  atMs: number
}

/** A model from a configured provider, with its effort when the model offers levels. */
export interface ModelSelection {
  provider: string
  model: string
  reasoningEffort?: string
}

export interface CeteStatusSnapshot {
  damaged?: DamagedFile[]
  ok: true
  version: string
  dataDir: string
  botsCount: number
  roomsCount: number
  skillsCount: number
  memoriesCount?: number
  pendingMemoriesCount?: number
  activeTasksCount?: number
  unreadInboxCount?: number
  activeRunsCount: number
  defaultSelection: ModelSelection | null
  models: AvailableModelInfo[]
}

/** A tool call that cannot continue until the user answers. */
export interface PendingApproval {
  id: string
  botId: string
  botName: string
  /** Room or agent whose conversation is waiting. */
  targetId: string
  targetName: string
  sessionId?: string
  taskId?: string
  callId?: string
  tool: string
  /** What the user is deciding, so each client can word it in its own language. */
  kind: 'create' | 'edit' | 'roster' | 'web' | 'tool'
  path?: string
  /** Redacted diff, command or arguments. */
  detail?: string
  /** The host could not show everything. Never offer a silent approval of hidden content. */
  truncated?: boolean
  reason?: { zh?: string; en?: string }
  /** The host can remember this kind of request for the current session. */
  canRemember: boolean
  /** The commands a remembered answer covers, such as `npm test`. */
  rememberFor?: string
  createdAtMs: number
}

export type ApprovalDecision = 'allow' | 'allow-session' | 'deny'

/** The latest reply in a conversation failed. Reading it is tracked by each client. */
export interface FailedConversation {
  targetId: string
  sessionId: string
  legacy: boolean
  atMs: number
  error?: string
}

/** A command that goes on after the reply that started it. */
export interface RunningCommand {
  id: string
  command: string
  description?: string
  targetId: string
  sessionId?: string
  botId: string
  startedAtMs: number
}

export interface AttentionSnapshot {
  /** Active assignments only. No prompts, tool arguments, results or private drafts. */
  activity?: TaskActivity[]
  commands: RunningCommand[]
  approvals: PendingApproval[]
  failures: FailedConversation[]
  tasks: TaskIssue[]
  /** Agents and rooms at work on this host, including runs that no open page started. */
  running: string[]
}

export interface TaskActivity {
  taskId: string
  conversationId: string
  sessionId?: string
  ownerId: string
  status: 'pending' | 'running' | 'waiting' | 'paused'
  reviewPhase?: 'plan' | 'review'
  dependsOnTaskIds?: string[]
  step?: ActivityStep
  checking?: boolean
}

export type ActivityStep = Pick<ToolStep, 'name' | 'status' | 'queued'> & { file?: string }

/** Members who answer at the same time. `index` is the order the user addressed them in. */
export interface ReplyGroup {
  id: string
  index: number
}

/** A model request that failed temporarily and will be sent again after `delayMs`. */
export interface RetryNotice {
  attempt: number
  maxAttempts: number
  delayMs: number
}

/** What the failed attempt had already streamed, counted from the end of the reply. */
export interface DiscardedOutput {
  text: number
  reasoning: number
}

export type CeteStreamEvent = { targetId?: string; sessionId?: string; eventSeq?: number } & (
  | { type: 'agent-waiting'; runId: string; botId: string; botName: string }
  | { type: 'run-start'; runId: string; botId: string; userMessage: MessageRecord }
  | {
      type: 'bot-start'
      runId: string
      botId: string
      botName: string
      botColor: string
      botAvatar?: string
      mode: BotMode
      modelUsed: string
      replyToBotName?: string
      replyStart?: MessageRecord['replyStart']
      together?: ReplyGroup
      turnIndex?: number
      maxTurns?: number
    }
  | {
      type: 'queue-update'
      runId: string
      currentBotId: string
      /** Everyone replying right now, when several members answer at the same time. */
      activeBotIds?: string[]
      queuedBotIds: string[]
      turnIndex: number
      maxTurns: number
    }
  | { type: 'dm-activity'; runId: string; botId: string; senderName: string; active: boolean }
  | { type: 'tool-call'; runId: string; botId: string; step: ToolStep }
  | { type: 'tool-result'; runId: string; botId: string; step: ToolStep }
  | { type: 'reasoning-delta'; runId: string; botId: string; delta: string }
  | { type: 'model-retry'; runId: string; botId: string; notice: RetryNotice; discarded: DiscardedOutput }
  | { type: 'text-delta'; runId: string; botId: string; delta: string }
  | { type: 'bot-done'; runId: string; botId: string; message: MessageRecord; replacesMessageId?: string }
  | { type: 'bot-error'; runId: string; botId: string; error: string; message?: MessageRecord; replacesMessageId?: string }
  | { type: 'run-done'; runId: string; replies: MessageRecord[] }
  | { type: 'run-error'; runId: string; error: string }
)

export interface WorkspaceFileEntry {
  name: string
  kind: 'file' | 'dir'
  size?: number
}

export type WorkspaceDirStatus = 'ok' | 'missing' | 'not_dir' | 'unreadable' | 'symlink'

export interface WorkspaceDirSnapshot {
  workspaceDir: string
  isCustomCwd: boolean
  isPrimary: boolean
  exists: boolean
  status?: WorkspaceDirStatus
  files: WorkspaceFileEntry[]
  /** Entries left out of a very large folder. */
  omitted?: number
}

export interface WorkspaceFilesSnapshot {
  workspaceDir: string
  isCustomCwd: boolean
  exists: boolean
  status?: WorkspaceDirStatus
  files: WorkspaceFileEntry[]
  omitted?: number
  extraDirs?: WorkspaceDirSnapshot[]
}

export interface HistorySearchHit {
  sessionId?: string
  botId: string
  botName: string
  messageId: string
  seq: number
  snippet: string
  timestampMs: number
}

export interface TeamDraft {
  channelMemory?: string
  name: string
  description: string
  roles: Array<{
    name: string
    avatarPreset?: string
    description: string
    systemPrompt: string
    mode: BotMode
  }>
}

export interface ScheduledTask {
  sessionId?: string
  id: string
  name: string
  botId: string
  prompt: string
  /** Optional explicit skill IDs bound to this scheduled routine. */
  skillIds?: string[]
  intervalMinutes: number
  /** Optional 5-field cron expression (min hour dom month dow), e.g. "0 9 * * *". Takes precedence over intervalMinutes when set. */
  cron?: string
  enabled: boolean
  nextAtMs: number
}

export interface ScheduledRun {
  sessionId?: string
  id: string
  taskId: string
  taskName: string
  botId: string
  status: 'running' | 'completed' | 'partial' | 'failed' | 'interrupted'
  startedAtMs: number
  finishedAtMs?: number
  conversationRunId?: string
  detail?: string
  /** The host template for new outcomes. Older records contain only detail. */
  notice?: Notice
}

export type CollabTaskStatus = 'pending' | 'running' | 'waiting' | 'paused' | 'completed' | 'failed' | 'cancelled'
export type CollabTaskTerminationReason = 'completed' | 'timeout' | 'user_cancelled' | 'error'

export interface HostToolInfo {
  name: string
  description: string
  denied?: boolean
}

export interface CollabTaskLiveProgress {
  step?: ActivityStep
  reviewing?: boolean
  planning?: boolean
  elapsedMs: number
  lastActivityAtMs: number
  stepCount: number
  currentStep?: string
  recentSteps?: Array<{ name: string; status: 'running' | 'done' | 'error'; argsPreview?: string }>
  previewText?: string
  canSteer?: boolean
}

export interface DeliveryChecks {
  files: string[]
  projectCommand?: string
  command?: string
}

export interface ReviewFinding {
  id: number
  status: 'pass' | 'fail' | 'unverified'
  evidence: string
}

export interface ReviewEntry {
  /** A sealed submission awaits evidence rather than an edit. */
  missingEvidence?: boolean
  reviewerId?: string
  /** No verdict was cast. A retry uses the same sealed submission. */
  interrupted?: boolean
  /** Absent on legacy receipts. A host interruption is not a vote by the reviewer. */
  source?: 'reviewer' | 'host' | 'decision'
  /** Confirmed nonzero exit on the submitted revision, not an interrupted command. */
  failedCheck?: boolean
  /** IDs only. A replacement draft must reload these current room decisions. */
  refreshDecisionIds?: string[]
  /** Common room records loaded by both parties, not proof of use. */
  sharedRoomMemories?: number
  /** Unverified reviewer hypothesis. Never a command or test receipt. */
  probe?: { input: string; expected: string }
  findings?: ReviewFinding[]
  proofs?: string[]
  atMs: number
  preview: string
  reason: string
  /** A host check's explanation. Reviewer evidence is always plain content. */
  reasonNotice?: Notice
  outcome: 'returned' | 'paused' | 'accepted'
}

export interface TaskAcceptance {
  /** Original room assignment, resolved only inside the task's conversation. */
  requestMessageId?: string
  itemized?: boolean
  workspace?: string
  plan?: { scope: 'project' | 'limited' | 'content'; summary: string }
  checks?: DeliveryChecks
  reviewer?: { id: string; name: string }
  reviews?: ReviewEntry[]
  firstLineChoices?: string[]
  criteria: string[]
  maxReworks: number
  /** Only implicit, model-selected review terms can be revised by a coordinator. */
  adaptive?: boolean
  /** Independent checks attached to a sealed submission, revalidated on review. */
  evidenceTaskIds?: string[]
  reworks: { atMs: number; reason: string }[]
  evidence?: string
  manifest?: { name: string; bytes: number; sha256: string }[]
}

export type TaskTextField = 'objective' | 'result' | 'body'
export interface TaskTextPage {
  text: string
  nextOffset?: number
}

/** A room's background task that cannot go on without the user. */
export interface TaskIssue extends Pick<CollabTaskRecord, 'kind' | 'decisionFor' | 'needsDecision'> {
  taskId: string
  conversationId: string
  sessionId?: string
  ownerId: string
  ownerName: string
  objective: string
  reason: 'answer' | 'missing' | 'review' | 'plan' | 'verification' | 'file_conflict' | 'interrupted' | 'review_interrupted'
  minutes: number
  blocked: number
}

export interface TaskQuestion {
  memoryRef?: JudgmentRef
  id: string
  question: string
  options: string[]
  askedAtMs: number
}

/** A decision is scoped to the attempt that requested it. */
export interface TaskDecision {
  taskId: string
  attempt: number
  reason: 'retry' | 'evidence' | 'revision' | 'choice'
}

export interface CollabTaskRecord {
  kind?: 'work' | 'studio' | 'decision'
  studioPhase?: 'work' | 'review'
  attempt?: number
  needsDecision?: TaskDecision['reason']
  decisionFor?: TaskDecision
  decision?: string
  noShell?: boolean
  requestMessageId?: string
  sessionId?: string
  question?: TaskQuestion
  answers?: (TaskQuestion & { answer: string; answeredAtMs: number })[]
  reviewPhase?: 'plan' | 'review'
  reviewQueuedAtMs?: number
  objectiveMore?: boolean
  resultMore?: boolean
  /** Owner history remains available even if a room decision no longer applies. */
  outdatedBasis?: boolean
  acceptance?: TaskAcceptance
  id: string
  parentTaskId?: string
  chainId?: string
  conversationId: string
  conversationName?: string
  requesterId: string
  requesterName: string
  ownerId: string
  ownerName: string
  objective: string
  mode: 'sync' | 'async' | 'public'
  status: CollabTaskStatus
  pauseReason?: 'interrupted' | 'file_conflict' | 'verification'
  verifierId?: string
  inspectOnly?: boolean
  dependsOnTaskIds?: string[]
  notifyBotId?: string
  notifyBotName?: string
  hopCount?: number
  timeoutSec?: number
  terminationReason?: CollabTaskTerminationReason
  runnerId?: string
  postResultToConversation?: boolean
  leaseExpiresAtMs?: number
  liveProgress?: CollabTaskLiveProgress
  result?: string
  error?: string
  createdAtMs: number
  startedAtMs?: number
  completedAtMs?: number
  updatedAtMs: number
}

export type InboxItemKind = 'task_completed' | 'task_failed' | 'task_assigned' | 'task_question' | 'mention' | 'note'

export interface InboxItemRecord {
  sessionId?: string
  bodyMore?: boolean
  id: string
  recipientId: string
  fromBotId?: string
  fromBotName?: string
  conversationId?: string
  conversationName?: string
  taskId?: string
  kind: InboxItemKind
  title: string
  body: string
  /** A host-authored body, present when the body is available in full. */
  bodyNotice?: Notice
  read: boolean
  createdAtMs: number
}

export const DISPATCH_MODES = ['chat', 'parallel', 'review', 'sequence'] as const
export type DispatchMode = typeof DISPATCH_MODES[number]

export interface OutgoingMessage extends QuotedMessage {
  sessionId?: string
  id: string
  text: string
  attachmentIds: string[]
  fileNames: string[]
  explicitSkillIds?: string[]
  dispatchMode?: DispatchMode
  reviewReworks?: number
  /** Overrides the order read from the message when several members are mentioned. */
  replyOrder?: ReplyOrder
  error?: string
  /** Waiting for the user after they stopped the reply ahead of it. */
  held?: boolean
}

export interface DeliverySnapshot {
  historyRevision?: string
  queued: OutgoingMessage[]
  active?: { id: string; local: boolean; waitingFor?: string; recoveryRemainingMs?: number }
  revision: number
}
