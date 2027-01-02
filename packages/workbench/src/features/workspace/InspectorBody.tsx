import { sessionWorkspace } from '@cete/contracts/sessions/workspace.ts'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { inspectorPath, type ReviewList, type TerminalEntry } from '@cete/contracts/desktop.ts'
import type { PublicBotRecord } from '@cete/contracts/types.ts'
import { fetchJson } from '../../api/http.ts'
import type { WorkspaceLinks } from '../../components/markdown/markdown.tsx'
import { FileLabel } from '../../components/ui/FileIcon.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { Empty } from '../../components/ui/ui.tsx'
import { displayError, t } from '../../i18n/index.ts'
import { ToolSteps } from '../conversation/chatParts.tsx'
import { WorkspaceFiles } from '../conversation/ConversationPanel.tsx'
import type { Conversation } from '../conversation/useRunStream.ts'
import type { WorkSessions } from '../sessions/useWorkSessions.ts'
import type { ConversationTasks } from '../tasks/BackgroundTasks.tsx'
import { RoomTasks } from '../tasks/RoomTasks.tsx'
import { readDiff } from './diffText.ts'
import { ChangeCard, DiffLine } from './FileChanges.tsx'
import type { Section } from './useInspector.ts'
import { SideQuestion } from './SideQuestion.tsx'
import type { SideQuestions } from './useSideQuestion.ts'

interface Props {
  target: string
  bot: PublicBotRecord
  sessions: WorkSessions
  workspace?: WorkspaceLinks
  waitingCalls: ReadonlySet<string>
  section: Section
  conversation: Conversation
  side: SideQuestions
  tasks: ConversationTasks
  focusTask?: string
  stop: (id: string) => Promise<void>
  edit: () => void
  children: ReactNode
}

