import { inspectPhysicalDirectory, physicalPath } from '../workspace-paths.ts'
import { homedir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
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

export function isPathWithinRoots(candidatePath: string, physicalRoots: readonly string[]): boolean {
  const candidate = physicalPath(candidatePath)
  if (!candidate) return false
  return physicalRoots.some(root => {
    const rel = relative(root, candidate)
    return rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
  })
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
): void {
  const allowedRoots = options?.allowedRoots && captureRoots(cwd, options.allowedRoots)
  const journal = options?.journal

  ctx.on('tools/execute', async (exec, next) => {
    const { signal } = exec
    if (SHELL_TOOLS.has(exec.name)) {
      signal.throwIfAborted()
      assertWriteAllowed?.()
      const release = await acquireDirectoryWriteLock(directory, cwd, signal, { mode: 'exclusive' })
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
    const destination = target?.displayPath ?? resolvePath(cwd, path)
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
      releases.push(await acquireDirectoryWriteLock(directory, cwd, signal, { mode: 'shared' }))
      // Waiting can yield to a pause, a cancellation or a lease takeover, so check again right before the write.
      if (allowedRoots && !isPathWithinRoots(destination, allowedRoots)) throwWorkspaceDenied(path)
      assertWriteAllowed?.()
      const capture = journal?.begin([destination], exec.name, exec.arguments)
      const result = await next()
      if (!(result as { isError?: boolean } | undefined)?.isError) capture?.()
      return result
    } finally {
      for (const release of releases.reverse()) release()
    }
  })
}
