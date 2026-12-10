import { clip } from './text.ts'
import manifest from '../../package.json'
import { customModelEndpoint, customModelEnvironmentKey } from './custom-model.ts'
import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import type { AgentHandle } from '@deepseek-ai/dsh-agent'
import type { JobRegistry, JobId } from '@deepseek-ai/dsh-jobs'
import {
  createAssistantMessage,
  createToolResultMessage,
  createUserMessage,
  ReasoningEffortId,
  type ContentBlock,
  type LlmRuntime,
  type RequestMessage,
  type ToolCallBlock,
  type ToolCallId,
  type ToolSchema,
} from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type {
  CeteStatusSnapshot,
  CeteStreamEvent,
  AvailableModelInfo,
  BotRecord,
  CollabTaskLiveProgress,
  CollabTaskRecord,
  CompactionSummary,
  HostToolInfo,
  MessageRecord,
  MessageUsage,
  PublicAttachment,
  RoomMode,
  ToolStep,
  TeamDraft,
} from '../shared/types.ts'
import { type RawCeteConfig, readCeteConfig, type ResolvedCeteConfig } from './config.ts'
import { CeteError, errorMessage, isAbortError } from './errors.ts'
import { BUTLER_CREATION_GUIDANCE, BUTLER_SYSTEM_PROMPT, LEGACY_BUTLER_PROMPT } from '../shared/butler.ts'
import { CeteSchedules } from './schedules.ts'
import { CeteMemoryService } from './memory/service.ts'
import { buildDeliveryStageSummary, cascadeFailDependents, reportTaskError } from './tasks/lifecycle.ts'
import {
  buildRoutingPrompt, communicationProfile, describeBotCapabilities, extractExplicitRoomMentions,
  isDirectAssignment, parseSpeakers,
} from './collaboration/router.ts'
import { combineSignals, combineSignalsWithWatchdog } from './watchdog.ts'
import {
  TaskExecutor, MAX_ASYNC_HOPS, MAX_DM_CALLS_PER_RUN, TASK_LEASE_HEARTBEAT_MS, TASK_LEASE_TTL_MS,
  type ActiveAsyncTaskState, type CollaborationContext, type TeammateResult,
} from './tasks/executor.ts'
import { CeteTaskInboxService } from './tasks/service.ts'
import { recallMemories } from './memory/retrieval.ts'
import {
  buildMemoryExtractionPrompt,
  MEMORY_EXTRACTION_SYSTEM_PROMPT,
  parseExtractionSuggestions,
  shouldAttemptMemoryExtraction,
} from './memory/extraction.ts'
import { registerAgentExperienceTools } from './agent-tools.ts'
import { buildTurnContext } from './context/builder.ts'
import { buildSkillDraftPrompt, parseSkillDraft, SKILL_DRAFT_SYSTEM_PROMPT, type SkillDraft } from './skills/generator.ts'
import { CeteStore, normalizeAndValidateCwd, toPublicAttachment } from './store.ts'

export const CETE_VERSION = manifest.version

interface ResolvedRoute {
  source: 'dsh' | 'custom'
  provider: string
  model: string
  baseUrl?: string
  apiKey?: string
  temperature?: number
  maxTokens?: number
  reasoningEffort?: string
}

interface TurnStreamCallbacks {
  onReasoningDelta?: (delta: string) => void
  onTextDelta?: (delta: string) => void
  onToolCall?: (step: ToolStep) => void
  onToolResult?: (step: ToolStep) => void
}

function toolResultText(message: unknown): string {
  const content = (message as { content?: unknown } | undefined)?.content
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((b) => {
      const block = b as { type?: string; text?: string }
      return block?.type === 'text' && typeof block.text === 'string' ? block.text : ''
    })
    .filter(Boolean)
    .join('\n')
}

interface TurnOutput {
  text: string
  reasoning?: string
  steps?: ToolStep[]
  invokedSkillIds?: string[]
  modelUsed: string
  usage?: MessageUsage
}

interface ActiveRun {
  afterDispatch?: () => void
  runId: string
  botId: string
  controller: AbortController
  startedAtMs: number
}

export interface AskOptions {
  botIdOrName: string
  text: string
  attachmentIds?: string[]
  files?: string[]
  timeoutSec?: number
  roomMode?: RoomMode
  maxTurns?: number
  /** When true in a room, dispatch targeted/assigned specialists as background async tasks and return immediately. */
  asyncDispatch?: boolean
  signal?: AbortSignal
  onEvent?: (event: CeteStreamEvent) => void
  /** Optional parent DSH session id for native approval routing when invoked from a DSH agent tool. */
  parentSessionId?: SessionId
  /** Optional delegation depth when invoked from a DSH agent tool. */
  delegationDepth?: number
  /** Explicit skill IDs invoked by the user via /skill picker. */
  explicitSkillIds?: string[]
  /** Breakpoint resume: retry/continue starting from this aborted or failed bot message without re-running earlier speakers. */
  resumeFromMessageId?: string
  /** Internal: attribution when a message is sent by another Bot via cete_dm. */
  dmFrom?: { id: string; name: string; color: string; avatar?: string }
  /** Internal: active DM call stack for cycle/depth prevention. */
  dmCallStack?: string[]
}

export interface AskResult {
  runId: string
  target: BotRecord
  userMessage: MessageRecord
  replies: MessageRecord[]
}

const CETE_DM_TOOL_SCHEMA: ToolSchema = {
  name: 'cete_dm',
  description: 'Privately consult or delegate a sub-task to another teammate Bot and receive their reply directly without cluttering public threads or mutating their standalone 1:1 history.',
  parameters: {
    type: 'object',
    properties: {
      bot: {
        type: 'string',
        description: 'Target teammate Bot name or ID (cannot be yourself or a room).',
      },
      message: {
        type: 'string',
        description: 'State the assignment, necessary context and requested deliverable. A brief courteous closing is fine. Do not send a separate message just to thank or acknowledge a teammate.',
      },
    },
    required: ['bot', 'message'],
    additionalProperties: false,
  },
}

const CETE_HANDOFF_TOOL_SCHEMA: ToolSchema = {
  name: 'cete_handoff',
  description: 'Explicitly transfer the public speaking floor in this Team Room to another room teammate so they reply publicly next. Use ONLY when that teammate should genuinely present the next public reply; do NOT use for thanking or casual references.',
  parameters: {
    type: 'object',
    properties: {
      bot: {
        type: 'string',
        description: 'Target room teammate Bot name or ID to take the next public turn.',
      },
      reason: {
        type: 'string',
        description: 'Brief context or instruction for what the teammate should address publicly.',
      },
    },
    required: ['bot', 'reason'],
    additionalProperties: false,
  },
}

const CETE_DELEGATE_ASYNC_TOOL_SCHEMA: ToolSchema = {
  name: 'cete_delegate_async',
  description: 'Assign a background asynchronous task to a teammate Bot and return immediately with a taskId. The teammate works independently without a fixed total-duration cutoff (only an inactivity stall threshold) and posts results directly to this channel & Inbox, automatically triggering dependent tasks or waking the coordinator when done. NEVER pass a Cete taskId to DSH wait_agent; finish your turn after delegating.',
  parameters: {
    type: 'object',
    properties: {
      bot: {
        type: 'string',
        description: 'Target teammate Bot name or ID.',
      },
      objective: {
        type: 'string',
        description: 'Clear, self-contained task objective, artifact paths, and deliverable expectations.',
      },
      dependsOnTaskIds: {
        type: 'array',
        items: { type: 'string' },
        description: 'Optional list of upstream Cete taskIds that must complete before this task automatically starts (e.g. QA waiting on Dev).',
      },
      autoNotifyMe: {
        type: 'boolean',
        description: 'When true (default in rooms), automatically wake you up to review/advance once this task (and any sibling tasks) settle.',
      },
    },
    required: ['bot', 'objective'],
    additionalProperties: false,
  },
}

const CETE_TASK_STATUS_TOOL_SCHEMA: ToolSchema = {
  name: 'cete_task_status',
  description: 'Check the status and result of a delegated task by taskId, or list recent tasks in the current conversation.',
  parameters: {
    type: 'object',
    properties: {
      taskId: {
        type: 'string',
        description: 'Optional specific task ID to inspect. Omit to list recent tasks.',
      },
    },
    additionalProperties: false,
  },
}

interface ConversationEntry {
  kind: 'user' | 'self' | 'peer'
  authorName: string
  content: string
  images?: PublicAttachment[]
  isCurrentUserTask: boolean
}

interface ChatHistoryItem {
  role: 'user' | 'assistant'
  content: string
  images?: PublicAttachment[]
}

