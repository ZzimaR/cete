import { useEffect, useState } from 'react'
import { studioTurnsLeft, studioTurnsNeeded, type StudioRun } from '@cete/contracts/studios.ts'
import { ceteApi } from '../../api/index.ts'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { t } from '../../i18n/index.ts'

type Action = 'pause' | 'resume' | 'cancel' | 'download'

function progress(run: StudioRun) {
  if (run.status === 'completed') return t("Completed")
  if (run.status === 'cancelled') return t("Canceled")
  const step = { current: run.index + 1, total: run.steps.length }
  if (run.status === 'paused') return t("Paused · Step {current}/{total}", step)
  return run.phase === 'review' ? t("Reviewing · Step {current}/{total}", step) : t("Working · Step {current}/{total}", step)
}

async function download(run: StudioRun) {
  const archive = await ceteApi.studioArchive(run)
  const url = URL.createObjectURL(archive)
  const link = document.createElement('a')
  link.download = run.id + '.zip'
  link.href = url
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

/** Mounted once per room session. Ordinary rooms and finished studios need no polling. */
export function StudioProgress({ conversationId, sessionId, archived, onRun }: {
  conversationId: string; sessionId?: string; archived: boolean; onRun: (run: StudioRun | undefined) => void
}) {
  const [runs, setRuns] = useState<StudioRun[]>([])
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
        const rows = await ceteApi.studioRuns(conversationId, sessionId, signal)
        if (signal.aborted) return
        setFailed(false)
        setRuns(rows)
        setSelected(id => rows.some(row => row.id === id) ? id : rows[0]?.id ?? '')
        if (rows.some(row => row.status === 'running')) timer = setTimeout(refresh, 2000)
      } catch {
        if (!signal.aborted) setFailed(true)
      }
    }
    void refresh()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [conversationId, sessionId, busy, revision])

  const run = runs.find(item => item.id === selected) ?? runs[0]
  useEffect(() => { onRun(run) }, [run, onRun])
  useEffect(() => () => onRun(undefined), [onRun])
  if (failed) return <div className="cete_notices">
    <Notice tone="error" actions={<button type="button" className="cete_btn cete_btn_sm"
      onClick={() => setRevision(n => n + 1)}>{t("Retry")}</button>}>{t("Studio progress is temporarily unavailable.")}</Notice>
  </div>
  if (!run) return null
  const active = run.status === 'running' || run.status === 'paused'
  const remaining = studioTurnsLeft(run)
  const needed = studioTurnsNeeded(run)
  const exhausted = run.status === 'paused' && remaining < needed
  const guidance = revisionNote?.id === run.id ? revisionNote.text : run.guidance ?? ''
  const act = async (action: Action) => {
    if (busy) return
    setBusy(action)
    setError('')
    try {
      if (action === 'download') await download(run)
      else {
        const { run: updated } = await ceteApi.controlStudio(run, action, action === 'resume' ? guidance.trim() : undefined)
        setRevisionNote(undefined)
        setRuns(rows => rows.map(row => row.id === updated.id ? updated : row))
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setConfirm(undefined)
      setBusy(undefined)
    }
  }
  return <>
    <div className="cete_studio_progress" data-status={run.status}>
      <div className="cete_studio_subject">
        {runs.length > 1 ? <select className="cete_input" aria-label={t("Studio objective")} disabled={!!busy}
          value={run.id} onChange={e => { setSelected(e.target.value); setError('') }}>
          {runs.map(row => <option key={row.id} value={row.id}>{row.objective}</option>)}
        </select> : <strong title={run.objective}>{run.objective}</strong>}
        <span role="status">{progress(run)}</span>
      </div>
      {active && !archived && <>
        {run.status === 'running' ? <button type="button" className="cete_btn cete_btn_sm" data-action="pause"
          disabled={!!busy} onClick={() => void act('pause')}>{t("Pause")}</button>
          : !exhausted && <button type="button" className="cete_btn cete_btn_sm" data-action="resume"
            disabled={!!busy} onClick={() => void act('resume')}>{t("Resume")}</button>}
        <button type="button" className="cete_btn cete_btn_sm" data-action="cancel"
          disabled={!!busy} onClick={() => setConfirm(run.id)}>{t("Cancel")}</button>
      </>}
      {run.status === 'completed' && <button type="button" className="cete_btn cete_btn_sm" data-action="download"
        disabled={!!busy} onClick={() => void act('download')}><Icon name="arrowDown" size={14} />{t("Download ZIP")}</button>}
    </div>
    {run.status === 'paused' && (exhausted || (run.pauseReason !== 'user' && run.detail)) &&
      <div className="cete_notices"><Notice tone="warning" title={exhausted && run.feedback ? t(run.feedback) : undefined}>{exhausted
        ? t("Turns left: {count}. Finishing and reviewing the work requires at least {needed}. Open previous work below.", { count: remaining, needed })
        : t(run.detail!)}</Notice></div>}
    {run.status === 'paused' && !exhausted && !archived && <label className="cete_studio_guidance">
      {t("Additional instructions (optional) · Turns left: {count}", { count: remaining })}
      <textarea className="cete_textarea" rows={2} maxLength={1200} disabled={!!busy} value={guidance}
        placeholder={t("Sent to the model for the remaining steps when you resume")}
        onChange={e => setRevisionNote({ id: run.id, text: e.target.value })} />
    </label>}
    {error && <div className="cete_notices"><Notice tone="error" onClose={() => setError('')}>{error}</Notice></div>}
    {confirm === run.id && active && <ConfirmDialog title={t("Cancel the studio task?")} message={t("You cannot resume this task after canceling it.")}
      confirmLabel={t("Confirm cancellation")} cancelLabel={t("Back")} busy={!!busy}
      onCancel={() => setConfirm(undefined)} onConfirm={() => void act('cancel')} />}
  </>
}
