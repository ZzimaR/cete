import manifest from '../../package.json'
import { customModelEndpoint, customModelEnvironmentKey } from './custom-model.ts'
import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import type { AgentHandle } from '@deepseek-ai/dsh-agent'
import type { JobRegistry, JobId } from '@deepseek-ai/dsh-jobs'
import {
  createAssistantMessage,
  createUserMessage,
  ReasoningEffortId,
  type ContentBlock,
  type LlmRuntime,
  type RequestMessage,
} from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type {
  CeteStatusSnapshot,
  CeteStreamEvent,
  AvailableModelInfo,
  BotRecord,
  CompactionSummary,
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

function clip(text: string, max: number): string {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max)}…` : flat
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

interface RoomExecutionContext {
  room: BotRecord
  allMembers: BotRecord[]
  dmBudget: { remaining: number }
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
const AGENT_DENIED_TOOLS = ['cete_ask', 'cete_ask_team', 'cete_bot_manage', 'ask_user_question'] as const
const MAX_DM_DEPTH = 2
const MAX_DM_CALLS_PER_RUN = 4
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

/**
 * Extract only explicitly `@Name`-mentioned members in order of first appearance.
 * Unlike `resolveRoomMentionedMembers`, returns `[]` when no member is explicitly mentioned,
 * and optionally excludes a bot (e.g. the speaker itself) to prevent self-pings.
 */
export function extractExplicitRoomMentions(
  text: string,
  members: BotRecord[],
  excludeBotId?: string,
): BotRecord[] {
  if (!text || members.length === 0) return []
  const candidates = excludeBotId ? members.filter(m => m.id !== excludeBotId) : members
  if (candidates.length === 0) return []
  // Match longest name first so `@Architect Pro` is not shadowed by `@Architect`
  const sorted = [...candidates].sort((a, b) => b.name.length - a.name.length)
  const hits: Array<{ member: BotRecord; index: number }> = []
  const seen = new Set<string>()
  const occupied: Array<[number, number]> = []

  for (const member of sorted) {
    const escaped = member.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(`@${escaped}(?=$|[\\s,，。.:：;；!?！？)）\\]])`, 'giu')
    let match: RegExpExecArray | null
    while ((match = re.exec(text)) !== null) {
      const start = match.index
      const end = start + match[0].length
      if (occupied.some(([s, e]) => start < e && end > s)) continue
      occupied.push([start, end])
      if (!seen.has(member.id)) {
        seen.add(member.id)
        hits.push({ member, index: start })
      }
      break
    }
  }
  hits.sort((a, b) => a.index - b.index)
  return hits.map(h => h.member)
}

/**
 * Extract `@Name` mentions from a room prompt and match them against member bots.
 * Falls back to all members when no member is explicitly mentioned.
 */
export function resolveRoomMentionedMembers(text: string, members: BotRecord[]): BotRecord[] {
  if (!text || members.length === 0) return members
  const mentioned = extractExplicitRoomMentions(text, members)
  return mentioned.length > 0 ? mentioned : members
}

function buildRoomContextHint(
  speaker: BotRecord,
  room: BotRecord,
  allMembers: BotRecord[],
  roomMode: RoomMode,
  turnsRemaining: number,
  isCoordinatorSynthesis = false,
): string {
  const coordinator = allMembers[0]
  const rosterLines = allMembers.map((m, idx) => {
    const roleTag = m.mode === 'agent' ? 'Agent' : 'Chat'
    const coordTag = roomMode === 'coordinator' && idx === 0 ? ', Coordinator' : ''
    const selfTag = m.id === speaker.id ? ', you' : ''
    const desc = m.description ? `: ${m.description}` : ''
    return `- ${m.name} (${roleTag}${coordTag}${selfTag})${desc}`
  }).join('\n')

  let modeRule: string
  if (roomMode === 'coordinator') {
    const isCoord = coordinator && speaker.id === coordinator.id
    if (isCoord && isCoordinatorSynthesis) {
      modeRule = 'The delegated stage is over. Synthesize the available findings concisely without @mentioning teammates. Account for failed or omitted work, preserve source links, and distinguish evidence from estimates or suggestions.'
    } else if (isCoord) {
      modeRule = turnsRemaining < 3
        ? 'There is no room for both a specialist reply and your synthesis. Answer directly without mentioning teammates.'
        : `You are the Coordinator (Chief of Staff) for this team. Analyze the user's request and delegate sub-tasks by explicitly mentioning at most ${turnsRemaining - 2} specialists with @Name, in the order they should contribute. Each specialist gets one public reply before you synthesize. If the user asks for discussion, ask later specialists to critique earlier findings in their reply. Do not promise a second public round in this mode. If you can settle the request directly without delegation, answer concisely without @mentioning anyone.`
    } else {
      modeRule = `You are a specialist consulted by Coordinator "${coordinator?.name ?? 'Coordinator'}". Complete your assigned part concisely without speaking for others. When asked to debate or review, respond directly to any earlier specialist claims visible in the thread, and cite sources for claims you verified. Do not @mention other teammates unless strictly necessary; the Coordinator will synthesize the final answer.`
    }
  } else if (roomMode === 'relay') {
    modeRule = turnsRemaining <= 1
      ? 'This is the final turn of the current discussion. Wrap up concisely from your own perspective without @mentioning other teammates.'
      : 'Respond concisely from your own perspective without speaking on behalf of others. To hand off a follow-up, ask for a review, or bring a specific teammate into the conversation, mention them explicitly with @Name (e.g. @Orca). Only @mention a teammate when you genuinely need their input; if the question is settled, conclude cleanly without @mentioning anyone.'
  } else if (roomMode === 'roundtable') {
    modeRule = turnsRemaining <= 1
      ? 'This is the final turn of the roundtable. Give your concise concluding take.'
      : 'This is a multi-round team discussion. Build on, critique, or synthesize previous teammates\' points concisely. If you agree and have nothing substantive to add, reply with exactly [PASS].'
  } else {
    modeRule = 'Respond concisely from your own perspective without speaking on behalf of other members.'
  }

  return `\n\n[Room Context]\nYou are "${speaker.name}" in team room "${room.name}".\nTeam members:\n${rosterLines}\n\nCollaboration rules: ${modeRule}`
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

