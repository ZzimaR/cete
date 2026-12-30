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
    {outdated && <div className="cete_hint">{t("The decision behind this result changed or needs confirmation. Later tasks won't reuse the result automatically.")}</div>}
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
    {field === 'objective' && <strong>{t('Task instructions')}</strong>}
    <div className="cete_inbox_card_actions">
      <button type="button" className="cete_text_action" disabled={offsets.length === 1}
        onClick={() => setOffsets(offsets.slice(0, -1))}>{t('Previous section')}</button>
      <span>{t('Section {page}', { page: offsets.length })}</span>
      <button type="button" className="cete_text_action" disabled={next === undefined}
        onClick={() => next !== undefined && setOffsets([...offsets, next])}>{t('Next section')}</button>
      <a className="cete_text_action" href={ceteApi.taskTextDownloadUrl({ id, field, conversationId })} download={id + '-' + field + '.txt'}>{t('Download full text')}</a>
    </div>
    {error ? <Notice tone="error" actions={<button type="button" className="cete_btn cete_btn_sm" onClick={() => setRetry(retry + 1)}>{t('Retry')}</button>}>{error}</Notice>
      : <div className="cete_task_text_body" key={offset}>{page ? <SafeMarkdown text={format(page.text)} /> : <span className="cete_hint">{t('Reading…')}</span>}</div>}
  </div>
}
