import React, { useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { imageName, isPreviewName } from '@cete/contracts/workspacePreview.ts'
import type { WorkspaceDirSnapshot, WorkspaceFileEntry, WorkspaceFilesSnapshot } from '@cete/contracts/types.ts'
import { OpenFile } from '../../components/markdown/WorkspaceLink.tsx'
import { ceteApi } from '../../api/index.ts'
import { t } from '../../i18n/index.ts'
import { FileIcon } from '../../components/ui/FileIcon.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { Empty } from '../../components/ui/ui.tsx'

/** Rows added at a time, so a folder with thousands of files opens at once. */
const PAGE = 200
type Folder = Pick<WorkspaceDirSnapshot, 'files' | 'omitted'>

function WorkspaceTree({ botId, sessionId, dir, root }: {
  botId: string
  sessionId?: string
  dir: Folder
  /** Set for an additional folder. */
  root?: string
}) {
  const openFile = useContext(OpenFile)
  const [expanded, setExpanded] = useState<Record<string, Folder | 'loading' | 'error'>>({})
  const [shown, setShown] = useState<Record<string, number>>({})
  const requests = useRef(new Map<string, AbortController>())
  useEffect(() => {
    setExpanded({})
    setShown({})
    return () => {
      for (const request of requests.current.values()) request.abort()
      requests.current.clear()
    }
  }, [botId, sessionId, dir.files, root])
  const toggleDir = (relPath: string) => {
    if (expanded[relPath] !== undefined) {
      requests.current.get(relPath)?.abort()
      setExpanded(prev => { const next = { ...prev }; delete next[relPath]; return next })
      return
    }
    setExpanded(prev => ({ ...prev, [relPath]: 'loading' }))
    const controller = new AbortController()
    requests.current.set(relPath, controller)
    void ceteApi.listWorkspaceFiles(botId, controller.signal, false, sessionId, relPath, root)
      .then(res => setExpanded(prev => controller.signal.aborted || prev[relPath] === undefined ? prev : { ...prev, [relPath]: res.status === 'ok' ? res : 'error' }))
      .catch(() => setExpanded(prev => controller.signal.aborted || prev[relPath] === undefined ? prev : { ...prev, [relPath]: 'error' }))
  }
  const renderFolder = ({ files, omitted }: Folder, path: string, depth: number): ReactNode => {
    const limit = shown[path] ?? PAGE
    const rest = files.length - limit
    return <>
      {renderEntries(files.slice(0, limit), path, depth)}
      {rest > 0 ? <button type="button" className="cete_tree_status" style={{ '--depth': depth } as React.CSSProperties}
        onClick={() => setShown(prev => ({ ...prev, [path]: limit + PAGE }))}>{t("再显示 {count} 项", { count: Math.min(PAGE, rest) })}</button>
        : omitted ? <div className="cete_tree_status" style={{ '--depth': depth } as React.CSSProperties}>{t("文件太多，还有 {count} 项没有列出", { count: omitted })}</div> : null}
    </>
  }
  const renderEntries = (entries: WorkspaceFileEntry[], prefix: string, depth: number): ReactNode => entries.map(f => {
    const relPath = prefix ? `${prefix}/${f.name}` : f.name
    // One guide line for each open folder above this row.
    const row = { className: 'cete_proj_file_item', style: { '--depth': depth } as React.CSSProperties }
    if (f.kind === 'dir') {
      const state = expanded[relPath]
      const open = state !== undefined
      const status = (text: string) => <div className="cete_tree_status" style={{ '--depth': depth + 1 } as React.CSSProperties}>{text}</div>
      return <div key={relPath} className="cete_tree_node">
        <div {...row}>
          <button type="button" className="cete_proj_file_name cete_tree_dir_btn" aria-expanded={open} title={relPath}
            onClick={() => toggleDir(relPath)}>
            <Icon name={open ? 'chevronDown' : 'chevronRight'} size={12} className="cete_tree_chev" />
            <FileIcon path={f.name} folder={open ? 'open' : 'closed'} />
            <span>{f.name}</span>
          </button>
        </div>
        {state === 'loading' && status(t("正在读取…"))}
        {state === 'error' && status(t("无法读取工作目录"))}
        {typeof state === 'object' && (state.files.length > 0
          ? renderFolder(state, relPath, depth + 1)
          : status(t("空文件夹")))}
      </div>
    }
    const previewable = isPreviewName(f.name)
      && (f.size === undefined || f.size <= (imageName.test(f.name) ? 4 * 1024 * 1024 : 256 * 1024))
    const label = <>
      <FileIcon path={f.name} />
      <span>{f.name}</span>
    </>
    return <div key={relPath} {...row}>
      {previewable ? <button type="button" className="cete_proj_file_name" title={relPath}
        onClick={e => openFile({ room: botId, file: relPath, root, trigger: e.currentTarget })}>{label}</button>
        : <span className="cete_proj_file_name" title={relPath}>{label}</span>}
    </div>
  })
  return <div className="cete_proj_file_list">{renderFolder(dir, '', 0)}</div>
}

/** Why a folder has nothing to show. Empty when it can be read. */
export function folderProblem(dir: Pick<WorkspaceDirSnapshot, 'status' | 'isCustomCwd'>) {
  switch (dir.status) {
    case 'missing': return dir.isCustomCwd ? t("目录不存在，请检查路径是否正确。") : t("首次执行 Agent 任务时将自动创建工作目录。")
    case 'symlink': return t("附加目录包含符号链接，已跳过。请改用实际目录路径。")
    case 'not_dir': return t("指定路径不是文件夹，请填写目录路径。")
    case 'unreadable': return t("无法读取目录，请检查当前进程的访问权限。")
  }
}

export function workspaceDirs(snapshot?: WorkspaceFilesSnapshot | null): WorkspaceDirSnapshot[] {
  return snapshot ? [{ ...snapshot, isPrimary: true }, ...snapshot.extraDirs ?? []] : []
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
  const [picked, setPicked] = useState(0)
  const dirs = workspaceDirs(snapshot)
  const dir = dirs[picked] ?? dirs[0]
  const folderName = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path
  const name = snapshot?.isCustomCwd ? folderName(snapshot.workspaceDir) : t("工作区")
  return <div className="cete_side_files">
    <div className="cete_inspector_bar">
      <button type="button" className="cete_side_folder" title={snapshot?.workspaceDir} onClick={edit}>
        <strong>{name}</strong><Icon name="chevronDown" size={12} />
      </button>
      <button type="button" className="cete_icon_btn" title={t("刷新")} onClick={() => setVersion(v => v + 1)}><Icon name="refresh" size={15} /></button>
    </div>
    {dirs.length > 1 && <Tabs className="cete_side_dirs" label={t("工作目录切换")} value={dirs.indexOf(dir!)} onChange={setPicked}
      items={dirs.map((item, index) => ({ id: index, title: item.workspaceDir, label: folderName(item.workspaceDir) }))} />}
    {dir?.files.length ? <WorkspaceTree botId={id} sessionId={sessionId} dir={dir} root={dir.isPrimary ? undefined : dir.workspaceDir} /> : <Empty>{snapshot === undefined ? t("正在读取…") :
      !dir ? t("无法读取工作目录") : folderProblem(dir) ?? t("此工作区尚无文件")}</Empty>}
  </div>
}
