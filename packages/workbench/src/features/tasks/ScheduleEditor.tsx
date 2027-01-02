import { retainError } from '../../api/http.ts'
import { Notice } from '../../components/ui/Notice.tsx'
import { displayError, displayRosterName, displayScheduleDetail, displayTaskMessage, t } from '../../i18n/index.ts'
import { useEffect, useRef, useState } from 'react'
import { ceteApi } from '../../api/index.ts'
import type { PublicBotRecord, ScheduledTask, SkillRecord } from '@cete/contracts/types.ts'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.tsx'
import { Dialog, DialogHead } from '../../components/ui/Dialog.tsx'
import { useDiscardGuard } from '../../components/ui/useDiscardGuard.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { CeteSelect } from '../../components/ui/ui.tsx'
import { formatTime } from '../../components/ui/time.ts'
import { legacySessionId, type SessionListItem } from '@cete/contracts/sessions/catalog.ts'

type ScheduleDraft = Omit<ScheduledTask, 'id' | 'nextAtMs'> & { id?: string }

// Offer the clock picker only for one exact local time on every day.
function dailyTime(cron?: string) {
  const match = cron?.trim().match(/^([0-5]?\d)\s+([01]?\d|2[0-3])\s+\*\s+\*\s+\*$/)
  if (match) return match[2]!.padStart(2, '0') + ':' + match[1]!.padStart(2, '0')
}

function cadence(task: ScheduledTask) {
  const time = dailyTime(task.cron)
  return time ? t("Daily at {time}", { time }) : task.cron ? 'Cron ' + task.cron : t("Every {minutes} minutes", { minutes: task.intervalMinutes })
}

type ScheduleProps = {
  bots: PublicBotRecord[]
  skills: SkillRecord[]
  /** Show and create schedules for this agent alone. */
  only?: string
}

function ScheduleForm({ bots, skills, only, initial, pending, error, save, close }: ScheduleProps & {
  initial: ScheduleDraft
  pending: boolean
  error: string
  save: (task: ScheduleDraft) => void
  close: () => void
}) {
  const [draft, setDraft] = useState(initial)
  const clock = dailyTime(initial.cron)
  const [time, setTime] = useState(clock ?? '09:00')
  const initialMode = clock ? 'daily' : initial.cron ? 'cron' : 'interval'
  const [mode, setMode] = useState<string>(initialMode)
  const dirty = mode !== initialMode || time !== (clock ?? '09:00') || JSON.stringify(draft) !== JSON.stringify(initial)
  const { leave, prompt } = useDiscardGuard(dirty)
  const cancel = () => leave(close)
  const title = draft.id ? t("Edit schedule") : t("New schedule")
  const toggleDraftSkill = (sid: string) => {
    const prev = draft.skillIds ?? []
    setDraft({ ...draft, skillIds: prev.includes(sid) ? prev.filter(x => x !== sid) : [...prev, sid] })
  }
  const [sessions, setSessions] = useState<SessionListItem[]>()
  const [readError, setReadError] = useState<Error | string>('')
  useEffect(() => {
    let live = true
    setSessions(undefined)
    setReadError('')
    if (draft.botId) void ceteApi.listSessions(draft.botId).then(rows => {
      if (live) setSessions(rows.filter(row => row.archivedAtMs === undefined))
    }).catch(error => { if (live) setReadError(retainError(error)) })
    return () => { live = false }
  }, [draft.botId])
  const destination = draft.sessionId ?? legacySessionId(draft.botId)
  const sessionChoices = sessions?.filter(row => row.targetId === draft.botId) ?? []
  const unavailable = !sessionChoices.some(row => row.id === destination)
  const valid = draft.name.trim() && draft.prompt.trim() && draft.botId && !unavailable &&
    (mode === 'daily' ? time : mode === 'cron' ? draft.cron?.trim() : draft.intervalMinutes)
  return <Dialog className="cete_schedule_editor" label={title} busy={pending} onClose={cancel}>
    <DialogHead title={title} busy={pending} onClose={cancel} />
    <form onSubmit={event => {
      event.preventDefault()
      if (!valid || pending) return
      const [hour, minute] = time.split(':')
      const cron = mode === 'daily' ? (time === clock ? initial.cron : `${Number(minute)} ${Number(hour)} * * *`)
        : mode === 'cron' ? draft.cron?.trim() : undefined
      save({ ...draft, sessionId: destination, cron })
    }}>
      <div className="cete_modal_body">
        <label className="cete_field">{t("Task name")}<input className="cete_input" data-autofocus required maxLength={80} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
        <div className={only ? undefined : 'cete_field_grid'}>
          {!only && <label className="cete_field">{t("Agent or room")}
            <CeteSelect
              ariaLabel={t("Agent or room")}
              placeholder={t("Choose an agent or room")}
              value={draft.botId}
              onChange={val => setDraft({ ...draft, botId: val, sessionId: undefined })}
              options={bots.map(bot => ({ value: bot.id, label: displayRosterName(bot) }))}
            />
          </label>}
          <label className="cete_field">{t("Session for each run")}
            <CeteSelect value={destination} ariaLabel={t("Session for each run")} disabled={!sessionChoices.length}
              placeholder={!draft.botId ? t("Choose…") : !sessions && !readError ? t("Reading…") :
                !sessionChoices.length ? t("No sessions available") : t("Session unavailable. Select another.")}
              onChange={sessionId => setDraft({ ...draft, sessionId })}
              options={sessionChoices.map(row => ({ value: row.id, label: row.title || t("Original session") }))} />
          </label>
        </div>
        {readError && <Notice tone="error">{displayError(readError)}</Notice>}
        <label className="cete_field">{t("Task details")}<textarea className="cete_textarea" required maxLength={8000} value={draft.prompt} onChange={event => setDraft({ ...draft, prompt: event.target.value })} /></label>
        <div className="cete_field_grid">
          <label className="cete_field">{t("Repeat")}
            <CeteSelect value={mode} ariaLabel={t("Repeat")} onChange={setMode} options={[
              { value: 'interval', label: t("Fixed interval") }, { value: 'daily', label: t("Daily") }, { value: 'cron', label: t("Cron expression") },
            ]} />
          </label>
          {mode === 'daily' ? <label className="cete_field">{t("Local time")}<input className="cete_input" type="time" required value={time} onChange={event => setTime(event.target.value)} /></label>
            : mode === 'cron' ? <label className="cete_field">{t("Cron expression")}<input className="cete_input" placeholder={t("Example: 0 9 * * 1-5")} required value={draft.cron ?? ''} onChange={event => setDraft({ ...draft, cron: event.target.value })} /></label>
            : <label className="cete_field">{t("Interval (minutes)")}<input className="cete_input" type="number" min={5} max={43200} required value={draft.intervalMinutes || ''} onChange={event => setDraft({ ...draft, intervalMinutes: Number(event.target.value) })} /></label>}
        </div>
        {skills.length > 0 && <details>
          <summary>{t("Bound skills (optional; loaded at runtime and checked for permissions)")} · {draft.skillIds?.length ?? 0}</summary>
          <div className="cete_memory_badges">
            {skills.map(sk => {
              const active = (draft.skillIds ?? []).includes(sk.id)
              return <button key={sk.id} type="button" className="cete_member_pick" data-active={active}
                aria-pressed={active} onClick={() => toggleDraftSkill(sk.id)}>
                <Icon name="sparkle" size={12} /><span>{sk.name}</span>
              </button>
            })}
          </div>
        </details>}
        <label className="cete_member_row"><input type="checkbox" checked={draft.enabled} onChange={event => setDraft({ ...draft, enabled: event.target.checked })} />{t("Enable schedule")}</label>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="cete_modal_foot">
        <button type="button" className="cete_btn" disabled={pending} onClick={cancel}>{t("Cancel")}</button>
        <button className="cete_btn cete_btn_primary" disabled={pending || !valid}>{draft.id ? t("Save changes") : t("Create schedule")}</button>
      </div>
    </form>
    {prompt}
  </Dialog>
}

