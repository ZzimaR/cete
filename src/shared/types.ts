export type BotKind = 'bot' | 'room'

export type BotMode = 'chat' | 'agent'

export type RoomMode = 'once' | 'relay' | 'roundtable' | 'coordinator'

export type ModelSource = 'dsh' | 'custom'

export type ProjectRole = 'rd' | 'qa'

export interface RoleMemoryConfig {
  /** Opt-in switch (default false). When enabled, content is injected only into this bot's own project stage turns. */
  enabled: boolean
  /** Manual editable private instruction memory for this role. Never auto-learned across projects. */
  content: string
}

export interface BotModelConfig {
  /** 'dsh' uses DSH's configured ctx.llm providers; 'custom' calls an OpenAI-compatible HTTP endpoint. */
  source: ModelSource
  /** DSH provider id (e.g. 'deepseek-official', 'openai', ...). Empty means inherit default. */
  provider?: string
  /** Model id. Empty means inherit default. */
  model?: string
  /** Custom OpenAI-compatible base URL (e.g. 'https://api.openai.com/v1'). */
  baseUrl?: string
  /** Environment variable name holding the API key for custom endpoints. */
  apiKeyEnv?: string
  /** Optional direct API key (stored locally in $DSH_HOME/cete/bots.json, never sent back to browser). */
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

export interface SkillRecord {
  id: string
  name: string
  description: string
  instructions: string
  createdAtMs: number
  updatedAtMs: number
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
  /** Assigned private skill IDs from the shared Cete skill library (opt-in, bots only). */
  skillIds?: string[]
  /** Optional list of host/MCP tool names explicitly denied for this Agent role (bots only). */
  deniedTools?: string[]
  /** When true, this Agent bot is allowed to invoke `cete_bot_manage` to create/edit bots and teams on user request. */
  canManageBots?: boolean
  /** Explicitly configured opt-in project runner role capabilities (bots only). */
  projectRoles?: ProjectRole[]
  /** Per-role private manual editable instruction memory (opt-in, default disabled, bots only). */
  roleMemory?: RoleMemoryConfig
  /** Shared project/channel memory & notes (rooms only), injected for every teammate in the channel. */
  channelMemory?: string
  /** Room collaboration mode when kind === 'room' (default: 'relay'). */
  roomMode?: RoomMode
  /** Maximum bot replies per user prompt in a room (default: 8, range 1..16). */
  maxTurns?: number
  /** Working directory for mode === 'agent' bots, or explicit shared working directory for kind === 'room' (overrides member bot cwd; empty falls back to managed Cete workspace dir). Not a security sandbox. */
  cwd?: string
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
  inputTokens?: number
  outputTokens?: number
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
  /** Short, truncated preview of the tool result text. */
  resultPreview?: string
  /** For transparent cete_dm delegation: target teammate identity, reasoning, and nested tool steps. */
  dmTargetId?: string
  dmTargetName?: string
  subReasoning?: string
  subSteps?: ToolStep[]
  startedAtMs: number
  endedAtMs?: number
}

export interface MessageRecord {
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
  /** Discussion round index (1-based) in room relay/roundtable runs. */
  round?: number
  /** When role === 'user' in a bot's DM thread was actually sent by another bot via cete_dm. */
  dmFromBotId?: string
  dmFromBotName?: string
  dmFromColor?: string
  dmFromAvatar?: string
  text: string
  reasoning?: string
  /** Agent-mode tool steps performed during this reply. */
  steps?: ToolStep[]
  /** Milliseconds spent in the reasoning phase (first reasoning token → first answer token). */
  thinkingMs?: number
  /** Total wall-clock milliseconds for this reply. */
  durationMs?: number
  attachments?: PublicAttachment[]
  modelUsed?: string
  modeUsed?: BotMode
  usage?: MessageUsage
  status: 'done' | 'error' | 'aborted'
  /** Distinguishes a per-turn timeout abort from a user cancellation. */
  abortedReason?: 'timeout' | 'user'
  error?: string
  timestampMs: number
}

export interface BotTeamActivityItem {
  roomId: string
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
  reasoning?: ModelReasoningInfo
  available: boolean
  unavailableReason?: string
}

export interface CeteStatusSnapshot {
  ok: true
  version: string
  dataDir: string
  botsCount: number
  roomsCount: number
  skillsCount: number
  projectsCount?: number
  activeRunsCount: number
  activeProjectRunsCount?: number
  hasLlm: boolean
  hasAgents: boolean
  hasJobs: boolean
  hasApproval: boolean
  defaultSelection: { provider: string; model: string; reasoningEffort?: string } | null
  models: AvailableModelInfo[]
}

export type CeteStreamEvent =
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
      turnIndex?: number
      maxTurns?: number
    }
  | {
      type: 'queue-update'
      runId: string
      currentBotId: string
      queuedBotIds: string[]
      turnIndex: number
      maxTurns: number
    }
  | { type: 'tool-call'; runId: string; botId: string; step: ToolStep }
  | { type: 'tool-result'; runId: string; botId: string; step: ToolStep }
  | { type: 'reasoning-delta'; runId: string; botId: string; delta: string }
  | { type: 'text-delta'; runId: string; botId: string; delta: string }
  | { type: 'bot-done'; runId: string; botId: string; message: MessageRecord }
  | { type: 'bot-pass'; runId: string; botId: string; botName: string; round?: number }
  | { type: 'bot-error'; runId: string; botId: string; error: string; message?: MessageRecord }
  | { type: 'run-done'; runId: string; replies: MessageRecord[] }
  | { type: 'run-error'; runId: string; error: string }

