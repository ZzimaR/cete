import React, { useEffect, useState } from 'react'
import type { HistorySearchHit, MessageRecord, ProjectRecord, PublicBotRecord, ScheduledTask, TeamDraft } from '../shared/types.ts'
import { TEAM_TEMPLATES } from '../shared/templates.ts'
import { ceteApi } from './api.ts'
import { ConfirmDialog } from './ConfirmDialog.tsx'
import { Icon } from './icons.tsx'
import { CeteSelect } from './ui.tsx'

export type WorkspaceTool = 'guide' | 'draft' | 'search' | 'memory' | 'schedule' | 'host'

const TITLES: Record<WorkspaceTool, string> = {
  guide: '开始使用鲸集',
  draft: '创建角色与团队',
  search: '搜索历史消息',
  memory: '管理记忆',
  schedule: '定时任务与运行记录',
  host: '宿主工具',
}

type Props = {
  tool: WorkspaceTool
  bots: PublicBotRecord[]
  projects: ProjectRecord[]
  onClose: () => void
  onDraftSaved: (id?: string) => Promise<void>
  onEditBot: (bot: PublicBotRecord) => void
  onSelect: (botId: string) => void
  onSelectProject: (projectId: string) => void
  onNewProject: () => void
  onOpenAssistant: () => void
  onOpen: (tool: WorkspaceTool) => void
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
      <section className="cete_modal" role="dialog" aria-modal="true" aria-labelledby="cete_workspace_tool_title">
        <div className="cete_modal_head">
          <div className="cete_modal_title" id="cete_workspace_tool_title">{TITLES[tool]}</div>
          <button className="cete_icon_btn" autoFocus onClick={onClose} title="关闭"><Icon name="close" size={16} /></button>
        </div>
        <div className="cete_modal_body">
          {tool === 'guide' ? (
            <>
              <p>每个<strong>智能体</strong>都能 1 对 1 私信；把多位角色拉进同一个<strong>项目频道</strong>，就能在聊天界面里用 <code>@名字</code> 或总管模式协同工作，共享目录文件与项目备忘。</p>
              <p>Chat 适合讨论和分析；Agent 可在宿主授权范围内操作文件、运行检查和使用工具。</p>
              <p>直接和「鲸集管家」对话，就能用自然语言按需创建任意数量的智能体或项目频道。</p>
              <div className="cete_workspace_actions">
                <button type="button" className="cete_btn cete_btn_primary" onClick={props.onOpenAssistant}>找鲸集管家对话创建</button>
                <button type="button" className="cete_btn" onClick={props.onNewProject}>新建项目频道</button>
              </div>
            </>
          ) : null}
          {tool === 'draft' ? <DraftEditor onSaved={props.onDraftSaved} /> : null}
          {tool === 'search' ? <HistorySearch onSelect={props.onSelect} /> : null}
          {tool === 'memory' ? <MemoryIndex {...props} /> : null}
          {tool === 'schedule' ? <ScheduleEditor bots={props.bots} onSelect={props.onSelect} /> : null}
          {tool === 'host' ? <HostTools /> : null}
        </div>
      </section>
    </div>
  )
}

const DRAFT_PROMPT_EXAMPLES = [
  '组建一个 3 人产品策划团队：产品经理负责需求拆解，交互设计师负责流程体验，增长顾问负责获客与留存。',
  '组建一个 3 人投资研究小组：财报分析师、行业调研员和风控质疑官，互相挑刺。',
  '创建一个耐心、善于纠错的英语口语与邮件写作私教（只生成 1 个角色）。',
]

