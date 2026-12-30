import { Notice } from '../../components/ui/Notice.tsx'
import { displayScheduleDetail, t } from '../../i18n/index.ts'
import { useEffect, useRef, useState } from 'react'
import { ceteApi } from '../../api/index.ts'
import { errorMessage } from '../../api/http.ts'
import type { PublicBotRecord, ScheduledTask, SkillRecord } from '@cete/contracts/types.ts'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { CeteSelect } from '../../components/ui/ui.tsx'
import { formatTime } from '../../components/ui/time.ts'
import { legacySessionId, type SessionListItem } from '@cete/contracts/sessions/catalog.ts'

export function ScheduleEditor({ bots, skills, onSelect, only }: {
  bots: PublicBotRecord[]
  onSelect: (botId: string, sessionId?: string) => void
  skills: SkillRecord[]
  /** Show and create schedules for this agent alone. */
  only?: string
}) {
  const blank = { name: '', botId: only ?? '', prompt: '', skillIds: [], intervalMinutes: 60, cron: '', enabled: true }
  const [state, setState] = useState<Awaited<ReturnType<typeof ceteApi.schedules>>>({ tasks: [], runs: [] })
  const [draft, setDraft] = useState<Omit<ScheduledTask, 'id' | 'nextAtMs'> & { id?: string }>(blank)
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
    }).catch(error => { if (live) setError(errorMessage(error)) })
    return () => { live = false }
  }, [draft.botId])
  const destination = draft.sessionId ?? legacySessionId(draft.botId)
  const sessionChoices = sessions.filter(row => row.targetId === draft.botId)
  const unavailable = !sessionChoices.some(row => row.id === destination)
  const reqSeqRef = useRef(0)
  const mutating = useRef(false)
  const run = async (input: NonNullable<Parameters<typeof ceteApi.schedules>[0]>) => {
    if (mutating.current) return false
    mutating.current = true
    const seq = ++reqSeqRef.current
    setPending(true)
    setError('')
    try {
      const next = await ceteApi.schedules(input)
      if (seq === reqSeqRef.current) setState(next)
      return true
    } catch (err) {
      if (seq === reqSeqRef.current) setError(errorMessage(err))
      return false
    } finally {
      mutating.current = false
      setPending(false)
    }
  }
  useEffect(() => {
    let live = true
    const refresh = () => {
      // A read started before the write commits could supersede its updated list.
      if (mutating.current) return
      const seq = ++reqSeqRef.current
      void ceteApi.schedules()
        .then(value => { if (live && seq === reqSeqRef.current) setState(value) })
        .catch(error => { if (live && seq === reqSeqRef.current) setError(errorMessage(error)) })
    }
    refresh()
    const timer = window.setInterval(() => { if (!document.hidden) refresh() }, 6000)
    const onVisible = () => { if (!document.hidden) refresh() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { live = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible) }
  }, [])
  const tasks = only ? state.tasks.filter(task => task.botId === only) : state.tasks
  const runs = only ? state.runs.filter(entry => entry.botId === only) : state.runs
  const [adding, setAdding] = useState(false)
  const edit = (task: typeof draft) => { setDraft(task); setAdding(true) }
  const form = (
      <form className="cete_cfg_card" onSubmit={async event => {
        event.preventDefault()
        if (!draft.botId || unavailable) return
        const ok = await run({ action: 'save', task: { ...draft, sessionId: destination, cron: draft.cron?.trim() || undefined } })
        if (ok) { setDraft(blank); setAdding(false) }
      }}>
        <label className="cete_field">{t("任务名称")}<input className="cete_input" required maxLength={80} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
        {!only && <div className="cete_field">
          <span className="cete_label">{t("目标会话")}</span>
          <CeteSelect
            ariaLabel={t("目标会话")}
            placeholder={t("选择智能体或群聊")}
            value={draft.botId}
            onChange={val => setDraft({ ...draft, botId: val, sessionId: undefined })}
            options={bots.map(bot => ({ value: bot.id, label: bot.name }))}
          />
        </div>}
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
          {draft.id || only ? <button type="button" className="cete_btn" onClick={() => { setDraft(blank); setAdding(false) }}>{only ? t("取消") : t("新建")}</button> : null}
        </div>
      </form>
  )
  const list = <>
      {tasks.map(task => (
        <div className="cete_cfg_card" key={task.id}>
          <strong>{task.name}{task.cron ? ` · Cron ${task.cron}` : ''}</strong>
          {task.skillIds && task.skillIds.length > 0 ? (
            <div className="cete_memory_badges">
              {task.skillIds.map(sid => {
                const sk = skills.find(s => s.id === sid)
                return <span className="cete_chip" key={sid}><Icon name="sparkle" size={11} /> {sk ? `${sk.name} (v${sk.version ?? 1})` : t("已删除的技能")}</span>
              })}
            </div>
          ) : null}
          <span className="cete_hint">{task.enabled ? t("下次执行 {time}", { time: formatTime(task.nextAtMs) }) : t("已停用")}</span>
          <div className="cete_workspace_actions">
            <button type="button" className="cete_btn" disabled={pending} onClick={() => edit({ ...task, skillIds: task.skillIds ?? [], cron: task.cron ?? '' })}>{t("编辑")}</button>
            <button className="cete_btn" disabled={pending} onClick={() => void run({ action: 'run', id: task.id })}>{t("现在运行")}</button>
            <button type="button" className="cete_btn" disabled={pending} onClick={() => setRemoveTarget(task)}>{t("移除")}</button>
          </div>
        </div>
      ))}
  </>
  const content = <>
      <p className="cete_hint">{t("应用运行期间按间隔或 Cron 执行定时任务，多次错过的执行会合并。")}</p>
      {only ? <>
        {list}
        {!tasks.length && <p className="cete_hint">{t("还没有定时任务。")}</p>}
        {adding || draft.id ? form : <button type="button" className="cete_btn cete_schedule_add" onClick={() => setAdding(true)}>
          <Icon name="plus" size={14} />{t("新建定时任务")}
        </button>}
      </> : form}
      {error ? <Notice tone="error">{error}</Notice> : null}
      {!only && list}
      {removeTarget ? (
        <ConfirmDialog
          title={t("移除定时任务")}
          message={t("移除「{name}」的定时配置？已保存的运行记录会保留。", { name: removeTarget.name })}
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
      {runs.length === 0 ? <p className="cete_hint">{t("暂时没有运行记录。")}</p> : null}
      {runs.map(entry => (
        <div className="cete_cfg_card" key={entry.id}>
          <strong>{entry.taskName} · {{ running: t("运行中"), completed: t("已完成"), partial: t("部分完成"), failed: t("失败"), interrupted: t("已中断") }[entry.status]}</strong>
          <span className="cete_hint">{formatTime(entry.startedAtMs)}</span>
          {entry.detail ? <span>{displayScheduleDetail(entry.detail)}</span> : null}
          {entry.conversationRunId && bots.some(bot => bot.id === entry.botId) ? <button className="cete_btn" onClick={() => onSelect(entry.botId, entry.sessionId)}>{t("查看会话")}</button> : null}
        </div>
      ))}
  </>
  return only ? <div className="cete_agent_schedule">{content}</div> : content
}
