import { existsSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { tryClaimExecution } from '../persistence.ts'
import { safeGetService } from '../services.ts'

interface FileResolver {
  resolve(path: string, options: { cwd: string; signal: AbortSignal }): Promise<{ targetKey: string; path?: string; realPath?: string }>
}

export interface FileWriteCoordinationOptions {
  /** Authorized working directories (primary + extraCwds). */
  allowedRoots?: string[]
  /** When true, reject file mutations targeting paths outside `allowedRoots`. */
  enforceRoots?: boolean
}

function canonicalizePath(targetPath: string): string {
  const abs = resolve(targetPath)
  const suffix: string[] = []
  let cur = abs
  while (true) {
    if (existsSync(cur)) {
      try {
        const real = realpathSync(cur)
        return suffix.length > 0 ? join(real, ...suffix.reverse()) : real
      } catch {
        return abs
      }
    }
    const parent = dirname(cur)
    if (parent === cur) return abs
    suffix.push(cur.slice(parent.length).replace(/^[/\\]+/, ''))
    cur = parent
  }
}

export function isPathWithinRoots(candidatePath: string, roots: readonly string[]): boolean {
  if (roots.length === 0) return true
  const canonicalCandidate = canonicalizePath(candidatePath)
  const cmpCandidate = process.platform === 'win32' ? canonicalCandidate.toLowerCase() : canonicalCandidate
  for (const root of roots) {
    const canonicalRoot = canonicalizePath(root)
    const cmpRoot = process.platform === 'win32' ? canonicalRoot.toLowerCase() : canonicalRoot
    const rel = relative(cmpRoot, cmpCandidate)
    if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))) return true
  }
  return false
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

    if (allowedRoots) {
      for (const rawPath of new Set(paths)) {
        const candidate = isAbsolute(rawPath) ? rawPath : resolve(cwd, rawPath)
        if (!isPathWithinRoots(candidate, allowedRoots)) {
          throw Object.assign(
            new Error(`FS_WORKSPACE_DENIED: 写入路径 "${rawPath}" 不在当前配置的工作目录范围内。请在工作目录设置中添加该目录或调整权限。`),
            { code: 'FS_WORKSPACE_DENIED' },
          )
        }
      }
    }

    const fs = safeGetService<FileResolver>(ctx, 'fs')
    if (!fs?.resolve) {
      assertWriteAllowed?.()
      return next()
    }
    const keys = new Set<string>()
    for (const path of new Set(paths)) {
      signal.throwIfAborted()
      const target = await fs.resolve(path, { cwd, signal })
      if (allowedRoots) {
        const resolvedPath = target.realPath ?? target.path
        if (resolvedPath && !isPathWithinRoots(resolvedPath, allowedRoots)) {
          throw Object.assign(
            new Error(`FS_WORKSPACE_DENIED: 写入路径 "${path}" 不在当前配置的工作目录范围内。请在工作目录设置中添加该目录或调整权限。`),
            { code: 'FS_WORKSPACE_DENIED' },
          )
        }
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
