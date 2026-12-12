import { useEffect, useRef, useState } from 'react'
import type { CollabTaskRecord, PublicBotRecord } from '../shared/types.ts'
import { ceteApi } from './api.ts'
import { formatDuration, summarizeArgs } from './chatParts.tsx'
import { BotAvatar } from './avatars.tsx'
import { Icon } from './icons.tsx'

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
      setNotice('已加入本次协作，当前一轮结束后处理。')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error))
    } finally {
      setPending(false)
    }
  }

  return (
    <article className="cete_consult">
      <div className="cete_consult_head">
        {requester ? (
          <BotAvatar preset={requester.avatarPreset} seed={requester.id} color={requester.avatarColor}
            letter={requester.avatarEmoji} size={22} animate={false} />
        ) : <Icon name="mail" size={15} />}
        <strong>正在为 {task.requesterName} 工作</strong>
        <span className="cete_consult_time">{formatDuration(live.elapsedMs)}</span>
        {origin ? (
          <button type="button" title={origin.name} onClick={() => onSelect(origin.id)}>
            {origin.kind === 'room' ? '返回群聊' : '来源对话'} <Icon name="arrowRight" size={13} />
          </button>
        ) : null}
      </div>
      <div className="cete_consult_goal" data-expanded={expanded}>{task.objective}</div>
      <div className="cete_consult_actions">
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(v => !v)}>
          <Icon name={expanded ? 'chevronDown' : 'chevronRight'} size={13} />
          {expanded ? '收起过程' : '查看执行过程'}{live.stepCount ? ' · ' + live.stepCount + ' 步' : ''}
        </button>
        {!expanded ? (
          <span className="cete_consult_now">
            <span className="cete_spinner" />
            <span>{current ? current.name : live.previewText ? '正在撰写回复' : '正在处理'}</span>
          </span>
        ) : null}
        {live.canSteer && !editing ? (
          <button type="button" onClick={() => { setEditing(true); setNotice('') }}>
            <Icon name="plus" size={13} />补充要求
          </button>
        ) : null}
      </div>
      {expanded ? (
        <div className="cete_consult_detail">
          {live.stepCount > steps.length ? <small>最近 {steps.length} 步</small> : null}
          {steps.map((step, i) => (
            <div className="cete_consult_step" key={i} data-status={step.status}>
              <span role="img" aria-label={{ running: '进行中', done: '已完成', error: '失败' }[step.status]}>
                {step.status === 'running' ? <span className="cete_spinner" /> :
                  <Icon name={step.status === 'done' ? 'check' : 'x'} size={13} />}
              </span>
              <span>
                {summarizeArgs(step.argsPreview ?? '') || step.name}
                {step.argsPreview ? <code>{step.name}</code> : null}
              </span>
            </div>
          ))}
          {live.previewText ? (
            <div className="cete_consult_preview"><span>回复预览</span>{live.previewText}</div>
          ) : null}
          {!steps.length && !live.previewText ? '等待工具调用或回复内容…' : null}
        </div>
      ) : null}
      {editing ? (
        <form ref={formRef} onSubmit={e => { e.preventDefault(); void submit() }}>
          <textarea autoFocus rows={1} value={draft} disabled={pending} onChange={e => setDraft(e.target.value)}
            aria-label="补充要求" placeholder="补充这项任务的要求…" />
          <div className="cete_consult_footer">
            <span>当前一轮结束后处理</span>
            <button type="button" disabled={pending} onClick={() => { setEditing(false); setNotice('') }}>取消</button>
            <button
              type="submit"
              className="cete_send"
              title="提交补充"
              aria-label="提交补充"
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
