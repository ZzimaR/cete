import { Notice } from '../../components/ui/Notice.tsx'
import { useState } from 'react'
import type { CollabTaskRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { displayTaskObjective, t } from '../../i18n/index.ts'
import { MemberChip, MentionText } from '../../components/markdown/markdown.tsx'

export function TaskQuestion({ task, refresh, reply, showMeta = true }: {
  showMeta?: boolean
  task: CollabTaskRecord; refresh: () => void; reply?: { value: string; set: (value: string) => void }
}) {
  const [local, setLocal] = useState('')
  const draft = reply?.value ?? local
  const setDraft = reply?.set ?? setLocal
  const [quietFor, setQuietFor] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const question = task.question
  if (!question) return null
  const quiet = !!question.memoryRef && quietFor === question.id
  const send = async (message: string) => {
    if (!message.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      const result = await ceteApi.answerTask(task.id, task.conversationId, question.id, message.trim(), quiet, task.sessionId)
      if (quiet && !result?.saved) setError(t("Answer submitted. The memory changed, so the preference was not saved."))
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
      <strong>{t("Awaiting your answer")}</strong>
      <span title={displayTaskObjective(task.objective)}>{displayTaskObjective(task.objective).split('\n')[0]}</span>
    </div>}
    <div className="cete_question_text"><MentionText text={question.question} /></div>
    {!!question.options.length && <div className="cete_question_options">
      {question.options.map(choice => <button key={choice} type="button" disabled={busy}
        className="cete_btn cete_btn_sm" onClick={() => void send(choice)}>{choice}</button>)}
    </div>}
    {question.memoryRef && <label className="cete_question_policy">
      <input type="checkbox" disabled={busy} checked={quiet}
        onChange={e => setQuietFor(e.target.checked ? question.id : '')} />
      <span>{t("For identical tasks without evidence, report the gap without asking again")}
        <small>{t("Applies to this member for 30 days. This answer will not be reused.")}</small>
      </span>
    </label>}
    <div className="cete_question_reply">
      <input aria-label={t("Answer the task question")} placeholder={t("Enter your answer…")} maxLength={2000} disabled={busy}
        value={draft} onChange={event => setDraft(event.target.value)} />
      <button type="submit" disabled={busy || !draft.trim()} className="cete_btn cete_btn_sm cete_btn_primary">{t("Answer and resume")}</button>
    </div>
    {error && <Notice tone="error">{error}</Notice>}
  </form>
}
