import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import type { BackupMode, BackupPreview, BackupStatus } from '@cete/contracts/desktop.ts'
import { readProfile, readSnapshot, saveSnapshot, writeProfile, type Snapshot } from '../storage/portable.ts'

interface Request {
  token: string
  mode: BackupMode
  path: string
  applying?: boolean
}

function validMode(mode: string): mode is BackupMode {
  return mode === 'export' || mode === 'restore' || mode === 'import'
}

function writeMarker(file: string, value: object) {
  const temp = file + '-' + randomUUID()
  writeFileSync(temp, JSON.stringify(value), { mode: 0o600, flag: 'wx', flush: true })
  renameSync(temp, file)
}

/** Main process only. Paths originate from native dialogs, never renderer arguments. */
export class BackupManager {
  private root: string
  private data: string
  private marker: string
  private result: string
  private selected?: { request: Request; snapshot?: Snapshot }

  constructor(userData: string) {
    mkdirSync(userData, { recursive: true })
    this.root = realpathSync.native(userData)
    this.data = join(this.root, 'data')
    this.marker = join(this.root, 'backup-pending.json')
    this.result = join(this.root, 'backup-result.json')
  }

  private request(): Request | undefined {
    if (!existsSync(this.marker)) return
    const value = JSON.parse(readFileSync(this.marker, 'utf8')) as Request
    if (!validMode(value.mode) || !/^[a-f0-9-]{36}$/.test(value.token) || !isAbsolute(value.path)) throw Error('Invalid pending operation')
    return value
  }

  status(): BackupStatus | undefined {
    const pending = this.request()
    if (pending) return { mode: pending.mode, state: 'queued', path: pending.path }
    if (existsSync(this.result)) return JSON.parse(readFileSync(this.result, 'utf8')) as BackupStatus
  }

  preview(mode: BackupMode, selectedPath: string): BackupPreview {
    this.selected = undefined
    if (!validMode(mode) || this.request()) throw Error('Invalid backup operation')
    const path = realpathSync.native(selectedPath)
    const token = randomUUID()
    const destination = mode === 'export' ? join(path, 'cete-' + token + '.json') : path
    const inside = relative(this.data, destination)
    if (inside !== '..' && !inside.startsWith('..' + sep) && !isAbsolute(inside)) throw Error('Choose a location outside the current data directory')
    const snapshot = mode === 'restore' ? readSnapshot(path) : readProfile(mode === 'import' ? path : this.data, mode === 'import')
    const request = { token, mode, path: destination }
    this.selected = { request, snapshot: mode === 'export' ? undefined : snapshot }
    return {
      ...request, targets: snapshot.bots.length, sessions: snapshot.sessions.length,
      messages: snapshot.sessions.reduce((n, s) => n + s.messages.length, 0),
      memories: snapshot.memories.length, skills: snapshot.skills.length, schedules: snapshot.schedules.length,
    }
  }

  private staged(id: string) { return join(this.root, 'incoming-' + id + '.json') }

  queue(token: string): BackupStatus {
    const selection = this.selected
    if (!selection || token !== selection.request.token || this.request()) throw Error('Preview required')
    const { request, snapshot } = selection
    // Freeze the approved restore input. Do not reopen an external file after confirmation.
    if (snapshot) saveSnapshot(this.staged(token), snapshot)
    writeMarker(this.marker, request)
    this.selected = undefined
    return { mode: request.mode, state: 'queued', path: request.path }
  }

  cancel() {
    this.selected = undefined
    const request = this.request()
    if (request?.applying) throw Error('Recovery in progress')
    if (request) {
      unlinkSync(this.marker)
      if (existsSync(this.staged(request.token))) unlinkSync(this.staged(request.token))
    }
    if (existsSync(this.result)) unlinkSync(this.result)
  }

  /** Call before launching the worker. Old profile directories are never deleted. */
  applyPending(): BackupMode | undefined {
    const request = this.request()
    if (!request) return
    const { token, mode, path } = request
    const previous = join(this.root, 'before-' + token)
    const incoming = join(this.root, 'restoring-' + token)
    const result: BackupStatus = { mode, path, state: 'failed' }
    try {
      if (mode === 'export') {
        if (realpathSync.native(dirname(path)) !== dirname(path) || basename(path) !== 'cete-' + token + '.json') throw Error('Invalid destination')
        saveSnapshot(path, readProfile(this.data, false))
      } else if (request.applying) {
        // Crash between directory renames: put the intact original profile back.
        if (!existsSync(this.data) && existsSync(previous)) renameSync(previous, this.data)
        if (existsSync(incoming) || !existsSync(this.data)) throw Error('Restore interrupted')
      } else {
        const snapshot = readSnapshot(this.staged(token))
        mkdirSync(incoming, { mode: 0o700 })
        writeProfile(incoming, snapshot)
        writeMarker(this.marker, { ...request, applying: true })
        if (existsSync(this.data)) {
          if (lstatSync(this.data).isSymbolicLink()) throw Error('Unexpected profile link')
          renameSync(this.data, previous)
        }
        renameSync(incoming, this.data)
      }
      result.state = 'complete'
    } catch {
      if (!existsSync(this.data) && existsSync(previous)) renameSync(previous, this.data)
    }
    if (existsSync(previous)) result.previous = previous
    writeMarker(this.result, result)
    unlinkSync(this.marker)
    if (existsSync(this.staged(token))) unlinkSync(this.staged(token))
    if (result.state === 'complete') return mode
  }
}
