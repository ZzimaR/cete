import { useEffect, useState } from 'react'
import { isPreviewName, imageName } from '@cete/contracts/workspacePreview.ts'
import { ceteApi } from '../../api/index.ts'
import type { WorkspaceLinks } from '../../components/markdown/markdown.tsx'

/** Share one preview index between chat and the inspector, scoped to the active session. */
export function useWorkspaceLinks(selectedId: string, sessionId?: string, cwd?: string, lastMessage?: string) {
  const [links, setLinks] = useState<WorkspaceLinks & { sessionId?: string }>()
  useEffect(() => {
    if (!selectedId || !lastMessage) return
    const controller = new AbortController()
    void ceteApi.listWorkspaceFiles(selectedId, controller.signal, true, sessionId).then(snapshot => {
      if (controller.signal.aborted) return
      const files = snapshot.files.filter(f => f.kind === 'file' && isPreviewName(f.name)
        && f.size && f.size <= (imageName.test(f.name) ? 4 * 1024 * 1024 : 256 * 1024)).map(f => f.name)
      // Match complete names, including before Chinese prose, without taking suffixes of paths or emails.
      const alternatives = files.sort((a, b) => b.length - a.length).map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
      const nested = String.raw`(?:[\p{L}\p{N}_-][\p{L}\p{N}_.-]*[/\\]){1,24}[\p{L}\p{N}_.-]+\.[a-zA-Z0-9]+`
      const pattern = new RegExp('(?<![\\w.@/\\\\-])(?:' + [nested, alternatives].filter(Boolean).join('|') + ')(?![\\w@/\\\\-]|\\.\\w)', 'gu')
      setLinks({ sessionId, room: selectedId, root: snapshot.workspaceDir, names: new Set(files), pattern })
    }).catch(() => { if (!controller.signal.aborted) setLinks(undefined) })
    return () => controller.abort()
  }, [selectedId, cwd, sessionId, lastMessage])
  return links?.room === selectedId && links.sessionId === sessionId && lastMessage ? links : undefined
}
