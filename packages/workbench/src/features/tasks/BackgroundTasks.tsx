import { Icon } from '../../components/ui/icons.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { MemberChip, MentionText } from '../../components/markdown/markdown.tsx'
import { checkingRunner, resumeLabel, taskGroup, stepSummary } from './TaskProgress.tsx'
import { displayTaskObjective, t } from '../../i18n/index.ts'
import { useEffect, useRef, useState } from 'react'
import type { CollabTaskRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { TaskQuestion } from './TaskQuestion.tsx'
import { focusTask, isActiveTask, recentTasks } from './useTaskCenter.ts'
import type { SessionAction } from '../attention/sessionActivity.ts'

// The task bar and room drawer share one snapshot and one poll per conversation.
export function useConversationTasks(
  id: string, drawer: boolean, sending: boolean, lastMessage: string | undefined,
  loadMessages: (id: string) => Promise<void>, refreshAll: () => Promise<void>, refreshMemories: (id: string) => void,
  activity: ReadonlyMap<string, SessionAction>, sessionId?: string,
) {
  const scope = sessionId ?? id
  const [page, setPage] = useState<{ id: string; tasks: CollabTaskRecord[]; truncated: boolean }>()
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(new Set<string>())
  const [drafts, setDrafts] = useState(new Map<string, string>())
  const previous = useRef({ id: '', signature: '' })
  const refresh = () => setRevision(value => value + 1)

  useEffect(() => {
    if (!id) return
    let stopped = false
    let timer: number | undefined
    async function poll() {
      if (document.hidden) return
      try {
        const result = drawer ? await recentTasks(id, sessionId)
          : await ceteApi.listTasks({ conversationId: id, sessionId, status: 'active', limit: 200 })
        if (stopped) return
        const tasks = result.tasks.filter(task => task.mode === 'async' && task.conversationId === id && task.sessionId === sessionId)
        const active = tasks.filter(isActiveTask)
        setDrafts(current => {
          if (!current.size) return current
          const next = new Map([...current].filter(([key]) => active.some(task => task.question?.id === key)))
          return next.size === current.size ? current : next
        })
        const signature = active.map(task => [task.id, task.status, task.question?.id].join(':')).sort().join(',')
        if (previous.current.id === scope && previous.current.signature && previous.current.signature !== signature) {
          void loadMessages(id)
          void refreshAll()
          refreshMemories(id)
        }
        previous.current = { id: scope, signature }
        setPage({ id: scope, tasks, truncated: result.activeCount > result.tasks.filter(isActiveTask).length })
        setError('')
        if (!sending && !active.some(task => task.question || taskGroup(task) === 'active')) return
      } catch {
        if (stopped) return
        setError(t("Could not sync room tasks"))
      }
      timer = window.setTimeout(poll, 3000)
    }
    const resume = () => { if (!document.hidden) refresh() }
    document.addEventListener('visibilitychange', resume)
    void poll()
    return () => {
      stopped = true
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [id, scope, sessionId, drawer, sending, lastMessage, revision, loadMessages, refreshAll, refreshMemories])

  async function change(task: CollabTaskRecord, action: 'toggle' | 'cancel' | 'steer', draft = '') {
    if (pending.has(task.id)) return
    setPending(prev => new Set(prev).add(task.id))
    try {
      if (action === 'cancel') await ceteApi.cancelAsyncTask(task.id, task.sessionId)
      else if (action === 'toggle') await ceteApi.setTaskPaused(task.id, task.status !== 'paused', task.reviewPhase === 'review' ? task.reviewQueuedAtMs : undefined, task.sessionId)
      else await ceteApi.steerAsyncTask(task.id, draft.trim(), task.sessionId)
      refresh()
      return true
    } finally {
      setPending(prev => {
        const next = new Set(prev)
        next.delete(task.id)
        return next
      })
    }
  }

  const reply = (key: string) => ({
    value: drafts.get(key) ?? '',
    set: (value: string) => setDrafts(prev => new Map(prev).set(key, value)),
  })
  return { sessionId, activity, page: page?.id === scope ? page : undefined, refresh, error, pending, change, reply }
}

export type ConversationTasks = ReturnType<typeof useConversationTasks>

export function BackgroundTasks({ state, studioId, onError, onOpen, onTrack, tracking }: {
  state: ConversationTasks
  studioId?: string
  onError: (message: string) => void
  onOpen: () => void
  onTrack?: (taskId: string) => void
  tracking?: boolean
}) {
  const { page, pending, change } = state
  // The studio controls the whole workflow. Keep unrelated tasks and requests for input here.
  const tasks = page?.tasks.filter(task => isActiveTask(task) && (!studioId || task.chainId !== studioId || task.question)) ?? []
  const [expanded, setExpanded] = useState(false)
  const [recipient, setRecipient] = useState<CollabTaskRecord>()
  const [draft, setDraft] = useState('')
  const target = tasks.find(task => task.id === recipient?.id && !task.question)
  const questions = tasks.filter(task => task.question)

  async function control(task: CollabTaskRecord, action: 'toggle' | 'cancel' | 'steer') {
    try {
      if (await change(task, action, draft) && action === 'steer') setRecipient(undefined)
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error))
    }
  }

  if (!tasks.length && !recipient) return null
  const checking = tasks.filter(checkingRunner).length
  const running = tasks.filter(t => t.status === 'running').length - checking
  const paused = tasks.filter(t => t.status === 'paused').length
  const waiting = tasks.length - running - paused - checking
  const focus = focusTask(tasks)
  const track = focus && onTrack && !tracking ? () => onTrack(focus.id) : undefined
  const summary = [
    checking && t("Checking task status…"),
    running && t("{count} running", { count: running }),
    waiting && t("{count} waiting", { count: waiting }),
    questions.length && t("{count} awaiting answers", { count: questions.length }),
    paused > questions.length && t("{count} paused", { count: paused - questions.length }),
  ].filter(Boolean).join(' · ')
  return (
    <div className="cete_bg_tasks_bar" aria-label={t("Background progress")}>
      {tasks.length > 0 && <div className="cete_bg_tasks_head">
        <button type="button" className="cete_bg_tasks_title" aria-expanded={expanded} title={summary} onClick={() => setExpanded(!expanded)}>
          {questions.length ? <Icon name="ask" size={14} /> : running ? <span className="cete_spinner" /> : <Icon name="clock" size={14} />}
          <span>{summary}</span><Icon name={expanded ? 'chevronDown' : 'chevronUp'} size={13} />
        </button>
        {track ? <>
          <button type="button" className="cete_text_action" onClick={track}>
            <Icon name="gitBranch" size={14} />{t("View workflow")}
          </button>
          <button type="button" className="cete_icon_btn" title={t("View task")} aria-label={t("View task")} onClick={onOpen}>
            <Icon name="plan" size={15} />
          </button>
        </> : <button type="button" className="cete_text_action" onClick={onOpen}>
          <Icon name="plan" size={14} />{t("View task")}
        </button>}
      </div>}
      {!!questions.length && <div className="cete_questions">
        {questions.map(task => <TaskQuestion key={task.question!.id} task={task} refresh={state.refresh} reply={state.reply(task.question!.id)} />)}
      </div>}
      {expanded && <div className="cete_bg_tasks_list">
        {page?.truncated && <span className="cete_hint">{t("Only part of the list is shown. Running tasks come first.")}</span>}
        {tasks.map(task => {
          const disabled = pending.has(task.id)
          const obj = displayTaskObjective(task.objective)
          return (
            <span key={task.id} className="cete_bg_task_chip" data-status={task.status}
              title={task.liveProgress?.previewText || obj}>
              <MemberChip id={task.ownerId} name={task.ownerName} />
              <span className="cete_bg_objective" title={task.id}><MentionText text={obj} /></span>
              <span>{stepSummary(task)}</span>
              {task.notifyBotName ? <span className="cete_bg_task_next">→ <MemberChip id={task.notifyBotId} name={task.notifyBotName} /></span> : null}
              {!task.question && (task.status === 'running' || task.status === 'paused' || task.reviewPhase) ? (
                <button type="button" className="cete_btn cete_btn_sm" disabled={disabled}
                  title={task.status === 'paused' ? t("Continue in the existing workspace") : t("Stop this run, and keep the task and downstream dependencies")}
                  onClick={() => void control(task, 'toggle')}>
                  {task.status === 'paused' ? resumeLabel(task) : t("Pause")}
                </button>
              ) : null}
              {!task.question && <button type="button" className="cete_btn cete_btn_sm" disabled={disabled || !!recipient}
                onClick={() => { setRecipient(task); setDraft(''); setExpanded(false) }}>{t("Add guidance")}</button>}
              <button type="button" className="cete_icon_btn" disabled={disabled}
                aria-label={t("Cancel task {id} for {name}", { name: task.ownerName, id: task.id })} title={t("Cancel task")}
                onClick={() => void control(task, 'cancel')}><Icon name="close" size={14} /></button>
            </span>
          )
        })}
      </div>}
      {recipient ? (
        <GuidanceForm recipient={target ?? recipient} active={!!target} busy={pending.has(recipient.id)}
          draft={draft} setDraft={setDraft} onDismiss={() => setRecipient(undefined)}
          onSubmit={() => { if (target) void control(target, 'steer') }} />
      ) : null}
    </div>
  )
}

export function GuidanceForm({ recipient, active, busy, draft, setDraft, onDismiss, onSubmit }: {
  recipient: CollabTaskRecord
  active: boolean
  busy: boolean
  draft: string
  setDraft: (value: string) => void
  onDismiss: () => void
  onSubmit: () => void
}) {
  return (
    <form className="cete_bg_steer_form" onSubmit={event => {
      event.preventDefault()
      if (active && !busy && draft.trim()) onSubmit()
    }}>
      <strong className="cete_steer_recipient" title={displayTaskObjective(recipient.objective)}>
        {t("Send guidance to")} <MemberChip id={recipient.ownerId} name={recipient.ownerName} /> · <MentionText text={displayTaskObjective(recipient.objective)} />
      </strong>
      {active && recipient.reviewPhase === 'review' && <small>{t("New instructions withdraw this draft and send the task back to the assignee.")}</small>}
      {!active && <Notice tone="error">{t("This task is no longer active. Copy your draft to keep it.")}</Notice>}
      <input type="text" className="cete_bg_steer_input" value={draft} autoFocus
        onKeyDown={event => { if (event.key === 'Escape' && !busy) onDismiss() }}
        aria-label={t("Add guidance")} placeholder={t("Add instructions for this task…")}
        disabled={busy} onChange={event => setDraft(event.target.value)} />
      <button type="button" className="cete_btn cete_btn_sm" disabled={busy}
        onClick={onDismiss}>{t("Cancel")}</button>
      <button type="submit" className="cete_btn cete_btn_sm cete_btn_primary"
        disabled={!active || !draft.trim() || busy}>{t("Send update")}</button>
    </form>
  )
}
