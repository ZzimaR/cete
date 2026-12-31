import { isAgentPermissionPreset, type AgentPermissionPreset } from '../types.ts'
import { followProjectMove, type SessionWorkspace } from './workspace.ts'

export interface SessionProject {
  /** The registered project. Missing for the managed workspace. */
  id?: string
  /** An empty path explicitly selects the managed workspace. */
  cwd: string
  extraCwds?: string[]
}

export interface SessionAccess {
  project?: SessionProject
  workspace?: SessionWorkspace
  /** Legacy read-only additions to an inherited workspace. */
  extraCwds?: string[]
  permission?: AgentPermissionPreset
  /** Per-member permission overrides for a room session. Missing entries follow the member's own default. */
  memberPermissions?: Record<string, AgentPermissionPreset>
}

/** Explicit session references never resolve through a display name or UI selection. */
export interface SessionRef {
  targetId: string
  sessionId: string
}

/** String targets are the original, single-history store API. */
export type HistoryTarget = string | SessionRef

export interface SessionListItem extends SessionRecord {
  messageCount: number
  /** Last 100 public room replies, newest first. Read positions stay on the device. */
  replyTimes?: number[]
  lastPreview?: string
  lastAtMs?: number
}

export type SessionContextMode = 'standard' | 'clean'

/** IDs passed to older consumers are omitted only for the original conversation. */
export function historyTarget(targetId: string, sessionId?: string): HistoryTarget {
  return sessionId === undefined ? targetId : { targetId, sessionId }
}

export interface SessionTag { color: number; name: string }
export interface SessionOrganization {
  tags?: SessionTag[]
  muted?: boolean
}

function validOrganization({ tags, muted }: SessionOrganization) {
  return (muted === undefined || typeof muted === 'boolean') &&
    (tags === undefined || (Array.isArray(tags) && tags.length <= 7 &&
      tags.every(tag => tag && Number.isInteger(tag.color) && tag.color >= 0 && tag.color < 7 &&
        typeof tag.name === 'string' && tag.name.length <= 32 && !/[\x00-\x1f]/.test(tag.name)) &&
      new Set(tags.map(tag => tag.color)).size === tags.length))
}

export interface SessionRecord extends SessionAccess, SessionOrganization {
  contextMode?: SessionContextMode
  /** Reasoning strength of this session. Missing means the agent's default. */
  reasoningEffort?: string
  /** Quicker replies at a higher usage. Without a value the model decides. Ignored by models that do not offer it. */
  fast?: boolean
  /** Agents only read and propose until the user starts the work. */
  planMode?: boolean
  parentSessionId?: string
  parentMessageId?: string
  id: string
  targetId: string
  /** The untitled legacy session gets a localized label from the client. */
  title: string
  legacy: boolean
  createdAtMs: number
  updatedAtMs: number
  archivedAtMs?: number
}

export interface CreateSessionInput extends SessionAccess {
  contextMode?: SessionContextMode
  title: string
  reasoningEffort?: string
  fast?: boolean
  planMode?: boolean
  clientRequestId?: string
}

type StoredSession = SessionRecord & { clientRequestId?: string }

export interface SessionCatalogData {
  version: 1
  targetId: string
  sessions: StoredSession[]
}

interface CatalogOptions {
  targetId: string
  createdAtMs: number
  /** Return undefined only when the catalog does not exist. */
  read(): unknown
  /** Follow a project folder that was moved after the session was created. */
  resolveProject?(project: SessionProject): SessionProject
  write(data: SessionCatalogData): void
  error(message: string, code: 'CETE_INVALID_ARGS' | 'CETE_NOT_FOUND' | 'CETE_RUN_FAILED'): Error
}

export function legacySessionId(targetId: string): string {
  return `legacy:${targetId}`
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

function validTitle(title: unknown): title is string {
  return typeof title === 'string' && title.length > 0 && title.length <= 160 &&
    title === title.trim() && !/[\u0000-\u001f\u007f]/.test(title)
}

function validRequestId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9._:-]{1,128}$/.test(value)
}

