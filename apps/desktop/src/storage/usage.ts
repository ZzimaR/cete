import { lstat, opendir } from 'node:fs/promises'
import { join } from 'node:path'
import type { StorageUsage } from '@cete/contracts/desktop.ts'

function category(path: string): keyof StorageUsage['bytes'] {
  if (path.startsWith('data/history/') || path.startsWith('data/sessions/')) return 'history'
  if (path.startsWith('data/attachments/')) return 'attachments'
  if (path.startsWith('data/workspaces/')) return 'workspaces'
  if (path.startsWith('Partitions/cete-pages/')) return 'pages'
  if (path.startsWith('recovery/')) return 'backups'
  return 'other'
}

/** Count logical file sizes only. Never traverse links, external projects or paths supplied by the renderer. */
export async function measureProfile(profile: string, remaining = 50_000): Promise<StorageUsage> {
  const bytes = { history: 0, attachments: 0, workspaces: 0, pages: 0, backups: 0, other: 0 }
  let partial = false
  const pending = ['']
  while (pending.length) {
    const dir = pending.pop()!
    try {
      const path = join(profile, dir)
      if (!(await lstat(path)).isDirectory()) continue
      for await (const entry of await opendir(path)) {
        if (--remaining < 0) return { bytes, partial: true }
        const name = dir + entry.name
        if (entry.isDirectory()) pending.push(name + '/')
        else if (entry.isFile()) {
          try {
            const stat = await lstat(join(path, entry.name))
            if (stat.isFile()) bytes[category(name)] += stat.size
          } catch { partial = true }
        }
      }
    } catch { partial = true }
  }
  return { bytes, partial }
}
