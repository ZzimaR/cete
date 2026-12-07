import { randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, extname, join, resolve } from 'node:path'
import type {
  AttachmentRecord,
  BotKind,
  BotMode,
  BotModelConfig,
  BotRecord,
  MessageRecord,
  PublicAttachment,
  PublicBotRecord,
  RoomMode,
} from '../shared/types.ts'
import { CeteError } from './errors.ts'

const MIME_BY_EXT: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  pdf: 'application/pdf',
  txt: 'text/plain; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  markdown: 'text/markdown; charset=utf-8',
  json: 'application/json; charset=utf-8',
  yaml: 'text/yaml; charset=utf-8',
  yml: 'text/yaml; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  xml: 'application/xml; charset=utf-8',
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  ts: 'text/plain; charset=utf-8',
  tsx: 'text/plain; charset=utf-8',
  py: 'text/plain; charset=utf-8',
  go: 'text/plain; charset=utf-8',
  rs: 'text/plain; charset=utf-8',
  sh: 'text/plain; charset=utf-8',
  zip: 'application/zip',
  gz: 'application/gzip',
}

const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'json', 'yaml', 'yml', 'csv', 'xml', 'html', 'htm',
  'css', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'go', 'rs', 'sh', 'sql',
  'toml', 'ini', 'env', 'log', 'java', 'c', 'cpp', 'h', 'hpp', 'rb', 'php',
])

const AVATAR_PALETTE = [
  '#4f6ef7',
  '#0f9d78',
  '#d97706',
  '#7c3aed',
  '#e11d48',
  '#0284c7',
  '#059669',
  '#c026d3',
]

export function guessMime(fileName: string): string {
  const clean = String(fileName || '').split('?')[0]?.split('#')[0] ?? ''
  const ext = extname(clean).replace(/^\./, '').toLowerCase()
  return MIME_BY_EXT[ext] ?? 'application/octet-stream'
}

export function isRasterImageMime(mime: string): boolean {
  return mime.startsWith('image/') && !mime.startsWith('image/svg')
}

export function isTextAttachment(fileName: string, mime: string): boolean {
  if (mime.startsWith('text/') || mime.includes('json') || mime.includes('xml') || mime.includes('yaml')) return true
  const ext = extname(fileName).replace(/^\./, '').toLowerCase()
  return TEXT_EXTENSIONS.has(ext)
}