/** Levels are named by the model, so only the shape is checked. */
function validEffort(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9._-]{1,40}$/.test(value)
}

function validMemberPermissions(value: unknown): value is Record<string, AgentPermissionPreset> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  for (const [id, preset] of Object.entries(value as Record<string, unknown>)) {
    if (!id || !isAgentPermissionPreset(preset)) return false
  }
  return true
}

function cleanMemberPermissions(value?: Record<string, AgentPermissionPreset>): Record<string, AgentPermissionPreset> | undefined {
  if (!value) return undefined
  const entries = Object.entries(value).filter(([id, preset]) => Boolean(id) && isAgentPermissionPreset(preset))
  return entries.length ? Object.fromEntries(entries) : undefined
}

function publicSession({ tags, muted, project, workspace, extraCwds, permission, memberPermissions, reasoningEffort, fast, planMode, parentSessionId, parentMessageId, contextMode, id, targetId, title, legacy, createdAtMs, updatedAtMs, archivedAtMs }: StoredSession): SessionRecord {
  const members = cleanMemberPermissions(memberPermissions)
  return {
    id, targetId, title, legacy, createdAtMs, updatedAtMs,
    ...(project && { project }), ...(permission && { permission }),
    ...(workspace && { workspace }),
    ...(extraCwds?.length && { extraCwds }),
    ...(members && { memberPermissions: members }),
    ...(contextMode ? { contextMode } : {}),
    ...(reasoningEffort ? { reasoningEffort } : {}),
    ...(fast !== undefined ? { fast } : {}),
    ...(tags?.length ? { tags: tags.map(({ color, name }) => ({ color, name })) } : {}),
    ...(muted ? { muted } : {}),
    ...(planMode ? { planMode } : {}),
    ...(parentSessionId ? { parentSessionId, parentMessageId } : {}),
    ...(archivedAtMs !== undefined ? { archivedAtMs } : {}),
  }
}

function validTimestamps({ createdAtMs, updatedAtMs, archivedAtMs, legacy }: SessionRecord): boolean {
  if (!Number.isSafeInteger(createdAtMs) || createdAtMs < 0 ||
      !Number.isSafeInteger(updatedAtMs) || updatedAtMs < createdAtMs) return false
  return archivedAtMs === undefined || (!legacy && Number.isSafeInteger(archivedAtMs) &&
    archivedAtMs >= createdAtMs && archivedAtMs <= updatedAtMs)
}

function paths(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(path => typeof path === 'string')
}

function validCatalog(data: unknown, targetId: string): data is SessionCatalogData {
  const catalog = data as Partial<SessionCatalogData> | null
  if (catalog?.version !== 1 || catalog.targetId !== targetId || !Array.isArray(catalog.sessions)) return false
  const ids = new Set<string>()
  const requests = new Set<string>()
  const legacyId = legacySessionId(targetId)
  for (const item of catalog.sessions) {
    if (!item || item.targetId !== targetId || typeof item.id !== 'string' || ids.has(item.id)) return false
    if (item.legacy !== (item.id === legacyId) || (!item.legacy && !uuid.test(item.id))) return false
    if (!validTitle(item.title) && !(item.legacy && item.title === '')) return false
    if (item.contextMode !== undefined && (item.legacy || !['standard', 'clean'].includes(item.contextMode))) return false
    if (item.parentSessionId !== undefined || item.parentMessageId !== undefined) {
      if (item.legacy || !item.parentSessionId || !ids.has(item.parentSessionId) ||
          typeof item.parentMessageId !== 'string' || !item.parentMessageId) return false
    }
    if (item.project !== undefined && (item.legacy || typeof item.project?.cwd !== 'string' ||
      (item.project.id !== undefined && !uuid.test(item.project.id)) ||
      (item.project.extraCwds !== undefined && !paths(item.project.extraCwds)))) return false
    if (item.extraCwds !== undefined && (item.project || !paths(item.extraCwds))) return false
    if (item.workspace !== undefined && (typeof item.workspace?.cwd !== 'string' ||
      !paths(item.workspace.extraCwds) || !paths(item.workspace.writeCwds))) return false
    if (item.permission !== undefined && !isAgentPermissionPreset(item.permission)) return false
    if (item.memberPermissions !== undefined && !validMemberPermissions(item.memberPermissions)) return false
    if (item.reasoningEffort !== undefined && !validEffort(item.reasoningEffort)) return false
    if (!validOrganization(item)) return false
    if (item.fast !== undefined && typeof item.fast !== 'boolean') return false
    if (item.planMode !== undefined && typeof item.planMode !== 'boolean') return false
    if (!validTimestamps(item)) return false
    ids.add(item.id)
    if (item.clientRequestId !== undefined) {
      if (item.legacy || !validRequestId(item.clientRequestId) || requests.has(item.clientRequestId)) return false
      requests.add(item.clientRequestId)
    }
  }
  return ids.has(legacyId)
}

