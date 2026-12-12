import { displayBotName, getLocale, localize, t } from './i18n.ts'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import type { CollabTaskRecord, InboxItemRecord, PublicBotRecord } from '../shared/types.ts'
import { ceteApi } from './api.ts'
import { Icon } from './icons.tsx'
import { BotInlineChip, SafeMarkdown } from './markdown.tsx'

function formatTimeAgo(ms: number): string {
  const diff = Math.max(0, Date.now() - ms)
  if (diff < 60_000) return t("刚刚")
  if (diff < 3_600_000) return t("{count} 分钟前", { count: Math.floor(diff / 60_000) })
  if (diff < 86_400_000) return t("{count} 小时前", { count: Math.floor(diff / 3_600_000) })
  return new Date(ms).toLocaleDateString(getLocale() === 'en' ? 'en-GB' : 'zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function inboxTitle(item: InboxItemRecord): string {
  const name = item.fromBotName ?? ''
  if (item.kind === 'task_completed') return t("{name} 完成了后台任务", { name })
  if (item.kind === 'task_failed' && item.title.includes('超时')) return t("{name} 的后台任务无进展超时", { name })
  if (item.kind === 'task_failed') return t("{name} 的后台任务执行失败", { name })
  return item.title
}

const STATUS_LABELS: Record<CollabTaskRecord['status'], string> = localize({
  pending: '等待空闲',
  running: '后台执行中',
  waiting: '等待前置依赖',
  paused: '已暂停',
  completed: '已完成',
  failed: '失败',
  cancelled: '已取消',
})

const TERMINATION_LABELS: Record<NonNullable<CollabTaskRecord['terminationReason']>, string> = localize({
  completed: '已完成',
  timeout: '无进展超时',
  user_cancelled: '人工取消',
  error: '执行报错',
})

export function TasksInboxPanel({
  bots,
  onSelectBot,
  onClose,
  onUnreadChange,
}: {
  bots: readonly PublicBotRecord[]
  onSelectBot: (id: string) => void
  onClose: () => void
  onUnreadChange?: (unread: number, activeTasks: number) => void
}) {
  const [tab, setTab] = useState<'inbox' | 'tasks'>('inbox')
  const [inbox, setInbox] = useState<InboxItemRecord[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [tasks, setTasks] = useState<CollabTaskRecord[]>([])
  const [activeCount, setActiveCount] = useState(0)
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'completed'>('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null)

  const selectableBots = useMemo(() => bots.filter(b => b.kind === 'bot'), [bots])
  const botById = useMemo(() => new Map(bots.map(b => [b.id, b])), [bots])
  const [newOwnerId, setNewOwnerId] = useState<string>(() => selectableBots[0]?.id ?? '')
  const [newObjective, setNewObjective] = useState('')
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    if (!newOwnerId && selectableBots[0]) setNewOwnerId(selectableBots[0].id)
  }, [newOwnerId, selectableBots])

  const loadAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const [inbRes, taskRes] = await Promise.all([
        ceteApi.listInbox({ limit: 80 }),
        ceteApi.listTasks({ status: statusFilter, limit: 80 }),
      ])
      setInbox(inbRes.items)
      setUnreadCount(inbRes.unreadCount)
      setTasks(taskRes.tasks)
      setActiveCount(taskRes.activeCount)
      onUnreadChange?.(inbRes.unreadCount, taskRes.activeCount)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (!silent) setLoading(false)
    }
  }, [statusFilter, onUnreadChange])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  // Auto-poll gently while background tasks are active
  useEffect(() => {
    if (activeCount <= 0) return
    const timer = setInterval(() => {
      void loadAll(true)
    }, 3000)
    return () => clearInterval(timer)
  }, [activeCount, loadAll])

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newOwnerId || !newObjective.trim() || creating) return
    setCreating(true)
    try {
      await ceteApi.createAsyncTask({
        ownerIdOrName: newOwnerId,
        objective: newObjective.trim(),
        conversationId: newOwnerId,
        postResultToConversation: true,
      })
      setNewObjective('')
      setTab('tasks')
      await loadAll(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setCreating(false)
    }
  }

  return (
    <section className="cete_tasks_panel" aria-label={t("任务与收件箱")}>
      <div className="cete_tasks_head">
        <div className="cete_segment" role="tablist">
          <button
            type="button"
            role="tab"
            className="cete_segment_opt"
            data-active={tab === 'inbox'}
            onClick={() => setTab('inbox')}
          >
            <Icon name="mail" size={13} />
            <span>{t("收件箱")}</span>
            {unreadCount > 0 ? <span className="cete_tasks_badge">{unreadCount}</span> : null}
          </button>
          <button
            type="button"
            role="tab"
            className="cete_segment_opt"
            data-active={tab === 'tasks'}
            onClick={() => setTab('tasks')}
          >
            <Icon name="clock" size={13} />
            <span>{t("任务中心")}</span>
            {activeCount > 0 ? <span className="cete_tasks_badge cete_tasks_badge_run">{activeCount}</span> : null}
          </button>
        </div>
        <div className="cete_tasks_head_actions">
          {tab === 'inbox' && unreadCount > 0 ? (
            <button
              type="button"
              className="cete_btn cete_btn_sm"
              onClick={() => void ceteApi.markAllInboxRead().then(() => loadAll(true))}
            >
              {t("全部已读")}
            </button>
          ) : null}
          <button type="button" className="cete_icon_btn cete_icon_btn_sm" onClick={() => void loadAll()} title={t("刷新")} aria-label={t("刷新")}>
            <Icon name="refresh" size={14} />
          </button>
          <button type="button" className="cete_icon_btn cete_icon_btn_sm" onClick={onClose} title={t("返回对话")} aria-label={t("返回对话")}>
            <Icon name="x" size={14} />
          </button>
        </div>
      </div>

      {error ? <div className="cete_tasks_err">{error}</div> : null}

      {tab === 'inbox' ? (
        <div className="cete_tasks_list">
          {loading && inbox.length === 0 ? (
            <div className="cete_tasks_empty">{t("加载收件箱…")}</div>
          ) : inbox.length === 0 ? (
            <div className="cete_tasks_empty">
              {t("收件箱为空。派发后台异步任务后，同事完成或异常时会在这里持久通知你。")}
            </div>
          ) : (
            inbox.map((item) => {
              const fromBot = item.fromBotId ? botById.get(item.fromBotId) : undefined
              return (
                <article key={item.id} className="cete_inbox_card" data-unread={!item.read}>
                  <header className="cete_inbox_card_head">
                    <div className="cete_inbox_card_meta">
                      {!item.read ? <span className="cete_inbox_dot" aria-label={t("未读")} /> : null}
                      {fromBot ? <BotInlineChip bot={fromBot} onSelect={onSelectBot} compact /> : null}
                      <strong className="cete_inbox_title">{inboxTitle(item)}</strong>
                      <span className="cete_inbox_time">{formatTimeAgo(item.createdAtMs)}</span>
                    </div>
                    <div className="cete_inbox_card_actions">
                      {item.conversationId && botById.has(item.conversationId) ? (
                        <button
                          type="button"
                          className="cete_btn cete_btn_sm"
                          onClick={() => {
                            if (!item.read) void ceteApi.markInboxRead(item.id)
                            onSelectBot(item.conversationId!)
                            onClose()
                          }}
                        >
                          {t("前往会话")}
                        </button>
                      ) : null}
                      {!item.read ? (
                        <button
                          type="button"
                          className="cete_btn cete_btn_sm cete_btn_ghost"
                          onClick={() => void ceteApi.markInboxRead(item.id).then(() => loadAll(true))}
                        >
                          {t("已读")}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="cete_icon_btn cete_icon_btn_sm"
                        title={t("删除通知")}
                        aria-label={t("删除通知")}
                        onClick={() => void ceteApi.deleteInboxItem(item.id).then(() => loadAll(true))}
                      >
                        <Icon name="x" size={13} />
                      </button>
                    </div>
                  </header>
                  <div className="cete_inbox_body">
                    <SafeMarkdown text={item.body} />
                  </div>
                </article>
              )
            })
          )}
        </div>
      ) : (
        <div className="cete_tasks_body">
          <form className="cete_task_create" onSubmit={handleCreateTask}>
            <select
              className="cete_task_select"
              value={newOwnerId}
              onChange={e => setNewOwnerId(e.target.value)}
              aria-label={t("选择执行智能体")}
            >
              {selectableBots.map(b => (
                <option key={b.id} value={b.id}>{displayBotName(b.id, b.name)}（{b.mode === 'agent' ? 'Agent' : 'Chat'}）</option>
              ))}
            </select>
            <input
              type="text"
              className="cete_task_input"
              placeholder={t("派发一个后台异步任务（完成后自动推送到收件箱）…")}
              value={newObjective}
              onChange={e => setNewObjective(e.target.value)}
            />
            <button type="submit" className="cete_btn cete_btn_primary" disabled={creating || !newOwnerId || !newObjective.trim()}>
              {creating ? t("派发中…") : t("后台派发")}
            </button>
          </form>

          <div className="cete_task_filters">
            {(['all', 'active', 'completed'] as const).map(f => (
              <button
                key={f}
                type="button"
                className="cete_filter_pill"
                data-active={statusFilter === f}
                onClick={() => setStatusFilter(f)}
              >
                {f === 'all' ? t("全部") : f === 'active' ? t("进行中") : t("已完成")}
              </button>
            ))}
          </div>

          <div className="cete_tasks_list">
            {loading && tasks.length === 0 ? (
              <div className="cete_tasks_empty">{t("加载任务列表…")}</div>
            ) : tasks.length === 0 ? (
              <div className="cete_tasks_empty">{t("暂无任务记录。")}</div>
            ) : (
              tasks.map((task) => {
                const ownerBot = botById.get(task.ownerId)
                const reqBot = botById.get(task.requesterId)
                const isOpen = expandedTaskId === task.id
                const isRunning = task.status === 'pending' || task.status === 'running' || task.status === 'waiting'
                return (
                  <article key={task.id} className="cete_task_card" data-status={task.status}>
                    <header className="cete_task_card_head">
                      <div className="cete_task_card_meta">
                        <span className="cete_task_status" data-status={task.status}>
                          {isRunning ? <span className="cete_spinner" /> : null}
                          {task.terminationReason === 'timeout' ? TERMINATION_LABELS.timeout : STATUS_LABELS[task.status]}
                        </span>
                        <span className="cete_task_mode">{task.mode === 'public' ? t("公开接力") : task.mode === 'async' ? t("后台异步") : t("同步私信")}</span>
                        {task.timeoutSec ? <span className="cete_task_mode">{t("无进展阈值 {seconds}s", { seconds: task.timeoutSec })}</span> : null}
                        {task.dependsOnTaskIds?.length ? <span className="cete_task_mode">{t("依赖 {ids}", { ids: task.dependsOnTaskIds.join(', ') })}</span> : null}
                        {task.notifyBotName ? <span className="cete_task_mode">{t("完成后唤醒 @{name}", { name: task.notifyBotName })}</span> : null}
                        {reqBot ? <BotInlineChip bot={reqBot} onSelect={onSelectBot} compact /> : <span className="cete_task_who">{task.requesterId === 'user' ? t("用户") : task.requesterName}</span>}
                        <span className="cete_task_arrow">→</span>
                        {ownerBot ? <BotInlineChip bot={ownerBot} onSelect={onSelectBot} compact /> : <span className="cete_task_who">{task.ownerName}</span>}
                        <span className="cete_inbox_time">{formatTimeAgo(task.createdAtMs)}</span>
                      </div>
                      <div className="cete_inbox_card_actions">
                        {(task.status === 'running' || task.status === 'paused') && task.mode === 'async' ? (
                          <button type="button" className="cete_btn cete_btn_sm"
                            onClick={() => void ceteApi.setTaskPaused(task.id, task.status === 'running')
                              .then(() => loadAll(true)).catch(err => setError(String(err)))}
                          >
                            {task.status === 'paused' ? t("恢复") : t("暂停")}
                          </button>
                        ) : null}
                        {(isRunning || task.status === 'paused') && task.mode === 'async' ? (
                          <button
                            type="button"
                            className="cete_btn cete_btn_sm cete_btn_danger"
                            onClick={() => void ceteApi.cancelAsyncTask(task.id).then(() => loadAll(true)).catch(err => setError(String(err)))}
                          >
                            {t("取消")}
                          </button>
                        ) : null}
                        {task.result || task.error ? (
                          <button
                            type="button"
                            className="cete_btn cete_btn_sm"
                            onClick={() => setExpandedTaskId(isOpen ? null : task.id)}
                          >
                            {isOpen ? t("收起结果") : t("查看结果")}
                          </button>
                        ) : null}
                        {!isRunning && task.status !== 'paused' ? (
                          <button
                            type="button"
                            className="cete_icon_btn cete_icon_btn_sm"
                            title={t("删除记录")}
                            aria-label={t("删除记录")}
                            onClick={() => void ceteApi.deleteAsyncTask(task.id).then(() => loadAll(true)).catch(err => setError(String(err)))}
                          >
                            <Icon name="x" size={13} />
                          </button>
                        ) : null}
                      </div>
                    </header>
                    <div className="cete_task_obj">{task.objective}</div>
                    {isOpen && (task.result || task.error) ? (
                      <div className="cete_task_result">
                        {task.error ? <div className="cete_tasks_err">{task.error}</div> : <SafeMarkdown text={task.result ?? ''} />}
                      </div>
                    ) : null}
                  </article>
                )
              })
            )}
          </div>
        </div>
      )}
    </section>
  )
}
