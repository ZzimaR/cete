import { useEffect, useState } from 'react'
import { ceteApi } from '../api.ts'
import { TaskTimeline } from '../TaskProgress.tsx'
import type { CollabTaskRecord, LessonKind, MemoryRecord, PublicBotRecord } from '../../shared/types.ts'
import { displayBotName, t } from '../i18n.ts'
import { Icon } from '../icons.tsx'
import { avatarFor } from '../workbench/display.tsx'

export function lessonLabel(kind: LessonKind) {
  return kind === 'rework' ? t("返工通过") : kind === 'review' ? t("验收退回") : t("用户纠正")
}

export function LessonOrigin({ item, bots, onOpen }: {
  item: MemoryRecord
  bots: PublicBotRecord[]
  onOpen?: (bot: PublicBotRecord) => void
}) {
  if (!item.lessonKind) return null
  const channel = bots.find(b => b.kind === 'room' && b.id === item.sourceConversationId)
  const target = bots.find(b => b.id === item.scopeId)
  const person = (bot: PublicBotRecord) => {
    const name = displayBotName(bot.id, bot.name)
    const content = <>{avatarFor(bot, 18)}<span>{name}</span></>
    return onOpen ? <button type="button" className="cete_memory_scope_chip" data-tone={bot.kind}
      title={t("打开{name}的记忆设置", { name })} onClick={() => onOpen(bot)}>{content}</button>
      : <span className="cete_memory_scope_chip" data-tone={bot.kind}>{content}</span>
  }
  return <>
    <span className="cete_lesson_source" data-kind={item.lessonKind}>
      <Icon name={item.lessonKind === 'review' ? 'history' : item.lessonKind === 'rework' ? 'check' : 'edit'} size={13} />
      {lessonLabel(item.lessonKind)}
    </span>
    {channel && person(channel)}
    {item.scope === 'bot' && target && person(target)}
    <span className="cete_lesson_bound">{item.dmOnly ? t("仅单聊") : item.scope === 'room' ? t("本群共享")
      : channel?.useRoleMemory === false || !target || !channel?.memberIds.includes(target.id)
        ? t("本群已停用") : t("仅该成员在本群使用")}</span>
  </>
}

export function LessonHistory({ item }: { item: MemoryRecord }) {
  const [open, setOpen] = useState(false)
  const [task, setTask] = useState<CollabTaskRecord | null>()
  const { lessonTaskId: taskId, sourceConversationId: conversationId, scopeId: ownerId } = item
  useEffect(() => {
    if (!open || !taskId || !conversationId || !ownerId) return
    let current = true
    setTask(undefined)
    void ceteApi.listTasks({ taskId, conversationId, ownerId, status: 'all', limit: 1 }).then(({ tasks }) => {
      if (current) setTask(tasks.find(t => t.id === taskId && t.ownerId === ownerId && t.conversationId === conversationId) ?? null)
    }).catch(() => { if (current) setTask(null) })
    return () => { current = false }
  }, [open, taskId, conversationId, ownerId])
  return <>
    <div className="cete_lesson_footer">
      <span className="cete_hint">{item.lastUsedAtMs ? t("最近引用于 {date}", { date: new Date(item.lastUsedAtMs).toLocaleString() })
        : t("记录于 {date}", { date: new Date(item.createdAtMs).toLocaleString() })}</span>
      {taskId && conversationId && ownerId && <button type="button" className="cete_text_action"
        title={taskId} aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? t("收起来源") : t("查看来源")}<Icon name="chevronDown" size={14} />
      </button>}
    </div>
    {open && (task ? <TaskTimeline task={task} tasks={new Map()} />
      : <div role="status" className="cete_hint">{task === null ? t("无法读取原任务，经验仍可管理。") : t("加载中…")}</div>)}
  </>
}
