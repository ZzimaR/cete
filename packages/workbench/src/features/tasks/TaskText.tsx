import { Notice } from '../../components/ui/Notice.tsx'
import { useEffect, useState } from 'react'
import type { TaskTextTarget } from '@cete/contracts/requests.ts'
import type { TaskTextPage } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { displayError, displayTaskMessage, displayTaskObjective, t } from '../../i18n/index.ts'
import { SafeMarkdown } from '../../components/markdown/markdown.tsx'

interface Props extends TaskTextTarget {
  text: string
  more?: boolean
  outdated?: boolean
}

export function TaskText({ outdated, ...props }: Props) {
  return <>
    {outdated && <div className="cete_hint">{t("这份结果依据的群决定已变更或待确认。后续任务不会自动沿用这份结果。")}</div>}
    <TextBody {...props} />
  </>
}

function TextBody({ id, field, conversationId, text, more }: Props) {
  const [offsets, setOffsets] = useState([0])
  const [page, setPage] = useState<TaskTextPage>()
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const offset = offsets.at(-1)!
  useEffect(() => {
    if (!more) return
    const controller = new AbortController()
    setPage(undefined)
    setError('')
    void ceteApi.taskText({ id, field, conversationId, offset }, controller.signal).then(value => {
      if (!controller.signal.aborted) setPage(value)
    }).catch(err => {
      if (!controller.signal.aborted) setError(displayError(err))
    })
    return () => controller.abort()
  }, [id, field, conversationId, offset, more, retry])

  const format = (raw: string) => field === 'objective' ? displayTaskObjective(raw) : displayTaskMessage(raw)
  if (!more) return <SafeMarkdown text={format(text)} />
  const next = page?.nextOffset
  return <div className="cete_task_text">
    {field === 'objective' && <strong>{t('任务原文')}</strong>}
    <div className="cete_inbox_card_actions">
      <button type="button" className="cete_text_action" disabled={offsets.length === 1}
        onClick={() => setOffsets(offsets.slice(0, -1))}>{t('上一段')}</button>
      <span>{t('第 {page} 段', { page: offsets.length })}</span>
      <button type="button" className="cete_text_action" disabled={next === undefined}
        onClick={() => next !== undefined && setOffsets([...offsets, next])}>{t('下一段')}</button>
      <a className="cete_text_action" href={ceteApi.taskTextDownloadUrl({ id, field, conversationId })} download={id + '-' + field + '.txt'}>{t('下载完整文本')}</a>
    </div>
    {error ? <Notice tone="error" actions={<button type="button" className="cete_btn cete_btn_sm" onClick={() => setRetry(retry + 1)}>{t('重试')}</button>}>{error}</Notice>
      : <div className="cete_task_text_body" key={offset}>{page ? <SafeMarkdown text={format(page.text)} /> : <span className="cete_hint">{t('正在读取…')}</span>}</div>}
  </div>
}
