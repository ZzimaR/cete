import { useEffect, useState, type ReactNode } from 'react'
import { isPreviewName } from '../../shared/workspacePreview.ts'
import type { WorkspaceFilesSnapshot } from '../../shared/types.ts'
import { WorkspaceLink } from '../WorkspaceLink.tsx'
import { ceteApi } from '../api.ts'
import { t } from '../i18n.ts'
import { Icon } from '../icons.tsx'

function Files({ id, edit }: { id: string; edit: () => void }) {
  const [snapshot, setSnapshot] = useState<WorkspaceFilesSnapshot | null>()
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setSnapshot(undefined)
    void ceteApi.listWorkspaceFiles(id, controller.signal).then(result => {
      if (!controller.signal.aborted) setSnapshot(result)
    }).catch(() => { if (!controller.signal.aborted) setSnapshot(null) })
    return () => controller.abort()
  }, [id, version])
  return <div className="cete_side_files">
    <div>
      <button type="button" className="cete_text_action" title={snapshot?.workspaceDir} onClick={edit}>
        <Icon name="folder" size={15} />
        <span>{snapshot?.isCustomCwd ? snapshot.workspaceDir : t("工作区")}</span><Icon name="chevronDown" size={12} />
      </button>
      <button type="button" className="cete_icon_btn" title={t("刷新")} onClick={() => setVersion(v => v + 1)}><Icon name="refresh" size={15} /></button>
    </div>
    {snapshot?.files.length ? snapshot.files.map(file =>
      <div className="cete_side_entry" key={file.name}>
        <Icon name={file.kind === 'dir' ? 'folder' : 'file'} size={15} />
        {file.kind === 'file' && isPreviewName(file.name)
          ? <WorkspaceLink room={id} file={file.name}>{file.name}</WorkspaceLink> : <span>{file.name}</span>}
      </div>
    ) : <p role="status">{snapshot === undefined ? t("正在读取…") :
      !snapshot || (snapshot.status !== 'missing' && snapshot.status !== 'ok') ? t("无法读取工作目录") : t("此工作区尚无文件")}</p>}
  </div>
}

export function ConversationPanel({ children, id, edit, close }: {
  children: ReactNode; id: string; edit: () => void; close: () => void
}) {
  const [files, setFiles] = useState(false)
  return <aside className="cete_conversation_panel" aria-label={t("会话侧栏")}>
    <div className="cete_side_head">
      <button type="button" aria-pressed={!files} onClick={() => setFiles(false)}>{t("团队动态")}</button>
      <button type="button" aria-pressed={files} onClick={() => setFiles(true)}>{t("工作区文件")}</button>
      <button type="button" className="cete_icon_btn" title={t("关闭")} onClick={close}><Icon name="close" size={16} /></button>
    </div>
    <div className="cete_side_body">{files ? <Files id={id} edit={edit} /> : children}</div>
  </aside>
}
