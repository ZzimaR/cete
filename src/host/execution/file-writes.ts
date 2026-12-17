import { lstatSync, readlinkSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { tryClaimExecution } from '../persistence.ts'
import { safeGetService } from '../services.ts'

interface DshFsTarget {
  targetKey: string
  displayPath?: string
}

interface FileResolver {
  resolve(path: string, options: { cwd: string; signal: AbortSignal }): Promise<DshFsTarget>
  processPath?(target: DshFsTarget): string
}

export interface FileWriteCoordinationOptions {
  /** Authorized working directories (primary + extraCwds). */
  allowedRoots?: string[]
  /** When true, reject file mutations targeting paths outside `allowedRoots`. */
  enforceRoots?: boolean
}

const MAX_SYMLINK_HOPS = 40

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

/**
 * Canonicalize a target path while resolving symlinks—including dangling symlinks—
 * so a link pointing outside an authorized root cannot bypass boundary checks.
 * Returns `undefined` (fail closed) on symlink loops or unexpected filesystem errors.
 */
function canonicalizePath(targetPath: string, depth = 0): string | undefined {
  if (depth > MAX_SYMLINK_HOPS) return undefined
  const abs = resolve(expandTilde(targetPath))
  const suffix: string[] = []
  let cur = abs

  while (true) {
    let st
    try {
      st = lstatSync(cur)
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code
      if (code === 'ENOENT' || code === 'ENOTDIR') {
        const parent = dirname(cur)
        if (parent === cur) return suffix.length > 0 ? join(cur, ...suffix.reverse()) : cur
        suffix.push(cur.slice(parent.length).replace(/^[/\\]+/, ''))
        cur = parent
        continue
      }
      return undefined
    }

    if (st.isSymbolicLink()) {
      try {
        const real = realpathSync(cur)
        return suffix.length > 0 ? join(real, ...suffix.reverse()) : real
      } catch (err) {
        const code = (err as NodeJS.ErrnoException | undefined)?.code
        if (code !== 'ENOENT' && code !== 'ENOTDIR') return undefined
        // Dangling symlink: resolve its link target relative to its parent and recurse.
        try {
          const linkTarget = readlinkSync(cur)
          const resolvedLink = isAbsolute(linkTarget)
            ? linkTarget
            : resolve(dirname(cur), linkTarget)
          const nextPath = suffix.length > 0 ? join(resolvedLink, ...suffix.reverse()) : resolvedLink
          return canonicalizePath(nextPath, depth + 1)
        } catch {
          return undefined
        }
      }
    }

    try {
      const real = realpathSync(cur)
      return suffix.length > 0 ? join(real, ...suffix.reverse()) : real
    } catch {
      return undefined
    }
  }
}

export function isPathWithinRoots(candidatePath: string, roots: readonly string[]): boolean {
  if (roots.length === 0) return true
  const canonicalCandidate = canonicalizePath(candidatePath)
  if (!canonicalCandidate) return false
  const cmpCandidate = process.platform === 'win32' ? canonicalCandidate.toLowerCase() : canonicalCandidate
  for (const root of roots) {
    const canonicalRoot = canonicalizePath(root)
    if (!canonicalRoot) continue
    const cmpRoot = process.platform === 'win32' ? canonicalRoot.toLowerCase() : canonicalRoot
    const rel = relative(cmpRoot, cmpCandidate)
    if (rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))) return true
  }
  return false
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
  if (name === 'cete_attachment_download') path = input.saveTo
  return typeof path === 'string' && path.trim() ? [path.trim()] : []
}

// Lock only the native mutation body. DSH still owns permissions, sandboxing,
// version checks and patch validation. Never wait while holding a partial set.
export function coordinateFileWrites(
  ctx: Context,
  directory: string,
  defaultCwd: string,
  assertWriteAllowed?: () => void,
  options?: FileWriteCoordinationOptions,
): void {
  const allowedRoots = options?.enforceRoots && options.allowedRoots?.length
    ? options.allowedRoots
    : undefined

  ctx.on?.('tools/execute', async (exec, next) => {
    const paths = destinations(exec.name, exec.arguments)
    if (!paths.length) return next()
    const wd = safeGetService<{ ensure(agent: object, signal: AbortSignal): Promise<string> }>(ctx, 'workingDirectory')
    const signal = exec.signal
    signal.throwIfAborted()
    const cwd = exec.agent && wd?.ensure ? await wd.ensure(exec.agent, signal) : defaultCwd

    const fs = safeGetService<FileResolver>(ctx, 'fs')
    if (!fs?.resolve) {
      if (allowedRoots) {
        for (const rawPath of new Set(paths)) {
          const candidate = resolveFallbackPath(cwd, rawPath)
          if (!isPathWithinRoots(candidate, allowedRoots)) throwWorkspaceDenied(rawPath)
        }
      }
      assertWriteAllowed?.()
      return next()
    }
    const keys = new Set<string>()
    for (const path of new Set(paths)) {
      signal.throwIfAborted()
      const target = await fs.resolve(path, { cwd, signal })
      if (allowedRoots) {
        const resolvedPath = typeof fs.processPath === 'function'
          ? fs.processPath(target)
          : (target.displayPath ? resolveFallbackPath(cwd, target.displayPath) : resolveFallbackPath(cwd, path))
        if (!isPathWithinRoots(resolvedPath, allowedRoots)) throwWorkspaceDenied(path)
      }
      keys.add(target.targetKey)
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
      // Resolution can yield to a remote pause, cancellation or lease takeover.
      // Recheck after acquiring every target and immediately before dispatch.
      assertWriteAllowed?.()
      return await next()
    } finally {
      for (const release of releases) release()
    }
  })
}
