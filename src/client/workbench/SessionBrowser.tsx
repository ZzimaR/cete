import { branchableMessageIds } from '../../shared/sessions/branch.ts'
import { useEffect, useRef, useState } from 'react'
import type { MessageRecord, PublicBotRecord } from '../../shared/types.ts'
import { displayBotDescription, displayBotName, getLocale, t } from '../i18n.ts'
import { shortcutKeys } from '../shortcuts.ts'
import { channelGroupName, readChannelGroups } from './channelGroups.ts'
import { avatarFor } from './display.tsx'
import { HistorySearch } from '../WorkspaceTools.tsx'
import { Icon } from '../icons.tsx'
import { ceteApi } from '../api.ts'
import { sessionTitle, type WorkSession, type WorkSessions } from './useWorkSessions.ts'

interface BrowserProps {
  sessions: WorkSessions
  bots: PublicBotRecord[]
  targetId: string
  initialScope?: string
  titleFor: (row: WorkSession) => string
  choose: (row: WorkSession) => void
  onHistorySelect: (targetId: string, sessionId?: string) => void
  /** Sidebar order. The first nine have a shortcut. */
  order: string[]
  open: (targetId: string) => void
}

export function SessionBrowser({ sessions, bots, targetId, initialScope = '', titleFor, choose, onHistorySelect, order, open }: BrowserProps) {
  const [scope, setScope] = useState(initialScope)
  const [groups] = useState(readChannelGroups)
  const [loading, setLoading] = useState(false)
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<WorkSession>()
  const [title, setTitle] = useState('')
  const [archived, setArchived] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [history, setHistory] = useState(false)
  const [numbered] = useState(order)
  const close = () => sessions.setBrowser(false)
  useEffect(() => {
    // The focused submit button can be disabled while searching, leaving focus on body.
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing && event.target === document.body) sessions.setBrowser(false)
    }
    window.addEventListener('keydown', onEscape)
    return () => window.removeEventListener('keydown', onEscape)
  }, [sessions.setBrowser])
  const targets = new Map(bots.map(bot => [bot.id, displayBotName(bot.id, bot.name)]))
  const needle = query.trim().toLocaleLowerCase()
  const direct = bots.filter(bot => bot.kind === 'bot')
  const channels = new Map<string, PublicBotRecord[]>()
  for (const bot of bots) {
    if (bot.kind !== 'room') continue
    const group = channelGroupName(groups, bot.id)
    if (!channels.has(group)) channels.set(group, [])
    channels.get(group)!.push(bot)
  }
  const timestamp = new Intl.DateTimeFormat(getLocale(), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  const roster = new Map(bots.map(bot => [bot.id, bot]))
  const rows = sessions.sorted.filter(row => targets.has(row.targetId) &&
    (!scope || row.targetId === scope) && archived === (row.archivedAtMs !== undefined))
  const filtered = rows.filter(row => !needle ||
    [titleFor(row), row.project?.cwd, targets.get(row.targetId), roster.get(row.targetId)?.description, row.lastPreview].some(part => part?.toLocaleLowerCase().includes(needle)))
  const rank = (bot: PublicBotRecord) => {
    const index = numbered.indexOf(bot.id)
    return index < 0 ? numbered.length : index
  }
  const people = scope || archived ? [] : bots
    .filter(bot => !needle || [targets.get(bot.id), bot.description].some(part => part?.toLocaleLowerCase().includes(needle)))
    .sort((a, b) => rank(a) - rank(b)).slice(0, needle ? 6 : 5)
  useEffect(() => {
    if (history) return
    // The current target is refreshed separately by useWorkSessions.
    const queue = bots.filter(bot => bot.id !== targetId && (!scope || bot.id === scope))
    let active = true
    const worker = async () => {
      while (active && queue.length) await sessions.refresh(queue.shift()!.id)
    }
    setLoading(queue.length > 0)
    void Promise.all(Array.from({ length: 3 }, worker)).then(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [history, scope, bots, targetId, sessions.refresh])
  const resetSearch = () => { setEditing(undefined); setError('') }
  const save = async (row: WorkSession, action: 'rename' | 'archive' | 'restore') => {
    setBusy(true)
    setError('')
    try {
      await sessions.save(row, action, title.trim())
      setEditing(undefined)
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy(false)
    }
  }
  return <div className="cete_backdrop" onClick={e => { if (e.target === e.currentTarget) close() }}>
    <section className="cete_modal cete_sessions_browser cete_session_search" role="dialog" aria-modal="true" aria-label={t("查找会话")}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape') { e.stopPropagation(); if (editing) setEditing(undefined); else close(); return }
        const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
        if (!step || history || !(e.target instanceof HTMLElement) || !e.target.matches('input[type=search], .cete_session_hit')) return
        e.preventDefault()
        const stops = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('input[type=search], .cete_session_hit'))
        stops[Math.max(0, Math.min(stops.length - 1, stops.indexOf(e.target) + step))]?.focus()
      }}>
      <div className="cete_modal_head">
        <div className="cete_segment">
          <button type="button" className="cete_segment_opt" aria-pressed={!history} data-active={!history}
            onClick={() => { resetSearch(); setHistory(false) }}>{t("查找会话")}</button>
          <button type="button" className="cete_segment_opt" aria-pressed={history} data-active={history}
            onClick={() => { resetSearch(); setHistory(true) }}>{t("历史搜索")}</button>
        </div>
        <select className="cete_input cete_session_scope" aria-label={t("搜索范围")} value={scope}
          onChange={event => { resetSearch(); setScope(event.target.value) }}>
          <option value="">{t("全部智能体与群聊")}</option>
          {scope && !targets.has(scope) && <option value={scope} disabled>{t("智能体或群聊已移除")}</option>}
          {!!direct.length && <optgroup label={t("私聊")}>
            {direct.map(bot => <option key={bot.id} value={bot.id}>@ {targets.get(bot.id)}</option>)}
          </optgroup>}
          {[...channels].map(([group, rooms]) => <optgroup key={group} label={group}>
            {rooms.map(room => <option key={room.id} value={room.id}># {targets.get(room.id)}</option>)}
          </optgroup>)}
        </select>
        <button className="cete_icon_btn" type="button" aria-label={t("关闭")} onClick={close}><Icon name="close" /></button>
      </div>
      {history ? <div className="cete_modal_body">
        <HistorySearch key={scope} bots={scope ? bots.filter(bot => bot.id === scope) : bots}
          initialQuery={query} onQueryChange={setQuery} onSelect={onHistorySelect} />
      </div> : <>
      <div className="cete_session_filters">
        <input type="search" autoFocus className="cete_input" value={query} maxLength={200} aria-label={t("搜索智能体、群聊或会话")}
          placeholder={t("搜索智能体、群聊或会话")} onChange={e => { resetSearch(); setQuery(e.target.value) }}
          onKeyDown={e => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
            e.preventDefault()
            if (people[0]) open(people[0].id)
            else if (filtered[0]) choose(filtered[0])
          }} />
        <button className="cete_btn cete_btn_sm" data-active={archived} aria-pressed={archived}
          onClick={() => { resetSearch(); setArchived(!archived) }}><Icon name="archive" size={14} />{archived ? t("返回活跃会话") : t("已归档")}</button>
      </div>
      <div className="cete_modal_body">
        {error && <div role="alert" className="cete_modal_error">{error}</div>}
        {people.length > 0 && <section className="cete_switch" aria-label={t("智能体与群聊")}>
          <h3>{t("智能体与群聊")}</h3>
          {people.map(bot => <button key={bot.id} type="button" className="cete_session_hit" onClick={() => open(bot.id)}>
            {avatarFor(bot, 28, 'idle', false)}
            <strong>{targets.get(bot.id)}</strong>
            <small>{displayBotDescription(bot) || (bot.kind === 'room' ? t("{count} 位成员", { count: bot.memberIds.length }) : t("智能体"))}</small>
            {rank(bot) < 9 && rank(bot) < numbered.length && <kbd>{shortcutKeys(rank(bot) + 1)}</kbd>}
          </button>)}
          {filtered.length > 0 && <h3>{t("会话")}</h3>}
        </section>}
        {filtered.length === 0 && !people.length && <p className="cete_hint">{busy || loading ? t("加载中…") : t("没有匹配项")}</p>}
        {filtered.map(row => <div className="cete_session_result" key={row.id} data-current={row.id === sessions.key}>
          {editing?.id === row.id ? <form onSubmit={e => { e.preventDefault(); void save(row, 'rename') }}>
            <input autoFocus className="cete_input" value={title} maxLength={160} aria-label={t("会话标题")} onChange={e => setTitle(e.target.value)} />
            <button className="cete_btn" disabled={busy || !title.trim()}>{t("保存")}</button>
            <button type="button" className="cete_btn" onClick={() => setEditing(undefined)}>{t("取消")}</button>
          </form> : <>
            <button type="button" className="cete_session_hit" onClick={() => choose(row)}>
              {avatarFor(roster.get(row.targetId)!, 28, 'idle', false)}
              <strong>{titleFor(row)}</strong>
              <small title={new Date(row.lastAtMs ?? row.updatedAtMs).toLocaleString(getLocale())}>
                {targets.get(row.targetId)}{row.project && ' · ' + (row.project.cwd || t("托管工作区"))} · {row.draft || row.hasDraft ? t("草稿") : t("{count} 条消息", { count: row.messageCount })} · {timestamp.format(row.lastAtMs ?? row.updatedAtMs)}
              </small>
            </button>
            {!row.draft && <button className="cete_icon_btn" title={sessions.pins.has(row.id) ? t("取消置顶") : t("置顶")} aria-pressed={sessions.pins.has(row.id)} onClick={() => sessions.pin(row.id)}><Icon name="pin" size={15} /></button>}
            <button className="cete_icon_btn" disabled={busy} title={t("重命名会话")} onClick={() => { setEditing(row); setTitle(titleFor(row)) }}><Icon name="edit" size={15} /></button>
            {!row.legacy && !row.draft && <button className="cete_icon_btn" disabled={busy} title={archived ? t("恢复会话") : t("归档会话")}
              onClick={() => void save(row, archived ? 'restore' : 'archive')}><Icon name={archived ? 'refresh' : 'archive'} size={15} /></button>}
          </>}
        </div>)}
      </div>
      </>}
    </section>
  </div>
}

