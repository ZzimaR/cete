import { localize, t } from './i18n.ts'
import { useEffect, useRef, useState } from 'react'
import type { HistorySearchHit, MessageRecord, PublicBotRecord, ScheduledTask, SkillRecord } from '../shared/types.ts'
import { ceteApi } from './api.ts'
import { ConfirmDialog } from './ConfirmDialog.tsx'
import { Icon } from './icons.tsx'
import { CeteSelect } from './ui.tsx'
import { legacySessionId, type SessionListItem } from '../shared/sessions/catalog.ts'

export type WorkspaceTool = 'search' | 'memory' | 'schedule' | 'host'

const TITLES: Record<WorkspaceTool, string> = localize({
  search: '搜索历史消息',
  memory: '管理记忆',
  schedule: '定时任务与运行记录',
  host: '宿主工具',
})

type Props = {
  tool: WorkspaceTool
  current?: PublicBotRecord | null
  hostReady?: boolean
  showSubagents?: boolean
  onFillExample?: (text: string) => void
  bots: PublicBotRecord[]
  skills?: SkillRecord[]
  onClose: () => void
  onEditBot: (bot: PublicBotRecord) => void
  onSelect: (botId: string, sessionId?: string) => void
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function WorkspaceTools(props: Props) {
  const { onClose, tool } = props
  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [onClose])

  return (
    <div className="cete_backdrop" onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <section className="cete_modal cete_workspace_modal" role="dialog" aria-modal="true" aria-labelledby="cete_workspace_tool_title">
        <div className="cete_modal_head">
          <div className="cete_modal_title" id="cete_workspace_tool_title">{window.ceteDesktop && tool === 'host' ? t("工作区工具") : TITLES[tool]}</div>
          <button className="cete_icon_btn" autoFocus onClick={onClose} title={t("关闭")}><Icon name="close" size={16} /></button>
        </div>
        <div className="cete_modal_body">
          {tool === 'search' ? <HistorySearch bots={props.bots} onSelect={props.onSelect} /> : null}
          {tool === 'memory' ? <MemoryIndex {...props} /> : null}
          {tool === 'schedule' ? <ScheduleEditor bots={props.bots} skills={props.skills ?? []} onSelect={props.onSelect} /> : null}
          {tool === 'host' ? <HostTools key={props.current?.id} {...props} /> : null}
        </div>
      </section>
    </div>
  )
}

type SearchResult = HistorySearchHit & { sessionTitle?: string }

