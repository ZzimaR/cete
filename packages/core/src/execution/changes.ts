import { grantsWrite } from '@cete/contracts/desktop.ts'
import { randomUUID } from 'node:crypto'
import {
  closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, realpathSync,
  renameSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { diffLines } from 'diff'
import type { SessionRecord } from '@cete/contracts/sessions/catalog.ts'
import { historyTarget } from '@cete/contracts/sessions/catalog.ts'
import type { FileChange, ChangeDetail } from '@cete/contracts/types.ts'
import { containsSecretPattern } from '@cete/contracts/secret-patterns.ts'
import { imageName, isPreviewPath } from '@cete/contracts/workspacePreview.ts'
import { CeteError } from '../errors.ts'
import { atomicWriteJson, readJsonFile, tryClaimExecution } from '../persistence.ts'
import { sessionDirectory } from '../session-files.ts'
import type { CeteStore } from '../store.ts'
import { lineView, replaceText } from './text-edit.ts'

interface Snapshot {
  text: string | null
  mode?: number
}
interface Version {
  root: string
  session: string
  actor: string
  file: string
  before: Snapshot
  after: Snapshot
}

function lockKey(path: string) {
  const key = resolve(path)
  return 'cete-path:' + (process.platform === 'win32' ? key.toLowerCase() : key)
}

export function outsideData(store: CeteStore, path: string, desktop: boolean) {
  return [store.dataDir, store.physicalDataDir].every(dir => {
    const rel = relative(desktop ? dirname(dir) : dir, path)
    return isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)
  })
}

function checkedLocation(store: CeteStore, session: SessionRecord, root: string, file: string, desktop: boolean) {
  if (!isPreviewPath(file) || imageName.test(file) || containsSecretPattern(file)) return false
  const path = join(root, file)
  const owner = session.project ?? store.requireBot(session.targetId)
  return !owner.cwd || outsideData(store, path, desktop)
}

// Keep missing files distinct from empty ones. Only regular, bounded, exact UTF-8
// versions are eligible. Never persist redacted bytes as a restorable snapshot.
function snapshot(root: string, file: string): Snapshot | undefined {
  let path = root
  try {
    if (relative(root, realpathSync.native(root))) return
    for (const part of file.split('/')) {
      path = join(path, part)
      const stat = lstatSync(path, { throwIfNoEntry: false })
      if (!stat) return { text: null }
      if (stat.isSymbolicLink() || relative(path, realpathSync.native(path))) return
    }
    const stat = lstatSync(path)
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 256 * 1024) return
    const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
    try {
      const same = (s: typeof stat) => s.ino === stat.ino && s.dev === stat.dev && s.nlink === 1 &&
        s.ctimeMs === stat.ctimeMs && s.mtimeMs === stat.mtimeMs && s.size === stat.size
      if (!same(fstatSync(fd))) return
      const text = new TextDecoder('utf8', { fatal: true, ignoreBOM: true }).decode(readFileSync(fd))
      if (!same(fstatSync(fd)) || !same(lstatSync(path)) || text.includes('\0') || containsSecretPattern(text)) return
      return { text, mode: stat.mode & 0o777 }
    } finally { closeSync(fd) }
  } catch { return }
}

function same(a: Snapshot | undefined, b: Snapshot) {
  return a && a.text === b.text && a.mode === b.mode
}

/** The text a write or edit call asked for, when its arguments settle it. */
function requestedText(name: string, args: unknown, before: string | null) {
  const input = args as { content?: unknown; old_string?: unknown; new_string?: unknown; replace_all?: unknown }
  if (name === 'write' && typeof input.content === 'string') return input.content
  if (name === 'edit' && before !== null && typeof input.old_string === 'string' && typeof input.new_string === 'string') {
    return replaceText(before, input.old_string, input.new_string, input.replace_all === true).text
  }
}

function compare(v: Version) {
  return diffLines(v.before.text ?? '', v.after.text ?? '', { maxEditLength: 3000, timeout: 75 })
}

function storage(store: CeteStore, target: string, id: string) {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw new CeteError('Invalid file version.', 'CETE_INVALID_ARGS')
  const path = join(sessionDirectory(store.dataDir, target), 'change-' + id + '.json')
  if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) throw new CeteError('Invalid storage.', 'CETE_INVALID_ARGS')
  return path
}

export class ChangeJournal {
  private versions = new Map<string, Version>()
  private skipped = new Set<string>()
  private bytes = 0
  private store: CeteStore
  private session: SessionRecord
  private root: string
  private actor: string
  private desktop: boolean
  constructor(store: CeteStore, session: SessionRecord, root: string, actor: string, desktop: boolean) {
    this.store = store
    this.session = session
    this.root = store.physicalWorkspacePath(root)
    this.actor = actor
    this.desktop = desktop
  }
  lock = (path: string) => lockKey(this.store.physicalWorkspacePath(path))

