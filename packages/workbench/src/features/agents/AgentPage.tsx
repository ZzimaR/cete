import { Empty } from '../../components/ui/ui.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react'
import { fileLocations, recentFiles, type RecentChange } from '../workspace/recentFiles.ts'
import type { ApprovalDecision, CollabTaskRecord, FailedConversation, PendingApproval, PublicBotRecord, ScheduledTask } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { ApprovalCard } from '../attention/ApprovalCard.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { displayRosterName, displayTaskMessage, displayTaskObjective, t } from '../../i18n/index.ts'
import { FileIcon } from '../../components/ui/FileIcon.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { SaveStatus, SettingGroup } from '../settings/rows.tsx'
import { avatarFor } from '../../components/avatars/avatars.tsx'
import { formatTime } from '../../components/ui/time.ts'
import type { BotStateFor } from '../attention/NeedMark.tsx'
import { PageHeader } from '../../components/ui/PageFrame.tsx'
import type { WorkSession } from '../sessions/useWorkSessions.ts'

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
  { id: 'overview', label: () => t("Overview") },
  { id: 'memory', label: () => t("Memory") },
  { id: 'files', label: () => t("Files and access") },
  { id: 'schedule', label: () => t("Schedule") },
  { id: 'instructions', label: () => t("Instructions") },
]

export function AgentPageFrame({ page, title, sub, avatar, sections, saveState, error, bodyRef, children }: {
  page: AgentPage; title: string; sub: string; avatar: ReactNode
  sections: Record<AgentTab, ReactNode>
  saveState?: boolean | 'saving'; error: string
  bodyRef?: MutableRefObject<HTMLDivElement | null>
  children?: ReactNode
}) {
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (bodyRef) bodyRef.current = body.current
    return () => { if (bodyRef) bodyRef.current = null }
  }, [bodyRef])
  useEffect(() => { body.current?.scrollTo(0, 0) }, [page.tab])
  return <div className="cete_page cete_agent_page">
    <PageHeader title={title} lead={<>
      <button type="button" className="cete_icon_btn" title={t("Back")} aria-label={t("Back")} onClick={page.onBack}><Icon name="arrowLeft" size={17} /></button>
      {avatar}
    </>}>
      <SaveStatus state={saveState} />
      <button type="button" className="cete_btn" onClick={page.onMessage}><Icon name="chat" size={14} />{t("Message")}</button>
    </PageHeader>
    <Tabs look="line" className="cete_agent_tabs" label={t("Agent page")} panel="cete-agent-panel" value={page.tab} onChange={page.setTab}
      items={tabs.map(({ id, label }) => ({ id, label: label() }))} />
    <div className="cete_agent_scroll" ref={body} role="tabpanel" id="cete-agent-panel" aria-labelledby={'cete-agent-panel-tab-' + page.tab}>
      <div className="cete_set_body">
        {error && <Notice tone="error">{error}</Notice>}
        {page.tab === 'overview' && sub && <p className="cete_agent_about">{sub}</p>}
        {sections[page.tab]}
      </div>
    </div>
    {children}
  </div>
}

type Work = { id: string; at: number; title: string; note?: string; icon: 'chat' | 'layers'; tone?: 'busy' | 'error'; open: () => void }