function combineSignals(parent: AbortSignal | undefined, timeoutMs: number): { controller: AbortController; cleanup: () => void } {
  const controller = new AbortController()
  const onParentAbort = (): void => {
    controller.abort(parent?.reason ?? new CeteError('Operation cancelled.', 'CETE_ABORTED'))
  }
  if (parent) {
    if (parent.aborted) {
      onParentAbort()
    } else {
      parent.addEventListener('abort', onParentAbort, { once: true })
    }
  }
  const timer = setTimeout(() => {
    controller.abort(new CeteError(`Bot turn timed out after ${Math.round(timeoutMs / 1000)}s.`, 'CETE_ABORTED'))
  }, timeoutMs)

  return {
    controller,
    cleanup: () => {
      clearTimeout(timer)
      if (parent) parent.removeEventListener('abort', onParentAbort)
    },
  }
}

export class CeteRuntime {
  private readonly activeRuns = new Map<string, ActiveRun>()
  private readonly busyAgentIds = new Set<string>()
  private readonly admittedImageRefs = new Map<string, DshImageRef>()
  private readonly extractingCounts = new Map<string, number>()
  private disposed = false
  readonly schedules = new CeteSchedules(this)
  readonly memory: CeteMemoryService

  constructor(
    private readonly ctx: Context,
    private readonly store: CeteStore,
    private readonly rawConfig?: RawCeteConfig,
  ) {
    this.memory = new CeteMemoryService(this.store.dataDir)
  }

