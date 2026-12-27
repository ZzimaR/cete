import { TaskText } from './TaskText.tsx'
import { displayBotName, getLocale, t } from './i18n.ts'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import type { ApprovalDecision, CollabTaskRecord, FailedConversation, InboxItemRecord, PendingApproval, PublicBotRecord, TaskIssue } from '../shared/types.ts'
import { ceteApi } from './api.ts'
import { Icon } from './icons.tsx'
import { CeteSelect } from './ui.tsx'
import { avatarFor } from './workbench/display.tsx'
import { BotInlineChip, MemberChip, MemberLabel, MentionText } from './markdown.tsx'
import { CeteLogo } from './avatars.tsx'
import { GuidanceForm } from './BackgroundTasks.tsx'
import { resumeLabel, TaskTimeline, taskStatus, stepSummary, taskGroup, reviewSummary } from './TaskProgress.tsx'
import { isActiveTask, useTaskCenter, type TaskFilter } from './useTaskCenter.ts'
import { InboxCard } from './InboxCard.tsx'
import { TaskQuestion } from './TaskQuestion.tsx'
import { PageHeader } from './workbench/PageFrame.tsx'
import { ApprovalCard } from './attention/ApprovalCard.tsx'
import { failureText } from './attention/failure.ts'
import { TaskIssueRow } from './attention/TaskIssueRow.tsx'

export type TaskView = { tab: 'inbox' | 'tasks' | 'schedules'; filter: TaskFilter; scroll: number; expanded?: string }