export function SessionHandoff({ bots, targetId, messages, close, start, sessions }: {
  sessions: WorkSessions
  bots: PublicBotRecord[]
  targetId: string
  messages: MessageRecord[]
  close: () => void
  start: (target: string, text: string) => void
}) {
  const [target, setTarget] = useState(targetId)
  const [text, setText] = useState('')
  const [branch, setBranch] = useState(false)
  const [selected, setSelected] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const requests = useRef(new Map<string, string>())
  const eligible = branchableMessageIds(messages)
  const fork = async () => {
    if (!sessions.active || !eligible.has(selected) || busy) return
    const clientRequestId = requests.current.get(selected) ?? Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
    requests.current.set(selected, clientRequestId)
    setBusy(true)
    try {
      const next = await ceteApi.changeSession({
        action: 'branch', sessionId: sessions.key, botId: targetId, messageId: selected, clientRequestId,
        title: t("分支 · {title}", { title: sessionTitle(sessions.active).slice(0, 140) }),
      })
      await sessions.refresh(targetId)
      sessions.choose(targetId, next.id)
      close()
    } catch (err) {
      setError(String(err))
      setBusy(false)
    }
  }
  const destination = bots.find(bot => bot.id === target)
  return <div className="cete_backdrop" onClick={e => { if (e.target === e.currentTarget) close() }}>
    <section className="cete_modal cete_sessions_browser" role="dialog" aria-modal="true" aria-label={t("带交接内容新建")}
      onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) { e.stopPropagation(); close() } }}>
      <div className="cete_modal_head"><strong>{t("带交接内容新建")}</strong>
        <button className="cete_icon_btn" aria-label={t("关闭")} onClick={close}><Icon name="close" /></button></div>
      <div className="cete_modal_body">
        <div className="cete_segment">
          <button type="button" className="cete_segment_opt" data-active={!branch} disabled={busy} onClick={() => setBranch(false)}>{t("交接草稿")}</button>
          <button type="button" className="cete_segment_opt" data-active={branch} disabled={busy} onClick={() => setBranch(true)}>{t("从消息分支")}</button>
        </div>
        {branch ? <>
          <p className="cete_hint">{t("在同一智能体或群聊下新建会话，只保留截至所选消息的可用对话文字。")}</p>
          {eligible.size ? <div className="cete_session_excerpt" aria-label={t("选择分支起点")}>
            {messages.map(m => eligible.has(m.id) && <button type="button" key={m.id} aria-pressed={selected === m.id}
              disabled={busy} title={m.text} onClick={() => setSelected(m.id)}>
              <Icon name={m.id === selected ? 'check' : 'cornerDownRight'} size={14} /><span>{m.text}</span>
            </button>)}
          </div> : <p className="cete_hint">{t("此处没有可分支的完整消息。")}</p>}
          {error && <div role="alert" className="cete_modal_error">{error}</div>}
          <button type="button" className="cete_btn cete_btn_primary" disabled={!selected || busy} onClick={() => void fork()}>{t("新建会话")}</button>
        </> : <>
        <label>{t("交接给")}<select autoFocus className="cete_input" value={target} onChange={e => setTarget(e.target.value)}>
          {bots.map(bot => <option key={bot.id} value={bot.id}>{bot.kind === 'room' ? '# ' : '@ '}{displayBotName(bot.id, bot.name)}</option>)}
        </select></label>
        {destination?.kind === 'room' && <p className="cete_hint">{destination.memberIds.map(id => bots.find(b => b.id === id)?.name).filter(Boolean).join('、')}</p>}
        <p className="cete_hint">{t("点选要交接的文字，可在下方修改。不会自动发送或复制附件。")}</p>
        <div className="cete_session_excerpt">{messages.map(m => eligible.has(m.id) && (
          <button key={m.id} type="button" title={m.text} onClick={() => setText(value => [value, m.text].filter(Boolean).join('\n\n'))}>
            <Icon name="plus" size={13} /><span>{m.text}</span>
          </button>
        ))}</div>
        <textarea className="cete_input" rows={6} value={text} onChange={e => setText(e.target.value)} aria-label={t("交接草稿")} />
        <button className="cete_btn cete_btn_primary" disabled={!text.trim() || !destination} onClick={() => start(target, text)}>
          {t("创建交接草稿")}
        </button>
        </>}
      </div>
    </section>
  </div>
}