/** Bound to one verified target. The adapter serializes each mutation across hosts. */
export class SessionCatalog {
  private readonly options: CatalogOptions

  constructor(options: CatalogOptions) {
    if (!options.targetId || !Number.isSafeInteger(options.createdAtMs) || options.createdAtMs < 0) {
      throw options.error('Invalid session target.', 'CETE_INVALID_ARGS')
    }
    this.options = options
  }

  private load(): SessionCatalogData {
    const { targetId, createdAtMs } = this.options
    const data = this.options.read()
    if (data === undefined) {
      return {
        version: 1, targetId,
        sessions: [{ id: legacySessionId(targetId), targetId, legacy: true, title: '', createdAtMs, updatedAtMs: createdAtMs }],
      }
    }
    if (!validCatalog(data, targetId)) throw this.options.error('Invalid session catalog.', 'CETE_RUN_FAILED')
    const { resolveProject } = this.options
    if (!resolveProject) return data
    const sessions = data.sessions.map(row => {
      if (!row.project) return row
      const project = resolveProject(row.project)
      if (!row.workspace || project.cwd === row.project.cwd) return { ...row, project }
      return { ...row, project, workspace: followProjectMove(row.workspace, row.project.cwd, project.cwd) }
    })
    return { ...data, sessions }
  }

  private find(data: SessionCatalogData, id: string): StoredSession {
    const row = data.sessions.find(session => session.id === id)
    if (!row) throw this.options.error('Session not found for this target.', 'CETE_NOT_FOUND')
    return row
  }

  private title(value: string): string {
    const title = typeof value === 'string' ? value.trim() : ''
    if (!validTitle(title)) throw this.options.error('Session title must be a single line of 1–160 characters.', 'CETE_INVALID_ARGS')
    return title
  }

  private effort(value?: string): string | undefined {
    if (value === undefined || value === '') return undefined
    if (!validEffort(value)) throw this.options.error('Invalid reasoning effort.', 'CETE_INVALID_ARGS')
    return value
  }

  list(): SessionRecord[] {
    return this.load().sessions.map(publicSession)
  }

  get(sessionId = legacySessionId(this.options.targetId)): SessionRecord {
    return publicSession(this.find(this.load(), sessionId))
  }

  byRequest(id: string): SessionRecord | undefined {
    const existing = this.load().sessions.find(row => row.clientRequestId === id)
    return existing && publicSession(existing)
  }

  create(input: CreateSessionInput, initialize?: (destination: SessionRecord) => void): SessionRecord {
    return this.insert(this.load(), input, initialize && { initialize })
  }

