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
    return Response.json({ error: '无法比较，请确认工作目录是已有提交的 Git 仓库，且文件未被忽略或保护。' }, { status: 400 })
  }
}