export function HistorySearch({ bots, onSelect, initialQuery = '', onQueryChange }: Pick<Props, 'bots' | 'onSelect'> & {
  initialQuery?: string
  onQueryChange?: (value: string) => void
}) {
  const [query, setQuery] = useState(initialQuery)
  const [hits, setHits] = useState<SearchResult[] | null>(null)
  const [preview, setPreview] = useState<{ hit: SearchResult; messages: MessageRecord[] } | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const active = useRef(false)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  const search = async () => {
    const text = query.trim()
    const results: SearchResult[] = []
    const queue = [...bots]
    const worker = async () => {
      while (active.current && queue.length) {
        const target = queue.shift()!
        const sessions = await ceteApi.listSessions(target.id)
        for (const session of sessions) {
          if (!active.current) return
          if (session.messageCount === 0) continue
          const matches = await ceteApi.searchHistory(text, target.id, session.id)
          results.push(...matches.map(hit => ({ ...hit, sessionTitle: session.title || t("原有会话") })))
          results.sort((a, b) => b.timestampMs - a.timestampMs || b.seq - a.seq)
          if (results.length > 50) results.length = 50
        }
      }
    }
    await Promise.all(Array.from({ length: 3 }, worker))
    if (active.current) setHits(results)
  }
  const run = async (action: () => Promise<void>) => {
    setPending(true)
    setError('')
    try { await action() } catch (err) { setError(message(err)) }
    finally { setPending(false) }
  }
  return (
    <>
      <form className="cete_workspace_actions" onSubmit={event => {
        event.preventDefault()
        setPreview(null)
        if (!pending && query.trim()) void run(search)
      }}>
        <input autoFocus className="cete_input" aria-label={t("搜索消息正文")} maxLength={200} value={query}
          onChange={event => { setQuery(event.target.value); onQueryChange?.(event.target.value) }} placeholder={t("搜索消息正文")} />
        <button className="cete_btn" disabled={pending || !query.trim()}>{t("搜索")}</button>
      </form>
      {error ? <div role="alert" className="cete_modal_error">{error}</div> : null}
      {preview ? (
        <div className="cete_cfg_card">
          <div className="cete_cfg_head">
            <strong>{preview.hit.botName} · {preview.hit.sessionTitle} · {t("消息上下文")}</strong>
            <button className="cete_btn" onClick={() => onSelect(preview.hit.botId, preview.hit.sessionId)}>{t("打开会话")}</button>
          </div>
          {preview.messages.map(item => (
            <p className="cete_history_excerpt" key={item.id}>
              <strong>{item.senderName ?? (item.role === 'user' ? t("用户") : preview.hit.botName)}</strong> · {item.text}
            </p>
          ))}
        </div>
      ) : null}
      {hits?.length === 0 ? <p className="cete_hint">{t("没有匹配消息。")}</p> : null}
      {hits?.map(hit => (
        <button type="button" key={[hit.botId, hit.sessionId, hit.messageId].join(':')} className="cete_workspace_result" disabled={pending} onClick={() => void run(async () => {
          const result = await ceteApi.getMessages(hit.botId, 4, hit.seq + 1, undefined, undefined, hit.sessionId)
          setPreview({ hit, messages: result.messages })
        })}>
          <strong>{hit.botName} · {hit.sessionTitle}</strong><span>{hit.snippet}</span>
        </button>
      ))}
    </>
  )
}

function MemoryIndex({ bots, onEditBot }: Pick<Props, 'bots' | 'onEditBot'>) {
  const rooms = bots.filter(bot => bot.kind === 'room')
  return (
    <>
      <h3>{t("角色记忆（单聊与群聊均生效）")}</h3>
      {bots.filter(bot => bot.kind === 'bot').map(bot => (
        <button type="button" className="cete_workspace_result" key={bot.id} onClick={() => onEditBot(bot)}>
          <strong>{bot.name}</strong><span>{bot.roleMemory?.enabled ? t("已启用") : t("已关闭")}{bot.roleMemory?.content ? t(" · 已保存说明") : ''}</span>
        </button>
      ))}
      <h3>{t("群备忘（群聊共享记忆）")}</h3>
      {rooms.length === 0 ? <p className="cete_hint">{t("还没有群聊。")}</p> : null}
      {rooms.map(room => (
        <button type="button" className="cete_workspace_result" key={room.id} onClick={() => onEditBot(room)}>
          <strong>{room.name}</strong><span>{room.channelMemory?.trim() ? t("有群备忘") : t("暂无备忘")}</span>
        </button>
      ))}
    </>
  )
}

