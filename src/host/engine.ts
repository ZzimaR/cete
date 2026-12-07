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
  MessageRecord,
  MessageUsage,
  PublicAttachment,
  RoomMode,
  ToolStep,
} from '../shared/types.ts'
import { type RawCeteConfig, readCeteConfig, type ResolvedCeteConfig } from './config.ts'
import { CeteError, errorMessage, isAbortError } from './errors.ts'
import { CeteStore, toPublicAttachment } from './store.ts'

export const CETE_VERSION = '0.1.0'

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

const MAX_INLINE_TEXT_ATTACHMENT_CHARS = 24_000
const AGENT_DENIED_TOOLS = ['cete_ask', 'cete_ask_team', 'cete_bot_manage'] as const
const MAX_DM_DEPTH = 2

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
): string {
  const rosterLines = allMembers.map((m) => {
    const roleTag = m.mode === 'agent' ? 'Agent' : 'Chat'
    const selfTag = m.id === speaker.id ? ', you' : ''
    const desc = m.description ? `: ${m.description}` : ''
    return `- ${m.name} (${roleTag}${selfTag})${desc}`
  }).join('\n')

  let modeRule: string
  if (roomMode === 'relay') {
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

  constructor(
    private readonly ctx: Context,
    private readonly store: CeteStore,
    private readonly rawConfig?: RawCeteConfig,
  ) {}

  getConfig(): ResolvedCeteConfig {
    return readCeteConfig(this.rawConfig)
  }

  getStore(): CeteStore {
    return this.store
  }

  getActiveRunsCount(): number {
    return this.activeRuns.size
  }

  cancelRun(runId: string): boolean {
    const run = this.activeRuns.get(runId)
    if (!run) return false
    run.controller.abort(new CeteError('Run cancelled by user.', 'CETE_ABORTED'))
    return true
  }

  dispose(): void {
    for (const run of this.activeRuns.values()) {
      run.controller.abort(new CeteError('Plugin unloaded.', 'CETE_ABORTED'))
    }
    this.activeRuns.clear()
  }

  async getStatus(): Promise<CeteStatusSnapshot> {
    const bots = this.store.listBots()
    const { models, defaultSelection } = await listDshModels(this.ctx)
    return {
      ok: true,
      version: CETE_VERSION,
      dataDir: this.store.dataDir,
      botsCount: bots.filter(b => b.kind === 'bot').length,
      roomsCount: bots.filter(b => b.kind === 'room').length,
      activeRunsCount: this.activeRuns.size,
      hasLlm: Boolean(this.ctx.get('llm')),
      hasAgents: Boolean(this.ctx.get('agents')),
      hasJobs: Boolean(this.ctx.get('jobs')),
      defaultSelection,
      models,
    }
  }

  private async resolveRoute(bot: BotRecord, cfg: ResolvedCeteConfig): Promise<ResolvedRoute> {
    const mc = bot.modelConfig
    if (mc.source === 'custom') {
      const baseUrl = (mc.baseUrl || '').trim().replace(/\/+$/, '')
      const model = (mc.model || '').trim()
      if (!baseUrl) {
        throw new CeteError(`Bot "${bot.name}" uses custom model source but has no baseUrl configured.`, 'CETE_MODEL_UNAVAILABLE')
      }
      if (!model) {
        throw new CeteError(`Bot "${bot.name}" uses custom model source but has no model configured.`, 'CETE_MODEL_UNAVAILABLE')
      }
      const envKey = mc.apiKeyEnv ? (process.env[mc.apiKeyEnv] || '').trim() : ''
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

  private async runCustomOpenAiTurn(
    route: ResolvedRoute,
    systemPrompt: string,
    history: Array<{ role: 'user' | 'assistant'; content: string }>,
    signal: AbortSignal,
    callbacks?: TurnStreamCallbacks,
  ): Promise<TurnOutput> {
    const endpoint = route.baseUrl!.endsWith('/chat/completions')
      ? route.baseUrl!
      : `${route.baseUrl!}/chat/completions`

    const messages: Array<{ role: string; content: string }> = []
    if (systemPrompt) messages.push({ role: 'system', content: systemPrompt })
    for (const item of history) {
      messages.push({ role: item.role, content: item.content })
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
    history: Array<{ role: 'user' | 'assistant'; content: string }>,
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
      const requestMessages: RequestMessage[] = history.map((item) => {
        if (item.role === 'user') {
          return createUserMessage({
            content: [{ type: 'text', text: item.content }],
            source: { kind: 'user' },
          })
        }
        return createAssistantMessage({
          content: [{ type: 'text', text: item.content }],
          source: { provider: activeProvider, model: route.model },
        })
      })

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

  private async runDshAgentTurn(
    bot: BotRecord,
    route: ResolvedRoute,
    effectiveSystem: string,
    promptText: string,
    signal: AbortSignal,
    callbacks?: TurnStreamCallbacks,
    dmCallStack: string[] = [bot.id],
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

    const agents = this.ctx.get('agents') as {
      create?: (opts: Record<string, unknown>) => Promise<AgentHandle>
    } | undefined
    if (!agents || typeof agents.create !== 'function') {
      throw new CeteError('DSH Agent runtime (ctx.agents) is unavailable in this profile.', 'CETE_AGENT_UNAVAILABLE')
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
    signal.addEventListener('abort', onAbort, { once: true })

    // DSH's file/shell tools live in agent presets, not globals; mount the default preset like DSH's own sessions do.
    const presets = this.ctx.get('agentPresets') as {
      resolve?: (id?: string) => Promise<{ id: string; broken?: unknown }>
      mount?: (ctx: Context, id?: string) => Promise<unknown>
    } | undefined
    let agentPreset: string | undefined
    if (presets && typeof presets.resolve === 'function' && typeof presets.mount === 'function') {
      try {
        const resolved = await presets.resolve()
        if (resolved.broken === undefined) agentPreset = resolved.id
      } catch {}
    }

    try {
      handle = await agents.create({
        sessionId,
        meta: {
          cwd: bot.cwd || process.cwd(),
          origin: 'subagent' as const,
          ...(agentPreset ? { agentPreset } : {}),
        },
        agentOptions: {
          provider: route.provider,
          model: route.model,
          ...(route.reasoningEffort ? { reasoningEffort: ReasoningEffortId(route.reasoningEffort) } : {}),
          ...(route.maxTokens !== undefined ? { maxTokens: route.maxTokens } : {}),
        },
        signal,
        setup: async (agentCtx: Context) => {
          if (agentPreset && presets?.mount) await presets.mount(agentCtx, agentPreset)
          // Cete's own tools are global; without this an Agent bot can cete_ask itself and deadlock/recurse.
          const tools = agentCtx.get('tools') as {
            restrict?: (f: { deny: string[] }) => () => void
            register?: (tool: unknown) => () => void
          } | undefined
          if (tools && typeof tools.restrict === 'function') {
            try {
              tools.restrict({ deny: [...AGENT_DENIED_TOOLS] })
            } catch {}
          }

          // Mount a scoped, cycle-safe `cete_dm` tool so Agent-mode teammates can privately consult other Bots.
          let dmEnabled = false
          const peerBots = this.store.listBots().filter(b => b.kind === 'bot' && b.id !== bot.id && !dmCallStack.includes(b.id))
          if (tools && typeof tools.register === 'function' && dmCallStack.length <= MAX_DM_DEPTH && peerBots.length > 0) {
            try {
              tools.register(defineTool({
                name: 'cete_dm',
                description: 'Send a private direct message (DM) to another Cete teammate Bot and receive their reply. Use this for private sub-task delegation or quick consultations without cluttering the group room.',
                parameters: {
                  bot: { type: 'string', required: true, description: 'Target teammate Bot name or ID (cannot be yourself or a room).' },
                  message: { type: 'string', required: true, description: 'Private message or question to send to the teammate.' },
                },
                timeoutMs: 120_000,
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
                  const target = this.store.requireBot(String(args.bot || '').trim())
                  if (target.kind !== 'bot') {
                    throw new CeteError(`Cannot DM "${target.name}" because it is a room. Mention teammates in the room or DM an individual Bot.`, 'CETE_INVALID_ARGS')
                  }
                  if (target.id === bot.id) {
                    throw new CeteError('Cannot send a DM to yourself.', 'CETE_INVALID_ARGS')
                  }
                  if (dmCallStack.includes(target.id)) {
                    throw new CeteError(`DM cycle detected: "${target.name}" is already waiting in the current DM chain.`, 'CETE_INVALID_ARGS')
                  }
                  const dmText = String(args.message || '').trim()
                  if (!dmText) {
                    throw new CeteError('DM message cannot be empty.', 'CETE_INVALID_ARGS')
                  }
                  const dmRes = await this.ask({
                    botIdOrName: target.id,
                    text: dmText,
                    timeoutSec: Math.min(cfg.defaultTimeoutSec, 90),
                    signal: exec.signal ?? signal,
                    dmFrom: {
                      id: bot.id,
                      name: bot.name,
                      color: bot.avatarColor,
                      ...(bot.avatarPreset ? { avatar: bot.avatarPreset } : {}),
                    },
                    dmCallStack: [...dmCallStack, target.id],
                  })
                  const reply = dmRes.replies.map(r => r.text).filter(Boolean).join('\n\n') || '(empty reply)'
                  return { targetId: target.id, targetName: target.name, reply }
                },
              }))
              dmEnabled = true
            } catch {}
          }

          const dmHint = dmEnabled
            ? `\n\n[Private DM Tool]\nYou can privately consult other Bots via the \`cete_dm\` tool when you want a teammate to check something or help with a sub-task without cluttering the main thread. Available teammates for DM: ${peerBots.map(p => `${p.name}${p.description ? ` (${p.description})` : ''}`).join('; ')}.`
            : ''
          const fullSystem = `${effectiveSystem}${dmHint}`.trim()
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

      const agent = handle.agent
      const steps: ToolStep[] = []
      let lastAssistantText = ''
      let lastAssistantReasoning = ''

      const offStream = (agent.ctx as unknown as {
        on?: (event: string, listener: (...args: unknown[]) => void) => () => void
      }).on?.('agent/assistant-stream', (rawPayload) => {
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

      const offSessionEvent = (agent.ctx as unknown as {
        on?: (event: string, listener: (...args: unknown[]) => void) => () => void
      }).on?.('session/event', (_session, rawEvent) => {
        const anyEv = rawEvent as { type?: string; data?: Record<string, unknown> } | undefined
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
          const callId = String(message?.toolCallId ?? '')
          const step = steps.find(st => st.callId === callId) ?? steps.findLast(st => st.status === 'running')
          if (step) {
            step.status = message?.isError ? 'error' : 'done'
            step.resultPreview = clip(toolResultText(message), 400)
            step.endedAtMs = Date.now()
            callbacks?.onToolResult?.({ ...step })
          }
          return
        }
        const ev = rawEvent as { type?: string; data?: { message?: { content?: ContentBlock[] } } } | undefined
        if (ev?.type !== 'assistant/message') return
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
        agent.followup(createUserMessage({
          content: [{ type: 'text', text: promptText }],
          source: { kind: 'user' },
        }))
        await agent.whenIdle()
      } finally {
        try { offStream?.() } catch {}
        try { offSessionEvent?.() } catch {}
      }

      if (signal.aborted) {
        throw new CeteError('Agent turn cancelled.', 'CETE_ABORTED')
      }

      const finalReasoning = (lastAssistantReasoning || streamedReasoning).trim()
      const text = (lastAssistantText || streamedText).trim()
      return {
        text: text || '(Agent completed without text output.)',
        ...(finalReasoning ? { reasoning: finalReasoning } : {}),
        ...(steps.length > 0 ? { steps } : {}),
        modelUsed: `${route.provider}/${route.model}`,
      }
    } finally {
      signal.removeEventListener('abort', onAbort)
      if (handle) {
        try { await handle.dispose() } catch {}
      }
    }
  }

  private buildConversationWindow(
    botId: string,
    maxMessages: number,
    speakerBotId?: string,
  ): Array<{ role: 'user' | 'assistant'; content: string }> {
    const recent = this.store.getMessages(botId, { limit: maxMessages })
    const out: Array<{ role: 'user' | 'assistant'; content: string }> = []
    for (const msg of recent) {
      if (msg.status === 'error' && !msg.text) continue
      const attContext = msg.attachments?.length ? buildAttachmentContext(this.store, msg.attachments) : ''
      const combined = [msg.text, attContext].filter(Boolean).join('\n\n')
      if (!combined) continue

      if (msg.role === 'user') {
        const prefix = msg.dmFromBotName ? `[来自同事 ${msg.dmFromBotName} 的私信]: ` : ''
        out.push({ role: 'user', content: `${prefix}${combined}` })
      } else if (speakerBotId && msg.senderId && msg.senderId !== speakerBotId) {
        // In a room, another bot's message is presented as attributed user context so the LLM knows who said what
        out.push({ role: 'user', content: `[${msg.senderName || msg.senderId}]: ${combined}` })
      } else {
        out.push({ role: 'assistant', content: combined })
      }
    }
    return out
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
    const cfg = this.getConfig()
    const target = this.store.requireBot(options.botIdOrName)
    const text = String(options.text || '').trim()
    const attachments = this.resolveAttachments(options.attachmentIds, options.files, cfg.maxAttachmentMb)
    if (!text && attachments.length === 0) {
      throw new CeteError('Message text and attachments cannot both be empty.', 'CETE_INVALID_ARGS')
    }

    const runId = `run-${randomUUID().slice(0, 10)}`
    const timeoutSec = Math.min(Math.max(Number(options.timeoutSec || cfg.defaultTimeoutSec), 10), 600)
    const { controller, cleanup } = combineSignals(options.signal, timeoutSec * 1000)

    this.activeRuns.set(runId, {
      runId,
      botId: target.id,
      controller,
      startedAtMs: Date.now(),
    })

    const userMessage = this.store.appendMessage(target.id, {
      role: 'user',
      text,
      attachments,
      ...(options.dmFrom ? {
        dmFromBotId: options.dmFrom.id,
        dmFromBotName: options.dmFrom.name,
        dmFromColor: options.dmFrom.color,
        ...(options.dmFrom.avatar ? { dmFromAvatar: options.dmFrom.avatar } : {}),
      } : {}),
      status: 'done',
    })
    options.onEvent?.({ type: 'run-start', runId, botId: target.id, userMessage })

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

      const initialSpeakers = target.kind === 'room'
        ? resolveRoomMentionedMembers(text, allMembers)
        : [target]

      interface QueueItem {
        bot: BotRecord
        replyTo?: { id: string; name: string }
        round: number
      }
      const queue: QueueItem[] = initialSpeakers.map(bot => ({ bot, round: 1 }))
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

        const route = await this.resolveRoute(speaker, cfg)
        const modelLabel = route.source === 'custom' ? `custom/${route.model}` : `${route.provider}/${route.model}`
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

        try {
          const turnsRemaining = maxTurns - turnsExecuted + 1
          const roomHint = target.kind === 'room'
            ? buildRoomContextHint(speaker, target, allMembers, roomMode, turnsRemaining)
            : ''
          const effectiveSystem = `${speaker.systemPrompt}${roomHint}`.trim()

          const turnStartedAt = Date.now()
          let firstReasoningAt = 0
          let firstTextAt = 0
          const callbacks: TurnStreamCallbacks = {
            onReasoningDelta: (delta) => {
              if (!firstReasoningAt) firstReasoningAt = Date.now()
              options.onEvent?.({ type: 'reasoning-delta', runId, botId: speaker.id, delta })
            },
            onTextDelta: (delta) => {
              if (!firstTextAt) firstTextAt = Date.now()
              options.onEvent?.({ type: 'text-delta', runId, botId: speaker.id, delta })
            },
            onToolCall: (step) => options.onEvent?.({ type: 'tool-call', runId, botId: speaker.id, step }),
            onToolResult: (step) => options.onEvent?.({ type: 'tool-result', runId, botId: speaker.id, step }),
          }

          let output: TurnOutput
          if (speaker.mode === 'agent' && route.source === 'dsh') {
            const history = this.buildConversationWindow(target.id, Math.min(cfg.maxHistoryMessages, 16), speaker.id)
            const promptWithHistory = history.length > 1
              ? `Recent conversation context:\n${history.slice(0, -1).map(m => `${m.role === 'user' ? 'User' : speaker.name}: ${m.content}`).join('\n\n')}\n\nLatest request:\n${history.at(-1)?.content ?? text}`
              : (history[0]?.content ?? text)
            const stack = options.dmCallStack ? [...options.dmCallStack] : [speaker.id]
            if (!stack.includes(speaker.id)) stack.push(speaker.id)
            output = await this.runDshAgentTurn(speaker, route, effectiveSystem, promptWithHistory, controller.signal, callbacks, stack)
          } else if (route.source === 'custom') {
            const history = this.buildConversationWindow(target.id, cfg.maxHistoryMessages, speaker.id)
            output = await this.runCustomOpenAiTurn(route, effectiveSystem, history, controller.signal, callbacks)
          } else {
            const history = this.buildConversationWindow(target.id, cfg.maxHistoryMessages, speaker.id)
            output = await this.runDshChatTurn(route, effectiveSystem, history, controller.signal, callbacks)
          }

          // In roundtable mode, a member can reply `[PASS]` to yield without cluttering the thread.
          if (target.kind === 'room' && roomMode === 'roundtable' && /^\[PASS\]$/i.test(output.text.trim())) {
            consecutivePasses += 1
            if (consecutivePasses >= initialSpeakers.length) break
            if (queue.length === 0 && turnsExecuted < maxTurns) {
              for (const m of initialSpeakers) {
                if (turnsExecuted + queue.length >= maxTurns) break
                queue.push({ bot: m, round: item.round + 1 })
              }
            }
            continue
          }
          consecutivePasses = 0

          const mentionedMembers = target.kind === 'room'
            ? extractExplicitRoomMentions(output.text, allMembers, speaker.id)
            : []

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
            status: 'done',
          })
          replies.push(saved)
          options.onEvent?.({ type: 'bot-done', runId, botId: speaker.id, message: saved })

          // Queue follow-up speakers in relay / roundtable modes
          if (target.kind === 'room' && turnsExecuted < maxTurns) {
            let queueChanged = false
            if (roomMode === 'relay' && mentionedMembers.length > 0) {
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
          const aborted = isAbortError(err) || controller.signal.aborted
          const msg = errorMessage(err)
          const savedErr = this.store.appendMessage(target.id, {
            role: 'bot',
            senderId: speaker.id,
            senderName: speaker.name,
            senderColor: speaker.avatarColor,
            ...(speaker.avatarPreset ? { senderAvatar: speaker.avatarPreset } : {}),
            ...(item.replyTo ? { replyToBotId: item.replyTo.id, replyToBotName: item.replyTo.name } : {}),
            text: '',
            modeUsed: speaker.mode,
            status: aborted ? 'aborted' : 'error',
            error: msg,
          })
          replies.push(savedErr)
          options.onEvent?.({ type: 'bot-error', runId, botId: speaker.id, error: msg, message: savedErr })
          if (target.kind === 'bot' || aborted) {
            throw err
          }
        }
      }

      options.onEvent?.({ type: 'run-done', runId, replies })
      return { runId, target, userMessage, replies }
    } catch (err) {
      const msg = errorMessage(err)
      options.onEvent?.({ type: 'run-error', runId, error: msg })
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
              const summaryText = result.replies
                .filter(r => r.status === 'done')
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
