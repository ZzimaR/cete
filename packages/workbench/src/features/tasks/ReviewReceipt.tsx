import { useEffect, useRef, useState } from 'react'
import type { CollabTaskRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { t } from '../../i18n/index.ts'
import { TaskTimeline } from './TaskProgress.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { MemberChip, MentionText } from '../../components/markdown/markdown.tsx'

export function ReviewReceipt({ id, conversationId, sessionId, reviewer, reviewerId, revisions }: {
  id: string; conversationId: string; sessionId?: string; reviewer?: string; reviewerId?: string; revisions?: string
}) {
  const [open, setOpen] = useState(false)
  const [record, setRecord] = useState<{ task: CollabTaskRecord; requestText?: string }>()
  const task = record?.task
  const [failed, setFailed] = useState(false)
  const receipt = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const panel = receipt.current
    const turn = panel?.closest<HTMLElement>('.cete_turn')
    const viewport = panel?.closest<HTMLElement>('.cete_scroll')
    if (!open || !task || !panel || !turn || !viewport) return
    // Leave the surrounding message in view when it fits. A larger review
    // starts at its heading so the reader can scroll down through revisions.
    const reveal = () => {
      const available = viewport.clientHeight - 48
      if (turn.offsetHeight <= available) turn.scrollIntoView({ block: 'nearest' })
      else if (turn.getBoundingClientRect().bottom - panel.getBoundingClientRect().top <= available) {
        turn.scrollIntoView({ block: 'end' })
      } else panel.scrollIntoView({ block: 'start' })
    }
    reveal()
    let width = viewport.clientWidth
    const observer = new ResizeObserver(() => {
      if (width === viewport.clientWidth) return
      width = viewport.clientWidth
      const bounds = viewport.getBoundingClientRect()
      const pos = panel.getBoundingClientRect()
      if (pos.top >= bounds.top - 1 && pos.top <= bounds.bottom) reveal()
    })
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [open, task])
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    ceteApi.reviewTask(id, conversationId, controller.signal, sessionId).then(result => {
      if (!controller.signal.aborted) setRecord(result)
    }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [open, id, conversationId, sessionId])
  const identity = reviewerId ?? task?.acceptance?.reviewer?.id
  return <div className="cete_review_receipt" ref={receipt}>
    <div className="cete_receipt_bar">
      {reviewer && revisions && <span>
        {identity ? <MemberChip id={identity} name={reviewer.replace(/^@/, '')} /> : <MentionText text={reviewer} />}
        {' '}{revisions === '0' ? t("已复核") : t("已复核 · 修订 {count} 次", { count: revisions })}
      </span>}
      <button className="cete_text_action" type="button" aria-expanded={open}
        onClick={() => { setRecord(undefined); setFailed(false); setOpen(!open) }}>
        {open ? t("收起验收记录") : t("查看验收记录")}<Icon name="chevronDown" size={14} />
      </button>
    </div>
    {open && (task ? <>
      {task.acceptance?.requestMessageId && (record?.requestText
        ? <details className="cete_review_request">
            <summary>{t("原始委托")}</summary>
            <div>{record.requestText}</div>
          </details>
        : <div className="cete_task_note">{t("原始委托消息已不可用。")}</div>)}
      <TaskTimeline compact={!!reviewer && revisions === '0'} task={task} tasks={new Map()} />
    </> :
      <div role="status">{failed ? t("无法读取验收记录，请确认任务仍存在。") : t("加载中…")}</div>)}
  </div>
}
