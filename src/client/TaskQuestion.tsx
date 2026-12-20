import { useState } from 'react'
import type { CollabTaskRecord } from '../shared/types.ts'
import { ceteApi } from './api.ts'
import { t } from './i18n.ts'
import { MemberChip, MentionText } from './markdown.tsx'

export function TaskQuestion({ task, refresh, reply, showMeta = true }: {
  showMeta?: boolean
  task: CollabTaskRecord; refresh: () => void; reply?: { value: string; set: (value: string) => void }
}) {
  const [local, setLocal] = useState('')
  const draft = reply?.value ?? local
  const setDraft = reply?.set ?? setLocal
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const question = task.question
  if (!question) return null
  const send = async (message: string) => {
    if (!message.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      await ceteApi.answerTask(task.id, task.conversationId, question.id, message.trim())
    } catch (err) {
      setError(t(err instanceof Error ? err.message : String(err)))
    } finally {
      setBusy(false)
      refresh()
    }
  }
  return <form className="cete_question" onSubmit={event => { event.preventDefault(); void send(draft) }}>
    {showMeta && <div className="cete_question_meta">
      <MemberChip id={task.ownerId} name={task.ownerName} />
      <strong>{t("等你答复")}</strong>
      <span title={task.objective}>{task.objective.split('\n')[0]}</span>
    </div>}
    <div className="cete_question_text"><MentionText text={question.question} /></div>
    {!!question.options.length && <div className="cete_question_options">
      {question.options.map(choice => <button key={choice} type="button" disabled={busy}
        className="cete_btn cete_btn_sm" onClick={() => void send(choice)}>{choice}</button>)}
    </div>}
    <div className="cete_question_reply">
      <input aria-label={t("答复任务问题")} placeholder={t("输入答复…")} maxLength={2000} disabled={busy}
        value={draft} onChange={event => setDraft(event.target.value)} />
      <button type="submit" disabled={busy || !draft.trim()} className="cete_btn cete_btn_sm cete_btn_primary">{t("答复并继续")}</button>
    </div>
    {error && <span role="alert">{error}</span>}
  </form>
}
