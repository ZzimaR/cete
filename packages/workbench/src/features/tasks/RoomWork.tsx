import { Notice } from '../../components/ui/Notice.tsx'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CollabTaskRecord as Task } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { getLocale, t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { Empty } from '../../components/ui/ui.tsx'
import { MemberChip } from '../../components/markdown/markdown.tsx'
import { GuidanceForm, type ConversationTasks } from './BackgroundTasks.tsx'
import { TaskQuestion } from './TaskQuestion.tsx'
import { TaskText } from './TaskText.tsx'
import { canResumeRepair, resumeLabel, TaskTimeline, taskStatus } from './TaskProgress.tsx'
import { FlowGraph, subject } from './FlowGraph.tsx'
import { taskFlows } from './taskFlow.ts'
import { isActiveTask } from './useTaskCenter.ts'

interface Props {
  id: string
  state: ConversationTasks
  onJump: (task: Task) => void
}

// Only simplify the collapsed preview. Opening a delivery still renders the original text.
function resultPreview(result?: string) {
  return result?.slice(0, 240).replace(/^\s*(?:#{1,6}|[-*+])\s+/gm, '')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1').replace(/\s+/g, ' ').trim().slice(0, 90)
}

function Inspect({ task, state, tasks, onJump, onFlow }: Omit<Props, 'id'> & {
  task: Task; tasks: Task[]; onFlow?: (task: Task) => void
}) {
  const panel = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const question = panel.current?.querySelector('.cete_question')
    const viewport = question?.closest('.cete_work')
    if (!question || !viewport) return
    // Keep the reply controls in view when the flow graph reflows on small screens.
    const reveal = () => {
      const card = question.getBoundingClientRect()
      const view = viewport.getBoundingClientRect()
      if (card.bottom > view.bottom && card.top >= view.top) {
        viewport.scrollTop += Math.min(card.top - view.top, card.bottom - view.bottom + 8)
      }
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(question)
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [task.question?.id])
  const [steer, setSteer] = useState(false)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const busy = state.pending.has(task.id)
  const active = isActiveTask(task) && !task.question
  async function change(action: 'toggle' | 'steer') {
    setError('')
    try {
      if (await state.change(task, action, draft) && action === 'steer') {
        setSteer(false)
        setDraft('')
      }
    } catch (e) { setError(String(e)) }
  }
  return <div ref={panel} className="cete_inspect_task">
    {task.question && <TaskQuestion key={task.question.id} task={task} refresh={state.refresh} reply={state.reply(task.question.id)} />}
    {error && <Notice tone="error">{error}</Notice>}
    {task.error && <Notice tone="error">{t(task.error)}</Notice>}
    <div className="cete_work_actions">
      {onFlow && <button className="cete_btn cete_btn_sm" type="button" onClick={() => onFlow(task)}><Icon name="relay" size={13} />{t("查看流程")}</button>}
      {task.status === 'completed' && task.result && !task.resultMore && <a className="cete_btn cete_btn_sm"
        href={ceteApi.taskTextDownloadUrl({ id: task.id, conversationId: task.conversationId, field: 'result' })}
        download={task.id + '.txt'}><Icon name="arrowDown" size={13} />{t("下载正文")}</a>}
      {task.status === 'completed' && task.postResultToConversation !== false &&
        <button type="button" className="cete_btn cete_btn_sm" onClick={() => onJump(task)}><Icon name="cornerDownRight" size={13} />{t("定位群消息")}</button>}
      {active && !(steer && task.status === 'paused') && (task.status === 'running' || task.status === 'paused' || task.reviewPhase) &&
        <button type="button" className={canResumeRepair(task) || (task.status === 'paused' && task.reviewPhase === 'review') ? "cete_btn cete_btn_sm cete_btn_primary" : "cete_btn cete_btn_sm"} disabled={busy} onClick={() => void change('toggle')}>
          {task.status === 'paused' ? resumeLabel(task) : t("暂停")}
        </button>}
      {active && !steer && <button type="button" className="cete_btn cete_btn_sm" onClick={() => setSteer(true)}>{t("补充指令")}</button>}
    </div>
    {steer && <GuidanceForm recipient={task} draft={draft} setDraft={setDraft} active={active} busy={busy}
      onDismiss={() => setSteer(false)} onSubmit={() => void change('steer')} />}
    {task.result && <details className="cete_work_text">
      <summary><Icon name="chevronRight" size={14} />{task.outdatedBasis ? t("历史交付 · 请核实最新群决定") : t("交付内容")}</summary>
      <TaskText id={task.id} conversationId={task.conversationId} field="result" outdated={task.outdatedBasis} text={task.result} more={task.resultMore} />
    </details>}
    <details className="cete_work_text">
      <summary><Icon name="chevronRight" size={14} />{t("任务要求")}</summary>
      <TaskText id={task.id} conversationId={task.conversationId} field="objective" text={task.objective} more={task.objectiveMore} />
    </details>
    <TaskTimeline task={task} tasks={new Map(tasks.map(item => [item.id, item]))} />
  </div>
}

function Heading({ title, refresh, error }: { title: string; refresh: () => void; error?: string }) {
  return <>
    <div className="cete_inspector_heading"><strong>{title}</strong>
      <button type="button" className="cete_icon_btn" aria-label={t("刷新本群任务")} onClick={refresh}><Icon name="refresh" size={14} /></button>
    </div>
    {error && <Notice tone="error">{error}</Notice>}
  </>
}

export function RoomFlow({ id, state, target, setTarget, onJump }: Props & { target?: string; setTarget: (id: string) => void }) {
  const [extra, setExtra] = useState<Task[]>([])
  const [error, setError] = useState('')
  const [revision, reload] = useState(0)
  const recent = state.page?.tasks ?? []
  const rows = new Map(recent.map(task => [task.id, task]))
  for (const task of extra) if (!rows.has(task.id)) rows.set(task.id, task)
  const flows = taskFlows([...rows.values()], id)
  const flow = (target ? flows.find(group => group.some(task => task.id === target)) : flows[0]) ?? []
  const selected = flow.find(task => task.id === target) ?? flow.find(isActiveTask) ?? flow[0]
  const requested = target ?? selected?.id
  const chain = recent.find(task => task.id === requested)?.chainId
  const missing = !!target && !recent.some(task => task.id === target)
  // Restore older links on demand without adding another poll for live progress.
  useEffect(() => {
    if (!requested) return
    let stopped = false
    async function load() {
      setError('')
      const found = missing ? (await ceteApi.listTasks({ conversationId: id, sessionId: state.sessionId, taskId: requested })).tasks
        .find(task => task.id === requested && task.conversationId === id) : undefined
      if (stopped) return
      const chainId = found?.chainId ?? chain
      const tasks = chainId ? (await ceteApi.listTasks({ conversationId: id, sessionId: state.sessionId, chainId, limit: 200 })).tasks : []
      if (stopped) return
      if (missing && !found) setError(t("此任务已不在当前群聊。"))
      setExtra([...(found ? [found] : []), ...tasks].filter(task => task.conversationId === id && task.mode === 'async'))
    }
    void load().catch(e => { if (!stopped) setError(String(e)) })
    return () => { stopped = true }
  }, [chain, id, state.sessionId, missing, requested, revision])
  if (!selected && !error && !state.error && state.page && !target) return <Empty lead={<Icon name="plan" size={20} />}>{t("本群还没有后台任务。")}</Empty>
  return <>
    <Heading title={t("协作流程")} refresh={() => { state.refresh(); reload(n => n + 1) }} error={error || state.error} />
    {(flows.length > 1 || (!flow.length && flows.length > 0)) && <select aria-label={t("切换流程")} className="cete_flow_select" value={flows.indexOf(flow)}
      onChange={e => setTarget(flows[Number(e.target.value)]![0]!.id)}>
      {!flow.length && <option disabled value={-1}>{t("切换流程")}</option>}
      {flows.map((group, index) => <option key={group[0]!.id} value={index}>
        {subject(group.at(-1)!).slice(0, 50)} · {group.length}
      </option>)}
    </select>}
    {state.page?.truncated && <span className="cete_hint">{t("任务较多，已优先显示运行中的任务。")}</span>}
    {selected ? <>
      <div className="cete_flow_count">
        <span>{t("已完成 {done}/{count}", { done: flow.filter(task => task.status === 'completed').length, count: flow.length })}</span>
        <div style={{ gap: flow.length > 32 ? 0 : undefined }}>{flow.map(task => <i key={task.id} data-status={task.status} />)}</div>
      </div>
      <FlowGraph tasks={flow} selected={selected} onSelect={setTarget} />
      {!selected.question && <div className="cete_focus_heading">{subject(selected)}</div>}
      <Inspect key={selected.id} task={selected} tasks={flow} state={state} onJump={onJump} />
    </> : !error && <span className="cete_hint">{t("加载任务列表…")}</span>}
  </>
}

export function RoomResults({ id, state, onJump, onFlow }: Props & { onFlow: (task: Task) => void }) {
  const [open, setOpen] = useState<string>()
  const expandedCard = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const card = expandedCard.current
    if (!card || !card.parentElement) return
    const view = card.parentElement
    const rect = card.getBoundingClientRect()
    const bounds = view.getBoundingClientRect()
    if (rect.top < bounds.top || rect.bottom > bounds.bottom) {
      card.scrollIntoView({ block: rect.height + 24 > bounds.height ? 'start' : 'nearest' })
    }
  }, [open])
  const [entries, setEntries] = useState<Task[]>([])
  const [more, setMore] = useState(false)
  const [before, setBefore] = useState('')
  const [revision, reload] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const recent = state.page?.tasks ?? []
  const completed = recent.filter(task => task.status === 'completed')
  const signature = before ? '' : completed.map(task => task.id).join(',')
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    void ceteApi.results(id, before, controller.signal, state.sessionId).then(page => {
      if (controller.signal.aborted) return
      setEntries(prev => [...(before ? prev : []), ...page.tasks.filter(task =>
        task.conversationId === id && task.mode === 'async' && task.status === 'completed')])
      setMore(page.more)
    }).catch(e => { if (!controller.signal.aborted) setError(String(e)) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [id, state.sessionId, before, revision, signature])
  const data = new Map(entries.map(task => [task.id, task]))
  for (const task of recent) {
    const latest = task.status === 'completed' && (data.has(task.id) || !entries.length ||
      (task.completedAtMs ?? task.updatedAtMs) > (entries[0]!.completedAtMs ?? entries[0]!.updatedAtMs))
    if (latest || (task.reviewPhase === 'review' && isActiveTask(task))) data.set(task.id, task)
    else data.delete(task.id)
  }
  const tasks = [...data.values()].sort((a, b) => Number(isActiveTask(b)) - Number(isActiveTask(a))
    || (b.completedAtMs ?? b.updatedAtMs) - (a.completedAtMs ?? a.updatedAtMs))
  if (!tasks.length && !error && !state.error && !loading) return <Empty lead={<Icon name="book" size={20} />}>{t("交稿或完成后台任务后，成果会出现在这里。")}</Empty>
  return <>
    <Heading title={t("交付成果")} refresh={() => { state.refresh(); setBefore(''); reload(n => n + 1) }} error={error || state.error} />
    {!tasks.length && loading && <span className="cete_hint">{t("加载中…")}</span>}
    {tasks.map(task => {
      const expanded = open === task.id
      const acceptance = task.acceptance
      const count = acceptance?.reviews?.filter(review => !review.interrupted).length ?? 0
      const version = task.reviewPhase === 'review' ? count + 1 : count
      const findings = acceptance?.reviews?.at(-1)?.findings
      const file = acceptance?.checks?.files[0]
      const preview = task.reviewPhase === 'review' && acceptance?.reviewer
        ? t("由 {name} 验收", { name: acceptance.reviewer.name }) : subject(task)
      return <article key={task.id} className="cete_product" data-open={expanded} ref={expanded ? expandedCard : null}>
        <div className="cete_product_head">
          <button type="button" aria-expanded={expanded} className="cete_product_toggle" onClick={() => setOpen(expanded ? undefined : task.id)}>
            <Icon name={file ? 'file' : 'book'} size={16} /><strong title={subject(task)}>{subject(task)}</strong>
            <Icon name={expanded ? 'chevronDown' : 'chevronRight'} size={14} />
          </button>
          <span className="cete_product_owner"><MemberChip id={task.ownerId} name={task.ownerName} />
            {version > 0 && <small>{t("第 {count} 版", { count: version })}</small>}
            <span className="cete_task_status" data-status={task.status}>{taskStatus(task)}</span>
          </span>
          <span className="cete_product_meta">
            <small title={file}>{task.outdatedBasis ? t("历史交付 · 请核实最新群决定") : file || resultPreview(task.result) || preview}</small>
            {task.status === 'completed' && findings?.length ? <small>{t("{count} 项通过", { count: findings.length })}</small> : null}
            <time>{new Date(task.completedAtMs ?? task.updatedAtMs).toLocaleDateString(getLocale() === 'en' ? 'en-GB' : 'zh-CN',
              { month: 'numeric', day: 'numeric' })}</time>
          </span>
        </div>
        {expanded && <div className="cete_product_body">
          <Inspect state={state} task={task} tasks={recent} onJump={onJump} onFlow={onFlow} />
        </div>}
      </article>
    })}
    {more && !loading && <button type="button" className="cete_btn cete_btn_sm" onClick={() => {
      if (error) reload(n => n + 1)
      else setBefore(entries.at(-1)?.id ?? '')
    }}>{error ? t("重试") : t("加载更早的成果")}</button>}
  </>
}
