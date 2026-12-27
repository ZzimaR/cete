import { historyTarget, legacySessionId, type SessionAccess, type SessionProject, type CreateSessionInput, type HistoryTarget, type SessionListItem, type SessionRecord } from '../shared/sessions/catalog.ts'
import { openCatalog, openHistory, rejectLinks, removeHistory, sessionDirectory } from './session-files.ts'
import type { HistoryPageOptions, MessageInput, SessionHistory } from '../shared/sessions/history.ts'
import { starters } from '../shared/starters.ts'
import { imageName, isPreviewName } from '../shared/workspacePreview.ts'
import { inspectPhysicalDirectory } from './workspace-paths.ts'
import { AvatarPhotos } from './avatars.ts'
import { atomicWriteJson, readJsonFile, tryClaimConversation, withStoreLock } from './persistence.ts'
import { customModelEndpoint } from './custom-model.ts'
import { createHash, randomUUID } from 'node:crypto'
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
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
  FailedConversation,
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

/** Keep grants attached to paths across removal, promotion or edits from an older client. */
function writableDirectories(input: string[] | undefined, existing: BotRecord | undefined,
  cwd: string | undefined, extra: string[]): string[] | undefined {
  if (input === undefined && (!existing || (existing.workspaceWriteCwds === undefined && existing.cwd === cwd))) return
  const roots = [...(cwd ? [cwd] : []), ...extra]
  const key = (path: string) => process.platform === 'win32' ? path.toLowerCase() : path
  const requested = input === undefined
    ? existing?.workspaceWriteCwds ?? (existing?.cwd ? [existing.cwd] : [])
    : input
  if (!Array.isArray(requested) || requested.length > MAX_EXTRA_CWDS + 1) {
    throw new CeteError('Invalid workspace write grants.', 'CETE_INVALID_ARGS')
  }
  const granted = new Set<string>()
  for (const raw of requested) {
    const path = typeof raw === 'string' && normalizeAndValidateCwd(raw)
    if (!path || !roots.some(root => key(root) === key(path))) {
      if (input !== undefined) throw new CeteError('Write access requires a configured working directory.', 'CETE_INVALID_ARGS')
      continue
    }
    granted.add(key(path))
  }
  return roots.filter(root => granted.has(key(root)))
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

export { markdownPreview } from '../shared/sessions/history.ts'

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
    ...(bot.workspaceWriteCwds ? { workspaceWriteCwds: [...bot.workspaceWriteCwds] } : {}),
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

function createButler(now: number, desktop: boolean): BotRecord {
  return {
    id: 'bot-assistant', name: BUTLER_NAME, kind: 'bot', mode: 'agent', canManageBots: true,
    description: BUTLER_DESCRIPTION,
    systemPrompt: desktop ? BUTLER_SYSTEM_PROMPT.replaceAll('DeepSeek Harness', 'Cete Desktop') : BUTLER_SYSTEM_PROMPT,
    avatarColor: '#4d6bfe', avatarEmoji: '助', avatarPreset: 'orca',
    modelConfig: { source: 'dsh' }, memberIds: [], createdAtMs: now, updatedAtMs: now,
  }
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
  /** A new photo as base64. It takes the place of `avatarPreset`. */
  avatarPhoto?: string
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
  workspaceWriteCwds?: string[]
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

export class CeteStore {
  private readonly dir: string
  private readonly botsFile: string
  readonly photos: AvatarPhotos
  private readonly skillsFile: string
  private readonly historyDir: string
  private readonly histories = new Map<string, SessionHistory>()
  private readonly failures = new Map<string, { updatedAtMs: number; checkedAtMs: number; items: FailedConversation[] }>()
  private readonly attachmentsDir: string
  private readonly attachmentsIndexFile: string
  private readonly workspacesDir: string
  readonly physicalDataDir: string

  private readonly desktop: boolean

  constructor(dataDir: string, options?: { seedDefaults?: boolean; desktop?: boolean }) {
    this.desktop = options?.desktop === true
    this.dir = resolve(dataDir)
    this.botsFile = join(this.dir, 'bots.json')
    this.photos = new AvatarPhotos(this.dir)
    this.skillsFile = join(this.dir, 'skills.json')
    this.historyDir = join(this.dir, 'history')
    this.attachmentsDir = join(this.dir, 'attachments')
    this.attachmentsIndexFile = join(this.attachmentsDir, 'index.json')
    this.workspacesDir = join(this.dir, 'workspaces')
    mkdirSync(this.historyDir, { recursive: true })
    mkdirSync(this.attachmentsDir, { recursive: true })
    this.physicalDataDir = realpathSync.native(this.dir)

    withStoreLock(this.dir, () => {
      const seedStateFile = join(this.dir, 'seed-state.json')
      if (options?.seedDefaults !== false) {
        if (!existsSync(this.botsFile)) {
          atomicWriteJson(this.botsFile, [createButler(Date.now(), this.desktop)])
          atomicWriteJson(seedStateFile, { assistantSeeded: true })
        } else {
          const bots = readJsonFile<BotRecord[]>(this.botsFile, [])
          let rosterChanged = migrateButlerBrand(bots)
          const seedState = readJsonFile<{ assistantSeeded?: boolean }>(seedStateFile, {})
          if (!seedState.assistantSeeded) {
            const hasAssistant = bots.some(b => b.id === 'bot-assistant' || b.canManageBots)
            if (!hasAssistant) {
              const assistant = createButler(Date.now(), this.desktop)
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

  // macOS can expose the data directory through /var -> /private/var. Resolve
  // that trusted prefix once, without following any link inside a workspace.
  physicalWorkspacePath(path: string): string {
    const rel = relative(this.workspacesDir, path)
    return isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)
      ? path : join(this.physicalDataDir, 'workspaces', rel)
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
            if (previewOnly && (stat.nlink !== 1 || !stat.size || stat.size > (imageName.test(dirent.name) ? 4 * 1024 * 1024 : 256 * 1024))) continue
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

  listWorkspaceFiles(botId: string, previewOnly = false, sessionId?: string, subpath?: string): WorkspaceFilesSnapshot {
    const owner = this.requireBot(botId)
    const bot = this.getSession(owner.id, sessionId).project ?? owner
    const customCwd = normalizeAndValidateCwd(bot.cwd)
    const isCustomCwd = Boolean(customCwd)
    const workspaceDir = customCwd ?? join(this.workspacesDir, owner.kind === 'room' ? 'rooms' : 'bots', owner.id.replace(/[^A-Za-z0-9._-]/g, '_'))
    const baseDir = customCwd ?? this.physicalWorkspacePath(workspaceDir)
    if (subpath !== undefined && subpath !== '') {
      const cleaned = subpath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
      const parts = cleaned.split('/').filter(Boolean)
      if (!parts.length || parts.some(p => p === '.' || p === '..' || p.includes('\0'))) {
        return { workspaceDir, isCustomCwd, exists: false, status: 'unreadable', files: [] }
      }
      const target = join(baseDir, ...parts)
      const rel = relative(baseDir, target)
      if (!rel || isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) {
        return { workspaceDir, isCustomCwd, exists: false, status: 'unreadable', files: [] }
      }
      const sub = this.readWorkspaceDirEntries(target, false, previewOnly)
      return { workspaceDir: target, isCustomCwd, ...sub }
    }
    const primary = this.readWorkspaceDirEntries(baseDir, bot === owner && isCustomCwd, previewOnly)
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
      const info = this.history(bot.id).historySummary()
      return toPublicBot(bot, { count: info.count, lastPreview: info.preview, lastAtMs: info.atMs })
    })
  }

  getBot(idOrName: string): BotRecord | undefined {
    const wanted = String(idOrName || '').trim()
    if (!wanted) return undefined
    const bots = this.listBots()
    const exact = bots.find(b => b.id === wanted) ?? bots.find(b => b.name === wanted)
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
      if (input.avatarPhoto !== undefined || input.avatarPreset !== undefined) this.photos.prune(new Set(bots.map(b => b.avatarPreset)))
      return saved
    })
  }

  // A team and all missing members become visible in one roster write. An
  // existing starter may have been renamed or customized and is never reset.
  openStarter(id: string): BotRecord {
    const template = starters.find(item => item.id === id)
    if (!template) throw new CeteError('Unknown starter.', 'CETE_INVALID_ARGS')
    return withStoreLock(this.dir, () => {
      const bots = this.listBots()
      const current = bots.find(bot => bot.id === id)
      if (current) return current
      const now = Date.now()
      const add = (item: typeof starters[number], memberIds: string[]): BotRecord => {
        let name: string = item.name
        for (let n = 2; bots.some(bot => bot.name.toLowerCase() === name.toLowerCase()); n++) name = item.name + ' ' + n
        const bot: BotRecord = {
          id: item.id, name, description: item.description, avatarPreset: item.avatar,
          modelConfig: { source: 'dsh' }, memberIds, createdAtMs: now, updatedAtMs: now,
          ...('members' in item ? {
            kind: 'room' as const, mode: 'chat' as const, roomMode: 'relay' as const, maxTurns: 8,
            systemPrompt: '', avatarColor: '#7c3aed', avatarEmoji: 'P',
          } : {
            kind: 'bot' as const, mode: item.mode, avatarColor: item.color, avatarEmoji: item.name[0]!,
            systemPrompt: this.desktop ? item.prompt.replaceAll('DeepSeek Harness', 'Cete Desktop') : item.prompt,
          }),
        }
        bots.unshift(bot)
        return bot
      }
      const members = 'members' in template ? template.members.map(key => {
        const existing = bots.find(bot => bot.id === key)
        return existing?.id ?? add(starters.find(item => item.id === key)!, []).id
      }) : []
      const created = add(template, members)
      atomicWriteJson(this.botsFile, bots)
      return created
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
          ...(typeof role.avatarPreset === 'string' && Object.hasOwn(SEA_CREATURE_PRESETS, role.avatarPreset)
            ? { avatarPreset: role.avatarPreset } : {}),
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

    if (existing && existing.kind !== kind) {
      throw new CeteError('A private agent and a room cannot share a history identity.', 'CETE_INVALID_ARGS')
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
    const writeCwds = writableDirectories(input.workspaceWriteCwds, existing, cwd, extraCwds)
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

    if (input.avatarPhoto !== undefined) {
      const photo = typeof input.avatarPhoto === 'string' ? this.photos.save(Buffer.from(input.avatarPhoto, 'base64')) : undefined
      if (!photo) throw new CeteError('头像图片无法使用，请换一张 JPG、PNG 或 WebP。', 'CETE_INVALID_ARGS')
      avatarPreset = photo
    }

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
      ...(writeCwds ? { workspaceWriteCwds: writeCwds } : {}),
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
    const release = this.claimConversation(bot.id)
    try {
      return withStoreLock(this.dir, () => {
        const target = this.requireSessionTarget(bot.id)
        const sessions = sessionDirectory(this.dir, target.id)
        options?.assertIdle?.(target.id)
        const remaining = this.listBots()
          .filter(b => b.id !== target.id)
          .map(b => b.kind === 'room'
            ? { ...b, memberIds: b.memberIds.filter(mid => mid !== target.id) }
            : b)
        atomicWriteJson(this.botsFile, remaining)
        this.photos.prune(new Set(remaining.map(b => b.avatarPreset)))
        this.histories.delete(target.id)
        removeHistory(this.historyDir, target.id)
        try {
          rmSync(sessions, { recursive: true, force: true })
        } catch (error) {
          // The roster is committed. Let the runtime finish archiving scoped memory.
          console.warn('[cete] could not remove session files', target.id, error instanceof Error ? error.name : 'unknown')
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
    } finally {
      release()
    }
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
      const releases: Array<() => void> = []
      try {
        const bots = this.listBots()
        // Claim all targets before the first destructive write, even across hosts.
        for (const bot of bots) releases.push(this.claimConversation(bot.id))
        withStoreLock(this.dir, () => {
          const sessions = bots.flatMap(bot => this.catalog(bot.id).list())
          for (const session of sessions) {
            const history = this.sessionHistory(session)
            if (history.getMessageCount() || history.getCompaction()) {
              historyCleared += history.clearMessages().cleared
              this.failures.delete(session.targetId)
            }
          }
        })
      } finally {
        for (const release of releases) release()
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

  private requireSessionTarget(targetId: string): BotRecord {
    // requireBot also accepts display names, which are not stable ownership keys.
    const target = this.listBots().find(bot => bot.id === targetId)
    if (!target) throw new CeteError('Session target not found.', 'CETE_NOT_FOUND')
    return target
  }

  private catalog(targetId: string) {
    return openCatalog(this.dir, this.requireSessionTarget(targetId))
  }

  listSessions(targetId: string): SessionListItem[] {
    return this.catalog(targetId).list().map(session => {
      const { count, preview, atMs } = this.sessionHistory(session).historySummary()
      return { ...session, messageCount: count, lastPreview: preview, lastAtMs: atMs }
    }).sort((a, b) => (b.lastAtMs ?? b.createdAtMs) - (a.lastAtMs ?? a.createdAtMs))
  }

  /** Conversations whose latest reply failed, for badges outside the open conversation. */
  listFailures(): FailedConversation[] {
    const bots = this.listBots()
    const known = new Set(bots.map(bot => bot.id))
    for (const id of this.failures.keys()) if (!known.has(id)) this.failures.delete(id)
    // The workbench asks every few seconds. Every new message, from any host, moves updatedAtMs, so only
    // targets with news are read again. Other changes made by another host are found by a slow rotation.
    const now = Date.now()
    const stale = bots.flatMap(bot => {
      const cached = this.failures.get(bot.id)
      return cached && now - cached.checkedAtMs > 30_000 ? [{ id: bot.id, checkedAtMs: cached.checkedAtMs }] : []
    }).sort((a, b) => a.checkedAtMs - b.checkedAtMs).slice(0, 2)
    for (const { id } of stale) this.failures.delete(id)
    return bots.flatMap(bot => {
      const cached = this.failures.get(bot.id)
      if (cached?.updatedAtMs === bot.updatedAtMs) return cached.items
      const items = openCatalog(this.dir, bot).list().flatMap(session => {
        if (session.archivedAtMs !== undefined) return []
        const { failure, atMs } = this.sessionHistory(session).historySummary()
        return failure && atMs ? [{ targetId: bot.id, sessionId: session.id, legacy: Boolean(session.legacy), atMs, error: failure }] : []
      })
      this.failures.set(bot.id, { updatedAtMs: bot.updatedAtMs, checkedAtMs: now, items })
      return items
    })
  }

  /** What clearing managed workspaces would remove. Stops early on very large trees. */
  measureWorkspaces(limit = 20_000): { path: string; files: number; bytes: number; partial: boolean } {
    const result = { path: this.workspacesDir, files: 0, bytes: 0, partial: false }
    const pending = (['bots', 'rooms'] as const).map(sub => join(this.workspacesDir, sub))
    while (pending.length) {
      const dir = pending.pop()!
      let entries
      try { entries = readdirSync(dir, { withFileTypes: true }) } catch { continue }
      for (const entry of entries) {
        if (result.files >= limit) return { ...result, partial: true }
        const path = join(dir, entry.name)
        if (entry.isDirectory()) pending.push(path)
        else {
          result.files++
          try { result.bytes += lstatSync(path).size } catch { /* Removed while counting. */ }
        }
      }
    }
    return result
  }

  listAllSessions(): SessionListItem[] {
    const items: SessionListItem[] = []
    for (const bot of this.listBots()) {
      for (const session of openCatalog(this.dir, bot).list()) {
        const { count, preview, atMs } = this.sessionHistory(session).historySummary()
        items.push({ ...session, messageCount: count, lastPreview: preview, lastAtMs: atMs })
      }
    }
    return items.sort((a, b) => (b.lastAtMs ?? b.createdAtMs) - (a.lastAtMs ?? a.createdAtMs))
  }

  getSession(targetId: string, sessionId?: string): SessionRecord {
    return this.catalog(targetId).get(sessionId)
  }

  /** Canonicalize explicit legacy selectors for durable records written by older hosts. */
  resolveSessionId(targetId: string, sessionId?: string, writable = false): string | undefined {
    if (sessionId === undefined) return undefined
    if (typeof sessionId !== 'string' || !sessionId) throw new CeteError('Invalid session id.', 'CETE_INVALID_ARGS')
    const session = this.getSession(targetId, sessionId)
    if (writable && session.archivedAtMs !== undefined) {
      throw new CeteError('Restore the archived session before editing.', 'CETE_MESSAGE_CONFLICT')
    }
    return session.legacy ? undefined : session.id
  }

  recentProjects(change?: { cwd: string; remove?: boolean }) {
    const path = join(this.dir, 'recent-projects.json')
    rejectLinks([path])
    const read = () => readJsonFile<string[]>(path, [])
    if (!change) return read()
    return withStoreLock(this.dir, () => {
      const cwd = normalizeAndValidateCwd(change.cwd)
      if (!cwd) throw new CeteError('Missing directory.', 'CETE_INVALID_ARGS')
      const paths = read().filter(item => relative(item, cwd) !== '')
      if (!change.remove) paths.unshift(cwd)
      atomicWriteJson(path, paths.slice(0, 24))
      return paths.slice(0, 24)
    })
  }

  private checkedProject(value: SessionProject): SessionProject {
    if (typeof value?.cwd !== 'string') throw new CeteError('Invalid project.', 'CETE_INVALID_ARGS')
    const cwd = normalizeAndValidateCwd(value.cwd) ?? ''
    const extraCwds = normalizeExtraCwds(value.extraCwds, cwd)
    const checked = (path: string) => {
      const result = inspectPhysicalDirectory(path)
      const rel = relative(this.physicalDataDir, path)
      if (!result.ok || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep))) {
        throw new CeteError('请选择真实存在且位于 Cete 数据目录外的文件夹。', 'CETE_INVALID_ARGS')
      }
      return result.physical
    }
    return { cwd: cwd ? checked(cwd) : '', extraCwds: extraCwds.map(checked) }
  }

  private checkPermission(permission: SessionAccess['permission']) {
    if (permission !== undefined && !['read-only', 'workspace-write', 'auto', 'danger-full-access'].includes(permission)) {
      throw new CeteError('Unknown permission preset.', 'CETE_INVALID_ARGS')
    }
    return permission
  }

  configureSession(targetId: string, id: string, access: SessionAccess) {
    const resolved = this.resolveSessionId(targetId, id, true)
    return this.withIdleConversation(historyTarget(targetId, resolved), () => {
      this.resolveSessionId(targetId, id, true)
      const previous = this.getSession(targetId, id)
      const project = access.project && this.checkedProject(access.project)
      if (project && (!previous.project || previous.project.cwd !== project.cwd)) {
        throw new CeteError('Open a new session to change project.', 'CETE_INVALID_ARGS')
      }
      return this.catalog(targetId).configure(id, this.checkPermission(access.permission), project?.extraCwds)
    })
  }

  projectNotes(targetId: string, id: string, update?: { notes: string; expected: string }) {
    const row = this.getSession(targetId, id)
    if (!row.project || row.contextMode === 'clean') return ''
    const key = createHash('sha256').update(row.project.cwd).digest('hex')
    const path = join(sessionDirectory(this.dir, targetId), 'notes-' + key + '.json')
    rejectLinks([path])
    const read = () => readJsonFile<string>(path, '')
    if (!update) return read()
    return withStoreLock(this.dir, () => {
      this.resolveSessionId(targetId, id, true)
      if (read() !== update.expected) throw new CeteError('项目约定已更新，请重新打开。', 'CETE_MESSAGE_CONFLICT')
      atomicWriteJson(path, update.notes)
      return update.notes
    })
  }

  createSession(targetId: string, input: CreateSessionInput): SessionRecord {
    const project = input.project === undefined ? undefined : this.checkedProject(input.project)
    const permission = this.checkPermission(input.permission)
    return withStoreLock(this.dir, () => this.catalog(targetId).create({ ...input, project, permission }))
  }

  branchSession(targetId: string, sessionId: string, messageId: string, input: Partial<CreateSessionInput>): SessionRecord {
    return this.withIdleConversation(targetId, () => {
      let initialized: string | undefined
      try {
        return this.catalog(targetId).branch(sessionId, messageId, input, (source, destination) => {
          this.sessionHistory(source).branchInto(this.sessionHistory(destination), messageId)
          initialized = destination.id
        })
      } catch (error) {
        if (initialized) removeHistory(sessionDirectory(this.dir, targetId), initialized)
        throw error
      }
    })
  }

  setSessionEffort(targetId: string, sessionId: string, effort: string): SessionRecord {
    return withStoreLock(this.dir, () => {
      this.resolveSessionId(targetId, sessionId, true)
      return this.catalog(targetId).setEffort(sessionId, effort)
    })
  }

  renameSession(targetId: string, sessionId: string, title: string): SessionRecord {
    return withStoreLock(this.dir, () => this.catalog(targetId).rename(sessionId, title))
  }

  archiveSession(targetId: string, sessionId: string): SessionRecord {
    const resolved = this.resolveSessionId(targetId, sessionId)
    this.failures.delete(targetId)
    return this.withIdleConversation(historyTarget(targetId, resolved), () => this.catalog(targetId).archive(sessionId))
  }

  restoreSession(targetId: string, sessionId: string): SessionRecord {
    this.failures.delete(targetId)
    return withStoreLock(this.dir, () => this.catalog(targetId).restore(sessionId))
  }

  private sessionHistory(session: SessionRecord): SessionHistory {
    if (session.legacy) return this.legacyHistory(session.targetId)
    // The catalog verifies both ownership and UUID syntax before any path is opened.
    return openHistory(sessionDirectory(this.dir, session.targetId), session.id, session.id)
  }

  private history(target: HistoryTarget, write = false): SessionHistory {
    // The write follows in the same turn of the event loop, before anyone can list failures again.
    if (write) this.failures.delete(typeof target === 'string' ? target : target.targetId)
    if (typeof target === 'string') return this.legacyHistory(target)
    if (!target?.sessionId) throw new CeteError('Explicit session id required.', 'CETE_INVALID_ARGS')
    const session = this.getSession(target.targetId, target.sessionId)
    if (write && session.archivedAtMs !== undefined) {
      throw new CeteError('Restore the archived session before editing.', 'CETE_MESSAGE_CONFLICT')
    }
    return this.sessionHistory(session)
  }

  private legacyHistory(botId: string): SessionHistory {
    let history = this.histories.get(botId)
    if (!history) {
      history = openHistory(this.historyDir, botId, undefined, () => sessionDirectory(this.dir, botId))
      this.histories.set(botId, history)
    }
    return history
  }

  historyRevision(target: HistoryTarget): string | undefined {
    return this.history(target).historyRevision()
  }

  readAllMessages(target: HistoryTarget): MessageRecord[] {
    return this.history(target).readAllMessages()
  }

  searchHistory(query: string, target?: HistoryTarget): HistorySearchHit[] {
    const needle = query.trim().slice(0, 200).toLocaleLowerCase()
    if (!needle) return []
    if (target !== undefined && typeof target !== 'string' && !target?.sessionId) {
      throw new CeteError('Explicit session id required.', 'CETE_INVALID_ARGS')
    }
    const ref = typeof target === 'object' ? target : undefined
    const bots = ref ? [this.requireSessionTarget(ref.targetId)]
      : typeof target === 'string' && target ? [this.requireBot(target)] : this.listBots()
    const hits: HistorySearchHit[] = []
    for (const bot of bots) {
      let count = 0
      for (const message of this.readAllMessages(ref ?? bot.id).reverse()) {
        const offset = message.text.toLocaleLowerCase().indexOf(needle)
        if (offset < 0) continue
        hits.push({
          ...(ref ? { sessionId: ref.sessionId } : {}),
          botId: bot.id, botName: bot.name, messageId: message.id, seq: message.seq,
          snippet: message.text.slice(Math.max(0, offset - 32), offset + needle.length + 100),
          timestampMs: message.timestampMs,
        })
        if (++count >= 50) break
      }
    }
    return hits.sort((a, b) => b.timestampMs - a.timestampMs || b.seq - a.seq).slice(0, 50)
  }

  getResumeContext(target: HistoryTarget, messageId: string) {
    return this.history(target).getResumeContext(messageId)
  }

  getMessageCount(target: HistoryTarget): number {
    return this.history(target).getMessageCount()
  }

  getMessagesAround(target: HistoryTarget, messageId: string, maxBefore = 60): MessageRecord[] | undefined {
    return this.history(target).getMessagesAround(messageId, maxBefore)
  }

  getMessages(target: HistoryTarget, options?: HistoryPageOptions): MessageRecord[] {
    return this.history(target).getMessages(options)
  }

  getMessagePage(target: HistoryTarget, options?: HistoryPageOptions) {
    return this.history(target).getMessagePage(options)
  }

  appendMessage(target: HistoryTarget, msg: MessageInput, options?: { replaceMessageId?: string }): MessageRecord {
    return withStoreLock(this.dir, () => {
      const record = this.history(target, true).appendMessage(msg, options)
      const botId = typeof target === 'string' ? target : target.targetId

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

  getCompaction(target: HistoryTarget): CompactionSummary | null {
    return this.history(target).getCompaction()
  }

  getCompactionWindow(target: HistoryTarget, keepRecent: number, beforeSeq = Infinity) {
    return this.history(target).getCompactionWindow(keepRecent, beforeSeq)
  }

  commitCompaction(target: HistoryTarget, revision: string | undefined, record: CompactionSummary, count: number) {
    return withStoreLock(this.dir, () => this.history(target, true).commitCompaction(revision, record, count))
  }

  saveCompaction(target: HistoryTarget, record: CompactionSummary): CompactionSummary {
    return withStoreLock(this.dir, () => this.history(target, true).saveCompaction(record))
  }

  clearCompaction(target: HistoryTarget): void {
    withStoreLock(this.dir, () => this.history(target, true).clearCompaction())
  }

  private sessionLockKey(target: HistoryTarget): string {
    // Both forms address the same history and must contend for the same claim.
    const id = typeof target === 'string' ? target : target.targetId
    const session = typeof target === 'string' || target.sessionId === legacySessionId(id)
      ? '__legacy__' : target.sessionId
    return `${id}::${session}`
  }

  /** Whole-target exclusive claim (used by bot deletion, bulk cleanup, and exclusive target locks). */
  claimConversation(botId: string): () => void {
    const releases: Array<() => void> = []
    const releaseAll = () => {
      for (let i = releases.length - 1; i >= 0; i--) releases[i]!()
      releases.length = 0
    }
    const targetRelease = tryClaimConversation(this.dir, botId)
    if (!targetRelease) {
      throw new CeteError(`A run or history operation is already active for "${botId}".`, 'CETE_RUN_ACTIVE')
    }
    releases.push(targetRelease)
    try {
      const keys = new Set<string>([this.sessionLockKey(botId)])
      const bot = this.getBot(botId)
      if (bot) {
        for (const session of openCatalog(this.dir, bot).list()) {
          if (!session.legacy) keys.add(`${botId}::${session.id}`)
        }
      }
      for (const key of [...keys].sort()) {
        const rel = tryClaimConversation(this.dir, key)
        if (!rel) {
          throw new CeteError(`A run or history operation is already active for "${botId}".`, 'CETE_RUN_ACTIVE')
        }
        releases.push(rel)
      }
    } catch (error) {
      releaseAll()
      throw error
    }
    return releaseAll
  }

  /** Session-scoped claim: allows distinct sessions of the same bot/room to run in parallel. */
  claimSession(target: HistoryTarget): () => void {
    const botId = typeof target === 'string' ? target : target.targetId
    const key = this.sessionLockKey(target)
    const sessionRelease = tryClaimConversation(this.dir, key)
    if (!sessionRelease) {
      throw new CeteError(`A run or history operation is already active for "${botId}".`, 'CETE_RUN_ACTIVE')
    }
    const targetProbe = tryClaimConversation(this.dir, botId)
    if (!targetProbe) {
      sessionRelease()
      throw new CeteError(`A run or history operation is already active for "${botId}".`, 'CETE_RUN_ACTIVE')
    }
    targetProbe()
    return sessionRelease
  }

  claimRun(target: HistoryTarget) {
    const ref = typeof target === 'string' ? target : { ...target }
    const release = this.claimSession(ref)
    try {
      if (typeof ref !== 'string') this.history(ref, true)
    } catch (error) {
      release()
      throw error
    }
    let active = true
    return {
      removePassedReply: (messageId: string) => {
        if (!active) throw new Error('Conversation claim already released')
        // The run already owns the session lock. Only serialize the history write.
        withStoreLock(this.dir, () => this.deleteMessageLocked(ref, messageId, false))
      },
      release() {
        active = false
        release()
      },
    }
  }

  isConversationBusy(target: HistoryTarget): boolean {
    const botId = typeof target === 'string' ? target : target.targetId
    const whole = tryClaimConversation(this.dir, botId)
    if (!whole) return true
    whole()
    const scoped = tryClaimConversation(this.dir, this.sessionLockKey(target))
    if (!scoped) return true
    scoped()
    return false
  }

  private withIdleConversation<T>(target: HistoryTarget, write: () => T): T {
    const release = this.claimSession(target)
    try {
      return withStoreLock(this.dir, write)
    } finally {
      release()
    }
  }

  clearMessages(target: HistoryTarget): { cleared: number } {
    const ref = typeof target === 'string' ? this.requireBot(target).id : target
    return this.withIdleConversation(ref, () => {
      if (typeof ref === 'string') this.requireSessionTarget(ref)
      return this.history(ref, true).clearMessages()
    })
  }

  deleteMessage(target: HistoryTarget, messageId: string, options?: { truncateAfter?: boolean }): { deletedCount: number; remaining: number } {
    const ref = typeof target === 'string' ? this.requireBot(target).id : target
    return this.withIdleConversation(ref,
      () => this.deleteMessageLocked(ref, messageId, !!options?.truncateAfter))
  }

  private deleteMessageLocked(target: HistoryTarget, messageId: string, truncateAfter: boolean) {
    if (typeof target === 'string') this.requireSessionTarget(target)
    return this.history(target, true).deleteMessage(messageId, { truncateAfter })
  }

  /**
   * Read-only projection of a bot's own durable replies across existing team rooms.
   * Only visible room sessions contribute. Private bot histories never enter this projection.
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
    for (const room of rooms) for (const session of openCatalog(this.dir, room).list()) {
      if (session.archivedAtMs !== undefined) continue
      const source = {
        roomId: room.id,
        ...(session.legacy ? {} : { sessionId: session.id }),
        roomName: room.name,
        roomColor: room.avatarColor,
        ...(room.avatarPreset ? { roomAvatar: room.avatarPreset } : {}),
        isCurrentMember: room.memberIds.includes(bot.id),
      }
      for (const msg of this.sessionHistory(session).readAllMessages()) {
        if (msg.role !== 'bot') continue
        if (msg.dmFromBotId || msg.dmFromBotName) continue

        if (msg.senderId === bot.id) {
          collected.push({
            ...source,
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
              ...source,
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
      const sessionCmp = (a.sessionId ?? '').localeCompare(b.sessionId ?? '')
      if (sessionCmp !== 0) return sessionCmp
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
