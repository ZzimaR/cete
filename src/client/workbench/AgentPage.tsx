import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react'
import { fileLocations, recentFiles, type RecentChange } from './recentFiles.ts'
import type { ApprovalDecision, CollabTaskRecord, FailedConversation, PendingApproval, PublicBotRecord, ScheduledTask } from '../../shared/types.ts'
import { ceteApi } from '../api.ts'
import { ApprovalCard } from '../attention/ApprovalCard.tsx'
import { displayBotName, t } from '../i18n.ts'
import { Icon } from '../icons.tsx'
import { SettingGroup } from '../settings/rows.tsx'
import { avatarFor, formatTime, type BotStateFor } from './display.tsx'
import { PageHeader } from './PageFrame.tsx'
import type { WorkSession } from './useWorkSessions.ts'

export type AgentTab = 'overview' | 'memory' | 'files' | 'schedule' | 'instructions'

export interface AgentPage {
  tab: AgentTab
  setTab: (tab: AgentTab) => void
  overview: ReactNode
  schedule: ReactNode
  /** Start again from the saved agent, after saving or dropping changes. */
  onReset: () => void
  onBack: () => void
  onMessage: () => void
  /** Ask before leaving with unsaved changes. `retry` runs once the user agrees to drop them. */
  closeGuard: MutableRefObject<((retry: () => void) => boolean) | undefined>
}

export function Card({ title, children }: { title: string; children: ReactNode }) {
  return <SettingGroup title={title}><div className="cete_set_block">{children}</div></SettingGroup>
}

const tabs: readonly { id: AgentTab; label: () => string }[] = [
  { id: 'overview', label: () => t("概览") },
  { id: 'memory', label: () => t("记忆") },
  { id: 'files', label: () => t("文件与权限") },
  { id: 'schedule', label: () => t("日程") },
  { id: 'instructions', label: () => t("设定") },
]

export function AgentPageFrame({ page, title, sub, avatar, sections, changed, saving, error, onSave, onDiscard, children }: {
  page: AgentPage; title: string; sub: string; avatar: ReactNode
  sections: Record<AgentTab, ReactNode>
  changed: boolean; saving: boolean; error: string
  onSave: (root: ParentNode) => void
  onDiscard: () => void
  children?: ReactNode
}) {
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => { body.current?.scrollTo(0, 0) }, [page.tab])
  const move = (event: React.KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    const next = tabs[(tabs.findIndex(tab => tab.id === page.tab) + step + tabs.length) % tabs.length]!
    page.setTab(next.id)
    event.currentTarget.querySelector<HTMLElement>(`[data-tab=${next.id}]`)?.focus()
  }
  return <div className="cete_page cete_agent_page">
    <PageHeader title={title} lead={<>
      <button type="button" className="cete_icon_btn" title={t("返回")} aria-label={t("返回")} onClick={page.onBack}><Icon name="arrowLeft" size={17} /></button>
      {avatar}
    </>}>
      <button type="button" className="cete_btn" onClick={page.onMessage}><Icon name="dshQueue" size={14} />{t("发消息")}</button>
    </PageHeader>
    <div className="cete_modal_tabs cete_agent_tabs" role="tablist" aria-label={t("智能体主页")} onKeyDown={move}>
      {tabs.map(({ id, label }) => <button key={id} type="button" role="tab" id={'cete-agent-tab-' + id} data-tab={id} className="cete_modal_tab"
        tabIndex={page.tab === id ? 0 : -1} aria-selected={page.tab === id} aria-controls="cete-agent-panel" data-active={page.tab === id}
        onClick={() => page.setTab(id)}>{label()}</button>)}
    </div>
    <div className="cete_agent_scroll" ref={body} role="tabpanel" id="cete-agent-panel" aria-labelledby={'cete-agent-tab-' + page.tab}>
      <div className="cete_set_body">
        {page.tab === 'overview' && sub && <p className="cete_agent_about">{sub}</p>}
        {sections[page.tab]}
      </div>
    </div>
    {(changed || error) && <div className="cete_agent_save" role="region" aria-label={t("未保存的修改")}>
      <span role={error ? 'alert' : 'status'} data-error={Boolean(error)}>{error || t("有未保存的修改")}</span>
      <button type="button" className="cete_btn" disabled={saving} onClick={onDiscard}>{t("撤销修改")}</button>
      <button type="button" className="cete_btn cete_btn_primary" disabled={saving} onClick={() => body.current && onSave(body.current)}>
        {saving ? t("保存中…") : t("保存")}
      </button>
    </div>}
    {children}
  </div>
}