function useInspection<T>(query: string, shouldPoll?: (data: T | undefined) => boolean) {
  const [state, setState] = useState<{ query: string; data?: T; error?: string }>()
  const pollRef = useRef(shouldPoll)
  pollRef.current = shouldPoll
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let timer: number | undefined
    async function load() {
      let latest: T | undefined
      try {
        latest = await fetchJson<T>(inspectorPath + '?' + query, { signal })
        if (!signal.aborted) setState({ query, data: latest })
      } catch (err) {
        if (!signal.aborted) setState({ query, error: displayError(err) })
      }
      if (pollRef.current && !signal.aborted && !document.hidden && pollRef.current(latest)) {
        timer = window.setTimeout(load, 850)
      }
    }
    const onVisible = () => {
      if (!document.hidden && pollRef.current && !signal.aborted) {
        window.clearTimeout(timer)
        void load()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    void load()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [query])
  return { ...(state?.query === query && state) }
}

function Diff({ query }: { query: string }) {
  const { data, error } = useInspection<{ diff: string }>(query)
  if (error) return <Notice tone="error">{error}</Notice>
  if (!data) return <span className="cete_spinner" />
  return <div className="cete_diff" data-wrap="true">{readDiff(data.diff).map((row, index) => row.kind === 'note'
    ? <div key={index} className="cete_diff_note">{row.text}</div> : <DiffLine key={index} row={row} />)}</div>
}

function HeadFile({ query, file }: { query: string; file: string }) {
  const [open, setOpen] = useState(false)
  return <section className="cete_review_file">
    <button type="button" className="cete_change_entry" aria-expanded={open} onClick={() => setOpen(!open)}>
      <Icon name={open ? 'chevronDown' : 'chevronRight'} size={12} /><FileLabel path={file} />
    </button>
    {open && <Diff query={query + '&file=' + encodeURIComponent(file)} />}
  </section>
}

function HeadReview({ query }: { query: string }) {
  const { data, error } = useInspection<ReviewList>(query)
  return <>
    {error ? <Notice tone="error">{error}</Notice> : !data ? <span className="cete_spinner" /> : <>
      {(data.skipped > 0 || data.truncated) && <Notice>{t("Some files are too large, protected or unavailable. Only inspected text files are shown.")}</Notice>}
      {data.files.length ? <div className="cete_review_files">{data.files.map(file => <HeadFile key={file} query={query} file={file} />)}</div>
        : <Empty lead={<Icon name="check" size={20} />}>{t("No changes to show")}</Empty>}
    </>}
  </>
}

function CommandLog({ query, stop }: { query: string; stop: Props['stop'] }) {
  const { data, error } = useInspection<TerminalEntry[]>(query + '&tab=terminal', items => Boolean(items?.some(entry => entry.running)))
  return <>
    {error ? <Notice tone="error">{error}</Notice> : !data ? <span className="cete_spinner" /> :
      !data.length ? <Empty lead={<Icon name="terminal" size={20} />}>{t("No commands in this session since startup.")}</Empty> :
      data.map(entry => <section className="cete_console_entry" key={entry.id}>
        <header data-state={entry.running ? 'running' : entry.exitCode === 0 ? 'done' : 'failed'}>
          {entry.running ? <span className="cete_spinner" /> : <Icon name={entry.exitCode === 0 ? 'check' : 'close'} size={13} strokeWidth={2.2} />}
          <code title={entry.command}>{entry.command}</code>
          {entry.running ? <button className="cete_btn cete_btn_sm" type="button" onClick={() => void stop(entry.id)}>{t("Stop")}</button>
            : entry.exitCode !== 0 && <small>{t("Exit code {code}", { code: entry.exitCode ?? '—' })}</small>}
        </header>
        <pre>{entry.output || (entry.running ? t("Running") : t("No output"))}</pre>
      </section>)}
  </>
}

function Review({ query, children }: { query: string; children: ReactNode }) {
  const [source, setSource] = useState<'turn' | 'head'>('turn')
  const [version, setVersion] = useState(0)
  return <>
    <div className="cete_inspector_bar">
      <Tabs<'turn' | 'head'> kind="choice" label={t("Review source")} value={source} onChange={setSource}
        items={[{ id: 'turn', label: t("This turn") }, { id: 'head', label: t("Compare with HEAD") }]} />
      {source === 'head' && <button type="button" className="cete_icon_btn" title={t("Refresh")} aria-label={t("Refresh")} onClick={() => setVersion(v => v + 1)}>
        <Icon name="refresh" size={15} /></button>}
    </div>
    {source === 'head' ? <HeadReview key={version} query={query} /> : children}
  </>
}

export function InspectorBody({ target, sessions, section, workspace, waitingCalls, conversation, side, tasks, focusTask, stop, edit, children, bot }: Props) {
  const { messages, drafts } = conversation
  const session = sessions.active
  const sessionId = sessions.workspaceId
  const folders = sessionWorkspace(bot, session)
  const query = new URLSearchParams({ target, session: sessionId ?? '' }).toString()
  const lastUserIdx = messages.findLastIndex(m => m.role === 'user')
  const turn = lastUserIdx >= 0 ? messages.slice(lastUserIdx) : []
  const changes = turn.filter(m => m.changes?.length)
  const work = [...messages, ...drafts].flatMap(m => m.steps ?? []).filter(step => step.name === 'subagent')
  const idle = !tasks.error && tasks.page?.tasks.length === 0
  return <div className="cete_side_body" key={section} data-section={section}>
    {section === 'activity' && children}
    {section === 'files' && <WorkspaceFiles key={[folders.cwd, ...folders.extraCwds].join('\n')}
      id={target} sessionId={sessionId} edit={edit} />}
    {section === 'review' && <Review key={folders.cwd} query={query}>
      {changes.length ? changes.map(m => <ChangeCard key={m.id} message={m.id} changes={m.changes!} target={target} />)
        : <Empty lead={<Icon name="check" size={20} />}>{t("No recorded changes this turn")}</Empty>}
    </Review>}
    {section === 'commands' && (session?.draft ? <Empty lead={<Icon name="terminal" size={20} />}>{t("No commands in this session since startup.")}</Empty>
      : <CommandLog query={query} stop={stop} />)}
    {section === 'tasks' && <>
      {!idle && <RoomTasks key={focusTask} initialTask={focusTask} room={bot.kind === 'room'} id={target} state={tasks} />}
      {work.length > 0 && <>
        <div className="cete_inspector_heading"><strong>{t("Subagent")}</strong></div>
        <ToolSteps workspace={workspace} waitingCalls={waitingCalls} steps={work} live={!!drafts.length} />
      </>}
      {idle && !work.length && <Empty lead={<Icon name="plan" size={20} />}>{bot.kind === 'room' ? t("Use + in the room to assign background work and track it here.") : t("No tasks here yet")}</Empty>}
    </>}
    {section === 'question' && <SideQuestion row={session} bot={bot} latest={messages.at(-1)} side={side} workspace={workspace} />}
  </div>
}