  branch(sessionId: string, messageId: string, input: Partial<CreateSessionInput>,
    initialize: (source: SessionRecord, destination: SessionRecord) => void): SessionRecord {
    const data = this.load()
    const source = this.find(data, sessionId)
    if (!messageId || typeof messageId !== 'string') throw this.options.error('Missing message id.', 'CETE_INVALID_ARGS')
    if (input.contextMode !== undefined && input.contextMode !== (source.contextMode ?? 'standard')) {
      throw this.options.error('Branches inherit the source context mode.', 'CETE_INVALID_ARGS')
    }
    const readOnlyMembers = source.memberPermissions
      ? cleanMemberPermissions(Object.fromEntries(Object.entries(source.memberPermissions).filter(([, preset]) => preset === 'read-only')))
      : undefined
    return this.insert(data, {
      project: source.project, extraCwds: source.extraCwds,
      ...(source.workspace && { workspace: { ...source.workspace, writeCwds: [] } }),
      permission: source.permission === 'read-only' || input.permission === 'read-only' ? 'read-only' : undefined,
      ...(readOnlyMembers ? { memberPermissions: readOnlyMembers } : {}),
      contextMode: source.contextMode, reasoningEffort: source.reasoningEffort, fast: source.fast, clientRequestId: input.clientRequestId,
      title: input.title ?? (source.title || new Date().toISOString()),
    }, {
      parentSessionId: source.id, parentMessageId: messageId,
      initialize: destination => initialize(publicSession(source), destination),
    })
  }

  private insert(data: SessionCatalogData, input: CreateSessionInput, branch?: {
    parentSessionId?: string
    parentMessageId?: string
    initialize(destination: SessionRecord): void
  }): SessionRecord {
    const title = this.title(input?.title)
    const { clientRequestId, contextMode } = input
    const reasoningEffort = this.effort(input.reasoningEffort)
    if (contextMode !== undefined && contextMode !== 'standard' && contextMode !== 'clean') {
      throw this.options.error('Unknown session context mode.', 'CETE_INVALID_ARGS')
    }
    if (clientRequestId !== undefined) {
      if (!validRequestId(clientRequestId)) throw this.options.error('Invalid client request id.', 'CETE_INVALID_ARGS')
      const existing = data.sessions.find(row => row.clientRequestId === clientRequestId)
      if (existing) {
        if (existing.parentSessionId !== branch?.parentSessionId || existing.parentMessageId !== branch?.parentMessageId) {
          throw this.options.error('Session request already used for a different source.', 'CETE_INVALID_ARGS')
        }
        if (JSON.stringify(existing.project) !== JSON.stringify(input.project) || existing.permission !== input.permission
          || JSON.stringify(existing.workspace) !== JSON.stringify(input.workspace)
          || JSON.stringify(existing.extraCwds ?? []) !== JSON.stringify(input.extraCwds ?? [])
          || JSON.stringify(cleanMemberPermissions(existing.memberPermissions)) !== JSON.stringify(cleanMemberPermissions(input.memberPermissions))) {
          throw this.options.error('Session request already used with different project settings.', 'CETE_INVALID_ARGS')
        }
        if ((existing.contextMode ?? 'standard') !== (contextMode ?? 'standard')) {
          throw this.options.error('Session request already used with a different context mode.', 'CETE_INVALID_ARGS')
        }
        return publicSession(existing)
      }
    }
    const now = Date.now()
    const memberPermissions = cleanMemberPermissions(input.memberPermissions)
    const row: StoredSession = {
      ...(input.project && { project: input.project }), ...(input.permission && { permission: input.permission }),
      ...(input.workspace && { workspace: input.workspace }),
      ...(!input.project && input.extraCwds?.length && { extraCwds: input.extraCwds }),
      ...(memberPermissions && { memberPermissions }),
      id: globalThis.crypto.randomUUID(), targetId: data.targetId, legacy: false, title, ...(contextMode ? { contextMode } : {}),
      ...(reasoningEffort ? { reasoningEffort } : {}),
      ...(typeof input.fast === 'boolean' ? { fast: input.fast } : {}),
      ...(input.planMode === true ? { planMode: true } : {}),
      createdAtMs: now, updatedAtMs: now, ...(clientRequestId ? { clientRequestId } : {}),
      ...(branch ? { parentSessionId: branch.parentSessionId, parentMessageId: branch.parentMessageId } : {}),
    }
    // Publish only after the independent history is durable. Retries skip initialization.
    branch?.initialize(publicSession(row))
    this.options.write({ ...data, sessions: [...data.sessions, row] })
    return publicSession(row)
  }