type Work = { id: string; at: number; title: string; note?: string; icon: 'dshQueue' | 'layers'; tone?: 'busy' | 'error'; open: () => void }

const taskNote = (task: CollabTaskRecord) => ({
  pending: t("排队中"), running: t("进行中"), waiting: t("等待前置任务"), paused: t("已暂停，等你处理"),
  completed: t("已完成"), failed: t("失败"), cancelled: t("已取消"),
})[task.status]

type LoadState = 'loading' | 'ready' | 'error'

/** What the agent is doing, what waits for the user, and what came out of its work. */
export function AgentOverview({ bot, bots, live, approvals, failures, decide, sessions, titleFor, openSession, openConversation, setTab }: {
  bot: PublicBotRecord
  bots: PublicBotRecord[]
  live: ReturnType<BotStateFor>
  approvals: PendingApproval[]
  failures: FailedConversation[]
  decide: (id: string, decision: ApprovalDecision) => Promise<void>
  sessions: WorkSession[]
  titleFor: (row: WorkSession) => string
  openSession: (row: WorkSession) => void
  openConversation: (target: string, session?: string) => void
  setTab: (tab: AgentTab) => void
}) {
  const [tasks, setTasks] = useState<CollabTaskRecord[]>([])
  const [pending, setPending] = useState(0)
  const [schedules, setSchedules] = useState<ScheduledTask[]>([])
  const [files, setFiles] = useState<RecentChange[]>([])
  const [revision, setRevision] = useState(0)
  const [state, setState] = useState<Record<'tasks' | 'memory' | 'schedules', LoadState>>({
    tasks: 'loading', memory: 'loading', schedules: 'loading',
  })
  const [filesIncomplete, setFilesIncomplete] = useState(false)
  const working = live.state !== 'idle' && live.state !== 'failed'
  useEffect(() => {
    let current = true
    setState({ tasks: 'loading', memory: 'loading', schedules: 'loading' })
    const load = async <T,>(part: keyof typeof state, request: Promise<T>, apply: (value: T) => void) => {
      try {
        const value = await request
        if (!current) return
        apply(value)
        setState(prev => ({ ...prev, [part]: 'ready' }))
      } catch {
        if (current) setState(prev => ({ ...prev, [part]: 'error' }))
      }
    }
    void load('memory', ceteApi.listMemories({ scope: 'bot', scopeId: bot.id, status: 'pending' }), result => setPending(result.memories.length))
    void load('schedules', ceteApi.schedules(), plans => setSchedules(plans.tasks.filter(task => task.botId === bot.id && task.enabled)))
    void load('tasks', ceteApi.listTasks({ ownerId: bot.id, limit: 8 }), work => setTasks(work.tasks))
    return () => { current = false }
  }, [bot.id, working, revision])

  // Session lists can arrive after tasks. Only refresh files when their actual inputs change.
  const places = fileLocations(bot.id, sessions, tasks, titleFor)
  const locations = useRef(places)
  locations.current = places
  const placesKey = JSON.stringify(places)
  useEffect(() => {
    if (state.tasks === 'loading') return
    let current = true
    void recentFiles(bot.id, locations.current, async place =>
      (await ceteApi.getMessages(place.targetId, 40, undefined, undefined, undefined, place.sessionId)).messages)
      .then(result => {
        if (!current) return
        setFiles(result.files)
        setFilesIncomplete(result.incomplete)
      })
    return () => { current = false }
  }, [bot.id, placesKey, state.tasks, tasks])

  const retry = (text: string) => <div className="cete_agent_need" role="status">
    <Icon name="alert" size={16} /><span>{text}</span>
    <button type="button" className="cete_btn cete_btn_sm" onClick={() => setRevision(n => n + 1)}>{t("重试")}</button>
  </div>
  const paused = tasks.filter(task => task.status === 'paused')
  const work: Work[] = [
    ...sessions.filter(row => row.targetId === bot.id && row.messageCount > 0).map(row => ({
      id: row.id, at: row.lastAtMs ?? row.createdAtMs, title: titleFor(row), note: row.lastPreview, icon: 'dshQueue' as const, open: () => openSession(row),
    })),
    ...tasks.map(task => ({
      id: task.id, at: task.updatedAtMs, title: task.objective, icon: 'layers' as const,
      note: [taskNote(task), task.conversationName].filter(Boolean).join(' · '),
      tone: task.status === 'failed' ? 'error' as const : task.status === 'running' ? 'busy' as const : undefined,
      open: () => openConversation(task.conversationId, task.sessionId),
    })),
  ].sort((a, b) => b.at - a.at).slice(0, 6)
  const rooms = bots.filter(item => item.kind === 'room' && item.memberIds.includes(bot.id))
  const next = schedules.toSorted((a, b) => a.nextAtMs - b.nextAtMs)[0]
  const needs = approvals.length + failures.length + paused.length + (pending ? 1 : 0)
  const problem = (key: string, text: string, action: string, open: () => void) => <div className="cete_agent_need" key={key}>
    <Icon name="alert" size={16} /><span>{text}</span>
    <button type="button" className="cete_btn cete_btn_sm" onClick={open}>{action}</button>
  </div>
  return <>
    <SettingGroup title={t("现在")}>
      <div className="cete_agent_now" data-busy={working}>
        <i aria-hidden="true" /><strong>{working ? live.label ?? t("正在工作") : t("空闲")}</strong>
        {!needs && Object.values(state).every(value => value === 'ready') && <span>{t("没有需要你处理的事")}</span>}
      </div>
      {state.memory === 'error' && retry(t("暂时无法读取待确认的记忆。"))}
      {state.schedules === 'error' && retry(t("暂时无法读取日程。"))}
      {approvals.map(item => <div className="cete_agent_approval" key={item.id}>
        <ApprovalCard item={item} bot={bot} here={false} decide={decide} onOpen={() => openConversation(item.targetId, item.sessionId)} />
      </div>)}
      {failures.map(item => problem('failed' + item.sessionId, t("上次回复失败"), t("查看"), () => openConversation(item.targetId, item.legacy ? undefined : item.sessionId)))}
      {paused.map(task => problem(task.id, t("任务已暂停：{name}", { name: task.objective }), t("查看"), () => openConversation(task.conversationId, task.sessionId)))}
      {pending ? problem('memory', t("有 {count} 条记忆等你确认", { count: pending }), t("查看"), () => setTab('memory')) : null}
      {next && <button type="button" className="cete_agent_row" onClick={() => setTab('schedule')}>
        <Icon name="clock" size={16} /><span><strong>{t("下次运行：{name}", { name: next.name })}</strong></span>
        <time>{formatTime(next.nextAtMs)}</time>
      </button>}
    </SettingGroup>
    <SettingGroup title={t("最近的工作")}>
      {work.map(item => <button type="button" className="cete_agent_row" key={item.icon + item.id} onClick={item.open}>
        <Icon name={item.icon} size={16} />
        <span><strong>{item.title}</strong>{item.note && <small data-tone={item.tone}>{item.note}</small>}</span>
        <time>{formatTime(item.at)}</time>
      </button>)}
      {state.tasks === 'error' && retry(t("暂时无法读取任务记录。"))}
      {!work.length && state.tasks === 'loading' && <p className="cete_agent_empty" role="status">{t("加载中…")}</p>}
      {!work.length && state.tasks === 'ready' && <p className="cete_agent_empty">{t("还没有工作记录。发一条消息就能开始。")}</p>}
    </SettingGroup>
    {(files.length > 0 || filesIncomplete) && <SettingGroup title={t("最近改动的文件")}>
      {filesIncomplete && retry(t("部分会话暂时无法读取，文件列表可能不完整。"))}
      {files.map(file => <button type="button" className="cete_agent_row" key={file.key} title={[file.project, file.file].filter(Boolean).join(' · ')}
        onClick={() => openConversation(file.targetId, file.sessionId)}>
        <Icon name="file" size={16} />
        <span><strong>{file.file.split(/[\\/]/).at(-1)}</strong><small>{file.place}</small></span>
        <em className="cete_agent_delta">{file.kind === 'delete' ? t("已删除") : <>{file.added > 0 && <ins>+{file.added}</ins>} {file.removed > 0 && <del>−{file.removed}</del>}</>}</em>
        <time>{formatTime(file.at)}</time>
      </button>)}
    </SettingGroup>}
    {rooms.length > 0 && <SettingGroup title={t("所在群聊")}>
      <div className="cete_agent_rooms">
        <span>{rooms.map(room => <button type="button" key={room.id} onClick={() => openConversation(room.id)}>
          {avatarFor(room, 18)}{displayBotName(room.id, room.name)}
        </button>)}</span>
      </div>
    </SettingGroup>}
  </>
}
