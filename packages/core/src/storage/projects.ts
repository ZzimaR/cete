import { createHash, randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { ProjectNotes, ProjectNotesCopy, ProjectRecord } from '@cete/contracts/projects.ts'
import type { SessionProject } from '@cete/contracts/sessions/catalog.ts'
import type { BotRecord } from '@cete/contracts/types.ts'
import { CeteError } from '../errors.ts'
import { atomicWriteJson, fileRevision, readJsonFile } from '../persistence.ts'
import { openCatalog, rejectLinks, sessionDirectory } from '../session-files.ts'
import { readRepairable } from './damaged.ts'

type StoredProject = ProjectRecord & ProjectNotes & {
  recentByTarget?: Record<string, number | null>
  /** Match the owner of local drafts, even if a built-in room is later recreated with the same id. */
  draftOwners?: Record<string, number>
}
interface ProjectFile { version: 1; projects: StoredProject[] }

const samePath = (a: string, b: string) => relative(a, b) === ''

/**
 * The folders agents and rooms work in. Changes are read-modify-write: call them with the store lock held.
 */
export class ProjectStore {
  private readonly dir: string
  private readonly file: string
  private readonly listBots: () => BotRecord[]
  private cached?: { revision: string | undefined; projects: StoredProject[] }

  constructor(dir: string, listBots: () => BotRecord[]) {
    this.dir = dir
    this.file = join(dir, 'projects.json')
    this.listBots = listBots
  }

  /** Register the folders an earlier version kept in sessions, roles and one notes file per role. */
  adopt() {
    if (fileRevision(this.file)) return
    const { data, replaced } = this.collect()
    atomicWriteJson(this.file, data)
    for (const path of replaced) {
      try { rmSync(path, { force: true }) } catch { /* Its content is already in the new file. */ }
    }
  }

  list(scope?: { targetId: string; createdAtMs: number; projects: ReadonlyMap<string, number>; cwd?: string }): ProjectRecord[] {
    return this.read().flatMap(({ id, cwd, createdAtMs, openedAtMs, recentByTarget, draftOwners }) => {
      if (scope) {
        const sessionTime = scope.projects.get(id)
        const owner = draftOwners?.[scope.targetId]
        // A folder chosen for a draft can be restored before the first session exists.
        if (sessionTime === undefined && owner !== scope.createdAtMs && !(scope.cwd && samePath(scope.cwd, cwd))) return []
        const recent = recentByTarget && Object.hasOwn(recentByTarget, scope.targetId) &&
          (owner === undefined || owner === scope.createdAtMs) ? recentByTarget[scope.targetId] : undefined
        openedAtMs = recent === null ? undefined : recent ?? sessionTime
      }
      return [{ id, cwd, createdAtMs, ...(openedAtMs !== undefined && { openedAtMs }) }]
    })
  }

  at(cwd: string | undefined): ProjectRecord | undefined {
    return cwd ? this.read().find(project => samePath(project.cwd, cwd)) : undefined
  }

  require(id: string): StoredProject {
    const project = this.read().find(item => item.id === id)
    if (!project) throw new CeteError('Project not found.', 'CETE_NOT_FOUND')
    return project
  }

  /** Follow the registered folder. Sessions from before projects had an id are matched by path. */
  resolver(): (project: SessionProject) => SessionProject {
    const projects = this.read()
    return project => {
      if (!project.cwd) return project
      const known = projects.find(item => item.id === project.id) ?? projects.find(item => samePath(item.cwd, project.cwd))
      return known ? { ...project, id: known.id, cwd: known.cwd } : project
    }
  }

  ensure(cwd: string): ProjectRecord {
    const known = this.at(cwd)
    if (known) return known
    const project: StoredProject = { id: randomUUID(), cwd, notes: '', createdAtMs: Date.now() }
    this.write([...this.read(), project])
    return project
  }

  open(cwd: string, target?: Pick<BotRecord, 'id' | 'createdAtMs'>) {
    const { id } = this.ensure(cwd)
    if (target) this.setRecent(id, target.id, Date.now(), target.createdAtMs)
    else this.change(id, project => ({ ...project, openedAtMs: Date.now() }))
  }

  hide(id: string, targetId?: string) {
    if (targetId !== undefined) this.setRecent(id, targetId, null)
    else this.change(id, ({ openedAtMs: _, ...project }) => project)
  }

  private setRecent(id: string, targetId: string, openedAtMs: number | null, owner?: number) {
    this.change(id, project => ({
      ...project, recentByTarget: { ...project.recentByTarget, [targetId]: openedAtMs },
      ...(owner !== undefined && { draftOwners: { ...project.draftOwners, [targetId]: owner } }),
    }))
  }

  move(id: string, cwd: string) {
    const owner = this.at(cwd)
    if (owner && owner.id !== id) throw new CeteError('这个文件夹已经是另一个项目。', 'CETE_INVALID_ARGS')
    this.change(id, project => ({ ...project, cwd }))
  }

  notes(id: string, targetId: string): ProjectNotes {
    const { notes, copies } = this.require(id)
    if (!copies) return { notes }
    return { notes: copies.find(copy => copy.targetId === targetId)?.notes ?? '', copies }
  }

  saveNotes(id: string, targetId: string, notes: string, expected: string) {
    if (this.notes(id, targetId).notes !== expected) {
      throw new CeteError('项目约定已更新，请重新打开。', 'CETE_MESSAGE_CONFLICT')
    }
    this.change(id, ({ copies: _, ...project }) => ({ ...project, notes }))
  }

  private read(): StoredProject[] {
    const revision = fileRevision(this.file)
    if (!this.cached || this.cached.revision !== revision) {
      rejectLinks([this.file])
      const data = readRepairable<ProjectFile>(this.dir, 'projects', this.file, { version: 1, projects: [] }, () => this.collect().data)
      if (data.version !== 1 || !Array.isArray(data.projects)) throw new CeteError('Invalid project list.', 'CETE_RUN_FAILED')
      this.cached = { revision: fileRevision(this.file), projects: data.projects }
    }
    return this.cached.projects
  }

  private write(projects: StoredProject[]) {
    atomicWriteJson(this.file, { version: 1, projects } satisfies ProjectFile)
    this.cached = undefined
  }

  private change(id: string, edit: (project: StoredProject) => StoredProject) {
    this.require(id)
    this.write(this.read().map(project => project.id === id ? edit(project) : project))
  }

  /** Everything that names a folder. Also rebuilds a damaged file, so ids found in sessions are kept. */
  private collect() {
    const now = Date.now()
    const projects: StoredProject[] = []
    const written = new Map<StoredProject, ProjectNotesCopy[]>()
    const replaced: string[] = []
    const add = (cwd: string | undefined, id: string = randomUUID()) => {
      if (!cwd) return
      let project = projects.find(item => samePath(item.cwd, cwd))
      if (!project) projects.push(project = { id, cwd, notes: '', createdAtMs: now })
      return project
    }
    const bots = this.listBots()
    for (const bot of bots) {
      let sessions
      // An unreadable index reports its own error when it is opened.
      try { sessions = openCatalog(this.dir, bot).list() } catch { continue }
      const dir = sessionDirectory(this.dir, bot.id)
      for (const { project } of sessions) {
        const known = add(project?.cwd, project?.id)
        if (!known) continue
        // The key hashes the path exactly as the session spells it.
        const path = join(dir, 'notes-' + createHash('sha256').update(project!.cwd).digest('hex') + '.json')
        if (replaced.includes(path)) continue
        rejectLinks([path])
        const notes = readJsonFile<string>(path, '')
        if (typeof notes !== 'string') continue
        replaced.push(path)
        if (notes.trim()) written.set(known, [...written.get(known) ?? [], { targetId: bot.id, notes }])
      }
    }
    for (const bot of bots) add(bot.cwd)
    const recentFile = join(this.dir, 'recent-projects.json')
    rejectLinks([recentFile])
    readJsonFile<string[]>(recentFile, []).forEach((cwd, i) => {
      const project = add(cwd)
      if (project) project.openedAtMs = now - i
    })
    replaced.push(recentFile)
    for (const [project, copies] of written) {
      // One text is simply shared. Different ones wait for the user, nobody's version wins silently.
      if (new Set(copies.map(copy => copy.notes)).size === 1) project.notes = copies[0]!.notes
      else project.copies = copies
    }
    return { data: { version: 1, projects } satisfies ProjectFile, replaced }
  }
}
