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
      setNotice(t("已加入本次协作，当前一轮结束后处理。"))
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error))
    } finally {
      setPending(false)
    }
  }

  return (
    <article className="cete_consult">
      <div className="cete_consult_head">
        <strong><MemberLabel template={t("正在为 {name} 工作")}>
          {requester ? <BotInlineChip bot={requester} compact onSelect={onSelect} /> : displayBotName(task.requesterId, task.requesterName)}
        </MemberLabel></strong>
        <span className="cete_consult_time">{formatDuration(live.elapsedMs)}</span>
        {origin ? (
          <button type="button" title={displayRosterName(origin)} onClick={() => onSelect(origin.id)}>
            {origin.kind === 'room' ? t("返回群聊") : t("来源对话")} <Icon name="arrowRight" size={13} />
          </button>
        ) : null}
      </div>
      <div className="cete_consult_goal" data-expanded={expanded}>{task.objective}</div>
      <div className="cete_consult_actions">
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(v => !v)}>
          <Icon name={expanded ? 'chevronDown' : 'chevronRight'} size={13} />
          {expanded ? t("收起过程") : t("查看执行过程")}{live.stepCount ? ' · ' + t("{count} 步工具", { count: live.stepCount }) : ''}
        </button>
        {!expanded ? (
          <span className="cete_consult_now">
            <span className="cete_spinner" />
            <span>{current ? stepActionLabel(current.name, true) : live.previewText ? t("正在撰写回复") : t("正在处理")}</span>
          </span>
        ) : null}
        {live.canSteer && !editing ? (
          <button type="button" onClick={() => { setEditing(true); setNotice('') }}>
            <Icon name="plus" size={13} />{t("补充要求")}
          </button>
        ) : null}
      </div>
      {expanded ? (
        <div className="cete_consult_detail">
          {live.stepCount > steps.length ? <small>{t("最近 {count} 步", { count: steps.length })}</small> : null}
          {steps.map((step, i) => (
            <div className="cete_consult_step" key={i} data-status={step.status}>
              <span role="img" aria-label={{ running: t("进行中"), done: t("已完成"), error: t("失败") }[step.status]}>
                {step.status === 'running' ? <span className="cete_spinner" /> :
                  <Icon name={step.status === 'done' ? 'check' : 'x'} size={13} />}
              </span>
              <span>{stepActionLabel(step.name, step.status === 'running')}</span>
            </div>
          ))}
          {live.previewText ? (
            <div className="cete_consult_preview"><span>{t("回复预览")}</span>{live.previewText}</div>
          ) : null}
          {!steps.length && !live.previewText ? t("等待工具调用或回复内容…") : null}
        </div>
      ) : null}
      {editing ? (
        <form ref={formRef} onSubmit={e => { e.preventDefault(); void submit() }}>
          <textarea autoFocus rows={1} value={draft} disabled={pending} onChange={e => setDraft(e.target.value)}
            aria-label={t("补充要求")} placeholder={t("补充这项任务的要求…")} />
          <div className="cete_consult_footer">
            <span>{t("当前一轮结束后处理")}</span>
            <button type="button" disabled={pending} onClick={() => { setEditing(false); setNotice('') }}>{t("取消")}</button>
            <button
              type="submit"
              className="cete_send"
              title={t("提交补充")}
              aria-label={t("提交补充")}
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
