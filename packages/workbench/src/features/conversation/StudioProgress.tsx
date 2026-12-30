import { useEffect, useState } from 'react'
import { studioTurnsLeft, studioTurnsNeeded, type GoalRecord } from '@cete/contracts/goals.ts'
import { ceteApi } from '../../api/index.ts'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { t } from '../../i18n/index.ts'

type Action = 'pause' | 'resume' | 'cancel' | 'download'

function progress(goal: GoalRecord) {
  if (goal.status === 'completed') return t("Completed")
  if (goal.status === 'cancelled') return t("Canceled")
  const step = { current: goal.index + 1, total: goal.steps.length }
  if (goal.status === 'paused') return t("Paused · Step {current}/{total}", step)
  return goal.phase === 'review' ? t("Reviewing · Step {current}/{total}", step) : t("Working · Step {current}/{total}", step)
}

async function download(goal: GoalRecord) {
  const archive = await ceteApi.studioArchive(goal)
  const url = URL.createObjectURL(archive)
  const link = document.createElement('a')
  link.download = goal.id + '.zip'
  link.href = url
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

/** Mounted once per room session. Ordinary rooms and finished studios need no polling. */
export function StudioProgress({ conversationId, sessionId, archived, onGoal }: {
  conversationId: string; sessionId?: string; archived: boolean; onGoal: (goal: GoalRecord | undefined) => void
}) {
  const [goals, setGoals] = useState<GoalRecord[]>([])
  const [selected, setSelected] = useState('')
  const [busy, setBusy] = useState<Action>()
  const [confirm, setConfirm] = useState<string>()
  const [failed, setFailed] = useState(false)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [revisionNote, setRevisionNote] = useState<{ id: string; text: string }>()
  useEffect(() => {
    if (busy) return
    const controller = new AbortController()
    const { signal } = controller
    let timer: ReturnType<typeof setTimeout>
    async function refresh() {
      try {
        const rows = await ceteApi.studioGoals(conversationId, sessionId, signal)
        if (signal.aborted) return
        setFailed(false)
        setGoals(rows)
        setSelected(id => rows.some(row => row.id === id) ? id : rows[0]?.id ?? '')
        if (rows.some(row => row.status === 'running')) timer = setTimeout(refresh, 2000)
      } catch {
        if (!signal.aborted) setFailed(true)
      }
    }
    void refresh()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [conversationId, sessionId, busy, revision])

  const goal = goals.find(item => item.id === selected) ?? goals[0]
  useEffect(() => { onGoal(goal) }, [goal, onGoal])
  useEffect(() => () => onGoal(undefined), [onGoal])
  if (failed) return <div className="cete_notices">
    <Notice tone="error" actions={<button type="button" className="cete_btn cete_btn_sm"
      onClick={() => setRevision(n => n + 1)}>{t("Retry")}</button>}>{t("Studio progress is temporarily unavailable.")}</Notice>
  </div>
  if (!goal) return null
  const active = goal.status === 'running' || goal.status === 'paused'
  const remaining = studioTurnsLeft(goal)
  const needed = studioTurnsNeeded(goal)
  const exhausted = goal.status === 'paused' && remaining < needed
  const guidance = revisionNote?.id === goal.id ? revisionNote.text : goal.guidance ?? ''
  const act = async (action: Action) => {
    if (busy) return
    setBusy(action)
    setError('')
    try {
      if (action === 'download') await download(goal)
      else {
        const { goal: updated } = await ceteApi.controlStudio(goal, action, action === 'resume' ? guidance.trim() : undefined)
        setRevisionNote(undefined)
        setGoals(rows => rows.map(row => row.id === updated.id ? updated : row))
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setConfirm(undefined)
      setBusy(undefined)
    }
  }
  return <>
    <div className="cete_studio_progress" data-status={goal.status}>
      <div className="cete_studio_subject">
        {goals.length > 1 ? <select className="cete_input" aria-label={t("Studio objective")} disabled={!!busy}
          value={goal.id} onChange={e => { setSelected(e.target.value); setError('') }}>
          {goals.map(row => <option key={row.id} value={row.id}>{row.objective}</option>)}
        </select> : <strong title={goal.objective}>{goal.objective}</strong>}
        <span role="status">{progress(goal)}</span>
      </div>
      {active && !archived && <>
        {goal.status === 'running' ? <button type="button" className="cete_btn cete_btn_sm" data-action="pause"
          disabled={!!busy} onClick={() => void act('pause')}>{t("Pause")}</button>
          : !exhausted && <button type="button" className="cete_btn cete_btn_sm" data-action="resume"
            disabled={!!busy} onClick={() => void act('resume')}>{t("Resume")}</button>}
        <button type="button" className="cete_btn cete_btn_sm" data-action="cancel"
          disabled={!!busy} onClick={() => setConfirm(goal.id)}>{t("Cancel")}</button>
      </>}
      {goal.status === 'completed' && <button type="button" className="cete_btn cete_btn_sm" data-action="download"
        disabled={!!busy} onClick={() => void act('download')}><Icon name="arrowDown" size={14} />{t("Download ZIP")}</button>}
    </div>
    {goal.status === 'paused' && (exhausted || (goal.pauseReason !== 'user' && goal.detail)) &&
      <div className="cete_notices"><Notice tone="warning" title={exhausted && goal.feedback ? t(goal.feedback) : undefined}>{exhausted
        ? t("Turns left: {count}. Finishing and reviewing the work requires at least {needed}. Open previous work below.", { count: remaining, needed })
        : t(goal.detail!)}</Notice></div>}
    {goal.status === 'paused' && !exhausted && !archived && <label className="cete_studio_guidance">
      {t("Additional instructions (optional) · Turns left: {count}", { count: remaining })}
      <textarea className="cete_textarea" rows={2} maxLength={1200} disabled={!!busy} value={guidance}
        placeholder={t("Sent to the model for the remaining steps when you resume")}
        onChange={e => setRevisionNote({ id: goal.id, text: e.target.value })} />
    </label>}
    {error && <div className="cete_notices"><Notice tone="error" onClose={() => setError('')}>{error}</Notice></div>}
    {confirm === goal.id && active && <ConfirmDialog title={t("Cancel the studio task?")} message={t("You cannot resume this task after canceling it.")}
      confirmLabel={t("Confirm cancellation")} cancelLabel={t("Back")} busy={!!busy}
      onCancel={() => setConfirm(undefined)} onConfirm={() => void act('cancel')} />}
  </>
}
