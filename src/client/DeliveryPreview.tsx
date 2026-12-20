import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { CollabTaskRecord } from '../shared/types.ts'
import { ceteApi } from './api.ts'
import { t } from './i18n.ts'
import { Icon } from './icons.tsx'

type Selection = { taskId: string; room: string; file: string; trigger: HTMLButtonElement }
const OpenFile = createContext<(selection: Selection) => void>(() => {})

export function DeliveryFiles({ task }: { task: CollabTaskRecord }) {
  const open = useContext(OpenFile)
  const files = task.acceptance?.checks?.files
  if (!files?.length) return null
  const last = task.acceptance?.reviews?.at(-1)
  const ready = task.status === 'completed' && task.acceptance?.reviewer && last?.outcome === 'accepted' && last.proofs?.length
  const list = files.map(file => ready ?
    <button key={file} type="button" onClick={e => open({ taskId: task.id, room: task.conversationId, file, trigger: e.currentTarget })}>
      <Icon name="file" size={14} /><span title={file}>{file}</span>
    </button> : <span key={file}>{file}</span>)
  return <div className="cete_delivery_files">
    {files.length > 3 ? <details><summary><Icon name="chevronRight" size={14} />{t("{count} 个文件", { count: files.length })}</summary>{list}</details> : list}
  </div>
}

export function DeliveryPreview({ view, children }: { view: string; children: ReactNode }) {
  const [selection, select] = useState<Selection>()
  const [text, setText] = useState<string | null>()
  useEffect(() => select(undefined), [view])
  useEffect(() => {
    if (!selection) return
    const { taskId, room, file } = selection
    const controller = new AbortController()
    ceteApi.previewDelivery(taskId, room, file, controller.signal).then(
      result => { if (!controller.signal.aborted) setText(result.text) },
      () => { if (!controller.signal.aborted) setText(null) },
    )
    return () => controller.abort()
  }, [selection])
  const close = () => {
    select(undefined)
    // The drawer is hidden while the preview occupies a narrow column.
    requestAnimationFrame(() => selection?.trigger.focus())
  }
  return <OpenFile.Provider value={next => { setText(undefined); select(next) }}>
    <div className="cete_inspect">
      {children}
      {selection && <aside className="cete_file_preview" aria-label={t("交付文件")} key={selection.taskId + selection.file}
        onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); close() } }}>
        <header><Icon name="file" size={17} /><strong>{selection.file}</strong>
          <button autoFocus type="button" className="cete_icon_btn" aria-label={t("关闭预览")} onClick={close}><Icon name="close" size={18} /></button>
        </header>
        <div role="status">{text === undefined ? t("加载中…") : text === null
          ? t("无法预览。请确认文件与验收时一致，且为不超过 256 KiB 的 UTF-8 文本。")
          : t("只读 · 文件与验收时一致")}</div>
        {text != null && <pre tabIndex={0}>{text}</pre>}
      </aside>}
    </div>
  </OpenFile.Provider>
}
