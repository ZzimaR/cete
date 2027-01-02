import { BUTLER_ID } from '@cete/contracts/butler.ts'
import type { BotSavePayload as SaveBotInput, SkillSavePayload as SaveSkillInput } from '@cete/contracts/requests.ts'
import {
  historyTarget, legacySessionId, type SessionOrganization, type SessionAccess, type SessionProject, type CreateSessionInput,
  type HistoryTarget, type SessionListItem, type SessionRecord,
} from '@cete/contracts/sessions/catalog.ts'
import { openCatalog, openHistory, removeHistory, sessionDirectory } from './session-files.ts'
import type { HistoryPageOptions, HistorySummary, MessageInput, SessionHistory } from './sessions/history.ts'
import { roomTurns } from '@cete/contracts/settings.ts'
import { withoutDmHeader } from '@cete/contracts/tools.ts'
import type { Language } from '@cete/contracts/language.ts'
import { starters } from '@cete/contracts/starters.ts'
import { imageName, isPreviewName } from '@cete/contracts/workspacePreview.ts'
import { inspectPhysicalDirectory } from './workspace-paths.ts'
import { AvatarPhotos } from './avatars.ts'
import { atomicWriteJson, readJsonFile, tryClaimConversation, withStoreLock } from './persistence.ts'
import { existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, rmSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import {
  type AgentPermissionPreset, type AttachmentRecord, type BotKind, type BotRecord, type BotTeamActivityItem,
  type CompactionSummary, type MessageRecord, type HistorySearchHit, type TeamDraft,
  type FailedConversation, type PublicBotRecord, type SkillRecord, type WorkspaceFilesSnapshot,
  type WorkspaceDirStatus, type WorkspaceFileEntry, isAgentPermissionPreset,
} from '@cete/contracts/types.ts'
import { CeteError } from './errors.ts'
import { SEA_CREATURE_PRESETS } from '@cete/contracts/avatars.ts'
import type { ProjectRecord } from '@cete/contracts/projects.ts'
import { AttachmentStore } from './storage/attachments.ts'
import { ProjectStore } from './storage/projects.ts'
import { applyBotInput, createButler, migrateButlerBrand, roomModels, toPublicBot } from './storage/roster.ts'
import { normalizeAndValidateCwd, normalizeExtraCwds, writableDirectories } from './storage/grants.ts'
import { sessionWorkspace, type SessionWorkspace } from '@cete/contracts/sessions/workspace.ts'
import { SkillStore } from './skills/store.ts'

export { markdownPreview } from './sessions/history.ts'

export { guessMime, isRasterImageMime, isTextAttachment, sanitizeFileName, toPublicAttachment } from './storage/attachments.ts'
export { normalizeAndValidateCwd, normalizeAndValidateExtraCwds, normalizeExtraCwds } from './storage/grants.ts'
export { normalizeAvatarPreset, toPublicBot } from './storage/roster.ts'
export type { SaveBotInput, SaveSkillInput }

function availableName(bots: BotRecord[], base: string) {
  let name = base
  for (let n = 2; bots.some(bot => bot.name.toLowerCase() === name.toLowerCase()); n++) name = base + ' ' + n
  return name
}

export class CeteStore {
  private readonly dir: string
  private readonly botsFile: string
  readonly photos: AvatarPhotos
  private readonly projects: ProjectStore
  private readonly skills: SkillStore
  private readonly historyDir: string
  private readonly histories = new Map<string, SessionHistory>()
  private readonly failures = new Map<string, { updatedAtMs: number; checkedAtMs: number; items: FailedConversation[] }>()
  private readonly attachments: AttachmentStore
  private readonly workspacesDir: string
  readonly physicalDataDir: string

  /** Interface language, used for the text of roles created on the host. */
  readonly language: () => Language

  constructor(dataDir: string, options?: { seedDefaults?: boolean; language?: () => Language }) {
    this.language = options?.language ?? (() => 'zh')
    this.dir = resolve(dataDir)
    this.botsFile = join(this.dir, 'bots.json')
    this.photos = new AvatarPhotos(this.dir)
    this.projects = new ProjectStore(this.dir, () => this.listBots())
    this.skills = new SkillStore(this.dir, this.botsFile, () => this.listBots())
    this.historyDir = join(this.dir, 'history')
    this.attachments = new AttachmentStore(this.dir)
    this.workspacesDir = join(this.dir, 'workspaces')
    mkdirSync(this.historyDir, { recursive: true })
    this.physicalDataDir = realpathSync.native(this.dir)

    withStoreLock(this.dir, () => {
      const seedStateFile = join(this.dir, 'seed-state.json')
      if (options?.seedDefaults !== false) {
        if (!existsSync(this.botsFile)) {
          atomicWriteJson(this.botsFile, [createButler(Date.now(), this.language())])
          atomicWriteJson(seedStateFile, { assistantSeeded: true })
        } else {
          const bots = readJsonFile<BotRecord[]>(this.botsFile, [])
          let rosterChanged = migrateButlerBrand(bots)
          const seedState = readJsonFile<{ assistantSeeded?: boolean }>(seedStateFile, {})
          if (!seedState.assistantSeeded) {
            const hasAssistant = bots.some(b => b.id === BUTLER_ID || b.canManageBots)
            if (!hasAssistant) {
              const assistant = createButler(Date.now(), this.language())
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
      this.projects.adopt()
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
    omitted?: number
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
        .filter(dirent => !IGNORED.has(dirent.name) && (!previewOnly || (dirent.isFile() && isPreviewName(dirent.name))))
        .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
      const limit = previewOnly ? 256 : 2000
      for (const [index, dirent] of raw.entries()) {
        // Sizes are only read for what is shown, so a folder with very many files opens quickly.
        if (entries.length === limit) return { exists: true, status: 'ok', files: entries, omitted: raw.length - index }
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
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code === 'ENOENT') return { exists: false, status: 'missing', files: [] }
      if (code === 'ENOTDIR') return { exists: true, status: 'not_dir', files: [] }
      return { exists: true, status: 'unreadable', files: [] }
    }
    return { exists: true, status: 'ok', files: entries }
  }

  private listFolder(baseDir: string, workspaceDir: string, isCustomCwd: boolean, previewOnly: boolean, subpath?: string): WorkspaceFilesSnapshot | undefined {
    if (!subpath) return
    const parts = subpath.replace(/\\/g, '/').split('/').filter(Boolean)
    const target = join(baseDir, ...parts)
    const rel = relative(baseDir, target)
    if (!rel || isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep) || parts.some(p => p === '.' || p === '..' || p.includes('\0'))) {
      return { workspaceDir, isCustomCwd, exists: false, status: 'unreadable', files: [] }
    }
    return { workspaceDir: target, isCustomCwd, ...this.readWorkspaceDirEntries(target, false, previewOnly) }
  }

  /** List the main folder with the additional ones, or a single `subpath` or additional `root`. */
  listWorkspaceFiles(botId: string, previewOnly = false, sessionId?: string, subpath?: string, root?: string): WorkspaceFilesSnapshot {
    const owner = this.requireBot(botId)
    const session = this.getSession(owner.id, sessionId)
    const bot = sessionWorkspace(owner, session)
    const customCwd = normalizeAndValidateCwd(bot.cwd)
    const extraCwds = normalizeExtraCwds(bot.extraCwds, customCwd)
    if (root) {
      const extra = extraCwds.find(dir => dir === root)
      if (!extra) return { workspaceDir: root, isCustomCwd: true, exists: false, status: 'unreadable', files: [] }
      return this.listFolder(extra, extra, true, previewOnly, subpath)
        ?? { workspaceDir: extra, isCustomCwd: true, ...this.readWorkspaceDirEntries(extra, false, previewOnly) }
    }
    const isCustomCwd = Boolean(customCwd)
    const workspaceDir = customCwd ?? join(this.workspacesDir, owner.kind === 'room' ? 'rooms' : 'bots', owner.id.replace(/[^A-Za-z0-9._-]/g, '_'))
    const baseDir = customCwd ?? this.physicalWorkspacePath(workspaceDir)
    const folder = this.listFolder(baseDir, workspaceDir, isCustomCwd, previewOnly, subpath)
    if (folder) return folder
    const primary = this.readWorkspaceDirEntries(baseDir, !session.workspace && !session.project && isCustomCwd, previewOnly)
    // Chat links only need eligible files in the primary workspace, independent of the drawer limit.
    if (previewOnly) return { workspaceDir, isCustomCwd, ...primary }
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
    return this.skills.listSkills()
  }

  getSkill(idOrName: string): SkillRecord | undefined {
    return this.skills.getSkill(idOrName)
  }

  requireSkill(idOrName: string): SkillRecord {
    return this.skills.requireSkill(idOrName)
  }

  saveSkill(input: SaveSkillInput): SkillRecord {
    return this.skills.saveSkill(input)
  }

  rollbackSkill(idOrName: string, targetVersion: number): SkillRecord {
    return this.skills.rollbackSkill(idOrName, targetVersion)
  }

  deleteSkill(idOrName: string): { deleted: SkillRecord } {
    return this.skills.deleteSkill(idOrName)
  }

  listBots(): BotRecord[] {
    const raw = readJsonFile<BotRecord[]>(this.botsFile, [])
    if (!Array.isArray(raw)) return []
    // Old rosters can still contain a saved collaboration mode. Drop it in memory only.
    for (const bot of raw) if ('roomMode' in bot) delete bot.roomMode
    return raw.sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0))
  }

  /** Resolve IDs in room order from a single roster snapshot. */
  roomMembers(room: BotRecord): BotRecord[] {
    const bots = new Map(this.listBots().filter(bot => bot.kind === 'bot').map(bot => [bot.id, bot]))
    return room.memberIds.map(id => bots.get(id)).filter((bot): bot is BotRecord => !!bot)
  }

  private preview(open: () => SessionHistory, room = false): HistorySummary {
    try { return open().historySummary(room) }
    catch {
      // Only listing is tolerant. A failed history must never become an empty writable history.
      return { revision: '', count: 0, preview: '⚠ 历史记录暂时无法读取' }
    }
  }

  listPublicBots(): PublicBotRecord[] {
    return this.listBots().map((bot) => {
      const info = this.preview(() => this.history(bot.id))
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
      const saved = applyBotInput(this, bots, input)
      if (saved.cwd) this.projects.ensure(saved.cwd)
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
        const name = availableName(bots, item.name)
        const bot: BotRecord = {
          id: item.id, name, description: item.description, avatarPreset: item.avatar,
          modelConfig: { source: 'dsh' }, memberIds, createdAtMs: now, updatedAtMs: now,
          ...('members' in item ? {
            kind: 'room' as const, mode: 'chat' as const, maxTurns: roomTurns.default,
            systemPrompt: '', avatarColor: '#7c3aed', avatarEmoji: 'P',
          } : {
            kind: 'bot' as const, mode: item.mode, avatarColor: item.color, avatarEmoji: item.name[0]!,
            systemPrompt: item.prompt[this.language()],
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

  saveTeamDraft(draft: TeamDraft, options?: { numberDuplicates: boolean }): BotRecord[] {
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
        return applyBotInput(this, bots, {
          kind: 'bot', name: options?.numberDuplicates ? availableName(bots, role.name) : role.name, description: role.description,
          mode: role.mode, systemPrompt: role.systemPrompt,
          ...(typeof role.avatarPreset === 'string' && Object.hasOwn(SEA_CREATURE_PRESETS, role.avatarPreset)
            ? { avatarPreset: role.avatarPreset } : {}),
        })
      })
      const team = draft.name?.trim() ? applyBotInput(this, bots, {
        kind: 'room', name: options?.numberDuplicates ? availableName(bots, draft.name) : draft.name,
        description: draft.description,
        channelMemory: draft.channelMemory, memberIds: roles.map(role => role.id),
      }) : undefined
      atomicWriteJson(this.botsFile, bots)
      return team ? [...roles, team] : roles
    })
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
          .map(b => {
            if (b.kind !== 'room' || !b.memberIds.includes(target.id)) return b
            const memberIds = b.memberIds.filter(mid => mid !== target.id)
            return { ...b, memberIds, memberModels: roomModels(memberIds, b.memberModels) }
          })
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

    if (options.clearAttachments) attachmentsCleared = this.attachments.clear()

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
    return openCatalog(this.dir, this.requireSessionTarget(targetId), this.projects.resolver())
  }

  /** Only for overviews. One unreadable index must not hide the sessions of everyone else. */
  private readableSessions(bot: BotRecord) {
    try { return openCatalog(this.dir, bot, this.projects.resolver()).list() } catch { return [] }
  }

  private sessionItem(session: SessionRecord, room: boolean): SessionListItem {
    const { count, preview, atMs, replyTimes } = this.preview(() => this.sessionHistory(session), room)
    return { ...session, messageCount: count, lastPreview: preview, lastAtMs: atMs,
      ...(room && { replyTimes: replyTimes ?? [] }) }
  }

  listSessions(targetId: string): SessionListItem[] {
    const room = this.requireSessionTarget(targetId).kind === 'room'
    return this.catalog(targetId).list().map(session => this.sessionItem(session, room))
      .sort((a, b) => (b.lastAtMs ?? b.createdAtMs) - (a.lastAtMs ?? a.createdAtMs))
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
      const items = this.readableSessions(bot).flatMap(session => {
        if (session.archivedAtMs !== undefined) return []
        const { failure, atMs } = this.preview(() => this.sessionHistory(session))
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
      for (const session of this.readableSessions(bot)) {
        items.push(this.sessionItem(session, bot.kind === 'room'))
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

  listProjects(targetId?: string): ProjectRecord[] {
    if (targetId === undefined) return this.projects.list()
    const target = this.requireSessionTarget(targetId)
    const projects = new Map<string, number>()
    for (const row of this.catalog(targetId).list()) {
      const id = row.project?.id
      if (!id || row.archivedAtMs !== undefined) continue
      projects.set(id, Math.max(projects.get(id) ?? 0, row.updatedAtMs))
    }
    return this.projects.list({ targetId, createdAtMs: target.createdAtMs, cwd: target.cwd, projects })
  }

  requireProject(id: string): ProjectRecord {
    return this.projects.require(id)
  }

  /** The project a conversation works in: its own folder, otherwise the default folder of the agent or room. */
  projectFor(targetId: string, sessionId?: string): ProjectRecord | undefined {
    const session = this.getSession(targetId, sessionId)
    return this.projects.at((session.project ?? this.requireSessionTarget(targetId)).cwd)
  }

  openProject(cwd: string, targetId?: string) {
    const target = targetId === undefined ? undefined : this.requireSessionTarget(targetId)
    const project = this.checkedProject({ cwd })
    if (!project.cwd) throw new CeteError('Missing directory.', 'CETE_INVALID_ARGS')
    withStoreLock(this.dir, () => this.projects.open(project.cwd, target))
  }

  hideProject(id: string, targetId?: string) {
    if (targetId !== undefined && !this.listProjects(targetId).some(project => project.id === id)) {
      throw new CeteError('Project not found.', 'CETE_NOT_FOUND')
    }
    withStoreLock(this.dir, () => this.projects.hide(id, targetId))
  }

  /** The folder is somewhere else now. Roles that name the old path follow, and sessions read it from the project. */
  moveProject(id: string, folder: string) {
    const { cwd } = this.checkedProject({ cwd: folder })
    if (!cwd) throw new CeteError('Missing directory.', 'CETE_INVALID_ARGS')
    withStoreLock(this.dir, () => {
      const previous = this.projects.require(id).cwd
      this.projects.move(id, cwd)
      const follow = (path: string) => relative(path, previous) === '' ? cwd : path
      atomicWriteJson(this.botsFile, this.listBots().map(bot => ({
        ...bot, ...(bot.cwd && { cwd: follow(bot.cwd) }),
        ...(bot.extraCwds && { extraCwds: bot.extraCwds.map(follow) }),
        ...(bot.workspaceWriteCwds && { workspaceWriteCwds: bot.workspaceWriteCwds.map(follow) }),
      })))
    })
  }

  /** One set of notes for everyone who works in the project. */
  projectNotes(id: string, targetId: string, update?: { notes: string; expected: string }) {
    if (update) withStoreLock(this.dir, () => this.projects.saveNotes(id, targetId, update.notes, update.expected))
    return this.projects.notes(id, targetId)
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
    if (permission !== undefined && !isAgentPermissionPreset(permission)) {
      throw new CeteError('Unknown permission preset.', 'CETE_INVALID_ARGS')
    }
    return permission
  }

  private checkMemberPermissions(memberPermissions: SessionAccess['memberPermissions']) {
    if (memberPermissions === undefined) return undefined
    if (!memberPermissions || typeof memberPermissions !== 'object' || Array.isArray(memberPermissions)) {
      throw new CeteError('Invalid member permissions.', 'CETE_INVALID_ARGS')
    }
    const cleaned: Record<string, AgentPermissionPreset> = {}
    for (const [id, preset] of Object.entries(memberPermissions)) {
      if (!id || !isAgentPermissionPreset(preset)) {
        throw new CeteError('Unknown permission preset.', 'CETE_INVALID_ARGS')
      }
      cleaned[id] = preset
    }
    return cleaned
  }

  private checkedWorkspace(value: SessionWorkspace): SessionWorkspace {
    if (typeof value?.cwd !== 'string' || (value.cwd && !value.cwd.trim()) ||
        !Array.isArray(value.writeCwds) || !Array.isArray(value.extraCwds)) {
      throw new CeteError('Invalid workspace folders.', 'CETE_INVALID_ARGS')
    }
    const { cwd, extraCwds = [] } = this.checkedProject(value)
    const writeCwds = writableDirectories(value.writeCwds, undefined, cwd, extraCwds) ?? []
    return { cwd, extraCwds, writeCwds }
  }

  private checkedAdditions(targetId: string, access: SessionAccess) {
    if (access.extraCwds === undefined) return
    if (access.project) throw new CeteError('Invalid project.', 'CETE_INVALID_ARGS')
    const owner = this.requireSessionTarget(targetId)
    const additions = this.checkedProject({ cwd: '', extraCwds: access.extraCwds }).extraCwds
    const inherited = normalizeExtraCwds(owner.extraCwds, owner.cwd)
    return normalizeExtraCwds([...inherited, ...(additions ?? [])], owner.cwd).slice(inherited.length)
  }

  configureSession(targetId: string, id: string, access: SessionAccess) {
    return withStoreLock(this.dir, () => {
      this.resolveSessionId(targetId, id, true)
      const previous = this.getSession(targetId, id)
      if (access.workspace !== undefined) {
        // Folder changes never replay stale member permissions or change the project binding.
        return this.catalog(targetId).setWorkspace(id, this.checkedWorkspace(access.workspace))
      }
      if (previous.workspace && (access.project || access.extraCwds !== undefined)) {
        throw new CeteError('Invalid workspace folders.', 'CETE_INVALID_ARGS')
      }
      if (previous.project && access.extraCwds !== undefined) throw new CeteError('Invalid project.', 'CETE_INVALID_ARGS')
      const project = access.project && this.projects.resolver()(this.checkedProject(access.project))
      if (project && project.cwd !== previous.project?.cwd) {
        throw new CeteError('Open a new session to change project.', 'CETE_INVALID_ARGS')
      }
      // A folder editor may have been open while permissions changed in another window.
      const foldersOnly = (project || access.extraCwds !== undefined) && access.permission === undefined && access.memberPermissions === undefined
      return this.catalog(targetId).configure(
        id,
        foldersOnly ? previous.permission : this.checkPermission(access.permission),
        project?.extraCwds ?? this.checkedAdditions(targetId, access),
        this.checkMemberPermissions(access.memberPermissions),
      )
    })
  }

  createSession(targetId: string, input: CreateSessionInput): SessionRecord {
    const project = input.project === undefined ? undefined : this.checkedProject(input.project)
    const workspace = input.workspace === undefined ? undefined : this.checkedWorkspace(input.workspace)
    const permission = this.checkPermission(input.permission)
    const memberPermissions = this.checkMemberPermissions(input.memberPermissions)
    return withStoreLock(this.dir, () => {
      const extraCwds = workspace ? undefined : this.checkedAdditions(targetId, input)
      if (project?.cwd) this.projects.ensure(project.cwd)
      return this.catalog(targetId).create({ ...input, workspace, extraCwds, project: project && this.projects.resolver()(project), permission, memberPermissions })
    })
  }

  importConversation(targetId: string, key: string, title: string, messages: Pick<MessageInput, 'role' | 'text' | 'timestampMs'>[]) {
    return this.withIdleConversation(targetId, () => {
      const clientRequestId = 'import:' + key
      for (const bot of this.listBots()) {
        if (bot.kind !== 'bot') continue
        const existing = this.catalog(bot.id).byRequest(clientRequestId)
        if (existing) return { id: existing.id, targetId: existing.targetId, duplicate: true }
      }
      if (!messages.length || this.requireBot(targetId).kind !== 'bot') throw Error('Invalid import')
      let initialized: string | undefined
      try {
        const session = this.catalog(targetId).create({ clientRequestId, title, permission: 'read-only', contextMode: 'clean' }, row => {
          initialized = row.id
          this.sessionHistory(row).initializeText(messages.map(m => ({ ...m, timestampMs: m.timestampMs ?? Date.now() })))
        })
        return { id: session.id, targetId, duplicate: false }
      } catch (error) {
        if (initialized) removeHistory(sessionDirectory(this.dir, targetId), initialized)
        throw error
      }
    })
  }

  branchSession(targetId: string, sessionId: string, messageId: string, input: Partial<CreateSessionInput>): SessionRecord {
    // Side questions copy only committed public text under the store lock.
    // They create a different, read-only session and never write to the running source.
    const copy = () => {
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
    }
    if (input.permission !== 'read-only') return this.withIdleConversation(targetId, copy)
    const release = tryClaimConversation(this.dir, targetId)
    if (!release) throw new CeteError('Conversation is busy.', 'CETE_RUN_ACTIVE')
    try { return withStoreLock(this.dir, copy) } finally { release() }
  }

  setSessionEffort(targetId: string, sessionId: string, effort: string): SessionRecord {
    return withStoreLock(this.dir, () => {
      this.resolveSessionId(targetId, sessionId, true)
      return this.catalog(targetId).setEffort(sessionId, effort)
    })
  }

  setSessionFast(targetId: string, sessionId: string, on: boolean): SessionRecord {
    return withStoreLock(this.dir, () => {
      this.resolveSessionId(targetId, sessionId, true)
      return this.catalog(targetId).setFast(sessionId, on)
    })
  }

  organizeSession(targetId: string, sessionId: string, patch: SessionOrganization) {
    return withStoreLock(this.dir, () => this.catalog(targetId).organize(sessionId, patch))
  }

  setSessionPlanMode(targetId: string, sessionId: string, on: boolean): SessionRecord {
    return withStoreLock(this.dir, () => {
      this.resolveSessionId(targetId, sessionId, true)
      return this.catalog(targetId).setPlanMode(sessionId, on)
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

  historyRange(target: HistoryTarget, after: number, before: number) {
    return this.history(target).range(after, before)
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
      let records: MessageRecord[]
      try { records = this.history(ref ?? bot.id).search(needle) }
      catch (error) { if (target) throw error; continue }
      for (const message of records) {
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
      this.recordActivity(target, record)
      return record
    })
  }

  /** Validate the destination and commit a queued message under the same roster lock. */
  withMessageDelivery(deliver: (append: (target: HistoryTarget, msg: MessageInput & { id: string }, requestId?: string) => void) => void) {
    withStoreLock(this.dir, () => deliver((target, msg, requestId) => {
      const record = this.history(target, true).appendOnce(msg, requestId)
      if (record) this.recordActivity(target, record)
    }))
  }

  private recordActivity(target: HistoryTarget, record: MessageRecord) {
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
    return { release }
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
    return this.withIdleConversation(ref, () => {
      if (typeof ref === 'string') this.requireSessionTarget(ref)
      return this.history(ref, true).deleteMessage(messageId, { truncateAfter: !!options?.truncateAfter })
    })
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
    for (const room of rooms) for (const session of this.readableSessions(room)) {
      if (session.archivedAtMs !== undefined) continue
      const source = {
        roomId: room.id,
        ...(session.legacy ? {} : { sessionId: session.id }),
        roomName: room.name,
        roomColor: room.avatarColor,
        ...(room.avatarPreset ? { roomAvatar: room.avatarPreset } : {}),
        isCurrentMember: room.memberIds.includes(bot.id),
      }
      let messages: MessageRecord[]
      try { messages = this.sessionHistory(session).readAllMessages() }
      catch { continue }
      for (const msg of messages) {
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
            const replyText = withoutDmHeader(String(step.resultPreview || '')).trim()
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

  saveAttachmentBuffer(fileName: string, buffer: Buffer, maxBytes: number): AttachmentRecord {
    return this.attachments.saveAttachmentBuffer(fileName, buffer, maxBytes)
  }

  saveAttachmentFromLocalFile(filePath: string, maxBytes: number): AttachmentRecord {
    return this.attachments.saveAttachmentFromLocalFile(filePath, maxBytes)
  }

  getAttachment(id: string): { record: AttachmentRecord; filePath: string } | undefined {
    return this.attachments.getAttachment(id)
  }

  readAttachmentBytes(id: string): { record: AttachmentRecord; buffer: Buffer } {
    return this.attachments.readAttachmentBytes(id)
  }

  removeAllForTest(): void {
    rmSync(this.dir, { recursive: true, force: true })
  }
}
