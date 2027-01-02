import { useEffect, useState } from 'react'
import { ceteApi } from '../../api/index.ts'
import { SafeMarkdown, type WorkspaceLinks } from '../../components/markdown/markdown.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { t } from '../../i18n/index.ts'
import { reportPreview } from './deliveries.ts'

interface Props {
  id: string
  conversationId: string
  sessionId?: string
  panel?: boolean
  onTitle?: (title: string) => void
  readingRef?: React.RefCallback<HTMLElement>
  workspace?: WorkspaceLinks
}

/** Fetch only when a reader opens the report. Keep one Markdown document across section boundaries. */
export function DeliveryText({ id, conversationId, sessionId, panel, readingRef, workspace, onTitle }: Props) {
  const [result, setResult] = useState<Awaited<ReturnType<typeof ceteApi.report>> | 'error'>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setResult(undefined)
    void ceteApi.report(id, conversationId, sessionId, controller.signal).then(
      report => { if (!controller.signal.aborted) setResult(report) },
      () => { if (!controller.signal.aborted) setResult('error') },
    )
    return () => controller.abort()
  }, [id, conversationId, sessionId, attempt])
  useEffect(() => {
    if (onTitle && result && result !== 'error') onTitle(reportPreview(result.text).title || t("Final report"))
  }, [onTitle, result])
  if (result === 'error') return <Notice tone="error" actions={
    <button type="button" className="cete_btn cete_btn_sm" onClick={() => setAttempt(n => n + 1)}>{t("Retry")}</button>
  }>{t("Report unavailable in this session.")}</Notice>
  if (!result) return <div className="cete_file_notice" role="status">{t("Reading…")}</div>
  const content = <>
    {result.outdated && <Notice tone="warning">{t("The decision behind this result changed or needs confirmation. Later tasks won't reuse the result automatically.")}</Notice>}
    <SafeMarkdown text={result.text} workspace={workspace} botMentions={false} />
  </>
  return panel ? <>
    <div className="cete_file_doc" tabIndex={0} ref={readingRef}>{content}</div>
    <footer><a href={ceteApi.taskTextDownloadUrl({ id, conversationId, field: 'result' })} download={id + '.txt'}>
      {t("Download full text")}
    </a></footer>
  </> : content
}