type DshImageMediaType = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'
const DSH_IMAGE_MEDIA_TYPES = new Set<string>(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

interface DshImageRef {
  attachmentId: string
  mediaType: DshImageMediaType
  bytes: number
  width: number
  height: number
  name?: string
}

interface DshAttachmentService {
  saveImage?: (input: { data: Uint8Array; mediaType: DshImageMediaType; name?: string }) => Promise<DshImageRef>
}

const MAX_INLINE_TEXT_ATTACHMENT_CHARS = 24_000
const AGENT_DENIED_TOOLS = ['cete_ask', 'cete_ask_team', 'cete_bot_manage', 'ask_user_question', 'wait_agent'] as const
const MAX_TASKS_PER_CHAIN = 24

/**
 * Apply a tool deny list onto a scoped DSH `tools` service.
 *
 * DSH `ToolsService.restrict()` validates every name in a single call atomically and
 * throws if any name is unknown in the current host, scope-local, or reserved (e.g.
 * `run_code`). Try the batch call first for the common fast path; if it throws,
 * fall back to per-tool `restrict({ deny: [name] })` calls (which intersect in DSH)
 * so one unrecognized or unrestrictable name never silently disables the rest of the
 * deny list (including built-in recursion/permission guards).
 */
function applyToolDenyList(
  tools: { restrict?: (f: { deny: string[] }) => () => void } | undefined,
  deny: readonly string[],
): void {
  if (!tools || typeof tools.restrict !== 'function' || deny.length === 0) return
  const unique = [...new Set(deny)]
  try {
    tools.restrict({ deny: unique })
    return
  } catch {
    // Fall back to individual restrictions so valid entries still take effect.
  }
  if (unique.length === 1) return
  for (const name of unique) {
    try {
      tools.restrict({ deny: [name] })
    } catch {
      // Skip unknown, scope-local, or reserved tool names without breaking the rest.
    }
  }
}
const MAX_DM_DEPTH = 3
const MAX_DM_MESSAGE_CHARS = 8_000
const ROUNDTABLE_PASS_RE = /^`?\[PASS\]`?[.。!！]?$/i

const ACCOUNT_PROVIDER_ROUTE = 'deepseek-account'
const OFFICIAL_PROVIDER_ROUTE = 'deepseek-official'
const OFFICIAL_API_KEY_REF = 'DEEPSEEK_API_KEY'

const DEEPSEEK_FALLBACK_CATALOG: ReadonlyArray<{ id: string; name: string; description: string; supportsImages?: boolean }> = [
  { id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash', description: '快速、低延迟、支持文本与图像', supportsImages: true },
  { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro', description: '更强的推理与复杂任务表现', supportsImages: false },
]

function safeGetService<T>(ctx: Context, key: string): T | undefined {
  try {
    return ctx.get(key as never) as T | undefined
  } catch {
    return undefined
  }
}

function friendlyProviderName(id: string, fallback?: string): string {
  if (id === ACCOUNT_PROVIDER_ROUTE) return 'DeepSeek 账号登录'
  if (id === OFFICIAL_PROVIDER_ROUTE) return 'DeepSeek 官方 API Key'
  return fallback && fallback.trim() ? fallback.trim() : id
}

function isMissingCredentialError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as { code?: unknown; message?: unknown }
  if (e.code === 'MISSING_CREDENTIAL') return true
  const msg = typeof e.message === 'string' ? e.message : String(err)
  return /MISSING_CREDENTIAL|no API key for provider route/i.test(msg)
}

async function checkProviderAvailability(ctx: Context, providerId: string): Promise<{ available: boolean; unavailableReason?: string }> {
  if (providerId === OFFICIAL_PROVIDER_ROUTE) {
    const creds = safeGetService<{ resolve?: (ref: string) => Promise<{ value?: unknown } | undefined> }>(ctx, 'credentials')
    try {
      const hit = await creds?.resolve?.(OFFICIAL_API_KEY_REF)
      if (hit && typeof hit.value === 'string' && hit.value.trim()) return { available: true }
    } catch {
      // Ignore resolution errors and fall through to env check
    }
    if (process.env[OFFICIAL_API_KEY_REF]?.trim()) return { available: true }
    return { available: false, unavailableReason: '未配置 DEEPSEEK_API_KEY（可在 DSH 设置 → 模型中填写）' }
  }
  if (providerId === ACCOUNT_PROVIDER_ROUTE) {
    const account = safeGetService<{ getState?: () => Promise<{ status?: unknown } | null | undefined> }>(ctx, 'deepseekAccount')
    if (!account?.getState) return { available: false, unavailableReason: '未检测到 DeepSeek 账号服务' }
    try {
      const state = await account.getState()
      if (state?.status === 'credential-stored') return { available: true }
      return { available: false, unavailableReason: '尚未登录 DeepSeek 账号' }
    } catch {
      return { available: false, unavailableReason: '无法读取 DeepSeek 账号状态' }
    }
  }
  return { available: true }
}

/**
 * Resolve the list of available models from DSH's `ctx.llm` runtime,
 * including live credential/account availability per provider route.
 */
export async function listDshModels(ctx: Context): Promise<{
  models: AvailableModelInfo[]
  defaultSelection: { provider: string; model: string; reasoningEffort?: string } | null
}> {
  const llm = safeGetService<LlmRuntime>(ctx, 'llm')
  const defaultMod = safeGetService<{ currentSelection?: () => { provider: string; model: string; reasoningEffort?: string } }>(ctx, 'agentDefaultModel')
  let defaultSelection: { provider: string; model: string; reasoningEffort?: string } | null = null
  try {
    const sel = defaultMod?.currentSelection?.()
    if (sel?.provider && sel?.model) {
      defaultSelection = {
        provider: sel.provider,
        model: sel.model,
        ...(sel.reasoningEffort ? { reasoningEffort: String(sel.reasoningEffort) } : {}),
      }
    }
  } catch {
    // Ignore unconfigured default selection
  }

  if (!llm || typeof llm.listProviders !== 'function') {
    return { models: [], defaultSelection }
  }

  const resolveReasoning = async (providerId: string, modelId: string): Promise<AvailableModelInfo['reasoning']> => {
    if (typeof llm.resolveModelInfo !== 'function') return undefined
    try {
      const info = await llm.resolveModelInfo(providerId, modelId)
      const efforts = info?.reasoning?.efforts
      if (Array.isArray(efforts) && efforts.length > 0) {
        return {
          efforts: efforts.map(e => ({
            id: String(e.id),
            name: e.name,
            ...(e.description ? { description: e.description } : {}),
          })),
          ...(info.reasoning?.defaultEffort ? { defaultEffort: String(info.reasoning.defaultEffort) } : {}),
        }
      }
    } catch {
      // Adapter does not expose extended model metadata
    }
    return undefined
  }

  const providers = llm.listProviders()
  const models: AvailableModelInfo[] = []
  for (const p of providers) {
    const availability = await checkProviderAvailability(ctx, p.id)
    let added = 0
    try {
      const list = await llm.listModels(p.id)
      for (const m of list) {
        const reasoning = await resolveReasoning(m.provider, m.id)
        models.push({
          provider: m.provider,
          providerName: friendlyProviderName(p.id, p.name),
          id: m.id,
          name: m.name,
          ...(m.description ? { description: m.description } : {}),
          supportsImages: Array.isArray(m.inputModalities) ? m.inputModalities.includes('image') : undefined,
          ...(reasoning ? { reasoning } : {}),
          available: availability.available,
          ...(availability.unavailableReason ? { unavailableReason: availability.unavailableReason } : {}),
        })
        added += 1
      }
    } catch {
      // Skip providers whose catalog temporarily fails
    }
    if (added === 0 && (p.id === OFFICIAL_PROVIDER_ROUTE || p.id === ACCOUNT_PROVIDER_ROUTE)) {
      for (const fb of DEEPSEEK_FALLBACK_CATALOG) {
        const reasoning = await resolveReasoning(p.id, fb.id)
        models.push({
          provider: p.id,
          providerName: friendlyProviderName(p.id, p.name),
          id: fb.id,
          name: fb.name,
          description: fb.description,
          supportsImages: fb.supportsImages,
          ...(reasoning ? { reasoning } : {}),
          available: availability.available,
          ...(availability.unavailableReason ? { unavailableReason: availability.unavailableReason } : {}),
        })
      }
    }
  }

  // If DSH's default selection points to an unavailable route (e.g. deepseek-official without API key)
  // while an available route exists (e.g. deepseek-account signed in), prefer the available route!
  if (defaultSelection) {
    const defAvail = await checkProviderAvailability(ctx, defaultSelection.provider)
    if (!defAvail.available) {
      const preferred =
        models.find(m => m.provider === ACCOUNT_PROVIDER_ROUTE && m.available && m.id === defaultSelection!.model)
        ?? models.find(m => m.provider === ACCOUNT_PROVIDER_ROUTE && m.available)
        ?? models.find(m => m.available)
      if (preferred) {
        defaultSelection = { provider: preferred.provider, model: preferred.id }
      }
    }
  } else {
    const firstAvailable = models.find(m => m.provider === ACCOUNT_PROVIDER_ROUTE && m.available)
      ?? models.find(m => m.available)
      ?? models[0]
    if (firstAvailable) {
      defaultSelection = { provider: firstAvailable.provider, model: firstAvailable.id }
    }
  }

  return { models, defaultSelection }
}

function buildCapabilityGuidance(
  speaker: BotRecord,
  peers: BotRecord[],
  hostToolNames: ReadonlySet<string>,
  canUseDmTool: boolean,
): string {
  const selfCaps = describeBotCapabilities(speaker, hostToolNames)
  const webPeers = peers.filter(p => p.id !== speaker.id && describeBotCapabilities(p, hostToolNames).hasWeb)

  const lines: string[] = [
    `Your current capability & permission profile: ${selfCaps.summary}.`,
    'Keep teammate messages concise. A brief thanks within a request or result is fine. Once the work is complete, do not send a separate thank-you, acknowledgment or handoff just for courtesy. Preserve user-requested quotations.',
    'Whenever you mention a teammate in your reply, use their exact @Name (e.g. @Orca) so the UI renders a clickable avatar link.',
  ]
  if (canUseDmTool) {
    lines.push('If the user explicitly asks you to contact, ask, or delegate to a specific teammate (e.g. "帮我找 Lumi 看看" / "帮我问问 Orca"), call `cete_dm` on the first named intermediary and pass along the requested next step, even when only a downstream teammate has the final tool. Let that teammate attempt the work. Use `cete_dm` for quick synchronous consultation, or, only when that tool is available, `cete_delegate_async` for long-running background work (the teammate will work asynchronously and deliver results to the Inbox & this chat). If available, use `cete_task_status` to check progress on delegated tasks.')
  }
  lines.push(
    'When a required permission is missing, briefly explain your current role settings in the user’s language. Recommend only teammates whose listed tools match this exact operation. Reading a URL is not web search. Never invent access or describe a tool failure as a permission issue.',
    'For a direct request, give the user a choice: click a capable @Name to open their chat' +
      (canUseDmTool ? ' or ask you to consult them. Wait for consent unless help was already requested. On consent use cete_dm; do not ask again.' : '. Do not promise to contact them.') +
      ' If nobody qualifies, say so and suggest the relevant permission. Avoid API setup lectures. For a delegated request you may privately consult an eligible teammate within the available budget.',
    webPeers.length ? 'Verified search teammates: ' + webPeers.map(p => '@' + p.name).join(', ') : 'No verified search teammates.',
  )
  return lines.join('\n')
}

function buildDmRosterHint(
  speaker: BotRecord,
  peers: BotRecord[],
  hostToolNames: ReadonlySet<string>,
  canUseDmTool: boolean,
): string {
  const others = peers.filter(p => p.kind === 'bot' && p.id !== speaker.id)
  if (others.length === 0) return buildCapabilityGuidance(speaker, [], hostToolNames, false)
  const rosterLines = others.map((m) => {
    const caps = describeBotCapabilities(m, hostToolNames)
    const desc = m.description ? `: ${m.description}` : ''
    return `- @${m.name} (${caps.summary})${desc} · ${communicationProfile(m)}`
  }).join('\n')
  const guidance = buildCapabilityGuidance(speaker, others, hostToolNames, canUseDmTool)
  const dmNote = canUseDmTool
    ? '\nYou can privately consult any teammate above using the `cete_dm` tool without mutating their standalone 1:1 history.'
    : ''
  return `\n\n[Workspace Teammates & Permissions]\nYou are "${speaker.name}". Other teammates available in this workspace:\n${rosterLines}\n\n${guidance}${dmNote}`
}

function buildRoomContextHint(
  speaker: BotRecord,
  room: BotRecord,
  allMembers: BotRecord[],
  roomMode: RoomMode,
  turnsRemaining: number,
  isCoordinatorSynthesis = false,
  hostToolNames: ReadonlySet<string> = new Set(),
  canUseDmTool = false,
): string {
  const coordinator = allMembers[0]
  const rosterLines = allMembers.map((m, idx) => {
    const roleTag = m.mode === 'agent' ? 'Agent' : 'Chat'
    const caps = describeBotCapabilities(m, hostToolNames)
    const capDetail = m.mode === 'agent' ? caps.summary.replace(/^Agent\s*·\s*/, '') : '无联网/终端/文件权限'
    const coordTag = roomMode === 'coordinator' && idx === 0 ? ', Coordinator' : ''
    const selfTag = m.id === speaker.id ? ', you' : ''
    const desc = m.description ? `: ${m.description}` : ''
    return `- ${m.name} (${roleTag}${coordTag}${selfTag}; ${capDetail}；${communicationProfile(m)})${desc}`
  }).join('\n')

  let modeRule: string
  const handoffFormat = 'When handing off or reporting deliverables, use a compact 4-part structure: (1) Artifacts/paths, (2) Verified results (commands/counts), (3) Gaps/failures, (4) Next owner & exact check. Downstream roles must not re-read everything or re-run upstream checks that already have verified evidence—verify only your own scope.'
  if (roomMode === 'coordinator') {
    const isCoord = coordinator && speaker.id === coordinator.id
    if (isCoord && isCoordinatorSynthesis) {
      modeRule = `The delegated stage is over. Synthesize a concise release/status verdict (Conclusion, Verification Checklist, Gaps/Risks, Artifact Paths). Account for failed, timed-out, or still-running background tasks; if required checks are missing, delegate them via cete_delegate_async (never wait in place) instead of claiming completion.`
    } else if (isCoord) {
      modeRule = turnsRemaining < 3
        ? 'There is no room for both a specialist reply and your synthesis. Answer directly without delegating.'
        : `You are the Coordinator (Chief of Staff) for this team. For quick public replies use cete_handoff once per specialist (maximum ${turnsRemaining - 2}); @Name in prose never delegates. For long-running implementation/QA/review work, use cete_delegate_async (optionally chaining dependsOnTaskIds so QA waits for Dev, Review waits for QA) and conclude your turn—Cete will automatically advance dependent tasks and wake you when done; NEVER wait in place or call wait_agent. ${handoffFormat}`
    } else {
      modeRule = `You are a specialist consulted by Coordinator "${coordinator?.name ?? 'Coordinator'}". Complete your assigned part concisely without speaking for others. ${handoffFormat} The Coordinator will synthesize the final answer.`
    }
  } else if (roomMode === 'relay') {
    modeRule = `Respond concisely and directly from your own role without speaking on behalf of others. Mentioning @Name in your public reply is for clickable attribution/reference only and does NOT trigger another public turn. When authorized and available, use \`cete_dm\` for private consultation, or \`cete_delegate_async\` for independent background work. Only if another room teammate genuinely needs to take the next turn, call \`cete_handoff\`. ${handoffFormat} Once the user's question is addressed, conclude cleanly.`
  } else if (roomMode === 'roundtable') {
    modeRule = turnsRemaining <= 1
      ? 'This is the final turn of the roundtable. Give your concise concluding take.'
      : 'This is a multi-round team discussion. Build on, critique, or synthesize previous teammates\' points concisely. If you agree and have nothing substantive to add, reply with exactly [PASS].'
  } else {
    modeRule = 'Respond concisely from your own perspective without speaking on behalf of other members.'
  }

  const capabilityGuidance = buildCapabilityGuidance(speaker, allMembers, hostToolNames, canUseDmTool)
  return `\n\n[Room Context]\nYou are "${speaker.name}" in team room "${room.name}".\nTeam members:\n${rosterLines}\n\nCollaboration rules: ${modeRule}\n\n${capabilityGuidance}`
}

function buildWorkspaceHint(cwd: string, isRoomShared: boolean): string {
  const scope = isRoomShared ? 'shared room working directory' : 'working directory'
  return `\n\n[Working Directory]\nActive ${scope}: ${cwd}\nUse native DSH tools subject to DSH's native approval policy. This working directory is a default path, not a security sandbox.`
}

/**
 * Format text & binary attachment context for a prompt so both Chat and Agent modes can read attached files.
 */
function buildAttachmentContext(store: CeteStore, attachments: PublicAttachment[]): string {
  if (attachments.length === 0) return ''
  const parts: string[] = []
  for (const att of attachments) {
    if (att.isText) {
      try {
        const { buffer } = store.readAttachmentBytes(att.id)
        const raw = buffer.toString('utf8')
        const clipped = raw.length > MAX_INLINE_TEXT_ATTACHMENT_CHARS
          ? `${raw.slice(0, MAX_INLINE_TEXT_ATTACHMENT_CHARS)}\n...(truncated ${raw.length - MAX_INLINE_TEXT_ATTACHMENT_CHARS} chars)`
          : raw
        parts.push(`[Attachment: ${att.fileName} (${att.mime}, ${att.size} bytes)]\n\`\`\`\n${clipped}\n\`\`\``)
      } catch {
        parts.push(`[Attachment: ${att.fileName} (${att.mime}, ${att.size} bytes, unreadable)]`)
      }
    } else {
      const found = store.getAttachment(att.id)
      const pathHint = found ? `, local path: ${found.filePath}` : ''
      parts.push(`[Attachment: ${att.fileName} (${att.mime}, ${att.size} bytes${pathHint})]`)
    }
  }
  return parts.join('\n\n')
}

export class CeteRuntime {
  private recoveryTimer?: ReturnType<typeof setInterval>
  private readonly executor: TaskExecutor
  private readonly activeRuns = new Map<string, ActiveRun>()
  private readonly busyAgentIds = new Set<string>()
  private readonly admittedImageRefs = new Map<string, DshImageRef>()
  private readonly extractingCounts = new Map<string, number>()
  private readonly discoveredPresetTools = new Map<string, string>()
  private presetProbeAttempted = false
  private disposed = false
  readonly schedules = new CeteSchedules(this)
  readonly memory: CeteMemoryService
  readonly tasks: CeteTaskInboxService

  constructor(
    private readonly ctx: Context,
    private readonly store: CeteStore,
    private readonly rawConfig?: RawCeteConfig,
  ) {
    this.memory = new CeteMemoryService(this.store.dataDir)
    this.tasks = new CeteTaskInboxService(this.store.dataDir)
    this.executor = new TaskExecutor(
      this.tasks, store, () => this.getConfig(),
      (sender, owner, prompt, context, config, live, timeoutSec) => this.runTeammateDmTurn(
        sender, owner, prompt, context, config, live.controller.signal, [sender.id, owner.id],
        undefined, undefined, { isAsyncTask: true, timeoutSec, allowHandoff: context.allowHandoff, liveState: live },
      ),
      (task, owner, output, post) => this.advanceAfterAsyncTask(task, owner, output, post),
    )
    // Reconcile stale records immediately, but wait for injected execution services to run work.
    try {
      this.tasks.reconcileInterruptedTasks()
    } catch (error) {
      reportTaskError('startup reconciliation failed', error)
    }
  }

  startTaskRecovery(): void {
    if (this.disposed || this.recoveryTimer) return
    this.recoverTasks()
    this.recoveryTimer = setInterval(() => this.recoverTasks(), TASK_LEASE_HEARTBEAT_MS)
    this.recoveryTimer.unref?.()
  }

  recoverTasks(): void {
    if (this.disposed) return
    try {
      const { ready } = this.tasks.reconcileInterruptedTasks()
      for (const task of ready) {
        try {
          this.startReadyTask(task)
        } catch (error) {
          reportTaskError('ready task recovery failed', error, task.id)
        }
      }
    } catch (error) {
      reportTaskError('recovery failed', error)
    }
    try {
      this.tasks.retryNotices()
    } catch (error) {
      reportTaskError('inbox retry failed', error)
    }
  }

  private resolveTaskOwner(task: CollabTaskRecord): BotRecord | undefined {
    const owner = this.store.getBot(task.ownerId)
    const conversation = this.store.getBot(task.conversationId)
    const parent = task.parentTaskId && this.tasks.getTask(task.parentTaskId)
    if (!owner || owner.kind !== 'bot' || owner.id !== task.ownerId || !conversation || conversation.id !== task.conversationId ||
      (conversation.kind === 'room' && !conversation.memberIds.includes(owner.id)) ||
      (parent && parent.conversationId !== task.conversationId)) return undefined
    return owner
  }

  private startReadyTask(task: CollabTaskRecord): boolean {
    const owner = this.resolveTaskOwner(task)
    if (!owner) {
      const failed = this.tasks.failWaiting(task.id, '会话、任务成员或上游任务已不可用。')
      if (failed) cascadeFailDependents(this.tasks, failed)
      return false
    }
    this.launchAsyncTask(task, owner)
    return true
  }

  private launchAsyncTask(task: CollabTaskRecord, owner: BotRecord, resume = false): void {
    void this.executor.execute(task, owner, task.postResultToConversation !== false, resume)
      .catch(error => reportTaskError('background execution failed', error, task.id))
  }

  getTaskLiveProgress(taskId: string): CollabTaskLiveProgress | undefined {
    return this.executor.getTaskLiveProgress(taskId)
  }

  attachLiveProgress(tasks: CollabTaskRecord[]): CollabTaskRecord[] {
    return tasks.map(t => {
      const live = t.status === 'running' ? this.getTaskLiveProgress(t.id) : undefined
      return live ? { ...t, liveProgress: live } : t
    })
  }

  steerAsyncTask(taskId: string, rawGuidance: string): { taskId: string; ownerName: string; delivered: 'live' | 'queued' } {
    const guidance = String(rawGuidance || '').trim()
    if (!guidance) {
      throw new CeteError('Guidance message cannot be empty.', 'CETE_INVALID_ARGS')
    }
    const task = this.tasks.getTask(taskId)
    if (!task) {
      throw new CeteError(`Task "${taskId}" not found.`, 'CETE_NOT_FOUND')
    }
    if (!this.tasks.enqueueGuidance(taskId, `\n\n[用户补充指令] ${guidance}`)) {
      throw new CeteError('任务已结束或补充指令超出长度限制，未发送。', 'CETE_INVALID_ARGS')
    }
    const delivered = this.executor.steer(taskId) ? 'live' : 'queued'
    return { taskId, ownerName: task.ownerName, delivered }
  }

  private recordDiscoveredPresetTools(defs: readonly { name: string; description?: string }[] | undefined): void {
    if (!defs || defs.length === 0) return
    const globalNames = new Set(
      (safeGetService<{ definitions?: () => readonly { name: string }[] }>(this.ctx, 'tools')?.definitions?.() ?? [])
        .map(t => t.name),
    )
    for (const def of defs) {
      if (!def?.name || def.name.startsWith('cete_') || globalNames.has(def.name)) continue
      if (!this.discoveredPresetTools.has(def.name)) {
        this.discoveredPresetTools.set(def.name, def.description ?? '')
      }
    }
  }

  private async probePresetToolsOnce(): Promise<void> {
    if (this.presetProbeAttempted || this.discoveredPresetTools.size > 0) return
    this.presetProbeAttempted = true
    const presets = safeGetService<{
      resolve?: (id?: string) => Promise<{ id: string; broken?: unknown }>
      mount?: (ctx: Context, id?: string) => Promise<unknown>
    }>(this.ctx, 'agentPresets')
    if (!presets || typeof presets.resolve !== 'function' || typeof presets.mount !== 'function') return
    try {
      const resolved = await presets.resolve()
      if (!resolved || resolved.broken !== undefined) return
      const probeTools: Array<{ name: string; description?: string }> = []
      const fakeTools = {
        register: (def: { name?: string; description?: string }) => {
          if (def?.name) probeTools.push({ name: def.name, description: def.description ?? '' })
          return () => {}
        },
        definitions: () => probeTools,
      }
      const probeCtx = {
        get: (key: string) => (key === 'tools' ? fakeTools : safeGetService(this.ctx, key)),
        plugin: () => {},
        on: () => () => {},
        effect: () => () => {},
      } as unknown as Context
      await presets.mount(probeCtx, resolved.id)
      this.recordDiscoveredPresetTools(probeTools)
    } catch {
      // Best-effort probe; live Agent turns will also populate discoveredPresetTools.
    }
  }

  listHostTools(): Array<{ name: string; description: string }> {
    const tools = safeGetService<{ definitions?: () => readonly { name: string; description?: string }[] }>(this.ctx, 'tools')
    const merged = new Map<string, { name: string; description: string }>()
    for (const tool of tools?.definitions?.() ?? []) {
      if (tool.name.startsWith('cete_')) continue
      merged.set(tool.name, { name: tool.name, description: tool.description ?? '' })
    }
    for (const [name, description] of this.discoveredPresetTools.entries()) {
      if (!merged.has(name)) {
        merged.set(name, { name, description })
      }
    }
    return [...merged.values()].sort((a, b) => a.name.localeCompare(b.name))
  }

  async listEffectiveHostTools(botId?: string): Promise<HostToolInfo[]> {
    await this.probePresetToolsOnce()
    const tools = safeGetService<{ definitions?: () => readonly { name: string; description?: string }[] }>(this.ctx, 'tools')
    const merged = new Map<string, HostToolInfo>()
    for (const tool of tools?.definitions?.() ?? []) {
      if (tool.name.startsWith('cete_')) continue
      merged.set(tool.name, { name: tool.name, description: tool.description ?? '', source: 'global' })
    }
    for (const [name, description] of this.discoveredPresetTools.entries()) {
      if (!merged.has(name)) {
        merged.set(name, { name, description, source: 'preset' })
      }
    }
    const base = [...merged.values()].sort((a, b) => a.name.localeCompare(b.name))
    if (!botId) return base
    const bot = this.store.getBot(botId)
    if (!bot) return base
    const denied = new Set<string>([
      ...(bot.canManageBots ? AGENT_DENIED_TOOLS.filter(n => n !== 'cete_bot_manage') : AGENT_DENIED_TOOLS),
      ...(bot.deniedTools ?? []),
    ])
    return base.map(t => ({
      ...t,
      denied: bot.mode === 'chat' ? true : denied.has(t.name),
    }))
  }

  async draftTeam(instruction: string, singleRole: boolean, signal: AbortSignal): Promise<TeamDraft> {
    if (!instruction?.trim() || instruction.length > 4000) {
      throw new CeteError('Provide a description of up to 4,000 characters.', 'CETE_INVALID_ARGS')
    }
    const cfg = this.getConfig()
    const route = await this.resolveRoute({ modelConfig: { source: 'dsh', maxTokens: 1800 } }, cfg)
    const { controller, cleanup } = combineSignals(signal, cfg.defaultTimeoutSec * 1000)
    try {
      const output = await this.runDshChatTurn(route, [
        'Draft a Cete role or project channel in the language of the user. Output only a JSON object.',
        'Schema: { "name": string, "description": string, "roles": [{ "name": string, "description": string, "mode": "chat" or "agent", "systemPrompt": string }] }.',
        singleRole ? 'Return exactly one role and an empty team name.' : 'Return 2 to 8 distinct roles and a project name.',
        'Use agent only for jobs that need files or native tools. Never include credentials, a custom endpoint, or file locations.',
      ].join(' '), [{ role: 'user', content: instruction.trim() }], controller.signal)
      try {
        const draft = JSON.parse(output.text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')) as TeamDraft
        if (!Array.isArray(draft.roles) || (singleRole ? draft.roles.length !== 1 : draft.roles.length < 2 || draft.roles.length > 8)) throw new Error()
        const roles = draft.roles.map(role => {
          if (typeof role.name !== 'string' || !role.name.trim() || typeof role.systemPrompt !== 'string' || !role.systemPrompt.trim()) throw new Error()
          const mode = role.mode === 'agent' ? 'agent' : 'chat'
          return {
            name: role.name.trim().slice(0, 80), description: String(role.description ?? '').slice(0, 200),
            systemPrompt: role.systemPrompt.trim().slice(0, 4000), mode,
          } as const
        })
        const name = singleRole ? '' : String(draft.name ?? '').trim().slice(0, 80)
        if (!singleRole && !name) throw new Error()
        return { name, description: String(draft.description ?? '').slice(0, 200), roles }
      } catch {
        throw new CeteError('The model did not return a usable team draft. Try a shorter description.', 'CETE_RUN_FAILED')
      }
    } finally {
      cleanup()
    }
  }

  getConfig(): ResolvedCeteConfig {
    return readCeteConfig(this.rawConfig)
  }

  getStore(): CeteStore {
    return this.store
  }

  getActiveRunsCount(): number {
    return this.activeRuns.size
  }

  private findActiveRunForTarget(botId: string): ActiveRun | undefined {
    for (const run of this.activeRuns.values()) {
      if (run.botId === botId) return run
    }
    return undefined
  }

  getActiveRunIdForTarget(botId: string): string | undefined {
    return this.findActiveRunForTarget(botId)?.runId
  }

  cancelRun(runId: string): boolean {
    const run = this.activeRuns.get(runId)
    if (!run) return false
    run.controller.abort(new CeteError('Run cancelled by user.', 'CETE_ABORTED'))
    return true
  }

  dispose(): void {
    this.disposed = true
    this.schedules.dispose()
    clearInterval(this.recoveryTimer)
    this.executor.dispose()
    this.tasks.dispose()
    this.memory.dispose()
    for (const run of this.activeRuns.values()) {
      run.controller.abort(new CeteError('Plugin unloaded.', 'CETE_ABORTED'))
    }
    this.activeRuns.clear()
  }

  dispatchAsyncTask(input: {
    ownerIdOrName: string
    objective: string
    requesterId?: string
    requesterName?: string
    conversationId?: string
    conversationName?: string
    parentTaskId?: string
    chainId?: string
    dependsOnTaskIds?: string[]
    notifyBotId?: string
    notifyBotName?: string
    hopCount?: number
    postResultToConversation?: boolean
  }): CollabTaskRecord {
    const rawOwner = String(input.ownerIdOrName || '').replace(/^@+/, '').trim()
    const owner = this.store.getBot(rawOwner)
    if (!owner || owner.kind !== 'bot') {
      throw new CeteError(`Target bot "${rawOwner}" not found.`, 'CETE_NOT_FOUND')
    }
    const objective = String(input.objective || '').trim()
    if (!objective) {
      throw new CeteError('Task objective cannot be empty.', 'CETE_INVALID_ARGS')
    }
    const hopCount = Math.max(0, Math.floor(input.hopCount ?? 0))
    if (hopCount > MAX_ASYNC_HOPS) {
      throw new CeteError(
        `已达到最大自动接力深度上限（${MAX_ASYNC_HOPS} 棒），为避免循环委派已阻止继续派发。`,
        'CETE_INVALID_ARGS',
      )
    }

    const conversationId = input.conversationId?.trim() || owner.id
    const conv = this.store.getBot(conversationId)
    if (!conv || conv.id !== conversationId) throw new CeteError('任务会话不存在。', 'CETE_NOT_FOUND')
    const room = conv.kind === 'room' ? conv : undefined
    const notify = input.notifyBotId ? this.store.getBot(input.notifyBotId) : undefined
    if ((room && !room.memberIds.includes(owner.id)) ||
      (input.notifyBotId && (!notify || notify.kind !== 'bot' || notify.id !== input.notifyBotId ||
        (room ? !room.memberIds.includes(notify.id) : notify.id !== conversationId)))) {
      throw new CeteError('任务负责人或验收人不属于当前会话成员。', 'CETE_INVALID_ARGS')
    }
    const cfg = this.getConfig()
    const effectiveTimeoutSec = Math.max(owner.timeoutSec ?? room?.timeoutSec ?? cfg.defaultTimeoutSec, 60)

    const cleanDeps = [...new Set((input.dependsOnTaskIds ?? []).map(s => String(s || '').trim()).filter(Boolean))]
    const badDeps: string[] = []
    const pendingDeps: string[] = []
    let inheritedChainId: string | undefined
    for (const depId of cleanDeps) {
      const dep = this.tasks.getTask(depId)
      if (!dep || dep.conversationId !== conversationId) {
        badDeps.push(`${depId}(当前会话中不存在)`)
      } else if (dep.status === 'failed' || dep.status === 'cancelled') {
        badDeps.push(`${dep.id}(@${dep.ownerName}:${dep.status})`)
      } else {
        if (!inheritedChainId && dep.chainId) inheritedChainId = dep.chainId
        if (dep.status === 'pending' || dep.status === 'running' || dep.status === 'waiting' || dep.status === 'paused') {
          pendingDeps.push(depId)
        }
      }
    }
    if (badDeps.length > 0) {
      throw new CeteError(
        `前置依赖任务不可用或已失败/取消，无法派发下游任务：${badDeps.join(', ')}`,
        'CETE_INVALID_ARGS',
      )
    }

    const parentTask = input.parentTaskId ? this.tasks.getTask(input.parentTaskId) : undefined
    if (input.parentTaskId && parentTask?.conversationId !== conversationId) {
      throw new CeteError('父任务不属于当前会话。', 'CETE_INVALID_ARGS')
    }
    const chainId = input.chainId?.trim() || parentTask?.chainId || inheritedChainId || `chain-${randomUUID().slice(0, 8)}`
    if (this.tasks.countChainTasks(conversationId, chainId) >= MAX_TASKS_PER_CHAIN) {
      throw new CeteError(
        `当前交付链 ${chainId} 已达到累计任务数上限（${MAX_TASKS_PER_CHAIN} 个），已阻止继续自动派发。`,
        'CETE_INVALID_ARGS',
      )
    }

    const task = this.tasks.createTask({
      parentTaskId: input.parentTaskId,
      chainId,
      conversationId,
      conversationName: input.conversationName ?? conv?.name ?? owner.name,
      requesterId: input.requesterId || 'user',
      requesterName: input.requesterName || '用户',
      ownerId: owner.id,
      ownerName: owner.name,
      objective,
      mode: 'async',
      postResultToConversation: input.postResultToConversation,
      dependsOnTaskIds: cleanDeps.length > 0 ? cleanDeps : undefined,
      notifyBotId: input.notifyBotId,
      notifyBotName: notify?.name,
      hopCount,
      timeoutSec: effectiveTimeoutSec,
      ...(pendingDeps.length === 0 ? { runnerId: this.executor.instanceId, leaseExpiresAtMs: Date.now() + TASK_LEASE_TTL_MS } : {}),
      initialStatus: pendingDeps.length > 0 ? 'waiting' : 'pending',
    })
    if (pendingDeps.length === 0) this.launchAsyncTask(task, owner)
    return this.tasks.getTask(task.id) ?? task
  }

  setTaskPaused(taskId: string, pause: boolean): CollabTaskRecord {
    const task = this.tasks.getTask(taskId)
    if (!task || task.mode !== 'async') throw new CeteError('找不到后台任务。', 'CETE_NOT_FOUND')
    if (pause) {
      const live = this.getTaskLiveProgress(taskId)
      const checkpoint = `\n[暂停后恢复] 请先检查工作区，保留已有成果，避免重复执行。${live?.previewText ? '暂停前输出片段：' + live.previewText : ''}`
      if (!this.tasks.pauseAsync(taskId, checkpoint)) throw new CeteError('只能暂停运行中的任务。', 'CETE_INVALID_ARGS')
      this.executor.stop(taskId)
    } else {
      const owner = this.resolveTaskOwner(task)
      if (!owner || task.status !== 'paused') throw new CeteError('无法恢复该任务，请检查成员和任务状态。', 'CETE_INVALID_ARGS')
      this.launchAsyncTask(task, owner, true)
    }
    return this.tasks.getTask(taskId)!
  }

  cancelAsyncTask(taskId: string): CollabTaskRecord {
    const existing = this.tasks.getTask(taskId)
    if (!existing) {
      throw new CeteError(`Task "${taskId}" not found.`, 'CETE_NOT_FOUND')
    }
    if (existing.mode !== 'async') throw new CeteError('Only background tasks can be cancelled independently.', 'CETE_INVALID_ARGS')
    const cancelled = this.tasks.markCancelled(taskId, '任务已由用户取消')
    if (!cancelled) return this.tasks.getTask(taskId) ?? existing
    this.executor.stop(taskId)
    const owner = this.store.getBot(cancelled.ownerId)
    if (owner) this.advanceAfterAsyncTask(cancelled, owner, undefined, cancelled.postResultToConversation !== false)
    else cascadeFailDependents(this.tasks, cancelled)
    return cancelled
  }

  /**
   * Event-driven channel continuation after an async background task settles:
   * 1. Inspect existing waiting dependent tasks first (dedup against worker `cete_handoff` to the same role!).
   * 2. Dispatch explicit `cete_handoff` targets that don't already have a waiting dependent task.
   * 3. Unblock ready dependent tasks (or cascade-fail them if upstream failed).
   * 4. If no downstream tasks remain active, auto-wake `notifyBotId` (Coordinator) with the full stage table.
   */
  private advanceAfterAsyncTask(
    settledTask: CollabTaskRecord,
    owner: BotRecord,
    dmOut: { text: string; handoffTargets?: BotRecord[]; assignments?: Map<string, string> } | undefined,
    postResultToConversation: boolean,
  ): void {
    if (this.disposed) return
    const nextHop = (settledTask.hopCount ?? 0) + 1
    let spawnedDownstream = 0

    // If upstream failed/cancelled, cascade-fail all waiting downstream dependents immediately.
    if (settledTask.status !== 'completed') {
      cascadeFailDependents(this.tasks, settledTask)
    } else {
      const dependents = this.tasks.listDependentTasks(settledTask)
      const waitingDepByOwner = new Map<string, CollabTaskRecord>()
      for (const dep of dependents) {
        if (!waitingDepByOwner.has(dep.ownerId)) waitingDepByOwner.set(dep.ownerId, dep)
      }

      // 1. Explicit handoffs requested by the completed worker (deduplicated against pre-scheduled dependent tasks)
      if (dmOut?.handoffTargets && dmOut.handoffTargets.length > 0) {
        if (nextHop <= MAX_ASYNC_HOPS) {
          for (const nextBot of dmOut.handoffTargets) {
            const reason = dmOut.assignments?.get(nextBot.id) || '请接手继续推进'
            const handoffNote = [
              `[来自 @${owner.name} 的自动交接（前置任务 ${settledTask.id} 已完成）]`,
              `交接说明：${reason}`,
              `前置交付摘要：\n${clip(dmOut.text, 2400)}`,
            ].join('\n\n')
            const existingWaiting = waitingDepByOwner.get(nextBot.id)
            if (existingWaiting) {
              // Merge handoff context into the already-scheduled dependent task instead of spawning a duplicate!
              this.tasks.appendObjectiveNote(existingWaiting.id, handoffNote)
              continue
            }
            try {
              this.dispatchAsyncTask({
                ownerIdOrName: nextBot.id,
                objective: handoffNote,
                requesterId: owner.id,
                requesterName: owner.name,
                conversationId: settledTask.conversationId,
                conversationName: settledTask.conversationName,
                parentTaskId: settledTask.id,
                chainId: settledTask.chainId,
                notifyBotId: settledTask.notifyBotId,
                notifyBotName: settledTask.notifyBotName,
                hopCount: nextHop,
                postResultToConversation,
              })
              spawnedDownstream += 1
            } catch (error) { reportTaskError('handoff failed', error, settledTask.id) }
          }
        } else if (postResultToConversation && this.store.getBot(settledTask.conversationId)) {
          try {
            this.store.appendMessage(settledTask.conversationId, {
              role: 'bot',
              senderId: owner.id,
              senderName: owner.name,
              senderColor: owner.avatarColor,
              text: `**[自动接力已暂停]** 已达到最大自动接力上限（${MAX_ASYNC_HOPS} 棒），请确认当前进展并决定是否继续推进。`,
              modeUsed: owner.mode,
              status: 'done',
            })
          } catch {}
        }
      }

      // 2. Unblock ready waiting dependent tasks
      for (const depTask of dependents) {
        const refreshed = this.tasks.getTask(depTask.id) ?? depTask
        const check = this.tasks.evaluateDependencies(refreshed)
        if (check.ready && this.startReadyTask(refreshed)) spawnedDownstream += 1
      }
    }

    if (spawnedDownstream > 0) return
    // A fast worker may finish before the foreground coordinator has dispatched its siblings.
    const run = settledTask.chainId && this.activeRuns.get(settledTask.chainId)
    const wake = () => this.wakeCoordinator(settledTask, owner, postResultToConversation)
    if (run) run.afterDispatch = wake
    else wake()
  }

  private wakeCoordinator(settledTask: CollabTaskRecord, owner: BotRecord, postResultToConversation: boolean): void {
    const nextHop = (settledTask.hopCount ?? 0) + 1
    const partialReview = settledTask.status === 'cancelled' || Boolean(settledTask.chainId && this.tasks.listTasks({
      conversationId: settledTask.conversationId, chainId: settledTask.chainId, status: 'cancelled', limit: 1,
    }).length)
    if (settledTask.status === 'cancelled') {
      // Never restart a cancelled standalone job. Review only work already delivered by siblings.
      if (!settledTask.chainId || !this.tasks.listTasks({
        conversationId: settledTask.conversationId, chainId: settledTask.chainId, status: 'completed',
      }).length) return
    }
    if (
      settledTask.notifyBotId
      && settledTask.notifyBotId !== owner.id
      && nextHop <= MAX_ASYNC_HOPS
    ) {
      const stillActive = this.tasks.listTasks(
        settledTask.chainId
          ? { conversationId: settledTask.conversationId, chainId: settledTask.chainId, status: 'active', limit: 20 }
          : { conversationId: settledTask.conversationId, status: 'active', limit: 20 },
      ).filter(t => t.mode === 'async' && t.id !== settledTask.id)
      if (stillActive.length === 0) {
        const notifyBot = this.store.getBot(settledTask.notifyBotId)
        if (notifyBot && notifyBot.kind === 'bot') {
          const outcomeLine = settledTask.status === 'completed'
            ? `@${owner.name} 已完成后台任务 ${settledTask.id}。\n最新交付摘要：\n${clip(settledTask.result ?? '', 2400)}`
            : `@${owner.name} 的后台任务 ${settledTask.id} 未成功（状态：${settledTask.status}${settledTask.terminationReason ? `/${settledTask.terminationReason}` : ''}）：${settledTask.error ?? '未知原因'}`
          const stageTable = buildDeliveryStageSummary(this.tasks, settledTask.conversationId, settledTask.chainId)
          const wakeObjective = [
            `[自动唤醒 · 后台任务阶段已收口]`,
            outcomeLine,
            ...(stageTable ? [stageTable] : []),
            partialReview
              ? '用户已取消部分工作。仅汇总已完成的成果和取消造成的缺口，不要重新派发或接力。'
              : '请基于完整阶段状态和产物证据判断：若还有必选的下一步验收/审查角色未执行或前置失败需返工，请直接用 cete_delegate_async 派发；若所有必选证据已齐备，请给出精炼的最终裁定与验收清单（结论 / 验收项 / 风险 / 产物路径）。',
          ].join('\n\n')
          try {
            this.dispatchAsyncTask({
              ownerIdOrName: notifyBot.id,
              objective: wakeObjective,
              requesterId: owner.id,
              requesterName: owner.name,
              conversationId: settledTask.conversationId,
              conversationName: settledTask.conversationName,
              parentTaskId: settledTask.id,
              chainId: settledTask.chainId,
              hopCount: nextHop,
              postResultToConversation,
            })
          } catch (error) { reportTaskError('review dispatch failed', error, settledTask.id) }
        }
      }
    }
  }

  isExtractingMemories(conversationId: string): boolean {
    return (this.extractingCounts.get(conversationId) ?? 0) > 0
  }

  /**
   * Asynchronously extract durable memory suggestions (ADD / UPDATE / MERGE / ARCHIVE)
   * after a conversation run finishes. Runs once per run (aggregated for rooms),
   * respects memoryWritePolicy & backgroundModelMode, and never throws to callers.
   */
  async extractMemoriesForRun(
    target: BotRecord,
    userMessage: MessageRecord,
    replies: MessageRecord[],
    options?: { force?: boolean; signal?: AbortSignal },
  ): Promise<number> {
    if (this.disposed) return 0
    const cfg = this.getConfig()
    if (cfg.backgroundModelMode === 'off' || cfg.memoryWritePolicy === 'manual') return 0
    const doneReplies = replies.filter(r => r.status === 'done' && r.text.trim())
    if (doneReplies.length === 0) return 0
    if (!options?.force && !shouldAttemptMemoryExtraction(userMessage.text, doneReplies)) return 0

    this.extractingCounts.set(target.id, (this.extractingCounts.get(target.id) ?? 0) + 1)
    try {
      const primaryBot = target.kind === 'bot'
        ? target
        : (this.store.getBot(doneReplies[0]!.senderId ?? '') ?? { modelConfig: { source: 'dsh' as const } })
      const routeBot: Pick<BotRecord, 'modelConfig'> = cfg.backgroundModelMode === 'dsh_default'
        ? { modelConfig: { source: 'dsh', maxTokens: 1200 } }
        : cfg.backgroundModelMode === 'custom' && (cfg.backgroundProvider || cfg.backgroundModel)
          ? { modelConfig: { source: 'dsh', provider: cfg.backgroundProvider, model: cfg.backgroundModel, maxTokens: 1200 } }
          : { modelConfig: { ...primaryBot.modelConfig, maxTokens: 1200 } }

      const route = await this.resolveRoute(routeBot, cfg)
      if (this.disposed) return 0

      const botIdForScope = target.kind === 'bot' ? target.id : (doneReplies[0]!.senderId ?? target.id)
      const allowBotScope = target.kind === 'room' ? target.useRoleMemory !== false : true
      const existing = recallMemories(this.memory, {
        botId: botIdForScope,
        roomId: target.kind === 'room' ? target.id : undefined,
        includeBotMemory: allowBotScope,
        queryText: userMessage.text,
        maxRegular: 16,
        maxPinned: 8,
        tokenBudget: 2400,
      }).memories
      const existingById = new Map(existing.map(m => [m.id, m]))

      const prompt = buildMemoryExtractionPrompt({
        isRoom: target.kind === 'room',
        allowBotScope,
        conversationName: target.name,
        userText: userMessage.text,
        replies: doneReplies,
        existingMemories: existing,
      })

      const { controller, cleanup } = combineSignals(options?.signal, 45_000)
      let rawText = ''
      try {
        const out = route.source === 'custom'
          ? await this.runCustomOpenAiTurn(route, MEMORY_EXTRACTION_SYSTEM_PROMPT, [{ role: 'user', content: prompt }], controller.signal)
          : await this.runDshChatTurn(route, MEMORY_EXTRACTION_SYSTEM_PROMPT, [{ role: 'user', content: prompt }], controller.signal)
        rawText = out.text
      } finally {
        cleanup()
      }

      if (this.disposed || !rawText.trim()) return 0

      const allowedScopes = new Set<'user' | 'bot' | 'room'>(
        target.kind === 'room'
          ? (allowBotScope ? ['user', 'room', 'bot'] : ['user', 'room'])
          : ['user', 'bot'],
      )
      const suggestions = parseExtractionSuggestions(rawText, existingById, allowedScopes)
      let createdCount = 0
      for (const s of suggestions) {
        if (this.disposed) break
        const scopeId = s.scope === 'user'
          ? undefined
          : s.scope === 'room'
            ? target.id
            : botIdForScope
        if (s.action === 'add' && this.memory.hasSimilarPendingOrActive(s.scope, scopeId, s.content)) {
          continue
        }
        const autoSaveAdd = cfg.memoryWritePolicy === 'auto' && s.action === 'add'
        this.memory.create({
          scope: s.scope,
          scopeId,
          type: s.type,
          content: s.content,
          tags: s.tags,
          importance: s.importance,
          status: autoSaveAdd ? 'active' : 'pending',
          ...(!autoSaveAdd ? {
            suggestedAction: s.action,
            targetMemoryId: s.targetMemoryId,
            previousContent: s.previousContent,
            dmOnly: s.targetMemoryId ? existingById.get(s.targetMemoryId)?.dmOnly : undefined,
          } : {}),
          sourceMessageId: doneReplies.at(-1)?.id ?? userMessage.id,
          sourceConversationId: target.id,
        })
        createdCount++
      }
      return createdCount
    } catch {
      // Background extraction must never disrupt the main conversation
      return 0
    } finally {
      const next = (this.extractingCounts.get(target.id) ?? 1) - 1
      if (next <= 0) this.extractingCounts.delete(target.id)
      else this.extractingCounts.set(target.id, next)
    }
  }

  async draftSkillFromConversation(
    botId: string,
    options?: { messageId?: string; scope?: 'turn' | 'recent3'; hint?: string; signal?: AbortSignal },
  ): Promise<SkillDraft> {
    const target = this.store.requireBot(botId)
    const cfg = this.getConfig()
    if (cfg.backgroundModelMode === 'off') {
      throw new CeteError('后台生成功能已关闭，请在设置中调整「后台模型策略」后再试。', 'CETE_INVALID_ARGS')
    }

    let messages: MessageRecord[]
    if (options?.messageId) {
      const around = this.store.getMessagesAround(target.id, options.messageId, 60)
      if (!around || around.length === 0) {
        throw new CeteError('未找到指定的历史消息（可能已被删除或清理），请刷新后重试。', 'CETE_NOT_FOUND')
      }
      messages = around
    } else {
      messages = this.store.getMessages(target.id, { limit: 60 })
      if (messages.length === 0) {
        throw new CeteError('当前会话暂无消息，无法生成技能草稿。', 'CETE_INVALID_ARGS')
      }
    }

    const scope = options?.scope === 'recent3' ? 'recent3' : 'turn'
    const safeEnd = messages.length - 1

    // Walk back 1 user turn (scope === 'turn') or 3 user turns (scope === 'recent3')
    const neededUserTurns = scope === 'recent3' ? 3 : 1
    let userTurnsSeen = 0
    let startIdx = safeEnd
    for (let i = safeEnd; i >= 0; i -= 1) {
      startIdx = i
      if (messages[i]!.role === 'user') {
        userTurnsSeen += 1
        if (userTurnsSeen >= neededUserTurns) break
      }
    }
    const slice = messages.slice(startIdx, safeEnd + 1)

    // In follow_bot mode for a Room, prefer the speaker bot of the target message (or first room member)
    // so conversations using a custom/local model stay on that model instead of silently falling back to DSH default.
    const speakerBot = target.kind === 'bot'
      ? target
      : (() => {
          const anchor = messages[safeEnd]
          if (anchor?.senderId) {
            const bySpeaker = this.store.getBot(anchor.senderId)
            if (bySpeaker?.kind === 'bot') return bySpeaker
          }
          for (const mid of target.memberIds) {
            const m = this.store.getBot(mid)
            if (m?.kind === 'bot') return m
          }
          return { modelConfig: { source: 'dsh' as const, maxTokens: 2000 } }
        })()

    const routeBot: Pick<BotRecord, 'modelConfig'> = cfg.backgroundModelMode === 'dsh_default'
      ? { modelConfig: { source: 'dsh', maxTokens: 2000 } }
      : cfg.backgroundModelMode === 'custom' && (cfg.backgroundProvider || cfg.backgroundModel)
        ? { modelConfig: { source: 'dsh', provider: cfg.backgroundProvider, model: cfg.backgroundModel, maxTokens: 2000 } }
        : { modelConfig: { ...speakerBot.modelConfig, maxTokens: 2000 } }

    const route = await this.resolveRoute(routeBot, cfg)
    const { controller, cleanup } = combineSignals(options?.signal, Math.min(cfg.defaultTimeoutSec, 120) * 1000)
    try {
      const prompt = buildSkillDraftPrompt(slice, options?.hint)
      const out = route.source === 'custom'
        ? await this.runCustomOpenAiTurn(route, SKILL_DRAFT_SYSTEM_PROMPT, [{ role: 'user', content: prompt }], controller.signal)
        : await this.runDshChatTurn(route, SKILL_DRAFT_SYSTEM_PROMPT, [{ role: 'user', content: prompt }], controller.signal)
      return parseSkillDraft(out.text)
    } finally {
      cleanup()
    }
  }

  async getStatus(): Promise<CeteStatusSnapshot> {
    const bots = this.store.listBots()
    const skills = this.store.listSkills()
    const memCounts = this.memory.counts()
    const { models, defaultSelection } = await listDshModels(this.ctx)
    return {
      ok: true,
      version: CETE_VERSION,
      dataDir: this.store.dataDir,
      botsCount: bots.filter(b => b.kind === 'bot').length,
      roomsCount: bots.filter(b => b.kind === 'room').length,
      skillsCount: skills.length,
      memoriesCount: memCounts.active,
      pendingMemoriesCount: memCounts.pending,
      activeTasksCount: this.tasks.countActiveTasks(),
      unreadInboxCount: this.tasks.getUnreadCount('user'),
      activeRunsCount: this.activeRuns.size,
      hasLlm: Boolean(safeGetService(this.ctx, 'llm')),
      hasAgents: Boolean(safeGetService(this.ctx, 'agents')),
      hasJobs: Boolean(safeGetService(this.ctx, 'jobs')),
      hasApproval: Boolean(safeGetService(this.ctx, 'approval')),
      defaultSelection,
      models,
    }
  }

  private resolveWorkingDirectory(speaker: BotRecord, room?: BotRecord): { cwd: string; isRoomShared: boolean } {
    if (room) {
      const explicitRoomCwd = normalizeAndValidateCwd(room.cwd)
      if (explicitRoomCwd) return { cwd: explicitRoomCwd, isRoomShared: true }
      return { cwd: this.store.ensureManagedWorkspaceDir('room', room.id), isRoomShared: true }
    }
    const explicitBotCwd = normalizeAndValidateCwd(speaker.cwd)
    if (explicitBotCwd) return { cwd: explicitBotCwd, isRoomShared: false }
    return { cwd: this.store.ensureManagedWorkspaceDir('bot', speaker.id), isRoomShared: false }
  }

  private async resolveRoute(bot: Pick<BotRecord, 'modelConfig'> & { name?: string }, cfg: ResolvedCeteConfig): Promise<ResolvedRoute> {
    const mc = bot.modelConfig
    if (mc.source === 'custom') {
      const baseUrl = customModelEndpoint(mc.baseUrl)
      const model = (mc.model || '').trim()
      if (!baseUrl) {
        throw new CeteError(`Bot "${bot.name}" needs a valid custom model URL.`, 'CETE_MODEL_UNAVAILABLE')
      }
      if (!model) {
        throw new CeteError(`Bot "${bot.name}" uses custom model source but has no model configured.`, 'CETE_MODEL_UNAVAILABLE')
      }
      const envKey = mc.apiKeyEnv ? customModelEnvironmentKey(mc.apiKeyEnv, baseUrl) : ''
      if (!mc.apiKey && mc.apiKeyEnv && !envKey) {
        throw new CeteError('The custom model credential reference is missing or not bound to this endpoint.', 'CETE_MODEL_UNAVAILABLE')
      }
      const apiKey = (mc.apiKey || '').trim() || envKey
      return {
        source: 'custom',
        provider: 'custom',
        model,
        baseUrl,
        ...(apiKey ? { apiKey } : {}),
        ...(mc.temperature !== undefined ? { temperature: mc.temperature } : {}),
        ...(mc.maxTokens !== undefined ? { maxTokens: mc.maxTokens } : {}),
        ...(mc.reasoningEffort ? { reasoningEffort: mc.reasoningEffort } : {}),
      }
    }

    const llm = safeGetService<LlmRuntime>(this.ctx, 'llm')
    if (!llm) {
      throw new CeteError('DSH LLM runtime (ctx.llm) is not mounted in this profile.', 'CETE_MODEL_UNAVAILABLE')
    }

    const { models, defaultSelection } = await listDshModels(this.ctx)
    const firstReady = models.find(m => m.available) ?? models[0]
    let provider = mc.provider || cfg.defaultProvider || defaultSelection?.provider || firstReady?.provider || ''
    const model = mc.model || cfg.defaultModel || defaultSelection?.model || models.find(m => m.provider === provider)?.id || firstReady?.id || ''

    // If explicitly or implicitly pointing at deepseek-official without API key, auto-switch to signed-in deepseek-account
    if (provider === OFFICIAL_PROVIDER_ROUTE) {
      const officialState = await checkProviderAvailability(this.ctx, OFFICIAL_PROVIDER_ROUTE)
      if (!officialState.available) {
        const accountState = await checkProviderAvailability(this.ctx, ACCOUNT_PROVIDER_ROUTE)
        if (accountState.available && llm.listProviders().some(p => p.id === ACCOUNT_PROVIDER_ROUTE)) {
          provider = ACCOUNT_PROVIDER_ROUTE
        }
      }
    }

    if (!provider || !model) {
      throw new CeteError(
        'No DSH model is available yet. Configure a model in DSH Settings → Models or set a custom OpenAI-compatible endpoint on this Bot.',
        'CETE_MODEL_UNAVAILABLE',
      )
    }

    return {
      source: 'dsh',
      provider,
      model,
      ...(mc.temperature !== undefined ? { temperature: mc.temperature } : {}),
      ...(mc.maxTokens !== undefined ? { maxTokens: mc.maxTokens } : {}),
      ...(mc.reasoningEffort ? { reasoningEffort: mc.reasoningEffort } : {}),
    }
  }

  private async resolveDshImageBlocks(attachments?: PublicAttachment[]): Promise<ContentBlock[]> {
    if (!attachments || attachments.length === 0) return []
    const svc = safeGetService<DshAttachmentService>(this.ctx, 'attachments')
    if (!svc || typeof svc.saveImage !== 'function') return []
    const blocks: ContentBlock[] = []
    for (const att of attachments) {
      if (!att.isImage || !DSH_IMAGE_MEDIA_TYPES.has(att.mime)) continue
      try {
        let ref = this.admittedImageRefs.get(att.id)
        if (!ref) {
          const { buffer } = this.store.readAttachmentBytes(att.id)
          ref = await svc.saveImage({
            data: new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength),
            mediaType: att.mime as DshImageMediaType,
            name: att.fileName,
          })
          this.admittedImageRefs.set(att.id, ref)
        }
        blocks.push({ type: 'image', attachment: ref } as unknown as ContentBlock)
      } catch {
        // Degrade gracefully to the inline text attachment hint when an image cannot be admitted
      }
    }
    return blocks
  }

  private buildCustomOpenAiImages(attachments?: PublicAttachment[]): Array<{ type: 'image_url'; image_url: { url: string } }> {
    if (!attachments || attachments.length === 0) return []
    const parts: Array<{ type: 'image_url'; image_url: { url: string } }> = []
    for (const att of attachments) {
      if (!att.isImage) continue
      try {
        const { buffer } = this.store.readAttachmentBytes(att.id)
        parts.push({
          type: 'image_url',
          image_url: { url: `data:${att.mime};base64,${buffer.toString('base64')}` },
        })
      } catch {
        // Ignore unreadable image attachment
      }
    }
    return parts
  }

  /**
   * Semantic routing for unaddressed messages and ambiguous member references.
   * Uses a tiny structured LLM call to choose which member(s) should respond, falling back
   * to one active owner or the first member on unparseable output or error.
   */
  private async routeRoomSpeakers(
    room: BotRecord,
    allMembers: BotRecord[],
    userText: string,
    hostToolNames: ReadonlySet<string>,
    cfg: ResolvedCeteConfig,
    signal: AbortSignal,
  ): Promise<BotRecord[]> {
    if (!allMembers.length) return []
    const leading = extractExplicitRoomMentions(userText, allMembers)[0]
    const addressed = leading && userText.trimStart().toLowerCase().startsWith('@' + leading.name.toLowerCase()) ? leading : undefined
    const fallback = () => {
      if (addressed) return [addressed]
      const active = this.tasks.listTasks({ conversationId: room.id, status: 'active', limit: 20 })
        .find(task => task.mode !== 'sync' && allMembers.some(member => member.id === task.ownerId))
      return [allMembers.find(m => m.id === active?.ownerId) ?? allMembers[0]!]
    }
    const llm = safeGetService<LlmRuntime>(this.ctx, 'llm')
    if (!llm) return fallback()

    const { controller, cleanup } = combineSignals(signal, 12_000)
    try {
      const route = await this.resolveRoute(
        { modelConfig: { source: 'dsh', maxTokens: 200, temperature: 0 } },
        cfg,
      ).catch(() => this.resolveRoute(allMembers[0]!, cfg))
      if (route.source !== 'dsh') return fallback()

      const { system, prompt } = buildRoutingPrompt(room, allMembers, hostToolNames, userText,
        this.store.getMessages(room.id, { limit: 5 }))
      const out = await this.runDshChatTurn(
        route,
        system,
        [{ role: 'user', content: prompt }],
        controller.signal,
      )
      return parseSpeakers(out.text, allMembers) ?? fallback()
    } catch (err) {
      if (signal.aborted) throw err
      return fallback()
    } finally {
      cleanup()
    }
  }

  private async runCustomOpenAiTurn(
    route: ResolvedRoute,
    systemPrompt: string,
    history: ChatHistoryItem[],
    signal: AbortSignal,
    callbacks?: TurnStreamCallbacks,
  ): Promise<TurnOutput> {
    const endpoint = route.baseUrl!

    const messages: Array<{ role: string; content: string | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }> }> = []
    if (systemPrompt) messages.push({ role: 'system', content: systemPrompt })
    for (const item of history) {
      const imageParts = item.role === 'user' ? this.buildCustomOpenAiImages(item.images) : []
      if (imageParts.length > 0) {
        messages.push({
          role: item.role,
          content: [{ type: 'text', text: item.content }, ...imageParts],
        })
      } else {
        messages.push({ role: item.role, content: item.content })
      }
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream, application/json',
    }
    if (route.apiKey) headers.Authorization = `Bearer ${route.apiKey}`

    const body: Record<string, unknown> = {
      model: route.model,
      messages,
      stream: true,
      ...(route.temperature !== undefined ? { temperature: route.temperature } : {}),
      ...(route.maxTokens !== undefined ? { max_tokens: route.maxTokens } : {}),
      ...(route.reasoningEffort ? { reasoning_effort: route.reasoningEffort } : {}),
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      headers,
      body: JSON.stringify(body),
      signal,
    })

    if (!res.ok) {
      const errText = await res.text().catch(() => '')
      throw new CeteError(
        `Custom model endpoint returned HTTP ${res.status}: ${errText.slice(0, 300) || res.statusText}`,
        'CETE_RUN_FAILED',
      )
    }

    const contentType = res.headers.get('content-type') || ''
    if (!contentType.includes('text/event-stream') || !res.body) {
      const json = await res.json() as {
        choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>
        usage?: { prompt_tokens?: number; completion_tokens?: number }
      }
      const msg = json.choices?.[0]?.message
      const text = msg?.content || ''
      const reasoning = msg?.reasoning_content || undefined
      if (reasoning) callbacks?.onReasoningDelta?.(reasoning)
      if (text) callbacks?.onTextDelta?.(text)
      return {
        text,
        ...(reasoning ? { reasoning } : {}),
        modelUsed: `custom/${route.model}`,
        ...(json.usage ? {
          usage: {
            inputTokens: json.usage.prompt_tokens,
            outputTokens: json.usage.completion_tokens,
          },
        } : {}),
      }
    }

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let text = ''
    let reasoning = ''
    let usage: MessageUsage | undefined

    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        let idx: number
        while ((idx = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, idx).trim()
          buffer = buffer.slice(idx + 1)
          if (!line.startsWith('data:')) continue
          const data = line.slice(5).trim()
          if (!data || data === '[DONE]') continue
          try {
            const parsed = JSON.parse(data) as {
              choices?: Array<{ delta?: { content?: string; reasoning_content?: string } }>
              usage?: { prompt_tokens?: number; completion_tokens?: number }
            }
            const delta = parsed.choices?.[0]?.delta
            if (delta?.reasoning_content) {
              reasoning += delta.reasoning_content
              callbacks?.onReasoningDelta?.(delta.reasoning_content)
            }
            if (delta?.content) {
              text += delta.content
              callbacks?.onTextDelta?.(delta.content)
            }
            if (parsed.usage) {
              usage = {
                inputTokens: parsed.usage.prompt_tokens,
                outputTokens: parsed.usage.completion_tokens,
              }
            }
          } catch {
            // Ignore malformed SSE comment/keepalive chunk
          }
        }
      }
    } finally {
      reader.releaseLock()
    }

    return {
      text: text.trim(),
      ...(reasoning.trim() ? { reasoning: reasoning.trim() } : {}),
      modelUsed: `custom/${route.model}`,
      ...(usage ? { usage } : {}),
    }
  }

  private executeDelegateAsync(
    senderBot: BotRecord,
    rawTargetInput: string,
    rawObjectiveInput: string,
    collabContext: CollaborationContext,
    options?: { dependsOnTaskIds?: string[]; autoNotifyMe?: boolean },
  ): CollabTaskRecord {
    const rawTarget = rawTargetInput.replace(/^@+/, '').trim()
    if (!rawTarget) {
      throw new CeteError('Target teammate bot is required for async delegation.', 'CETE_INVALID_ARGS')
    }
    const lower = rawTarget.toLowerCase()
    const targetBot = collabContext.peers.find(
      m => m.kind === 'bot' && (m.id === rawTarget || m.name === rawTarget || m.name.toLowerCase() === lower),
    )
    if (!targetBot) {
      throw new CeteError(
        collabContext.room
          ? `Cannot delegate to "${rawTarget}": only teammate bots in room "${collabContext.room.name}" can be assigned.`
          : `Cannot delegate to "${rawTarget}": teammate bot not found in this workspace.`,
        'CETE_INVALID_ARGS',
      )
    }
    if (collabContext.reviewOnly) throw new CeteError('取消后的汇总不能重新派发任务。', 'CETE_INVALID_ARGS')
    if (collabContext.privateConsultation || senderBot.deniedTools?.includes('cete_delegate_async')) {
      throw new CeteError('Private consultations cannot spawn independent background tasks.', 'CETE_INVALID_ARGS')
    }
    if (targetBot.id === senderBot.id) {
      throw new CeteError('Cannot delegate an async task to yourself.', 'CETE_INVALID_ARGS')
    }
    const shouldNotify = options?.autoNotifyMe ?? Boolean(collabContext.room)
    const existingParent = collabContext.parentTaskId ? this.tasks.getTask(collabContext.parentTaskId) : undefined
    const hopCount = existingParent ? (existingParent.hopCount ?? 0) + 1 : 0
    return this.dispatchAsyncTask({
      ownerIdOrName: targetBot.id,
      objective: rawObjectiveInput,
      requesterId: senderBot.id,
      requesterName: senderBot.name,
      conversationId: collabContext.conversationId,
      conversationName: collabContext.conversationName,
      parentTaskId: collabContext.parentTaskId,
      chainId: collabContext.chainId,
      dependsOnTaskIds: options?.dependsOnTaskIds,
      ...(shouldNotify ? { notifyBotId: senderBot.id, notifyBotName: senderBot.name } : {}),
      hopCount,
      postResultToConversation: true,
    })
  }

  private queryTaskStatusSummary(rawTaskId: string, collabContext: CollaborationContext): string {
    const taskId = rawTaskId.trim()
    if (taskId) {
      const task = this.tasks.getTask(taskId)
      if (!task || task.conversationId !== collabContext.conversationId) return `未找到任务 ${taskId}。`
      const live = this.getTaskLiveProgress(task.id)
      const parts = [
        `任务 ${task.id}（${task.status}${task.terminationReason ? `/${task.terminationReason}` : ''} · ${task.mode}${task.timeoutSec ? ` · 无进展超时阈值 ${task.timeoutSec}s` : ''}）`,
        `负责人：@${task.ownerName}（由 @${task.requesterName} 发起）`,
        ...(task.dependsOnTaskIds?.length ? [`前置依赖：${task.dependsOnTaskIds.join(', ')}`] : []),
        ...(task.notifyBotName ? [`完成后唤醒：@${task.notifyBotName}`] : []),
        ...(live
          ? [
              `实时进度：已运行 ${Math.max(1, Math.round(live.elapsedMs / 1000))}s，已发起 ${live.stepCount} 次工具调用${live.currentStep ? `，当前步骤：${live.currentStep}` : ''}${live.previewText ? `\n最近输出：${live.previewText}` : ''}`,
            ]
          : []),
        `目标：${task.objective}`,
      ]
      if (task.result) parts.push(`结果：\n${task.result}`)
      if (task.error) parts.push(`错误：${task.error}`)
      return parts.join('\n')
    }
    const recent = this.tasks.listTasks({ conversationId: collabContext.conversationId, limit: 8 })
    if (recent.length === 0) return '当前会话暂无协作任务记录。'
    return recent.map(t => {
      const live = this.getTaskLiveProgress(t.id)
      const liveTag = live
        ? ` | 实时: ${Math.max(1, Math.round(live.elapsedMs / 1000))}s, ${live.stepCount}步${live.currentStep ? ` (${live.currentStep})` : ''}`
        : ''
      return `- ${t.id} [${t.status}${t.terminationReason ? `/${t.terminationReason}` : ''}/${t.mode}] @${t.requesterName} → @${t.ownerName}: ${clip(t.objective, 120)}${liveTag}${t.dependsOnTaskIds?.length ? ` (依赖: ${t.dependsOnTaskIds.join(',')})` : ''}${t.result ? ` | 结果: ${clip(t.result, 120)}` : ''}${t.error ? ` | 错误: ${clip(t.error, 100)}` : ''}`
    }).join('\n')
  }

  private executeRoomHandoff(
    senderBot: BotRecord,
    rawTargetInput: string,
    rawReasonInput: string,
    collabContext: CollaborationContext,
  ): { targetId: string; targetName: string; reason: string } {
    if (!collabContext.room || !collabContext.allowHandoff) {
      throw new CeteError('Public floor handoff is not available in this turn.', 'CETE_INVALID_ARGS')
    }
    const rawTarget = rawTargetInput.replace(/^@+/, '').trim()
    if (!rawTarget) {
      throw new CeteError('Target room teammate is required for handoff.', 'CETE_INVALID_ARGS')
    }
    const lower = rawTarget.toLowerCase()
    const targetBot = collabContext.peers.find(
      m => m.kind === 'bot' && (m.id === rawTarget || m.name === rawTarget || m.name.toLowerCase() === lower),
    )
    if (!targetBot) {
      throw new CeteError(`Cannot hand off to "${rawTarget}": teammate not found in room "${collabContext.room.name}".`, 'CETE_INVALID_ARGS')
    }
    if (targetBot.id === senderBot.id) {
      throw new CeteError('Cannot hand off to yourself.', 'CETE_INVALID_ARGS')
    }
    const reason = rawReasonInput.trim() || '请接手继续回复'
    collabContext.handoffTargets = collabContext.handoffTargets ?? []
    if (!collabContext.handoffTargets.some(b => b.id === targetBot.id)) {
      collabContext.handoffTargets.push(targetBot)
      collabContext.assignments?.set(targetBot.id, reason)
    }
    return { targetId: targetBot.id, targetName: targetBot.name, reason }
  }

  private async executeTeammateDm(
    senderBot: BotRecord,
    rawTargetInput: string,
    rawMessageInput: string,
    collabContext: CollaborationContext,
    cfg: ResolvedCeteConfig,
    signal: AbortSignal,
    dmCallStack: string[],
    parentSessionId?: SessionId,
    delegationDepth?: number,
  ): Promise<{ targetId: string; targetName: string; reply: string; reasoning?: string; steps?: ToolStep[] }> {
    const rawTarget = rawTargetInput.replace(/^@+/, '').trim()
    if (!rawTarget) {
      throw new CeteError('Target teammate bot is required.', 'CETE_INVALID_ARGS')
    }
    if (dmCallStack.length >= MAX_DM_DEPTH) {
      throw new CeteError('DM recursion depth limit reached.', 'CETE_INVALID_ARGS')
    }
    if (collabContext.dmBudget.remaining <= 0) {
      throw new CeteError('DM call budget exhausted for this run.', 'CETE_INVALID_ARGS')
    }

    const lower = rawTarget.toLowerCase()
    const targetBot = collabContext.peers.find(
      m => m.kind === 'bot' && (m.id === rawTarget || m.name === rawTarget || m.name.toLowerCase() === lower),
    )
    if (!targetBot) {
      if (collabContext.room && (rawTarget === collabContext.room.id || lower === collabContext.room.name.toLowerCase())) {
        throw new CeteError(
          `Cannot DM "${collabContext.room.name}" because it is a room. Mention teammates in the room or DM a room member.`,
          'CETE_INVALID_ARGS',
        )
      }
      const maybeRoom = this.store.getBot(rawTarget)
      if (maybeRoom?.kind === 'room') {
        throw new CeteError(
          `Cannot DM "${maybeRoom.name}" because it is a room. Choose a teammate Bot instead.`,
          'CETE_INVALID_ARGS',
        )
      }
      throw new CeteError(
        collabContext.room
          ? `Cannot DM "${rawTarget}": only teammate bots in room "${collabContext.room.name}" can be DMed.`
          : `Cannot DM "${rawTarget}": teammate bot not found in this workspace.`,
        'CETE_INVALID_ARGS',
      )
    }
    if (targetBot.id === senderBot.id) {
      throw new CeteError('Cannot send a DM to yourself.', 'CETE_INVALID_ARGS')
    }
    if (dmCallStack.includes(targetBot.id)) {
      throw new CeteError(`DM cycle detected: "${targetBot.name}" is already waiting in the current DM chain.`, 'CETE_INVALID_ARGS')
    }

    const dmText = rawMessageInput.trim()
    if (!dmText) {
      throw new CeteError('DM message cannot be empty.', 'CETE_INVALID_ARGS')
    }
    if (dmText.length > MAX_DM_MESSAGE_CHARS) {
      throw new CeteError(`DM message exceeds ${MAX_DM_MESSAGE_CHARS} character limit.`, 'CETE_INVALID_ARGS')
    }

    collabContext.dmBudget.remaining -= 1
    let syncTask: CollabTaskRecord | undefined
    try {
      syncTask = this.tasks.createTask({
        parentTaskId: collabContext.parentTaskId,
        conversationId: collabContext.conversationId,
        conversationName: collabContext.conversationName,
        requesterId: senderBot.id,
        requesterName: senderBot.name,
        ownerId: targetBot.id,
        ownerName: targetBot.name,
        objective: dmText,
        mode: 'sync',
      })
      this.tasks.markRunning(syncTask.id)
    } catch {}

    const childCollab: CollaborationContext = {
      ...collabContext,
      ...(syncTask ? { parentTaskId: syncTask.id } : {}),
    }
    try {
      const dmOut = await this.runTeammateDmTurn(
        senderBot,
        targetBot,
        dmText,
        childCollab,
        cfg,
        signal,
        [...dmCallStack, targetBot.id],
        parentSessionId,
        delegationDepth,
      )
      if (syncTask) {
        try { this.tasks.markCompleted(syncTask.id, dmOut.text) } catch {}
      }
      return {
        targetId: targetBot.id,
        targetName: targetBot.name,
        reply: dmOut.text,
        ...(dmOut.reasoning ? { reasoning: dmOut.reasoning } : {}),
        ...(dmOut.steps && dmOut.steps.length > 0 ? { steps: dmOut.steps } : {}),
      }
    } catch (err) {
      if (syncTask) {
        try { this.tasks.markFailed(syncTask.id, errorMessage(err)) } catch {}
      }
      throw err
    }
  }

  private async runDshChatTurn(
    route: ResolvedRoute,
    systemPrompt: string,
    history: ChatHistoryItem[],
    signal: AbortSignal,
    callbacks?: TurnStreamCallbacks,
    dmToolOpts?: {
      senderBot: BotRecord
      collabContext: CollaborationContext
      cfg: ResolvedCeteConfig
      dmCallStack: string[]
      parentSessionId?: SessionId
      delegationDepth?: number
    },
  ): Promise<TurnOutput> {
    const llm = safeGetService<LlmRuntime>(this.ctx, 'llm')
    if (!llm) {
      throw new CeteError('DSH LLM runtime (ctx.llm) is unavailable.', 'CETE_MODEL_UNAVAILABLE')
    }

    const candidateProviders = [route.provider]
    if (
      route.provider === OFFICIAL_PROVIDER_ROUTE
      && typeof llm.listProviders === 'function'
      && llm.listProviders().some(p => p.id === ACCOUNT_PROVIDER_ROUTE)
    ) {
      candidateProviders.push(ACCOUNT_PROVIDER_ROUTE)
    }

    const dmToolsEnabled = Boolean(
      dmToolOpts
      && dmToolOpts.dmCallStack.length < MAX_DM_DEPTH
      && dmToolOpts.collabContext.dmBudget.remaining > 0
      && !(dmToolOpts.senderBot.deniedTools ?? []).includes('cete_dm')
      && dmToolOpts.collabContext.peers.some(
        p => p.kind === 'bot' && p.id !== dmToolOpts.senderBot.id && !dmToolOpts.dmCallStack.includes(p.id),
      ),
    )

    let lastError: unknown = null
    for (const activeProvider of candidateProviders) {
      const requestMessages: RequestMessage[] = await Promise.all(history.map(async (item) => {
        if (item.role === 'user') {
          const imageBlocks = await this.resolveDshImageBlocks(item.images)
          return createUserMessage({
            content: [{ type: 'text', text: item.content }, ...imageBlocks],
            source: { kind: 'user' },
          })
        }
        return createAssistantMessage({
          content: [{ type: 'text', text: item.content }],
          source: { provider: activeProvider, model: route.model },
        })
      }))

      let text = ''
      let reasoning = ''
      let usage: MessageUsage | undefined
      let deliveredAny = false
      let retryWithAccount = false
      const steps: ToolStep[] = []
      const maxLoops = dmToolsEnabled || dmToolOpts?.collabContext.allowHandoff ? MAX_DM_CALLS_PER_RUN + 2 : 1

      for (let loopIdx = 0; loopIdx < maxLoops; loopIdx += 1) {
        let stepText = ''
        let stepReasoning = ''
        const pendingToolCalls = new Map<number, { id: ToolCallId; name: string; arguments: string }>()
        const completedToolCalls: ToolCallBlock[] = []

        const activeToolsList: ToolSchema[] = []
        if (dmToolsEnabled && dmToolOpts && dmToolOpts.collabContext.dmBudget.remaining > 0) {
          activeToolsList.push(CETE_DM_TOOL_SCHEMA)
          if (!dmToolOpts.collabContext.reviewOnly && !dmToolOpts.collabContext.privateConsultation && !dmToolOpts.senderBot.deniedTools?.includes('cete_delegate_async')) {
            activeToolsList.push(CETE_DELEGATE_ASYNC_TOOL_SCHEMA)
          }
          if (!dmToolOpts.senderBot.deniedTools?.includes('cete_task_status')) activeToolsList.push(CETE_TASK_STATUS_TOOL_SCHEMA)
        }
        if (dmToolOpts?.collabContext.room && dmToolOpts.collabContext.allowHandoff) {
          activeToolsList.push(CETE_HANDOFF_TOOL_SCHEMA)
        }
        const activeTools = activeToolsList.length > 0 ? activeToolsList : undefined

        for await (const chunk of llm.stream({
          provider: activeProvider,
          model: route.model,
          ...(route.reasoningEffort ? { reasoningEffort: ReasoningEffortId(route.reasoningEffort) } : {}),
          ...(systemPrompt ? { system: systemPrompt } : {}),
          messages: requestMessages,
          ...(activeTools ? { tools: activeTools } : {}),
          ...(route.temperature !== undefined ? { temperature: route.temperature } : {}),
          ...(route.maxTokens !== undefined ? { maxTokens: route.maxTokens } : {}),
          signal,
        })) {
          if (chunk.type === 'text-delta') {
            deliveredAny = true
            const prefix = text && !stepText ? '\n\n' : ''
            stepText += chunk.text
            text += `${prefix}${chunk.text}`
            callbacks?.onTextDelta?.(`${prefix}${chunk.text}`)
          } else if (chunk.type === 'reasoning-delta') {
            deliveredAny = true
            stepReasoning += chunk.text
            reasoning += chunk.text
            callbacks?.onReasoningDelta?.(chunk.text)
          } else if (chunk.type === 'tool-call-delta') {
            deliveredAny = true
            const existing = pendingToolCalls.get(chunk.index)
            if (existing) {
              if (chunk.name) existing.name = chunk.name
              existing.arguments += chunk.argumentsDelta
            } else {
              pendingToolCalls.set(chunk.index, {
                id: chunk.id,
                name: chunk.name ?? '',
                arguments: chunk.argumentsDelta,
              })
            }
          } else if (chunk.type === 'block-end' && chunk.block.type === 'tool-call') {
            deliveredAny = true
            completedToolCalls.push(chunk.block)
            pendingToolCalls.delete(chunk.index)
          } else if (chunk.type === 'usage') {
            usage = {
              inputTokens: (usage?.inputTokens ?? 0) + chunk.usage.inputTokens,
              outputTokens: (usage?.outputTokens ?? 0) + chunk.usage.outputTokens,
            }
          } else if (chunk.type === 'finish') {
            if (chunk.reason.kind === 'aborted') {
              throw new CeteError(chunk.reason.failure?.message || 'LLM call aborted.', 'CETE_ABORTED')
            }
            if (chunk.reason.kind === 'error') {
              const fail = chunk.reason.failure
              if (!deliveredAny && activeProvider === OFFICIAL_PROVIDER_ROUTE && candidateProviders.length > 1 && isMissingCredentialError(fail)) {
                lastError = new CeteError(fail?.message || 'Missing API key.', 'CETE_MODEL_UNAVAILABLE')
                retryWithAccount = true
                break
              }
              throw new CeteError(fail?.message || 'LLM call failed.', 'CETE_RUN_FAILED')
            }
          }
        }

        if (retryWithAccount) break

        // Collect any tool calls that came via tool-call-delta without a block-end
        for (const pending of pendingToolCalls.values()) {
          if (pending.name && !completedToolCalls.some(tc => tc.id === pending.id)) {
            completedToolCalls.push({
              type: 'tool-call',
              id: pending.id,
              name: pending.name,
              arguments: pending.arguments,
            })
          }
        }

        if (completedToolCalls.length === 0 || !dmToolOpts) {
          break
        }

        const assistantBlocks: ContentBlock[] = []
        if (stepReasoning) assistantBlocks.push({ type: 'reasoning', text: stepReasoning })
        if (stepText) assistantBlocks.push({ type: 'text', text: stepText })
        for (const tc of completedToolCalls) assistantBlocks.push(tc)
        requestMessages.push(createAssistantMessage({
          content: assistantBlocks,
          source: { provider: activeProvider, model: route.model },
        }))

        for (const tc of completedToolCalls) {
          const step: ToolStep = {
            callId: String(tc.id || `call-${steps.length + 1}`),
            name: tc.name,
            argsPreview: clip(tc.arguments || '{}', 1200),
            status: 'running',
            startedAtMs: Date.now(),
          }
          steps.push(step)
          callbacks?.onToolCall?.({ ...step })

          let resultText = ''
          let isError = false
          try {
            if (!activeToolsList.some(tool => tool.name === tc.name)) throw new CeteError('Tool unavailable for this turn.', 'CETE_INVALID_ARGS')
            if (tc.name === 'cete_handoff') {
              let parsedArgs: { bot?: unknown; reason?: unknown } = {}
              try {
                parsedArgs = JSON.parse(tc.arguments || '{}') as { bot?: unknown; reason?: unknown }
              } catch {
                throw new CeteError('Invalid JSON arguments for cete_handoff.', 'CETE_INVALID_ARGS')
              }
              const hRes = this.executeRoomHandoff(
                dmToolOpts.senderBot,
                String(parsedArgs.bot ?? ''),
                String(parsedArgs.reason ?? ''),
                dmToolOpts.collabContext,
              )
              resultText = `已安排 @${hRes.targetName} 在你之后公开发言（原因：${hRes.reason}）。请简洁结束本轮回复。`
              step.status = 'done'
            } else if (tc.name === 'cete_delegate_async') {
              let parsedArgs: { bot?: unknown; objective?: unknown; dependsOnTaskIds?: unknown; autoNotifyMe?: unknown } = {}
              try {
                parsedArgs = JSON.parse(tc.arguments || '{}') as { bot?: unknown; objective?: unknown; dependsOnTaskIds?: unknown; autoNotifyMe?: unknown }
              } catch {
                throw new CeteError('Invalid JSON arguments for cete_delegate_async.', 'CETE_INVALID_ARGS')
              }
              const task = this.executeDelegateAsync(
                dmToolOpts.senderBot,
                String(parsedArgs.bot ?? ''),
                String(parsedArgs.objective ?? ''),
                dmToolOpts.collabContext,
                {
                  dependsOnTaskIds: Array.isArray(parsedArgs.dependsOnTaskIds) ? parsedArgs.dependsOnTaskIds.map(String) : undefined,
                  autoNotifyMe: typeof parsedArgs.autoNotifyMe === 'boolean' ? parsedArgs.autoNotifyMe : undefined,
                },
              )
              const depNote = task.dependsOnTaskIds?.length ? `（等待前置任务 ${task.dependsOnTaskIds.join(', ')} 完成后自动启动）` : ''
              resultText = `已将后台异步任务 ${task.id} 派发给 @${task.ownerName}${depNote}（无进展超时阈值 ${task.timeoutSec ?? 180}s，持续有进展不会被硬切）。完成后会自动回填群聊并推进后续依赖/唤醒协调者；请勿原地等待，直接结束本轮汇报即可。`
              step.status = 'done'
              step.dmTargetId = task.ownerId
              step.dmTargetName = task.ownerName
            } else if (tc.name === 'cete_task_status') {
              let parsedArgs: { taskId?: unknown } = {}
              try {
                parsedArgs = JSON.parse(tc.arguments || '{}') as { taskId?: unknown }
              } catch {}
              resultText = this.queryTaskStatusSummary(String(parsedArgs.taskId ?? ''), dmToolOpts.collabContext)
              step.status = 'done'
            } else if (tc.name === 'cete_dm') {
              let parsedArgs: { bot?: unknown; message?: unknown } = {}
              try {
                parsedArgs = JSON.parse(tc.arguments || '{}') as { bot?: unknown; message?: unknown }
              } catch {
                throw new CeteError('Invalid JSON arguments for cete_dm.', 'CETE_INVALID_ARGS')
              }
              const dmRes = await this.executeTeammateDm(
                dmToolOpts.senderBot,
                String(parsedArgs.bot ?? ''),
                String(parsedArgs.message ?? ''),
                dmToolOpts.collabContext,
                dmToolOpts.cfg,
                signal,
                dmToolOpts.dmCallStack,
                dmToolOpts.parentSessionId,
                dmToolOpts.delegationDepth,
              )
              resultText = `[私信回复 · ${dmRes.targetName}]:\n${dmRes.reply}`
              step.status = 'done'
              step.dmTargetId = dmRes.targetId
              step.dmTargetName = dmRes.targetName
              if (dmRes.reasoning) step.subReasoning = clip(dmRes.reasoning, 4000)
              if (dmRes.steps && dmRes.steps.length > 0) step.subSteps = dmRes.steps
            } else {
              throw new CeteError(`Tool "${tc.name}" is not available in Chat mode.`, 'CETE_INVALID_ARGS')
            }
          } catch (err) {
            isError = true
            resultText = errorMessage(err)
            step.status = 'error'
          }
          step.resultPreview = clip(resultText, 8000)
          step.endedAtMs = Date.now()
          callbacks?.onToolResult?.({ ...step })

          requestMessages.push(createToolResultMessage({
            callId: tc.id,
            content: [{ type: 'text', text: resultText }],
            isError,
          }))
        }
      }

      if (retryWithAccount) continue

      return {
        text: text.trim(),
        ...(reasoning.trim() ? { reasoning: reasoning.trim() } : {}),
        ...(steps.length > 0 ? { steps } : {}),
        modelUsed: `${activeProvider}/${route.model}`,
        ...(usage ? { usage } : {}),
      }
    }

    throw lastError instanceof Error ? lastError : new CeteError('DSH LLM call failed.', 'CETE_RUN_FAILED')
  }

  private async runTeammateDmTurn(
    senderBot: BotRecord,
    targetBot: BotRecord,
    dmText: string,
    collabContext: CollaborationContext,
    cfg: ResolvedCeteConfig,
    signal: AbortSignal,
    dmCallStack: string[],
    parentSessionId?: SessionId,
    delegationDepth?: number,
    turnOptions?: {
      isAsyncTask?: boolean
      timeoutSec?: number
      allowHandoff?: boolean
      liveState?: ActiveAsyncTaskState
    },
  ): Promise<TeammateResult> {
    const isAsyncTask = turnOptions?.isAsyncTask === true
    const liveState = turnOptions?.liveState
    const baseTimeout = turnOptions?.timeoutSec ?? (
      isAsyncTask
        ? (targetBot.timeoutSec ?? collabContext.room?.timeoutSec ?? cfg.defaultTimeoutSec)
        : (collabContext.room?.timeoutSec ?? targetBot.timeoutSec ?? cfg.defaultTimeoutSec)
    )
    const stallTimeoutSec = isAsyncTask
      ? Math.max(baseTimeout, 60)
      : Math.min(Math.max(baseTimeout, 60), 300)
    // Async background tasks have NO fixed total-duration kill (only stall detection + periodic check-in).
    const ceilingMs = isAsyncTask
      ? undefined
      : Math.max(stallTimeoutSec * 1000 * 2, 600_000)
    const watchdog = combineSignalsWithWatchdog(signal, stallTimeoutSec * 1000, ceilingMs)
    const startedAtMs = Date.now()
    try {
      const route = await this.resolveRoute(targetBot, cfg)
      const hostToolNames = new Set(this.listHostTools().map(t => t.name))
      const selfCaps = describeBotCapabilities(targetBot, hostToolNames)
      const whereHint = collabContext.room
        ? `room teammate "${senderBot.name}" inside project channel "${collabContext.room.name}"`
        : `workspace teammate "${senderBot.name}"`
      const childPeers = collabContext.room
        ? collabContext.peers
        : this.store.listBots().filter(b => b.kind === 'bot' && b.id !== targetBot.id)
      const allowHandoff = Boolean(isAsyncTask && turnOptions?.allowHandoff && collabContext.room)
      const childCollab: CollaborationContext = {
        ...collabContext,
        peers: childPeers,
        privateConsultation: !isAsyncTask,
        allowHandoff,
        handoffTargets: [],
        assignments: new Map(),
      }
      const reachableChildPeers = childPeers.filter(
        p => p.kind === 'bot' && p.id !== targetBot.id && !dmCallStack.includes(p.id),
      )
      const canChildUseDm = route.source === 'dsh'
        && dmCallStack.length < MAX_DM_DEPTH
        && childCollab.dmBudget.remaining > 0
        && !(targetBot.deniedTools ?? []).includes('cete_dm')
        && reachableChildPeers.length > 0
      const childRosterHint = reachableChildPeers.length > 0
        ? buildDmRosterHint(targetBot, reachableChildPeers, hostToolNames, canChildUseDm)
        : ''
      const dmSystemHint = isAsyncTask
        ? `\n\n[Background Project Task Context]\nYou are "${targetBot.name}" (${selfCaps.summary}) executing an independent background task assigned by ${whereHint}.\nYour work runs asynchronously without a fixed total-time cutoff (only an inactivity stall guard of ${stallTimeoutSec}s while idle). When finished, your reply is posted directly to the channel and Inbox.\nDeliver concisely using a 4-part structure: (1) Artifacts/paths, (2) Verified results, (3) Gaps/failures, (4) Next owner & exact check. Do not re-run upstream checks that already have verified evidence—verify only your own scope.${allowHandoff ? '\nIf another room teammate should immediately take the next stage (e.g. Dev -> QA -> Review, or QA -> Dev on failure), call `cete_handoff` so Cete automatically starts them in the background.' : ''}${childRosterHint}`
        : `\n\n[Private Teammate DM Context]\nYou are "${targetBot.name}" (${selfCaps.summary}) receiving a private direct message from ${whereHint}.\nThis consultation is ephemeral and isolated from your standalone 1:1 conversation history. Return the requested result or actionable blocker concisely, with any necessary evidence. A brief thanks can accompany the result. Do not contact a teammate solely to acknowledge their reply. If the request requires a permission you do not have (e.g. web search or terminal access), either consult a capable teammate via \`cete_dm\` if available, or clearly explain your role permission boundary and name capable teammates with @Name.${childRosterHint}`
      const built = buildTurnContext({
        speaker: targetBot,
        room: collabContext.room,
        baseSystemPrompt: targetBot.systemPrompt,
        userText: dmText,
        allSkills: this.store.listSkills(),
        memoryService: this.memory,
        roomContextHint: dmSystemHint,
      })
      const effectiveSystem = built.systemPrompt.trim()
      const dmPrompt = isAsyncTask
        ? (collabContext.room
            ? `[来自同事 ${senderBot.name} 在项目频道「${collabContext.room.name}」派发的后台任务]:\n${dmText}`
            : `[来自同事 ${senderBot.name} 派发的后台任务]:\n${dmText}`)
        : (collabContext.room
            ? `[来自同事 ${senderBot.name} 在房间「${collabContext.room.name}」的私信]:\n${dmText}`
            : `[来自同事 ${senderBot.name} 的私信]:\n${dmText}`)

      const activityCallbacks: TurnStreamCallbacks = {
        onTextDelta: (delta) => {
          watchdog.touch()
          if (liveState) {
            liveState.lastActivityAtMs = Date.now()
            liveState.previewText = (liveState.previewText + delta).slice(-600)
          }
        },
        onReasoningDelta: () => {
          watchdog.touch()
          if (liveState) liveState.lastActivityAtMs = Date.now()
        },
        onToolCall: (step) => {
          watchdog.touch()
          if (liveState) {
            liveState.lastActivityAtMs = Date.now()
            liveState.stepCount += 1
            liveState.recentSteps.push({ ...step })
            if (liveState.recentSteps.length > 30) liveState.recentSteps.shift()
          }
        },
        onToolResult: (step) => {
          watchdog.touch()
          if (liveState) {
            liveState.lastActivityAtMs = Date.now()
            const idx = liveState.recentSteps.findIndex(s => s.callId === step.callId)
            if (idx >= 0) liveState.recentSteps[idx] = { ...step }
            else liveState.recentSteps.push({ ...step })
          }
        },
      }

      let output: TurnOutput
      if (targetBot.mode === 'agent' && route.source === 'dsh') {
        output = await this.runDshAgentTurn(
          targetBot,
          route,
          effectiveSystem,
          dmPrompt,
          watchdog.controller.signal,
          activityCallbacks,
          dmCallStack,
          childCollab,
          parentSessionId,
          delegationDepth,
          undefined,
          liveState,
        )
      } else if (route.source === 'custom') {
        output = await this.runCustomOpenAiTurn(
          route,
          effectiveSystem,
          [{ role: 'user', content: dmPrompt }],
          watchdog.controller.signal,
          activityCallbacks,
        )
      } else {
        output = await this.runDshChatTurn(
          route,
          effectiveSystem,
          [{ role: 'user', content: dmPrompt }],
          watchdog.controller.signal,
          activityCallbacks,
          canChildUseDm
            ? {
                senderBot: targetBot,
                collabContext: childCollab,
                cfg,
                dmCallStack,
                parentSessionId,
                delegationDepth,
              }
            : undefined,
        )
      }
      if (output.invokedSkillIds && output.invokedSkillIds.length > 0) {
        built.trace.invokedSkillIds = [...output.invokedSkillIds]
        const allSkillMap = new Map(this.store.listSkills().map(s => [s.id, s]))
        for (const sid of output.invokedSkillIds) {
          if (!built.trace.loadedSkills.some(ls => ls.id === sid)) {
            const sk = allSkillMap.get(sid)
            if (sk) {
              built.trace.loadedSkills.push({
                id: sk.id,
                name: sk.name,
                mode: 'manual',
                reason: 'invoked',
              })
            }
          }
        }
      }
      return {
        text: output.text || '(empty reply)',
        ...(output.reasoning?.trim() ? { reasoning: output.reasoning.trim() } : {}),
        ...(output.steps && output.steps.length > 0 ? { steps: output.steps } : {}),
        contextTrace: built.trace,
        durationMs: Date.now() - startedAtMs,
        ...(output.modelUsed ? { modelUsed: output.modelUsed } : {}),
        ...(output.usage ? { usage: output.usage } : {}),
        ...(childCollab.handoffTargets && childCollab.handoffTargets.length > 0
          ? { handoffTargets: childCollab.handoffTargets, assignments: childCollab.assignments }
          : {}),
      }
    } finally {
      watchdog.cleanup()
    }
  }

  private async runDshAgentTurn(
    bot: BotRecord,
    route: ResolvedRoute,
    effectiveSystem: string,
    promptText: string,
    signal: AbortSignal,
    callbacks?: TurnStreamCallbacks,
    dmCallStack: string[] = [bot.id],
    collabContext?: CollaborationContext,
    parentSessionId?: SessionId,
    delegationDepth?: number,
    images?: PublicAttachment[],
    liveState?: ActiveAsyncTaskState,
  ): Promise<TurnOutput> {
    const cfg = this.getConfig()
    if (!cfg.enableAgentMode) {
      throw new CeteError('Agent mode is disabled in Cete plugin settings.', 'CETE_AGENT_UNAVAILABLE')
    }
    if (route.source !== 'dsh') {
      throw new CeteError(
        `Bot "${bot.name}" is in Agent mode, which requires a DSH model provider (source: "dsh").`,
        'CETE_AGENT_UNAVAILABLE',
      )
    }

    const agents = safeGetService<{
      create?: (opts: Record<string, unknown>) => Promise<AgentHandle>
      currentInitiator?: () => { id?: SessionId } | undefined
    }>(this.ctx, 'agents')
    if (!agents || typeof agents.create !== 'function') {
      throw new CeteError('DSH Agent runtime (ctx.agents) is unavailable in this profile.', 'CETE_AGENT_UNAVAILABLE')
    }

    const workspace = this.resolveWorkingDirectory(bot, collabContext?.room)

    let inheritedParent: SessionId | undefined = parentSessionId
    if (!inheritedParent && typeof agents.currentInitiator === 'function') {
      try {
        inheritedParent = agents.currentInitiator()?.id
      } catch {
        // Initiator registry may be outside an active driver chain
      }
    }

    const sessionId = `cete-${bot.id}-${randomUUID().slice(0, 8)}` as SessionId
    let handle: AgentHandle | undefined
    let streamedText = ''
    let streamedReasoning = ''
    let textStepBreak = false

    const onAbort = (): void => {
      try { handle?.agent.cancel({ kind: 'user' }) } catch {}
    }
    if (signal.aborted) {
      throw new CeteError('Agent turn cancelled before start.', 'CETE_ABORTED')
    }
    if (this.busyAgentIds.has(bot.id)) {
      throw new CeteError(`Agent "${bot.name}" is already working.`, 'CETE_RUN_ACTIVE')
    }
    this.busyAgentIds.add(bot.id)
    signal.addEventListener('abort', onAbort, { once: true })

    try {
      // DSH's file/shell tools live in agent presets.
      const presets = safeGetService<{
        resolve?: (id?: string) => Promise<{ id: string; broken?: unknown }>
        mount?: (ctx: Context, id?: string) => Promise<unknown>
      }>(this.ctx, 'agentPresets')
      let agentPreset: string | undefined
      if (presets && typeof presets.resolve === 'function' && typeof presets.mount === 'function') {
        try {
          const resolved = await presets.resolve()
          if (resolved.broken === undefined) agentPreset = resolved.id
        } catch {}
      }

      const nextDepth = delegationDepth ?? (inheritedParent ? 1 : undefined)
      const dmMetaQueue: Array<{ targetId: string; targetName: string; reasoning?: string; steps?: ToolStep[] }> = []
      const invokedSkillIds = new Set<string>()
      handle = await agents.create({
        sessionId,
        meta: {
          cwd: workspace.cwd,
          origin: 'subagent' as const,
          ...(inheritedParent ? { parentSession: inheritedParent } : {}),
          ...(nextDepth !== undefined ? { delegationDepth: nextDepth } : {}),
          ...(agentPreset ? { agentPreset } : {}),
        },
        agentOptions: {
          provider: route.provider,
          model: route.model,
          ...(route.reasoningEffort ? { reasoningEffort: ReasoningEffortId(route.reasoningEffort) } : {}),
          ...(route.temperature !== undefined ? { temperature: route.temperature } : {}),
          ...(route.maxTokens !== undefined ? { maxTokens: route.maxTokens } : {}),
        },
        signal,
        setup: async (agentCtx: Context) => {
          if (agentPreset && presets?.mount) await presets.mount(agentCtx, agentPreset)
          // Cete's own tools are global; without this an Agent bot can cete_ask itself and deadlock/recurse.
          // Also enforce per-role deniedTools and QA hard read-only write-tool restrictions.
          const tools = agentCtx.get('tools') as {
            restrict?: (f: { deny: string[] }) => () => void
            register?: (tool: unknown) => () => void
            definitions?: () => readonly { name: string; description?: string }[]
          } | undefined
          this.recordDiscoveredPresetTools(tools?.definitions?.())
          if (tools && typeof tools.restrict === 'function') {
            const baseDenied = bot.canManageBots
              ? AGENT_DENIED_TOOLS.filter(name => name !== 'cete_bot_manage')
              : [...AGENT_DENIED_TOOLS]
            applyToolDenyList(tools, [
              ...baseDenied,
              ...(bot.deniedTools ?? []),
            ])
          }

          // Mount scoped native memory & on-demand skill reader tools on every Agent session
          if (tools && typeof tools.register === 'function') {
            registerAgentExperienceTools({
              tools: { register: tools.register.bind(tools) },
              bot,
              room: collabContext?.room,
              deniedTools: new Set(bot.deniedTools ?? []),
              memoryService: this.memory,
              memoryWritePolicy: cfg.memoryWritePolicy,
              allSkills: this.store.listSkills(),
              conversationId: collabContext?.room?.id ?? bot.id,
              onSkillInvoked: (skillId) => { invokedSkillIds.add(skillId) },
            })
          }

          // Mount butler-only workspace tools (skills catalog) directly on the Butler's agentCtx.
          if (bot.canManageBots && tools && typeof tools.register === 'function') {
            try {
              tools.register(defineTool({
                name: 'cete_skill_list',
                description: 'List all shared skills in the Cete skill library so you can recommend or attach them to bots.',
                parameters: {},
                timeoutMs: 10_000,
                output: {
                  schema: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                      summary: { type: 'string', required: true },
                    },
                  },
                  render(_args, value) {
                    const v = value as { summary: string }
                    return [{ type: 'text', text: v.summary }]
                  },
                },
                execute: async () => {
                  const skills = this.store.listSkills()
                  const summary = skills.length === 0
                    ? '当前技能库为空，用户可在「Cete 设置 → 技能中心」安装模板或自定义技能。'
                    : skills.map(s => `- ${s.name} (id: ${s.id})${s.description ? `: ${s.description}` : ''}`).join('\n')
                  return { summary }
                },
              }))
            } catch {}
          }

          // Mount a non-mutating, depth- and budget-bounded `cete_dm` tool for both Room and 1:1 DM Agent turns.
          let dmEnabled = false
          const peerBots = collabContext
            ? collabContext.peers.filter(b => b.kind === 'bot' && b.id !== bot.id && !dmCallStack.includes(b.id))
            : []
          if (
            collabContext
            && tools
            && typeof tools.register === 'function'
            && dmCallStack.length < MAX_DM_DEPTH
            && collabContext.dmBudget.remaining > 0
            && !(bot.deniedTools ?? []).includes('cete_dm')
            && peerBots.length > 0
          ) {
            try {
              tools.register(defineTool({
                name: 'cete_dm',
                description: collabContext.room
                  ? 'Send an ephemeral private direct message (DM) to another teammate Bot in the current team room and receive their reply without polluting standalone histories.'
                  : 'Send an ephemeral private direct message (DM) to another teammate Bot in this workspace and receive their reply without polluting standalone histories.',
                parameters: {
                  bot: { type: 'string', required: true, description: 'Target teammate Bot name or ID (cannot be yourself or a room).' },
                  message: { type: 'string', required: true, description: 'Private message or question to send to the teammate.' },
                },
                timeoutMs: 300_000,
                output: {
                  schema: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                      targetId: { type: 'string', required: true },
                      targetName: { type: 'string', required: true },
                      reply: { type: 'string', required: true },
                    },
                  },
                  render(_args, value) {
                    const v = value as { targetName: string; reply: string }
                    return [{ type: 'text', text: `[私信回复 · ${v.targetName}]:\n${v.reply}` }]
                  },
                },
                execute: async (args, exec) => {
                  const dmOut = await this.executeTeammateDm(
                    bot,
                    String(args.bot || ''),
                    String(args.message || ''),
                    collabContext,
                    cfg,
                    exec.signal ?? signal,
                    dmCallStack,
                    sessionId,
                    (nextDepth ?? 0) + 1,
                  )
                  dmMetaQueue.push({
                    targetId: dmOut.targetId,
                    targetName: dmOut.targetName,
                    ...(dmOut.reasoning ? { reasoning: dmOut.reasoning } : {}),
                    ...(dmOut.steps && dmOut.steps.length > 0 ? { steps: dmOut.steps } : {}),
                  })
                  return { targetId: dmOut.targetId, targetName: dmOut.targetName, reply: dmOut.reply }
                },
              }))
              if (!collabContext.reviewOnly && !collabContext.privateConsultation && !bot.deniedTools?.includes('cete_delegate_async')) tools.register(defineTool({
                name: 'cete_delegate_async',
                description: CETE_DELEGATE_ASYNC_TOOL_SCHEMA.description,
                parameters: {
                  bot: { type: 'string', required: true, description: 'Target teammate Bot name or ID.' },
                  objective: { type: 'string', required: true, description: 'Clear, self-contained task objective, artifact paths, and deliverable expectations.' },
                  dependsOnTaskIds: { type: 'array', items: { type: 'string' }, description: 'Optional upstream Cete taskIds that must finish before this task starts automatically.' },
                  autoNotifyMe: { type: 'boolean', description: 'When true (default in rooms), automatically wake you once this task and sibling tasks settle.' },
                },
                timeoutMs: 10_000,
                output: {
                  schema: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                      taskId: { type: 'string', required: true },
                      ownerId: { type: 'string', required: true },
                      ownerName: { type: 'string', required: true },
                      status: { type: 'string', required: true },
                      timeoutSec: { type: 'number' },
                    },
                  },
                  render(_args, value) {
                    const v = value as { taskId: string; ownerName: string; status: string; timeoutSec?: number }
                    const statusHint = v.status === 'waiting' ? '（排队等待前置依赖完成后自动启动）' : ''
                    return [{ type: 'text', text: `已将后台异步任务 ${v.taskId} 派发给 @${v.ownerName}${statusHint}（无进展超时阈值 ${v.timeoutSec ?? 180}s，持续有进展不会被硬切）。完成后会自动回填群聊并推进后续依赖/唤醒协调者；请勿原地等待，直接结束本轮汇报即可。` }]
                  },
                },
                execute: async (args) => {
                  const task = this.executeDelegateAsync(
                    bot,
                    String(args.bot || ''),
                    String(args.objective || ''),
                    collabContext,
                    {
                      dependsOnTaskIds: Array.isArray(args.dependsOnTaskIds) ? args.dependsOnTaskIds.map(String) : undefined,
                      autoNotifyMe: typeof args.autoNotifyMe === 'boolean' ? args.autoNotifyMe : undefined,
                    },
                  )
                  return {
                    taskId: task.id,
                    ownerId: task.ownerId,
                    ownerName: task.ownerName,
                    status: task.status,
                    ...(task.timeoutSec ? { timeoutSec: task.timeoutSec } : {}),
                  }
                },
              }))
              tools.register(defineTool({
                name: 'cete_task_status',
                description: CETE_TASK_STATUS_TOOL_SCHEMA.description,
                parameters: {
                  taskId: { type: 'string', description: 'Optional specific task ID to inspect.' },
                },
                timeoutMs: 10_000,
                output: {
                  schema: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                      summary: { type: 'string', required: true },
                    },
                  },
                  render(_args, value) {
                    const v = value as { summary: string }
                    return [{ type: 'text', text: v.summary }]
                  },
                },
                execute: async (args) => ({
                  summary: this.queryTaskStatusSummary(String(args.taskId || ''), collabContext),
                }),
              }))
              dmEnabled = true
            } catch {}
          }

          if (
            collabContext?.room
            && collabContext.allowHandoff
            && tools
            && typeof tools.register === 'function'
            && peerBots.length > 0
          ) {
            try {
              tools.register(defineTool({
                name: 'cete_handoff',
                description: CETE_HANDOFF_TOOL_SCHEMA.description,
                parameters: {
                  bot: { type: 'string', required: true, description: 'Target room teammate Bot name or ID to take the next public turn.' },
                  reason: { type: 'string', required: true, description: 'Brief context or instruction for what the teammate should address publicly.' },
                },
                timeoutMs: 10_000,
                output: {
                  schema: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                      targetId: { type: 'string', required: true },
                      targetName: { type: 'string', required: true },
                      reason: { type: 'string', required: true },
                    },
                  },
                  render(_args, value) {
                    const v = value as { targetName: string; reason: string }
                    return [{ type: 'text', text: `已安排 @${v.targetName} 在你之后公开发言（原因：${v.reason}）。请简洁结束本轮回复。` }]
                  },
                },
                execute: async (args) => this.executeRoomHandoff(
                  bot,
                  String(args.bot || ''),
                  String(args.reason || ''),
                  collabContext,
                ),
              }))
            } catch {}
          }

          const workspaceHint = buildWorkspaceHint(workspace.cwd, workspace.isRoomShared)
          const subagentHint = '\n\n[Execution & Runtime Hygiene]\n- Use Cete tools (`cete_handoff`, `cete_delegate_async`, `cete_dm`, `cete_task_status`) for teammate collaboration; NEVER wait on a Cete `task-*` ID with DSH `wait_agent`.\n- If an external CLI install, browser download, or cache write fails with EPERM/permission errors or stalls >30s, stop retrying the installer immediately and fall back to already-installed local runtimes/browsers or report the exact environment blocker.\n- When starting temporary HTTP/test servers via shell, bind their lifecycle to the command (e.g. `trap \'kill $PID\' EXIT` or `try/finally` close) so no orphan server processes remain.'
          const dmHint = dmEnabled
            ? (collabContext!.room
                ? `\n\n[Private Room DM Tool]\nYou can privately consult or delegate to teammates in room "${collabContext!.room.name}" via the \`cete_dm\` tool without cluttering the room or mutating standalone histories (remaining room DM budget: ${collabContext!.dmBudget.remaining}). Available room teammates for DM: ${peerBots.map(p => `${p.name}${p.description ? ` (${p.description})` : ''}`).join('; ')}.`
                : `\n\n[Private Teammate DM Tool]\nYou can privately consult or delegate to workspace teammates via the \`cete_dm\` tool without mutating their standalone histories (remaining DM budget: ${collabContext!.dmBudget.remaining}). Available teammates for DM: ${peerBots.map(p => `${p.name}${p.description ? ` (${p.description})` : ''}`).join('; ')}.`)
            : ''
          const fullSystem = `${effectiveSystem}${workspaceHint}${subagentHint}${dmHint}`.trim()
          const sp = agentCtx.get('systemPrompt') as {
            section?: (def: { name: string; order: number; interpolate: boolean; text: string }) => () => void
          } | undefined
          if (fullSystem && sp && typeof sp.section === 'function') {
            sp.section({
              name: `cete:bot:${bot.id}`,
              order: 15,
              interpolate: false,
              text: fullSystem,
            })
          }
        },
      })

      if (signal.aborted) {
        throw new CeteError('Agent turn cancelled.', 'CETE_ABORTED')
      }

      const agent = handle.agent
      const steps: ToolStep[] = []
      let lastAssistantText = ''
      let lastAssistantReasoning = ''
      let agentError: unknown = null
      let turnErrorMessage = ''
      let turnAborted = false
      let totalInputTokens = 0
      let totalOutputTokens = 0
      let hasUsage = false

      const agentBus = agent.ctx as unknown as {
        on?: (event: string, listener: (...args: unknown[]) => void) => () => void
      }

      const offStream = agentBus.on?.('agent/assistant-stream', (rawPayload) => {
        // DSH emits a single `{ agent, frame }` payload (see dsh-agent runtime-types); dispatch is agent-scoped.
        const payload = rawPayload as { frame?: { type?: string; chunk?: { type?: string; text?: string } } } | undefined
        const frame = payload?.frame
        if (frame?.type === 'start') {
          textStepBreak = true
          return
        }
        if (frame?.type === 'chunk' && frame.chunk) {
          if (frame.chunk.type === 'text-delta' && frame.chunk.text) {
            // Separate text produced by successive steps (e.g. before and after a tool call).
            const delta = streamedText && textStepBreak ? `\n\n${frame.chunk.text}` : frame.chunk.text
            textStepBreak = false
            streamedText += delta
            callbacks?.onTextDelta?.(delta)
          } else if (frame.chunk.type === 'reasoning-delta' && frame.chunk.text) {
            streamedReasoning += frame.chunk.text
            callbacks?.onReasoningDelta?.(frame.chunk.text)
          }
        }
      })

      const offAgentError = agentBus.on?.('agent/error', (rawPayload) => {
        const payload = rawPayload as { error?: unknown } | undefined
        if (payload?.error !== undefined) agentError = payload.error
      })

      const offSessionEvent = agentBus.on?.('session/event', (_session, rawEvent) => {
        const anyEv = rawEvent as { type?: string; data?: Record<string, unknown> } | undefined
        if (anyEv?.type === 'turn/end' && anyEv.data) {
          const reason = anyEv.data.reason as { kind?: string; error?: { message?: string } } | undefined
          if (reason?.kind === 'aborted') {
            turnAborted = true
          } else if (reason?.kind === 'error') {
            turnErrorMessage = reason.error?.message || 'Agent turn failed.'
          }
          return
        }
        if (anyEv?.type === 'tool/call' && anyEv.data) {
          const callId = String(anyEv.data.callId ?? '')
          const step: ToolStep = {
            callId: callId || `call-${steps.length + 1}`,
            name: String(anyEv.data.name ?? 'tool'),
            argsPreview: clip(typeof anyEv.data.arguments === 'string' ? anyEv.data.arguments : JSON.stringify(anyEv.data.arguments ?? {}), 1200),
            status: 'running',
            startedAtMs: Date.now(),
          }
          steps.push(step)
          callbacks?.onToolCall?.({ ...step })
          return
        }
        if (anyEv?.type === 'tool/result' && anyEv.data) {
          const message = anyEv.data.message as { toolCallId?: string; isError?: boolean } | undefined
          const errDetail = anyEv.data.error as { name?: string; code?: string; reason?: string } | undefined
          const callId = String(message?.toolCallId ?? '')
          const step = steps.find(st => st.callId === callId) ?? steps.findLast(st => st.status === 'running')
          if (step) {
            step.status = message?.isError ? 'error' : 'done'
            const rawResult = toolResultText(message)
            const fallbackErr = errDetail
              ? [errDetail.code, errDetail.reason].filter(Boolean).join(': ')
              : ''
            step.resultPreview = clip(rawResult || fallbackErr, step.name === 'cete_dm' ? 8000 : 400)
            if (step.name === 'cete_dm') {
              const dmMeta = dmMetaQueue.shift()
              if (dmMeta) {
                step.dmTargetId = dmMeta.targetId
                step.dmTargetName = dmMeta.targetName
                if (dmMeta.reasoning) step.subReasoning = clip(dmMeta.reasoning, 4000)
                if (dmMeta.steps && dmMeta.steps.length > 0) step.subSteps = dmMeta.steps
              }
            }
            step.endedAtMs = Date.now()
            callbacks?.onToolResult?.({ ...step })
          }
          return
        }
        const ev = rawEvent as {
          type?: string
          data?: {
            message?: { content?: ContentBlock[] }
            usage?: { inputTokens?: number; outputTokens?: number }
          }
        } | undefined
        if (ev?.type !== 'assistant/message') return
        if (ev.data?.usage) {
          hasUsage = true
          totalInputTokens += Number(ev.data.usage.inputTokens || 0)
          totalOutputTokens += Number(ev.data.usage.outputTokens || 0)
        }
        const blocks = ev.data?.message?.content ?? []
        const textParts = blocks
          .filter((b): b is { type: 'text'; text: string } => b.type === 'text' && Boolean(b.text))
          .map(b => b.text)
        const reasoningParts = blocks
          .filter((b): b is { type: 'reasoning'; text: string } => b.type === 'reasoning' && Boolean(b.text))
          .map(b => b.text)
        if (textParts.length > 0) lastAssistantText = textParts.join('\n')
        if (reasoningParts.length > 0) lastAssistantReasoning = reasoningParts.join('\n')
      })

      try {
        const imageBlocks = await this.resolveDshImageBlocks(images)
        agent.followup(createUserMessage({
          content: [{ type: 'text', text: promptText }, ...imageBlocks],
          source: { kind: 'user' },
        }))
        if (liveState) {
          liveState.agent = agent
          this.executor.forwardGuidance(liveState)
        }
        await agent.whenIdle()
      } finally {
        if (liveState) liveState.agent = undefined
        try { offStream?.() } catch {}
        try { offAgentError?.() } catch {}
        try { offSessionEvent?.() } catch {}
      }

      if (signal.aborted || turnAborted) {
        throw new CeteError('Agent turn cancelled.', 'CETE_ABORTED')
      }
      if (turnErrorMessage || agentError) {
        throw new CeteError(turnErrorMessage || errorMessage(agentError), 'CETE_RUN_FAILED')
      }

      const finalReasoning = (lastAssistantReasoning || streamedReasoning).trim()
      const text = (lastAssistantText || streamedText).trim()
      return {
        text: text || '(Agent completed without text output.)',
        ...(finalReasoning ? { reasoning: finalReasoning } : {}),
        ...(steps.length > 0 ? { steps } : {}),
        ...(invokedSkillIds.size > 0 ? { invokedSkillIds: [...invokedSkillIds] } : {}),
        ...(hasUsage ? { usage: { inputTokens: totalInputTokens, outputTokens: totalOutputTokens } } : {}),
        modelUsed: `${route.provider}/${route.model}`,
      }
    } finally {
      signal.removeEventListener('abort', onAbort)
      if (handle) {
        try { await handle.dispose() } catch {}
      }
      this.busyAgentIds.delete(bot.id)
    }
  }

  /**
   * Compact older conversation history into a rolling structured checkpoint summary.
   * Keeps the most recent `keepRecent` messages verbatim and folds older messages into `compaction.json`.
   */
  async compactHistory(
    botIdOrName: string,
    options?: { keepRecent?: number; signal?: AbortSignal },
  ): Promise<{ compaction: CompactionSummary | null; summarizedNow: number }> {
    const target = this.store.requireBot(botIdOrName)
    const keepRecent = Math.min(Math.max(Math.round(Number(options?.keepRecent ?? 8) || 8), 2), 40)
    const { revision, existing, candidates } = this.store.getCompactionWindow(target.id, keepRecent)
    if (candidates.length === 0) {
      return { compaction: existing, summarizedNow: 0 }
    }

    const transcript = candidates.map((m) => {
      const who = m.role === 'user' ? '用户' : (m.senderName || target.name)
      const stepHint = m.steps?.length ? `（执行了 ${m.steps.length} 步工具）` : ''
      return `#${m.seq} [${who}]${stepHint}: ${clip(m.text.replace(/\s+/g, ' ').trim(), 800)}`
    }).join('\n')

    const compactPrompt = [
      existing?.summary ? `【已有历史摘要（截至 #${existing.upToSeq}）】\n${existing.summary}\n` : '',
      `【待合并的新增早期对话（共 ${candidates.length} 条）】\n${transcript}\n`,
      '请将上述内容合并压缩为一份精炼的中文结构化上下文检查点（600 字以内），固定包含：',
      '1. 核心目标与背景',
      '2. 已达成决策与约束',
      '3. 关键文件/产物路径（如有）',
      '4. 待决问题与下一步',
      '不要编造未出现的事实，保留具体数字、路径与角色分工。',
    ].filter(Boolean).join('\n')

    let summaryText: string
    const cfg = this.getConfig()
    const routeBot = target.kind === 'room'
      ? (this.store.getBot(target.memberIds[0] ?? '') ?? target)
      : target
    const route = await this.resolveRoute(routeBot, cfg)
    const { controller, cleanup } = combineSignals(options?.signal, 45_000)
    try {
      const out = route.source === 'custom'
        ? await this.runCustomOpenAiTurn(route, '你是高精度上下文压缩助手，负责生成结构化对话摘要。', [{ role: 'user', content: compactPrompt }], controller.signal)
        : await this.runDshChatTurn(route, '你是高精度上下文压缩助手，负责生成结构化对话摘要。', [{ role: 'user', content: compactPrompt }], controller.signal)
      summaryText = out.text.trim()
    } finally {
      cleanup()
    }
    if (!summaryText) throw new CeteError('上下文摘要为空，请重试。', 'CETE_RUN_FAILED')

    const lastSeq = candidates.at(-1)!.seq
    return this.store.commitCompaction(target.id, revision, {
      upToSeq: lastSeq,
      summarizedCount: (existing?.summarizedCount ?? 0) + candidates.length,
      summary: summaryText,
      updatedAtMs: Date.now(),
    }, candidates.length)
  }

  private buildConversationEntries(
    targetId: string,
    maxMessages: number,
    speaker: BotRecord,
    isRoom: boolean,
    currentUserMessageId: string,
    compaction?: CompactionSummary | null,
    resumeHistory?: MessageRecord[],
  ): ConversationEntry[] {
    const rawRecent = resumeHistory?.slice(-maxMessages) ?? this.store.getMessages(targetId, { limit: maxMessages })
    const recent = compaction && compaction.upToSeq > 0
      ? (() => {
          const after = rawRecent.filter(m => m.seq > compaction.upToSeq)
          return after.length > 0 ? after : rawRecent.slice(-4)
        })()
      : rawRecent
    const out: ConversationEntry[] = []
    for (const msg of recent) {
      if ((msg.status === 'error' || msg.status === 'aborted') && !msg.text) continue
      const attContext = msg.attachments?.length ? buildAttachmentContext(this.store, msg.attachments) : ''
      const combined = [msg.text, attContext].filter(Boolean).join('\n\n')
      if (!combined) continue

      const images = msg.attachments?.filter(a => a.isImage)
      if (msg.role === 'user') {
        const prefix = msg.dmFromBotName ? `[来自同事 ${msg.dmFromBotName} 的私信]: ` : ''
        out.push({
          kind: 'user',
          authorName: msg.dmFromBotName ? `Teammate ${msg.dmFromBotName}` : 'User',
          content: `${prefix}${combined}`,
          ...(images && images.length > 0 ? { images } : {}),
          isCurrentUserTask: msg.id === currentUserMessageId,
        })
      } else if (!isRoom || (msg.senderId !== undefined && msg.senderId === speaker.id)) {
        out.push({
          kind: 'self',
          authorName: speaker.name,
          content: combined,
          isCurrentUserTask: false,
        })
      } else {
        out.push({
          kind: 'peer',
          authorName: msg.senderName || msg.senderId || 'Teammate',
          content: combined,
          ...(images && images.length > 0 ? { images } : {}),
          isCurrentUserTask: false,
        })
      }
    }
    return out
  }

  private buildChatHistory(
    entries: ConversationEntry[],
    speaker: BotRecord,
    isRoom: boolean,
    originalTaskContent: string,
    replyToBotName?: string,
    compaction?: CompactionSummary | null,
  ): ChatHistoryItem[] {
    const summaryItem: ChatHistoryItem[] = compaction?.summary
      ? [{
          role: 'user',
          content: `[早期对话压缩摘要（已压缩 ${compaction.summarizedCount} 条历史消息，截至 #${compaction.upToSeq}）]\n${compaction.summary}`,
        }]
      : []
    if (!isRoom) {
      return [
        ...summaryItem,
        ...entries.map(e => ({
          role: e.kind === 'self' ? 'assistant' as const : 'user' as const,
          content: e.content,
          ...(e.kind !== 'self' && e.images?.length ? { images: e.images } : {}),
        })),
      ]
    }

    const out: ChatHistoryItem[] = [
      ...summaryItem,
      ...entries.map((e) => {
        if (e.kind === 'self') return { role: 'assistant' as const, content: e.content }
        if (e.kind === 'peer') return { role: 'user' as const, content: `[Teammate ${e.authorName}]: ${e.content}`, ...(e.images?.length ? { images: e.images } : {}) }
        return { role: 'user' as const, content: `[User]: ${e.content}`, ...(e.images?.length ? { images: e.images } : {}) }
      }),
    ]

    const last = entries.at(-1)
    if (last && last.kind === 'peer') {
      const handoff = replyToBotName ? ` (@${replyToBotName} handed off to you.)` : ''
      out.push({
        role: 'user',
        content: `[Turn cue for ${speaker.name}]: Respond to the User's original request while accounting for the teammate replies above.${handoff}\nOriginal user request:\n${originalTaskContent}`,
      })
    }
    return out
  }

  private buildAgentPrompt(
    entries: ConversationEntry[],
    speaker: BotRecord,
    isRoom: boolean,
    originalTaskContent: string,
    replyToBotName?: string,
    compaction?: CompactionSummary | null,
  ): string {
    if (!isRoom && entries.length <= 1 && !compaction?.summary) {
      return entries[0]?.content ?? originalTaskContent
    }

    const currentIdx = entries.findLastIndex(e => e.isCurrentUserTask)
    const priorEntries = currentIdx >= 0 ? entries.slice(0, currentIdx) : entries.slice(0, -1)
    const currentTask = currentIdx >= 0 ? entries[currentIdx]!.content : originalTaskContent
    const turnPeerEntries = currentIdx >= 0 ? entries.slice(currentIdx + 1) : []

    const sections: string[] = []
    if (compaction?.summary) {
      sections.push(`Compacted summary of earlier conversation (${compaction.summarizedCount} messages, up to #${compaction.upToSeq}):\n${compaction.summary}`)
    }
    if (priorEntries.length > 0) {
      const lines = priorEntries.map(e =>
        e.kind === 'peer'
          ? `[Teammate ${e.authorName}]: ${e.content}`
          : `${e.authorName}: ${e.content}`,
      )
      sections.push(`Prior conversation history:\n${lines.join('\n\n')}`)
    }

    sections.push(`Original user request:\n${currentTask}`)

    if (turnPeerEntries.length > 0) {
      const peerLines = turnPeerEntries.map(e =>
        e.kind === 'self'
          ? `[${speaker.name} (you)]: ${e.content}`
          : `[Teammate ${e.authorName}]: ${e.content}`,
      )
      const handoff = replyToBotName ? `\n\nNote: @${replyToBotName} handed off to you.` : ''
      sections.push(`Teammate replies so far in this turn:\n${peerLines.join('\n\n')}${handoff}`)
    }

    return sections.join('\n\n')
  }

  private resolveAttachments(attachmentIds?: string[], files?: string[], maxAttachmentMb = 25): PublicAttachment[] {
    const out: PublicAttachment[] = []
    const seen = new Set<string>()
    const maxBytes = maxAttachmentMb * 1024 * 1024

    if (Array.isArray(attachmentIds)) {
      for (const id of attachmentIds) {
        const clean = String(id || '').trim()
        if (!clean || seen.has(clean)) continue
        const found = this.store.getAttachment(clean)
        if (!found) {
          throw new CeteError(`Attachment "${clean}" not found.`, 'CETE_ATTACHMENT_ERROR')
        }
        seen.add(clean)
        out.push(toPublicAttachment(found.record))
      }
    }

    if (Array.isArray(files)) {
      for (const fp of files) {
        const clean = String(fp || '').trim()
        if (!clean) continue
        const saved = this.store.saveAttachmentFromLocalFile(clean, maxBytes)
        if (!seen.has(saved.id)) {
          seen.add(saved.id)
          out.push(toPublicAttachment(saved))
        }
      }
    }
    return out
  }

  async ask(options: AskOptions): Promise<AskResult> {
    if (options.signal?.aborted) {
      throw new CeteError('Run cancelled.', 'CETE_ABORTED')
    }
    const cfg = this.getConfig()
    const target = this.store.requireBot(options.botIdOrName)
    const existingRun = this.findActiveRunForTarget(target.id)
    if (existingRun) {
      throw new CeteError(
        `A run is already active for "${target.name}" (${existingRun.runId}). Wait for it to finish or cancel it first.`,
        'CETE_RUN_ACTIVE',
      )
    }
    const resumeMessageId = String(options.resumeFromMessageId || '').trim()
    const text = String(options.text || '').trim()
    const attachments = this.resolveAttachments(options.attachmentIds, options.files, cfg.maxAttachmentMb)
    if (!resumeMessageId && !text && attachments.length === 0) {
      throw new CeteError('Message text and attachments cannot both be empty.', 'CETE_INVALID_ARGS')
    }

    const runId = `run-${randomUUID().slice(0, 10)}`
    const turnTimeoutSec = Math.min(Math.max(Number(options.timeoutSec || target.timeoutSec || cfg.defaultTimeoutSec), 10), 1800)
    const controller = new AbortController()
    const onParentAbort = (): void => {
      controller.abort(options.signal?.reason ?? new CeteError('Operation cancelled.', 'CETE_ABORTED'))
    }
    if (options.signal) {
      if (options.signal.aborted) onParentAbort()
      else options.signal.addEventListener('abort', onParentAbort, { once: true })
    }
    const cleanup = (): void => {
      if (options.signal) options.signal.removeEventListener('abort', onParentAbort)
    }

    this.activeRuns.set(runId, {
      runId,
      botId: target.id,
      controller,
      startedAtMs: Date.now(),
    })

    let emitRunErrorOnThrow = false
    const replies: MessageRecord[] = []
    try {
      const allMembers: BotRecord[] = target.kind === 'room'
        ? (() => {
            const members = target.memberIds
              .map(id => this.store.getBot(id))
              .filter((b): b is BotRecord => Boolean(b && b.kind === 'bot'))
            if (members.length === 0) {
              throw new CeteError(
                `Room "${target.name}" has no member bots. Add bots to the room first.`,
                'CETE_INVALID_ARGS',
              )
            }
            return members
          })()
        : [target]

      const roomMode: RoomMode = target.kind === 'room'
        ? (options.roomMode ?? target.roomMode ?? 'relay')
        : 'once'
      const maxTurns = target.kind === 'room'
        ? Math.min(Math.max(Math.round(Number(options.maxTurns ?? target.maxTurns ?? 8) || 8), 1), 16)
        : 1

      interface QueueItem {
        bot: BotRecord
        replyTo?: { id: string; name: string }
        round: number
        isSynthesis?: boolean
        objective?: string
      }

      let resumeHistory: MessageRecord[] | undefined
      let userMessage: MessageRecord
      let originalTaskContent: string
      let queue: QueueItem[]
      let initialSpeakers: BotRecord[]
      let pendingCoordinatorSynthesis = false
      const coordinatorBot = target.kind === 'room' && roomMode === 'coordinator' ? allMembers[0] : undefined

      if (resumeMessageId) {
        const { failedMsg, prevUser, preceding } = this.store.getResumeContext(target.id, resumeMessageId)
        const resumeSpeaker = target.kind === 'room'
          ? (allMembers.find(m => m.id === failedMsg.senderId) ?? (failedMsg.senderId ? this.store.getBot(failedMsg.senderId) : undefined))
          : target
        if (!resumeSpeaker || resumeSpeaker.kind !== 'bot') {
          throw new CeteError('Original speaker is no longer available to resume.', 'CETE_NOT_FOUND')
        }
        // Remove only the failed/aborted reply so all earlier completed teammates stay intact
        this.store.deleteMessage(target.id, failedMsg.id, { truncateAfter: false })
        resumeHistory = preceding
        userMessage = prevUser
        const userAtts = userMessage.attachments ?? []
        originalTaskContent = [
          userMessage.text,
          userAtts.length ? buildAttachmentContext(this.store, userAtts) : '',
        ].filter(Boolean).join('\n\n')
        initialSpeakers = [resumeSpeaker]
        queue = [{
          bot: resumeSpeaker,
          ...(failedMsg.replyToBotId && failedMsg.replyToBotName
            ? { replyTo: { id: failedMsg.replyToBotId, name: failedMsg.replyToBotName } }
            : {}),
          round: failedMsg.round ?? 1,
        }]
        if (target.kind === 'room' && roomMode === 'coordinator' && coordinatorBot && resumeSpeaker.id !== coordinatorBot.id) {
          pendingCoordinatorSynthesis = true
        }
        options.onEvent?.({ type: 'run-start', runId, botId: target.id, userMessage })
        emitRunErrorOnThrow = true
      } else {
        const cleanExplicitSkills = [...new Set((options.explicitSkillIds ?? []).map(s => String(s).trim()).filter(Boolean))]
        userMessage = this.store.appendMessage(target.id, {
          role: 'user',
          text,
          attachments,
          ...(cleanExplicitSkills.length > 0 ? { explicitSkillIds: cleanExplicitSkills } : {}),
          ...(options.dmFrom ? {
            dmFromBotId: options.dmFrom.id,
            dmFromBotName: options.dmFrom.name,
            dmFromColor: options.dmFrom.color,
            ...(options.dmFrom.avatar ? { dmFromAvatar: options.dmFrom.avatar } : {}),
          } : {}),
          status: 'done',
        })
        options.onEvent?.({ type: 'run-start', runId, botId: target.id, userMessage })
        emitRunErrorOnThrow = true

        const hostToolNamesForRoute = new Set(this.listHostTools().map(t => t.name))
        const explicitUserMentions = target.kind === 'room'
          ? extractExplicitRoomMentions(text, allMembers)
          : []
        if (target.kind === 'room') {
          if (isDirectAssignment(text, explicitUserMentions, options.asyncDispatch)) {
            initialSpeakers = explicitUserMentions
          } else if (roomMode === 'coordinator' && !explicitUserMentions.length) {
            initialSpeakers = [allMembers[0]!]
          } else if (roomMode === 'relay' || explicitUserMentions.length) {
            initialSpeakers = await this.routeRoomSpeakers(
              target,
              allMembers,
              text,
              hostToolNamesForRoute,
              cfg,
              controller.signal,
            )
          } else {
            initialSpeakers = allMembers
          }
        } else {
          initialSpeakers = [target]
        }

        originalTaskContent = [
          text,
          attachments.length ? buildAttachmentContext(this.store, attachments) : '',
        ].filter(Boolean).join('\n\n')

        // Resolve the task from shared storage, including work owned by another host.
        if (target.kind === 'room' && explicitUserMentions.length === 1 && !options.asyncDispatch
          && text.trimStart().toLowerCase().startsWith('@' + explicitUserMentions[0]!.name.toLowerCase())) {
          const targetBot = explicitUserMentions[0]!
          const candidates = this.tasks.listTasks({
            conversationId: target.id, ownerId: targetBot.id, status: 'active', limit: 200,
          }).filter(t => t.mode === 'async')
          if (candidates.length) {
            const command = text.trimStart().slice(targetBot.name.length + 1).replace(/^[\s,，:：]+/, '').trim()
            const requested = command.match(/^#?(task-[\w-]+)(?:\s+|$)/i)
            const selected = requested ? candidates.find(t => t.id === requested[1])
              : candidates.length === 1 ? candidates[0] : undefined
            const stripped = command.slice(requested?.[0].length ?? 0).trim()
            const intent = stripped.replace(/[.。!！?？]+$/, '')
            let replyText: string
            if (!selected) {
              replyText = [
                '请指定任务后再操作，例如 `@' + targetBot.name + ' ' + candidates[0]!.id + ' 暂停`。本次未更改任何任务。',
                ...candidates.map(t => `- ${t.id} · ${clip(t.objective, 68)}`),
              ].join('\n')
            } else if (/^(?:停止|取消|别做了|stop|cancel)(?:吧|任务|当前任务)?$/i.test(intent)) {
              this.cancelAsyncTask(selected.id)
              replyText = `**[已停止后台任务 · ${selected.id}]** 已取消任务并中止等待它的下游任务。`
            } else if (/^(?:先停|停一下|暂停|pause)(?:吧|呀|一下|任务|当前任务)?$/i.test(intent)) {
              if (selected.status !== 'paused') this.setTaskPaused(selected.id, true)
              replyText = `**[已暂停 · ${selected.id}]** 下游继续等待。发送 \`@${targetBot.name} ${selected.id} 恢复\` 可从现有工作区继续。`
            } else if (/^(?:恢复|继续|resume)(?:执行|任务)?$/i.test(intent) && selected.status === 'paused') {
              this.setTaskPaused(selected.id, false)
              replyText = `**[已恢复 · ${selected.id}]** 将先检查已有成果，再继续执行。`
            } else if (!intent || (/进展|进度|做到哪|到哪一步|状态如何|干得怎么样|做完了吗|how.*going|progress|status/i.test(intent)
              && !/改成|改为|顺便|加上|补充|新增|修改|换成|修复|support|change|add|fix/i.test(intent))) {
              const live = this.getTaskLiveProgress(selected.id)
              const info = live ? `已耗时 ${Math.round(live.elapsedMs / 1000)} 秒，工具调用 ${live.stepCount} 次。${live.previewText ?? ''}`
                : selected.status === 'paused' ? '已暂停' : selected.status === 'waiting' ? '等待前置任务' : '正在后台执行'
              replyText = `**[实时进度 · ${selected.id}]** ${info}`
            } else {
              const steered = this.steerAsyncTask(selected.id, originalTaskContent)
              replyText = steered.delivered === 'live'
                ? `**[已收到中途补充指令 · ${selected.id}]** 已实时注入当前执行会话，将在下一步前按新要求调整推进。`
                : `**[已收到补充指令 · ${selected.id}]** 已加入补充队列，将在任务执行或恢复时处理。`
            }
            const ack = this.store.appendMessage(target.id, {
              role: 'bot',
              senderId: targetBot.id,
              senderName: targetBot.name,
              senderColor: targetBot.avatarColor,
              ...(targetBot.avatarPreset ? { senderAvatar: targetBot.avatarPreset } : {}),
              text: replyText,
              modeUsed: targetBot.mode,
              status: 'done',
            })
            emitRunErrorOnThrow = false
            options.onEvent?.({ type: 'bot-done', runId, botId: targetBot.id, message: ack })
            options.onEvent?.({ type: 'run-done', runId, replies: [ack] })
            return { runId, target, userMessage, replies: [ack] }
          }
        }

        // 2. Direct room async dispatch ("后台派活"): dispatch targeted specialist(s) in background
        //    and return immediately so the user can monitor live progress, steer, or chat freely.
        if (target.kind === 'room' && options.asyncDispatch === true) {
          const dispatched: CollabTaskRecord[] = []
          for (const sp of initialSpeakers) {
            const shouldWakeCoord = Boolean(coordinatorBot && coordinatorBot.id !== sp.id)
            const t = this.dispatchAsyncTask({
              ownerIdOrName: sp.id,
              chainId: runId,
              objective: originalTaskContent,
              requesterId: 'user',
              requesterName: '用户',
              conversationId: target.id,
              conversationName: target.name,
              ...(shouldWakeCoord ? { notifyBotId: coordinatorBot!.id, notifyBotName: coordinatorBot!.name } : {}),
              postResultToConversation: true,
            })
            dispatched.push(t)
          }
          const ackBot = dispatched[0] ? initialSpeakers[0]! : target
          const summaryLines = dispatched.map(t =>
            `- **@${t.ownerName}**（任务 \`${t.id}\`，无进展超时阈值 ${t.timeoutSec ?? 180}s${t.notifyBotName ? `，完成后自动唤醒 @${t.notifyBotName}` : ''}）`,
          )
          const ack = this.store.appendMessage(target.id, {
            role: 'bot',
            senderId: ackBot.id,
            senderName: ackBot.name,
            senderColor: ackBot.avatarColor,
            ...(ackBot.avatarPreset ? { senderAvatar: ackBot.avatarPreset } : {}),
            text: `**[已后台派发 · 不阻塞群聊]**\n${summaryLines.join('\n')}\n\n干活期间可随时查看实时进度，或直接 \`@${ackBot.name} ...\` 中途插话补充要求。`,
            modeUsed: ackBot.mode,
            status: 'done',
          })
          emitRunErrorOnThrow = false
          options.onEvent?.({ type: 'bot-done', runId, botId: ackBot.id, message: ack })
          options.onEvent?.({ type: 'run-done', runId, replies: [ack] })
          return { runId, target, userMessage, replies: [ack] }
        }

        queue = initialSpeakers.map(bot => ({ bot, round: 1 }))
      }

      const hostToolNames = new Set(this.listHostTools().map(t => t.name))
      const collabContext: CollaborationContext = target.kind === 'room'
        ? {
            chainId: runId,
            room: target,
            conversationId: target.id,
            conversationName: target.name,
            peers: allMembers,
            dmBudget: { remaining: MAX_DM_CALLS_PER_RUN },
          }
        : {
            conversationId: target.id,
            conversationName: target.name,
            peers: this.store.listBots().filter(b => b.kind === 'bot' && b.id !== target.id),
            dmBudget: { remaining: MAX_DM_CALLS_PER_RUN },
          }

      let turnsExecuted = 0
      let consecutivePasses = 0

      while (queue.length > 0 && turnsExecuted < maxTurns) {
        if (controller.signal.aborted) {
          throw new CeteError('Run cancelled.', 'CETE_ABORTED')
        }
        const item = queue.shift()!
        const speaker = item.bot
        turnsExecuted += 1

        if (target.kind === 'room') {
          options.onEvent?.({
            type: 'queue-update',
            runId,
            currentBotId: speaker.id,
            queuedBotIds: queue.map(q => q.bot.id),
            turnIndex: turnsExecuted,
            maxTurns,
          })
        }

        const turnStartedAt = Date.now()
        let firstReasoningAt = 0
        let firstTextAt = 0
        let partialText = ''
        let partialReasoning = ''
        const partialSteps: ToolStep[] = []
        let publicTask: CollabTaskRecord | undefined
        let modelUsedForErr = ''
        const speakerTimeoutSec = speaker.timeoutSec ?? turnTimeoutSec
        const turnWatchdog = combineSignalsWithWatchdog(
          controller.signal,
          speakerTimeoutSec * 1000,
          Math.max(speakerTimeoutSec * 1000 * 3, 1_800_000),
        )
        const turnController = turnWatchdog.controller
        const cleanupTurn = turnWatchdog.cleanup

        try {
          collabContext.parentTaskId = undefined
          if (item.objective && item.replyTo) {
            publicTask = this.tasks.createTask({
              conversationId: target.id, conversationName: target.name, mode: 'public',
              ownerId: speaker.id, ownerName: speaker.name, objective: item.objective,
              requesterId: item.replyTo.id, requesterName: item.replyTo.name,
            })
            this.tasks.markRunning(publicTask.id)
            collabContext.parentTaskId = publicTask.id
          }
          const route = await this.resolveRoute(speaker, cfg)
          const modelLabel = route.source === 'custom' ? `custom/${route.model}` : `${route.provider}/${route.model}`
          modelUsedForErr = modelLabel

          options.onEvent?.({
            type: 'bot-start',
            runId,
            botId: speaker.id,
            botName: speaker.name,
            botColor: speaker.avatarColor,
            ...(speaker.avatarPreset ? { botAvatar: speaker.avatarPreset } : {}),
            mode: speaker.mode,
            modelUsed: modelLabel,
            ...(item.replyTo ? { replyToBotName: item.replyTo.name } : {}),
            ...(target.kind === 'room' ? { turnIndex: turnsExecuted, maxTurns } : {}),
          })

          const turnsRemaining = maxTurns - turnsExecuted + 1
          collabContext.allowHandoff = target.kind === 'room' && !speaker.deniedTools?.includes('cete_handoff') && (
            (roomMode === 'relay' && turnsRemaining > 1) ||
            (roomMode === 'coordinator' && speaker.id === coordinatorBot?.id && !item.isSynthesis && turnsRemaining >= 3)
          )
          collabContext.handoffTargets = []
          collabContext.assignments = new Map()
          const stack = options.dmCallStack ? [...options.dmCallStack] : [speaker.id]
          if (!stack.includes(speaker.id)) stack.push(speaker.id)
          const canUseDmTool = route.source === 'dsh'
            && stack.length < MAX_DM_DEPTH
            && collabContext.dmBudget.remaining > 0
            && !(speaker.deniedTools ?? []).includes('cete_dm')
            && collabContext.peers.some(p => p.kind === 'bot' && p.id !== speaker.id && !stack.includes(p.id))
          const roomHint = target.kind === 'room'
            ? buildRoomContextHint(
                speaker,
                target,
                allMembers,
                roomMode,
                turnsRemaining,
                item.isSynthesis === true,
                hostToolNames,
                canUseDmTool,
              )
            : buildDmRosterHint(speaker, collabContext.peers, hostToolNames, canUseDmTool)
          const basePrompt = speaker.canManageBots && (!speaker.systemPrompt.trim() || speaker.systemPrompt.trim() === LEGACY_BUTLER_PROMPT)
            ? BUTLER_SYSTEM_PROMPT
            : speaker.systemPrompt
          // Apply naming guidance to existing Butler records as well as newly seeded ones.
          const creationGuidance = speaker.canManageBots ? `\n\n${BUTLER_CREATION_GUIDANCE}` : ''
          const builtContext = buildTurnContext({
            speaker,
            room: target.kind === 'room' ? target : undefined,
            baseSystemPrompt: `${basePrompt}${creationGuidance}`,
            userText: originalTaskContent || userMessage.text,
            explicitSkillIds: userMessage.explicitSkillIds ?? options.explicitSkillIds,
            allSkills: this.store.listSkills(),
            memoryService: this.memory,
            roomContextHint: roomHint || undefined,
          })
          const effectiveSystem = builtContext.systemPrompt.trim()
          const turnContent = item.objective
            ? originalTaskContent + '\n\nTeammate assignment: ' + item.objective : originalTaskContent

          const callbacks: TurnStreamCallbacks = {
            onReasoningDelta: (delta) => {
              turnWatchdog.touch()
              if (!firstReasoningAt) firstReasoningAt = Date.now()
              partialReasoning += delta
              options.onEvent?.({ type: 'reasoning-delta', runId, botId: speaker.id, delta })
            },
            onTextDelta: (delta) => {
              turnWatchdog.touch()
              if (!firstTextAt) firstTextAt = Date.now()
              partialText += delta
              options.onEvent?.({ type: 'text-delta', runId, botId: speaker.id, delta })
            },
            onToolCall: (step) => {
              turnWatchdog.touch()
              partialSteps.push({ ...step })
              options.onEvent?.({ type: 'tool-call', runId, botId: speaker.id, step })
            },
            onToolResult: (step) => {
              turnWatchdog.touch()
              const idx = partialSteps.findIndex(s => s.callId === step.callId)
              if (idx >= 0) partialSteps[idx] = { ...step }
              else partialSteps.push({ ...step })
              options.onEvent?.({ type: 'tool-result', runId, botId: speaker.id, step })
            },
          }

          let output: TurnOutput
          // Auto-compact older history when unsummarized overflow grows beyond the active window
          const activeWindow = speaker.mode === 'agent' ? Math.min(cfg.maxHistoryMessages, 16) : cfg.maxHistoryMessages
          let compaction = resumeHistory ? null : this.store.getCompaction(target.id)
          const totalCount = this.store.getMessageCount(target.id)
          if (!resumeHistory && totalCount > activeWindow + 6) {
            const compacted = await this.compactHistory(target.id, {
              keepRecent: Math.max(8, Math.min(activeWindow - 4, 14)),
              signal: turnController.signal,
            }).catch(() => null)
            if (compacted) compaction = compacted.compaction
          }

          const entries = this.buildConversationEntries(
            target.id, activeWindow, speaker, target.kind === 'room', userMessage.id, compaction,
            resumeHistory ? [...resumeHistory, ...replies] : undefined,
          )
          if (speaker.mode === 'agent' && route.source === 'dsh') {
            const promptWithHistory = this.buildAgentPrompt(
              entries,
              speaker,
              target.kind === 'room',
              turnContent,
              item.replyTo?.name,
              compaction,
            )
            const turnImages = (resumeHistory ? userMessage.attachments ?? [] : attachments).filter(a => a.isImage)
            output = await this.runDshAgentTurn(
              speaker,
              route,
              effectiveSystem,
              promptWithHistory,
              turnController.signal,
              callbacks,
              stack,
              collabContext,
              options.parentSessionId,
              options.delegationDepth,
              turnImages.length > 0 ? turnImages : undefined,
            )
          } else {
            const history = this.buildChatHistory(
              entries,
              speaker,
              target.kind === 'room',
              turnContent,
              item.replyTo?.name,
              compaction,
            )
            if (route.source === 'custom') {
              output = await this.runCustomOpenAiTurn(route, effectiveSystem, history, turnController.signal, callbacks)
            } else {
              output = await this.runDshChatTurn(
                route,
                effectiveSystem,
                history,
                turnController.signal,
                callbacks,
                canUseDmTool || collabContext.allowHandoff
                  ? {
                      senderBot: speaker,
                      collabContext,
                      cfg,
                      dmCallStack: stack,
                      parentSessionId: options.parentSessionId,
                      delegationDepth: options.delegationDepth,
                    }
                  : undefined,
              )
            }
          }

          // In roundtable mode, a member can reply `[PASS]` to yield without cluttering the thread.
          if (target.kind === 'room' && roomMode === 'roundtable' && ROUNDTABLE_PASS_RE.test(output.text.trim())) {
            consecutivePasses += 1
            options.onEvent?.({
              type: 'bot-pass',
              runId,
              botId: speaker.id,
              botName: speaker.name,
              round: item.round,
            })
            if (consecutivePasses >= initialSpeakers.length) break
            if (queue.length === 0 && turnsExecuted < maxTurns) {
              for (const m of initialSpeakers) {
                if (turnsExecuted + queue.length >= maxTurns) break
                queue.push({ bot: m, round: item.round + 1 })
              }
              if (queue.length > 0) {
                options.onEvent?.({
                  type: 'queue-update',
                  runId,
                  currentBotId: speaker.id,
                  queuedBotIds: queue.map(q => q.bot.id),
                  turnIndex: turnsExecuted,
                  maxTurns,
                })
              }
            }
            continue
          }
          consecutivePasses = 0

          const slots = Math.max(0, maxTurns - turnsExecuted - queue.length - (roomMode === 'coordinator' ? 1 : 0))
          const explicitHandoffTargets = (collabContext.handoffTargets ?? [])
            .filter(bot => !queue.some(q => q.bot.id === bot.id)).slice(0, slots)
          const publicMentionNames = explicitHandoffTargets.map(m => m.name)

          // Merge dynamically invoked Agent skills (via cete_skill_read) into ContextTrace
          if (output.invokedSkillIds && output.invokedSkillIds.length > 0) {
            builtContext.trace.invokedSkillIds = [...output.invokedSkillIds]
            const allSkillMap = new Map(this.store.listSkills().map(s => [s.id, s]))
            for (const sid of output.invokedSkillIds) {
              if (!builtContext.trace.loadedSkills.some(ls => ls.id === sid)) {
                const sk = allSkillMap.get(sid)
                if (sk) {
                  builtContext.trace.loadedSkills.push({
                    id: sk.id,
                    name: sk.name,
                    mode: 'manual',
                    reason: 'invoked',
                  })
                }
              }
            }
          }

          const saved = this.store.appendMessage(target.id, {
            role: 'bot',
            senderId: speaker.id,
            senderName: speaker.name,
            senderColor: speaker.avatarColor,
            ...(speaker.avatarPreset ? { senderAvatar: speaker.avatarPreset } : {}),
            ...(item.replyTo ? { replyToBotId: item.replyTo.id, replyToBotName: item.replyTo.name } : {}),
            ...(publicMentionNames.length > 0 ? { mentionedBotNames: publicMentionNames } : {}),
            ...(target.kind === 'room' ? { round: item.round } : {}),
            text: output.text,
            ...(output.reasoning ? { reasoning: output.reasoning } : {}),
            ...(output.steps ? { steps: output.steps } : {}),
            ...(firstReasoningAt ? { thinkingMs: (firstTextAt || Date.now()) - firstReasoningAt } : {}),
            durationMs: Date.now() - turnStartedAt,
            modelUsed: output.modelUsed,
            modeUsed: speaker.mode,
            ...(output.usage ? { usage: output.usage } : {}),
            ...(builtContext.trace.loadedMemories.length > 0 || builtContext.trace.loadedSkills.length > 0
              ? { contextTrace: builtContext.trace }
              : {}),
            status: 'done',
          })
          replies.push(saved)
          if (publicTask) this.tasks.markCompleted(publicTask.id, saved.text)
          options.onEvent?.({ type: 'bot-done', runId, botId: speaker.id, message: saved })

          // Queue follow-up speakers in coordinator / relay / roundtable modes
          if (target.kind === 'room' && turnsExecuted < maxTurns) {
            let queueChanged = false
            if (explicitHandoffTargets.length) {
              for (const bot of explicitHandoffTargets) {
                queue.push({ bot, replyTo: { id: speaker.id, name: speaker.name }, round: item.round + 1,
                  objective: collabContext.assignments?.get(bot.id) })
              }
              queueChanged = true
              if (roomMode === 'coordinator') pendingCoordinatorSynthesis = true
            } else if (coordinatorBot && speaker.id !== coordinatorBot.id && !queue.length && pendingCoordinatorSynthesis) {
              queue.push({ bot: coordinatorBot, replyTo: { id: speaker.id, name: speaker.name }, round: item.round + 1, isSynthesis: true })
              pendingCoordinatorSynthesis = false
              queueChanged = true
            } else if (roomMode === 'roundtable' && queue.length === 0) {
              for (const m of initialSpeakers) {
                if (turnsExecuted + queue.length >= maxTurns) break
                queue.push({ bot: m, round: item.round + 1 })
                queueChanged = true
              }
            }
            if (queueChanged) {
              options.onEvent?.({
                type: 'queue-update',
                runId,
                currentBotId: speaker.id,
                queuedBotIds: queue.map(q => q.bot.id),
                turnIndex: turnsExecuted,
                maxTurns,
              })
            }
          }
        } catch (err) {
          const timedOut = turnWatchdog.timedOut() || (turnController.signal.aborted && !controller.signal.aborted)
          const userAborted = controller.signal.aborted
          const aborted = timedOut || userAborted || isAbortError(err)
          const abortedReason: 'timeout' | 'user' | undefined = timedOut ? 'timeout' : (aborted ? 'user' : undefined)
          const msg = timedOut
            ? `单轮无进展超时（连续 ${speakerTimeoutSec} 秒无新进展或达安全上限），可在群组/角色设置中调高超时阈值。`
            : errorMessage(err)
          if (publicTask) {
            if (userAborted) this.tasks.markCancelled(publicTask.id, '任务已由用户取消')
            else this.tasks.markFailed(publicTask.id, msg, timedOut ? 'timeout' : 'error')
          }
          const savedErr = this.store.appendMessage(target.id, {
            role: 'bot',
            senderId: speaker.id,
            senderName: speaker.name,
            senderColor: speaker.avatarColor,
            ...(speaker.avatarPreset ? { senderAvatar: speaker.avatarPreset } : {}),
            ...(item.replyTo ? { replyToBotId: item.replyTo.id, replyToBotName: item.replyTo.name } : {}),
            ...(target.kind === 'room' ? { round: item.round } : {}),
            text: partialText.trim(),
            ...(partialReasoning.trim() ? { reasoning: partialReasoning.trim() } : {}),
            ...(partialSteps.length > 0 ? { steps: partialSteps } : {}),
            ...(firstReasoningAt ? { thinkingMs: (firstTextAt || Date.now()) - firstReasoningAt } : {}),
            durationMs: Date.now() - turnStartedAt,
            ...(modelUsedForErr ? { modelUsed: modelUsedForErr } : {}),
            modeUsed: speaker.mode,
            status: aborted ? 'aborted' : 'error',
            ...(abortedReason ? { abortedReason } : {}),
            error: msg,
          })
          replies.push(savedErr)
          options.onEvent?.({ type: 'bot-error', runId, botId: speaker.id, error: msg, message: savedErr })
          if (target.kind === 'bot' || aborted) {
            throw timedOut ? new CeteError(msg, 'CETE_ABORTED') : err
          }
          // In coordinator mode, if the last delegated specialist errored, let Coordinator synthesize the partial outcome
          if (
            target.kind === 'room'
            && roomMode === 'coordinator'
            && coordinatorBot
            && speaker.id !== coordinatorBot.id
            && queue.length === 0
            && pendingCoordinatorSynthesis
            && turnsExecuted < maxTurns
          ) {
            queue.push({
              bot: coordinatorBot,
              replyTo: { id: speaker.id, name: speaker.name },
              round: item.round + 1,
              isSynthesis: true,
            })
            pendingCoordinatorSynthesis = false
            options.onEvent?.({
              type: 'queue-update',
              runId,
              currentBotId: speaker.id,
              queuedBotIds: queue.map(q => q.bot.id),
              turnIndex: turnsExecuted,
              maxTurns,
            })
          }
        } finally {
          cleanupTurn()
        }
      }

      emitRunErrorOnThrow = false
      options.onEvent?.({ type: 'run-done', runId, replies })
      // Fire-and-forget async memory extraction (aggregated once per run, never blocks reply delivery).
      // Skip if an Agent speaker already invoked a cete_memory_* write tool during this run to avoid duplicate suggestions.
      const agentHandledMemory = replies.some(r =>
        r.steps?.some(st =>
          st.status === 'done'
          && (st.name === 'cete_memory_save' || st.name === 'cete_memory_update' || st.name === 'cete_memory_forget'),
        ),
      )
      if (!options.dmFrom && !agentHandledMemory && replies.some(r => r.status === 'done')) {
        void this.extractMemoriesForRun(target, userMessage, replies)
      }
      return { runId, target, userMessage, replies }
    } catch (err) {
      if (emitRunErrorOnThrow) {
        const msg = errorMessage(err)
        try {
          options.onEvent?.({ type: 'run-error', runId, error: msg })
        } catch {}
      }
      throw err
    } finally {
      cleanup()
      const afterDispatch = this.activeRuns.get(runId)?.afterDispatch
      this.activeRuns.delete(runId)
      if (!this.disposed) afterDispatch?.()
    }
  }

  /**
   * Launch an asynchronous Bot/Room turn tracked by DSH's native `ctx.jobs` registry
   * so completion automatically wakes/notifies the owning agent session.
   * Returns `null` if `ctx.jobs` or a job controller (`tool-jobs`) is unavailable.
   */
  tryStartBackgroundJob(
    options: AskOptions & { owner?: SessionId; callId?: string; rootCallId?: string },
  ): { jobId: JobId; target: BotRecord } | null {
    const jobs = this.ctx.get('jobs') as JobRegistry | undefined
    if (!jobs || typeof jobs.start !== 'function') return null

    const target = this.store.requireBot(options.botIdOrName)
    const label = `${target.name}: ${String(options.text || '').replace(/\s+/g, ' ').slice(0, 60)}`

    try {
      const jobId = jobs.start({
        kind: 'cete' as never,
        label,
        ...(options.owner ? { owner: options.owner } : {}),
        run: (jobHandle) => {
          const ctrl = new AbortController()
          let activeRunId = ''
          const done = (async () => {
            try {
              jobHandle.updateProgress(`Waiting for ${target.name}…`)
              const result = await this.ask({
                ...options,
                signal: ctrl.signal,
                onEvent: (ev) => {
                  if (ev.type === 'run-start') activeRunId = ev.runId
                  if (ev.type === 'bot-start') {
                    jobHandle.updateProgress(`${ev.botName} (${ev.mode}) thinking…`)
                  } else if (ev.type === 'bot-done') {
                    const header = target.kind === 'room' ? `[${ev.message.senderName}] ` : ''
                    jobHandle.append(`${header}${ev.message.text}\n`, { channel: 'stdout' })
                  } else if (ev.type === 'bot-error') {
                    jobHandle.append(`[error] ${ev.error}\n`, { channel: 'stderr' })
                  }
                },
              })
              const doneReplies = result.replies.filter(r => r.status === 'done')
              if (result.replies.length > 0 && doneReplies.length === 0) {
                const detail = result.replies.map(r => r.error).filter(Boolean).join('; ') || 'All speakers failed.'
                return { status: 'failed' as const, detail }
              }
              const summaryText = doneReplies
                .map(r => (target.kind === 'room' ? `[${r.senderName}]: ${r.text}` : r.text))
                .join('\n\n')
              return {
                status: 'completed' as const,
                result: summaryText || '(no reply)',
              }
            } catch (err) {
              if (ctrl.signal.aborted || isAbortError(err)) {
                return { status: 'killed' as const, detail: errorMessage(err) }
              }
              return { status: 'failed' as const, detail: errorMessage(err) }
            }
          })()

          return {
            cancel: (reason?: string) => {
              ctrl.abort(new CeteError(reason || 'Job cancelled.', 'CETE_ABORTED'))
              if (activeRunId) this.cancelRun(activeRunId)
            },
            done,
          }
        },
      })
      return { jobId, target }
    } catch (err) {
      // If no job controller is attached (JOB_CONTROLLER_UNAVAILABLE), let caller fall back cleanly
      if (err && typeof err === 'object' && (err as { code?: string }).code === 'JOB_CONTROLLER_UNAVAILABLE') {
        return null
      }
      throw err
    }
  }
}
