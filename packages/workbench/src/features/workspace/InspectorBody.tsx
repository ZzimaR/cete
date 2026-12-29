import { useEffect, useState, type ReactNode } from 'react'
import { inspectorPath, type ReviewList, type TerminalEntry } from '@cete/contracts/desktop.ts'
import type { PublicBotRecord } from '@cete/contracts/types.ts'
import { fetchJson } from '../../api/http.ts'
import type { WorkspaceLinks } from '../../components/markdown/markdown.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { Empty } from '../../components/ui/ui.tsx'
import { t } from '../../i18n/index.ts'
import { ToolSteps } from '../conversation/chatParts.tsx'
import { WorkspaceFiles } from '../conversation/ConversationPanel.tsx'
import type { Conversation } from '../conversation/useRunStream.ts'
import type { WorkSessions } from '../sessions/useWorkSessions.ts'
import type { ConversationTasks } from '../tasks/BackgroundTasks.tsx'
import { RoomTasks } from '../tasks/RoomTasks.tsx'
import { ChangeCard } from './FileChanges.tsx'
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
  stop: (id: string) => Promise<void>
  edit: () => void
  children: ReactNode
}

function useInspection<T>(query: string, poll = false) {
  const [state, setState] = useState<{ query: string; data?: T; error?: string }>()
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let timer: number | undefined
    async function load() {
      try {
        const data = await fetchJson<T>(inspectorPath + '?' + query, { signal })
        if (!signal.aborted) setState({ query, data })
      } catch (err) {
        if (!signal.aborted) setState({ query, error: String(err) })
      }
      if (poll && !signal.aborted) timer = window.setTimeout(load, 850)
    }
    void load()
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [query, revision, poll])
  return { ...(state?.query === query && state), refresh: () => setRevision(v => v + 1) }
}

function Diff({ query }: { query: string }) {
  const { data, error } = useInspection<{ diff: string }>(query)
  if (error) return <Notice tone="error">{error}</Notice>
  if (!data) return <span className="cete_spinner" />
  return <pre className="cete_review_code">{data.diff.split('\n').map((line, index) =>
    <span key={index} data-mark={line[0]}>{line + '\n'}</span>)}</pre>
}

function HeadReview({ query }: { query: string }) {
  const { data, error, refresh } = useInspection<ReviewList>(query)
  const [selected, setSelected] = useState('')
  return <>
    <div className="cete_inspector_heading"><strong>{t("工作区与 HEAD")}</strong>
      <button type="button" className="cete_icon_btn" title={t("刷新")} onClick={() => { setSelected(''); refresh() }}>
        <Icon name="refresh" size={15} /></button>
    </div>
    {error ? <Notice tone="error">{error}</Notice> : !data ? <span className="cete_spinner" /> : <>
      {(data.skipped > 0 || data.truncated) && <Notice>{t("部分文件过大、受保护或无法比较，仅显示已检查的文本文件。")}</Notice>}
      {!data.files.length && <Empty>{t("没有可显示的文件改动")}</Empty>}
      {data.files.map(file => <div key={file}>
        <button type="button" className="cete_change_entry" aria-expanded={selected === file}
          onClick={() => setSelected(prev => prev === file ? '' : file)}>
          <Icon name={selected === file ? 'chevronDown' : 'chevronRight'} size={14} /><bdi title={file}>{file}</bdi>
        </button>
        {selected === file && <Diff query={query + '&file=' + encodeURIComponent(file)} />}
      </div>)}
    </>}
  </>
}

function Terminal({ query, stop }: { query: string; stop: Props['stop'] }) {
  const { data, error } = useInspection<TerminalEntry[]>(query + '&tab=terminal', true)
  return <>
    <div className="cete_inspector_heading"><strong>{t("最近的命令")}</strong></div>
    {error ? <Notice tone="error">{error}</Notice> : !data ? <span className="cete_spinner" /> :
      !data.length ? <Empty lead={<Icon name="terminal" />}>{t("本次启动后，这个会话还没有运行命令。")}</Empty> :
      data.map(entry => <section className="cete_console_entry" key={entry.id}>
        <div className="cete_inspector_heading"><code>{entry.command}</code>
          {entry.running ? <button className="cete_btn cete_btn_sm" type="button" onClick={() => void stop(entry.id)}>{t("停止")}</button>
            : <small>{t("退出码 {code}", { code: entry.exitCode ?? '—' })}</small>}</div>
        <pre>{entry.output || (entry.running ? t("运行中") : t("无输出"))}</pre>
      </section>)}
  </>
}

export function InspectorBody({ target, sessions, section, workspace, waitingCalls, conversation, side, tasks, stop, edit, children, bot }: Props) {
  const [source, setSource] = useState<'turn' | 'head'>('turn')
  const { messages, drafts } = conversation
  const session = sessions.active
  const sessionId = session?.projectSource ?? sessions.scope.sessionId
  const query = new URLSearchParams({ target, session: sessionId ?? '' }).toString()
  const turn = messages.slice(messages.findLastIndex(m => m.role === 'user'))
  const changes = turn.filter(m => m.changes?.length)
  const work = [...messages, ...drafts].flatMap(m => m.steps ?? []).filter(step => step.name === 'subagent')
  return <div className="cete_side_body" key={section}>
    {section === 'activity' && children}
    {section === 'files' && <WorkspaceFiles id={target} sessionId={sessionId} edit={edit} />}
    {section === 'review' && <>
      <Tabs<'turn' | 'head'> kind="choice" fill label={t("审查来源")} value={source} onChange={setSource}
        items={[{ id: 'turn', label: t("本轮改动") }, { id: 'head', label: t("与 HEAD 比较") }]} />
      {source === 'head' ? <HeadReview query={query} /> : changes.length ? changes.map(m =>
        <ChangeCard key={m.id} message={m.id} changes={m.changes!} target={target} />)
        : <Empty>{t("本轮没有记录到文件改动")}</Empty>}
    </>}
    {section === 'terminal' && (session?.draft ? <Empty>{t("本次启动后，这个会话还没有运行命令。")}</Empty>
      : <Terminal query={query} stop={stop} />)}
    {section === 'tasks' && <>
      <RoomTasks room={bot.kind === 'room'} id={target} state={tasks} />
      <div className="cete_inspector_heading"><strong>{t("子智能体")}</strong><small>{work.length}</small></div>
      {work.length ? <ToolSteps workspace={workspace} waitingCalls={waitingCalls} steps={work} live={!!drafts.length} /> : <Empty>{t("当前会话暂无子任务")}</Empty>}
    </>}
    {section === 'question' && <SideQuestion row={session} bot={bot} latest={messages.at(-1)} side={side} workspace={workspace} />}
  </div>
}
