import { localize, t } from './i18n.ts'
import { useEffect, useRef, useState } from 'react'
import type { HistorySearchHit, MessageRecord, PublicBotRecord, ScheduledTask, SkillRecord } from '../shared/types.ts'
import { ceteApi } from './api.ts'
import { ConfirmDialog } from './ConfirmDialog.tsx'
import { Icon } from './icons.tsx'
import { CeteSelect } from './ui.tsx'

export type WorkspaceTool = 'search' | 'memory' | 'schedule' | 'host'

const TITLES: Record<WorkspaceTool, string> = localize({
  search: '搜索历史消息',
  memory: '管理记忆',
  schedule: '定时任务与运行记录',
  host: '宿主工具',
})

type Props = {
  tool: WorkspaceTool
  bots: PublicBotRecord[]
  skills?: SkillRecord[]
  onClose: () => void
  onEditBot: (bot: PublicBotRecord) => void
  onSelect: (botId: string) => void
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
          <div className="cete_modal_title" id="cete_workspace_tool_title">{TITLES[tool]}</div>
          <button className="cete_icon_btn" autoFocus onClick={onClose} title={t("关闭")}><Icon name="close" size={16} /></button>
        </div>
        <div className="cete_modal_body">
          {tool === 'search' ? <HistorySearch onSelect={props.onSelect} /> : null}
          {tool === 'memory' ? <MemoryIndex {...props} /> : null}
          {tool === 'schedule' ? <ScheduleEditor bots={props.bots} skills={props.skills ?? []} onSelect={props.onSelect} /> : null}
          {tool === 'host' ? <HostTools /> : null}
        </div>
      </section>
    </div>
  )
}

function HistorySearch({ onSelect }: Pick<Props, 'onSelect'>) {
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<HistorySearchHit[] | null>(null)
  const [preview, setPreview] = useState<{ hit: HistorySearchHit; messages: MessageRecord[] } | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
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
        void run(async () => setHits(await ceteApi.searchHistory(query.trim())))
      }}>
        <input className="cete_input" aria-label={t("搜索消息正文")} maxLength={200} value={query} onChange={event => setQuery(event.target.value)} placeholder={t("搜索消息正文")} />
        <button className="cete_btn" disabled={pending || !query.trim()}>{t("搜索")}</button>
      </form>
      {error ? <div role="alert" className="cete_modal_error">{error}</div> : null}
      {preview ? (
        <div className="cete_cfg_card">
          <div className="cete_cfg_head">
            <strong>{preview.hit.botName} · 消息上下文</strong>
            <button className="cete_btn" onClick={() => onSelect(preview.hit.botId)}>{t("打开会话")}</button>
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
        <button type="button" key={hit.botId + ':' + hit.messageId} className="cete_workspace_result" disabled={pending} onClick={() => void run(async () => {
          const result = await ceteApi.getMessages(hit.botId, 4, hit.seq + 1)
          setPreview({ hit, messages: result.messages })
        })}>
          <strong>{hit.botName}</strong><span>{hit.snippet}</span>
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
      <p className="cete_hint">{t("宿主运行期间按分钟间隔或 Cron 表达式定时执行（支持最多 4 路并发），错过的多次执行会合并。")}</p>
      <form className="cete_cfg_card" onSubmit={async event => {
        event.preventDefault()
        if (!draft.botId) return
        const ok = await run({ action: 'save', task: { ...draft, cron: draft.cron?.trim() || undefined } })
        if (ok) setDraft({ name: '', botId: '', prompt: '', skillIds: [], enabled: true, intervalMinutes: 60, cron: '' })
      }}>
        <label className="cete_field">{t("任务名称")}<input className="cete_input" required maxLength={80} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
        <div className="cete_field">
          <span className="cete_label">{t("目标会话")}</span>
          <CeteSelect
            ariaLabel={t("目标会话")}
            placeholder={t("选择角色或团队")}
            value={draft.botId}
            onChange={val => setDraft({ ...draft, botId: val })}
            options={bots.map(bot => ({ value: bot.id, label: bot.name, hint: bot.kind === 'room' ? t("团队") : bot.mode === 'agent' ? 'Agent' : 'Chat' }))}
          />
        </div>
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
          <button className="cete_btn cete_btn_primary" disabled={pending || !draft.botId}>{draft.id ? t("保存更改") : t("创建定时任务")}</button>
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
          {entry.conversationRunId && bots.some(bot => bot.id === entry.botId) ? <button className="cete_btn" onClick={() => onSelect(entry.botId)}>{t("查看会话")}</button> : null}
        </div>
      ))}
    </>
  )
}

function HostTools() {
  const [tools, setTools] = useState<Awaited<ReturnType<typeof ceteApi.listHostTools>> | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    void ceteApi.listHostTools().then(value => { if (live) setTools(value) }).catch(error => { if (live) setError(message(error)) })
    return () => { live = false }
  }, [])
  return (
    <>
      <p>{t("在 DSH 配置外部插件或 MCP 应用。Agent 使用宿主实际下发的工具，并遵循该会话的权限和审批设置。")}</p>
      {error ? <p role="alert" className="cete_modal_error">{error}</p> : null}
      {tools?.length === 0 ? <p className="cete_hint">{t("宿主当前没有全局注册的外部工具。Agent 专属工具会在它的执行会话中加载。")}</p> : null}
      {tools?.map(tool => <div className="cete_workspace_result" key={tool.name}><strong>{tool.name}</strong><span>{tool.description}</span></div>)}
    </>
  )
}