function ScheduleEditor({ bots, skills, onSelect }: Pick<Props, 'bots' | 'onSelect'> & { skills: SkillRecord[] }) {
  const [state, setState] = useState<Awaited<ReturnType<typeof ceteApi.schedules>>>({ tasks: [], runs: [] })
  const [draft, setDraft] = useState<Omit<ScheduledTask, 'id' | 'nextAtMs'> & { id?: string }>({
    name: '', botId: '', prompt: '', skillIds: [], intervalMinutes: 60, cron: '', enabled: true,
  })
  const toggleDraftSkill = (sid: string) => {
    const prev = draft.skillIds ?? []
    setDraft({ ...draft, skillIds: prev.includes(sid) ? prev.filter(x => x !== sid) : [...prev, sid] })
  }
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [removeTarget, setRemoveTarget] = useState<ScheduledTask | null>(null)
  const [sessions, setSessions] = useState<SessionListItem[]>([])
  useEffect(() => {
    let live = true
    setSessions([])
    if (draft.botId) void ceteApi.listSessions(draft.botId).then(rows => {
      if (live) setSessions(rows.filter(row => row.archivedAtMs === undefined))
    }).catch(error => { if (live) setError(message(error)) })
    return () => { live = false }
  }, [draft.botId])
  const destination = draft.sessionId ?? legacySessionId(draft.botId)
  const sessionChoices = sessions.filter(row => row.targetId === draft.botId)
  const unavailable = !sessionChoices.some(row => row.id === destination)
  const reqSeqRef = useRef(0)
  const run = async (input?: Parameters<typeof ceteApi.schedules>[0]) => {
    const seq = ++reqSeqRef.current
    setPending(true)
    setError('')
    try {
      const next = await ceteApi.schedules(input)
      if (seq === reqSeqRef.current) setState(next)
      return true
    } catch (err) {
      if (seq === reqSeqRef.current) setError(message(err))
      return false
    } finally {
      if (seq === reqSeqRef.current) setPending(false)
    }
  }
  useEffect(() => {
    let live = true
    const refresh = () => {
      const seq = ++reqSeqRef.current
      void ceteApi.schedules()
        .then(value => { if (live && seq === reqSeqRef.current) setState(value) })
        .catch(error => { if (live && seq === reqSeqRef.current) setError(message(error)) })
    }
    refresh()
    const timer = window.setInterval(refresh, 6000)
    return () => { live = false; window.clearInterval(timer) }
  }, [])
  return (
    <>
      <p className="cete_hint">{window.ceteDesktop ? t("应用运行期间按间隔或 Cron 执行定时任务，多次错过的执行会合并。")
        : t("宿主运行期间按分钟间隔或 Cron 表达式定时执行（支持最多 4 路并发），错过的多次执行会合并。")}</p>
      <form className="cete_cfg_card" onSubmit={async event => {
        event.preventDefault()
        if (!draft.botId || unavailable) return
        const ok = await run({ action: 'save', task: { ...draft, sessionId: destination, cron: draft.cron?.trim() || undefined } })
        if (ok) setDraft({ name: '', botId: '', prompt: '', skillIds: [], enabled: true, intervalMinutes: 60, cron: '' })
      }}>
        <label className="cete_field">{t("任务名称")}<input className="cete_input" required maxLength={80} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
        <div className="cete_field">
          <span className="cete_label">{t("目标会话")}</span>
          <CeteSelect
            ariaLabel={t("目标会话")}
            placeholder={t("选择角色或团队")}
            value={draft.botId}
            onChange={val => setDraft({ ...draft, botId: val, sessionId: undefined })}
            options={bots.map(bot => ({ value: bot.id, label: bot.name, hint: bot.kind === 'room' ? t("团队") : bot.mode === 'agent' ? 'Agent' : 'Chat' }))}
          />
        </div>
        {draft.botId && <label className="cete_field">{t("每次运行所在的会话")}
          <select className="cete_input" value={destination} onChange={event => setDraft({ ...draft, sessionId: event.target.value })}>
            {unavailable && <option value={destination} disabled>{sessionChoices.length ? t("原会话不可用，请重新选择") : t("正在读取…")}</option>}
            {sessionChoices.map(row => <option key={row.id} value={row.id}>{row.title || t("原有会话")}</option>)}
          </select>
        </label>}
        <label className="cete_field">{t("任务内容")}<textarea className="cete_textarea" required maxLength={8000} value={draft.prompt} onChange={event => setDraft({ ...draft, prompt: event.target.value })} /></label>
        {skills.length > 0 ? (
          <div className="cete_field">
            <span className="cete_label">{t("绑定技能（可选，运行时强制加载并校验权限）")}</span>
            <div className="cete_memory_badges">
              {skills.map(sk => {
                const active = (draft.skillIds ?? []).includes(sk.id)
                return (
                  <button
                    key={sk.id}
                    type="button"
                    className="cete_member_pick"
                    data-active={active}
                    onClick={() => toggleDraftSkill(sk.id)}
                  >
                    <Icon name="sparkle" size={12} />
                    <span>{sk.name}</span>
                  </button>
                )
              })}
            </div>
          </div>
        ) : null}
        <div className="cete_field_grid">
          <label className="cete_field">{t("间隔（分钟，未填 Cron 时生效）")}<input className="cete_input" type="number" min={5} max={43200} disabled={Boolean(draft.cron?.trim())} value={draft.intervalMinutes} onChange={event => setDraft({ ...draft, intervalMinutes: Number(event.target.value) })} /></label>
          <label className="cete_field">{t("Cron 表达式（可选，如 0 9 * * *）")}<input className="cete_input" placeholder={t("留空则按分钟间隔执行")} value={draft.cron ?? ''} onChange={event => setDraft({ ...draft, cron: event.target.value })} /></label>
        </div>
        <label className="cete_member_row"><input type="checkbox" checked={draft.enabled} onChange={event => setDraft({ ...draft, enabled: event.target.checked })} />{t("启用定时执行")}</label>
        <div className="cete_workspace_actions">
          <button className="cete_btn cete_btn_primary" disabled={pending || !draft.botId || unavailable}>{draft.id ? t("保存更改") : t("创建定时任务")}</button>
          {draft.id ? <button type="button" className="cete_btn" onClick={() => setDraft({ name: '', botId: '', prompt: '', skillIds: [], enabled: true, intervalMinutes: 60, cron: '' })}>{t("新建")}</button> : null}
        </div>
      </form>
      {error ? <div className="cete_modal_error" role="alert">{error}</div> : null}
      {state.tasks.map(task => (
        <div className="cete_cfg_card" key={task.id}>
          <strong>{task.name}{task.cron ? ` · Cron ${task.cron}` : ''}</strong>
          {task.skillIds && task.skillIds.length > 0 ? (
            <div className="cete_memory_badges">
              {task.skillIds.map(sid => {
                const sk = skills.find(s => s.id === sid)
                return <span className="cete_chip" key={sid}>✨ {sk ? `${sk.name} (v${sk.version ?? 1})` : `已删除技能(${sid})`}</span>
              })}
            </div>
          ) : null}
          <span className="cete_hint">{task.enabled ? `下次执行 ${new Date(task.nextAtMs).toLocaleString()}` : t("已停用")}</span>
          <div className="cete_workspace_actions">
            <button type="button" className="cete_btn" disabled={pending} onClick={() => setDraft({ ...task, skillIds: task.skillIds ?? [], cron: task.cron ?? '' })}>{t("编辑")}</button>
            <button className="cete_btn" disabled={pending} onClick={() => void run({ action: 'run', id: task.id })}>{t("现在运行")}</button>
            <button type="button" className="cete_btn" disabled={pending} onClick={() => setRemoveTarget(task)}>{t("移除")}</button>
          </div>
        </div>
      ))}
      {removeTarget ? (
        <ConfirmDialog
          title={t("移除定时任务")}
          message={`移除「${removeTarget.name}」的定时配置？已保存的运行记录会保留。`}
          confirmLabel={t("确认移除")}
          busy={pending}
          onConfirm={() => {
            const id = removeTarget.id
            setRemoveTarget(null)
            void run({ action: 'remove', id })
          }}
          onCancel={() => setRemoveTarget(null)}
        />
      ) : null}
      <h3>{t("最近运行")}</h3>
      {state.runs.length === 0 ? <p className="cete_hint">{t("暂时没有运行记录。")}</p> : null}
      {state.runs.map(entry => (
        <div className="cete_cfg_card" key={entry.id}>
          <strong>{entry.taskName} · {{ running: t("运行中"), completed: t("已完成"), partial: t("部分完成"), failed: t("失败"), interrupted: t("已中断") }[entry.status]}</strong>
          <span className="cete_hint">{new Date(entry.startedAtMs).toLocaleString()}</span>
          {entry.detail ? <span>{entry.detail}</span> : null}
          {entry.conversationRunId && bots.some(bot => bot.id === entry.botId) ? <button className="cete_btn" onClick={() => onSelect(entry.botId, entry.sessionId)}>{t("查看会话")}</button> : null}
        </div>
      ))}
    </>
  )
}

