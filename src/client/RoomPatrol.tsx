import { useEffect, useState } from 'react'
import type { PatrolIssue, PublicBotRecord } from '../shared/types.ts'
import { ceteApi } from './api.ts'
import { Icon } from './icons.tsx'
import { t } from './i18n.ts'
import { BotInlineChip } from './markdown.tsx'

function message(item: PatrolIssue) {
  switch (item.reason) {
    case 'answer': return t("等你答复")
    case 'review': return t("待验收 {count} 分钟", { count: item.minutes })
    case 'plan': return t("等待方案 {count} 分钟", { count: item.minutes })
    case 'rework': return t("已返工 {count} 次", { count: item.reworks })
    case 'missing': return t("成员已离群")
    case 'review_interrupted': return t("验收中断，已保留原稿")
    case 'verification': return t("验收未通过，已暂停")
    case 'interrupted': return t("执行中断，已暂停")
    case 'file_conflict': return t("文件冲突，已暂停")
  }
}

export function RoomPatrol({ botById, onOpen, onSelect }: {
  botById: ReadonlyMap<string, PublicBotRecord>
  onOpen: (id: string) => void
  onSelect: (issue: PatrolIssue) => void
}) {
  const [list, setList] = useState<PatrolIssue[]>([])
  const [stale, setStale] = useState(false)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    let timer: number
    let loading = false
    async function poll() {
      if (document.hidden || loading) return
      loading = true
      clearTimeout(timer)
      try {
        const { issues } = await ceteApi.patrol(controller.signal)
        if (!controller.signal.aborted) {
          setList(issues ?? [])
          setStale(false)
        }
      } catch {
        if (!controller.signal.aborted) setStale(true)
      } finally {
        loading = false
        if (!controller.signal.aborted) timer = window.setTimeout(poll, open ? 10000 : 30000)
      }
    }
    void poll()
    document.addEventListener('visibilitychange', poll)
    return () => {
      controller.abort()
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', poll)
    }
  }, [botById, open])
  const issues = list.filter(issue => botById.get(issue.conversationId)?.kind === 'room')
  if (!issues.length && !stale) return null
  return <section className="cete_patrol">
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
      <Icon name="sparkle" size={15} />{t("管家巡群")}
      <span role="status">{stale ? t("同步失败") : t("{count} 项待关注", { count: issues.length })}</span>
      <Icon name={open ? 'chevronDown' : 'chevronRight'} size={13} />
    </button>
    {open && <div>{issues.map(item => {
      const room = botById.get(item.conversationId)!
      const owner = botById.get(item.ownerId)
      return <div key={item.taskId} className="cete_patrol_item">
        <div className="cete_patrol_team">
          <BotInlineChip bot={room} compact onSelect={onOpen} />
          {owner?.kind === 'bot' ? <BotInlineChip bot={owner} compact onSelect={onOpen} />
            : <span title={item.ownerName}>{item.ownerName}</span>}
        </div>
        <button type="button" data-reason={item.reason} onClick={() => onSelect(item)}>
          <strong title={item.objective}>{item.objective}</strong>
          <span className="cete_patrol_reason">
            <em>{message(item)}</em>
            {item.blocked > 0 && <span>{t("影响 {count} 项后续任务", { count: item.blocked })}</span>}
          </span>
        </button>
      </div>
    })}</div>}
  </section>
}