  listHostTools(): Array<{ name: string; description: string }> {
    const tools = safeGetService<{ definitions?: () => readonly { name: string; description?: string }[] }>(this.ctx, 'tools')
    return (tools?.definitions?.() ?? [])
      .filter(tool => !tool.name.startsWith('cete_'))
      .map(tool => ({ name: tool.name, description: tool.description ?? '' }))
      .sort((a, b) => a.name.localeCompare(b.name))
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
    this.memory.dispose()
    for (const run of this.activeRuns.values()) {
      run.controller.abort(new CeteError('Plugin unloaded.', 'CETE_ABORTED'))
    }
    this.activeRuns.clear()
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

  private async runDshChatTurn(
    route: ResolvedRoute,
    systemPrompt: string,
    history: ChatHistoryItem[],
    signal: AbortSignal,
    callbacks?: TurnStreamCallbacks,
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

      for await (const chunk of llm.stream({
        provider: activeProvider,
        model: route.model,
        ...(route.reasoningEffort ? { reasoningEffort: ReasoningEffortId(route.reasoningEffort) } : {}),
        ...(systemPrompt ? { system: systemPrompt } : {}),
        messages: requestMessages,
        ...(route.temperature !== undefined ? { temperature: route.temperature } : {}),
        ...(route.maxTokens !== undefined ? { maxTokens: route.maxTokens } : {}),
        signal,
      })) {
        if (chunk.type === 'text-delta') {
          deliveredAny = true
          text += chunk.text
          callbacks?.onTextDelta?.(chunk.text)
        } else if (chunk.type === 'reasoning-delta') {
          deliveredAny = true
          reasoning += chunk.text
          callbacks?.onReasoningDelta?.(chunk.text)
        } else if (chunk.type === 'usage') {
          usage = {
            inputTokens: chunk.usage.inputTokens,
            outputTokens: chunk.usage.outputTokens,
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

      if (retryWithAccount) continue

      return {
        text: text.trim(),
        ...(reasoning.trim() ? { reasoning: reasoning.trim() } : {}),
        modelUsed: `${activeProvider}/${route.model}`,
        ...(usage ? { usage } : {}),
      }
    }

    throw lastError instanceof Error ? lastError : new CeteError('DSH LLM call failed.', 'CETE_RUN_FAILED')
  }

  private async runRoomDmTurn(
    senderBot: BotRecord,
    targetBot: BotRecord,
    dmText: string,
    roomContext: RoomExecutionContext,
    cfg: ResolvedCeteConfig,
    signal: AbortSignal,
    dmCallStack: string[],
    parentSessionId?: SessionId,
    delegationDepth?: number,
  ): Promise<{ text: string; reasoning?: string; steps?: ToolStep[] }> {
    const dmTimeoutSec = Math.min(Math.max(roomContext.room.timeoutSec ?? cfg.defaultTimeoutSec, 60), 300)
    const { controller, cleanup } = combineSignals(signal, dmTimeoutSec * 1000)
    try {
      const route = await this.resolveRoute(targetBot, cfg)
      const dmSystemHint = `\n\n[Private Room DM Context]\nYou are "${targetBot.name}" receiving a private direct message from room teammate "${senderBot.name}" inside project channel "${roomContext.room.name}".\nThis consultation is ephemeral and isolated from your standalone 1:1 conversation history. Reply concisely and directly to your teammate.`
      const built = buildTurnContext({
        speaker: targetBot,
        room: roomContext.room,
        baseSystemPrompt: targetBot.systemPrompt,
        userText: dmText,
        allSkills: this.store.listSkills(),
        memoryService: this.memory,
        roomContextHint: dmSystemHint,
      })
      const effectiveSystem = built.systemPrompt.trim()
      const dmPrompt = `[来自同事 ${senderBot.name} 在房间「${roomContext.room.name}」的私信]:\n${dmText}`

      let output: TurnOutput
      if (targetBot.mode === 'agent' && route.source === 'dsh') {
        output = await this.runDshAgentTurn(
          targetBot,
          route,
          effectiveSystem,
          dmPrompt,
          controller.signal,
          undefined,
          dmCallStack,
          roomContext,
          parentSessionId,
          delegationDepth,
        )
      } else if (route.source === 'custom') {
        output = await this.runCustomOpenAiTurn(
          route,
          effectiveSystem,
          [{ role: 'user', content: dmPrompt }],
          controller.signal,
        )
      } else {
        output = await this.runDshChatTurn(
          route,
          effectiveSystem,
          [{ role: 'user', content: dmPrompt }],
          controller.signal,
        )
      }
      return {
        text: output.text || '(empty reply)',
        ...(output.reasoning?.trim() ? { reasoning: output.reasoning.trim() } : {}),
        ...(output.steps && output.steps.length > 0 ? { steps: output.steps } : {}),
      }
    } finally {
      cleanup()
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
    roomContext?: RoomExecutionContext,
    parentSessionId?: SessionId,
    delegationDepth?: number,
    images?: PublicAttachment[],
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

    const workspace = this.resolveWorkingDirectory(bot, roomContext?.room)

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
          } | undefined
          if (tools && typeof tools.restrict === 'function') {
            const baseDenied = bot.canManageBots
              ? AGENT_DENIED_TOOLS.filter(name => name !== 'cete_bot_manage')
              : [...AGENT_DENIED_TOOLS]
            const deny = [...new Set([
              ...baseDenied,
              ...(bot.deniedTools ?? []),
            ])]
            try {
              tools.restrict({ deny })
            } catch {}
          }

          // Mount scoped native memory & on-demand skill reader tools on every Agent session
          if (tools && typeof tools.register === 'function') {
            registerAgentExperienceTools({
              tools: { register: tools.register.bind(tools) },
              bot,
              room: roomContext?.room,
              deniedTools: new Set(bot.deniedTools ?? []),
              memoryService: this.memory,
              memoryWritePolicy: cfg.memoryWritePolicy,
              allSkills: this.store.listSkills(),
              conversationId: roomContext?.room.id ?? bot.id,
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
                    ? '当前技能库为空，用户可在「鲸集设置 → 技能中心」安装模板或自定义技能。'
                    : skills.map(s => `- ${s.name} (id: ${s.id})${s.description ? `: ${s.description}` : ''}`).join('\n')
                  return { summary }
                },
              }))
            } catch {}
          }

          // Mount a room-scoped, non-mutating, depth- and budget-bounded `cete_dm` tool for room Agent teammates.
          let dmEnabled = false
          const peerBots = roomContext
            ? roomContext.allMembers.filter(b => b.kind === 'bot' && b.id !== bot.id && !dmCallStack.includes(b.id))
            : []
          if (
            roomContext
            && tools
            && typeof tools.register === 'function'
            && dmCallStack.length < MAX_DM_DEPTH
            && roomContext.dmBudget.remaining > 0
            && peerBots.length > 0
          ) {
            try {
              tools.register(defineTool({
                name: 'cete_dm',
                description: 'Send an ephemeral private direct message (DM) to another teammate Bot in the current team room and receive their reply without polluting standalone histories.',
                parameters: {
                  bot: { type: 'string', required: true, description: 'Target room teammate Bot name or ID (must be in the current room, cannot be yourself or a room).' },
                  message: { type: 'string', required: true, description: 'Private message or question to send to the room teammate.' },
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
                  const rawTarget = String(args.bot || '').trim()
                  if (!rawTarget) {
                    throw new CeteError('Target teammate bot is required.', 'CETE_INVALID_ARGS')
                  }
                  if (dmCallStack.length >= MAX_DM_DEPTH) {
                    throw new CeteError('DM recursion depth limit reached.', 'CETE_INVALID_ARGS')
                  }
                  if (roomContext.dmBudget.remaining <= 0) {
                    throw new CeteError('DM call budget exhausted for this room run.', 'CETE_INVALID_ARGS')
                  }

                  const lower = rawTarget.toLowerCase()
                  const inRoomTarget = roomContext.allMembers.find(
                    m => m.id === rawTarget || m.name === rawTarget || m.name.toLowerCase() === lower,
                  )
                  if (!inRoomTarget) {
                    if (rawTarget === roomContext.room.id || lower === roomContext.room.name.toLowerCase()) {
                      throw new CeteError(
                        `Cannot DM "${roomContext.room.name}" because it is a room. Mention teammates in the room or DM a room member.`,
                        'CETE_INVALID_ARGS',
                      )
                    }
                    throw new CeteError(
                      `Cannot DM "${rawTarget}": only teammate bots in room "${roomContext.room.name}" can be DMed.`,
                      'CETE_INVALID_ARGS',
                    )
                  }
                  if (inRoomTarget.id === bot.id) {
                    throw new CeteError('Cannot send a DM to yourself.', 'CETE_INVALID_ARGS')
                  }
                  if (dmCallStack.includes(inRoomTarget.id)) {
                    throw new CeteError(`DM cycle detected: "${inRoomTarget.name}" is already waiting in the current DM chain.`, 'CETE_INVALID_ARGS')
                  }

                  const dmText = String(args.message || '').trim()
                  if (!dmText) {
                    throw new CeteError('DM message cannot be empty.', 'CETE_INVALID_ARGS')
                  }
                  if (dmText.length > MAX_DM_MESSAGE_CHARS) {
                    throw new CeteError(`DM message exceeds ${MAX_DM_MESSAGE_CHARS} character limit.`, 'CETE_INVALID_ARGS')
                  }

                  roomContext.dmBudget.remaining -= 1
                  const dmOut = await this.runRoomDmTurn(
                    bot,
                    inRoomTarget,
                    dmText,
                    roomContext,
                    cfg,
                    exec.signal ?? signal,
                    [...dmCallStack, inRoomTarget.id],
                    sessionId,
                    (nextDepth ?? 0) + 1,
                  )
                  dmMetaQueue.push({
                    targetId: inRoomTarget.id,
                    targetName: inRoomTarget.name,
                    ...(dmOut.reasoning ? { reasoning: dmOut.reasoning } : {}),
                    ...(dmOut.steps && dmOut.steps.length > 0 ? { steps: dmOut.steps } : {}),
                  })
                  return { targetId: inRoomTarget.id, targetName: inRoomTarget.name, reply: dmOut.text }
                },
              }))
              dmEnabled = true
            } catch {}
          }

          const workspaceHint = buildWorkspaceHint(workspace.cwd, workspace.isRoomShared)
          const subagentHint = '\n\n[Subagent Delegation]\nWhen reading large codebases, performing batch edits, reviewing code, or running QA checks, you may use the host `subagent` tool (if available) to delegate parallel sub-tasks.'
          const dmHint = dmEnabled
            ? `\n\n[Private Room DM Tool]\nYou can privately consult or delegate to teammates in room "${roomContext!.room.name}" via the \`cete_dm\` tool without cluttering the room or mutating standalone histories (remaining room DM budget: ${roomContext!.dmBudget.remaining}). Available room teammates for DM: ${peerBots.map(p => `${p.name}${p.description ? ` (${p.description})` : ''}`).join('; ')}.`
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
        await agent.whenIdle()
      } finally {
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

        const explicitUserMentions = target.kind === 'room'
          ? extractExplicitRoomMentions(text, allMembers)
          : []
        initialSpeakers = target.kind === 'room'
          ? (roomMode === 'coordinator' && explicitUserMentions.length === 0
              ? [allMembers[0]!]
              : (explicitUserMentions.length > 0 ? explicitUserMentions : allMembers))
          : [target]

        originalTaskContent = [
          text,
          attachments.length ? buildAttachmentContext(this.store, attachments) : '',
        ].filter(Boolean).join('\n\n')

        queue = initialSpeakers.map(bot => ({ bot, round: 1 }))
      }

