import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { readHistoryDatabase } from '@cete/core/sessions/database.ts'
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SessionCatalog, type SessionRecord } from '@cete/contracts/sessions/catalog.ts'
import { AvatarPhotos } from '@cete/core/avatars.ts'
import { isPhoto } from '@cete/contracts/avatars.ts'
import { roomTurns, withinLimits } from '@cete/contracts/settings.ts'
import { isRoomMode, type BotRecord, type MessageRecord, type ScheduledTask, type SkillRecord } from '@cete/contracts/types.ts'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import { withoutSharedResult } from '@cete/core/context/history.ts'
import { readTables, writeTables, sanitizeMemory, type Note } from './portable-tables.ts'

export interface Snapshot {
  version: 1
  bots: BotRecord[]
  sessions: { session: SessionRecord; messages: MessageRecord[] }[]
  skills: SkillRecord[]
  memories: Note[]
  schedules: ScheduledTask[]
  /** Uploaded avatar photos as base64, by id. Missing in backups from before photos. */
  photos?: Record<string, string>
}

const limit = 128 * 1024 * 1024
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid Cete profile')
}
function id(s: string) {
  check(typeof s === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(s) && s === redactSecrets(s))
  return s
}
function time(n: number) {
  check(Number.isSafeInteger(n) && n >= 0)
  return n
}
function string(value: string) {
  check(typeof value === 'string')
  return redactSecrets(value)
}
function unique<T extends { id: string }>(values: T[]) {
  check(new Set(values.map(v => v.id.toLowerCase())).size === values.length)
  return values
}

// Only portable fields cross the boundary. Never copy credentials, provider URLs,
// workspace bindings, runtime privileges, tool payloads or attachment references.
function bot(b: BotRecord): BotRecord {
  check((b.kind === 'bot' || b.kind === 'room') && id(b.id).startsWith(b.kind + '-'))
  check((b.mode === 'chat' || b.mode === 'agent') && Array.isArray(b.memberIds))
  return {
    id: b.id, kind: b.kind, mode: b.mode, name: string(b.name), description: string(b.description),
    systemPrompt: string(b.systemPrompt), memberIds: b.memberIds.map(id),
    avatarColor: /^#[a-fA-F0-9]{6}$/.test(b.avatarColor) ? string(b.avatarColor) : '#4176e6',
    avatarEmoji: string(b.avatarEmoji), avatarPreset: b.avatarPreset ? id(b.avatarPreset) : undefined,
    modelConfig: { source: 'dsh' }, permissionPreset: 'read-only',
    deniedTools: b.deniedTools?.map(string), skillIds: b.skillIds?.map(id),
    skillBindings: b.skillBindings?.map(binding => ({
      skillId: id(binding.skillId), mode: binding.mode === 'always' || binding.mode === 'auto' ? binding.mode : 'manual',
    })),
    roleMemory: b.roleMemory && { enabled: b.roleMemory.enabled === true, content: string(b.roleMemory.content) },
    channelMemory: b.channelMemory ? string(b.channelMemory) : undefined, useRoleMemory: b.useRoleMemory !== false,
    roomMode: isRoomMode(b.roomMode) ? b.roomMode : undefined,
    maxTurns: b.maxTurns && Number.isInteger(b.maxTurns) ? withinLimits(b.maxTurns, roomTurns) : undefined,
    createdAtMs: time(b.createdAtMs), updatedAtMs: time(b.updatedAtMs),
  }
}

