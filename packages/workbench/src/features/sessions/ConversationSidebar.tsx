import { BUTLER_ID } from '@cete/contracts/butler.ts'
import { displayRosterName, displayTaskMessage, t } from '../../i18n/index.ts'
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Viewer, type ViewerIdentity } from './Viewer.tsx'
import { SidebarButtonOptions } from '../settings/WorkbenchOptions.tsx'
import type { PublicBotRecord } from '@cete/contracts/types.ts'
import { rosterSorts, updatePreferences, useWorkbenchPreferences, type WorkbenchPreferences } from '../../preferences/workbenchPreferences.ts'
import { NeedMark, type BotStateFor } from '../attention/NeedMark.tsx'
import { readChannelGroups, roomsByGroup, saveChannelGroups } from './channelGroups.ts'
import { groupByProject, limitSessions, orderedSessions, type SessionFilter, type SessionProjectGroup } from './sessionList.ts'
import { ProjectSessions } from './ProjectSessions.tsx'
import { SessionNavigation, useSessionMenu, useSessionTree } from './SessionNavigation.tsx'
import { colorNames, SessionMarks } from './SessionActions.tsx'
import { SessionListMenu } from './SessionListMenu.tsx'
import { SidebarInbox } from './SidebarInbox.tsx'
import { useSteadyOrder } from '../../components/ui/useSteadyOrder.ts'
import type { WorkSession, WorkSessions } from './useWorkSessions.ts'
import { avatarFor } from '../../components/avatars/avatars.tsx'
import { Dialog, DialogHead } from '../../components/ui/Dialog.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import type { EditorMode } from '../agents/BotEditorModal.tsx'
import { relativeTime } from '../../components/ui/time.ts'
import { projectName } from '../workspace/projects.ts'

const PINNED_TARGETS_KEY = 'cete.pinnedTargets'
const ROSTER_ORDER_KEY = 'cete.rosterOrder.v1'

function readPinnedTargets(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(PINNED_TARGETS_KEY) || '[]')
    return Array.isArray(raw) ? new Set(raw.filter((id): id is string => typeof id === 'string')) : new Set()
  } catch { return new Set() }
}

function readRosterOrder(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(ROSTER_ORDER_KEY) || '[]')
    return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : []
  } catch { return [] }
}

function sortRoster(
  items: PublicBotRecord[],
  pins: Set<string>,
  mode: WorkbenchPreferences['rosterSort'],
  customOrder: readonly string[],
): PublicBotRecord[] {
  const orderIdx = new Map(customOrder.map((id, i) => [id, i]))
  return [...items].sort((a, b) => {
    const ap = pins.has(a.id) ? 1 : 0
    const bp = pins.has(b.id) ? 1 : 0
    if (ap !== bp) return bp - ap
    if (mode === 'activity') return (b.lastMessageAtMs ?? 0) - (a.lastMessageAtMs ?? 0)
    if (mode === 'name') return displayRosterName(a).localeCompare(displayRosterName(b), undefined, { sensitivity: 'base' })
    const ai = orderIdx.get(a.id)
    const bi = orderIdx.get(b.id)
    if (ai !== undefined && bi !== undefined) return ai - bi
    if (ai !== undefined) return -1
    if (bi !== undefined) return 1
    return 0
  })
}

/** Agents and rooms in the order the sidebar shows them. Collapsed groups are skipped, like for a reader. */
export const sidebarTargets = (shell: HTMLElement | null) =>
  [...new Set(Array.from(shell?.querySelectorAll<HTMLElement>('.cete_group_rail [data-target], .cete_channel_sections .cete_item[data-target]') ?? [],
    row => row.dataset.target!))]

// Remember only the shape of the list, never another target's text or pixel heights.
// An uncached target can be superseded by another one before either request finishes.
function RecentPlaceholders({ groups, loading, preview, global }: {
  groups: ReadonlyArray<{ cwd: string; shown: WorkSession[] }>; loading: boolean; preview: boolean; global: boolean
}) {
  const next = loading ? undefined : JSON.stringify(groups.map(group => ({
    head: groups.length > 1 && Boolean(group.cwd), rows: group.shown.map(row => !global && preview && Boolean(row.lastPreview)),
  })))
  const [shape, setShape] = useState('[]')
  useEffect(() => {
    if (next !== undefined && next !== shape) setShape(next)
  }, [next, shape])
  if (!loading) return null
  const list = (JSON.parse(shape) as Array<{ head: boolean; rows: boolean[] }>).map((group, i) => (
    <div key={i} className={global ? undefined : 'cete_project_group'}>
      {group.head && <div className="cete_project_head" />}
      {group.rows.map((second, row) => <div key={row} className={'cete_session_placeholder' + (global ? '' : ' cete_tree_session')} data-global={global || undefined}>
        <span className="cete_tree_session_text"><span>&nbsp;</span>{second && <em>&nbsp;</em>}</span>
      </div>)}
    </div>
  ))
  return <div className={global ? undefined : 'cete_tree_sessions'} data-loading="true" aria-hidden="true">{list}</div>
}

