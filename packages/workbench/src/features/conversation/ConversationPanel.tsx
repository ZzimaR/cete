import { fileSize } from '../../components/ui/fileSize.ts'
import { useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { imageName, isPreviewName } from '@cete/contracts/workspacePreview.ts'
import type { WorkspaceFileEntry, WorkspaceFilesSnapshot } from '@cete/contracts/types.ts'
import { OpenFile } from '../../components/markdown/WorkspaceLink.tsx'
import { ceteApi } from '../../api/index.ts'
import { t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'

export function WorkspaceTree({ botId, sessionId, files, canPreview, showSize }: {
  botId: string
  sessionId?: string
  files: WorkspaceFileEntry[]
  canPreview: boolean
  showSize?: boolean
}) {
  const openFile = useContext(OpenFile)
  const [expanded, setExpanded] = useState<Record<string, WorkspaceFileEntry[] | 'loading' | 'error'>>({})
  const requests = useRef(new Map<string, AbortController>())
  useEffect(() => {
    setExpanded({})
    return () => {
      for (const request of requests.current.values()) request.abort()
      requests.current.clear()
    }
  }, [botId, sessionId, files])
  const toggleDir = (relPath: string) => {
    if (expanded[relPath] !== undefined) {
      requests.current.get(relPath)?.abort()
      setExpanded(prev => { const next = { ...prev }; delete next[relPath]; return next })
      return
    }
    setExpanded(prev => ({ ...prev, [relPath]: 'loading' }))
    const controller = new AbortController()
    requests.current.set(relPath, controller)
    void ceteApi.listWorkspaceFiles(botId, controller.signal, false, sessionId, relPath)
      .then(res => setExpanded(prev => controller.signal.aborted || prev[relPath] === undefined ? prev : { ...prev, [relPath]: res.status === 'ok' ? res.files : 'error' }))
      .catch(() => setExpanded(prev => controller.signal.aborted || prev[relPath] === undefined ? prev : { ...prev, [relPath]: 'error' }))
  }
  const renderEntries = (entries: WorkspaceFileEntry[], prefix: string, depth: number): ReactNode => entries.map(f => {
    const relPath = prefix ? `${prefix}/${f.name}` : f.name
    const pad = depth * 14
    if (f.kind === 'dir') {
      const state = expanded[relPath]
      const open = state !== undefined
      return <div key={relPath} className="cete_tree_node">
        <div className="cete_proj_file_item" style={pad ? { paddingLeft: 6 + pad } : undefined}>
          {canPreview ? (
            <button type="button" className="cete_proj_file_name cete_tree_dir_btn" aria-expanded={open} title={relPath}
              onClick={() => toggleDir(relPath)}>
              <Icon name={open ? 'chevronDown' : 'chevronRight'} size={12} className="cete_tree_chev" />
              <span className="cete_proj_file_ico" data-dir="true"><Icon name="folder" size={13} /></span>
              <span>{f.name}</span>
            </button>
          ) : (
            <span className="cete_proj_file_name" title={relPath}>
              <span className="cete_proj_file_ico" data-dir="true"><Icon name="folder" size={13} /></span>
              <span>{f.name}</span>
            </span>
          )}
        </div>
        {state === 'loading' && <div className="cete_tree_status" style={{ paddingLeft: 26 + pad }}>{t("正在读取…")}</div>}
        {state === 'error' && <div className="cete_tree_status" style={{ paddingLeft: 26 + pad }}>{t("无法读取工作目录")}</div>}
        {Array.isArray(state) && (state.length > 0
          ? renderEntries(state, relPath, depth + 1)
          : <div className="cete_tree_status" style={{ paddingLeft: 26 + pad }}>{t("空文件夹")}</div>)}
      </div>
    }
    const previewable = canPreview && isPreviewName(f.name)
      && (f.size === undefined || f.size <= (imageName.test(f.name) ? 4 * 1024 * 1024 : 256 * 1024))
    const label = <>
      <span className="cete_proj_file_ico"><Icon name="file" size={13} /></span>
      <span>{f.name}</span>
    </>
    return <div key={relPath} className="cete_proj_file_item" style={pad ? { paddingLeft: 6 + pad } : undefined}>
      {previewable ? <button type="button" className="cete_proj_file_name" title={relPath}
        onClick={e => openFile({ room: botId, file: relPath, trigger: e.currentTarget })}>{label}</button>
        : <span className="cete_proj_file_name" title={relPath}>{label}</span>}
      {showSize && f.size !== undefined ? <span className="cete_proj_file_size">{fileSize(f.size)}</span> : null}
    </div>
  })
  return <div className="cete_proj_file_list">{renderEntries(files, '', 0)}</div>
}

export function WorkspaceFiles({ id, edit, sessionId }: { id: string; sessionId?: string; edit: () => void }) {
  const [snapshot, setSnapshot] = useState<WorkspaceFilesSnapshot | null>()
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setSnapshot(undefined)
    void ceteApi.listWorkspaceFiles(id, controller.signal, false, sessionId).then(result => {
      if (!controller.signal.aborted) setSnapshot(result)
    }).catch(() => { if (!controller.signal.aborted) setSnapshot(null) })
    return () => controller.abort()
  }, [id, version, sessionId])
  return <div className="cete_side_files">
    <div>
      <button type="button" className="cete_text_action" title={snapshot?.workspaceDir} onClick={edit}>
        <Icon name="folder" size={15} />
        <span>{snapshot?.isCustomCwd ? snapshot.workspaceDir : t("工作区")}</span><Icon name="chevronDown" size={12} />
      </button>
      <button type="button" className="cete_icon_btn" title={t("刷新")} onClick={() => setVersion(v => v + 1)}><Icon name="refresh" size={15} /></button>
    </div>
    {snapshot?.files.length ? <WorkspaceTree botId={id} sessionId={sessionId} files={snapshot.files} canPreview /> : <p role="status">{snapshot === undefined ? t("正在读取…") :
      !snapshot || (snapshot.status !== 'missing' && snapshot.status !== 'ok') ? t("无法读取工作目录") : t("此工作区尚无文件")}</p>}
  </div>
}
