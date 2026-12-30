import { Notice } from '../../components/ui/Notice.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { branchableMessageIds } from '@cete/contracts/sessions/branch.ts'
import { useEffect, useRef, useState } from 'react'
import type { MessageRecord, PublicBotRecord } from '@cete/contracts/types.ts'
import { displayBotDescription, displayBotName, displayRosterName, getLocale, t } from '../../i18n/index.ts'
import { shortcutKeys } from '../../components/ui/shortcuts.ts'
import { readChannelGroups, roomsByGroup } from './channelGroups.ts'
import { avatarFor } from '../../components/avatars/avatars.tsx'
import { HistorySearch } from './HistorySearch.tsx'
import { Dialog, DialogHead } from '../../components/ui/Dialog.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { ceteApi } from '../../api/index.ts'
import { sessionTitle, type WorkSession, type WorkSessions } from './useWorkSessions.ts'

interface BrowserProps {
  sessions: WorkSessions
  bots: PublicBotRecord[]
  targetId: string
  initialScope?: string
  titleFor: (row: WorkSession) => string
  choose: (row: WorkSession) => void
  onHistorySelect: (targetId: string, sessionId?: string, messageId?: string) => void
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
  const targets = new Map(bots.map(bot => [bot.id, displayRosterName(bot)]))
  const needle = query.trim().toLocaleLowerCase()
  const direct = bots.filter(bot => bot.kind === 'bot')
  const channels = roomsByGroup(groups, bots.filter(bot => bot.kind === 'room'))
  const timestamp = new Intl.DateTimeFormat(getLocale(), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  const roster = new Map(bots.map(bot => [bot.id, bot]))
  const rows = sessions.sorted.filter(row => targets.has(row.targetId) &&
    (!scope || row.targetId === scope) && archived === (row.archivedAtMs !== undefined))
  const filtered = rows.filter(row => !needle ||
    [titleFor(row), row.project?.cwd, targets.get(row.targetId), displayBotDescription(roster.get(row.targetId)), row.lastPreview].some(part => part?.toLocaleLowerCase().includes(needle)))
  const rank = (bot: PublicBotRecord) => {
    const index = numbered.indexOf(bot.id)
    return index < 0 ? numbered.length : index
  }
  const people = scope || archived ? [] : bots
    .filter(bot => !needle || [targets.get(bot.id), displayBotDescription(bot)].some(part => part?.toLocaleLowerCase().includes(needle)))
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
  return <Dialog className="cete_sessions_browser cete_session_search" label={t("Find sessions")}
      onClose={() => { if (editing) setEditing(undefined); else close() }}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing) return
        const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
        if (!step || history || !(e.target instanceof HTMLElement) || !e.target.matches('input[type=search], .cete_session_hit')) return
        e.preventDefault()
        const stops = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('input[type=search], .cete_session_hit'))
        stops[Math.max(0, Math.min(stops.length - 1, stops.indexOf(e.target) + step))]?.focus()
      }}>
      <div className="cete_modal_head">
        <Tabs label={t("Search in")} value={history ? 'history' : 'sessions'} onChange={view => { resetSearch(); setHistory(view === 'history') }}
          items={[{ id: 'sessions', label: t("Find sessions") }, { id: 'history', label: t("Search history") }]} />
        <select className="cete_input cete_session_scope" aria-label={t("Search scope")} value={scope}
          onChange={event => { resetSearch(); setScope(event.target.value) }}>
          <option value="">{t("All agents and rooms")}</option>
          {scope && !targets.has(scope) && <option value={scope} disabled>{t("Agent or room removed")}</option>}
          {!!direct.length && <optgroup label={t("Direct messages")}>
            {direct.map(bot => <option key={bot.id} value={bot.id}>@ {targets.get(bot.id)}</option>)}
          </optgroup>}
          {channels.map(([group, rooms]) => <optgroup key={group} label={group || t("Rooms")}>
            {rooms.map(room => <option key={room.id} value={room.id}># {targets.get(room.id)}</option>)}
          </optgroup>)}
        </select>
        <button className="cete_icon_btn" type="button" aria-label={t("Close")} onClick={close}><Icon name="close" /></button>
      </div>
      {history ? <div className="cete_modal_body">
        <HistorySearch key={scope} bots={scope ? bots.filter(bot => bot.id === scope) : bots}
          initialQuery={query} onQueryChange={setQuery} onSelect={onHistorySelect} />
      </div> : <>
      <div className="cete_session_filters">
        <input type="search" data-autofocus className="cete_input" value={query} maxLength={200} aria-label={t("Search agents, rooms or sessions")}
          placeholder={t("Search agents, rooms or sessions")} onChange={e => { resetSearch(); setQuery(e.target.value) }}
          onKeyDown={e => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
            e.preventDefault()
            if (people[0]) open(people[0].id)
            else if (filtered[0]) choose(filtered[0])
          }} />
        <button className="cete_btn cete_btn_sm" data-active={archived} aria-pressed={archived}
          onClick={() => { resetSearch(); setArchived(!archived) }}><Icon name="archive" size={14} />{archived ? t("Back to active sessions") : t("Archived")}</button>
      </div>
      <div className="cete_modal_body">
        {error && <Notice tone="error">{error}</Notice>}
        {people.length > 0 && <section className="cete_switch" aria-label={t("Agents and rooms")}>
          <h3>{t("Agents and rooms")}</h3>
          {people.map(bot => <button key={bot.id} type="button" className="cete_session_hit" onClick={() => open(bot.id)}>
            {avatarFor(bot, 28, 'idle', false)}
            <strong>{targets.get(bot.id)}</strong>
            <small>{displayBotDescription(bot) || (bot.kind === 'room' ? t("{count} members", { count: bot.memberIds.length }) : t("Agent"))}</small>
            {rank(bot) < 9 && rank(bot) < numbered.length && <kbd>{shortcutKeys(rank(bot) + 1)}</kbd>}
          </button>)}
          {filtered.length > 0 && <h3>{t("Sessions")}</h3>}
        </section>}
        {filtered.length === 0 && !people.length && <p className="cete_hint">{busy || loading ? t("Loading…") : t("No matches")}</p>}
        {(() => {
          const now = new Date()
          const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
          const startOfYesterday = startOfToday - 86_400_000
          const startOfWeek = startOfToday - 6 * 86_400_000
          const bucket = (ms: number) => ms >= startOfToday ? t("Today") : ms >= startOfYesterday ? t("Yesterday") : ms >= startOfWeek ? t("Last 7 days") : t("Earlier")
          let lastBucket = ''
          return filtered.map(row => {
            const group = bucket(row.lastAtMs ?? row.updatedAtMs)
            const showGroup = !needle && group !== lastBucket
            lastBucket = group
            return <div key={row.id}>
              {showGroup && <div className="cete_session_date_group">{group}</div>}
              <div className="cete_session_result" data-current={row.id === sessions.key}>
          {editing?.id === row.id ? <form onSubmit={e => { e.preventDefault(); void save(row, 'rename') }}>
            <input autoFocus className="cete_input" value={title} maxLength={160} aria-label={t("Session title")} onChange={e => setTitle(e.target.value)} />
            <button className="cete_btn cete_btn_primary" disabled={busy || !title.trim()}>{t("Save")}</button>
            <button type="button" className="cete_btn cete_btn_subtle" onClick={() => setEditing(undefined)}>{t("Cancel")}</button>
          </form> : <>
            <button type="button" className="cete_session_hit" onClick={() => choose(row)}>
              {avatarFor(roster.get(row.targetId)!, 28, 'idle', false)}
              <strong>{titleFor(row)}</strong>
              <small title={new Date(row.lastAtMs ?? row.updatedAtMs).toLocaleString(getLocale())}>
                {targets.get(row.targetId)}{row.project && ' · ' + (row.project.cwd || t("Managed workspace"))} · {row.draft || row.hasDraft ? t("Draft") : t("{count} messages", { count: row.messageCount })} · {timestamp.format(row.lastAtMs ?? row.updatedAtMs)}
              </small>
            </button>
            {!row.draft && <button className="cete_icon_btn" title={sessions.pins.has(row.id) ? t("Unpin") : t("Pin")} aria-pressed={sessions.pins.has(row.id)} onClick={() => sessions.pin(row.id)}><Icon name="pin" size={15} /></button>}
            <button className="cete_icon_btn" disabled={busy} title={t("Rename session")} onClick={() => { setEditing(row); setTitle(titleFor(row)) }}><Icon name="edit" size={15} /></button>
            {!row.legacy && !row.draft && <button className="cete_icon_btn" disabled={busy} title={archived ? t("Restore session") : t("Archive session")}
              onClick={() => void save(row, archived ? 'restore' : 'archive')}><Icon name={archived ? 'refresh' : 'archive'} size={15} /></button>}
          </>}
        </div></div>
          })
        })()}
      </div>
      </>}
  </Dialog>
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
        title: t("Branch · {title}", { title: sessionTitle(sessions.active).slice(0, 140) }),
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
  return <Dialog className="cete_sessions_browser" label={t("New session with handoff")} onClose={close}>
      <DialogHead title={t("New session with handoff")} onClose={close} />
      <div className="cete_modal_body">
        <Tabs label={t("Start from")} value={branch ? 'branch' : 'draft'} disabled={busy} onChange={view => setBranch(view === 'branch')}
          items={[{ id: 'draft', label: t("Handoff draft") }, { id: 'branch', label: t("Branch from a message") }]} />
        {branch ? <>
          <p className="cete_hint">{t("Start a session with the same agent or room. Only eligible text up to the selected message is included.")}</p>
          {eligible.size ? <div className="cete_session_excerpt" aria-label={t("Choose a branch point")}>
            {messages.map(m => eligible.has(m.id) && <button type="button" key={m.id} aria-pressed={selected === m.id}
              disabled={busy} title={m.text} onClick={() => setSelected(m.id)}>
              <Icon name={m.id === selected ? 'check' : 'cornerDownRight'} size={14} />
              <small className="cete_excerpt_sender">{m.senderName ? displayBotName(m.senderId, m.senderName, bots.find(b => b.id === m.senderId)) : (m.role === 'user' ? t("User") : '')}</small>
              <span>{m.text}</span>
            </button>)}
          </div> : <p className="cete_hint">{t("No complete messages are available to branch from here.")}</p>}
          {error && <Notice tone="error">{error}</Notice>}
          <button type="button" className="cete_btn cete_btn_primary" disabled={!selected || busy} onClick={() => void fork()}>{t("action::New session")}</button>
        </> : <>
        <label>{t("Hand off to")}<select data-autofocus className="cete_input" value={target} onChange={e => setTarget(e.target.value)}>
          {bots.map(bot => <option key={bot.id} value={bot.id}>{bot.kind === 'room' ? '# ' : '@ '}{displayRosterName(bot)}</option>)}
        </select></label>
        {destination?.kind === 'room' && <p className="cete_hint">{destination.memberIds.map(id => { const b = bots.find(item => item.id === id); return b ? displayRosterName(b) : '' }).filter(Boolean).join(t(", "))}</p>}
        <p className="cete_hint">{t("Select text to hand off, then edit it below. Nothing is sent automatically. Attachments stay here.")}</p>
        <div className="cete_session_excerpt">{messages.map(m => eligible.has(m.id) && (
          <button key={m.id} type="button" title={m.text} onClick={() => setText(value => [value, m.text].filter(Boolean).join('\n\n'))}>
            <Icon name="plus" size={13} /><span>{m.text}</span>
          </button>
        ))}</div>
        <textarea className="cete_input" rows={6} value={text} onChange={e => setText(e.target.value)} aria-label={t("Handoff draft")} />
        <button className="cete_btn cete_btn_primary" disabled={!text.trim() || !destination} onClick={() => start(target, text)}>
          {t("Create handoff draft")}
        </button>
        </>}
      </div>
  </Dialog>
}
