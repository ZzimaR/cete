import type { BotRecord } from '../types.ts'
import type { SessionAccess } from './catalog.ts'
import { grantsWrite } from '../desktop.ts'

/** The working set is independent of the project that owns history and memory.
 * An empty primary denotes the managed folder. Grants follow paths, never list positions. */
export interface SessionWorkspace {
  cwd: string
  extraCwds: string[]
  writeCwds: string[]
}

export function folderKey(path = '') {
  const key = path.replace(/[\\/]+$/, '') || path
  return /^([a-z]:|\\\\)/i.test(key) ? key.replaceAll('/', '\\').toLowerCase() : key
}

/** Use the shortest distinct suffix in the picker, folder mentions and tool instructions. */
export function folderLabel(path: string, others: readonly string[] = []) {
  const parts = (value: string) => value.split(/[\\/]/).filter(Boolean)
  const own = parts(path)
  const peers = others.filter(other => folderKey(other) !== folderKey(path)).map(parts)
  for (let depth = 1; depth <= own.length; depth++) {
    const label = own.slice(-depth).join('/')
    if (!peers.some(peer => peer.slice(-depth).join('/').toLowerCase() === label.toLowerCase())) return label
  }
  return path
}

type Owner = Pick<BotRecord, 'kind' | 'cwd' | 'extraCwds' | 'workspaceWriteCwds'>

/** Older sessions inherit either the project or the owner until their folders are explicitly edited. */
export function sessionWorkspace(owner: Owner, session?: SessionAccess): SessionWorkspace {
  if (session?.workspace) return session.workspace
  const source = session?.project ?? owner
  const cwd = source.cwd ?? ''
  const extraCwds = [...new Set([...(source.extraCwds ?? []), ...(session?.extraCwds ?? [])])]
  const primary = cwd ? [cwd] : []
  const writeCwds = session?.project || (owner.kind === 'bot' && grantsWrite(session?.permission))
    ? primary : owner.workspaceWriteCwds ?? primary
  return { cwd, extraCwds, writeCwds }
}

/** Follow a moved project only where it was already in the session. If two entries
 * coincide after the move they must both allow writes to retain edit access. */
export function followProjectMove(workspace: SessionWorkspace, from: string, to: string): SessionWorkspace {
  const old = folderKey(from)
  const follow = (path: string) => folderKey(path) === old ? to : path
  const writable = new Set(workspace.writeCwds.map(folderKey))
  const roots = new Map<string, string>()
  const readOnly = new Set<string>()
  for (const path of [workspace.cwd, ...workspace.extraCwds]) {
    const key = folderKey(follow(path))
    if (!roots.has(key)) roots.set(key, follow(path))
    if (!writable.has(folderKey(path))) readOnly.add(key)
  }
  const paths = [...roots.values()]
  return { cwd: paths[0]!, extraCwds: paths.slice(1), writeCwds: paths.filter(path => !readOnly.has(folderKey(path))) }
}

/** Code spans keep a folder name, including spaces and @ signs, out of member routing. */
export function folderReference(path: string, paths: readonly string[]) {
  return '@`' + folderLabel(path, paths).replaceAll('%', '%25').replaceAll('`', '%60') + '`'
}