export function sanitizeFileName(raw: string): string {
  const base = basename(String(raw || '').replace(/\\/g, '/').trim())
  const cleaned = base.replace(/[\0-\x1f<>:"/\\|?*]+/g, '_').replace(/^\.+/, '').slice(0, 120)
  return cleaned || 'attachment.bin'
}

export function resolveCeteDataDir(configuredDir?: string): string {
  const custom = String(configuredDir || '').trim()
  if (custom) {
    if (custom === '~') return join(homedir(), '.dsh', 'cete')
    if (custom.startsWith('~/') || custom.startsWith('~\\')) return resolve(join(homedir(), custom.slice(2)))
    return resolve(custom)
  }
  const envHome = process.env.DSH_HOME?.trim()
  const dshHome = envHome ? resolve(envHome.startsWith('~/') ? join(homedir(), envHome.slice(2)) : envHome) : join(homedir(), '.dsh')
  return join(dshHome, 'cete')
}

/**
 * One-time migration: the plugin was formerly named `dsh-auklet` and stored data under
 * `$DSH_HOME/auklet`. When the new default `$DSH_HOME/cete` dir has no bots yet but the
 * legacy dir does, copy it over (non-destructive; the legacy dir is left untouched).
 */
export function migrateLegacyDataDir(targetDir: string): boolean {
  try {
    const target = resolve(targetDir)
    if (existsSync(join(target, 'bots.json'))) return false
    const legacy = join(resolve(target, '..'), 'auklet')
    if (!existsSync(join(legacy, 'bots.json'))) return false
    mkdirSync(target, { recursive: true })
    cpSync(legacy, target, { recursive: true, force: false, errorOnExist: false })
    // Attachment URLs embedded in history pointed at the legacy route prefix.
    const historyDir = join(target, 'history')
    if (existsSync(historyDir)) {
      for (const name of readdirSync(historyDir)) {
        if (!name.endsWith('.json')) continue
        const fp = join(historyDir, name)
        const raw = readFileSync(fp, 'utf8')
        if (raw.includes('/api/auklet/')) writeFileSync(fp, raw.replaceAll('/api/auklet/', '/api/cete/'), 'utf8')
      }
    }
    return true
  } catch {
    return false
  }
}

export function normalizeAvatarPreset(raw: unknown): string {
  const v = String(raw ?? '').trim().toLowerCase()
  return /^[a-z0-9-]{1,32}$/.test(v) ? v : ''
}

function atomicWriteJson(filePath: string, data: unknown): void {
  mkdirSync(resolve(filePath, '..'), { recursive: true })
  const tmpPath = `${filePath}.${randomUUID().slice(0, 8)}.tmp`
  writeFileSync(tmpPath, JSON.stringify(data, null, 2) + '\n', 'utf8')
  renameSync(tmpPath, filePath)
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  if (!existsSync(filePath)) return fallback
  try {
    return JSON.parse(readFileSync(filePath, 'utf8')) as T
  } catch {
    return fallback
  }
}

/** Flatten markdown into a single readable line for roster subtitles. */
export function markdownPreview(text: string, max = 90): string {
  const out: string[] = []
  let inFence = false
  for (const raw of text.replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trim()
    if (/^(```|~~~)/.test(line)) {
      if (!inFence) out.push('[代码]')
      inFence = !inFence
      continue
    }
    if (inFence || line === '' || /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(line) || /^(-{3,}|\*{3,}|_{3,})$/.test(line)) continue
    let t = line
      .replace(/^#{1,6}\s+/, '')
      .replace(/^>\s?/, '')
      .replace(/^([-*+]|\d+[.)])\s+/, '')
    if (t.startsWith('|')) t = t.replace(/^\||\|$/g, '').split('|').map(c => c.trim()).filter(Boolean).join(' · ')
    t = t
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/(\*\*|__|~~)(.+?)\1/g, '$2')
      .replace(/`+([^`]*)`+/g, '$1')
      .replace(/(^|[^*\w])\*(\S.*?)\*(?!\w)/g, '$1$2')
    if (t) out.push(t)
    if (out.join(' ').length >= max) break
  }
  return out.join(' ').replace(/\s+/g, ' ').trim().slice(0, max)
}

export function toPublicBot(bot: BotRecord, stats?: { count: number; lastPreview?: string; lastAtMs?: number }): PublicBotRecord {
  const { apiKey, ...restModel } = bot.modelConfig
  return {
    id: bot.id,
    name: bot.name,
    kind: bot.kind,
    mode: bot.mode,
    description: bot.description,
    systemPrompt: bot.systemPrompt,
    avatarColor: bot.avatarColor,
    avatarEmoji: bot.avatarEmoji,
    ...(bot.avatarPreset ? { avatarPreset: bot.avatarPreset } : {}),
    modelConfig: {
      ...restModel,
      hasApiKey: Boolean(apiKey && apiKey.trim().length > 0),
    },
    memberIds: [...bot.memberIds],
    ...(bot.kind === 'room' ? {
      roomMode: bot.roomMode ?? 'relay',
      maxTurns: bot.maxTurns ?? 8,
    } : {}),
    ...(bot.cwd ? { cwd: bot.cwd } : {}),
    createdAtMs: bot.createdAtMs,
    updatedAtMs: bot.updatedAtMs,
    ...(stats ? {
      messageCount: stats.count,
      ...(stats.lastPreview ? { lastMessagePreview: stats.lastPreview } : {}),
      ...(stats.lastAtMs ? { lastMessageAtMs: stats.lastAtMs } : {}),
    } : {}),
  }
}

export function toPublicAttachment(record: AttachmentRecord): PublicAttachment {
  return {
    id: record.id,
    fileName: record.fileName,
    mime: record.mime,
    size: record.size,
    isImage: record.isImage,
    isText: record.isText,
    createdAtMs: record.createdAtMs,
    url: `/api/cete/attachment-file?id=${encodeURIComponent(record.id)}`,
  }
}

function createStarterBots(now: number): BotRecord[] {
  const reviewerId = 'bot-architect'
  const researcherId = 'bot-researcher'
  const scribeId = 'bot-scribe'
  return [
    {
      id: reviewerId,
      name: 'Moby',
      kind: 'bot',
      mode: 'chat',
      description: '抹香鲸 · 深潜代码评审与架构权衡',
      systemPrompt: '你是 Moby，一头擅长深潜的抹香鲸，也是严谨的软件架构评审官。请直接指出设计缺陷、边界条件、性能隐患与可维护性风险，并给出简洁可落地的改进建议。',
      avatarColor: '#3b5bdb',
      avatarEmoji: 'M',
      avatarPreset: 'sperm-whale',
      modelConfig: { source: 'dsh' },
      memberIds: [],
      createdAtMs: now,
      updatedAtMs: now,
    },
    {
      id: researcherId,
      name: 'Orca',
      kind: 'bot',
      mode: 'agent',
      description: '虎鲸 · 能调用 DSH 工具的执行助手',
      systemPrompt: '你是 Orca，一头行动迅速的虎鲸，运行在 DeepSeek Harness 中的独立执行助手。请先理清目标，必要时使用可用工具查证事实，最后输出清晰、有据可查的结论。',
      avatarColor: '#0891b2',
      avatarEmoji: 'O',
      avatarPreset: 'orca',
      modelConfig: { source: 'dsh' },
      memberIds: [],
      createdAtMs: now,
      updatedAtMs: now - 1000,
    },
    {
      id: scribeId,
      name: 'Lumi',
      kind: 'bot',
      mode: 'chat',
      description: '白鲸 · 文案润色与总结',
      systemPrompt: '你是 Lumi，一头温柔的白鲸，擅长把复杂内容整理成清晰、简洁、友好的文字。回答时先给结论，再给要点。',
      avatarColor: '#0ea5e9',
      avatarEmoji: 'L',
      avatarPreset: 'beluga',
      modelConfig: { source: 'dsh' },
      memberIds: [],
      createdAtMs: now,
      updatedAtMs: now - 1500,
    },
    {
      id: 'room-council',
      name: '鲸群议会',
      kind: 'room',
      mode: 'chat',
      description: '多角色协作讨论室 · 支持 @接力互聊、圆桌讨论与私信分工',
      systemPrompt: '',
      avatarColor: '#7c3aed',
      avatarEmoji: 'P',
      avatarPreset: 'pod',
      modelConfig: { source: 'dsh' },
      memberIds: [reviewerId, researcherId, scribeId],
      roomMode: 'relay',
      maxTurns: 8,
      createdAtMs: now,
      updatedAtMs: now - 2000,
    },
  ]
}

export interface SaveBotInput {
  id?: string
  name: string
  kind?: BotKind
  mode?: BotMode
  description?: string
  systemPrompt?: string
  avatarColor?: string
  avatarEmoji?: string
  avatarPreset?: string
  modelConfig?: Partial<BotModelConfig> & { clearApiKey?: boolean }
  memberIds?: string[]
  roomMode?: RoomMode
  maxTurns?: number
  cwd?: string
}

export class CeteStore {
  private readonly dir: string
  private readonly botsFile: string
  private readonly historyDir: string
  private readonly attachmentsDir: string
  private readonly attachmentsIndexFile: string

  constructor(dataDir: string, options?: { seedDefaults?: boolean }) {
    this.dir = resolve(dataDir)
    this.botsFile = join(this.dir, 'bots.json')
    this.historyDir = join(this.dir, 'history')
    this.attachmentsDir = join(this.dir, 'attachments')
    this.attachmentsIndexFile = join(this.attachmentsDir, 'index.json')
    mkdirSync(this.historyDir, { recursive: true })
    mkdirSync(this.attachmentsDir, { recursive: true })

    if (options?.seedDefaults !== false && !existsSync(this.botsFile)) {
      atomicWriteJson(this.botsFile, createStarterBots(Date.now()))
    }
  }

  get dataDir(): string {
    return this.dir
  }

  listBots(): BotRecord[] {
    const raw = readJsonFile<BotRecord[]>(this.botsFile, [])
    return (Array.isArray(raw) ? raw : []).sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0))
  }

  listPublicBots(): PublicBotRecord[] {
    return this.listBots().map((bot) => {
      const msgs = this.getMessages(bot.id, { limit: 1 })
      const allCount = this.getMessageCount(bot.id)
      const last = msgs.at(-1)
      return toPublicBot(bot, {
        count: allCount,
        lastPreview: last?.text ? markdownPreview(last.text) || undefined : undefined,
        lastAtMs: last?.timestampMs,
      })
    })
  }

  getBot(idOrName: string): BotRecord | undefined {
    const wanted = String(idOrName || '').trim()
    if (!wanted) return undefined
    const bots = this.listBots()
    const exact = bots.find(b => b.id === wanted || b.name === wanted)
    if (exact) return exact
    const lower = wanted.toLowerCase()
    return bots.find(b => b.name.toLowerCase() === lower)
  }

  requireBot(idOrName: string): BotRecord {
    const bot = this.getBot(idOrName)
    if (!bot) {
      throw new CeteError(
        `Bot or room "${idOrName}" not found. Call cete_bot_list to see available entries.`,
        'CETE_NOT_FOUND',
      )
    }
    return bot
  }

  saveBot(input: SaveBotInput): BotRecord {
    const name = String(input.name || '').trim()
    if (!name) throw new CeteError('Bot or room name is required.', 'CETE_INVALID_ARGS')
    if (name.length > 80) throw new CeteError('Bot or room name must be 80 characters or fewer.', 'CETE_INVALID_ARGS')

    const bots = this.listBots()
    const existingIdx = input.id ? bots.findIndex(b => b.id === input.id) : -1
    const existing = existingIdx >= 0 ? bots[existingIdx] : undefined

    const kind: BotKind = input.kind ?? existing?.kind ?? 'bot'
    if (kind !== 'bot' && kind !== 'room') {
      throw new CeteError(`Invalid kind "${String(kind)}"; expected "bot" or "room".`, 'CETE_INVALID_ARGS')
    }

    const mode: BotMode = kind === 'room' ? 'chat' : (input.mode ?? existing?.mode ?? 'chat')
    if (mode !== 'chat' && mode !== 'agent') {
      throw new CeteError(`Invalid mode "${String(mode)}"; expected "chat" or "agent".`, 'CETE_INVALID_ARGS')
    }

    const duplicate = bots.find(b => b.name.toLowerCase() === name.toLowerCase() && b.id !== existing?.id)
    if (duplicate) {
      throw new CeteError(`A ${duplicate.kind} named "${name}" already exists.`, 'CETE_INVALID_ARGS')
    }

    const memberIds = kind === 'room'
      ? [...new Set((input.memberIds ?? existing?.memberIds ?? []).map(s => String(s).trim()).filter(Boolean))]
      : []

    if (kind === 'room') {
      for (const mid of memberIds) {
        const target = bots.find(b => b.id === mid && b.kind === 'bot')
        if (!target) {
          throw new CeteError(`Room member "${mid}" does not exist or is not a bot.`, 'CETE_INVALID_ARGS')
        }
      }
    }

    const prevModel = existing?.modelConfig ?? { source: 'dsh' as const }
    const nextModelInput = input.modelConfig ?? {}
    const source = nextModelInput.source ?? prevModel.source ?? 'dsh'
    if (source !== 'dsh' && source !== 'custom') {
      throw new CeteError(`Invalid model source "${String(source)}".`, 'CETE_INVALID_ARGS')
    }

    let apiKey = prevModel.apiKey
    if (nextModelInput.clearApiKey) {
      apiKey = undefined
    } else if (typeof nextModelInput.apiKey === 'string' && nextModelInput.apiKey.trim().length > 0) {
      apiKey = nextModelInput.apiKey.trim()
    }

    const modelConfig: BotModelConfig = {
      source,
      ...(nextModelInput.provider !== undefined
        ? (nextModelInput.provider.trim() ? { provider: nextModelInput.provider.trim() } : {})
        : (prevModel.provider ? { provider: prevModel.provider } : {})),
      ...(nextModelInput.model !== undefined
        ? (nextModelInput.model.trim() ? { model: nextModelInput.model.trim() } : {})
        : (prevModel.model ? { model: prevModel.model } : {})),
      ...(nextModelInput.baseUrl !== undefined
        ? (nextModelInput.baseUrl.trim() ? { baseUrl: nextModelInput.baseUrl.trim() } : {})
        : (prevModel.baseUrl ? { baseUrl: prevModel.baseUrl } : {})),
      ...(nextModelInput.apiKeyEnv !== undefined
        ? (nextModelInput.apiKeyEnv.trim() ? { apiKeyEnv: nextModelInput.apiKeyEnv.trim() } : {})
        : (prevModel.apiKeyEnv ? { apiKeyEnv: prevModel.apiKeyEnv } : {})),
      ...(apiKey ? { apiKey } : {}),
      ...(typeof nextModelInput.temperature === 'number' && Number.isFinite(nextModelInput.temperature)
        ? { temperature: Math.min(Math.max(nextModelInput.temperature, 0), 2) }
        : (prevModel.temperature !== undefined ? { temperature: prevModel.temperature } : {})),
      ...(typeof nextModelInput.maxTokens === 'number' && Number.isFinite(nextModelInput.maxTokens) && nextModelInput.maxTokens > 0
        ? { maxTokens: Math.round(nextModelInput.maxTokens) }
        : (prevModel.maxTokens !== undefined ? { maxTokens: prevModel.maxTokens } : {})),
      ...(nextModelInput.reasoningEffort !== undefined
        ? (nextModelInput.reasoningEffort.trim() ? { reasoningEffort: nextModelInput.reasoningEffort.trim() } : {})
        : (prevModel.reasoningEffort ? { reasoningEffort: prevModel.reasoningEffort } : {})),
    }

    const now = Date.now()
    const id = existing?.id ?? `${kind}-${randomUUID().slice(0, 8)}`
    const color = String(input.avatarColor || existing?.avatarColor || AVATAR_PALETTE[bots.length % AVATAR_PALETTE.length]).trim()
    const emoji = String(input.avatarEmoji || existing?.avatarEmoji || name.slice(0, 1).toUpperCase()).trim().slice(0, 4)
    const avatarPreset = input.avatarPreset !== undefined
      ? normalizeAvatarPreset(input.avatarPreset)
      : (existing?.avatarPreset ?? '')
    const cwd = input.cwd !== undefined ? input.cwd.trim() : existing?.cwd
    const rawRoomMode = input.roomMode ?? existing?.roomMode ?? 'relay'
    if (kind === 'room' && rawRoomMode !== 'once' && rawRoomMode !== 'relay' && rawRoomMode !== 'roundtable') {
      throw new CeteError(`Invalid roomMode "${String(rawRoomMode)}"; expected "once", "relay", or "roundtable".`, 'CETE_INVALID_ARGS')
    }
    const rawMaxTurns = input.maxTurns ?? existing?.maxTurns ?? 8
    const maxTurns = Math.min(Math.max(Math.round(Number(rawMaxTurns) || 8), 1), 16)

    const saved: BotRecord = {
      id,
      name,
      kind,
      mode,
      description: String(input.description ?? existing?.description ?? '').trim(),
      systemPrompt: String(input.systemPrompt ?? existing?.systemPrompt ?? '').trim(),
      avatarColor: color,
      avatarEmoji: emoji || 'B',
      ...(avatarPreset ? { avatarPreset } : {}),
      modelConfig,
      memberIds,
      ...(kind === 'room' ? { roomMode: rawRoomMode, maxTurns } : {}),
      ...(cwd ? { cwd } : {}),
      createdAtMs: existing?.createdAtMs ?? now,
      updatedAtMs: now,
    }

    if (existingIdx >= 0) {
      bots[existingIdx] = saved
    } else {
      bots.unshift(saved)
    }
    atomicWriteJson(this.botsFile, bots)
    return saved
  }

  deleteBot(idOrName: string): { deleted: BotRecord } {
    const target = this.requireBot(idOrName)
    const remaining = this.listBots()
      .filter(b => b.id !== target.id)
      .map(b => b.kind === 'room'
        ? { ...b, memberIds: b.memberIds.filter(mid => mid !== target.id) }
        : b)
    atomicWriteJson(this.botsFile, remaining)
    const histFile = this.historyPath(target.id)
    if (existsSync(histFile)) {
      try { unlinkSync(histFile) } catch {}
    }
    return { deleted: target }
  }

  private historyPath(botId: string): string {
    const safeId = botId.replace(/[^A-Za-z0-9._-]/g, '_')
    return join(this.historyDir, `${safeId}.json`)
  }

  private readAllMessages(botId: string): MessageRecord[] {
    const raw = readJsonFile<MessageRecord[]>(this.historyPath(botId), [])
    return Array.isArray(raw) ? raw : []
  }

  getMessageCount(botId: string): number {
    return this.readAllMessages(botId).length
  }

  getMessages(botId: string, options?: { limit?: number; afterSeq?: number; maxChars?: number }): MessageRecord[] {
    const all = this.readAllMessages(botId)
    const afterSeq = Number(options?.afterSeq || 0)
    const filtered = afterSeq > 0 ? all.filter(m => m.seq > afterSeq) : all
    const limit = Math.min(Math.max(Number(options?.limit || 50), 1), 200)
    const sliced = filtered.slice(-limit)
    const maxChars = Number(options?.maxChars || 0)
    if (maxChars > 0) {
      return sliced.map(m => ({
        ...m,
        text: m.text.length > maxChars ? `${m.text.slice(0, maxChars)}…` : m.text,
      }))
    }
    return sliced
  }

  appendMessage(botId: string, msg: Omit<MessageRecord, 'seq' | 'id' | 'timestampMs'> & { id?: string; timestampMs?: number }): MessageRecord {
    const all = this.readAllMessages(botId)
    const nextSeq = (all.at(-1)?.seq ?? 0) + 1
    const record: MessageRecord = {
      seq: nextSeq,
      id: msg.id ?? `msg-${randomUUID().slice(0, 12)}`,
      role: msg.role,
      ...(msg.senderId ? { senderId: msg.senderId } : {}),
      ...(msg.senderName ? { senderName: msg.senderName } : {}),
      ...(msg.senderColor ? { senderColor: msg.senderColor } : {}),
      ...(msg.senderAvatar ? { senderAvatar: msg.senderAvatar } : {}),
      ...(msg.replyToBotId ? { replyToBotId: msg.replyToBotId } : {}),
      ...(msg.replyToBotName ? { replyToBotName: msg.replyToBotName } : {}),
      ...(msg.mentionedBotNames && msg.mentionedBotNames.length > 0 ? { mentionedBotNames: msg.mentionedBotNames } : {}),
      ...(typeof msg.round === 'number' && msg.round > 0 ? { round: msg.round } : {}),
      ...(msg.dmFromBotId ? { dmFromBotId: msg.dmFromBotId } : {}),
      ...(msg.dmFromBotName ? { dmFromBotName: msg.dmFromBotName } : {}),
      ...(msg.dmFromColor ? { dmFromColor: msg.dmFromColor } : {}),
      ...(msg.dmFromAvatar ? { dmFromAvatar: msg.dmFromAvatar } : {}),
      text: msg.text,
      ...(msg.reasoning ? { reasoning: msg.reasoning } : {}),
      ...(msg.steps && msg.steps.length > 0 ? { steps: msg.steps } : {}),
      ...(typeof msg.thinkingMs === 'number' && msg.thinkingMs > 0 ? { thinkingMs: Math.round(msg.thinkingMs) } : {}),
      ...(typeof msg.durationMs === 'number' && msg.durationMs > 0 ? { durationMs: Math.round(msg.durationMs) } : {}),
      ...(msg.attachments && msg.attachments.length > 0 ? { attachments: msg.attachments } : {}),
      ...(msg.modelUsed ? { modelUsed: msg.modelUsed } : {}),
      ...(msg.modeUsed ? { modeUsed: msg.modeUsed } : {}),
      ...(msg.usage ? { usage: msg.usage } : {}),
      status: msg.status,
      ...(msg.error ? { error: msg.error } : {}),
      timestampMs: msg.timestampMs ?? Date.now(),
    }
    all.push(record)
    // Keep up to 1000 messages per bot/room on disk to avoid unbounded growth
    const trimmed = all.length > 1000 ? all.slice(-1000) : all
    atomicWriteJson(this.historyPath(botId), trimmed)

    // Touch bot updatedAtMs
    const bots = this.listBots()
    const idx = bots.findIndex(b => b.id === botId)
    if (idx >= 0 && bots[idx]) {
      bots[idx] = { ...bots[idx]!, updatedAtMs: record.timestampMs }
      atomicWriteJson(this.botsFile, bots)
    }
    return record
  }

  clearMessages(botId: string): { cleared: number } {
    this.requireBot(botId)
    const count = this.getMessageCount(botId)
    atomicWriteJson(this.historyPath(botId), [])
    return { cleared: count }
  }

  private readAttachmentIndex(): Record<string, AttachmentRecord> {
    const raw = readJsonFile<Record<string, AttachmentRecord>>(this.attachmentsIndexFile, {})
    return raw && typeof raw === 'object' ? raw : {}
  }

  saveAttachmentBuffer(fileName: string, buffer: Buffer, maxBytes: number): AttachmentRecord {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      throw new CeteError('Attachment content is empty.', 'CETE_ATTACHMENT_ERROR')
    }
    if (buffer.length > maxBytes) {
      throw new CeteError(
        `Attachment too large (${(buffer.length / (1024 * 1024)).toFixed(1)} MiB); limit is ${(maxBytes / (1024 * 1024)).toFixed(0)} MiB.`,
        'CETE_ATTACHMENT_ERROR',
      )
    }
    const cleanName = sanitizeFileName(fileName)
    const id = `att-${randomUUID().slice(0, 12)}`
    const storedName = `${id}-${cleanName}`
    const fullPath = join(this.attachmentsDir, storedName)
    writeFileSync(fullPath, buffer)

    const mime = guessMime(cleanName)
    const record: AttachmentRecord = {
      id,
      fileName: cleanName,
      mime,
      size: buffer.length,
      isImage: isRasterImageMime(mime),
      isText: isTextAttachment(cleanName, mime),
      storedName,
      createdAtMs: Date.now(),
    }
    const index = this.readAttachmentIndex()
    index[id] = record
    atomicWriteJson(this.attachmentsIndexFile, index)
    return record
  }

  saveAttachmentFromLocalFile(filePath: string, maxBytes: number): AttachmentRecord {
    const abs = resolve(String(filePath || '').trim())
    if (!filePath || !existsSync(abs)) {
      throw new CeteError(`Local file does not exist: ${filePath}`, 'CETE_ATTACHMENT_ERROR')
    }
    const st = statSync(abs)
    if (!st.isFile()) {
      throw new CeteError(`Path is not a regular file: ${filePath}`, 'CETE_ATTACHMENT_ERROR')
    }
    if (st.size > maxBytes) {
      throw new CeteError(
        `File too large (${(st.size / (1024 * 1024)).toFixed(1)} MiB); limit is ${(maxBytes / (1024 * 1024)).toFixed(0)} MiB.`,
        'CETE_ATTACHMENT_ERROR',
      )
    }
    const buf = readFileSync(abs)
    return this.saveAttachmentBuffer(basename(abs), buf, maxBytes)
  }

  getAttachment(id: string): { record: AttachmentRecord; filePath: string } | undefined {
    const cleanId = String(id || '').trim()
    if (!cleanId) return undefined
    const index = this.readAttachmentIndex()
    const record = index[cleanId]
    if (!record) return undefined
    const filePath = resolve(this.attachmentsDir, record.storedName)
    if (!filePath.startsWith(this.attachmentsDir) || !existsSync(filePath)) return undefined
    return { record, filePath }
  }

  readAttachmentBytes(id: string): { record: AttachmentRecord; buffer: Buffer } {
    const found = this.getAttachment(id)
    if (!found) {
      throw new CeteError(`Attachment "${id}" not found.`, 'CETE_ATTACHMENT_ERROR')
    }
    return { record: found.record, buffer: readFileSync(found.filePath) }
  }

  removeAllForTest(): void {
    rmSync(this.dir, { recursive: true, force: true })
  }
}
