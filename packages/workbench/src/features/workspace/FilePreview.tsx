import { useContext, useEffect, useRef, useState } from 'react'
import type { CollabTaskRecord } from '@cete/contracts/types.ts'
import { imageName } from '@cete/contracts/workspacePreview.ts'
import { ceteApi } from '../../api/index.ts'
import { SafeMarkdown, copyCodeText } from '../../components/markdown/markdown.tsx'
import { SourceLines, canFormat, fileInfo } from '../../components/markdown/SourceLines.tsx'
import { OpenFile, type Selection } from '../../components/markdown/WorkspaceLink.tsx'
import { FileLabel } from '../../components/ui/FileIcon.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { t } from '../../i18n/index.ts'
import { CsvTable } from './FileChanges.tsx'

export function DeliveryFiles({ task }: { task: CollabTaskRecord }) {
  const open = useContext(OpenFile)
  const files = task.acceptance?.checks?.files
  if (!files?.length) return null
  const last = task.acceptance?.reviews?.at(-1)
  const ready = task.status === 'completed' && task.acceptance?.reviewer && last?.outcome === 'accepted' && last.proofs?.length
  const list = files.map(file => ready ?
    <button key={file} type="button" onClick={e => open({ taskId: task.id, sessionId: task.sessionId, room: task.conversationId, file, trigger: e.currentTarget })}>
      <FileLabel path={file} />
    </button> : <span key={file}>{file}</span>)
  return <div className="cete_delivery_files">
    {files.length > 3 ? <details><summary><Icon name="chevronRight" size={14} />{t("{count} files", { count: files.length })}</summary>{list}</details> : list}
  </div>
}

export function FilePreview({ selection, readingRef }: { selection: Selection; readingRef?: React.RefCallback<HTMLElement> }) {
  const { file, taskId, sessionId, room, root } = selection
  const [text, setText] = useState<string | null>()
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const request = taskId ? ceteApi.previewDelivery(taskId, room, file, controller.signal, sessionId)
      : ceteApi.previewWorkspaceFile(room, file, controller.signal, sessionId, root)
    request.then(
      result => { if (!controller.signal.aborted) setText(result.text) },
      () => { if (!controller.signal.aborted) setText(null) },
    )
    return () => controller.abort()
  }, [taskId, sessionId, room, root, file, revision])
  const reload = () => { setText(undefined); setRevision(n => n + 1) }
  const delivery = !!taskId
  const { lang, name } = fileInfo(file)
  const [source, setSource] = useState(false)
  const [wrap, setWrap] = useState(true)
  const [copied, setCopied] = useState<boolean>()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const markdown = (lang === 'md' || lang === 'mdx') && !!text && canFormat(text)
  const csv = /\.csv$/i.test(file)
  const rendered = (markdown || csv) && !source
  const image = imageName.test(file) && text?.startsWith('data:image/')
  const copy = async () => {
    if (text == null) return
    const ok = await copyCodeText(text)
    clearTimeout(timer.current)
    setCopied(ok)
    timer.current = setTimeout(() => setCopied(undefined), 1800)
  }
  const copyLabel = copied === undefined ? t("Copy source") : copied ? t("Copied") : t("Copy failed")
  const count = text ? text.split('\n').length : 0
  return <>
    {image && text ? <div className="cete_file_doc"><img className="cete_raster" alt={file} src={text} /></div>
      : text == null || !text.length ? <div className="cete_file_notice" role="status">
      {text === undefined ? t("Loading…") : text === '' ? t("Empty file")
        : imageName.test(file) ? t("Image unavailable. Check the version and the 4 MiB size limit.")
        : delivery ? t("Preview unavailable. The file must match the reviewed version and be UTF-8 text up to 256 KiB.")
        : t("Preview unavailable. Check that the file is still in the working folder and is UTF-8 text up to 256 KiB.")}
      {text !== undefined && <button type="button" className="cete_icon_btn" onClick={reload} title={t("Refresh")}><Icon name="refresh" /></button>}
    </div> : <>
      <div className="cete_file_tools">
        {markdown || csv ? <div className="cete_file_modes">
          <button type="button" aria-pressed={rendered} onClick={() => setSource(false)}>{t("Preview")}</button>
          <button type="button" aria-pressed={source} onClick={() => setSource(true)}>{t("code::Source")}</button>
        </div> : <span>{name}</span>}
        {!rendered && <button type="button" aria-pressed={wrap} aria-label={t("Wrap lines")} title={t("Wrap lines")} onClick={() => setWrap(!wrap)}><Icon name="wrap" size={15} /></button>}
        <button type="button" onClick={reload} aria-label={t("Refresh")} title={t("Refresh")}><Icon name="refresh" size={14} /></button>
        <button type="button" onClick={copy} aria-label={copyLabel} title={copyLabel}><Icon name={copied ? 'check' : 'copy'} size={14} /></button>
      </div>
      {rendered && csv ? <CsvTable text={text} readingRef={readingRef} /> : rendered ? <div className="cete_file_doc" tabIndex={0} ref={readingRef}>
        <SafeMarkdown text={text} botMentions={false} />
      </div> : <pre className="cete_file_source" tabIndex={0} data-wrap={wrap} ref={source ? undefined : readingRef}
        style={{ '--digits': String(count).length } as React.CSSProperties}>
        <SourceLines text={text} lang={lang} numbered />
      </pre>}
      <footer>
        <span>{delivery ? t("Read only · Matches the reviewed file") : t("Read only · Current workspace version")}</span>
        <span>{t("Lines: {count}", { count })}</span><span>UTF-8</span>
      </footer>
    </>}
  </>
}