function DraftEditor({ onSaved }: { onSaved: Props['onDraftSaved'] }) {
  const [prompt, setPrompt] = useState('')
  const [singleRole, setSingleRole] = useState(false)
  const [draft, setDraft] = useState<TeamDraft | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [removeTarget, setRemoveTarget] = useState<ScheduledTask | null>(null)
  const updateRole = (index: number, changes: Partial<TeamDraft['roles'][number]>) => {
    setDraft(previous => previous ? { ...previous, roles: previous.roles.map((role, i) => i === index ? { ...role, ...changes } : role) } : null)
  }
  const run = async (action: () => Promise<void>) => {
    setPending(true)
    setError('')
    try { await action() } catch (err) { setError(message(err)) }
    finally { setPending(false) }
  }
  return (
    <>
      <div className="cete_workspace_actions">
        {TEAM_TEMPLATES.map(template => (
          <button type="button" key={template.name} className="cete_btn" disabled={pending} onClick={() => setDraft(structuredClone(template))}>{template.name}</button>
        ))}
      </div>
      <label className="cete_field">
        <span className="cete_label">用自然语言描述你需要的角色</span>
        <textarea className="cete_textarea" maxLength={4000} value={prompt} onChange={event => setPrompt(event.target.value)} placeholder="描述任意人数与分工，例如：组建一个 3 人产品团队…" />
      </label>
      <div className="cete_workspace_actions">
        {DRAFT_PROMPT_EXAMPLES.map((example, idx) => (
          <button
            key={idx}
            type="button"
            className="cete_chip cete_chip_btn"
            disabled={pending}
            onClick={() => {
              setPrompt(example)
              setSingleRole(example.includes('只生成 1 个角色'))
            }}
          >
            <Icon name="sparkle" size={11} /> 示例 {idx + 1}
          </button>
        ))}
      </div>
      <div className="cete_workspace_actions">
        <label className="cete_member_row"><input type="checkbox" checked={singleRole} onChange={event => setSingleRole(event.target.checked)} />只生成一个角色</label>
        <button type="button" className="cete_btn cete_btn_primary" disabled={pending || !prompt.trim()} onClick={() => void run(async () => setDraft(await ceteApi.draftTeam(prompt, singleRole)))}>{pending ? '生成中…' : '生成草稿'}</button>
      </div>
      {draft ? (
        <>
          <label className="cete_field">
            团队名称（留空只创建角色）
            <input className="cete_input" maxLength={80} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} />
          </label>
          {draft.roles.map((role, index) => (
            <fieldset key={index} className="cete_cfg_card" disabled={pending}>
              <legend>角色 {index + 1}</legend>
              <div className="cete_field_grid">
                <label className="cete_field">名称<input className="cete_input" maxLength={80} value={role.name} onChange={event => updateRole(index, { name: event.target.value })} /></label>
                <div className="cete_field">
                  <span className="cete_label">模式</span>
                  <CeteSelect
                    ariaLabel="模式"
                    value={role.mode}
                    onChange={val => updateRole(index, { mode: val === 'agent' ? 'agent' : 'chat', projectRoles: [] })}
                    options={[
                      { value: 'chat', label: 'Chat · 对话' },
                      { value: 'agent', label: 'Agent · 工具' },
                    ]}
                  />
                </div>
              </div>
              <label className="cete_field">角色说明<textarea className="cete_textarea" maxLength={4000} value={role.systemPrompt} onChange={event => updateRole(index, { systemPrompt: event.target.value })} /></label>
              {draft.roles.length > 1 ? (
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="cete_btn"
                    onClick={() => setDraft({ ...draft, roles: draft.roles.filter((_, i) => i !== index) })}
                  >
                    移除此角色
                  </button>
                </div>
              ) : null}
            </fieldset>
          ))}
          <div className="cete_workspace_actions" style={{ justifyContent: 'space-between' }}>
            {draft.roles.length < 8 ? (
              <button
                type="button"
                className="cete_btn"
                disabled={pending}
                onClick={() => setDraft({
                  ...draft,
                  roles: [...draft.roles, { name: `新角色 ${draft.roles.length + 1}`, description: '', mode: 'chat', systemPrompt: '请清晰、简洁地协助完成任务。' }],
                })}
              >
                <Icon name="plus" size={13} /> 添加角色
              </button>
            ) : <span />}
            <button type="button" className="cete_btn cete_btn_primary" disabled={pending || draft.roles.some(role => !role.name.trim() || !role.systemPrompt.trim())} onClick={() => void run(async () => {
              const saved = await ceteApi.saveTeamDraft(draft)
              await onSaved(saved.at(-1)?.id)
            })}>确认创建</button>
          </div>
        </>
      ) : null}
      {error ? <div role="alert" className="cete_modal_error">{error}</div> : null}
    </>
  )
}

