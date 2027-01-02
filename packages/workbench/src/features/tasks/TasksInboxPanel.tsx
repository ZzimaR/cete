import { Notice } from '../../components/ui/Notice.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { TaskText } from './TaskText.tsx'
import { displayBotDescription, displayRosterName, displayTaskObjective, t } from '../../i18n/index.ts'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import type { ApprovalDecision, CollabTaskRecord, FailedConversation, InboxItemRecord, PendingApproval, PublicBotRecord, TaskIssue } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { CeteSelect, Empty } from '../../components/ui/ui.tsx'
import { avatarFor } from '../../components/avatars/avatars.tsx'
import { relativeTime } from '../../components/ui/time.ts'
import { BotInlineChip, MemberChip, MemberLabel, MentionText } from '../../components/markdown/markdown.tsx'
import { GuidanceForm } from './BackgroundTasks.tsx'
import { supportsTaskControls } from './taskFlow.ts'
import { resumeLabel, TaskTimeline, taskStatus, stepSummary, taskGroup, reviewSummary } from './TaskProgress.tsx'
import { isActiveTask, useTaskCenter, type TaskFilter } from './useTaskCenter.ts'
import { InboxCard } from './InboxCard.tsx'
import { TaskQuestion } from './TaskQuestion.tsx'
import { PageHeader } from '../../components/ui/PageFrame.tsx'
import { ApprovalCard } from '../attention/ApprovalCard.tsx'
import { failureText } from '../attention/failure.ts'
import { TaskIssueRow } from '../attention/TaskIssueRow.tsx'

export type TaskView = { tab: 'inbox' | 'tasks' | 'schedules'; filter: TaskFilter; scroll: number; expanded?: string }

