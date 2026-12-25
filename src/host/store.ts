import { isPreviewName } from '../shared/workspacePreview.ts'
import { inspectPhysicalDirectory } from './workspace-paths.ts'
import { atomicWriteJson, fileRevision, readJsonFile, tryClaimConversation, withStoreLock } from './persistence.ts'
import { customModelEndpoint } from './custom-model.ts'
import { createHash, randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, extname, isAbsolute, join, relative, resolve } from 'node:path'
import type {
  AttachmentRecord,
  BotKind,
  BotMode,
  BotModelConfig,
  BotRecord,
  BotTeamActivityItem,
  CompactionSummary,
  MessageRecord,
  HistorySearchHit,
  TeamDraft,
  PublicAttachment,
  PublicBotRecord,
  RoleMemoryConfig,
  RoomMode,
  SkillBinding,
  SkillInput,
  SkillRecord,
  SkillSource,
  SkillVersionSnapshot,
  WorkspaceFilesSnapshot,
  WorkspaceDirStatus,
  WorkspaceFileEntry,
} from '../shared/types.ts'
import { CeteError } from './errors.ts'
import { normalizeSkillBindings } from './skills/resolver.ts'
import { GROUP_AVATAR_PRESETS, SEA_CREATURE_PRESETS, namedCreaturePreset } from '../shared/avatars.ts'
import { BUTLER_DESCRIPTION, BUTLER_NAME, BUTLER_SYSTEM_PROMPT, LEGACY_BUTLER_DESCRIPTION, LEGACY_BUTLER_PROMPT } from '../shared/butler.ts'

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

const BOT_AVATAR_PRESETS = Object.keys(SEA_CREATURE_PRESETS)
const ROOM_AVATAR_PRESETS = Object.keys(GROUP_AVATAR_PRESETS)

function hashAvatarSeed(seed: string): number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0
  return h
}

function effectiveBotPreset(bot: BotRecord): string {
  if (bot.avatarPreset === 'letter') return ''
  if (bot.avatarPreset) return bot.avatarPreset
  const pool = bot.kind === 'room' ? ROOM_AVATAR_PRESETS : BOT_AVATAR_PRESETS
  return pool[hashAvatarSeed(bot.id) % pool.length]!
}

function pickFreshAvatarPreset(kind: BotKind, bots: BotRecord[]): string {
  const pool = kind === 'room' ? ROOM_AVATAR_PRESETS : BOT_AVATAR_PRESETS
  const counts = new Map<string, number>(pool.map(id => [id, 0]))
  for (const b of bots) {
    if (b.kind !== kind) continue
    const pid = effectiveBotPreset(b)
    if (pid && counts.has(pid)) counts.set(pid, (counts.get(pid) ?? 0) + 1)
  }
  let best = pool[0]!
  let bestCount = counts.get(best) ?? 0
  for (const id of pool) {
    const c = counts.get(id) ?? 0
    if (c < bestCount) {
      best = id
      bestCount = c
    }
  }
  return best
}

function pickFreshAvatarColor(kind: BotKind, bots: BotRecord[]): string {
  const counts = new Map<string, number>(AVATAR_PALETTE.map(c => [c.toLowerCase(), 0]))
  for (const b of bots) {
    if (b.kind !== kind) continue
    const key = b.avatarColor.trim().toLowerCase()
    if (counts.has(key)) counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  let best = AVATAR_PALETTE[0]!
  let bestCount = counts.get(best.toLowerCase()) ?? 0
  for (const color of AVATAR_PALETTE) {
    const c = counts.get(color.toLowerCase()) ?? 0
    if (c < bestCount) {
      best = color
      bestCount = c
    }
  }
  return best
}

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

const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/

/**
 * Validate and normalize an explicit working directory path syntax.
 * Only validates path syntax (no control characters, must be absolute or ~/...);
 * does NOT claim or enforce a filesystem sandbox.
 */
export function normalizeAndValidateCwd(raw?: string): string | undefined {
  if (raw === undefined || raw === null) return undefined
  const trimmed = String(raw).trim()
  if (!trimmed) return undefined
  if (CONTROL_CHAR_RE.test(trimmed)) {
    throw new CeteError('Working directory contains invalid control characters.', 'CETE_INVALID_ARGS')
  }
  let expanded = trimmed
  if (trimmed === '~') {
    expanded = homedir()
  } else if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    expanded = join(homedir(), trimmed.slice(2))
  }
  if (!isAbsolute(expanded)) {
    throw new CeteError(
      `Working directory "${trimmed}" must be an absolute path (or start with ~/ ).`,
      'CETE_INVALID_ARGS',
    )
  }
  return resolve(expanded)
}

const MAX_EXTRA_CWDS = 10

/**
 * Validate, normalize, and deduplicate optional additional working directories.
 * Excludes any path matching the primary working directory.
 * Rejects non-array values (other than undefined) and non-string items instead of silently clearing.
 */
export function normalizeExtraCwds(raw: unknown, primaryCwd?: string): string[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) {
    throw new CeteError('Additional working directories (extraCwds) must be an array of path strings.', 'CETE_INVALID_ARGS')
  }
  if (raw.length === 0) return []
  const keyOf = (p: string) => (process.platform === 'win32' ? p.toLowerCase() : p)
  const seen = new Set<string>()
  if (primaryCwd) {
    const normPrimary = normalizeAndValidateCwd(primaryCwd)
    if (normPrimary) seen.add(keyOf(normPrimary))
  }
  const out: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string') {
      throw new CeteError('Each entry in extraCwds must be a string path.', 'CETE_INVALID_ARGS')
    }
    const norm = normalizeAndValidateCwd(item)
    if (!norm) continue
    const k = keyOf(norm)
    if (seen.has(k)) continue
    seen.add(k)
    out.push(norm)
    if (out.length > MAX_EXTRA_CWDS) {
      throw new CeteError(`At most ${MAX_EXTRA_CWDS} additional working directories are supported.`, 'CETE_INVALID_ARGS')
    }
  }
  return out
}

