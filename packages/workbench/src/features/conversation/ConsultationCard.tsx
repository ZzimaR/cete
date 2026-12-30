import { displayBotName, displayRosterName, t } from '../../i18n/index.ts'
import { stepActionLabel } from './toolActivity.ts'
import { useEffect, useRef, useState } from 'react'
import type { CollabTaskRecord, PublicBotRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { formatDuration } from './chatParts.tsx'
import { BotInlineChip, MemberLabel } from '../../components/markdown/markdown.tsx'
import { Icon } from '../../components/ui/icons.tsx'

export function useConsultations(ownerId: string | undefined, receiving: boolean) {
  const [tasks, setTasks] = useState<CollabTaskRecord[]>([])
  useEffect(() => {
    if (!ownerId) {
      setTasks([])
      return
    }
    let cancelled = false
    let timer: number | undefined
    let retry = receiving
    const poll = async () => {
      try {
        const result = await ceteApi.listTasks({ ownerId, status: 'running' })
        if (cancelled) return
        // Only local, live consultations can accept updates. Ignore stale rows after host exits.
        const active = result.tasks.filter(t => t.mode === 'sync' && t.liveProgress)
        setTasks(active)
        retry = receiving || active.length > 0
      } catch {
        // Keep the last snapshot while the stream reconnects.
      }
      if (!cancelled && retry) timer = window.setTimeout(poll, 1200)
    }
    void poll()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [ownerId, receiving])
  return tasks.filter(task => task.ownerId === ownerId)
}

export function ConsultationCard({ task, origin, requester, onSelect }: {
  task: CollabTaskRecord
  requester?: PublicBotRecord
  origin?: PublicBotRecord
  onSelect: (id: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (editing) formRef.current?.scrollIntoView({ block: 'nearest' })
  }, [editing, expanded])
  const live = task.liveProgress!
  const steps = live.recentSteps ?? []
  const current = steps.findLast(step => step.status === 'running')
  async function submit() {
    if (!draft.trim() || pending) return
    setPending(true)
    try {
      await ceteApi.steerConsultation(task.id, draft.trim())
      setDraft('')
      setEditing(false)
      setNotice(t("Added to this collaboration. It will run after the current turn."))
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error))
    } finally {
      setPending(false)
    }
  }

  return (
    <article className="cete_consult">
      <div className="cete_consult_head">
        <strong><MemberLabel template={t("Working for {name}")}>
          {requester ? <BotInlineChip bot={requester} compact onSelect={onSelect} /> : displayBotName(task.requesterId, task.requesterName)}
        </MemberLabel></strong>
        <span className="cete_consult_time">{formatDuration(live.elapsedMs)}</span>
        {origin ? (
          <button type="button" title={displayRosterName(origin)} onClick={() => onSelect(origin.id)}>
            {origin.kind === 'room' ? t("Back to room") : t("Source session")} <Icon name="arrowRight" size={13} />
          </button>
        ) : null}
      </div>
      <div className="cete_consult_goal" data-expanded={expanded}>{task.objective}</div>
      <div className="cete_consult_actions">
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(v => !v)}>
          <Icon name={expanded ? 'chevronDown' : 'chevronRight'} size={13} />
          {expanded ? t("Hide steps") : t("View steps")}{live.stepCount ? ' · ' + t("Tool steps: {count}", { count: live.stepCount }) : ''}
        </button>
        {!expanded ? (
          <span className="cete_consult_now">
            <span className="cete_spinner" />
            <span>{current ? stepActionLabel(current.name, true) : live.previewText ? t("Writing a reply") : t("status::Working")}</span>
          </span>
        ) : null}
        {live.canSteer && !editing ? (
          <button type="button" onClick={() => { setEditing(true); setNotice('') }}>
            <Icon name="plus" size={13} />{t("Add requirements")}
          </button>
        ) : null}
      </div>
      {expanded ? (
        <div className="cete_consult_detail">
          {live.stepCount > steps.length ? <small>{t("Latest steps: {count}", { count: steps.length })}</small> : null}
          {steps.map((step, i) => (
            <div className="cete_consult_step" key={i} data-status={step.status}>
              <span role="img" aria-label={{ running: t("In progress"), done: t("Completed"), error: t("Failed") }[step.status]}>
                {step.status === 'running' ? <span className="cete_spinner" /> :
                  <Icon name={step.status === 'done' ? 'check' : 'x'} size={13} />}
              </span>
              <span>{stepActionLabel(step.name, step.status === 'running')}</span>
            </div>
          ))}
          {live.previewText ? (
            <div className="cete_consult_preview"><span>{t("Reply preview")}</span>{live.previewText}</div>
          ) : null}
          {!steps.length && !live.previewText ? t("Waiting for a tool call or a reply…") : null}
        </div>
      ) : null}
      {editing ? (
        <form ref={formRef} onSubmit={e => { e.preventDefault(); void submit() }}>
          <textarea autoFocus rows={1} value={draft} disabled={pending} onChange={e => setDraft(e.target.value)}
            aria-label={t("Add requirements")} placeholder={t("Add requirements for this task…")} />
          <div className="cete_consult_footer">
            <span>{t("After the current turn")}</span>
            <button type="button" disabled={pending} onClick={() => { setEditing(false); setNotice('') }}>{t("Cancel")}</button>
            <button
              type="submit"
              className="cete_send"
              title={t("Send update")}
              aria-label={t("Send update")}
              aria-busy={pending}
              disabled={pending || !draft.trim() || !live.canSteer}
            >
              {pending ? <span className="cete_spinner" /> : <Icon name="arrowUp" size={16} strokeWidth={2.2} />}
            </button>
          </div>
        </form>
      ) : null}
      {notice ? <div role="status">{notice}</div> : null}
    </article>
  )
}
