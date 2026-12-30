import { Notice } from '../../components/ui/Notice.tsx'
import { displayScheduleDetail, t } from '../../i18n/index.ts'
import { useEffect, useRef, useState } from 'react'
import { ceteApi } from '../../api/index.ts'
import { errorMessage } from '../../api/http.ts'
import type { PublicBotRecord, ScheduledTask, SkillRecord } from '@cete/contracts/types.ts'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { CeteSelect } from '../../components/ui/ui.tsx'
import { formatTime } from '../../components/ui/time.ts'
import { legacySessionId, type SessionListItem } from '@cete/contracts/sessions/catalog.ts'

export function ScheduleEditor({ bots, skills, onSelect, only }: {
  bots: PublicBotRecord[]
  onSelect: (botId: string, sessionId?: string) => void
  skills: SkillRecord[]
  /** Show and create schedules for this agent alone. */
  only?: string
}) {
  const blank = { name: '', botId: only ?? '', prompt: '', skillIds: [], intervalMinutes: 60, cron: '', enabled: true }
  const [state, setState] = useState<Awaited<ReturnType<typeof ceteApi.schedules>>>({ tasks: [], runs: [] })
  const [draft, setDraft] = useState<Omit<ScheduledTask, 'id' | 'nextAtMs'> & { id?: string }>(blank)
  const toggleDraftSkill = (sid: string) => {
    const prev = draft.skillIds ?? []
    setDraft({ ...draft, skillIds: prev.includes(sid) ? prev.filter(x => x !== sid) : [...prev, sid] })
  }
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [removeTarget, setRemoveTarget] = useState<ScheduledTask | null>(null)
  const [sessions, setSessions] = useState<SessionListItem[]>([])
  useEffect(() => {
    let live = true
    setSessions([])
    if (draft.botId) void ceteApi.listSessions(draft.botId).then(rows => {
      if (live) setSessions(rows.filter(row => row.archivedAtMs === undefined))
    }).catch(error => { if (live) setError(errorMessage(error)) })
    return () => { live = false }
  }, [draft.botId])
  const destination = draft.sessionId ?? legacySessionId(draft.botId)
  const sessionChoices = sessions.filter(row => row.targetId === draft.botId)
  const unavailable = !sessionChoices.some(row => row.id === destination)
  const reqSeqRef = useRef(0)
  const mutating = useRef(false)
  const run = async (input: NonNullable<Parameters<typeof ceteApi.schedules>[0]>) => {
    if (mutating.current) return false
    mutating.current = true
    const seq = ++reqSeqRef.current
    setPending(true)
    setError('')
    try {
      const next = await ceteApi.schedules(input)
      if (seq === reqSeqRef.current) setState(next)
      return true
    } catch (err) {
      if (seq === reqSeqRef.current) setError(errorMessage(err))
      return false
    } finally {
      mutating.current = false
      setPending(false)
    }
  }
  useEffect(() => {
    let live = true
    const refresh = () => {
      // A read started before the write commits could supersede its updated list.
      if (mutating.current) return
      const seq = ++reqSeqRef.current
      void ceteApi.schedules()
        .then(value => { if (live && seq === reqSeqRef.current) setState(value) })
        .catch(error => { if (live && seq === reqSeqRef.current) setError(errorMessage(error)) })
    }
    refresh()
    const timer = window.setInterval(() => { if (!document.hidden) refresh() }, 6000)
    const onVisible = () => { if (!document.hidden) refresh() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { live = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible) }
  }, [])
  const tasks = only ? state.tasks.filter(task => task.botId === only) : state.tasks
  const runs = only ? state.runs.filter(entry => entry.botId === only) : state.runs
  const [adding, setAdding] = useState(false)
  const edit = (task: typeof draft) => { setDraft(task); setAdding(true) }
  const form = (
      <form className="cete_cfg_card" onSubmit={async event => {
        event.preventDefault()
        if (!draft.botId || unavailable) return
        const ok = await run({ action: 'save', task: { ...draft, sessionId: destination, cron: draft.cron?.trim() || undefined } })
        if (ok) { setDraft(blank); setAdding(false) }
      }}>
        <label className="cete_field">{t("Task name")}<input className="cete_input" required maxLength={80} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
        {!only && <div className="cete_field">
          <span className="cete_label">{t("Target session")}</span>
          <CeteSelect
            ariaLabel={t("Target session")}
            placeholder={t("Choose an agent or room")}
            value={draft.botId}
            onChange={val => setDraft({ ...draft, botId: val, sessionId: undefined })}
            options={bots.map(bot => ({ value: bot.id, label: bot.name }))}
          />
        </div>}
        {draft.botId && <label className="cete_field">{t("Session for each run")}
          <select className="cete_input" value={destination} onChange={event => setDraft({ ...draft, sessionId: event.target.value })}>
            {unavailable && <option value={destination} disabled>{sessionChoices.length ? t("Session unavailable. Select another.") : t("Reading…")}</option>}
            {sessionChoices.map(row => <option key={row.id} value={row.id}>{row.title || t("Original session")}</option>)}
          </select>
        </label>}
        <label className="cete_field">{t("Task details")}<textarea className="cete_textarea" required maxLength={8000} value={draft.prompt} onChange={event => setDraft({ ...draft, prompt: event.target.value })} /></label>
        {skills.length > 0 ? (
          <div className="cete_field">
            <span className="cete_label">{t("Bound skills (optional; loaded at runtime and checked for permissions)")}</span>
            <div className="cete_memory_badges">
              {skills.map(sk => {
                const active = (draft.skillIds ?? []).includes(sk.id)
                return (
                  <button
                    key={sk.id}
                    type="button"
                    className="cete_member_pick"
                    data-active={active}
                    onClick={() => toggleDraftSkill(sk.id)}
                  >
                    <Icon name="sparkle" size={12} />
                    <span>{sk.name}</span>
                  </button>
                )
              })}
            </div>
          </div>
        ) : null}
        <div className="cete_field_grid">
          <label className="cete_field">{t("Interval (minutes, used when Cron is empty)")}<input className="cete_input" type="number" min={5} max={43200} disabled={Boolean(draft.cron?.trim())} value={draft.intervalMinutes} onChange={event => setDraft({ ...draft, intervalMinutes: Number(event.target.value) })} /></label>
          <label className="cete_field">{t("Cron expression (optional, for example 0 9 * * *)")}<input className="cete_input" placeholder={t("Leave blank to run on the minute interval")} value={draft.cron ?? ''} onChange={event => setDraft({ ...draft, cron: event.target.value })} /></label>
        </div>
        <label className="cete_member_row"><input type="checkbox" checked={draft.enabled} onChange={event => setDraft({ ...draft, enabled: event.target.checked })} />{t("Enable schedule")}</label>
        <div className="cete_workspace_actions">
          <button className="cete_btn cete_btn_primary" disabled={pending || !draft.botId || unavailable}>{draft.id ? t("Save changes") : t("Create schedule")}</button>
          {draft.id || only ? <button type="button" className="cete_btn" onClick={() => { setDraft(blank); setAdding(false) }}>{only ? t("Cancel") : t("New")}</button> : null}
        </div>
      </form>
  )
  const list = <>
      {tasks.map(task => (
        <div className="cete_cfg_card" key={task.id}>
          <strong>{task.name}{task.cron ? ` · Cron ${task.cron}` : ''}</strong>
          {task.skillIds && task.skillIds.length > 0 ? (
            <div className="cete_memory_badges">
              {task.skillIds.map(sid => {
                const sk = skills.find(s => s.id === sid)
                return <span className="cete_chip" key={sid}><Icon name="sparkle" size={11} /> {sk ? `${sk.name} (v${sk.version ?? 1})` : t("Deleted skill")}</span>
              })}
            </div>
          ) : null}
          <span className="cete_hint">{task.enabled ? t("Next run {time}", { time: formatTime(task.nextAtMs) }) : t("Disabled")}</span>
          <div className="cete_workspace_actions">
            <button type="button" className="cete_btn" disabled={pending} onClick={() => edit({ ...task, skillIds: task.skillIds ?? [], cron: task.cron ?? '' })}>{t("Edit")}</button>
            <button className="cete_btn" disabled={pending} onClick={() => void run({ action: 'run', id: task.id })}>{t("Run now")}</button>
            <button type="button" className="cete_btn" disabled={pending} onClick={() => setRemoveTarget(task)}>{t("Remove")}</button>
          </div>
        </div>
      ))}
  </>
  const content = <>
      <p className="cete_hint">{t("Scheduled tasks run at intervals or on a cron schedule while the app is running. Missed runs are combined.")}</p>
      {only ? <>
        {list}
        {!tasks.length && <p className="cete_hint">{t("No schedules yet.")}</p>}
        {adding || draft.id ? form : <button type="button" className="cete_btn cete_schedule_add" onClick={() => setAdding(true)}>
          <Icon name="plus" size={14} />{t("New schedule")}
        </button>}
      </> : form}
      {error ? <Notice tone="error">{error}</Notice> : null}
      {!only && list}
      {removeTarget ? (
        <ConfirmDialog
          title={t("Remove schedule")}
          message={t("Remove the schedule “{name}”? Saved run history is kept.", { name: removeTarget.name })}
          confirmLabel={t("confirm::Remove")}
          busy={pending}
          onConfirm={() => {
            const id = removeTarget.id
            setRemoveTarget(null)
            void run({ action: 'remove', id })
          }}
          onCancel={() => setRemoveTarget(null)}
        />
      ) : null}
      <h3>{t("Recent runs")}</h3>
      {runs.length === 0 ? <p className="cete_hint">{t("No runs yet.")}</p> : null}
      {runs.map(entry => (
        <div className="cete_cfg_card" key={entry.id}>
          <strong>{entry.taskName} · {{ running: t("Running"), completed: t("Completed"), partial: t("Partial"), failed: t("Failed"), interrupted: t("Interrupted") }[entry.status]}</strong>
          <span className="cete_hint">{formatTime(entry.startedAtMs)}</span>
          {entry.detail ? <span>{displayScheduleDetail(entry.detail)}</span> : null}
          {entry.conversationRunId && bots.some(bot => bot.id === entry.botId) ? <button className="cete_btn" onClick={() => onSelect(entry.botId, entry.sessionId)}>{t("View session")}</button> : null}
        </div>
      ))}
  </>
  return only ? <div className="cete_agent_schedule">{content}</div> : content
}
