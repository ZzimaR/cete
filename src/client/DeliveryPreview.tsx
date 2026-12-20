import { useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { CollabTaskRecord } from '../shared/types.ts'
import { ceteApi } from './api.ts'
import { t } from './i18n.ts'
import { Icon } from './icons.tsx'

import { OpenFile, type Selection } from './WorkspaceLink.tsx'
import { SafeMarkdown, copyCodeText } from './markdown.tsx'
import { SourceLines, canFormat, fileInfo } from './SourceLines.tsx'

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
    const request = taskId ? ceteApi.previewDelivery(taskId, room, file, controller.signal)
      : ceteApi.previewWorkspaceFile(room, file, controller.signal)
    request.then(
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
      {selection && <aside className="cete_file_preview" aria-label={selection.taskId ? t("交付文件") : t("工作区文件")} key={(selection.taskId ?? selection.room) + selection.file}
        onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); close() } }}>
        <FileContent file={selection.file} delivery={!!selection.taskId} text={text} close={close} />
      </aside>}
    </div>
  </OpenFile.Provider>
}

function FileContent({ file, delivery, text, close }: {
  file: string
  delivery: boolean
  text: string | null | undefined
  close: () => void
}) {
  const { lang, name } = fileInfo(file)
  const [source, setSource] = useState(false)
  const [wrap, setWrap] = useState(true)
  const [wide, setWide] = useState(false)
  const [copied, setCopied] = useState<boolean>()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const markdown = (lang === 'md' || lang === 'mdx') && !!text && canFormat(text)
  const rendered = markdown && !source
  const copy = async () => {
    if (text == null) return
    const ok = await copyCodeText(text)
    clearTimeout(timer.current)
    setCopied(ok)
    timer.current = setTimeout(() => setCopied(undefined), 1800)
  }
  const expand = wide ? t("恢复分栏") : t("放大预览")
  const copyLabel = copied === undefined ? t("复制原文") : copied ? t("已复制") : t("复制失败")
  const count = text ? text.split('\n').length : 0
  return <>
    <header data-wide={wide}>
      <span className="cete_file_kind" data-lang={lang}>
        {lang && lang.length <= 4 ? lang.toUpperCase() : <Icon name="file" size={16} />}
      </span>
      <strong title={file} dir="auto">{file}</strong>
      <button className="cete_icon_btn cete_file_expand" type="button" title={expand} aria-label={expand}
        onClick={() => setWide(!wide)}><Icon name={wide ? 'minimize' : 'maximize'} size={16} /></button>
      <button autoFocus type="button" className="cete_icon_btn" title={t("关闭预览")} aria-label={t("关闭预览")} onClick={close}>
        <Icon name="close" size={18} />
      </button>
    </header>
    {text == null || !text.length ? <div className="cete_file_notice" role="status">
      {text === undefined ? t("加载中…") : text === '' ? t("文件为空")
        : delivery ? t("无法预览。请确认文件与验收时一致，且为不超过 256 KiB 的 UTF-8 文本。")
        : t("无法预览。请确认文件仍在主工作区，且为不超过 256 KiB 的 UTF-8 文本。")}
    </div> : <>
      <div className="cete_file_tools">
        {markdown ? <div className="cete_file_modes">
          <button type="button" aria-pressed={rendered} onClick={() => setSource(false)}>{t("预览")}</button>
          <button type="button" aria-pressed={source} onClick={() => setSource(true)}>{t("源码")}</button>
        </div> : <span>{name}</span>}
        {!rendered && <button type="button" aria-pressed={wrap} onClick={() => setWrap(!wrap)}>
          <Icon name="wrap" size={15} />{t("自动换行")}
        </button>}
        <button type="button" onClick={copy} title={t("复制原文")}>
          <Icon name={copied ? 'check' : 'copy'} size={14} />
          <span aria-live="polite">{copied === undefined ? t("复制") : copyLabel}</span>
        </button>
      </div>
      {rendered ? <div className="cete_file_doc" tabIndex={0}>
        <SafeMarkdown text={text} botMentions={false} />
      </div> : <pre className="cete_file_source" tabIndex={0} data-wrap={wrap}
        style={{ '--digits': String(count).length } as React.CSSProperties}>
        <SourceLines text={text} lang={lang} numbered />
      </pre>}
      <footer>
        <span>{delivery ? t("只读 · 文件与验收时一致") : t("只读 · 当前工作区版本")}</span>
        <span>{t("{count} 行", { count })}</span><span>UTF-8</span>
      </footer>
    </>}
  </>
}
