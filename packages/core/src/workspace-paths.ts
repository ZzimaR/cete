import { lstatSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import { errorMessage } from './errors.ts'

/** Resolve the existing prefix, preserving new names. A dangling link is not a missing file. */
export function physicalPath(path: string): string | undefined {
  let current = path
  while (true) {
    try {
      const real = realpathSync.native(current)
      return current === path ? real : join(real, relative(current, path))
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') return undefined
      try {
        if (lstatSync(current, { throwIfNoEntry: false })) return undefined
      } catch {
        return undefined
      }
      const parent = dirname(current)
      if (parent === current) return undefined
      current = parent
    }
  }
}

export type DirectoryIssue = {
  reason: 'missing' | 'not_dir' | 'symlink' | 'error'
  physical?: string
  detail?: string
}

/** An additional folder must exist and have no symlink in its path. */
export function inspectPhysicalDirectory(dir: string): { ok: true; physical: string } | ({ ok: false } & DirectoryIssue) {
  try {
    const entry = lstatSync(dir, { throwIfNoEntry: false })
    const physical = physicalPath(dir)
    if (entry?.isSymbolicLink() || (physical && relative(dir, physical) !== '')) {
      return { ok: false, reason: 'symlink', physical }
    }
    if (!entry) return { ok: false, reason: 'missing' }
    if (!entry.isDirectory()) return { ok: false, reason: 'not_dir' }
    if (!physical) return { ok: false, reason: 'error' }
    return { ok: true, physical }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOTDIR') return { ok: false, reason: 'not_dir' }
    return { ok: false, reason: 'error', detail: errorMessage(err) }
  }
}

/** Select the most specific physical root even when an ancestor is also granted. */
export function matchingRoot(candidatePath: string, roots: readonly string[]) {
  const candidate = physicalPath(candidatePath)
  if (!candidate) return
  let best: string | undefined
  for (const root of roots) {
    if (best && root.length <= best.length) continue
    const rel = relative(root, candidate)
    if (rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel)) best = root
  }
  return best
}
