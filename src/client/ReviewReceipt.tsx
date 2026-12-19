import { useEffect, useState } from 'react'
import type { CollabTaskRecord } from '../shared/types.ts'
import { ceteApi } from './api.ts'
import { t } from './i18n.ts'
import { TaskTimeline } from './TaskProgress.tsx'

export function ReviewReceipt({ id, conversationId }: { id: string; conversationId: string }) {
  const [open, setOpen] = useState(false)
  const [task, setTask] = useState<CollabTaskRecord>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    ceteApi.reviewTask(id, conversationId, controller.signal).then(({ task }) => {
      if (!controller.signal.aborted) setTask(task)
    }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [open, id, conversationId])
  return <div className="cete_review_receipt">
    <button className="cete_text_action" type="button" aria-expanded={open}
      onClick={() => { setTask(undefined); setFailed(false); setOpen(!open) }}>
      {open ? t("收起验收记录") : t("查看验收记录")}
    </button>
    {open && (task ? <TaskTimeline task={task} tasks={new Map()} /> :
      <div role="status">{failed ? t("无法读取验收记录，请确认任务仍存在。") : t("加载中…")}</div>)}
  </div>
}
