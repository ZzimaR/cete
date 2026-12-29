import { createHash } from 'node:crypto'
import { lstatSync } from 'node:fs'
import { setImmediate } from 'node:timers/promises'
import type { ReviewList } from '@cete/contracts/desktop.ts'
import { changePreview, headText, repository } from './review.ts'
import { textFile } from './files.ts'
import { workspaceScope } from './workspace.ts'

const maxBytes = 1024 * 1024
const decode = (data: Buffer) => new TextDecoder('utf8', { fatal: true }).decode(data).split('\0').filter(Boolean)

/** Compare actual files without invoking repository-configured diff drivers or clean filters. */
export async function reviewWorkspace(root: string, profile: string, signal: AbortSignal, selected: string | null) {
  const scope = workspaceScope(root, profile)
  const run = repository(root, signal)
  const [tree, names] = await Promise.all([
    run('ls-tree', '-r', '-z', 'HEAD'), run('ls-files', '-z', '--cached', '--others', '--exclude-standard'),
  ])
  const committed = new Map<string, string>()
  for (const entry of decode(tree.stdout)) {
    const [mode, kind, oid] = entry.slice(0, entry.indexOf('\t')).split(' ')
    if (mode?.startsWith('100') && kind === 'blob' && oid) committed.set(entry.slice(entry.indexOf('\t') + 1), oid)
  }
  const paths = new Set([...committed.keys(), ...decode(names.stdout)])
  if (selected !== null && !paths.has(selected)) throw Error('Unknown path')
  const summary: ReviewList = { files: [], skipped: 0, truncated: false }
  let bytes = 0, count = 0
  for (const name of selected === null ? paths : [selected]) {
    if (++count % 32 === 0) await setImmediate()
    signal.throwIfAborted()
    if (summary.files.length >= 300 || bytes > 128 * maxBytes) { summary.truncated = true; break }
    try {
      const { path } = scope.resolveFile(name)
      const stat = lstatSync(path, { throwIfNoEntry: false })
      const oid = committed.get(name)
      if (!stat && !oid) continue
      const after = stat ? textFile(path, maxBytes) : ''
      if (selected !== null) {
        const before = oid ? await headText(root, path, signal) : ''
        scope.resolveFile(name)
        return { diff: changePreview(before, after, 64000) }
      }
      if (stat && oid) {
        bytes += stat.size
        const hash = (text: string) => createHash(oid.length === 64 ? 'sha256' : 'sha1')
          .update('blob ' + Buffer.byteLength(text) + '\0').update(text).digest('hex')
        if (hash(after) === oid || (after.includes('\r\n') && hash(after.replaceAll('\r\n', '\n')) === oid)) continue
      }
      summary.files.push(name)
    } catch { summary.skipped++ }
  }
  if (selected !== null) throw Error('File unavailable')
  return summary
}