export function ScheduleEditor({ bots, skills, onSelect, only }: ScheduleProps & {
  onSelect: (botId: string, sessionId?: string) => void
}) {
  const [state, setState] = useState<Awaited<ReturnType<typeof ceteApi.schedules>>>({ tasks: [], runs: [] })
  const [draft, setDraft] = useState<ScheduleDraft>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<Error | string>('')
  const [removeTarget, setRemoveTarget] = useState<ScheduledTask | null>(null)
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
      if (seq === reqSeqRef.current) setError(retainError(err))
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
        .catch(error => { if (live && seq === reqSeqRef.current) setError(retainError(error)) })
    }
    refresh()
    const timer = window.setInterval(() => { if (!document.hidden) refresh() }, 6000)
    const onVisible = () => { if (!document.hidden) refresh() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { live = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible) }
  }, [])
  const tasks = only ? state.tasks.filter(task => task.botId === only) : state.tasks
  const runs = only ? state.runs.filter(entry => entry.botId === only) : state.runs
  const edit = (task?: ScheduleDraft) => {
    setError('')
    setDraft(task)
  }
  const owner = (botId: string) => {
    const bot = bots.find(bot => bot.id === botId)
    return bot ? displayRosterName(bot) : t("Agent or room removed")
  }
  const list = <>
      {tasks.map(task => (
        <div className="cete_cfg_card" key={task.id}>
          <strong>{task.name}</strong>
          <span>{!only && owner(task.botId) + ' · '}{cadence(task)}</span>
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
            <button type="button" className="cete_btn" disabled={pending} onClick={() => edit(task)}>{t("Edit")}</button>
            <button className="cete_btn" disabled={pending} onClick={() => void run({ action: 'run', id: task.id })}>{t("Run now")}</button>
            <button type="button" className="cete_btn" disabled={pending} onClick={() => setRemoveTarget(task)}>{t("Remove")}</button>
          </div>
        </div>
      ))}
  </>
  const content = <>
      <p className="cete_hint">{t("Scheduled tasks run at intervals or on a cron schedule while the app is running. Missed runs are combined.")}</p>
      <button type="button" className="cete_btn cete_schedule_add" disabled={pending}
        onClick={() => edit({ name: '', botId: only ?? '', prompt: '', intervalMinutes: 60, enabled: true })}>
        <Icon name="plus" size={14} />{t("New schedule")}
      </button>
      {draft && <ScheduleForm bots={bots} skills={skills} only={only} initial={draft} pending={pending} error={displayError(error)}
        close={() => edit()} save={async task => { if (await run({ action: 'save', task })) edit() }} />}
      {!draft && error && <Notice tone="error">{displayError(error)}</Notice>}
      {!tasks.length && <p className="cete_hint">{t("No schedules yet.")}</p>}
      {list}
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
          {entry.notice || entry.detail ? <span>{entry.notice ? displayTaskMessage('', entry.notice) : displayScheduleDetail(entry.detail ?? '')}</span> : null}
          {entry.conversationRunId && bots.some(bot => bot.id === entry.botId) ? <button className="cete_btn" onClick={() => onSelect(entry.botId, entry.sessionId)}>{t("View session")}</button> : null}
        </div>
      ))}
  </>
  return only ? <div className="cete_agent_schedule">{content}</div> : content
}
