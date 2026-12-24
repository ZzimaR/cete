import { useEffect, useState } from 'react'
import type { TaskTextField, TaskTextPage } from '../shared/types.ts'
import { ceteApi } from './api.ts'
import { t } from './i18n.ts'
import { SafeMarkdown } from './markdown.tsx'

interface Props {
  id: string
  field: TaskTextField
  conversationId?: string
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
    const params = new URLSearchParams({ id, field, conversationId: conversationId ?? '', offset: String(offset) })
    void ceteApi.taskText(params, controller.signal).then(value => {
      if (!controller.signal.aborted) setPage(value)
    }).catch(err => {
      if (!controller.signal.aborted) setError(String(err))
    })
    return () => controller.abort()
  }, [id, field, conversationId, offset, more, retry])

  if (!more) return <SafeMarkdown text={text} />
  const download = new URLSearchParams({ id, field, conversationId: conversationId ?? '', download: '1' })
  const next = page?.nextOffset
  return <div className="cete_task_text">
    {field === 'objective' && <strong>{t('任务原文')}</strong>}
    <div className="cete_inbox_card_actions">
      <button type="button" className="cete_text_action" disabled={offsets.length === 1}
        onClick={() => setOffsets(offsets.slice(0, -1))}>{t('上一段')}</button>
      <span>{t('第 {page} 段', { page: offsets.length })}</span>
      <button type="button" className="cete_text_action" disabled={next === undefined}
        onClick={() => next !== undefined && setOffsets([...offsets, next])}>{t('下一段')}</button>
      <a className="cete_text_action" href={'/api/cete/task-text?' + download} download={id + '-' + field + '.txt'}>{t('下载完整文本')}</a>
    </div>
    {error ? <div role="alert">{error} <button type="button" className="cete_text_action" onClick={() => setRetry(retry + 1)}>{t('重试')}</button></div>
      : <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: '45vh', overflowY: 'auto' }} key={offset}>{page?.text ?? t('正在读取…')}</div>}
  </div>
}