function HistorySearch({ onSelect }: Pick<Props, 'onSelect'>) {
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<HistorySearchHit[] | null>(null)
  const [preview, setPreview] = useState<{ hit: HistorySearchHit; messages: MessageRecord[] } | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [removeTarget, setRemoveTarget] = useState<ScheduledTask | null>(null)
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
        <input className="cete_input" aria-label="搜索消息正文" maxLength={200} value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索消息正文" />
        <button className="cete_btn" disabled={pending || !query.trim()}>搜索</button>
      </form>
      {error ? <div role="alert" className="cete_modal_error">{error}</div> : null}
      {preview ? (
        <div className="cete_cfg_card">
          <div className="cete_cfg_head">
            <strong>{preview.hit.botName} · 消息上下文</strong>
            <button className="cete_btn" onClick={() => onSelect(preview.hit.botId)}>打开会话</button>
          </div>
          {preview.messages.map(item => (
            <p className="cete_history_excerpt" key={item.id}>
              <strong>{item.senderName ?? (item.role === 'user' ? '用户' : preview.hit.botName)}</strong> · {item.text}
            </p>
          ))}
        </div>
      ) : null}
      {hits?.length === 0 ? <p className="cete_hint">没有匹配消息。</p> : null}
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

function MemoryIndex({ bots, onEditBot }: Pick<Props, 'bots' | 'projects' | 'onEditBot' | 'onSelectProject'>) {
  const rooms = bots.filter(bot => bot.kind === 'room')
  return (
    <>
      <h3>角色记忆（单聊与项目均生效）</h3>
      {bots.filter(bot => bot.kind === 'bot').map(bot => (
        <button type="button" className="cete_workspace_result" key={bot.id} onClick={() => onEditBot(bot)}>
          <strong>{bot.name}</strong><span>{bot.roleMemory?.enabled ? '已启用' : '已关闭'}{bot.roleMemory?.content ? ' · 已保存说明' : ''}</span>
        </button>
      ))}
      <h3>项目备忘（频道共享记忆）</h3>
      {rooms.length === 0 ? <p className="cete_hint">还没有项目频道。</p> : null}
      {rooms.map(room => (
        <button type="button" className="cete_workspace_result" key={room.id} onClick={() => onEditBot(room)}>
          <strong>{room.name}</strong><span>{room.channelMemory?.trim() ? '有项目备忘' : '暂无备忘'}</span>
        </button>
      ))}
    </>
  )
}

function ScheduleEditor({ bots, onSelect }: Pick<Props, 'bots' | 'onSelect'>) {
  const [state, setState] = useState<Awaited<ReturnType<typeof ceteApi.schedules>>>({ tasks: [], runs: [] })
  const [draft, setDraft] = useState<Omit<ScheduledTask, 'id' | 'nextAtMs'> & { id?: string }>({
    name: '', botId: '', prompt: '', intervalMinutes: 60, cron: '', enabled: true,
  })
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [removeTarget, setRemoveTarget] = useState<ScheduledTask | null>(null)
  const run = async (input?: Parameters<typeof ceteApi.schedules>[0]) => {
    setPending(true)
    setError('')
    try { setState(await ceteApi.schedules(input)) } catch (err) { setError(message(err)) }
    finally { setPending(false) }
  }
  useEffect(() => {
    let live = true
    const refresh = () => {
      void ceteApi.schedules().then(value => { if (live) setState(value) }).catch(error => { if (live) setError(message(error)) })
    }
    refresh()
    const timer = window.setInterval(refresh, 6000)
    return () => { live = false; window.clearInterval(timer) }
  }, [])
  return (
    <>
      <p className="cete_hint">宿主运行期间按分钟间隔或 Cron 表达式定时执行（支持最多 4 路并发），错过的多次执行会合并。</p>
      <form className="cete_cfg_card" onSubmit={event => { event.preventDefault(); void run({ action: 'save', task: { ...draft, cron: draft.cron?.trim() || undefined } }) }}>
        <label className="cete_field">任务名称<input className="cete_input" required maxLength={80} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
        <div className="cete_field">
          <span className="cete_label">目标会话</span>
          <CeteSelect
            ariaLabel="目标会话"
            placeholder="选择角色或团队"
            value={draft.botId}
            onChange={val => setDraft({ ...draft, botId: val })}
            options={bots.map(bot => ({ value: bot.id, label: bot.name, hint: bot.kind === 'room' ? '团队' : bot.mode === 'agent' ? 'Agent' : 'Chat' }))}
          />
        </div>
        <label className="cete_field">任务内容<textarea className="cete_textarea" required maxLength={8000} value={draft.prompt} onChange={event => setDraft({ ...draft, prompt: event.target.value })} /></label>
        <div className="cete_field_grid">
          <label className="cete_field">间隔（分钟，未填 Cron 时生效）<input className="cete_input" type="number" min={5} max={43200} disabled={Boolean(draft.cron?.trim())} value={draft.intervalMinutes} onChange={event => setDraft({ ...draft, intervalMinutes: Number(event.target.value) })} /></label>
          <label className="cete_field">Cron 表达式（可选，如 0 9 * * *）<input className="cete_input" placeholder="留空则按分钟间隔执行" value={draft.cron ?? ''} onChange={event => setDraft({ ...draft, cron: event.target.value })} /></label>
        </div>
        <label className="cete_member_row"><input type="checkbox" checked={draft.enabled} onChange={event => setDraft({ ...draft, enabled: event.target.checked })} />启用定时执行</label>
        <div className="cete_workspace_actions">
          <button className="cete_btn cete_btn_primary" disabled={pending}>{draft.id ? '保存更改' : '创建定时任务'}</button>
          {draft.id ? <button type="button" className="cete_btn" onClick={() => setDraft({ name: '', botId: '', prompt: '', enabled: true, intervalMinutes: 60, cron: '' })}>新建</button> : null}
        </div>
      </form>
      {error ? <div className="cete_modal_error" role="alert">{error}</div> : null}
      {state.tasks.map(task => (
        <div className="cete_cfg_card" key={task.id}>
          <strong>{task.name}{task.cron ? ` · Cron ${task.cron}` : ''}</strong>
          <span className="cete_hint">{task.enabled ? `下次执行 ${new Date(task.nextAtMs).toLocaleString()}` : '已停用'}</span>
          <div className="cete_workspace_actions">
            <button type="button" className="cete_btn" disabled={pending} onClick={() => setDraft({ ...task, cron: task.cron ?? '' })}>编辑</button>
            <button className="cete_btn" disabled={pending} onClick={() => void run({ action: 'run', id: task.id })}>现在运行</button>
            <button type="button" className="cete_btn" disabled={pending} onClick={() => setRemoveTarget(task)}>移除</button>
          </div>
        </div>
      ))}
      {removeTarget ? (
        <ConfirmDialog
          title="移除定时任务"
          message={`移除「${removeTarget.name}」的定时配置？已保存的运行记录会保留。`}
          confirmLabel="确认移除"
          busy={pending}
          onConfirm={() => {
            const id = removeTarget.id
            setRemoveTarget(null)
            void run({ action: 'remove', id })
          }}
          onCancel={() => setRemoveTarget(null)}
        />
      ) : null}
      <h3>最近运行</h3>
      {state.runs.length === 0 ? <p className="cete_hint">暂时没有运行记录。</p> : null}
      {state.runs.map(entry => (
        <div className="cete_cfg_card" key={entry.id}>
          <strong>{entry.taskName} · {{ running: '运行中', completed: '已完成', partial: '部分完成', failed: '失败', interrupted: '已中断' }[entry.status]}</strong>
          <span className="cete_hint">{new Date(entry.startedAtMs).toLocaleString()}</span>
          {entry.detail ? <span>{entry.detail}</span> : null}
          {entry.conversationRunId && bots.some(bot => bot.id === entry.botId) ? <button className="cete_btn" onClick={() => onSelect(entry.botId)}>查看会话</button> : null}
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
      <p>在 DSH 配置外部插件或 MCP 应用。Agent 使用宿主实际下发的工具，并遵循该会话的权限和审批设置。</p>
      {error ? <p role="alert" className="cete_modal_error">{error}</p> : null}
      {tools?.length === 0 ? <p className="cete_hint">宿主当前没有全局注册的外部工具。Agent 专属工具会在它的执行会话中加载。</p> : null}
      {tools?.map(tool => <div className="cete_workspace_result" key={tool.name}><strong>{tool.name}</strong><span>{tool.description}</span></div>)}
    </>
  )
}