  begin(destinations: string[], name: string, args: unknown) {
    const { store, session, root, actor, desktop } = this
    const entries = new Map<string, Snapshot>()
    for (const path of destinations) {
      if (entries.size + this.versions.size >= 64 || this.bytes >= 4 * 1024 * 1024) break
      const file = relative(root, store.physicalWorkspacePath(path)).split(sep).join('/')
      if (this.skipped.has(file) || !checkedLocation(store, session, root, file, desktop)) continue
      const before = snapshot(root, file)
      if (before) entries.set(file, before)
    }
    return () => {
      for (const [file, before] of entries) {
        const after = snapshot(root, file)
        const previous = this.versions.get(file)
        const expected = requestedText(name, args, before.text)
        // Hosts may keep or normalize line endings, so compare the text itself.
        const matches = expected === undefined || (after?.text != null && lineView(after.text) === lineView(expected))
        if (!after || !matches || (previous && !same(before, previous.after))) {
          // Another writer intervened between two calls. Do not claim its edits.
          this.versions.delete(file)
          this.skipped.add(file)
          continue
        }
        if (before.text === after.text) continue
        this.bytes += Buffer.byteLength(before.text ?? '') + Buffer.byteLength(after.text ?? '')
        if (this.bytes > 4 * 1024 * 1024) break
        this.versions.set(file, { root, actor, session: session.id, file, before: previous?.before ?? before, after })
      }
    }
  }

  save() {
    const changes: FileChange[] = []
    for (const version of this.versions.values()) {
      if (version.before.text === version.after.text) continue
      try {
        const parts = compare(version)
        if (!parts) continue
        const id = randomUUID()
        atomicWriteJson(storage(this.store, this.session.targetId, id), version)
        changes.push({ id, file: version.file,
          kind: version.before.text === null ? 'add' : version.after.text === null ? 'delete' : 'edit',
          added: parts.reduce((n, p) => n + (p.added ? p.count : 0), 0),
          removed: parts.reduce((n, p) => n + (p.removed ? p.count : 0), 0) })
      } catch { /* Optional receipts must never turn a completed write into a retry. */ }
    }
    return changes.length ? changes : undefined
  }
}

function conflict(): never {
  throw new CeteError('文件或权限已变化，未覆盖当前内容。请重新核对。', 'CETE_MESSAGE_CONFLICT')
}

function replace(root: string, file: string, expected: Snapshot, next: Snapshot) {
  const path = join(root, file)
  if (!same(snapshot(root, file), expected)) conflict()
  if (next.text === null) return unlinkSync(path)
  if (expected.text === null) return writeFileSync(path, next.text, { flag: 'wx', mode: next.mode })
  const tmp = path + '.' + randomUUID() + '.tmp'
  writeFileSync(tmp, next.text, { flag: 'wx', mode: next.mode })
  try {
    if (!same(snapshot(root, file), expected)) conflict()
    renameSync(tmp, path)
  } finally {
    if (lstatSync(tmp, { throwIfNoEntry: false })) unlinkSync(tmp)
  }
}

// The request only identifies a published receipt. Paths and replacement bytes
// always come from the private, session-bound record.
export function inspectChange(store: CeteStore, target: string, sid: string | undefined, message: string,
  id: string, desktop: boolean, action?: 'undo' | 'redo'): ChangeDetail {
  const session = store.getSession(target, sid)
  const msg = store.getMessagesAround(historyTarget(target, sid), message, 0)?.[0]
  const receipt = msg?.changes?.find(c => c.id === id)
  if (!receipt || msg?.id !== message || msg.role !== 'bot') conflict()
  const v = readJsonFile<Version | null>(storage(store, target, id), null)
  const root = store.physicalWorkspacePath(store.listWorkspaceFiles(target, false, sid).workspaceDir)
  if (!v || v.session !== session.id || msg.senderId !== v.actor || v.file !== receipt.file ||
    relative(root, v.root) || !checkedLocation(store, session, root, v.file, desktop)) conflict()
  const actor = store.requireBot(v.actor)
  const owner = store.requireBot(target)
  const writable = session.archivedAtMs === undefined && actor.permissionPreset !== 'read-only' &&
    session.permission !== 'read-only' && (target === actor.id || owner.memberIds.includes(actor.id)) &&
    (!desktop || (session.project ? grantsWrite(session.permission) :
      !owner.cwd || (grantsWrite(session.permission) && target === actor.id) ||
      (owner.workspaceWriteCwds ?? [owner.cwd]).includes(root)))
  const release = tryClaimExecution(store.dataDir, 'file', lockKey(join(root, v.file)))
  if (!release) conflict()
  try {
    const parts = compare(v)
    if (!parts) conflict()
    if (action) {
      if (!writable) conflict()
      if (action === 'undo') replace(root, v.file, v.after, v.before)
      else if (action === 'redo') replace(root, v.file, v.before, v.after)
      else conflict()
    }
    const current = snapshot(root, v.file)
    return { before: v.before.text, after: v.after.text, writable,
      state: same(current, v.after) ? 'applied' : same(current, v.before) ? 'undone' : 'conflict',
      lines: parts.map(part => ({ type: part.added ? 'add' : part.removed ? 'delete' : 'same', value: part.value })) }
  } finally { release() }
}
