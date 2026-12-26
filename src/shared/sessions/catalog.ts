/** Explicit session references never resolve through a display name or UI selection. */
export interface SessionRef {
  targetId: string
  sessionId: string
}

/** String targets are the original, single-history store API. */
export type HistoryTarget = string | SessionRef

export interface SessionListItem extends SessionRecord {
  messageCount: number
  lastPreview?: string
  lastAtMs?: number
}

export interface SessionRecord {
  id: string
  targetId: string
  /** The untitled legacy session gets a localized label from the client. */
  title: string
  legacy: boolean
  createdAtMs: number
  updatedAtMs: number
  archivedAtMs?: number
}

export interface CreateSessionInput {
  title: string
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

function publicSession({ id, targetId, title, legacy, createdAtMs, updatedAtMs, archivedAtMs }: StoredSession): SessionRecord {
  return { id, targetId, title, legacy, createdAtMs, updatedAtMs, ...(archivedAtMs !== undefined ? { archivedAtMs } : {}) }
}

function validTimestamps({ createdAtMs, updatedAtMs, archivedAtMs, legacy }: SessionRecord): boolean {
  if (!Number.isSafeInteger(createdAtMs) || createdAtMs < 0 ||
      !Number.isSafeInteger(updatedAtMs) || updatedAtMs < createdAtMs) return false
  return archivedAtMs === undefined || (!legacy && Number.isSafeInteger(archivedAtMs) &&
    archivedAtMs >= createdAtMs && archivedAtMs <= updatedAtMs)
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
    return data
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

  list(): SessionRecord[] {
    return this.load().sessions.map(publicSession)
  }

  get(sessionId = legacySessionId(this.options.targetId)): SessionRecord {
    return publicSession(this.find(this.load(), sessionId))
  }

  create(input: CreateSessionInput): SessionRecord {
    const title = this.title(input?.title)
    const { clientRequestId } = input
    const data = this.load()
    if (clientRequestId !== undefined) {
      if (!validRequestId(clientRequestId)) throw this.options.error('Invalid client request id.', 'CETE_INVALID_ARGS')
      const existing = data.sessions.find(row => row.clientRequestId === clientRequestId)
      if (existing) return publicSession(existing)
    }
    const now = Date.now()
    const row: StoredSession = {
      id: globalThis.crypto.randomUUID(), targetId: data.targetId, legacy: false, title,
      createdAtMs: now, updatedAtMs: now, ...(clientRequestId ? { clientRequestId } : {}),
    }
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