  private update(id: string, changes: { title: string } | { archived: boolean }): SessionRecord {
    const data = this.load()
    const previous = this.find(data, id)
    const row = { ...previous }
    const now = Math.max(Date.now(), row.updatedAtMs)
    if ('title' in changes) {
      if (row.title === changes.title) return publicSession(row)
      row.title = changes.title
    } else {
      if (changes.archived === (row.archivedAtMs !== undefined)) return publicSession(row)
      if (row.legacy) throw this.options.error('The legacy session cannot be archived.', 'CETE_INVALID_ARGS')
      if (changes.archived) row.archivedAtMs = now
      else delete row.archivedAtMs
    }
    row.updatedAtMs = now
    this.options.write({ ...data, sessions: data.sessions.map(item => item === previous ? row : item) })
    return publicSession(row)
  }

  setWorkspace(id: string, workspace: SessionWorkspace) {
    return this.change(id, row => {
      row.workspace = workspace
      delete row.extraCwds
      if (row.project) delete row.project.extraCwds
    })
  }

  configure(id: string, permission?: AgentPermissionPreset, extraCwds?: string[], memberPermissions?: Record<string, AgentPermissionPreset>): SessionRecord {
    const data = this.load()
    const row = this.find(data, id)
    if (permission) row.permission = permission
    else delete row.permission
    if (memberPermissions !== undefined) {
      const cleaned = cleanMemberPermissions(memberPermissions)
      if (cleaned) row.memberPermissions = cleaned
      else delete row.memberPermissions
    }
    if (row.project && extraCwds) row.project = { ...row.project, extraCwds }
    else if (extraCwds?.length) row.extraCwds = extraCwds
    else if (extraCwds) delete row.extraCwds
    row.updatedAtMs = Math.max(row.updatedAtMs, Date.now())
    this.options.write(data)
    return publicSession(row)
  }

  /** An empty level follows the agent again. This is a preference, so the session keeps its place in the list. */
  setEffort(id: string, value: string): SessionRecord {
    const effort = this.effort(value)
    const data = this.load()
    const row = this.find(data, id)
    if (effort) row.reasoningEffort = effort
    else delete row.reasoningEffort
    this.options.write(data)
    return publicSession(row)
  }

  organize(id: string, patch: SessionOrganization): SessionRecord {
    const data = this.load()
    const row = this.find(data, id)
    if (!validOrganization(patch)) throw this.options.error('Invalid session preferences.', 'CETE_INVALID_ARGS')
    if (patch.tags !== undefined) row.tags = patch.tags.map(({ color, name }) => ({ color, name: name.trim() }))
    if (patch.muted !== undefined) row.muted = patch.muted
    this.options.write(data)
    return publicSession(row)
  }

  setPlanMode(id: string, on: boolean) { return this.change(id, row => { if (on) row.planMode = true; else delete row.planMode }) }

  /** Off is kept as well, because a model can be quick by default. */
  setFast(id: string, on: boolean) { return this.change(id, row => { row.fast = on }) }

  private change(id: string, edit: (row: StoredSession) => void): SessionRecord {
    const data = this.load()
    const row = this.find(data, id)
    edit(row)
    this.options.write(data)
    return publicSession(row)
  }

  rename(sessionId: string, title: string): SessionRecord {
    return this.update(sessionId, { title: this.title(title) })
  }

  archive(sessionId: string): SessionRecord {
    return this.update(sessionId, { archived: true })
  }

  restore(sessionId: string): SessionRecord {
    return this.update(sessionId, { archived: false })
  }
}
