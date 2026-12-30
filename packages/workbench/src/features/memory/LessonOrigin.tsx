import { useEffect, useState } from 'react'
import { ceteApi } from '../../api/index.ts'
import { TaskTimeline } from '../tasks/TaskProgress.tsx'
import type { CollabTaskRecord, LessonKind, MemoryRecord, PublicBotRecord } from '@cete/contracts/types.ts'
import { displayBotName, t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { avatarFor } from '../../components/avatars/avatars.tsx'

export function lessonLabel(kind: LessonKind) {
  return kind === 'rework' ? t("Accepted revision") : kind === 'review' ? t("Returned in review") : t("User correction")
}

export function MemoryEntity({ bot, onOpen }: { bot: PublicBotRecord; onOpen?: (bot: PublicBotRecord) => void }) {
  const name = displayBotName(bot.id, bot.name)
  const content = <>{avatarFor(bot, 18)}<span>{name}</span></>
  return onOpen ? <button type="button" className="cete_memory_scope_chip" data-tone={bot.kind}
    title={t("Open memory settings for {name}", { name })} onClick={() => onOpen(bot)}>{content}</button>
    : <span className="cete_memory_scope_chip" data-tone={bot.kind}>{content}</span>
}

export function LessonOrigin({ item, bots, onOpen }: {
  item: MemoryRecord
  bots: PublicBotRecord[]
  onOpen?: (bot: PublicBotRecord) => void
}) {
  if (!item.lessonKind) return null
  const channel = bots.find(b => b.kind === 'room' && b.id === item.sourceConversationId)
  const target = bots.find(b => b.id === item.scopeId)
  const person = (bot: PublicBotRecord) => <MemoryEntity bot={bot} onOpen={onOpen} />
  return <>
    <span className="cete_lesson_source" data-kind={item.lessonKind}>
      <Icon name={item.lessonKind === 'review' ? 'history' : item.lessonKind === 'rework' ? 'check' : 'edit'} size={13} />
      {lessonLabel(item.lessonKind)}
    </span>
    {channel && person(channel)}
    {item.scope === 'bot' && target && person(target)}
    <span className="cete_lesson_bound">{item.dmOnly ? t("DMs only") : item.scope === 'room' ? t("Shared in this room")
      : channel?.useRoleMemory === false || !target || !channel?.memberIds.includes(target.id)
        ? t("Disabled in this room") : t("Only this member in this room")}</span>
  </>
}

export function LessonHistory({ item }: { item: MemoryRecord }) {
  return <ReviewHistory taskId={item.lessonTaskId} conversationId={item.sourceConversationId} ownerId={item.scopeId} />
}

export function ReviewHistory({ taskId, conversationId, ownerId }: {
  taskId?: string; conversationId?: string; ownerId?: string
}) {
  const [task, setTask] = useState<CollabTaskRecord | null>()
  useEffect(() => {
    if (!taskId || !conversationId || !ownerId) return
    let current = true
    setTask(undefined)
    void ceteApi.listTasks({ taskId, conversationId, ownerId, status: 'all', limit: 1 }).then(({ tasks }) => {
      if (current) setTask(tasks.find(t => t.id === taskId && t.ownerId === ownerId && t.conversationId === conversationId) ?? null)
    }).catch(() => { if (current) setTask(null) })
    return () => { current = false }
  }, [taskId, conversationId, ownerId])
  return task ? <TaskTimeline task={task} tasks={new Map()} />
    : <div role="status" className="cete_hint">{task === null ? t("The original task is unavailable. You can still manage the lesson.") : t("Loading…")}</div>
}