export function TasksInboxPanel({
  bots,
  view,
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
}: {
  view: React.MutableRefObject<TaskView>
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
}) {
  const [tab, setTab] = useState(view.current.tab)
  const [statusFilter, setStatusFilter] = useState(view.current.filter)
  const { inbox, unreadCount, tasks, activeCount, loading, syncError, error, setError, busy, loadAll, change } =
    useTaskCenter(statusFilter)
  const [expanded, setExpanded] = useState(view.current.expanded)
  const [recipient, setRecipient] = useState<CollabTaskRecord>()
  const [draft, setDraft] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const restore = useRef(view.current.scroll)
  const taskMap = useMemo(() => new Map(tasks.map(task => [task.id, task])), [tasks])
  const active = recipient && taskMap.get(recipient.id)
  const canSteer = !!active && supportsTaskControls(active) && isActiveTask(active) && !active.question

  useEffect(() => {
    view.current = { tab, filter: statusFilter, expanded, scroll: list.current?.scrollTop ?? 0 }
    if (!loading && list.current && restore.current) {
      list.current.scrollTop = restore.current
      restore.current = 0
    }
  }, [tab, statusFilter, expanded, loading, view])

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
  const [showCreate, setShowCreate] = useState(false)
  const taskInput = useRef<HTMLInputElement>(null)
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
      setShowCreate(false)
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
    { id: 'tasks', icon: 'check', label: t("panel::Tasks"), count: activeCount },
    { id: 'inbox', icon: 'mail', label: t("tasks::Notifications"), count: unreadCount - repeated + needs },
    { id: 'schedules', icon: 'clock', label: t("Schedules") },
  ] as const
  const groups = [
    { id: 'attention', label: t("Needs attention") },
    { id: 'active', label: t("run::In progress") },
    { id: 'ended', label: t("Closed") },
  ]
  const listProps = { ref: list, className: 'cete_tasks_list',
    onScroll: (event: React.UIEvent<HTMLDivElement>) => { view.current.scroll = event.currentTarget.scrollTop } }

  return (
    <section className="cete_page" aria-label={t("Tasks")}>
      <PageHeader icon="plan" title={t("Tasks")}>
        {tab === 'tasks' && !recipient && <button type="button" className="cete_btn cete_btn_sm"
          aria-expanded={showCreate} disabled={creating} onClick={() => {
            setShowCreate(!showCreate)
            if (!showCreate) requestAnimationFrame(() => taskInput.current?.focus())
          }}>
          <Icon name={showCreate ? 'chevronUp' : 'plus'} size={14} />
          {showCreate ? t("Collapse") : t("New task")}
        </button>}
        {tab === 'inbox' && unreadCount > 0 && <button type="button" className="cete_btn cete_btn_sm"
          disabled={busy} onClick={() => void change(() => ceteApi.markAllInboxRead())}>{t("Mark all read")}</button>}
      </PageHeader>
      <div className="cete_tasks_panel">
      <Tabs look="line" className="cete_tasks_head" label={t("Tasks")} value={tab} items={tabs} onChange={selectTab} />

      {(error || syncError) && <Notice tone="error">{error || syncError}</Notice>}

      {tab === 'inbox' && needs > 0 && <section className="cete_needs" aria-label={t("Needs you")}>
        <h3>{t("Needs you")} <span>{needs}</span></h3>
        {approvals.map(item => <ApprovalCard key={item.id} item={item} bot={botById.get(item.botId)} here={false} decide={decide}
          onOpen={() => openAttention(item.targetId, item.sessionId)} />)}
        {failures.map(item => {
          const bot = botById.get(item.targetId)
          return bot && <div key={item.sessionId} className="cete_need_row">
            <Icon name="alert" size={15} />
            <BotInlineChip bot={bot} compact onSelect={() => openAttention(item.targetId, item.sessionId)} />
            <span title={item.error}>{failureText(item.error)}</span>
            <small>{relativeTime(item.atMs)}</small>
            <button type="button" className="cete_btn cete_btn_sm" onClick={() => openAttention(item.targetId, item.sessionId)}>{t("inbox::Open")}</button>
          </div>
        })}
        {issues.map(item => <TaskIssueRow key={item.taskId} item={item} room={botById.get(item.conversationId)!} owner={botById.get(item.ownerId)}
          task={taskMap.get(item.taskId)} onOpen={() => openIssue(item)} onSelectBot={onSelectBot}
          refresh={() => { refreshAttention(); void loadAll(true) }} />)}
      </section>}

      {tab === 'inbox' ? (
        <div {...listProps} role="tabpanel" aria-label={t("tasks::Notifications")}>
          {!notices.length && (loading || !needs) && <Empty fill lead={<Icon name="mail" size={24} />}>{loading ? t("Loading notifications…") : t("No notifications")}</Empty>}
          {notices.map(item => (
            <InboxCard key={item.id} item={item} time={relativeTime(item.createdAtMs)}
              refresh={() => void loadAll(true)}
              from={item.fromBotId ? botById.get(item.fromBotId) : undefined}
              task={item.taskId ? taskMap.get(item.taskId) : undefined}
              open={expanded === item.id} busy={busy} onSelectBot={onSelectBot}
              onToggle={button => toggle(item.id, button)}
              onDelete={() => void change(() => ceteApi.deleteInboxItem(item.id))}
              onRead={() => void change(() => ceteApi.markInboxRead(item.id))}
              onJump={item.conversationId && botById.has(item.conversationId) ? () => {
                if (!item.read) void ceteApi.markInboxRead(item.id).catch(() => {})
                onJump(item)
              } : undefined}
            />
          ))}
        </div>
      ) : tab === 'schedules' ? (
        <div className="cete_tasks_body cete_tasks_schedules" role="tabpanel" aria-label={t("Schedules")}>{schedules}</div>
      ) : (
        <div className="cete_tasks_body" role="tabpanel" aria-label={t("Tasks")}>
          {showCreate && !recipient && <form className="cete_task_create" onSubmit={handleCreateTask} inert={creating} aria-busy={creating}>
            <CeteSelect
              compact
              ariaLabel={t("Choose an agent to run")}
              placeholder={t("Choose an agent to run")}
              value={newOwnerId}
              onChange={setNewOwnerId}
              options={selectableBots.map(b => ({
                value: b.id,
                label: displayRosterName(b),
                sub: displayBotDescription(b) || undefined,
                leading: avatarFor(b, 20),
              }))}
            />
            <input
              type="text"
              ref={taskInput} className="cete_input" aria-label={t("Task details")}
              placeholder={t("What should this agent do?")}
              value={newObjective}
              onChange={e => setNewObjective(e.target.value)}
            />
            <label className="cete_task_inspect">
              <input type="checkbox" checked={inspectOnly} onChange={e => setInspectOnly(e.target.checked)} />
              {t("Read-only review")}
            </label>
            <button type="submit" className="cete_btn cete_btn_primary" disabled={creating || !newOwnerId || !newObjective.trim()}>
              {creating ? t("Dispatching…") : t("Dispatch")}
            </button>
          </form>}

          <Tabs kind="choice" className="cete_task_filters" label={t("Task status")} value={statusFilter} disabled={busy || creating}
            onChange={next => { setStatusFilter(next); list.current?.scrollTo(0, 0) }} items={[
              { id: 'all', label: t("All") }, { id: 'active', label: t("In progress") },
              { id: 'completed', label: t("Completed") }, { id: 'review', label: t("Review delivery") },
            ]} />

          {recipient && <GuidanceForm recipient={active ?? recipient} active={canSteer} busy={busy}
            draft={draft} setDraft={setDraft} onDismiss={() => setRecipient(undefined)}
            onSubmit={() => void change(async () => {
              await ceteApi.steerAsyncTask(recipient.id, draft.trim(), recipient.sessionId)
              setRecipient(undefined)
            })} />}
          <div {...listProps}>
            {activeCount > tasks.filter(isActiveTask).length && <div className="cete_hint">{t("Only part of the list is shown. Running tasks come first.")}</div>}
            {!filtered.length && (loading ? <Empty fill>{t("Loading tasks…")}</Empty> : statusFilter !== 'all'
              ? <Empty fill lead={<Icon name="plan" size={24} />}>{t("No tasks match this filter.")}</Empty>
              : <Empty fill lead={<Icon name="plan" size={24} />} title={t("No tasks yet.")}>
                  {t("Send a goal to a room or create a task here for one agent.")}
                </Empty>)}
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
                  const controls = supportsTaskControls(task) && !finished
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
                            {task.acceptance.reworks.length > 0 && <> · {t("Revisions: {count}", { count: task.acceptance.reworks.length })}</>}
                          </span>}
                          <span className="cete_task_status" data-status={task.status}>
                            {task.status === 'running' && <span className="cete_spinner" />}
                            {taskStatus(task)}
                          </span>
                          <span className="cete_inbox_time">{relativeTime(task.updatedAtMs)}</span>
                        </div>
                        {finished && <button type="button" className="cete_icon_btn" title={t("Delete record")}
                          aria-label={t("Delete record")} disabled={busy} onClick={() => void change(() => ceteApi.deleteAsyncTask(task.id, task.sessionId))}>
                          <Icon name="trash" size={14} /></button>}
                      </header>
                      <div className="cete_task_obj">{task.inspectOnly && <strong>{t("Read-only review")} · </strong>}<MentionText text={displayTaskObjective(task)} />{task.objectiveMore && task.kind !== 'decision' && '…'}</div>
                      {task.status === 'paused' && task.pauseReason && task.needsDecision !== 'retry' && !(open && task.pauseReason === 'verification' && task.acceptance?.reviews?.length) &&
                        <span className="cete_task_note">{task.pauseReason === 'verification'
                          ? reviewSummary(task.acceptance?.reviews?.at(-1)?.reason ?? '') || t("Check the verification feedback in Inbox and fix the issues before resuming.")
                          : task.pauseReason === 'file_conflict'
                          ? t("Check the latest file version and preserve others’ changes before resuming.")
                          : t("Check the workspace and completed actions before resuming to avoid repeating work.")}</span>}
                      {task.error && <Notice tone="error">{t(task.error)}</Notice>}
                      {task.question && <TaskQuestion showMeta={false} key={task.question.id} task={task} refresh={() => void loadAll(true)} />}
                      {task.status === 'waiting' && !!dependencies?.length &&
                        <span className="cete_task_note cete_task_dependencies">
                          <MemberLabel template={t("Waiting for {names}")}>
                            {dependencies.map(dep => <MemberChip key={dep.id} id={dep.ownerId} name={dep.ownerName} />)}
                          </MemberLabel>
                        </span>}
                      {task.liveProgress && !open && <span className="cete_task_note">{stepSummary(task)}</span>}
                      <footer className="cete_inbox_card_actions">
                        <button type="button" className="cete_text_action cete_timeline_toggle" aria-expanded={open}
                          onClick={event => toggle(task.id, event.currentTarget)}>
                          {open ? t("Hide details") : task.result ? t("View result") : t("Activity timeline")} <Icon name="chevronDown" size={13} />
                        </button>
                        {controls && <>
                          {!task.question && (task.status === 'running' || task.status === 'paused' || task.reviewPhase) &&
                            <button type="button" className="cete_btn cete_btn_sm" disabled={busy}
                              onClick={() => void change(() => ceteApi.setTaskPaused(task.id, task.status !== 'paused', task.reviewPhase === 'review' ? task.reviewQueuedAtMs : undefined, task.sessionId))}>
                              {task.status === 'paused' ? resumeLabel(task) : t("Pause")}
                            </button>}
                          {!task.question && <button type="button" className="cete_btn cete_btn_sm" disabled={busy || !!recipient}
                            onClick={() => { setDraft(''); setRecipient(task) }}>{t("Add guidance")}</button>}
                          <button type="button" className="cete_btn cete_btn_sm cete_btn_ghost" disabled={busy}
                            onClick={() => void change(() => ceteApi.cancelAsyncTask(task.id, task.sessionId))}>{t("Cancel task")}</button>
                        </>}
                      </footer>
                      {open && <>
                        {task.objectiveMore && <TaskText key={task.updatedAtMs} id={task.id} field="objective" conversationId={task.conversationId} text={task.objective} more />}
                        {task.result && <div className="cete_task_result">
                          <TaskText id={task.id} field="result" outdated={task.outdatedBasis} conversationId={task.conversationId} text={task.result} more={task.resultMore} />
                        </div>}
                        <TaskTimeline task={task} tasks={taskMap} />
                        {!!task.acceptance?.manifest?.length && <button className="cete_text_action" type="button"
                          onClick={() => void downloadVersion(task)}>{t("Download accepted version (JSON)")}</button>}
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