/** Validate new grants only. A stale saved path must not prevent unrelated edits. */
export function normalizeAndValidateExtraCwds(raw: unknown, primaryCwd?: string, previous: readonly string[] = []): string[] {
  const dirs = normalizeExtraCwds(raw, primaryCwd)
  for (const dir of dirs) {
    if (previous.includes(dir)) continue
    const check = inspectPhysicalDirectory(dir)
    if (!check.ok && check.reason === 'symlink') {
      const hint = check.physical ? ` (${check.physical})` : ''
      throw new CeteError(
        `Additional working directory "${dir}" contains a symlink; please specify the physical directory path${hint}.`,
        'CETE_INVALID_ARGS',
      )
    }
  }
  return dirs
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
    description: bot.canManageBots && bot.description === LEGACY_BUTLER_DESCRIPTION ? BUTLER_DESCRIPTION : bot.description,
    systemPrompt: bot.systemPrompt,
    avatarColor: bot.avatarColor,
    avatarEmoji: bot.avatarEmoji,
    ...(bot.avatarPreset ? { avatarPreset: bot.avatarPreset } : {}),
    modelConfig: {
      ...restModel,
      hasApiKey: Boolean(apiKey && apiKey.trim().length > 0),
    },
    memberIds: [...bot.memberIds],
    ...(bot.kind === 'bot' ? {
      skillIds: normalizeSkillBindings(bot).map(b => b.skillId),
      skillBindings: normalizeSkillBindings(bot),
      ...(bot.deniedTools && bot.deniedTools.length > 0 ? { deniedTools: [...bot.deniedTools] } : {}),
      ...(bot.permissionPreset ? { permissionPreset: bot.permissionPreset } : {}),
      ...(bot.canManageBots ? { canManageBots: true } : {}),
      roleMemory: {
        enabled: Boolean(bot.roleMemory?.enabled),
        content: String(bot.roleMemory?.content ?? ''),
      },
    } : {}),
    ...(bot.kind === 'room' ? {
      roomMode: bot.roomMode ?? 'relay',
      maxTurns: bot.maxTurns ?? 8,
      useRoleMemory: bot.useRoleMemory !== false,
      ...(bot.channelMemory ? { channelMemory: bot.channelMemory } : {}),
    } : {}),
    ...(bot.cwd ? { cwd: bot.cwd } : {}),
    ...(bot.extraCwds && bot.extraCwds.length > 0 ? { extraCwds: [...bot.extraCwds] } : {}),
    ...(typeof bot.timeoutSec === 'number' && bot.timeoutSec > 0 ? { timeoutSec: bot.timeoutSec } : {}),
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

function migrateButlerBrand(bots: BotRecord[]): boolean {
  const legacyBrands = ['鲸歌', '鲸集']
  const names = new Set(bots.map(bot => bot.name.toLowerCase()))
  let changed = false
  for (const bot of bots) {
    if (bot.kind !== 'bot' || !bot.canManageBots) continue
    if (legacyBrands.some(brand => bot.name === `${brand}管家`)) {
      let name = BUTLER_NAME
      for (let suffix = 2; names.has(name.toLowerCase()); suffix++) name = `${BUTLER_NAME} ${suffix}`
      bot.name = name
      names.add(name.toLowerCase())
      changed = true
    }
    // Only replace the exact previous stock prompt, never a user's edited version.
    if (bot.id === 'bot-assistant' && createHash('sha256').update(bot.systemPrompt).digest('hex') ===
        '836caf49f3a7ba229d8d25ef995f291c2e480c32670bbbd1582bf0a1a653d4ef') {
      bot.systemPrompt = BUTLER_SYSTEM_PROMPT
      changed = true
    }
    for (const brand of legacyBrands) {
      const intro = `你是「${brand}管家（Cete Butler）」，${brand}（Cete）`
      if (bot.systemPrompt.trim() === LEGACY_BUTLER_PROMPT.replace('鲸歌', brand)) {
        bot.systemPrompt = BUTLER_SYSTEM_PROMPT
        changed = true
      } else if (bot.systemPrompt.startsWith(intro)) {
        bot.systemPrompt = bot.systemPrompt.replace(intro, `你是「${BUTLER_NAME}」，Cete `)
          .replace(`（${brand}面板内`, '（Cete 面板内')
        changed = true
      }
    }
  }
  return changed
}

function createStarterBots(now: number): BotRecord[] {
  const assistantId = 'bot-assistant'
  const reviewerId = 'bot-architect'
  const researcherId = 'bot-researcher'
  const scribeId = 'bot-scribe'
  return [
    {
      id: assistantId,
      name: BUTLER_NAME,
      kind: 'bot',
      mode: 'agent',
      canManageBots: true,
      description: BUTLER_DESCRIPTION,
      systemPrompt: BUTLER_SYSTEM_PROMPT,
      avatarColor: '#4d6bfe',
      avatarEmoji: '助',
      avatarPreset: 'orca',
      modelConfig: { source: 'dsh' },
      memberIds: [],
      createdAtMs: now,
      updatedAtMs: now - 500,
    },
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

export interface SaveSkillInput {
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
  skillIds?: string[]
  skillBindings?: SkillBinding[]
  deniedTools?: string[]
  permissionPreset?: BotRecord['permissionPreset'] | null
  canManageBots?: boolean
  roleMemory?: Partial<RoleMemoryConfig>
  channelMemory?: string
  useRoleMemory?: boolean
  roomMode?: RoomMode
  maxTurns?: number
  cwd?: string
  extraCwds?: string[]
  timeoutSec?: number | null
}

const MAX_SKILL_INSTRUCTIONS_CHARS = 24_000
const MAX_ROLE_MEMORY_CHARS = 16_000

function normalizeRoleMemory(raw?: Partial<RoleMemoryConfig>, prev?: RoleMemoryConfig): RoleMemoryConfig | undefined {
  if (raw === undefined) return prev
  const enabled = raw.enabled !== undefined ? Boolean(raw.enabled) : Boolean(prev?.enabled ?? false)
  const content = raw.content !== undefined ? String(raw.content).trim() : String(prev?.content ?? '').trim()
  if (content.length > MAX_ROLE_MEMORY_CHARS) {
    throw new CeteError(`Role memory must be ${MAX_ROLE_MEMORY_CHARS} characters or fewer.`, 'CETE_INVALID_ARGS')
  }
  if (!enabled && !content) return undefined
  return { enabled, content }
}

function historyPrefix(messages: MessageRecord[], count = messages.length): string {
  const hash = createHash('sha256')
  for (let i = 0; i < count; i++) hash.update(messages[i]!.id).update('\0')
  return hash.digest('hex')
}

interface HistorySummary {
  prefix?: string
  lastId?: string
  revision: string
  count: number
  preview?: string
  atMs?: number
}

export class CeteStore {
  private readonly dir: string
  private readonly botsFile: string
  private readonly skillsFile: string
  private readonly historyDir: string
  private readonly historySummaries = new Map<string, HistorySummary>()
  private readonly attachmentsDir: string
  private readonly attachmentsIndexFile: string
  private readonly workspacesDir: string

  constructor(dataDir: string, options?: { seedDefaults?: boolean }) {
    this.dir = resolve(dataDir)
    this.botsFile = join(this.dir, 'bots.json')
    this.skillsFile = join(this.dir, 'skills.json')
    this.historyDir = join(this.dir, 'history')
    this.attachmentsDir = join(this.dir, 'attachments')
    this.attachmentsIndexFile = join(this.attachmentsDir, 'index.json')
    this.workspacesDir = join(this.dir, 'workspaces')
    mkdirSync(this.historyDir, { recursive: true })
    mkdirSync(this.attachmentsDir, { recursive: true })

    withStoreLock(this.dir, () => {
      const seedStateFile = join(this.dir, 'seed-state.json')
      if (options?.seedDefaults !== false) {
        if (!existsSync(this.botsFile)) {
          atomicWriteJson(this.botsFile, createStarterBots(Date.now()))
          atomicWriteJson(seedStateFile, { assistantSeeded: true })
        } else {
          const bots = readJsonFile<BotRecord[]>(this.botsFile, [])
          let rosterChanged = migrateButlerBrand(bots)
          const seedState = readJsonFile<{ assistantSeeded?: boolean }>(seedStateFile, {})
          if (!seedState.assistantSeeded) {
            const hasAssistant = bots.some(b => b.id === 'bot-assistant' || b.canManageBots)
            if (!hasAssistant) {
              const assistant = createStarterBots(Date.now())[0]!
              assistant.updatedAtMs = Date.now()
              bots.unshift(assistant)
              rosterChanged = true
            }
          }
          if (rosterChanged) atomicWriteJson(this.botsFile, bots)
          if (!seedState.assistantSeeded) {
            atomicWriteJson(seedStateFile, { assistantSeeded: true })
          }
        }
      }
    })
  }

  get dataDir(): string {
    return this.dir
  }

  /**
   * Ensure and return the managed Cete working directory for a Bot or Room.
   * Used as the fallback working directory when no explicit `cwd` is configured.
   */
  ensureManagedWorkspaceDir(kind: BotKind, id: string): string {
    const safeId = id.replace(/[^A-Za-z0-9._-]/g, '_')
    const workspaceDir = join(this.workspacesDir, kind === 'room' ? 'rooms' : 'bots', safeId)
    mkdirSync(workspaceDir, { recursive: true })
    return workspaceDir
  }

  private readWorkspaceDirEntries(workspaceDir: string, isPrimary: boolean, previewOnly = false): {
    exists: boolean
    status: WorkspaceDirStatus
    files: WorkspaceFileEntry[]
  } {
    if (!isPrimary) {
      const check = inspectPhysicalDirectory(workspaceDir)
      if (!check.ok) {
        const status = check.reason === 'error' ? 'unreadable' : check.reason
        return { exists: status === 'not_dir' || status === 'symlink', status, files: [] }
      }
    }
    const IGNORED = new Set(['.git', 'node_modules', '.DS_Store', '.next', 'dist', '.cache'])
    const entries: WorkspaceFileEntry[] = []
    try {
      const raw = readdirSync(workspaceDir, { withFileTypes: true })
      for (const dirent of raw) {
        if (IGNORED.has(dirent.name)) continue
        if (previewOnly && (!dirent.isFile() || !isPreviewName(dirent.name))) continue
        const kind = dirent.isDirectory() ? 'dir' : 'file'
        let size: number | undefined
        if (kind === 'file') {
          try {
            const stat = statSync(join(workspaceDir, dirent.name))
            if (previewOnly && (stat.nlink !== 1 || !stat.size || stat.size > 256 * 1024)) continue
            size = stat.size
          } catch {
            if (previewOnly) continue
          }
        }
        entries.push({ name: dirent.name, kind, ...(size !== undefined ? { size } : {}) })
      }
      entries.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'dir' ? -1 : 1))
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code === 'ENOENT') return { exists: false, status: 'missing', files: [] }
      if (code === 'ENOTDIR') return { exists: true, status: 'not_dir', files: [] }
      return { exists: true, status: 'unreadable', files: [] }
    }
    return { exists: true, status: 'ok', files: entries.slice(0, previewOnly ? 256 : 60) }
  }

  listWorkspaceFiles(botId: string, previewOnly = false): WorkspaceFilesSnapshot {
    const bot = this.requireBot(botId)
    const customCwd = normalizeAndValidateCwd(bot.cwd)
    const isCustomCwd = Boolean(customCwd)
    const workspaceDir = customCwd ?? join(this.workspacesDir, bot.kind === 'room' ? 'rooms' : 'bots', bot.id.replace(/[^A-Za-z0-9._-]/g, '_'))
    const primary = this.readWorkspaceDirEntries(workspaceDir, true, previewOnly)
    // Chat links only need eligible files in the primary workspace, independent of the drawer limit.
    if (previewOnly) return { workspaceDir, isCustomCwd, ...primary }
    const extraCwds = normalizeExtraCwds(bot.extraCwds, workspaceDir)
    const extraDirs = extraCwds.map(dir => ({
      workspaceDir: dir,
      isCustomCwd: true,
      isPrimary: false,
      ...this.readWorkspaceDirEntries(dir, false),
    }))
    return {
      workspaceDir,
      isCustomCwd,
      ...primary,
      ...(extraDirs.length > 0 ? { extraDirs } : {}),
    }
  }

  listSkills(): SkillRecord[] {
    const raw = readJsonFile<SkillRecord[]>(this.skillsFile, [])
    return (Array.isArray(raw) ? raw : []).sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0))
  }

  getSkill(idOrName: string): SkillRecord | undefined {
    const wanted = String(idOrName || '').trim()
    if (!wanted) return undefined
    const skills = this.listSkills()
    const exact = skills.find(s => s.id === wanted || s.name === wanted)
    if (exact) return exact
    const lower = wanted.toLowerCase()
    return skills.find(s => s.name.toLowerCase() === lower)
  }

  requireSkill(idOrName: string): SkillRecord {
    const skill = this.getSkill(idOrName)
    if (!skill) {
      throw new CeteError(`Skill "${idOrName}" not found.`, 'CETE_NOT_FOUND')
    }
    return skill
  }

  saveSkill(input: SaveSkillInput): SkillRecord {
    return withStoreLock(this.dir, () => {
      const name = String(input.name || '').trim()
      if (!name) throw new CeteError('Skill name is required.', 'CETE_INVALID_ARGS')
      if (name.length > 80) throw new CeteError('Skill name must be 80 characters or fewer.', 'CETE_INVALID_ARGS')

      const description = String(input.description ?? '').trim()
      if (description.length > 200) {
        throw new CeteError('Skill description must be 200 characters or fewer.', 'CETE_INVALID_ARGS')
      }

      const instructions = String(input.instructions ?? '').trim()
      if (!instructions) throw new CeteError('Skill instructions are required.', 'CETE_INVALID_ARGS')
      if (instructions.length > MAX_SKILL_INSTRUCTIONS_CHARS) {
        throw new CeteError(
          `Skill instructions must be ${MAX_SKILL_INSTRUCTIONS_CHARS} characters or fewer.`,
          'CETE_INVALID_ARGS',
        )
      }

      const skills = this.listSkills()
      const existingIdx = input.id ? skills.findIndex(s => s.id === input.id) : -1
      const existing = existingIdx >= 0 ? skills[existingIdx] : undefined

      const duplicate = skills.find(s => s.name.toLowerCase() === name.toLowerCase() && s.id !== existing?.id)
      if (duplicate) {
        throw new CeteError(`A skill named "${name}" already exists.`, 'CETE_INVALID_ARGS')
      }

      const now = Date.now()
      const cleanList = (arr: unknown, maxItems = 24, maxLen = 120): string[] | undefined => {
        if (!Array.isArray(arr)) return undefined
        const out = [...new Set(arr.map(x => String(x ?? '').trim().slice(0, maxLen)).filter(Boolean))].slice(0, maxItems)
        return out.length > 0 ? out : undefined
      }
      const cleanInputs = (arr: unknown): SkillInput[] | undefined => {
        if (!Array.isArray(arr)) return undefined
        const out: SkillInput[] = []
        for (const item of arr) {
          if (!item || typeof item !== 'object') continue
          const nameVal = String((item as SkillInput).name ?? '').trim().slice(0, 80)
          if (!nameVal) continue
          const descVal = String((item as SkillInput).description ?? '').trim().slice(0, 200)
          out.push({
            name: nameVal,
            ...(descVal ? { description: descVal } : {}),
            ...((item as SkillInput).required ? { required: true } : {}),
          })
          if (out.length >= 16) break
        }
        return out.length > 0 ? out : undefined
      }
      const triggers = input.triggers !== undefined ? cleanList(input.triggers) : existing?.triggers
      const tags = input.tags !== undefined ? cleanList(input.tags, 16, 40) : existing?.tags
      const inputs = input.inputs !== undefined ? cleanInputs(input.inputs) : existing?.inputs
      const outputFormat = input.outputFormat !== undefined
        ? (String(input.outputFormat).trim().slice(0, 4000) || undefined)
        : existing?.outputFormat
      const validation = input.validation !== undefined ? cleanList(input.validation, 16, 240) : existing?.validation
      const requiredTools = input.requiredTools !== undefined ? cleanList(input.requiredTools, 16, 80) : existing?.requiredTools
      const source: SkillSource = input.source ?? existing?.source ?? 'manual'
      const version = existing ? (existing.version ?? 1) + 1 : 1
      let history: SkillVersionSnapshot[] | undefined = existing?.history ? [...existing.history] : undefined
      if (existing) {
        const snapshot: SkillVersionSnapshot = {
          version: existing.version ?? 1,
          name: existing.name,
          description: existing.description,
          instructions: existing.instructions,
          ...(existing.triggers ? { triggers: existing.triggers } : {}),
          ...(existing.tags ? { tags: existing.tags } : {}),
          ...(existing.inputs ? { inputs: existing.inputs } : {}),
          ...(existing.outputFormat ? { outputFormat: existing.outputFormat } : {}),
          ...(existing.validation ? { validation: existing.validation } : {}),
          ...(existing.requiredTools ? { requiredTools: existing.requiredTools } : {}),
          savedAtMs: existing.updatedAtMs,
        }
        history = [snapshot, ...(history ?? [])].slice(0, 10)
      }

      const saved: SkillRecord = {
        id: existing?.id ?? `skill-${randomUUID().slice(0, 8)}`,
        name,
        description,
        instructions,
        ...(triggers ? { triggers } : {}),
        ...(tags ? { tags } : {}),
        ...(inputs ? { inputs } : {}),
        ...(outputFormat ? { outputFormat } : {}),
        ...(validation ? { validation } : {}),
        ...(requiredTools ? { requiredTools } : {}),
        version,
        source,
        ...(history && history.length > 0 ? { history } : {}),
        createdAtMs: existing?.createdAtMs ?? now,
        updatedAtMs: now,
      }

      if (existingIdx >= 0) {
        skills[existingIdx] = saved
      } else {
        skills.unshift(saved)
      }
      atomicWriteJson(this.skillsFile, skills)
      return saved
    })
  }

  rollbackSkill(idOrName: string, targetVersion: number): SkillRecord {
    const existing = this.requireSkill(idOrName)
    const snap = (existing.history ?? []).find(h => h.version === targetVersion)
    if (!snap) {
      throw new CeteError(`Skill "${existing.name}" does not have saved version v${targetVersion}.`, 'CETE_NOT_FOUND')
    }
    return this.saveSkill({
      id: existing.id,
      name: snap.name,
      description: snap.description,
      instructions: snap.instructions,
      triggers: snap.triggers ?? [],
      tags: snap.tags ?? [],
      inputs: snap.inputs ?? [],
      outputFormat: snap.outputFormat ?? '',
      validation: snap.validation ?? [],
      requiredTools: snap.requiredTools ?? [],
      source: existing.source ?? 'manual',
    })
  }

  deleteSkill(idOrName: string): { deleted: SkillRecord } {
    return withStoreLock(this.dir, () => {
      const target = this.requireSkill(idOrName)
      const remaining = this.listSkills().filter(s => s.id !== target.id)
      atomicWriteJson(this.skillsFile, remaining)

      // Remove deleted skill from all bots' skillIds and skillBindings
      const bots = this.listBots()
      let botsChanged = false
      const updatedBots = bots.map((b) => {
        const hasInIds = Boolean(b.skillIds?.includes(target.id))
        const hasInBindings = Boolean(b.skillBindings?.some(sb => sb.skillId === target.id))
        if (hasInIds || hasInBindings) {
          botsChanged = true
          const next: BotRecord = { ...b }
          const nextIds = (b.skillIds ?? []).filter(sid => sid !== target.id)
          if (nextIds.length > 0) next.skillIds = nextIds
          else delete next.skillIds
          const nextBindings = (b.skillBindings ?? []).filter(sb => sb.skillId !== target.id)
          if (nextBindings.length > 0) next.skillBindings = nextBindings
          else delete next.skillBindings
          return next
        }
        return b
      })
      if (botsChanged) atomicWriteJson(this.botsFile, updatedBots)
      return { deleted: target }
    })
  }

  listBots(): BotRecord[] {
    const raw = readJsonFile<BotRecord[]>(this.botsFile, [])
    return (Array.isArray(raw) ? raw : []).sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0))
  }

  listPublicBots(): PublicBotRecord[] {
    return this.listBots().map((bot) => {
      const info = this.historySummary(bot.id)
      return toPublicBot(bot, { count: info.count, lastPreview: info.preview, lastAtMs: info.atMs })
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
    return withStoreLock(this.dir, () => {
      const bots = this.listBots()
      const saved = this.applyBotInput(bots, input)
      atomicWriteJson(this.botsFile, bots)
      return saved
    })
  }

  saveTeamDraft(draft: TeamDraft): BotRecord[] {
    return withStoreLock(this.dir, () => {
      if (!Array.isArray(draft?.roles) || draft.roles.length < 1 || draft.roles.length > 8) {
        throw new CeteError('A draft needs between one and eight roles.', 'CETE_INVALID_ARGS')
      }
      const bots = this.listBots()
      const roles = draft.roles.map(role => {
        if (!role || typeof role.name !== 'string' || typeof role.systemPrompt !== 'string' ||
            !role.systemPrompt.trim() || role.systemPrompt.length > 4000 ||
            (role.mode !== 'agent' && role.mode !== 'chat')) {
          throw new CeteError('Each role needs a name, description of its responsibilities, and an execution mode.', 'CETE_INVALID_ARGS')
        }
        return this.applyBotInput(bots, {
          kind: 'bot', name: role.name, description: role.description,
          mode: role.mode, systemPrompt: role.systemPrompt,
        })
      })
      const team = draft.name?.trim() ? this.applyBotInput(bots, {
        kind: 'room', name: draft.name, description: draft.description, roomMode: draft.roomMode,
        channelMemory: draft.channelMemory, memberIds: roles.map(role => role.id),
      }) : undefined
      atomicWriteJson(this.botsFile, bots)
      return team ? [...roles, team] : roles
    })
  }

  private applyBotInput(bots: BotRecord[], input: SaveBotInput): BotRecord {
    const name = String(input.name || '').trim()
    if (!name) throw new CeteError('Bot or room name is required.', 'CETE_INVALID_ARGS')
    if (name.length > 80) throw new CeteError('Bot or room name must be 80 characters or fewer.', 'CETE_INVALID_ARGS')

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
    const nativeAgent = mode === 'agent' && source === 'dsh'
    if (input.permissionPreset != null && (!nativeAgent ||
      !['read-only', 'workspace-write', 'danger-full-access', 'auto'].includes(input.permissionPreset))) {
      throw new CeteError('仅原生 Agent 支持有效的 DSH 执行权限预设。', 'CETE_INVALID_ARGS')
    }
    const permissionPreset = input.permissionPreset === undefined ? existing?.permissionPreset : input.permissionPreset
    if (source !== 'dsh' && source !== 'custom') {
      throw new CeteError(`Invalid model source "${String(source)}".`, 'CETE_INVALID_ARGS')
    }

    const baseUrl = (nextModelInput.baseUrl ?? prevModel.baseUrl ?? '').trim()
    const endpoint = customModelEndpoint(baseUrl)
    if (source === 'custom' && baseUrl && !endpoint) {
      throw new CeteError('Custom model URL must be a valid HTTP(S) URL without credentials or a fragment.', 'CETE_INVALID_ARGS')
    }
    const sameEndpoint = Boolean(endpoint) && endpoint === customModelEndpoint(prevModel.baseUrl)
      && source === 'custom' && prevModel.source === 'custom'
    let apiKey = sameEndpoint ? prevModel.apiKey : undefined
    const providedEnv = nextModelInput.apiKeyEnv?.trim()
    const apiKeyEnv = source === 'custom' && endpoint
      ? (sameEndpoint ? providedEnv ?? prevModel.apiKeyEnv : providedEnv === prevModel.apiKeyEnv ? undefined : providedEnv)
      : undefined
    if (nextModelInput.clearApiKey) {
      apiKey = undefined
    } else if (source === 'custom' && endpoint && typeof nextModelInput.apiKey === 'string' && nextModelInput.apiKey.trim().length > 0) {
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
      ...(baseUrl ? { baseUrl } : {}),
      ...(apiKeyEnv ? { apiKeyEnv } : {}),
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
    const color = String(input.avatarColor || existing?.avatarColor || pickFreshAvatarColor(kind, bots)).trim()
    const emoji = String(input.avatarEmoji || existing?.avatarEmoji || name.slice(0, 1).toUpperCase()).trim().slice(0, 4)
    let avatarPreset = existing?.avatarPreset ?? ''
    if (input.avatarPreset !== undefined) {
      avatarPreset = normalizeAvatarPreset(input.avatarPreset)
    } else if (!existing) {
      const namedPreset = kind === 'bot' ? namedCreaturePreset(name) : undefined
      avatarPreset = namedPreset ?? pickFreshAvatarPreset(kind, bots)
    }
    let skillBindings: SkillBinding[] = []
    if (kind === 'bot') {
      if (input.skillBindings !== undefined) {
        const seen = new Set<string>()
        for (const sb of input.skillBindings) {
          const sid = String(sb?.skillId ?? '').trim()
          if (!sid || seen.has(sid)) continue
          seen.add(sid)
          const modeVal = sb.mode === 'always' || sb.mode === 'manual' ? sb.mode : 'auto'
          skillBindings.push({ skillId: sid, mode: modeVal })
        }
      } else if (input.skillIds !== undefined) {
        // Legacy callers passing skillIds preserve existing binding mode or default to 'always' for backward compatibility
        const prevModes = new Map(normalizeSkillBindings(existing ?? {}).map(b => [b.skillId, b.mode]))
        const ids = [...new Set(input.skillIds.map(s => String(s).trim()).filter(Boolean))]
        skillBindings = ids.map(sid => ({ skillId: sid, mode: prevModes.get(sid) ?? 'always' }))
      } else if (existing) {
        skillBindings = normalizeSkillBindings(existing)
      }
    }
    const skillIds = skillBindings.map(b => b.skillId)

    if (kind === 'bot' && skillIds.length > 0) {
      const knownSkills = new Set(this.listSkills().map(s => s.id))
      for (const sid of skillIds) {
        if (!knownSkills.has(sid)) {
          throw new CeteError(`Assigned skill "${sid}" does not exist in the Cete skill library.`, 'CETE_INVALID_ARGS')
        }
      }
    }

    const deniedTools = kind === 'bot'
      ? [...new Set((input.deniedTools ?? existing?.deniedTools ?? []).map(s => String(s).trim()).filter(s => s.length > 0 && s.length <= 120))]
      : []
    const cwd = input.cwd !== undefined
      ? normalizeAndValidateCwd(input.cwd)
      : existing?.cwd
    const extraCwds = input.extraCwds !== undefined
      ? normalizeAndValidateExtraCwds(input.extraCwds, cwd, existing?.extraCwds)
      : normalizeExtraCwds(existing?.extraCwds, cwd)
    const roleMemory = kind === 'bot'
      ? normalizeRoleMemory(input.roleMemory, existing?.roleMemory)
      : undefined
    const channelMemory = kind === 'room'
      ? String(input.channelMemory !== undefined ? input.channelMemory : (existing?.channelMemory ?? '')).trim().slice(0, 8000)
      : ''
    const useRoleMemory = kind === 'room'
      ? (input.useRoleMemory !== undefined ? Boolean(input.useRoleMemory) : (existing?.useRoleMemory !== false))
      : undefined
    const rawRoomMode = input.roomMode ?? existing?.roomMode ?? 'relay'
    if (kind === 'room' && rawRoomMode !== 'once' && rawRoomMode !== 'relay' && rawRoomMode !== 'roundtable' && rawRoomMode !== 'coordinator') {
      throw new CeteError(`Invalid roomMode "${String(rawRoomMode)}"; expected "once", "relay", "roundtable", or "coordinator".`, 'CETE_INVALID_ARGS')
    }
    const rawMaxTurns = input.maxTurns ?? existing?.maxTurns ?? 8
    const maxTurns = Math.min(Math.max(Math.round(Number(rawMaxTurns) || 8), 1), 16)
    const rawTimeoutSec = input.timeoutSec !== undefined
      ? (input.timeoutSec === null || input.timeoutSec === 0 || String(input.timeoutSec).trim() === '' ? undefined : Number(input.timeoutSec))
      : existing?.timeoutSec
    const timeoutSec = rawTimeoutSec !== undefined && Number.isFinite(rawTimeoutSec) && rawTimeoutSec > 0
      ? Math.min(Math.max(Math.round(rawTimeoutSec), 10), 1800)
      : undefined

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
      ...(kind === 'bot' && skillIds.length > 0 ? { skillIds, skillBindings } : {}),
      ...(kind === 'bot' && deniedTools.length > 0 ? { deniedTools } : {}),
      ...(nativeAgent && permissionPreset ? { permissionPreset } : {}),
      ...(kind === 'bot' && (input.canManageBots ?? existing?.canManageBots) ? { canManageBots: true } : {}),
      ...(kind === 'bot' && roleMemory ? { roleMemory } : {}),
      ...(kind === 'room' ? { roomMode: rawRoomMode, maxTurns, useRoleMemory, ...(channelMemory ? { channelMemory } : {}) } : {}),
      ...(cwd ? { cwd } : {}),
      ...(extraCwds.length > 0 ? { extraCwds } : {}),
      ...(timeoutSec !== undefined ? { timeoutSec } : {}),
      createdAtMs: existing?.createdAtMs ?? now,
      updatedAtMs: now,
    }

    if (existingIdx >= 0) {
      bots[existingIdx] = saved
    } else {
      bots.unshift(saved)
    }
    return saved
  }

  deleteBot(idOrName: string, options?: { deleteWorkspace?: boolean; assertIdle?: (id: string) => void }): { deleted: BotRecord; workspaceRemoved: boolean } {
    const bot = this.requireBot(idOrName)
    return this.withIdleConversation(bot.id, () => {
      const target = this.requireBot(bot.id)
      options?.assertIdle?.(target.id)
      const remaining = this.listBots()
        .filter(b => b.id !== target.id)
        .map(b => b.kind === 'room'
          ? { ...b, memberIds: b.memberIds.filter(mid => mid !== target.id) }
          : b)
      atomicWriteJson(this.botsFile, remaining)
      this.historySummaries.delete(target.id)
      try { rmSync(this.historySummaryPath(target.id), { force: true }) } catch {}
      this.clearCompaction(target.id)
      const histFile = this.historyPath(target.id)
      if (existsSync(histFile)) {
        try { unlinkSync(histFile) } catch {}
      }
      let workspaceRemoved = false
      if (options?.deleteWorkspace) {
        const safeId = target.id.replace(/[^A-Za-z0-9._-]/g, '_')
        const managedDir = join(this.workspacesDir, target.kind === 'room' ? 'rooms' : 'bots', safeId)
        if (existsSync(managedDir)) {
          try {
            rmSync(managedDir, { recursive: true, force: true })
            workspaceRemoved = true
          } catch {}
        }
      }
      return { deleted: target, workspaceRemoved }
    })
  }

  cleanupStorage(options: {
    clearHistory?: boolean
    clearAttachments?: boolean
    clearWorkspaces?: boolean
  }): { historyCleared: number; attachmentsCleared: number; workspacesCleared: number } {
    let historyCleared = 0
    let attachmentsCleared = 0
    let workspacesCleared = 0

    if (options.clearHistory) {
      for (const bot of this.listBots()) {
        const count = this.getMessageCount(bot.id)
        if (count > 0) {
          this.clearMessages(bot.id)
          historyCleared += count
        }
      }
    }

    if (options.clearAttachments) {
      withStoreLock(this.dir, () => {
        const index = this.readAttachmentIndex()
        attachmentsCleared = Object.keys(index).length
        if (existsSync(this.attachmentsDir)) {
          for (const entry of readdirSync(this.attachmentsDir)) {
            if (entry === 'index.json') continue
            try { rmSync(join(this.attachmentsDir, entry), { recursive: true, force: true }) } catch {}
          }
        }
        atomicWriteJson(this.attachmentsIndexFile, {})
      })
    }

    if (options.clearWorkspaces) {
      for (const sub of ['bots', 'rooms'] as const) {
        const base = join(this.workspacesDir, sub)
        if (!existsSync(base)) continue
        for (const entry of readdirSync(base)) {
          try {
            rmSync(join(base, entry), { recursive: true, force: true })
            workspacesCleared += 1
          } catch {}
        }
      }
    }

    return { historyCleared, attachmentsCleared, workspacesCleared }
  }

  private historyPath(botId: string): string {
    const safeId = botId.replace(/[^A-Za-z0-9._-]/g, '_')
    return join(this.historyDir, `${safeId}.json`)
  }

  historyRevision(botId: string): string | undefined {
    return fileRevision(this.historyPath(botId))
  }

  readAllMessages(botId: string): MessageRecord[] {
    const raw = readJsonFile<MessageRecord[]>(this.historyPath(botId), [])
    return Array.isArray(raw) ? raw : []
  }

  private historySummaryPath(botId: string): string {
    return join(this.historyDir, '.summary', basename(this.historyPath(botId)))
  }

  private persistHistorySummary(botId: string, revision: string, messages: MessageRecord[]): HistorySummary {
    const last = messages.at(-1)
    const summary = { revision, prefix: historyPrefix(messages), lastId: last?.id, count: messages.length, preview: last ? markdownPreview(last.text) : undefined, atMs: last?.timestampMs }
    this.historySummaries.set(botId, summary)
    try { atomicWriteJson(this.historySummaryPath(botId), summary) } catch {
      // The original history is authoritative and remains usable without its index.
    }
    return summary
  }

  private historySummary(botId: string): HistorySummary {
    const revision = fileRevision(this.historyPath(botId))
    if (!revision) return { revision: '', count: 0 }
    const cached = this.historySummaries.get(botId)
    if (cached?.revision === revision) return cached
    let disk: HistorySummary | null = null
    try { disk = readJsonFile<HistorySummary | null>(this.historySummaryPath(botId), null) } catch { /* Rebuild the derived index. */ }
    if (disk?.revision === revision && disk.prefix && Number.isSafeInteger(disk.count) && disk.count >= 0 &&
        (disk.preview === undefined || typeof disk.preview === 'string') &&
        (disk.atMs === undefined || Number.isFinite(disk.atMs))) {
      this.historySummaries.set(botId, disk)
      return disk
    }
    return this.persistHistorySummary(botId, revision, this.readAllMessages(botId))
  }

  searchHistory(query: string, botId?: string): HistorySearchHit[] {
    const needle = query.trim().slice(0, 200).toLocaleLowerCase()
    if (!needle) return []
    const bots = botId ? [this.requireBot(botId)] : this.listBots()
    const hits: HistorySearchHit[] = []
    for (const bot of bots) {
      let count = 0
      for (const message of this.readAllMessages(bot.id).reverse()) {
        const offset = message.text.toLocaleLowerCase().indexOf(needle)
        if (offset < 0) continue
        hits.push({
          botId: bot.id, botName: bot.name, messageId: message.id, seq: message.seq,
          snippet: message.text.slice(Math.max(0, offset - 32), offset + needle.length + 100),
          timestampMs: message.timestampMs,
        })
        if (++count >= 50) break
      }
    }
    return hits.sort((a, b) => b.timestampMs - a.timestampMs || b.seq - a.seq).slice(0, 50)
  }

  getResumeContext(botId: string, messageId: string) {
    const history = this.readAllMessages(botId)
    const targetIdx = history.findIndex(m => m.id === messageId)
    if (targetIdx < 0) {
      throw new CeteError(`Message "${messageId}" not found for resume.`, 'CETE_NOT_FOUND')
    }
    const failedMsg = history[targetIdx]!
    if (failedMsg.role !== 'bot') {
      throw new CeteError('Can only resume from a bot reply message.', 'CETE_INVALID_ARGS')
    }
    const checkpoint = failedMsg.resumeContext
    const preceding = checkpoint
      ? history.slice(0, targetIdx).filter(message => message.seq < checkpoint.beforeSeq ||
        (message.role === 'bot' && checkpoint.replyIds?.includes(message.id)))
      : history.slice(0, targetIdx)
    const prevUser = preceding.findLast(message =>
      message.role === 'user' && (!checkpoint || message.id === checkpoint.userMessageId),
    )
    if (!prevUser) {
      throw new CeteError('No preceding user message found for resume.', 'CETE_INVALID_ARGS')
    }
    return {
      failedMsg,
      prevUser,
      preceding,
      resumeContext: checkpoint ?? { userMessageId: prevUser.id, beforeSeq: failedMsg.seq },
    }
  }

  getMessageCount(botId: string): number {
    return this.historySummary(botId).count
  }

  /**
   * Locate a specific messageId anywhere in a conversation's stored history and return
   * a slice ending at that message (up to `maxBefore` preceding messages).
   * Returns `undefined` when the messageId does not exist.
   */
  getMessagesAround(botId: string, messageId: string, maxBefore = 60): MessageRecord[] | undefined {
    const cleanId = String(messageId ?? '').trim()
    if (!cleanId) return undefined
    const all = this.readAllMessages(botId)
    const idx = all.findIndex(m => m.id === cleanId)
    if (idx < 0) return undefined
    const start = Math.max(0, idx - Math.max(0, maxBefore))
    return all.slice(start, idx + 1)
  }

  getMessages(botId: string, options?: { limit?: number; afterSeq?: number; beforeSeq?: number; maxChars?: number }): MessageRecord[] {
    return this.getMessagePage(botId, options).messages
  }

  getMessagePage(botId: string, options?: { prefix?: string; cursorId?: string; limit?: number; afterSeq?: number; beforeSeq?: number; maxChars?: number }) {
    if (options?.cursorId && !options.beforeSeq) {
      const summary = this.historySummary(botId)
      if (summary.lastId === options.cursorId && (!options.prefix || options.prefix === summary.prefix)) {
        return { messages: [], hasMore: false, reset: false, prefix: summary.prefix }
      }
    }
    const all = this.readAllMessages(botId)
    const cursorIndex = options?.cursorId ? all.findIndex(m => m.id === options.cursorId) : -1
    const cursor = all[cursorIndex]
    const reset = Boolean(options?.cursorId && (!cursor ||
      (options.prefix && options.prefix !== historyPrefix(all, cursorIndex + 1))))
    const prefix = historyPrefix(all)
    const afterSeq = reset ? 0 : cursor && !options?.beforeSeq ? cursor.seq : Number(options?.afterSeq || 0)
    const beforeSeq = reset ? Infinity : options?.beforeSeq || Infinity
    const filtered = afterSeq > 0 || beforeSeq < Infinity
      ? all.filter(m => m.seq > afterSeq && m.seq < beforeSeq)
      : all
    const limit = Math.min(Math.max(Math.trunc(Number(options?.limit || 50)), 1), 200)
    const hasMore = filtered.length > limit
    const sliced = filtered.slice(-limit)
    const maxChars = Number(options?.maxChars || 0)
    if (maxChars > 0) {
      return { hasMore, prefix, reset, messages: sliced.map(m => ({
        ...m,
        text: m.text.length > maxChars ? `${m.text.slice(0, maxChars)}…` : m.text,
      })) }
    }
    return { messages: sliced, hasMore, prefix, reset: reset || Boolean(cursor && !options?.beforeSeq && hasMore) }
  }

  appendMessage(
    botId: string,
    msg: Omit<MessageRecord, 'seq' | 'id' | 'timestampMs'> & { id?: string; timestampMs?: number },
    options?: { replaceMessageId?: string },
  ): MessageRecord {
    return withStoreLock(this.dir, () => {
      const all = this.readAllMessages(botId)
      const nextSeq = (all.at(-1)?.seq ?? 0) + 1
      const replaceIndex = options?.replaceMessageId === undefined
        ? -1
        : all.findIndex(message => message.id === options.replaceMessageId)
      if (options?.replaceMessageId !== undefined && replaceIndex < 0) {
        throw new CeteError(`Message "${options.replaceMessageId}" not found for resume.`, 'CETE_NOT_FOUND')
      }
      const record: MessageRecord = {
        seq: nextSeq,
        id: msg.id ?? `msg-${randomUUID().slice(0, 12)}`,
        role: msg.role,
        ...(msg.reviewTaskId ? { reviewTaskId: msg.reviewTaskId } : {}),
        ...(msg.reviewTaskId && msg.reviewLimited ? { reviewLimited: true } : {}),
        ...(msg.reviewerBotId ? { reviewerBotId: msg.reviewerBotId } : {}),
        ...(msg.senderId ? { senderId: msg.senderId } : {}),
        ...(msg.senderName ? { senderName: msg.senderName } : {}),
        ...(msg.senderColor ? { senderColor: msg.senderColor } : {}),
        ...(msg.senderAvatar ? { senderAvatar: msg.senderAvatar } : {}),
        ...(msg.replyToBotId ? { replyToBotId: msg.replyToBotId } : {}),
        ...(msg.replyToBotName ? { replyToBotName: msg.replyToBotName } : {}),
        ...(msg.mentionedBotNames && msg.mentionedBotNames.length > 0 ? { mentionedBotNames: msg.mentionedBotNames } : {}),
        ...(typeof msg.round === 'number' && msg.round > 0 ? { round: msg.round } : {}),
        ...(msg.resumeContext ? { resumeContext: msg.resumeContext } : {}),
        ...(msg.handoffObjective ? { handoffObjective: msg.handoffObjective } : {}),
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
        ...(msg.explicitSkillIds && msg.explicitSkillIds.length > 0 ? { explicitSkillIds: msg.explicitSkillIds } : {}),
        ...(msg.sharedDecisionRefs?.length ? { sharedDecisionRefs: msg.sharedDecisionRefs } : {}),
        ...(msg.contextTrace ? { contextTrace: msg.contextTrace } : {}),
        status: msg.status,
        ...(msg.abortedReason ? { abortedReason: msg.abortedReason } : {}),
        ...(msg.error ? { error: msg.error } : {}),
        timestampMs: msg.timestampMs ?? Date.now(),
      }
      if (replaceIndex >= 0) {
        // Keep the original reply visible until the new history is ready to commit.
        const replaced = all[replaceIndex]!
        const compacted = this.getCompaction(botId)
        if (compacted && replaced.seq <= compacted.upToSeq) this.clearCompaction(botId)
        all.splice(replaceIndex, 1)
      }
      all.push(record)
      // Keep up to 1000 messages per bot/room on disk to avoid unbounded growth
      const trimmed = all.length > 1000 ? all.slice(-1000) : all
      const revision = atomicWriteJson(this.historyPath(botId), trimmed, true)
      if (revision) this.persistHistorySummary(botId, revision, trimmed)

      // History is already committed. A roster timestamp failure cannot undo it.
      try {
        const bots = this.listBots()
        const idx = bots.findIndex(b => b.id === botId)
        if (idx >= 0 && bots[idx]) {
          bots[idx] = { ...bots[idx]!, updatedAtMs: record.timestampMs }
          atomicWriteJson(this.botsFile, bots)
        }
      } catch (error) {
        console.warn('[cete] could not update conversation timestamp', botId, error instanceof Error ? error.name : 'unknown')
      }
      return record
    })
  }

  private compactionPath(botId: string): string {
    return join(this.historyDir, `${botId.replace(/[^a-zA-Z0-9_-]/g, '_')}.compaction.json`)
  }

  getCompaction(botId: string): CompactionSummary | null {
    const raw = readJsonFile<CompactionSummary | null>(this.compactionPath(botId), null)
    if (!raw || typeof raw.summary !== 'string' || !Number.isFinite(raw.upToSeq)) return null
    return raw
  }

  getCompactionWindow(botId: string, keepRecent: number, beforeSeq = Infinity) {
    const revision = this.historyRevision(botId)
    const existing = this.getCompaction(botId)
    const candidates = this.readAllMessages(botId)
      .filter(message => message.seq < beforeSeq && message.seq > (existing?.upToSeq ?? 0))
      .slice(0, -keepRecent)
      .filter(message => message.status === 'done' || message.text.trim())
    return { revision, existing, candidates }
  }

  commitCompaction(botId: string, revision: string | undefined, record: CompactionSummary, count: number) {
    return withStoreLock(this.dir, () => {
      const current = this.getCompaction(botId)
      if (this.historyRevision(botId) !== revision || (current?.upToSeq ?? 0) >= record.upToSeq) {
        return { compaction: current, summarizedNow: 0 }
      }
      return { compaction: this.saveCompaction(botId, record), summarizedNow: count }
    })
  }

  saveCompaction(botId: string, record: CompactionSummary): CompactionSummary {
    const clean: CompactionSummary = {
      upToSeq: Math.max(0, Math.floor(record.upToSeq)),
      summarizedCount: Math.max(0, Math.floor(record.summarizedCount)),
      summary: String(record.summary || '').trim(),
      updatedAtMs: record.updatedAtMs || Date.now(),
    }
    atomicWriteJson(this.compactionPath(botId), clean)
    return clean
  }

  clearCompaction(botId: string): void {
    rmSync(this.compactionPath(botId), { force: true })
  }

  claimConversation(botId: string): () => void {
    const release = tryClaimConversation(this.dir, botId)
    if (!release) throw new CeteError(`A run or history operation is already active for "${botId}".`, 'CETE_RUN_ACTIVE')
    return release
  }

  claimRun(botId: string) {
    const release = this.claimConversation(botId)
    let active = true
    return {
      removePassedReply: (messageId: string) => {
        if (!active) throw new Error('Conversation claim already released')
        // The run already owns the conversation lock. Only serialize the history write.
        withStoreLock(this.dir, () => this.deleteMessageLocked(botId, messageId, false))
      },
      release() {
        active = false
        release()
      },
    }
  }

  isConversationBusy(botId: string): boolean {
    const release = tryClaimConversation(this.dir, botId)
    if (!release) return true
    release()
    return false
  }

  private withIdleConversation<T>(botId: string, write: () => T): T {
    const release = this.claimConversation(botId)
    try {
      return withStoreLock(this.dir, write)
    } finally {
      release()
    }
  }

  clearMessages(botId: string): { cleared: number } {
    botId = this.requireBot(botId).id
    return this.withIdleConversation(botId, () => {
      this.requireBot(botId)
      const count = this.getMessageCount(botId)
      const revision = atomicWriteJson(this.historyPath(botId), [], true)
      if (revision) this.persistHistorySummary(botId, revision, [])
      this.clearCompaction(botId)
      return { cleared: count }
    })
  }

  deleteMessage(botId: string, messageId: string, options?: { truncateAfter?: boolean }): { deletedCount: number; remaining: number } {
    botId = this.requireBot(botId).id
    return this.withIdleConversation(botId, () => this.deleteMessageLocked(botId, messageId, !!options?.truncateAfter))
  }

  private deleteMessageLocked(botId: string, messageId: string, truncateAfter: boolean) {
    this.requireBot(botId)
    const cleanId = String(messageId || '').trim()
    if (!cleanId) throw new CeteError('Message id is required.', 'CETE_INVALID_ARGS')
    const all = this.readAllMessages(botId)
    const idx = all.findIndex(m => m.id === cleanId)
    if (idx < 0) throw new CeteError(`Message "${cleanId}" not found.`, 'CETE_NOT_FOUND')
    const next = truncateAfter ? all.slice(0, idx) : [...all.slice(0, idx), ...all.slice(idx + 1)]
    const compacted = this.getCompaction(botId)
    if (compacted && all[idx]!.seq <= compacted.upToSeq) this.clearCompaction(botId)
    const deletedCount = all.length - next.length
    const revision = atomicWriteJson(this.historyPath(botId), next, true)
    if (revision) this.persistHistorySummary(botId, revision, next)
    return { deletedCount, remaining: next.length }
  }

  /**
   * Read-only projection of a bot's own durable replies across existing team rooms.
   * Canonical messages remain in each room's history; never includes internal DMs or tool steps.
   */
  getBotTeamActivity(
    botId: string,
    options?: { limit?: number },
  ): { bot: BotRecord; items: BotTeamActivityItem[]; total: number; hasMore: boolean } {
    const bot = this.requireBot(botId)
    if (bot.kind !== 'bot') {
      throw new CeteError('Team activity is only available for bots, not rooms.', 'CETE_INVALID_ARGS')
    }
    const rawLimit = Number(options?.limit)
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.max(Math.floor(rawLimit), 1), 100) : 50
    const rooms = this.listBots().filter(b => b.kind === 'room')

    const collected: BotTeamActivityItem[] = []
    for (const room of rooms) {
      const isCurrentMember = room.memberIds.includes(bot.id)
      const roomMessages = this.readAllMessages(room.id)
      for (const msg of roomMessages) {
        if (msg.role !== 'bot') continue
        if (msg.dmFromBotId || msg.dmFromBotName) continue

        if (msg.senderId === bot.id) {
          collected.push({
            roomId: room.id,
            roomName: room.name,
            roomColor: room.avatarColor,
            ...(room.avatarPreset ? { roomAvatar: room.avatarPreset } : {}),
            isCurrentMember,
            messageId: msg.id,
            seq: msg.seq,
            text: msg.text,
            ...(msg.replyToBotName ? { replyToBotName: msg.replyToBotName } : {}),
            ...(msg.mentionedBotNames && msg.mentionedBotNames.length > 0 ? { mentionedBotNames: [...msg.mentionedBotNames] } : {}),
            ...(typeof msg.round === 'number' && msg.round > 0 ? { round: msg.round } : {}),
            ...(msg.modelUsed ? { modelUsed: msg.modelUsed } : {}),
            ...(msg.modeUsed ? { modeUsed: msg.modeUsed } : {}),
            ...(typeof msg.durationMs === 'number' && msg.durationMs > 0 ? { durationMs: msg.durationMs } : {}),
            status: msg.status,
            ...(msg.abortedReason ? { abortedReason: msg.abortedReason } : {}),
            ...(msg.error ? { error: msg.error } : {}),
            timestampMs: msg.timestampMs,
          })
          continue
        }

        // Also surface transparent in-room cete_dm delegations targeting this bot
        if (Array.isArray(msg.steps) && msg.steps.length > 0) {
          for (const step of msg.steps) {
            if (step.name !== 'cete_dm') continue
            if (step.dmTargetId !== bot.id) continue
            const replyText = String(step.resultPreview || '').replace(/^\[私信回复\s*·\s*[^\]]+\]:\s*/u, '').trim()
            let dmPrompt = ''
            try {
              const parsed = JSON.parse(step.argsPreview) as { message?: string }
              dmPrompt = String(parsed.message || '').trim()
            } catch {}
            collected.push({
              roomId: room.id,
              roomName: room.name,
              roomColor: room.avatarColor,
              ...(room.avatarPreset ? { roomAvatar: room.avatarPreset } : {}),
              isCurrentMember,
              messageId: `${msg.id}:dm:${step.callId}`,
              seq: msg.seq,
              text: replyText,
              viaDm: true,
              ...(dmPrompt ? { dmPrompt } : {}),
              ...(msg.senderName ? { replyToBotName: msg.senderName } : {}),
              ...(typeof step.endedAtMs === 'number' && step.endedAtMs > step.startedAtMs ? { durationMs: step.endedAtMs - step.startedAtMs } : {}),
              status: step.status === 'error' ? 'error' : 'done',
              timestampMs: step.endedAtMs ?? step.startedAtMs ?? msg.timestampMs,
            })
          }
        }
      }
    }

    collected.sort((a, b) => {
      if (b.timestampMs !== a.timestampMs) return b.timestampMs - a.timestampMs
      if (b.seq !== a.seq) return b.seq - a.seq
      const roomCmp = a.roomId.localeCompare(b.roomId)
      if (roomCmp !== 0) return roomCmp
      return a.messageId.localeCompare(b.messageId)
    })

    const total = collected.length
    const items = collected.slice(0, limit)
    return {
      bot,
      items,
      total,
      hasMore: total > items.length,
    }
  }

  private readAttachmentIndex(): Record<string, AttachmentRecord> {
    const raw = readJsonFile<Record<string, AttachmentRecord>>(this.attachmentsIndexFile, {})
    return raw && typeof raw === 'object' ? raw : {}
  }

  saveAttachmentBuffer(fileName: string, buffer: Buffer, maxBytes: number): AttachmentRecord {
    return withStoreLock(this.dir, () => {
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
    })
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
    const rel = relative(this.attachmentsDir, filePath)
    if (!rel || rel.startsWith('..') || isAbsolute(rel) || !existsSync(filePath)) return undefined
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