const taskNote = (task: CollabTaskRecord) => ({
  pending: t("Queued"), running: t("In progress"), waiting: t("Waiting for an earlier task"), paused: t("Paused, waiting for you"),
  completed: t("Completed"), failed: t("Failed"), cancelled: t("Canceled"),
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
    <button type="button" className="cete_btn cete_btn_sm" onClick={() => setRevision(n => n + 1)}>{t("Retry")}</button>
  </div>
  const paused = tasks.filter(task => task.status === 'paused')
  const work: Work[] = [
    ...sessions.filter(row => row.targetId === bot.id && row.messageCount > 0).map(row => ({
      id: row.id, at: row.lastAtMs ?? row.createdAtMs, title: titleFor(row), note: row.lastPreview ? displayTaskMessage(row.lastPreview) : undefined, icon: 'chat' as const, open: () => openSession(row),
    })),
    ...tasks.map(task => ({
      id: task.id, at: task.updatedAtMs, title: displayTaskObjective(task.objective), icon: 'layers' as const,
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
    <SettingGroup title={t("Now")}>
      <div className="cete_agent_now" data-busy={working} data-failed={live.state === 'failed' || undefined}>
        <i aria-hidden="true" /><strong>{working ? live.label ?? t("Working") : live.state === 'failed' ? live.label ?? t("Last reply failed") : t("Idle")}</strong>
        {!needs && live.state !== 'failed' && Object.values(state).every(value => value === 'ready') && <span>{t("Nothing needs you")}</span>}
      </div>
      {state.memory === 'error' && retry(t("Pending memories are temporarily unavailable."))}
      {state.schedules === 'error' && retry(t("Schedules are temporarily unavailable."))}
      {approvals.map(item => <div className="cete_agent_approval" key={item.id}>
        <ApprovalCard item={item} bot={bot} here={false} decide={decide} onOpen={() => openConversation(item.targetId, item.sessionId)} />
      </div>)}
      {failures.map(item => problem('failed' + item.sessionId, t("Last reply failed"), t("View"), () => openConversation(item.targetId, item.legacy ? undefined : item.sessionId)))}
      {paused.map(task => problem(task.id, t("Task paused: {name}", { name: displayTaskObjective(task.objective) }), t("View"), () => openConversation(task.conversationId, task.sessionId)))}
      {pending ? problem('memory', t("Memories waiting for you: {count}", { count: pending }), t("View"), () => setTab('memory')) : null}
      {next && <button type="button" className="cete_agent_row" onClick={() => setTab('schedule')}>
        <Icon name="clock" size={16} /><span><strong>{t("Next run: {name}", { name: next.name })}</strong></span>
        <time>{formatTime(next.nextAtMs)}</time>
      </button>}
    </SettingGroup>
    <SettingGroup title={t("Recent work")}>
      {work.map(item => <button type="button" className="cete_agent_row" key={item.icon + item.id} onClick={item.open}>
        <Icon name={item.icon} size={16} />
        <span><strong title={item.title}>{item.title}</strong>{item.note && <small data-tone={item.tone} title={item.note}>{item.note}</small>}</span>
        <time>{formatTime(item.at)}</time>
      </button>)}
      {state.tasks === 'error' && retry(t("Task history is temporarily unavailable."))}
      {!work.length && state.tasks === 'loading' && <Empty>{t("Loading…")}</Empty>}
      {!work.length && state.tasks === 'ready' && <Empty>{t("No work yet. Send a message to start.")}</Empty>}
    </SettingGroup>
    {(files.length > 0 || filesIncomplete) && <SettingGroup title={t("Files changed lately")}>
      {filesIncomplete && retry(t("Some sessions are unavailable. The file list may be incomplete."))}
      {files.map(file => <button type="button" className="cete_agent_row" key={file.key} title={[file.project, file.folder, file.file].filter(Boolean).join(' · ')}
        onClick={() => openConversation(file.targetId, file.sessionId)}>
        <FileIcon path={file.file} size={18} />
        <span><strong>{file.file.split(/[\\/]/).at(-1)}</strong><small>{[file.folder, file.place].filter(Boolean).join(' · ')}</small></span>
        <em className="cete_agent_delta">{file.kind === 'delete' ? t("Deleted") : <>{file.added > 0 && <ins>+{file.added}</ins>} {file.removed > 0 && <del>−{file.removed}</del>}</>}</em>
        <time>{formatTime(file.at)}</time>
      </button>)}
    </SettingGroup>}
    {rooms.length > 0 && <SettingGroup title={t("agent::Rooms")}>
      <div className="cete_agent_rooms">
        <span>{rooms.map(room => <button type="button" key={room.id} onClick={() => openConversation(room.id)}>
          {avatarFor(room, 18)}{displayRosterName(room)}
        </button>)}</span>
      </div>
    </SettingGroup>}
  </>
}