function formatTimeAgo(ms: number): string {
  const diff = Math.max(0, Date.now() - ms)
  if (diff < 60_000) return t("刚刚")
  if (diff < 3_600_000) return t("{count} 分钟前", { count: Math.floor(diff / 60_000) })
  if (diff < 86_400_000) return t("{count} 小时前", { count: Math.floor(diff / 3_600_000) })
  return new Date(ms).toLocaleDateString(getLocale() === 'en' ? 'en-GB' : 'zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function TasksInboxPanel({
  bots,
  view,
  inboxRequest,
  approvals,
  failures,
  issues,
  decide,
  openAttention,
  openIssue,
  refreshAttention,
  onJump,
  onSelectBot,
  schedules,
  onUnreadChange,
}: {
  view: React.MutableRefObject<TaskView>
  inboxRequest?: { id?: string }
  approvals: readonly PendingApproval[]
  failures: readonly FailedConversation[]
  issues: readonly TaskIssue[]
  decide: (id: string, decision: ApprovalDecision) => Promise<void>
  openAttention: (targetId: string, sessionId?: string) => void
  openIssue: (issue: TaskIssue) => void
  refreshAttention: () => void
  onJump: (item: InboxItemRecord) => void
  bots: readonly PublicBotRecord[]
  onSelectBot: (id: string) => void
  /** The schedule editor, shown as the third tab. */
  schedules: React.ReactNode
  onUnreadChange?: (unread: number, activeTasks: number) => void
}) {
  const [tab, setTab] = useState(view.current.tab)
  const [statusFilter, setStatusFilter] = useState(view.current.filter)
  const { inbox, unreadCount, tasks, activeCount, loading, syncError, error, setError, busy, loadAll, change } =
    useTaskCenter(statusFilter, onUnreadChange)
  const [expanded, setExpanded] = useState(view.current.expanded)
  const [recipient, setRecipient] = useState<CollabTaskRecord>()
  const [draft, setDraft] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const restore = useRef(view.current.scroll)
  const taskMap = useMemo(() => new Map(tasks.map(task => [task.id, task])), [tasks])
  const active = recipient && taskMap.get(recipient.id)
  const canSteer = !!active && !active.question && !['completed', 'cancelled', 'failed'].includes(active.status)

  useEffect(() => {
    view.current = { tab, filter: statusFilter, expanded, scroll: list.current?.scrollTop ?? 0 }
    if (!loading && list.current && restore.current) {
      list.current.scrollTop = restore.current
      restore.current = 0
    }
  }, [tab, statusFilter, expanded, loading, view])

  // A sidebar request can arrive while the task form is already mounted.
  const pendingInbox = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!inboxRequest) return
    setTab('inbox')
    setExpanded(inboxRequest.id)
    pendingInbox.current = inboxRequest.id
    if (list.current) list.current.scrollTop = 0
  }, [inboxRequest])
  useEffect(() => {
    if (!pendingInbox.current || pendingInbox.current !== expanded || loading || tab !== 'inbox' || !list.current) return
    const index = notices.findIndex(item => item.id === pendingInbox.current)
    list.current.children[index]?.scrollIntoView({ block: 'nearest' })
    pendingInbox.current = undefined
  }, [inboxRequest, inbox, tab, loading, expanded])

  const selectTab = (next: TaskView['tab']) => {
    if (next === tab) return
    setExpanded(undefined)
    setTab(next)
  }
  const toggle = (id: string, button: HTMLButtonElement) => {
    const opening = expanded !== id
    setExpanded(opening ? id : undefined)
    const article = button.closest('article')
    if (opening && article) requestAnimationFrame(() => {
      if (!article.isConnected || !list.current) return
      const rect = article.getBoundingClientRect()
      const viewport = list.current.getBoundingClientRect()
      if (rect.bottom > viewport.bottom || rect.top < viewport.top) {
        list.current.scrollTop += rect.top - viewport.top - 4
      }
    })
  }

  const selectableBots = useMemo(() => bots.filter(b => b.kind === 'bot'), [bots])
  const botById = useMemo(() => new Map(bots.map(b => [b.id, b])), [bots])
  const [newOwnerId, setNewOwnerId] = useState<string>(() => selectableBots[0]?.id ?? '')
  const [inspectOnly, setInspectOnly] = useState(false)
  const [newObjective, setNewObjective] = useState('')
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    if (newOwnerId && !selectableBots.some(bot => bot.id === newOwnerId)) setNewOwnerId('')
    else if (!newOwnerId && !newObjective && selectableBots[0]) setNewOwnerId(selectableBots[0].id)
  }, [newOwnerId, newObjective, selectableBots])

  const downloadVersion = async (task: CollabTaskRecord) => {
    try {
      const version = await ceteApi.acceptedVersion(task)
      const url = URL.createObjectURL(new Blob([JSON.stringify(version, null, 2)], { type: 'application/json' }))
      const link = document.createElement('a')
      link.download = task.id + '.json'
      link.href = url
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
    }
  }

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectableBots.some(bot => bot.id === newOwnerId) || !newObjective.trim() || creating) return
    setCreating(true)
    setError(null)
    try {
      await ceteApi.createAsyncTask({
        ownerIdOrName: newOwnerId,
        objective: newObjective,
        inspectOnly,
        conversationId: newOwnerId,
        postResultToConversation: true,
      })
      setNewObjective('')
      setInspectOnly(false)
      selectTab('tasks')
      if (statusFilter === 'all') await loadAll(true)
      else setStatusFilter('all')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setCreating(false)
    }
  }

  const needs = approvals.length + failures.length + issues.length
  // A task that waits at the top does not repeat its notices below.
  const raised = new Set(issues.map(issue => issue.taskId))
  const notices = inbox.filter(item => !item.taskId || !raised.has(item.taskId))
  const repeated = inbox.filter(item => !item.read && item.taskId && raised.has(item.taskId)).length
  const filtered = tasks.filter(task => {
    if (statusFilter === 'review') return !!task.acceptance?.reviewer
    if (statusFilter === 'completed') return task.status === 'completed'
    return statusFilter === 'all' || isActiveTask(task)
  })
  const tabs = [
    ['inbox', 'mail', t("收件箱"), unreadCount - repeated + needs, false],
    ['tasks', 'check', t("任务中心"), activeCount, true],
    ['schedules', 'clock', t("定时任务"), 0, false],
  ] as const
  const groups = [
    { id: 'attention', label: t("需处理") },
    { id: 'active', label: t("执行中") },
    { id: 'ended', label: t("已结束") },
  ]
  const listProps = { ref: list, className: 'cete_tasks_list',
    onScroll: (event: React.UIEvent<HTMLDivElement>) => { view.current.scroll = event.currentTarget.scrollTop } }

  return (
    <section className="cete_page" aria-label={t("任务与收件箱")}>
      <PageHeader icon="mail" title={t("任务与收件箱")}>
        {tab === 'inbox' && unreadCount > 0 && <button type="button" className="cete_btn cete_btn_sm"
          disabled={busy} onClick={() => void change(() => ceteApi.markAllInboxRead())}>{t("全部已读")}</button>}
      </PageHeader>
      <div className="cete_tasks_panel">
      <div className="cete_tasks_head">
        <div className="cete_segment" role="tablist" aria-label={t("任务与收件箱")} onKeyDown={event => {
          const keys: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, Home: -9, End: 9 }
          const step = keys[event.key]
          if (!step) return
          event.preventDefault()
          const index = tabs.findIndex(([id]) => id === tab) + step
          const next = Math.abs(step) === 1 ? (index + tabs.length) % tabs.length : step < 0 ? 0 : tabs.length - 1
          selectTab(tabs[next]![0])
          event.currentTarget.querySelectorAll('button')[next]?.focus()
        }}>
          {tabs.map(([id, icon, label, count, running]) => <button key={id} type="button" role="tab" className="cete_segment_opt"
            aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} data-active={tab === id} onClick={() => selectTab(id)}>
            <Icon name={icon} size={13} />
            <span>{label}</span>
            {count > 0 && <span className={'cete_tasks_badge' + (running ? ' cete_tasks_badge_run' : '')}>{count}</span>}
          </button>)}
        </div>
      </div>

      {(error || syncError) && <div className="cete_tasks_err" role="alert">{error || syncError}</div>}

      {tab === 'inbox' && needs > 0 && <section className="cete_needs" aria-label={t("需要你处理")}>
        <h3>{t("需要你处理")} <span>{needs}</span></h3>
        {approvals.map(item => <ApprovalCard key={item.id} item={item} bot={botById.get(item.botId)} here={false} decide={decide}
          onOpen={() => openAttention(item.targetId, item.sessionId)} />)}
        {failures.map(item => {
          const bot = botById.get(item.targetId)
          return bot && <div key={item.sessionId} className="cete_need_row">
            <Icon name="alert" size={15} />
            <BotInlineChip bot={bot} compact onSelect={() => openAttention(item.targetId, item.sessionId)} />
            <span title={item.error}>{failureText(item.error)}</span>
            <small>{formatTimeAgo(item.atMs)}</small>
            <button type="button" className="cete_btn cete_btn_sm" onClick={() => openAttention(item.targetId, item.sessionId)}>{t("去处理")}</button>
          </div>
        })}
        {issues.map(item => <TaskIssueRow key={item.taskId} item={item} room={botById.get(item.conversationId)!} owner={botById.get(item.ownerId)}
          task={taskMap.get(item.taskId)} onOpen={() => openIssue(item)} onSelectBot={onSelectBot}
          refresh={() => { refreshAttention(); void loadAll(true) }} />)}
      </section>}

      {tab === 'inbox' ? (
        <div {...listProps} role="tabpanel" aria-label={t("收件箱")}>
          {!notices.length && (loading || !needs) && <div className="cete_tasks_empty"><CeteLogo size={40} />
            {loading ? t("加载收件箱…") : t("收件箱为空。后台任务完成或出错时会显示在这里。")}
          </div>}
          {notices.map(item => (
            <InboxCard key={item.id} item={item} time={formatTimeAgo(item.createdAtMs)}
              refresh={() => void loadAll(true)}
              from={item.fromBotId ? botById.get(item.fromBotId) : undefined}
              task={item.taskId ? taskMap.get(item.taskId) : undefined}
              open={expanded === item.id} busy={busy} onSelectBot={onSelectBot}
              onToggle={button => toggle(item.id, button)}
              onDelete={() => void change(() => ceteApi.deleteInboxItem(item.id))}
              onRead={() => void change(() => ceteApi.markInboxRead(item.id))}
              onJump={item.conversationId && botById.has(item.conversationId) ? () => {
                if (!item.read) void ceteApi.markInboxRead(item.id)
                  .then(res => onUnreadChange?.(res.unreadCount, activeCount)).catch(() => {})
                onJump(item)
              } : undefined}
            />
          ))}
        </div>
      ) : tab === 'schedules' ? (
        <div className="cete_tasks_body cete_tasks_schedules" role="tabpanel" aria-label={t("定时任务")}>{schedules}</div>
      ) : (
        <div className="cete_tasks_body" role="tabpanel" aria-label={t("任务中心")}>
          {!recipient && <form className="cete_task_create" onSubmit={handleCreateTask} inert={creating} aria-busy={creating}>
            <CeteSelect
              compact
              ariaLabel={t("选择执行智能体")}
              placeholder={t("选择执行智能体")}
              value={newOwnerId}
              onChange={setNewOwnerId}
              options={selectableBots.map(b => ({
                value: b.id,
                label: displayBotName(b.id, b.name),
                hint: b.mode === 'agent' ? 'Agent' : 'Chat',
                sub: b.description || undefined,
                leading: avatarFor(b, 20),
              }))}
            />
            <input
              type="text"
              className="cete_task_input" aria-label={t("任务内容")}
              placeholder={t("输入任务，结果将发送到收件箱…")}
              value={newObjective}
              onChange={e => setNewObjective(e.target.value)}
            />
            <label className="cete_task_inspect">
              <input type="checkbox" checked={inspectOnly} onChange={e => setInspectOnly(e.target.checked)} />
              {t("只读复核")}
            </label>
            <button type="submit" className="cete_btn cete_btn_primary" disabled={creating || !newOwnerId || !newObjective.trim()}>
              {creating ? t("派发中…") : t("后台派发")}
            </button>
          </form>}

          <div className="cete_task_filters">
            {(['all', 'active', 'completed', 'review'] as const).map(f => (
              <button
                key={f}
                type="button"
                className="cete_filter_pill"
                disabled={busy || creating}
                data-active={statusFilter === f}
                aria-pressed={statusFilter === f}
                onClick={() => { setStatusFilter(f); list.current?.scrollTo(0, 0) }}
              >
                {f === 'all' ? t("全部") : f === 'active' ? t("进行中") : f === 'review' ? t("交付验收") : t("已完成")}
              </button>
            ))}
          </div>

          {recipient && <GuidanceForm recipient={active ?? recipient} active={canSteer} busy={busy}
            draft={draft} setDraft={setDraft} onDismiss={() => setRecipient(undefined)}
            onSubmit={() => void change(async () => {
              await ceteApi.steerAsyncTask(recipient.id, draft.trim(), recipient.sessionId)
              setRecipient(undefined)
            })} />}
          <div {...listProps}>
            {activeCount > tasks.filter(isActiveTask).length && <div className="cete_hint">{t("任务较多，已优先显示运行中的任务。")}</div>}
            {!filtered.length && <div className="cete_tasks_empty"><CeteLogo size={40} />{loading ? t("加载任务列表…") : t("暂无任务记录。")}</div>}
            {groups.map(group => {
              const rows = filtered.filter(task => taskGroup(task) === group.id)
              if (!rows.length) return null
              return <section key={group.id} className="cete_task_group">
                <h3>{group.label} <span>{rows.length}</span></h3>
                {rows.map(task => {
                  const owner = botById.get(task.ownerId)
                  const origin = botById.get(task.conversationId)
                  const open = expanded === task.id
                  const finished = taskGroup(task) === 'ended' || task.status === 'failed'
                  const controls = task.mode === 'async' && !finished
                  const dependencies = task.dependsOnTaskIds?.flatMap(id => {
                    const dep = taskMap.get(id)
                    return dep && dep.status !== 'completed' ? [dep] : []
                  })
                  return (
                    <article key={task.id} className="cete_task_card" data-status={task.status}>
                      <header className="cete_task_card_head">
                        <div className="cete_task_card_meta">
                          {origin?.kind === 'room' && <BotInlineChip bot={origin} onSelect={onSelectBot} compact />}
                          {owner ? <BotInlineChip bot={owner} onSelect={onSelectBot} compact /> : task.ownerName}
                          {task.acceptance?.reviewer && <span className="cete_task_note">
                            → <MemberChip {...task.acceptance.reviewer} />
                            {task.acceptance.reworks.length > 0 && <> · {t("返工 {count} 次", { count: task.acceptance.reworks.length })}</>}
                          </span>}
                          <span className="cete_task_status" data-status={task.status}>
                            {task.status === 'running' && <span className="cete_spinner" />}
                            {taskStatus(task)}
                          </span>
                          <span className="cete_inbox_time">{formatTimeAgo(task.updatedAtMs)}</span>
                        </div>
                        {finished && <button type="button" className="cete_icon_btn" title={t("删除记录")}
                          aria-label={t("删除记录")} disabled={busy} onClick={() => void change(() => ceteApi.deleteAsyncTask(task.id, task.sessionId))}>
                          <Icon name="trash" size={14} /></button>}
                      </header>
                      <div className="cete_task_obj">{task.inspectOnly && <strong>{t("只读复核")} · </strong>}<MentionText text={task.objective} />{task.objectiveMore && '…'}</div>
                      {task.status === 'paused' && task.pauseReason && !(open && task.pauseReason === 'verification' && task.acceptance?.reviews?.length) &&
                        <span className="cete_task_note">{task.pauseReason === 'verification'
                          ? reviewSummary(task.acceptance?.reviews?.at(-1)?.reason ?? '') || t("请查看收件箱中的验收反馈，修正后再恢复。")
                          : task.pauseReason === 'file_conflict'
                          ? t("恢复前请核对文件的最新版本，保留他人的修改。")
                          : t("恢复前请核对工作区和已执行的操作，避免重复执行。")}</span>}
                      {task.error && <div className="cete_tasks_err">{t(task.error)}</div>}
                      {task.question && <TaskQuestion showMeta={false} key={task.question.id} task={task} refresh={() => void loadAll(true)} />}
                      {task.status === 'waiting' && !!dependencies?.length &&
                        <span className="cete_task_note cete_task_dependencies">
                          <MemberLabel template={t("等待 {names} 完成")}>
                            {dependencies.map(dep => <MemberChip key={dep.id} id={dep.ownerId} name={dep.ownerName} />)}
                          </MemberLabel>
                        </span>}
                      {task.liveProgress && !open && <span className="cete_task_note">{stepSummary(task)}</span>}
                      <footer className="cete_inbox_card_actions">
                        <button type="button" className="cete_text_action cete_timeline_toggle" aria-expanded={open}
                          onClick={event => toggle(task.id, event.currentTarget)}>
                          {open ? t("收起详情") : task.result ? t("查看结果") : t("协作时间线")} <Icon name="chevronDown" size={13} />
                        </button>
                        {controls && <>
                          {!task.question && (task.status === 'running' || task.status === 'paused' || task.reviewPhase) &&
                            <button type="button" className="cete_btn cete_btn_sm" disabled={busy}
                              onClick={() => void change(() => ceteApi.setTaskPaused(task.id, task.status !== 'paused', task.reviewPhase === 'review' ? task.reviewQueuedAtMs : undefined, task.sessionId))}>
                              {task.status === 'paused' ? resumeLabel(task) : t("暂停")}
                            </button>}
                          {!task.question && <button type="button" className="cete_btn cete_btn_sm" disabled={busy || !!recipient}
                            onClick={() => { setDraft(''); setRecipient(task) }}>{t("补充指令")}</button>}
                          <button type="button" className="cete_btn cete_btn_sm cete_btn_ghost" disabled={busy}
                            onClick={() => void change(() => ceteApi.cancelAsyncTask(task.id, task.sessionId))}>{t("取消任务")}</button>
                        </>}
                      </footer>
                      {open && <>
                        {task.objectiveMore && <TaskText key={task.updatedAtMs} id={task.id} field="objective" conversationId={task.conversationId} text={task.objective} more />}
                        {task.result && <div className="cete_task_result">
                          <TaskText id={task.id} field="result" outdated={task.outdatedBasis} conversationId={task.conversationId} text={task.result} more={task.resultMore} />
                        </div>}
                        <TaskTimeline task={task} tasks={taskMap} />
                        {!!task.acceptance?.manifest?.length && <button className="cete_text_action" type="button"
                          onClick={() => void downloadVersion(task)}>{t("下载已验收版本（JSON）")}</button>}
                      </>}
                    </article>
                  )
                })}
              </section>
            })}
          </div>
        </div>
      )}
      </div>
    </section>
  )
}