      const roomContext: RoomExecutionContext | undefined = target.kind === 'room'
        ? {
            room: target,
            allMembers,
            dmBudget: { remaining: MAX_DM_CALLS_PER_RUN },
          }
        : undefined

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
        let modelUsedForErr = ''
        const speakerTimeoutSec = speaker.timeoutSec ?? turnTimeoutSec
        const { controller: turnController, cleanup: cleanupTurn } = combineSignals(controller.signal, speakerTimeoutSec * 1000)

        try {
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
          const roomHint = target.kind === 'room'
            ? buildRoomContextHint(speaker, target, allMembers, roomMode, turnsRemaining, item.isSynthesis === true)
            : ''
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

          const callbacks: TurnStreamCallbacks = {
            onReasoningDelta: (delta) => {
              if (!firstReasoningAt) firstReasoningAt = Date.now()
              partialReasoning += delta
              options.onEvent?.({ type: 'reasoning-delta', runId, botId: speaker.id, delta })
            },
            onTextDelta: (delta) => {
              if (!firstTextAt) firstTextAt = Date.now()
              partialText += delta
              options.onEvent?.({ type: 'text-delta', runId, botId: speaker.id, delta })
            },
            onToolCall: (step) => {
              partialSteps.push({ ...step })
              options.onEvent?.({ type: 'tool-call', runId, botId: speaker.id, step })
            },
            onToolResult: (step) => {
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
              originalTaskContent,
              item.replyTo?.name,
              compaction,
            )
            const stack = options.dmCallStack ? [...options.dmCallStack] : [speaker.id]
            if (!stack.includes(speaker.id)) stack.push(speaker.id)
            const turnImages = (resumeHistory ? userMessage.attachments ?? [] : attachments).filter(a => a.isImage)
            output = await this.runDshAgentTurn(
              speaker,
              route,
              effectiveSystem,
              promptWithHistory,
              turnController.signal,
              callbacks,
              stack,
              roomContext,
              options.parentSessionId,
              options.delegationDepth,
              turnImages.length > 0 ? turnImages : undefined,
            )
          } else {
            const history = this.buildChatHistory(
              entries,
              speaker,
              target.kind === 'room',
              originalTaskContent,
              item.replyTo?.name,
              compaction,
            )
            if (route.source === 'custom') {
              output = await this.runCustomOpenAiTurn(route, effectiveSystem, history, turnController.signal, callbacks)
            } else {
              output = await this.runDshChatTurn(route, effectiveSystem, history, turnController.signal, callbacks)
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

          const mentionedMembers = target.kind === 'room'
            ? extractExplicitRoomMentions(output.text, allMembers, speaker.id)
            : []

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
            ...(mentionedMembers.length > 0 ? { mentionedBotNames: mentionedMembers.map(m => m.name) } : {}),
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
          options.onEvent?.({ type: 'bot-done', runId, botId: speaker.id, message: saved })

          // Queue follow-up speakers in coordinator / relay / roundtable modes
          if (target.kind === 'room' && turnsExecuted < maxTurns) {
            let queueChanged = false
            if (roomMode === 'coordinator' && coordinatorBot) {
              if (speaker.id === coordinatorBot.id && !item.isSynthesis && mentionedMembers.length > 0) {
                for (const mentioned of mentionedMembers) {
                  if (turnsExecuted + queue.length >= maxTurns - 1) break
                  if (!queue.some(q => q.bot.id === mentioned.id)) {
                    queue.push({
                      bot: mentioned,
                      replyTo: { id: speaker.id, name: speaker.name },
                      round: item.round + 1,
                    })
                    queueChanged = true
                  }
                }
                if (queueChanged) pendingCoordinatorSynthesis = true
              } else if (speaker.id !== coordinatorBot.id && queue.length === 0 && pendingCoordinatorSynthesis) {
                queue.push({
                  bot: coordinatorBot,
                  replyTo: { id: speaker.id, name: speaker.name },
                  round: item.round + 1,
                  isSynthesis: true,
                })
                pendingCoordinatorSynthesis = false
                queueChanged = true
              }
            } else if (roomMode === 'relay' && mentionedMembers.length > 0) {
              for (const mentioned of mentionedMembers) {
                if (turnsExecuted + queue.length >= maxTurns) break
                if (!queue.some(q => q.bot.id === mentioned.id)) {
                  queue.push({
                    bot: mentioned,
                    replyTo: { id: speaker.id, name: speaker.name },
                    round: item.round + 1,
                  })
                  queueChanged = true
                }
              }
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
          const timedOut = turnController.signal.aborted && !controller.signal.aborted
          const userAborted = controller.signal.aborted
          const aborted = timedOut || userAborted || isAbortError(err)
          const abortedReason: 'timeout' | 'user' | undefined = timedOut ? 'timeout' : (aborted ? 'user' : undefined)
          const msg = timedOut
            ? `单轮思考/执行超时（已达 ${speakerTimeoutSec} 秒上限），可在群组/角色设置中调高单轮超时时间。`
            : errorMessage(err)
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
            throw err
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
      this.activeRuns.delete(runId)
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