function message(m: MessageRecord): MessageRecord {
  // Early host clients used the OpenAI assistant role and omitted a success status.
  const oldAssistant = String(m.role) === 'assistant'
  const role = oldAssistant ? 'bot' : m.role
  const status = oldAssistant && m.status === undefined ? 'done' : m.status
  check(role === 'user' || role === 'bot')
  check(['done', 'aborted', 'error'].includes(status))
  return {
    seq: time(m.seq), id: id(m.id), role, text: string(withoutSharedResult(m).text), status, timestampMs: time(m.timestampMs),
    reviewTaskId: m.reviewTaskId ? id(m.reviewTaskId) : undefined,
    replyToBotId: m.replyToBotId ? id(m.replyToBotId) : undefined, replyToBotName: m.replyToBotName ? string(m.replyToBotName) : undefined,
    senderId: m.senderId ? id(m.senderId) : undefined, senderName: m.senderName ? string(m.senderName) : undefined,
    dmFromBotId: m.dmFromBotId ? id(m.dmFromBotId) : undefined, dmFromBotName: m.dmFromBotName ? string(m.dmFromBotName) : undefined,
  }
}

function catalog(b: BotRecord, data: unknown) {
  return new SessionCatalog({
    targetId: b.id, createdAtMs: b.createdAtMs, read: () => data, write: () => {}, error: reason => Error(reason),
  }).list().map(s => ({
    ...s, tags: s.tags?.map(tag => ({ color: tag.color, name: string(tag.name).slice(0, 32) })),
    title: string(s.title).slice(0, 160).trim(), parentMessageId: s.parentMessageId ? id(s.parentMessageId) : undefined,
  }))
}

function sanitize(value: Snapshot): Snapshot {
  check(value.version === 1 && Array.isArray(value.sessions))
  const bots = unique(value.bots.map(bot))
  const targets = new Map(bots.map(b => [b.id, b.kind]))
  for (const b of bots) check(b.memberIds.every(member => targets.get(member) === 'bot'))
  const grouped = new Map<string, Snapshot['sessions']>()
  for (const entry of value.sessions) {
    const key = entry.session.targetId
    check(targets.has(key))
    if (!grouped.has(key)) grouped.set(key, [])
    grouped.get(key)!.push(entry)
  }
  const sessions = bots.flatMap(b => {
    const rows = grouped.get(b.id) ?? []
    const data = { version: 1, targetId: b.id, sessions: rows.map(row => row.session) }
    return catalog(b, data).map((session, i) => {
      const messages = unique(rows[i]!.messages.map(message))
      check(messages.every((entry, idx) => idx === 0 || entry.seq > messages[idx - 1]!.seq))
      // Local project paths and permissions never travel with a profile.
      const { project, permission, ...portable } = session
      return { session: portable, messages }
    })
  })
  const skills = unique(value.skills.map(s => ({
    id: id(s.id), name: string(s.name), description: string(s.description), instructions: string(s.instructions),
    createdAtMs: time(s.createdAtMs), updatedAtMs: time(s.updatedAtMs), triggers: s.triggers?.map(string), tags: s.tags?.map(string),
  })))
  const schedules = unique(value.schedules.map(s => {
    check(targets.has(s.botId) && (s.sessionId === undefined || grouped.get(s.botId)?.some(r => r.session.id === s.sessionId)))
    return {
      id: id(s.id), botId: s.botId, name: string(s.name), prompt: string(s.prompt), sessionId: s.sessionId,
      skillIds: s.skillIds?.map(id), cron: s.cron ? string(s.cron) : undefined, intervalMinutes: time(s.intervalMinutes),
      enabled: false, nextAtMs: time(s.nextAtMs),
    }
  }))
  const memories = unique(value.memories.map(m => sanitizeMemory(m, targets)))
  const photos = Object.fromEntries(bots.flatMap(b => {
    const photo = b.avatarPreset && isPhoto(b.avatarPreset) && value.photos && Object.hasOwn(value.photos, b.avatarPreset) ? value.photos[b.avatarPreset] : undefined
    return typeof photo === 'string' ? [[b.avatarPreset!, photo]] : []
  }))
  return { version: 1, bots, sessions, skills, schedules, memories, ...(Object.keys(photos).length ? { photos } : {}) }
}

function sessionDir(dir: string, targetId: string) {
  return join(dir, 'sessions', createHash('sha256').update(targetId).digest('hex'))
}
function file(dir: string, session: SessionRecord) {
  return session.legacy ? join(dir, 'history', session.targetId + '.json') : join(sessionDir(dir, session.targetId), session.id + '.json')
}

