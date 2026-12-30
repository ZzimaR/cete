import { isPreviewPath } from '@cete/contracts/workspacePreview.ts'

export type WorkspaceLinks = { root?: string; room: string; names: Set<string>; pattern: RegExp }

/** Resolve a workspace-relative path or `file:///` URI (with optional `#L...` anchor) into a previewable file path. */
export function linkedFile(workspace: WorkspaceLinks | undefined, raw: string) {
  if (!workspace) return
  const root = workspace.root?.replaceAll('\\', '/').replace(/\/$/, '')
  let name = raw.trim()
  if (/^file:\/\//i.test(name)) {
    name = name.replace(/^file:\/+/i, '')
    try { name = decodeURIComponent(name) } catch { /* keep raw if percent-encoding is malformed */ }
    if (!/^[A-Za-z]:\//.test(name) && !name.startsWith('/')) name = '/' + name
  }
  name = name.replace(/#L\d+(?:-L?\d+)?$/i, '').replaceAll('\\', '/').replace(/^\.\//, '')
  if (root) {
    const match = /^[A-Za-z]:\//.test(root)
      ? name.toLowerCase().startsWith(root.toLowerCase() + '/')
      : name.startsWith(root + '/')
    if (match) name = name.slice(root.length + 1)
  }
  return workspace.names.has(name) || name.includes('/') && isPreviewPath(name) ? name : undefined
}
