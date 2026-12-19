import { MemberChip, MentionText } from './markdown.tsx'
import { stepSummary } from './TaskProgress.tsx'
import { t } from './i18n.ts'
import { useEffect, useRef, useState } from 'react'
import type { CollabTaskRecord } from '../shared/types.ts'
import { ceteApi } from './api.ts'

interface Props {
  conversationId: string
  sending: boolean
  activeCount: number
  loadMessages: (id: string) => Promise<void>
  refreshAll: () => Promise<void>
  onError: (message: string) => void
  onOpen: () => void
}

// The parent keys this component by conversation to isolate drafts and in-flight controls.
export function BackgroundTasks({ conversationId, sending, activeCount, loadMessages, refreshAll, onError, onOpen }: Props) {
  const [expanded, setExpanded] = useState(false)
  const [tasks, setTasks] = useState<CollabTaskRecord[]>([])
  const [recipient, setRecipient] = useState<CollabTaskRecord>()
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState(new Set<string>())
  const [revision, setRevision] = useState(0)
  const mounted = useRef(false)
  const previous = useRef('')
  const busy = sending || activeCount > 0
  const target = tasks.find(task => task.id === recipient?.id)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    let cancelled = false
    let timer: number | undefined
    const poll = async () => {
      try {
        const result = await ceteApi.listTasks({ conversationId, status: 'active', limit: 200 })
        if (cancelled) return
        const active = result.tasks.filter(t => t.mode === 'async')
        const signature = active.map(t => t.id + ':' + t.status).join(',')
        if (previous.current && previous.current !== signature) {
          void loadMessages(conversationId)
          // Preserve any new selection made while these requests are in flight.
          void refreshAll()
        }
        previous.current = signature
        setTasks(active)
        if (!busy && !active.length) return
      } catch {
        // Keep the last snapshot on transient failures and retry without overlapping requests.
      }
      if (!cancelled) timer = window.setTimeout(poll, 3000)
    }
    void poll()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [conversationId, busy, revision, loadMessages, refreshAll])

  async function control(task: CollabTaskRecord, action: 'toggle' | 'cancel' | 'steer') {
    if (pending.has(task.id)) return
    setPending(prev => new Set(prev).add(task.id))
    try {
      if (action === 'cancel') await ceteApi.cancelAsyncTask(task.id)
      else if (action === 'toggle') await ceteApi.setTaskPaused(task.id, task.status === 'running')
      else {
        await ceteApi.steerAsyncTask(task.id, draft.trim())
        setRecipient(prev => prev?.id === task.id ? undefined : prev)
      }
    } catch (error) {
      if (mounted.current) onError(error instanceof Error ? error.message : String(error))
    } finally {
      if (mounted.current) {
        setPending(prev => {
          const next = new Set(prev)
          next.delete(task.id)
          return next
        })
        setRevision(value => value + 1)
      }
    }
  }

  if (!tasks.length && !recipient) return null
  const running = tasks.filter(t => t.status === 'running').length
  const paused = tasks.filter(t => t.status === 'paused').length
  const waiting = tasks.length - running - paused
  const summary = [
    running && t("{count} 运行中", { count: running }),
    waiting && t("{count} 等待", { count: waiting }),
    paused && t("{count} 暂停", { count: paused }),
  ].filter(Boolean).join(' · ')
  return (
    <div className="cete_bg_tasks_bar" aria-label={t("后台协作进度")}>
      {tasks.length > 0 && <div className="cete_bg_tasks_head">
        {tasks.some(t => t.status === 'running') ? <span className="cete_spinner" /> : null}
        <button type="button" className="cete_bg_tasks_title" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {t("后台任务 {count}", { count: tasks.length })} · {summary} {expanded ? '⌃' : '⌄'}
        </button>
        <button type="button" className="cete_btn cete_btn_sm" onClick={onOpen}>{t("查看任务")}</button>
      </div>}
      {expanded && <div className="cete_bg_tasks_list">
        {tasks.map(task => {
          const disabled = pending.has(task.id)
          return (
            <span key={task.id} className="cete_bg_task_chip" data-status={task.status}
              title={task.liveProgress?.previewText || task.objective}>
              <MemberChip id={task.ownerId} name={task.ownerName} />
              <span className="cete_bg_objective" title={task.id}><MentionText text={task.objective} /></span>
              <span>{stepSummary(task)}</span>
              {task.notifyBotName ? <span className="cete_bg_task_next">→ <MemberChip id={task.notifyBotId} name={task.notifyBotName} /></span> : null}
              {task.status === 'running' || task.status === 'paused' ? (
                <button type="button" className="cete_bg_task_steer" disabled={disabled}
                  title={task.status === 'paused' ? t("从现有工作区继续执行") : t("中断当前执行，保留任务和下游依赖")}
                  onClick={() => void control(task, 'toggle')}>
                  {task.status === 'paused' ? t("恢复") : t("暂停")}
                </button>
              ) : null}
              <button type="button" className="cete_bg_task_steer" disabled={disabled || !!recipient}
                onClick={() => { setRecipient(task); setDraft(''); setExpanded(false) }}>{t("补充指令")}</button>
              <button type="button" className="cete_bg_task_cancel" disabled={disabled}
                aria-label={t("取消 {name} 的后台任务 {id}", { name: task.ownerName, id: task.id })} title={t("取消任务")}
                onClick={() => void control(task, 'cancel')}>×</button>
            </span>
          )
        })}
      </div>}
      {recipient ? (
        <GuidanceForm recipient={recipient} active={!!target} busy={pending.has(recipient.id)}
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
      <strong className="cete_steer_recipient" title={recipient.objective}>
        {t("补充给")} <MemberChip id={recipient.ownerId} name={recipient.ownerName} passive /> · <MentionText text={recipient.objective} />
      </strong>
      {!active && <span role="alert">{t("任务已不在执行列表中，请复制保留你的补充内容。")}</span>}
      <input type="text" className="cete_bg_steer_input" value={draft} autoFocus
        onKeyDown={event => { if (event.key === 'Escape' && !busy) onDismiss() }}
        aria-label={t("补充指令")} placeholder={t("输入补充指令…")}
        disabled={busy} onChange={event => setDraft(event.target.value)} />
      <button type="button" className="cete_btn cete_btn_sm" disabled={busy}
        onClick={onDismiss}>{t("取消")}</button>
      <button type="submit" className="cete_btn cete_btn_sm cete_btn_primary"
        disabled={!active || !draft.trim() || busy}>{t("提交补充")}</button>
    </form>
  )
}