/** A collapsed group must not hide a request. */
function GroupMark({ items, botStateFor, isUnread }: {
  items: PublicBotRecord[]; botStateFor: BotStateFor; isUnread: (bot: PublicBotRecord) => boolean
}) {
  const needs = items.map(item => botStateFor(item.id).need)
  const need = needs.includes('approval') ? 'approval' : needs.includes('failed') ? 'failed' : undefined
  if (need) return <NeedMark need={need} />
  return items.some(isUnread) ? <span className="cete_unread" role="img" aria-label={t("Unread messages")} /> : null
}

interface Props {
  sessions: WorkSessions
  titleFor: (row: WorkSession) => string
  openSession: (row: WorkSession) => void
  /** `source` is a session whose project the new one shares. Null starts in the default folder. */
  startSession: (target: string, source?: string | null) => void
  /** Whether a conversation is on screen. On other pages no agent or session is highlighted. */
  chatting: boolean
  selectedId: string
  bots: PublicBotRecord[]
  isUnread: (bot: PublicBotRecord) => boolean
  isSessionUnread: (row: WorkSession) => boolean
  viewer?: ViewerIdentity
  statusWarning?: string
  onCollapseSidebar?: () => void
  onUsage: () => void
  onGuide: () => void
  botStateFor: BotStateFor
  selectItem: (id: string) => void
  setEditorMode: (value: EditorMode) => void
  openSettings: () => void
  openInbox: (id?: string) => void
  unreadInboxCount: number
  children: React.ReactNode
}

