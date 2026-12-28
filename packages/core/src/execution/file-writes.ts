import { inspectPhysicalDirectory, physicalPath } from '../workspace-paths.ts'
import { homedir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { AgentContext } from '../services.ts'
import { tryClaimExecution } from '../persistence.ts'
import { safeGetService } from '../services.ts'
import { acquireDirectoryWriteLock } from './dir-lock.ts'

interface DshFsTarget {
  targetKey: string
  displayPath?: string
}

interface FileResolver {
  resolve(path: string, options: { cwd: string; signal: AbortSignal }): Promise<DshFsTarget>
  processPath?(target: DshFsTarget): string
}

export interface FileWriteCoordinationOptions {
  allowedRoots?: readonly string[]
  enforceRoots?: boolean
  journal?: import('./changes.ts').ChangeJournal
}

function expandTilde(rawPath: string): string {
  if (rawPath === '~') return homedir()
  if (rawPath.startsWith('~/') || rawPath.startsWith('~\\')) {
    return join(homedir(), rawPath.slice(2))
  }
  return rawPath
}

function resolveFallbackPath(cwd: string, rawPath: string): string {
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

export function attachmentSavePath(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function throwWorkspaceDenied(rawPath: string): never {
  throw Object.assign(
    new Error(`FS_WORKSPACE_DENIED: 写入路径 "${rawPath}" 不在当前配置的工作目录范围内。请在工作目录设置中添加该目录或调整权限。`),
    { code: 'FS_WORKSPACE_DENIED' },
  )
}

function destinations(name: string, args: unknown): string[] {
  if (!args || typeof args !== 'object') return []
  const input = args as Record<string, unknown>
  if (name === 'apply_patch' && typeof input.input === 'string') {
    const headers = /^\*\*\* (?:Add File|Update File|Delete File|Move to):[ \t]*(.+)$/gm
    return Array.from(input.input.matchAll(headers), match => match[1]!.trim()).filter(Boolean)
  }
  let path: unknown
  if (name === 'write' || name === 'edit') path = input.file_path
  if (name === 'str_replace_editor' && input.command !== 'view') path = input.path
  if (name === 'cete_attachment_download') path = attachmentSavePath(input.saveTo)
  return typeof path === 'string' && path.trim() ? [path] : []
}

const SHELL_TOOLS = new Set(['bash', 'pwsh'])

// Lock only the native mutation body. DSH still owns permissions, sandboxing,
// version checks and patch validation. Never wait while holding a partial set.
export function coordinateFileWrites(
  ctx: AgentContext,
  directory: string,
  defaultCwd: string,
  assertWriteAllowed?: () => void,
  options?: FileWriteCoordinationOptions,
): void {
  const allowedRoots = options?.enforceRoots ? captureRoots(defaultCwd, options.allowedRoots ?? []) : undefined

  ctx.on?.('tools/execute', async (exec, next) => {
    const paths = destinations(exec.name, exec.arguments)
    const wd = safeGetService<{ ensure(agent: object, signal: AbortSignal): Promise<string> }>(ctx, 'workingDirectory')
    const signal = exec.signal
    if (!paths.length) {
      if (SHELL_TOOLS.has(exec.name)) {
        signal.throwIfAborted()
        assertWriteAllowed?.()
        const cwd = exec.agent && wd?.ensure ? await wd.ensure(exec.agent, signal) : defaultCwd
        const releaseDir = await acquireDirectoryWriteLock(directory, cwd, signal, { mode: 'exclusive' })
        try {
          signal.throwIfAborted()
          assertWriteAllowed?.()
          return await next()
        } finally {
          releaseDir()
        }
      }
      return next()
    }
    signal.throwIfAborted()
    const cwd = exec.agent && wd?.ensure ? await wd.ensure(exec.agent, signal) : defaultCwd

    const fs = safeGetService<FileResolver>(ctx, 'fs')
    const keys = new Set<string>()
    const destinationsToCheck: Array<[string, string]> = []
    for (const path of new Set(paths)) {
      signal.throwIfAborted()
      const target = await fs?.resolve?.(path, { cwd, signal })
      if (target) keys.add(target.targetKey)
      if (allowedRoots || options?.journal) {
        const destination = target && fs?.processPath
          ? fs.processPath(target)
          : resolveFallbackPath(cwd, target?.displayPath ?? path)
        destinationsToCheck.push([path, destination])
        if (options?.journal) keys.add(options.journal.lock(destination))
      }
    }
    signal.throwIfAborted()
    const releases: Array<() => void> = []
    try {
      for (const key of keys) {
        const release = tryClaimExecution(directory, 'file', key)
        if (!release) {
          throw Object.assign(new Error('FS_CONFLICT: 文件冲突，另一位成员正在写入。请重新读取后再尝试。'), { code: 'FS_CONFLICT' })
        }
        releases.push(release)
      }
      // Acquire shared workspace directory lock so distinct files remain concurrently
      // writable while coordinating cleanly with exclusive shell commands (bash/pwsh).
      const releaseDir = await acquireDirectoryWriteLock(directory, cwd, signal, { mode: 'shared' })
      releases.push(releaseDir)
      // Resolution or waiting can yield to a remote pause, cancellation or lease takeover.
      // Recheck after acquiring every target and immediately before dispatch.
      if (allowedRoots) {
        for (const [path, destination] of destinationsToCheck) {
          if (!isPathWithinRoots(destination, allowedRoots)) throwWorkspaceDenied(path)
        }
      }
      assertWriteAllowed?.()
      const capture = options?.journal?.begin(destinationsToCheck.map(([, path]) => path), exec.name, exec.arguments)
      const result = await next()
      if (!(result as { isError?: boolean } | undefined)?.isError) capture?.()
      return result
    } finally {
      for (let i = releases.length - 1; i >= 0; i--) releases[i]!()
    }
  })
}