function HostTools({ current, hostReady, showSubagents, onFillExample, onEditBot }: Props) {
  const agent = current?.kind === 'bot' ? current : null
  const [search, setSearch] = useState('')
  const [tools, setTools] = useState<Awaited<ReturnType<typeof ceteApi.listHostTools>> | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    void ceteApi.listHostTools(agent?.id).then(value => { if (live) setTools(value) }).catch(error => { if (live) setError(message(error)) })
    return () => { live = false }
  }, [agent?.id])
  const delegation = tools?.filter(tool => tool.name === 'subagent' || tool.name === 'subagent_fork') ?? []
  const permitted = delegation.filter(tool => !tool.denied && !agent?.deniedTools?.includes(tool.name))
  const needsSetup = agent && (agent.mode !== 'agent' || agent.modelConfig.source !== 'dsh')
  const blocked = !current ? t("请选择一个智能体查看")
    : !agent ? t("请在成员的单聊中查看")
    : needsSetup ? t("需使用 DSH 模型和 Agent 模式")
    : !hostReady ? t("宿主服务未就绪")
    : error ? t("工具列表加载失败")
    : !tools ? t("加载中…")
    : !delegation.length ? t("未发现子代理工具")
    : !permitted.length ? t("当前角色已禁用") : ''
  return (
    <>
      {!window.ceteDesktop && <details className="cete_subagent_guide" open={showSubagents}>
        <summary>
          <b>{t("DSH 子代理")}</b>
          <span>{current ? current.name + ' · ' : ''}{blocked || permitted.map(tool => tool.name).join(', ')}</span>
          <Icon name="chevronRight" size={14} />
        </summary>
        {!blocked && <>
          <p>{t("发现工具，执行时仍需检查权限")}</p>
          <p>{t("在单聊中说明要委派的任务。启动成功仅表示已派出，结果以宿主实际返回为准。")}</p>
          <button type="button" className="cete_btn" disabled={!onFillExample}
            onClick={() => onFillExample?.(t("请让 DSH 子代理只读检查当前项目的测试覆盖，列出三处遗漏，不修改文件。"))}>
            {onFillExample ? t("填入示例") : t("已有草稿或任务，稍后再试")}
          </button>
        </>}
        {agent && !needsSetup && hostReady && tools && !delegation.length &&
          <p>{t("请检查 DSH 的 Agent 预设。部分工具只在会话运行时加载，运行后可重新打开这里查看。")}</p>}
        {agent && (needsSetup || (delegation.length > 0 && !permitted.length)) &&
          <button type="button" className="cete_btn" onClick={() => onEditBot(agent)}>{t("编辑智能体")}</button>}
        <p>{t("要让 Cete 群成员协作，请在群聊输入框的「＋」菜单选「后台并行」。")}</p>
      </details>}
      <p>{window.ceteDesktop ? t("在角色的高级设置里调整工具权限。每次修改文件前都需要确认。") : t("在 DSH 配置外部插件或 MCP 应用。Agent 使用宿主实际下发的工具，并遵循该会话的权限和审批设置。")}</p>
      {error ? <p role="alert" className="cete_modal_error">{error}</p> : null}
      {tools?.length === 0 ? <p className="cete_hint">{window.ceteDesktop ? t("当前没有可用工具。") : t("宿主当前没有全局注册的外部工具。Agent 专属工具会在它的执行会话中加载。")}</p> : null}
      {tools?.length ? <>
        <input type="search" className="cete_input" value={search} onChange={event => setSearch(event.target.value)}
          placeholder={t("搜索工具名称或说明")} aria-label={t("搜索工具名称或说明")} />
        <div className="cete_host_tools">
          {tools.filter(tool => (tool.name + ' ' + tool.description).toLowerCase().includes(search.trim().toLowerCase()))
            .map(tool => <div key={tool.name}><strong>{tool.name}{tool.denied ? ' · ' + t("当前角色已禁用") : ''}</strong><span>{tool.description}</span></div>)}
          <p className="cete_hint">{t("没有匹配的工具。")}</p>
        </div>
      </> : null}
    </>
  )
}
