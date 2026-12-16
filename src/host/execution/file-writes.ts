import type { Context } from '@deepseek-ai/cordis'
import { tryClaimExecution } from '../persistence.ts'
import { safeGetService } from '../services.ts'

interface FileResolver {
  resolve(path: string, options: { cwd: string; signal: AbortSignal }): Promise<{ targetKey: string }>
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
  ctx: Context, directory: string, defaultCwd: string, assertWriteAllowed?: () => void,
): void {
  ctx.on?.('tools/execute', async (exec, next) => {
    const paths = destinations(exec.name, exec.arguments)
    if (!paths.length) return next()
    const fs = safeGetService<FileResolver>(ctx, 'fs')
    if (!fs?.resolve) {
      assertWriteAllowed?.()
      return next()
    }
    const wd = safeGetService<{ ensure(agent: object, signal: AbortSignal): Promise<string> }>(ctx, 'workingDirectory')
    const signal = exec.signal
    signal.throwIfAborted()
    const cwd = exec.agent && wd?.ensure ? await wd.ensure(exec.agent, signal) : defaultCwd
    const keys = new Set<string>()
    for (const path of new Set(paths)) {
      signal.throwIfAborted()
      const target = await fs.resolve(path, { cwd, signal })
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
