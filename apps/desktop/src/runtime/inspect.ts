import { notice } from '@cete/contracts/notice.ts'
import { sessionWorkspace } from '@cete/contracts/sessions/workspace.ts'
import { normalizeAndValidateCwd, type CeteStore } from '@cete/core/host'
import type { Commands } from './commands.ts'
import { reviewWorkspace } from './workspace-review.ts'

export async function inspect(url: URL, store: CeteStore, commands: Commands, profile: string, signal: AbortSignal) {
  const params = url.searchParams
  const target = params.get('target') ?? ''
  const id = store.resolveSessionId(target, params.get('session') || undefined)
  const owner = store.requireBot(target)
  if (params.get('tab') === 'terminal') return Response.json(commands.history(target, id))
  const project = sessionWorkspace(owner, store.getSession(target, id))
  if (params.get('tab') === 'folder') {
    return Response.json({ folder: normalizeAndValidateCwd(project.cwd) ?? store.physicalWorkspacePath(store.ensureManagedWorkspaceDir(owner.kind, owner.id)) })
  }
  try {
    const root = normalizeAndValidateCwd(project.cwd)
    if (!root) throw Error('No repository')
    const result = await reviewWorkspace(root, profile, signal, params.get('file'))
    if (sessionWorkspace(store.requireBot(target), store.getSession(target, id)).cwd !== project.cwd) throw Error('Project changed')
    return Response.json(result)
  } catch {
    const error = 'Cannot compare. Check that the workspace has a Git commit and the file is neither ignored nor protected.'
    return Response.json({ error, notice: notice(error) }, { status: 400 })
  }
}