export type ProjectStatus =
  | 'queued'
  | 'running'
  | 'paused'
  | 'interrupted'
  | 'completed'
  | 'stopped'
  | 'failed'

export type ProjectStageKind = 'rd_implement' | 'qa_review' | 'rd_fix'

export type ProjectPauseReason =
  | 'user_paused'
  | 'no_eligible_role'
  | 'validation_failed'
  | 'fix_cap_exhausted'
  | 'total_limit_exhausted'
  | 'unsupported_host'
  | 'stage_error'
  | 'approval_required'
  | 'interrupted'

export interface WorkspaceSnapshot {
  hash: string
  fileCount: number
  totalBytes: number
  files: string[]
  truncated: boolean
  symlinksSkipped: number
  fileDigests?: Record<string, string>
}

export interface QaCheck {
  criterion: number
  outcome: 'pass' | 'fail' | 'unverified'
  evidence: string
}

export interface QaVerdict {
  verdict: 'pass' | 'fail'
  reviewedRevision: string
  summary: string
  evidence: string[]
  issues?: string[]
  memorySuggestion?: string
  checks?: QaCheck[]
}

export interface ProjectStageRecord {
  id: string
  attempt: number
  stage: ProjectStageKind
  role: ProjectRole
  botId: string
  botName: string
  status: 'running' | 'passed' | 'returned' | 'failed' | 'interrupted' | 'aborted'
  startedAtMs: number
  endedAtMs?: number
  workspaceBeforeHash: string
  workspaceAfterHash?: string
  deliverableFiles?: string[]
  fileDigests?: Record<string, string>
  usage?: MessageUsage
  jobId?: string
  jobStatus?: string
  expectedRevisionHash?: string
  verdict?: QaVerdict
  summary?: string
  evidence?: string[]
  rawOutputPreview?: string
  steps?: ToolStep[]
  modelUsed?: string
  error?: string
}

export interface ProjectActiveAttempt {
  attemptId: string
  stageId: string
  stage: ProjectStageKind
  role: ProjectRole
  botId: string
  botName: string
  startedAtMs: number
  workspaceBeforeHash: string
}

export interface ProjectRecord {
  id: string
  name: string
  goal: string
  acceptance: string
  plan: string
  /** Optional team room ID restricting eligible RD/QA candidates to that room's member pool. */
  teamRoomId?: string
  /** Managed isolated workspace directory under Cete storage. */
  workspaceDir: string
  status: ProjectStatus
  nextStage: ProjectStageKind
  pauseReason?: ProjectPauseReason
  pauseMessage?: string
  rdBotId?: string
  rdBotName?: string
  qaBotId?: string
  qaBotName?: string
  waitingForBotId?: string
  deliverableRevisionHash?: string
  excludedPaths?: string[]
  confirmedRevision?: { hash: string; atMs: number }
  lastQaIssues?: string[]
  qaReturnCount: number
  maxQaReturns: number
  totalStagesExecuted: number
  maxTotalStages: number
  /** Manual editable project-scoped notes. Never auto-copied across projects. */
  projectMemory: string
  useRoleMemory?: boolean
  suggestMemory?: boolean
  /** Durable in-flight attempt marker used to detect mid-stage restarts conservatively. */
  activeAttempt?: ProjectActiveAttempt | null
  timeline: ProjectStageRecord[]
  createdAtMs: number
  updatedAtMs: number
}

export type ProjectStreamEvent =
  | { type: 'project-update'; project: ProjectRecord }
  | { type: 'stage-reasoning-delta'; projectId: string; stageId: string; delta: string }
  | { type: 'stage-text-delta'; projectId: string; stageId: string; delta: string }
  | { type: 'stage-tool-call'; projectId: string; stageId: string; step: ToolStep }
  | { type: 'stage-tool-result'; projectId: string; stageId: string; step: ToolStep }

export interface WorkspaceFileEntry {
  name: string
  kind: 'file' | 'dir'
  size?: number
}

export interface WorkspaceFilesSnapshot {
  workspaceDir: string
  isCustomCwd: boolean
  exists: boolean
  files: WorkspaceFileEntry[]
}

export interface HistorySearchHit {
  botId: string
  botName: string
  messageId: string
  seq: number
  snippet: string
  timestampMs: number
}

export interface TeamDraft {
  name: string
  description: string
  roles: Array<{
    name: string
    description: string
    systemPrompt: string
    mode: BotMode
    projectRoles?: ProjectRole[]
  }>
}

export interface ScheduledTask {
  id: string
  name: string
  botId: string
  prompt: string
  intervalMinutes: number
  /** Optional 5-field cron expression (min hour dom month dow), e.g. "0 9 * * *". Takes precedence over intervalMinutes when set. */
  cron?: string
  enabled: boolean
  nextAtMs: number
}

export interface ScheduledRun {
  id: string
  taskId: string
  taskName: string
  botId: string
  status: 'running' | 'completed' | 'partial' | 'failed' | 'interrupted'
  startedAtMs: number
  finishedAtMs?: number
  conversationRunId?: string
  detail?: string
}