export function ConversationSidebar({
  sessions, titleFor, openSession, startSession, chatting, selectedId, bots, isUnread, isSessionUnread, viewer, statusWarning, onCollapseSidebar, onUsage, onGuide, botStateFor,
  selectItem, setEditorMode, openSettings, openInbox, unreadInboxCount, children,
}: Props) {
  const [groups, setGroups] = useState(readChannelGroups)
  const roster = useRef<HTMLDivElement>(null)
  const { collapsed, setCollapsed, treeExpanded, toggleTreeExpanded, ensureTreeExpanded, inbox, setInbox, fold, locate } =
    useSessionTree(roster, sessions, selectedId, bots, groups)
  const [pinnedTargets, setPinnedTargets] = useState<Set<string>>(readPinnedTargets)
  const [rosterOrder, setRosterOrder] = useState<string[]>(readRosterOrder)
  const [dragState, setDragState] = useState<{ id: string; kind: 'bot' | 'room' } | null>(null)
  const [dropTarget, setDropTarget] = useState<{ id: string; pos: 'before' | 'after' } | null>(null)
  const prefs = useWorkbenchPreferences()
  const [customize, setCustomize] = useState(false)
  const { sidebarLayout, rosterSort } = prefs
  const togglePinTarget = (id: string) => {
    setPinnedTargets(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      try { localStorage.setItem(PINNED_TARGETS_KEY, JSON.stringify([...next])) } catch {}
      return next
    })
  }
  const rosterSortIndex = rosterSorts.findIndex(([id]) => id === rosterSort)
  const cycleRosterSort = () => updatePreferences({ rosterSort: rosterSorts[(rosterSortIndex + 1) % rosterSorts.length]![0] })
  const rosterSortLabel = t((rosterSorts[rosterSortIndex] ?? rosterSorts[0])[1])
  const isDarkUi = prefs.theme === 'dark' || (prefs.theme === 'system' && typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches)
  const toggleTheme = () => updatePreferences({ theme: isDarkUi ? 'light' : 'dark' })
  const [unreadOnly, setUnreadOnly] = useState(false)
  const { bindings, openMenu, menu } = useSessionMenu(sessions)
  const [tag, setTag] = useState(-1)
  const [status, setStatus] = useState<SessionFilter>('active')
  const clearFilters = () => { setStatus('active'); setTag(-1) }
  useLayoutEffect(() => {
    if (sessions.key.startsWith('draft:')) {
      setInbox(false)
      clearFilters()
      if (selectedId) ensureTreeExpanded(selectedId)
    }
  }, [sessions.key, selectedId])
  const [grouping, setGrouping] = useState<PublicBotRecord>()
  const [groupName, setGroupName] = useState('')
  useLayoutEffect(() => {
    const list = roster.current
    const current = list?.querySelector<HTMLElement>('.cete_item[data-selected=true]')
    if (!list || !current) return
    const showCurrent = () => {
      const view = list.getBoundingClientRect()
      const row = current.getBoundingClientRect()
      if (row.top < view.top) list.scrollTop += row.top - view.top
      else if (row.bottom > view.bottom) list.scrollTop += row.bottom - view.bottom
    }
    showCurrent()
    const resize = new ResizeObserver(showCurrent)
    resize.observe(list)
    return () => resize.disconnect()
  }, [selectedId, collapsed, chatting])
  const [pointing, setPointing] = useState(false)
  const intent = [rosterSort, ...rosterOrder, '|', ...pinnedTargets].join('\n')
  const soloBots = useSteadyOrder(sortRoster(bots.filter(b => b.kind === 'bot'), pinnedTargets, rosterSort, rosterOrder), pointing, intent)
  const allRooms = useSteadyOrder(sortRoster(bots.filter(b => b.kind === 'room'), pinnedTargets, rosterSort, rosterOrder), pointing, intent)
  const sorted = useSteadyOrder(sessions.sorted, pointing, [prefs.sessionSort, ...sessions.pins].join('\n'))
  const botMap = new Map(bots.map(b => [b.id, b]))
  const groupFor = (room: PublicBotRecord) => groups.get(room.id) ?? ''
  const moveToGroup = (id: string, name: string) => {
    const next = new Map(groups)
    if (name) next.set(id, name)
    else next.delete(id)
    setGroups(next)
    saveChannelGroups(next)
  }
  const reorderRoster = (dragId: string, targetId: string, pos: 'before' | 'after', kind: 'bot' | 'room') => {
    if (dragId === targetId) return
    const currentList = (kind === 'bot' ? soloBots : allRooms).map(b => b.id)
    const fromIdx = currentList.indexOf(dragId)
    const toIdx = currentList.indexOf(targetId)
    if (fromIdx < 0 || toIdx < 0) return
    // Align pin membership with drop target so dragging above pinned items or below unpinned items works naturally.
    const targetPinned = pinnedTargets.has(targetId)
    const dragPinned = pinnedTargets.has(dragId)
    if (targetPinned !== dragPinned) {
      setPinnedTargets(prev => {
        const next = new Set(prev)
        if (targetPinned) next.add(dragId)
        else next.delete(dragId)
        try { localStorage.setItem(PINNED_TARGETS_KEY, JSON.stringify([...next])) } catch {}
        return next
      })
    }
    // When dragging a channel onto a channel in another group, move it into that group too.
    if (kind === 'room') {
      const draggedRoom = botMap.get(dragId)
      const targetRoom = botMap.get(targetId)
      if (draggedRoom && targetRoom && groupFor(draggedRoom) !== groupFor(targetRoom)) moveToGroup(dragId, groupFor(targetRoom))
    }
    const nextKindIds = currentList.filter(id => id !== dragId)
    const insertAt = nextKindIds.indexOf(targetId) + (pos === 'after' ? 1 : 0)
    nextKindIds.splice(insertAt, 0, dragId)
    const otherKindIds = (kind === 'bot' ? allRooms : soloBots).map(b => b.id)
    const combined = kind === 'bot' ? [...nextKindIds, ...otherKindIds] : [...otherKindIds, ...nextKindIds]
    setRosterOrder(combined)
    try { localStorage.setItem(ROSTER_ORDER_KEY, JSON.stringify(combined)) } catch {}
    if (rosterSort !== 'default') updatePreferences({ rosterSort: 'default' })
  }
  const treeMode = prefs.sessionScope === 'tree'
  const globalRecent = prefs.sessionScope === 'all'
  const visible = sorted.filter(row => botMap.has(row.targetId) && (tag < 0 || row.tags?.some(item => item.color === tag)))
  const listed = (target: string) => orderedSessions(visible, target, sessions.key, sessions.pins, status, prefs, titleFor)
  const projectsOf = (bot: PublicBotRecord, rows: WorkSession[]) => groupByProject(rows, bot.cwd ?? '', sessions.key, prefs.recentLimit)
  const selected = bots.find(bot => bot.id === selectedId)
  const recentProjects = treeMode || globalRecent || !selected ? [] : projectsOf(selected, listed(selected.id))
  const recent = globalRecent ? limitSessions(listed('*'), sessions.key, prefs.recentLimit) : recentProjects.flatMap(group => group.shown)
  const loadingRecent = treeMode
    ? false
    : globalRecent
      ? (!sessions.allLoaded && !sessions.catalog.has(selectedId) && !sessions.error && !recent.length)
      : (!sessions.catalog.has(selectedId) && !sessions.error && !recent.length)
  const roomGroups = roomsByGroup(groups, allRooms)
  const minimal = bots.length === 1 && selected?.id === BUTLER_ID &&
    !sessions.error && !unreadInboxCount && !sessions.sorted.some(row => row.messageCount || !row.legacy)
  const rail = sidebarLayout === 'rail' && !minimal && allRooms.length > 0
  // The rail opens one room at a time, or all agents.
  const openRoom = rail && selected?.kind === 'room' ? selected : undefined
  const [lastAgent, setLastAgent] = useState('')
  if (selected?.kind === 'bot' && selected.id !== lastAgent) setLastAgent(selected.id)
  const agentTile = botMap.get(lastAgent) ?? soloBots[0]
  // After the title, so titles start on the same line. A draft says so where the time would be.
  const statusIcon = (row: WorkSession, size: number) => row.archivedAtMs !== undefined ? <Icon name="archive" size={size} />
    : sessions.pins.has(row.id) ? <Icon name="pin" size={size} /> : null
  const toggle = (key: string) => setCollapsed(prev => ({ ...prev, [key]: !prev[key] }))
  const dragProps = (bot: PublicBotRecord): React.HTMLAttributes<HTMLElement> & { 'data-drop'?: string } => {
    const position = (e: React.DragEvent) => {
      const rect = e.currentTarget.getBoundingClientRect()
      return e.clientY < rect.top + rect.height / 2 ? 'before' as const : 'after' as const
    }
    const accepts = dragState !== null && dragState.kind === bot.kind && dragState.id !== bot.id
    return {
      draggable: true,
      'data-drop': dropTarget?.id === bot.id ? dropTarget.pos : undefined,
      onDragStart: e => {
        setDragState({ id: bot.id, kind: bot.kind })
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', bot.id)
      },
      onDragOver: e => {
        if (!accepts) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        const pos = position(e)
        setDropTarget(prev => (prev?.id === bot.id && prev.pos === pos ? prev : { id: bot.id, pos }))
      },
      onDragLeave: e => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropTarget(prev => (prev?.id === bot.id ? null : prev))
      },
      onDrop: e => {
        if (!accepts) return
        e.preventDefault()
        reorderRoster(dragState.id, bot.id, position(e), bot.kind)
        setDragState(null)
        setDropTarget(null)
      },
      onDragEnd: () => { setDragState(null); setDropTarget(null) },
    }
  }
  const renderProjects = (bot: PublicBotRecord, list: SessionProjectGroup[]) => {
    const key = (folder: string) => bot.id + '\n' + folder
    return <ProjectSessions bindings={bindings} openMenu={openMenu} groups={list} current={chatting && bot.id === selectedId ? sessions.key : undefined} preview={prefs.sessionPreview}
      titleFor={titleFor} isUnread={isSessionUnread} mark={statusIcon} open={openSession}
      start={group => startSession(bot.id, group.rows.find(row => row.project && !row.draft)?.id ?? null)}
      isFolded={folder => treeExpanded[key(folder)] === false}
      toggle={folder => toggleTreeExpanded(key(folder), treeExpanded[key(folder)] !== false)} />
  }
  const renderRosterItem = (bot: PublicBotRecord) => {
    const name = displayRosterName(bot)
    const live = botStateFor(bot.id)
    const preview = live.label ?? live.note ?? (displayTaskMessage(bot.lastMessagePreview ?? ''))
    const unread = isUnread(bot)
    const pinned = pinnedTargets.has(bot.id)
    const allTargetSessions = treeMode ? listed(bot.id) : []
    const hasTreeSessions = treeMode && (status !== 'active'
      ? allTargetSessions.length > 0
      : allTargetSessions.length > 1 || allTargetSessions.some(r => r.messageCount) || allTargetSessions.some(r => Boolean(r.draft) || Boolean(r.title) || Boolean(r.tags?.length) || r.muted || Boolean(r.project) || sessions.pins.has(r.id)))
    const expanded = hasTreeSessions && (bot.id in treeExpanded ? Boolean(treeExpanded[bot.id]) : true)
    const projects = expanded ? projectsOf(bot, allTargetSessions) : []
    // The sessions below already show their own marks and times.
    const shownBelow = projects.some(group => group.shown.length)
    const unreadRows = projects.flatMap(group => group.rows.filter(isSessionUnread).map(row => group.shown.includes(row)))
    const unreadBelow = unreadRows.length > 0 && !unreadRows.includes(false)
    return (
      <div key={bot.id} className="cete_tree_node">
        <div
          role="button"
          tabIndex={0}
          {...dragProps(bot)}
          className="cete_item" data-channel={bot.kind === 'room'}
          data-pinned={pinned || undefined}
          data-dragging={dragState?.id === bot.id || undefined}
          data-target={bot.id}
          data-selected={chatting && bot.id === selectedId}
          data-live={live.label !== undefined && !live.need}
          data-need={live.need}
          onClick={() => selectItem(bot.id)}
          onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); selectItem(bot.id) } }}
        >
          {avatarFor(bot, 28, live.state, live.state !== 'idle' && bot.id !== selectedId)}
          <div className="cete_item_meta">
            <div className="cete_item_name">
              <span title={name}>{name}</span>
              {hasTreeSessions && (
                <button
                  type="button"
                  className="cete_tree_toggle"
                  aria-expanded={expanded}
                  title={expanded ? t("Collapse sessions") : t("Expand sessions")}
                  aria-label={expanded ? t("Collapse sessions") : t("Expand sessions")}
                  onClick={event => { event.stopPropagation(); toggleTreeExpanded(bot.id, expanded) }}
                >
                  <Icon name={expanded ? 'chevronDown' : 'chevronRight'} size={12} />
                </button>
              )}
              {bot.mode === 'agent' && bot.kind === 'bot' ? <span className="cete_agent_mark" title={t("Agent mode · Can call tools")}><Icon name="terminal" size={12} strokeWidth={1.9} /></span> : null}
            </div>
            {preview && <div className="cete_item_sub" data-live={live.label !== undefined && !live.need} data-need={live.need}>{preview}</div>}
          </div>
          <div className="cete_item_tail">
            {pinned && <span className="cete_pin_mark" title={t("Pinned")}><Icon name="pin" size={10} /></span>}
            {live.need ? <NeedMark need={live.need} /> : unread && !unreadBelow ? <span className="cete_unread" role="img" aria-label={t("Unread messages")} /> : !shownBelow && <span className="cete_item_time">{relativeTime(bot.lastMessageAtMs, true)}</span>}
            <span className="cete_item_actions">
              <button type="button" className="cete_icon_btn" data-active={pinned || undefined} title={pinned ? t("Unpin") : t("Pin")} aria-label={pinned ? t("Unpin") : t("Pin")}
                onClick={event => { event.stopPropagation(); togglePinTarget(bot.id) }}>
                <Icon name="pin" size={13} />
              </button>
              {bot.kind === 'room' && <button type="button" className="cete_icon_btn cete_item_group" title={t("Move to group")} aria-label={t("Move to group")}
                onClick={event => { event.stopPropagation(); setGrouping(bot); setGroupName(groupFor(bot)) }}>
                <Icon name="folder" size={13} />
              </button>}
              <button type="button" className="cete_icon_btn cete_item_new" title={t("New session with {name}", { name })} aria-label={t("New session with {name}", { name })}
                onClick={event => { event.stopPropagation(); ensureTreeExpanded(bot.id); startSession(bot.id) }}>
                <Icon name="plus" size={14} />
              </button>
              <button
                type="button"
                className="cete_icon_btn cete_item_edit"
                title={t("Edit")}
                aria-label={t("Edit")}
                onClick={(e) => { e.stopPropagation(); setEditorMode({ open: true, target: bot }) }}
              >
                <Icon name="more" size={14} />
              </button>
            </span>
          </div>
        </div>
        {expanded && (
          <div className="cete_tree_sessions">
            {renderProjects(bot, projects)}
            {projects.some(group => group.rows.length > group.shown.length) && (
              <button type="button" className="cete_tree_more" onClick={() => sessions.openBrowser(bot.id)}>
                {t("View all {count} sessions…", { count: allTargetSessions.length })}
              </button>
            )}
          </div>
        )}
      </div>
    )
  }

  const createButton = (kind: 'bot' | 'room') => {
    const label = kind === 'room' ? t("New room") : t("New agent")
    return <button type="button" className="cete_icon_btn cete_roster_create" title={label} aria-label={label}
      onClick={() => setEditorMode({ open: true, target: null, defaultKind: kind })}>
      <Icon name="plus" size={16} />
    </button>
  }
  const renderSection = (key: string, title: string, items: PublicBotRecord[]) => (
    <div key={key} className="cete_section">
      <div className="cete_section_head">
        <button type="button" className="cete_section_toggle" aria-expanded={!collapsed[key]} onClick={() => setCollapsed(c => ({ ...c, [key]: !c[key] }))}>
          <span>{title}</span>
          {collapsed[key] && <span className="cete_section_count">{items.length}</span>}
          <Icon name={collapsed[key] ? 'chevronRight' : 'chevronDown'} size={12} />
          {collapsed[key] && <GroupMark items={items} botStateFor={botStateFor} isUnread={isUnread} />}
        </button>
        <div className="cete_section_acts">
          {items.length > 1 && <button
            type="button"
            className="cete_icon_btn"
            data-active={rosterSort !== 'default' || undefined}
            title={rosterSortLabel}
            aria-label={rosterSortLabel}
            onClick={cycleRosterSort}
          >
            <Icon name="sort" size={13} />
          </button>}
          {key === 'bots' ? createButton('bot') : key === 'rooms:' && createButton('room')}
        </div>
      </div>
      {!collapsed[key] ? (
        <div className="cete_section_list">
          {items.length === 0 ? <div className="cete_section_empty">{t("No entries yet")}</div> : items.map(renderRosterItem)}
        </div>
      ) : null}
    </div>
  )

  return (
    <><aside className="cete_sidebar" data-rail={rail || undefined} onContextMenu={event => {
      if (!(event.target instanceof Element && event.target.closest('.cete_workspace_nav'))) return
      event.preventDefault()
      setCustomize(true)
    }}>
      {menu}
      <div className="cete_sidebar_top" data-window-drag="">
        <div data-window-drag-controls="">
          {prefs.buttonOrder.map(action => {
            if (prefs.hiddenButtons.includes(action)) return null
            if (action === 'collapse') return onCollapseSidebar && (
              <button key={action} type="button" className="cete_icon_btn cete_sidebar_collapse_btn" title={t("Collapse sidebar")} aria-label={t("Collapse sidebar")} onClick={onCollapseSidebar}>
                <Icon name="sidebar" size={16} />
              </button>
            )
            if (!selected || minimal) return null
            if (action === 'filters') return <SessionListMenu key={action} tag={tag} setTag={setTag} inbox={inbox}
              switchList={value => { setInbox(value); setCollapsed(c => ({ ...c, recent: false })) }}
              filter={status} setFilter={setStatus} unreadOnly={unreadOnly} setUnreadOnly={setUnreadOnly} />
            return <SessionNavigation key={action} action={action} collapsed={!!collapsed.bots && !!collapsed.recent} fold={fold}
              hidden={!listed(globalRecent ? '*' : selectedId).some(row => row.id === sessions.key)}
              clear={() => { clearFilters(); if (sessions.active?.archivedAtMs) setStatus('all') }} locate={locate} />
          })}
        </div>
      </div>
      {rail && <nav className="cete_group_rail" aria-label={t("Room")}>
        {agentTile && <button type="button" title={t("Direct messages")} aria-label={t("Direct messages")} aria-pressed={!openRoom} data-target={agentTile.id}
          onClick={() => selectItem(agentTile.id)}>
          <Icon name="user" size={20} />
          {openRoom && <GroupMark items={soloBots} botStateFor={botStateFor} isUnread={isUnread} />}
        </button>}
        {roomGroups.map(([group, rooms]) => <React.Fragment key={group}>
          <hr title={group || undefined} />
          {rooms.map(room => {
            const live = botStateFor(room.id)
            const name = displayRosterName(room)
            return <button type="button" key={room.id} {...dragProps(room)} title={name} aria-label={name} data-target={room.id}
              aria-pressed={room === openRoom} onClick={() => selectItem(room.id)}>
              {avatarFor(room, 40, live.state, live.state !== 'idle' && room !== openRoom)}
              {room !== openRoom && <GroupMark items={[room]} botStateFor={botStateFor} isUnread={isUnread} />}
            </button>
          })}
        </React.Fragment>)}
        {createButton('room')}
      </nav>}
      {children}

      <div ref={roster} className="cete_sidebar_scroll" onPointerEnter={() => setPointing(true)} onPointerLeave={() => setPointing(false)}>
        {treeMode && selected && !minimal && inbox && (
          <div className="cete_sessions_recent">
            <div className="cete_recent_bar">
              <button type="button" className="cete_recent_head" aria-expanded={!collapsed.recent} onClick={() => toggle('recent')}>
                <span>{unreadOnly ? t("filter::Unread") : t("Inbox")}</span>
                <Icon name={collapsed.recent ? 'chevronRight' : 'chevronDown'} size={12} />
              </button>
              <button type="button" className="cete_icon_btn" title={t("Open inbox")} aria-label={t("Open inbox")} onClick={() => openInbox()}>
                <Icon name="external" size={15} />
              </button>
              <button type="button" className="cete_icon_btn" title={t("Close")} aria-label={t("Close")} onClick={() => setInbox(false)}>
                <Icon name="close" size={14} />
              </button>
            </div>
            {!collapsed.recent && <SidebarInbox unreadCount={unreadInboxCount} unreadOnly={unreadOnly}
              limit={prefs.recentLimit} preview={prefs.sessionPreview} openInbox={openInbox} />}
          </div>
        )}
        {treeMode && selected && !minimal && !inbox && (tag >= 0 || status !== 'active') && (
          <div className="cete_tree_filter_bar">
            <span>{tag >= 0 ? t(colorNames[tag]!) + ' · ' : ''}{status === 'archived' ? t("Archived") : status === 'drafts' ? t("Drafts") : status === 'pinned' ? t("filter::Pinned") : t("All sessions")}</span>
            <button type="button" className="cete_text_action" onClick={clearFilters}>{t("Clear filters")}</button>
          </div>
        )}
        {!treeMode && selected && !minimal && <div className="cete_sessions_recent" aria-busy={!collapsed.recent && !inbox && loadingRecent}>
          <div className="cete_recent_bar">
            <button type="button" className="cete_recent_head" aria-expanded={!collapsed.recent} onClick={() => toggle('recent')}>
              {inbox ? <span>{unreadOnly ? t("filter::Unread") : t("Inbox")}</span> : <>
                <span>{status === 'archived' ? t("Archived") : status === 'drafts' ? t("Drafts") : status === 'pinned' ? t("filter::Pinned")
                  : status === 'active' && prefs.sessionSort === 'activity' ? t("Recent sessions") : t("Session list")}</span>
                {!globalRecent && <small>· {displayRosterName(selected)}</small>}
              </>}
              <Icon name={collapsed.recent ? 'chevronRight' : 'chevronDown'} size={12} />
            </button>
            {inbox ? <button type="button" className="cete_icon_btn" title={t("Open inbox")} aria-label={t("Open inbox")} onClick={() => openInbox()}>
              <Icon name="external" size={15} />
            </button> : <button type="button" className="cete_icon_btn" title={t("Switch session")} aria-label={t("Switch session")} onClick={() => sessions.setBrowser(true)}>
              <Icon name="history" size={15} />
            </button>}
          </div>
          {!collapsed.recent && inbox && <SidebarInbox unreadCount={unreadInboxCount} unreadOnly={unreadOnly}
            limit={prefs.recentLimit} preview={prefs.sessionPreview} openInbox={openInbox} />}
          {!collapsed.recent && !inbox && <RecentPlaceholders groups={globalRecent ? [{ cwd: '', shown: recent }] : recentProjects} loading={loadingRecent} preview={prefs.sessionPreview} global={globalRecent} />}
          {!collapsed.recent && !inbox && !loadingRecent && !recent.length && (status !== 'active' || tag >= 0) &&
            <button type="button" className="cete_text_action" onClick={clearFilters}>{t("No matches. Clear filter")}</button>}
          {!collapsed.recent && !inbox && recentProjects.length > 0 && <div className="cete_tree_sessions">{renderProjects(selected, recentProjects)}</div>}
          {!collapsed.recent && !inbox && globalRecent && recent.map(row => {
            const owner = botMap.get(row.targetId)
            const ownerName = owner ? displayRosterName(owner) : ''
            const subParts = [owner?.kind === 'room' ? `# ${ownerName}` : ownerName, row.project && projectName(row.project.cwd),
              prefs.sessionPreview && row.lastPreview && displayTaskMessage(row.lastPreview)].filter(Boolean)
            return (
              <div key={row.id} className="cete_session_wrap">
                <button type="button" {...bindings(row)} className="cete_session_row" data-global="true" aria-current={chatting && row.id === sessions.key}
                  title={[titleFor(row), ownerName, row.project?.cwd].filter(Boolean).join('\n')} onClick={() => openSession(row)}>
                  {owner ? avatarFor(owner, 22, botStateFor(owner.id).state, false) : <Icon name="chat" size={14} />}
                  <span className="cete_session_row_body">
                    <span className="cete_session_row_top">
                      <span className="cete_session_row_title">{titleFor(row)}</span>
                      <SessionMarks row={row} />
                      {isSessionUnread(row) && <i className="cete_unread" role="img" aria-label={t("Unread messages")} />}
                      {statusIcon(row, 11)}
                      <small>{row.draft || row.hasDraft ? t("Draft") : relativeTime(row.lastAtMs, true)}</small>
                    </span>
                    <em className="cete_session_row_sub">{subParts.join(' · ') || '\u00a0'}</em>
                  </span>
                </button>
                <button type="button" className="cete_icon_btn cete_session_more" title={t("More actions")} aria-label={t("More session actions")}
                  onClick={event => { event.stopPropagation(); openMenu(row, event.currentTarget) }}>
                  <Icon name="more" size={13} />
                </button>
              </div>
            )
          })}
          {!inbox && sessions.error && <button type="button" className="cete_text_action" onClick={() => void sessions.refresh(selectedId)}>{t("Retry loading sessions")}</button>}
        </div>}
        <div className="cete_channel_sections">
          {openRoom ? renderRosterItem(openRoom) : <>
            {!rail && !roomGroups.some(([group]) => !group) && renderSection('rooms:', t("Rooms"), [])}
            {!rail && roomGroups.map(([group, rooms]) => renderSection('rooms:' + group, group || t("Rooms"), rooms))}
            {renderSection('bots', t("Agents"), soloBots)}
          </>}
        </div>
      </div>

      {grouping && <Dialog className="cete_group_dialog" label={t("Move to group")} onClose={() => setGrouping(undefined)}>
        <form onSubmit={event => {
            event.preventDefault()
            moveToGroup(grouping.id, groupName.trim())
            setGrouping(undefined)
          }}>
          <DialogHead title={t("Move to group") + ' · ' + displayRosterName(grouping)} onClose={() => setGrouping(undefined)} />
          <div className="cete_modal_body cete_group_form">
          <input className="cete_input" data-autofocus maxLength={48} aria-label={t("Group name")} value={groupName} onChange={e => setGroupName(e.target.value)} placeholder={t("Leave empty for no group")} />
          {roomGroups.some(([name]) => name) && <select className="cete_input" aria-label={t("Choose an existing group")} value="" onChange={event => setGroupName(event.target.value)}>
            <option disabled value="">{t("Choose an existing group")}</option>
            {roomGroups.map(([name]) => name && <option key={name} value={name}>{name}</option>)}
          </select>}
          <small>{t("Enter a new group or select an existing one. This only changes the local sidebar. Room membership and permissions stay the same.")}</small>
          </div>
          <div className="cete_modal_foot">
            <button type="button" className="cete_btn" onClick={() => setGrouping(undefined)}>{t("Cancel")}</button>
            <button className="cete_btn cete_btn_primary">{t("Save")}</button>
          </div>
        </form>
      </Dialog>}
      <div className="cete_sidebar_foot">
        <Viewer identity={viewer} warning={statusWarning} dark={isDarkUi} onSettings={openSettings} onToggleTheme={toggleTheme} onCustomize={() => setCustomize(true)}
          onUsage={onUsage} onGuide={onGuide} />
        <button type="button" className="cete_icon_btn" title={t("Settings")} aria-label={t("Settings")} onClick={openSettings}>
          <Icon name="settings" size={16} />
        </button>
      </div>
    </aside>
      {customize && <Dialog className="cete_sidebar_options" label={t("Customize sidebar")} onClose={() => setCustomize(false)}>
        <DialogHead title={t("Customize sidebar")} onClose={() => setCustomize(false)} />
        <div className="cete_modal_body">
          <SidebarButtonOptions />
        </div>
      </Dialog>}
    </>
  )
}
