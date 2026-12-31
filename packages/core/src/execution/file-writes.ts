import type { SessionWorkspace } from '@cete/contracts/sessions/workspace.ts'
import { inspectPhysicalDirectory, matchingRoot, physicalPath } from '../workspace-paths.ts'
import { homedir } from 'node:os'
import { isAbsolute, join, relative, resolve } from 'node:path'
import type { AgentContext } from '../services.ts'
import { tryClaimExecution } from '../persistence.ts'
import { safeGetService } from '../services.ts'
import { acquireDirectoryWriteLock } from './dir-lock.ts'

interface FileTarget {
  targetKey: string
  /** Absolute path of the file. */
  displayPath: string
}

interface FileResolver {
  resolve(path: string): FileTarget
}

export interface FileWriteCoordinationOptions {
  /** Without these, only the write itself decides where it may go. */
  allowedRoots?: readonly string[]
  writeCwds?: readonly string[]
  journal?: import('./changes.ts').ChangeJournal
}

function expandTilde(rawPath: string): string {
  if (rawPath === '~') return homedir()
  if (rawPath.startsWith('~/') || rawPath.startsWith('~\\')) {
    return join(homedir(), rawPath.slice(2))
  }
  return rawPath
}

function resolvePath(cwd: string, rawPath: string): string {
  const expanded = expandTilde(rawPath)
  return isAbsolute(expanded) ? resolve(expanded) : resolve(cwd, expanded)
}

// Only the primary directory may be an alias. Snapshot physical names once per
// turn so replacing a configured directory cannot move the authorization boundary.
function captureRoots(cwd: string, configured: readonly string[]): string[] {
  const roots: string[] = []
  for (const dir of configured) {
    if (dir === cwd) {
      const primary = physicalPath(dir)
      if (primary) roots.push(primary)
      continue
    }
    const check = inspectPhysicalDirectory(dir)
    if (check.ok) roots.push(check.physical)
  }
  return roots
}

function throwWorkspaceDenied(rawPath: string): never {
  throw Object.assign(
    new Error(`FS_WORKSPACE_DENIED: 写入路径 "${rawPath}" 不在当前配置的工作目录范围内。请在工作目录设置中添加该目录或调整权限。`),
    { code: 'FS_WORKSPACE_DENIED' },
  )
}

const FILE_TOOLS = new Set(['write', 'edit'])
const SHELL_TOOLS = new Set(['bash', 'pwsh'])

/** Hold the locks only while the change itself runs. Never wait while holding a partial set. */
export function coordinateFileWrites(
  ctx: AgentContext,
  directory: string,
  cwd: string,
  assertWriteAllowed?: () => void,
  options?: FileWriteCoordinationOptions,
) {
  let scope = { cwd, roots: options?.allowedRoots && captureRoots(cwd, options.allowedRoots), grants: options?.writeCwds }
  const journal = options?.journal

  ctx.on('tools/execute', async (exec, next) => {
    const { signal } = exec
    const { cwd: primary, roots: allowedRoots, grants } = scope
    if (SHELL_TOOLS.has(exec.name)) {
      signal.throwIfAborted()
      assertWriteAllowed?.()
      const dir = typeof exec.arguments.workdir === 'string' ? resolvePath(primary, exec.arguments.workdir) : primary
      const root = allowedRoots && matchingRoot(dir, allowedRoots)
      const release = await acquireDirectoryWriteLock(directory, root ?? primary, signal, { mode: 'exclusive' })
      try {
        signal.throwIfAborted()
        assertWriteAllowed?.()
        return await next()
      } finally {
        release()
      }
    }
    const path = FILE_TOOLS.has(exec.name) ? exec.arguments.file_path : undefined
    if (typeof path !== 'string' || !path.trim()) return next()
    signal.throwIfAborted()
    const target = safeGetService<FileResolver>(ctx, 'fs')?.resolve(path)
    const destination = target?.displayPath ?? resolvePath(primary, path)
    const root = allowedRoots ? matchingRoot(destination, allowedRoots) : primary
    if (!root || (grants && !grants.some(dir => relative(dir, root) === ''))) throwWorkspaceDenied(path)
    const keys = new Set([target?.targetKey ?? destination, ...(journal ? [journal.lock(destination)] : [])])
    const releases: Array<() => void> = []
    try {
      for (const key of keys) {
        const release = tryClaimExecution(directory, 'file', key)
        if (!release) {
          throw Object.assign(new Error('FS_CONFLICT: 文件冲突，另一位成员正在写入。请重新读取后再尝试。'), { code: 'FS_CONFLICT' })
        }
        releases.push(release)
      }
      // Different files in one folder are written at the same time, but never beside a shell command.
      releases.push(await acquireDirectoryWriteLock(directory, root, signal, { mode: 'shared' }))
      // Waiting can yield to a pause, a cancellation or a lease takeover, so check again right before the write.
      if (allowedRoots && matchingRoot(destination, allowedRoots) !== root) throwWorkspaceDenied(path)
      assertWriteAllowed?.()
      const capture = journal?.begin(root, allowedRoots ?? [root], destination, exec.name, exec.arguments)
      const result = await next()
      if (!(result as { isError?: boolean } | undefined)?.isError) capture?.()
      return result
    } finally {
      for (const release of releases.reverse()) release()
    }
  })

  return (next: SessionWorkspace) => {
    scope = { cwd: next.cwd, roots: captureRoots(next.cwd, [next.cwd, ...next.extraCwds]), grants: next.writeCwds }
  }
}