function reader() {
  let budget = limit
  return (path: string, fallback?: unknown, binary = false) => {
    const stat = lstatSync(path, { throwIfNoEntry: false })
    if (!stat) return fallback
    check(stat.isFile() && stat.nlink === 1 && (budget -= stat.size) >= 0)
    if (binary) return readFileSync(path)
    return JSON.parse(readFileSync(path, 'utf8'))
  }
}

function folder(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  check(!stat || stat.isDirectory())
}

export function readProfile(dir: string, importing: boolean): Snapshot {
  folder(dir)
  folder(join(dir, 'sessions'))
  folder(join(dir, 'history'))
  const json = reader()
  const bots = unique((json(join(dir, 'bots.json')) as BotRecord[]).map(bot))
  function history(path: string) {
    const database = path.slice(0, -5) + '.sqlite'
    if (!lstatSync(database, { throwIfNoEntry: false })) {
      check(!lstatSync(path + '.pre-sqlite', { throwIfNoEntry: false }))
      return json(path, [])
    }
    if (!importing) return readHistoryDatabase(database)
    // Do not open a database in a user-selected directory, or copy a live journal.
    for (const suffix of ['-journal', '-wal', '-shm']) check(!lstatSync(database + suffix, { throwIfNoEntry: false }))
    const copy = json(database, undefined, true)
    const temp = mkdtempSync(join(tmpdir(), 'cete-history-'))
    try {
      const local = join(temp, 'messages.sqlite')
      writeFileSync(local, copy, { flag: 'wx', mode: 0o600 })
      return readHistoryDatabase(local)
    } finally { rmSync(temp, { recursive: true, force: true }) }
  }
  const sessions = bots.flatMap(b => {
    const root = sessionDir(dir, b.id)
    folder(root)
    return catalog(b, json(join(root, 'index.json'))).map(session => ({ session, messages: history(file(dir, session)) }))
  })
  const skills = json(join(dir, 'skills.json'), [])
  // Memory and scheduling tables stay local.
  const tables = importing ? { memories: [], schedules: [] } : readTables(dir, new Set(bots.map(b => b.id)))
  folder(join(dir, 'avatars'))
  const store = new AvatarPhotos(dir)
  const photos = Object.fromEntries(bots.flatMap(b => {
    const photo = b.avatarPreset && store.read(b.avatarPreset)
    return photo ? [[b.avatarPreset!, photo.bytes.toString('base64')]] : []
  }))
  return sanitize({ version: 1, bots, sessions, skills, ...tables, photos })
}

export function readSnapshot(path: string) {
  return sanitize(reader()(path))
}
export function saveSnapshot(path: string, value: unknown) {
  const json = JSON.stringify(value)
  check(Buffer.byteLength(json) <= limit)
  writeFileSync(path, json, { flag: 'wx', mode: 0o600, flush: true })
}

export function writeProfile(dir: string, value: Snapshot) {
  saveSnapshot(join(dir, 'bots.json'), value.bots)
  saveSnapshot(join(dir, 'skills.json'), value.skills)
  saveSnapshot(join(dir, 'seed-state.json'), { assistantSeeded: true })
  // The id is made from the content again, so a changed picture cannot take a known id.
  for (const photo of Object.values(value.photos ?? {})) new AvatarPhotos(dir).save(Buffer.from(photo, 'base64'))
  mkdirSync(join(dir, 'history'))
  for (const b of value.bots) {
    const root = sessionDir(dir, b.id)
    const rows = value.sessions.filter(row => row.session.targetId === b.id)
    mkdirSync(root, { recursive: true })
    saveSnapshot(join(root, 'index.json'), { version: 1, targetId: b.id, sessions: rows.map(r => r.session) })
    for (const row of rows) saveSnapshot(file(dir, row.session), row.messages)
  }
  writeTables(dir, value.memories, value.schedules)
}
