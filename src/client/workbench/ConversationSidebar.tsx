import { displayBotDescription, displayBotName, displayTaskMessage, t } from '../i18n.ts'
import React, { useLayoutEffect, useRef, useState } from 'react'
import { Viewer, type ViewerIdentity } from './Viewer.tsx'
import type { PublicBotRecord } from '../../shared/types.ts'
import { updatePreferences, useWorkbenchPreferences, type WorkbenchPreferences } from '../workbenchPreferences.ts'
import { channelGroupName, readChannelGroups } from './channelGroups.ts'
import { sessionList, type SessionFilter } from './sessionList.ts'
import { SessionListMenu } from './SessionListMenu.tsx'
import { SidebarInbox } from './SidebarInbox.tsx'
import type { WorkSession, WorkSessions } from './useWorkSessions.ts'
import { menuHighlight } from '../menuHighlight.ts'
import { CeteLogo } from '../avatars.tsx'
import { Icon } from '../icons.tsx'
import { avatarFor, type EditorMode, type BotStateFor, type Conversation } from './display.tsx'

const PINNED_TARGETS_KEY = 'cete.pinnedTargets'
const TREE_EXPANDED_KEY = 'cete.treeExpanded.v1'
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

function readTreeExpanded(): Record<string, boolean> {
  try {
    const raw = JSON.parse(localStorage.getItem(TREE_EXPANDED_KEY) || '{}')
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const out: Record<string, boolean> = {}
    for (const [k, v] of Object.entries(raw)) if (typeof v === 'boolean') out[k] = v
    return out
  } catch { return {} }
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
    if (mode === 'name') return displayBotName(a.id, a.name).localeCompare(displayBotName(b.id, b.name), undefined, { sensitivity: 'base' })
    const ai = orderIdx.get(a.id)
    const bi = orderIdx.get(b.id)
    if (ai !== undefined && bi !== undefined) return ai - bi
    if (ai !== undefined) return -1
    if (bi !== undefined) return 1
    return 0
  })
}

const ROSTER_SORT_ORDER: readonly WorkbenchPreferences['rosterSort'][] = ['default', 'activity', 'name']

function relativeTime(ts?: number): string {
  if (!ts) return ''
  const diff = Date.now() - ts
  if (diff < 60_000) return t("刚刚")
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h`
  return `${Math.floor(diff / 86_400_000)}d`
}

// Remember only the number of detail lines, never another target's text or pixel heights.
// An uncached target can be superseded by another one before either request finishes.
function RecentPlaceholders({ rows, loading, preview }: {
  rows: WorkSession[]; loading: boolean; preview: boolean
}) {
  const [layout, setLayout] = useState<number[]>([])
  if (!loading) {
    const lines = rows.map(row => Number(Boolean(row.project)) + Number(preview && Boolean(row.lastPreview)))
    if (lines.length !== layout.length || lines.some((count, i) => count !== layout[i])) setLayout(lines)
    return null
  }
  return layout.map((count, i) => (
    <div key={i} className="cete_session_placeholder" aria-hidden="true">
      <span>&nbsp;{Array.from({ length: count }, (_, line) => <em key={line}>&nbsp;</em>)}</span>
    </div>
  ))
}

/** An icon as well as a color, because the state must survive color blindness and grayscale. */
function NeedMark({ need }: { need: 'approval' | 'failed' }) {
  const label = need === 'approval' ? t("等你批准") : t("回复失败")
  return <span className="cete_need" data-need={need} role="img" aria-label={label} title={label}><Icon name={need === 'approval' ? 'ask' : 'alert'} size={15} strokeWidth={2} /></span>
}

/** A collapsed group must not hide a request. */
function GroupMark({ items, botStateFor, isUnread }: {
  items: PublicBotRecord[]; botStateFor: BotStateFor; isUnread: (bot: PublicBotRecord) => boolean
}) {
  const needs = items.map(item => botStateFor(item.id).need)
  const need = needs.includes('approval') ? 'approval' : needs.includes('failed') ? 'failed' : undefined
  if (need) return <NeedMark need={need} />
  return items.some(isUnread) ? <span className="cete_unread" role="img" aria-label={t("未读消息")} /> : null
}

interface Props {
  sessions: WorkSessions
  titleFor: (row: WorkSession) => string
  openSession: (row: WorkSession) => void
  startSession: (target: string) => void
  settingsOpen: boolean
  selectedId: string
  bots: PublicBotRecord[]
  isUnread: (bot: PublicBotRecord) => boolean
  isSessionUnread: (row: WorkSession) => boolean
  settingsTriggerRef: React.RefObject<HTMLButtonElement | null>
  viewer?: ViewerIdentity
  statusSummary?: string
  statusTone?: 'ok' | 'warn'
  onCollapseSidebar?: () => void
  onBrandAction?: (action: 'agent' | 'team' | 'market' | 'skills' | 'usage' | 'schedule' | 'guide') => void
  botStateFor: BotStateFor
  selectItem: (id: string) => void
  setEditorMode: (value: EditorMode) => void
  openSettings: () => void
  openInbox: (id?: string) => void
  unreadInboxCount: number
  onRefresh: () => void
  children: React.ReactNode
  conversation: Pick<Conversation,
    'run'>
}

export function ConversationSidebar({
  sessions, titleFor, openSession, startSession, settingsOpen, selectedId, bots, isUnread, isSessionUnread, settingsTriggerRef, viewer, statusSummary, statusTone, onCollapseSidebar, onBrandAction, botStateFor,
  selectItem, setEditorMode, openSettings, openInbox, unreadInboxCount, onRefresh, children, conversation,
}: Props) {
  const { run } = conversation
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [treeExpanded, setTreeExpanded] = useState<Record<string, boolean>>(readTreeExpanded)
  const [brandOpen, setBrandOpen] = useState(false)
  const brandRef = useRef<HTMLDivElement>(null)
  const [pinnedTargets, setPinnedTargets] = useState<Set<string>>(readPinnedTargets)
  const [rosterOrder, setRosterOrder] = useState<string[]>(readRosterOrder)
  const [dragState, setDragState] = useState<{ id: string; kind: 'bot' | 'room' } | null>(null)
  const [dropTarget, setDropTarget] = useState<{ id: string; pos: 'before' | 'after' } | null>(null)
  const prefs = useWorkbenchPreferences()
  const { sidebarLayout, rosterSort } = prefs
  const toggleTreeExpanded = (id: string, current: boolean) => {
    setTreeExpanded(prev => {
      const next = { ...prev, [id]: !current }
      try { localStorage.setItem(TREE_EXPANDED_KEY, JSON.stringify(next)) } catch {}
      return next
    })
  }
  const ensureTreeExpanded = (id: string) => {
    setTreeExpanded(prev => {
      if (prev[id] === true) return prev
      const next = { ...prev, [id]: true }
      try { localStorage.setItem(TREE_EXPANDED_KEY, JSON.stringify(next)) } catch {}
      return next
    })
  }
  const togglePinTarget = (id: string) => {
    setPinnedTargets(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      try { localStorage.setItem(PINNED_TARGETS_KEY, JSON.stringify([...next])) } catch {}
      return next
    })
  }
  const cycleRosterSort = () => {
    const idx = ROSTER_SORT_ORDER.indexOf(rosterSort)
    const next = ROSTER_SORT_ORDER[(idx + 1) % ROSTER_SORT_ORDER.length]!
    updatePreferences({ rosterSort: next })
  }
  const rosterSortLabel = rosterSort === 'activity' ? t("排序：最近活跃") : rosterSort === 'name' ? t("排序：按名称") : t("排序：手动顺序")
  const isDarkUi = prefs.theme === 'dark' || (prefs.theme === 'system' && typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches)
  const toggleTheme = () => updatePreferences({ theme: isDarkUi ? 'light' : 'dark' })
  const [inbox, setInbox] = useState(false)
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [status, setStatus] = useState<SessionFilter>('active')
  useLayoutEffect(() => {
    if (sessions.key.startsWith('draft:')) {
      setInbox(false)
      setStatus('active')
      if (selectedId) ensureTreeExpanded(selectedId)
    }
  }, [sessions.key, selectedId])
  const [project, setProject] = useState('*')
  const [groups, setGroups] = useState(readChannelGroups)
  const [grouping, setGrouping] = useState<PublicBotRecord>()
  const [groupName, setGroupName] = useState('')
  const roster = useRef<HTMLDivElement>(null)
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
  }, [selectedId, collapsed])
  const soloBots = sortRoster(bots.filter(b => b.kind === 'bot'), pinnedTargets, rosterSort, rosterOrder)
  const allRooms = sortRoster(bots.filter(b => b.kind === 'room'), pinnedTargets, rosterSort, rosterOrder)
  const botMap = new Map(bots.map(b => [b.id, b]))
  const groupFor = (room: PublicBotRecord) => channelGroupName(groups, room.id)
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
      if (draggedRoom && targetRoom) {
        const srcGroup = groupFor(draggedRoom)
        const dstGroup = groupFor(targetRoom)
        if (srcGroup !== dstGroup) {
          const nextGroups = new Map(groups)
          nextGroups.set(dragId, dstGroup === t("已有群聊") ? '' : dstGroup)
          setGroups(nextGroups)
          try { localStorage.setItem('cete.channelGroups', JSON.stringify([...nextGroups])) } catch {}
        }
      }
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
  const projectOf = (row: WorkSession) => row.project?.cwd ?? botMap.get(row.targetId)?.cwd ?? ''
  const projects = [...new Set([...bots.map(bot => bot.cwd ?? ''), ...sessions.sorted.map(projectOf)])]
  const filter = sidebarLayout === 'project' && projects.includes(project) ? project : '*'
  const treeMode = prefs.sessionScope === 'tree'
  const globalRecent = prefs.sessionScope === 'all'
  const visible = sessions.sorted.filter(row => botMap.has(row.targetId) && (filter === '*' || projectOf(row) === filter))
  const recent = treeMode ? [] : sessionList(visible, globalRecent ? '*' : selectedId, sessions.key, sessions.pins, status, prefs, titleFor)
  const loadingRecent = treeMode
    ? false
    : globalRecent
      ? (!sessions.allLoaded && !sessions.catalog.has(selectedId) && !sessions.error && !recent.length)
      : (!sessions.catalog.has(selectedId) && !sessions.error && !recent.length)
  const rooms = allRooms.filter(room => filter === '*' || filter === (room.cwd ?? '') || visible.some(row => row.targetId === room.id))

  const channels = new Map<string, PublicBotRecord[]>()
  for (const room of rooms) {
    const group = groupFor(room)
    channels.set(group, [...(channels.get(group) ?? []), room])
  }
  const selected = bots.find(bot => bot.id === selectedId)
  const minimal = bots.length === 1 && selected?.id === 'bot-assistant' &&
    !sessions.error && !unreadInboxCount && !sessions.sorted.some(row => row.messageCount || !row.legacy)
  const rail = sidebarLayout === 'rail'
  const selectedGroup = selected?.kind === 'room' ? groupFor(selected) : undefined
  const toggle = (key: string) => setCollapsed(prev => ({ ...prev, [key]: !prev[key] }))
  const renderRosterItem = (bot: PublicBotRecord) => {
    const live = botStateFor(bot.id)
    const description = displayBotDescription(bot)
    const preview = live.label ?? live.note ?? (displayTaskMessage(bot.lastMessagePreview ?? ''))
    const unread = isUnread(bot)
    const pinned = pinnedTargets.has(bot.id)
    const allTargetSessions = treeMode
      ? sessionList(visible, bot.id, sessions.key, sessions.pins, status, { ...prefs, recentLimit: 999 }, titleFor)
      : []
    const shownTargetSessions = treeMode
      ? sessionList(visible, bot.id, sessions.key, sessions.pins, status, prefs, titleFor)
      : []
    const hasTreeSessions = treeMode && (status !== 'active'
      ? allTargetSessions.length > 0
      : allTargetSessions.length > 1 || allTargetSessions.some(r => Boolean(r.draft) || Boolean(r.title) || Boolean(r.project) || sessions.pins.has(r.id)))
    const expanded = hasTreeSessions && (bot.id in treeExpanded ? Boolean(treeExpanded[bot.id]) : true)
    const isDragging = dragState?.id === bot.id
    const dropPos = dropTarget?.id === bot.id ? dropTarget.pos : undefined
    return (
      <div key={bot.id} className="cete_tree_node" data-channel={bot.kind === 'room'}>
        <div
          role="button"
          tabIndex={0}
          draggable
          className="cete_item" data-channel={bot.kind === 'room'}
          data-pinned={pinned || undefined}
          data-dragging={isDragging || undefined}
          data-drop={dropPos}
          title={description || undefined}
          data-selected={bot.id === selectedId}
          data-live={live.label !== undefined && !live.need}
          data-need={live.need}
          onDragStart={e => {
            setDragState({ id: bot.id, kind: bot.kind })
            e.dataTransfer.effectAllowed = 'move'
            e.dataTransfer.setData('text/plain', bot.id)
          }}
          onDragOver={e => {
            if (!dragState || dragState.kind !== bot.kind || dragState.id === bot.id) return
            e.preventDefault()
            e.dataTransfer.dropEffect = 'move'
            const rect = e.currentTarget.getBoundingClientRect()
            const pos: 'before' | 'after' = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
            setDropTarget(prev => (prev?.id === bot.id && prev.pos === pos ? prev : { id: bot.id, pos }))
          }}
          onDragLeave={e => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setDropTarget(prev => (prev?.id === bot.id ? null : prev))
            }
          }}
          onDrop={e => {
            if (!dragState || dragState.kind !== bot.kind || dragState.id === bot.id) return
            e.preventDefault()
            const rect = e.currentTarget.getBoundingClientRect()
            const pos: 'before' | 'after' = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
            reorderRoster(dragState.id, bot.id, pos, bot.kind)
            setDragState(null)
            setDropTarget(null)
          }}
          onDragEnd={() => { setDragState(null); setDropTarget(null) }}
          onClick={() => selectItem(bot.id)}
          onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); selectItem(bot.id) } }}
        >
          {bot.kind === 'room' ? <span className="cete_channel_prefix" aria-hidden="true">#</span>
            : avatarFor(bot, 26, live.state, live.state !== 'idle' && bot.id !== selectedId)}
          <div className="cete_item_meta">
            <div className="cete_item_name">
              <span>{displayBotName(bot.id, bot.name)}</span>
              {pinned && <span className="cete_pin_mark" title={t("已置顶")}><Icon name="pin" size={10} /></span>}
              {hasTreeSessions && (
                <button
                  type="button"
                  className="cete_tree_toggle"
                  aria-expanded={expanded}
                  title={expanded ? t("收起会话列表") : t("展开会话列表")}
                  onClick={event => { event.stopPropagation(); toggleTreeExpanded(bot.id, expanded) }}
                >
                  <span>{allTargetSessions.length}</span>
                  <Icon name={expanded ? 'chevronDown' : 'chevronRight'} size={10} />
                </button>
              )}
              {bot.mode === 'agent' && bot.kind === 'bot' ? <span className="cete_agent_mark" title={t("Agent 模式 · 可调用工具")}><Icon name="terminal" size={12} strokeWidth={1.9} /></span> : null}
            </div>
            {preview && <div className="cete_item_sub" data-live={live.label !== undefined && !live.need} data-need={live.need}>{preview}</div>}
          </div>
          <div className="cete_item_tail">
            {live.need ? <NeedMark need={live.need} /> : unread ? <span className="cete_unread" role="img" aria-label={t("未读消息")} /> : <span className="cete_item_time">{relativeTime(bot.lastMessageAtMs)}</span>}
            <span className="cete_item_actions">
              <button type="button" className="cete_icon_btn" data-active={pinned || undefined} title={pinned ? t("取消置顶") : t("置顶")}
                onClick={event => { event.stopPropagation(); togglePinTarget(bot.id) }}>
                <Icon name="pin" size={13} />
              </button>
              {bot.kind === 'room' && <button type="button" className="cete_icon_btn cete_item_group" title={t("移动到分组")}
                onClick={event => { event.stopPropagation(); setGrouping(bot); setGroupName(groupFor(bot) === t("已有群聊") ? '' : groupFor(bot)) }}>
                <Icon name="folder" size={13} />
              </button>}
              <button type="button" className="cete_icon_btn cete_item_new" title={t("与 {name} 开新会话", { name: bot.name })}
                onClick={event => { event.stopPropagation(); ensureTreeExpanded(bot.id); startSession(bot.id) }}>
                <Icon name="plus" size={14} />
              </button>
              <button
                type="button"
                className="cete_icon_btn cete_item_edit"
                title={t("编辑")}
                onClick={(e) => { e.stopPropagation(); setEditorMode({ open: true, target: bot }) }}
              >
                <Icon name="more" size={14} />
              </button>
            </span>
          </div>
        </div>
        {expanded && (
          <div className="cete_tree_sessions" data-channel={bot.kind === 'room'}>
            {shownTargetSessions.map(row => {
              const cwdBase = row.project
                ? (row.project.cwd ? row.project.cwd.replace(/[/\\]+$/, '').split(/[/\\]/).pop() || row.project.cwd : t("托管工作区"))
                : ''
              const isCurrent = row.id === sessions.key && bot.id === selectedId
              return (
                <button
                  type="button"
                  key={row.id}
                  className="cete_session_row cete_tree_session"
                  aria-current={isCurrent}
                  title={[titleFor(row), row.project?.cwd].filter(Boolean).join('\n')}
                  onClick={() => openSession(row)}
                >
                  <Icon name={row.archivedAtMs !== undefined ? 'archive' : sessions.pins.has(row.id) ? 'pin' : row.draft ? 'edit' : 'dshQueue'} size={12} />
                  <span className="cete_tree_session_text">
                    <span>{titleFor(row)}</span>
                    {cwdBase && <em>{cwdBase}</em>}
                    {prefs.sessionPreview && row.lastPreview && <em>{displayTaskMessage(row.lastPreview)}</em>}
                  </span>
                  {isSessionUnread(row) && <i className="cete_unread" role="img" aria-label={t("未读消息")} />}
                  <small>{row.draft ? t("草稿") : relativeTime(row.lastAtMs)}</small>
                </button>
              )
            })}
            {allTargetSessions.length > shownTargetSessions.length && (
              <button type="button" className="cete_tree_more" onClick={() => sessions.openBrowser(bot.id)}>
                {t("查看全部 {count} 个会话…", { count: allTargetSessions.length })}
              </button>
            )}
          </div>
        )}
      </div>
    )
  }

  const renderSection = (key: string, title: string, items: PublicBotRecord[], kind: 'bot' | 'room') => (
    <div className="cete_section">
      <div className="cete_section_head">
        <button type="button" className="cete_section_toggle" aria-expanded={!collapsed[key]} onClick={() => setCollapsed(c => ({ ...c, [key]: !c[key] }))}>
          <Icon name={collapsed[key] ? 'chevronRight' : 'chevronDown'} size={12} />
          <span>{title}</span>
          {collapsed[key] && <span className="cete_section_count">{items.length}</span>}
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
          <button
            type="button"
            className="cete_icon_btn"
            title={kind === 'room' ? t("新建群聊") : t("新建智能体")}
            onClick={() => setEditorMode({ open: true, target: null, defaultKind: kind })}
          >
            <Icon name="plus" size={14} />
          </button>
        </div>
      </div>
      {!collapsed[key] ? (
        <div className="cete_section_list">
          {items.length === 0 ? <div className="cete_section_empty">{t("还没有条目")}</div> : kind === 'bot' ? items.map(renderRosterItem) :
            [...channels].map(([name, members]) => {
              if (rail && selectedGroup !== name) return null
              const group = 'group:' + name
              return <div key={group} className="cete_channels">
                <button type="button" className="cete_channels_head" aria-expanded={!collapsed[group]} onClick={() => toggle(group)}>
                  {avatarFor(members[0]!, 23, 'idle', false)}
                  <span>{name}</span>
                  {collapsed[group] && <GroupMark items={members} botStateFor={botStateFor} isUnread={isUnread} />}
                  <Icon name={collapsed[group] ? 'chevronRight' : 'chevronDown'} size={13} />
                </button>
                {!collapsed[group] && members.map(renderRosterItem)}
              </div>
            })}
        </div>
      ) : null}
    </div>
  )

  return (
    <aside className="cete_sidebar">
      <div className="cete_brand" data-window-drag="">
        <div
          ref={brandRef}
          className="cete_brand_menu_wrap"
          data-window-drag-controls=""
          onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setBrandOpen(false) }}
          onKeyDown={e => { if (e.key === 'Escape' && brandOpen) { e.stopPropagation(); setBrandOpen(false) } }}
        >
          <button
            type="button"
            className="cete_brand_trigger"
            aria-expanded={brandOpen}
            aria-haspopup="menu"
            title={t("Cete 主菜单")}
            onClick={() => setBrandOpen(v => !v)}
          >
            <span className="cete_brand_logo"><CeteLogo size={24} active={Boolean(run)} /></span>
            <Icon name="chevronDown" size={12} className="cete_brand_chev" />
          </button>
          {brandOpen && (
            <div className="cete_pop_menu cete_brand_pop cete_tracking" role="menu" {...menuHighlight}>
              <button type="button" className="cete_pop_opt" role="menuitem" onClick={() => { setBrandOpen(false); onBrandAction?.('agent') }}>
                <Icon name="user" size={14} /><span>{t("新建智能体")}</span>
              </button>
              <button type="button" className="cete_pop_opt" role="menuitem" onClick={() => { setBrandOpen(false); onBrandAction?.('team') }}>
                <Icon name="users" size={14} /><span>{t("组建团队")}</span>
              </button>
              <button type="button" className="cete_pop_opt" role="menuitem" onClick={() => { setBrandOpen(false); onBrandAction?.('market') }}>
                <Icon name="fish" size={15} /><span>{t("鱼才码头")}</span>
              </button>
              <hr />
              <button type="button" className="cete_pop_opt" role="menuitem" onClick={() => { setBrandOpen(false); onBrandAction?.('skills') }}>
                <Icon name="layers" size={14} /><span>{t("技能中心")}</span>
              </button>
              <button type="button" className="cete_pop_opt" role="menuitem" onClick={() => { setBrandOpen(false); onBrandAction?.('usage') }}>
                <Icon name="chart" size={14} /><span>{t("用量与预算")}</span>
              </button>
              <button type="button" className="cete_pop_opt" role="menuitem" onClick={() => { setBrandOpen(false); onBrandAction?.('schedule') }}>
                <Icon name="clock" size={14} /><span>{t("定时任务")}</span>
              </button>
              <button type="button" className="cete_pop_opt" role="menuitem" onClick={() => { setBrandOpen(false); onBrandAction?.('guide') }}>
                <Icon name="book" size={14} /><span>{t("使用指南")}</span>
              </button>
              <hr />
              <button type="button" className="cete_pop_opt" role="menuitem" onClick={() => { setBrandOpen(false); openSettings() }}>
                <Icon name="settings" size={14} /><span>{t("设置")}</span>
              </button>
              <button type="button" className="cete_pop_opt" role="menuitem" onClick={() => { setBrandOpen(false); onRefresh() }}>
                <Icon name="refresh" size={14} /><span>{t("刷新")}</span>
              </button>
            </div>
          )}
        </div>
        <div className="cete_brand_actions" data-window-drag-controls="">
          {selected && !minimal && (
            <SessionListMenu inbox={inbox} switchList={value => { setInbox(value); setCollapsed(c => ({ ...c, recent: false })) }}
              filter={status} setFilter={setStatus} unreadOnly={unreadOnly} setUnreadOnly={setUnreadOnly} openSettings={openSettings} />
          )}
          {onCollapseSidebar && (
            <button type="button" className="cete_icon_btn cete_sidebar_collapse_btn" title={t("收起侧栏")} aria-label={t("收起侧栏")} onClick={onCollapseSidebar}>
              <Icon name="sidebar" size={16} />
            </button>
          )}
        </div>
      </div>
      {children}

      <div ref={roster} className="cete_sidebar_scroll">
        {treeMode && selected && !minimal && inbox && (
          <div className="cete_sessions_recent">
            <div className="cete_recent_bar">
              <button type="button" className="cete_recent_head" aria-expanded={!collapsed.recent} onClick={() => toggle('recent')}>
                <Icon name={collapsed.recent ? 'chevronRight' : 'chevronDown'} size={12} />
                <span>{unreadOnly ? t("未读通知") : t("收件箱")}</span>
              </button>
              <button type="button" className="cete_icon_btn" title={t("打开收件箱")} aria-label={t("打开收件箱")} onClick={() => openInbox()}>
                <Icon name="external" size={15} />
              </button>
              <button type="button" className="cete_icon_btn" title={t("关闭")} aria-label={t("关闭")} onClick={() => setInbox(false)}>
                <Icon name="close" size={14} />
              </button>
            </div>
            {!collapsed.recent && <SidebarInbox unreadCount={unreadInboxCount} unreadOnly={unreadOnly}
              limit={prefs.recentLimit} preview={prefs.sessionPreview} openInbox={openInbox} />}
          </div>
        )}
        {treeMode && selected && !minimal && !inbox && status !== 'active' && (
          <div className="cete_tree_filter_bar">
            <span>{status === 'archived' ? t("已归档") : status === 'drafts' ? t("仅草稿") : status === 'pinned' ? t("仅置顶") : t("全部会话")}</span>
            <button type="button" className="cete_text_action" onClick={() => setStatus('active')}>{t("清除筛选")}</button>
          </div>
        )}
        {!treeMode && selected && !minimal && <div className="cete_sessions_recent" aria-busy={!collapsed.recent && !inbox && loadingRecent}>
          <div className="cete_recent_bar">
            <button type="button" className="cete_recent_head" aria-expanded={!collapsed.recent} onClick={() => toggle('recent')}>
              <Icon name={collapsed.recent ? 'chevronRight' : 'chevronDown'} size={12} />
              {inbox ? <span>{unreadOnly ? t("未读通知") : t("收件箱")}</span> : <>
                <span>{status === 'archived' ? t("已归档") : status === 'drafts' ? t("仅草稿") : status === 'pinned' ? t("仅置顶")
                  : status === 'active' && prefs.sessionSort === 'activity' ? t("最近会话") : t("会话列表")}</span>
                {!globalRecent && <small>· {displayBotName(selected.id, selected.name)}</small>}
              </>}
            </button>
            {inbox ? <button type="button" className="cete_icon_btn" title={t("打开收件箱")} aria-label={t("打开收件箱")} onClick={() => openInbox()}>
              <Icon name="external" size={15} />
            </button> : <button type="button" className="cete_icon_btn" title={t("切换会话")} aria-label={t("切换会话")} onClick={() => sessions.setBrowser(true)}>
              <Icon name="history" size={15} />
            </button>}
          </div>
          {!collapsed.recent && inbox && <SidebarInbox unreadCount={unreadInboxCount} unreadOnly={unreadOnly}
            limit={prefs.recentLimit} preview={prefs.sessionPreview} openInbox={openInbox} />}
          {!collapsed.recent && !inbox && <RecentPlaceholders rows={recent} loading={loadingRecent} preview={prefs.sessionPreview} />}
          {!collapsed.recent && !inbox && !loadingRecent && !recent.length && status !== 'active' &&
            <button type="button" className="cete_text_action" onClick={() => setStatus('active')}>{t("无匹配会话，清除筛选")}</button>}
          {!collapsed.recent && !inbox && recent.map(row => {
            const owner = botMap.get(row.targetId)
            const ownerName = owner ? displayBotName(owner.id, owner.name) : ''
            const cwdBase = row.project
              ? (row.project.cwd ? row.project.cwd.replace(/[/\\]+$/, '').split(/[/\\]/).pop() || row.project.cwd : t("托管工作区"))
              : ''
            if (globalRecent) {
              const ownerLabel = owner?.kind === 'room' ? `# ${ownerName}` : ownerName
              const subParts = [ownerLabel, cwdBase, prefs.sessionPreview && row.lastPreview ? displayTaskMessage(row.lastPreview) : ''].filter(Boolean)
              return (
                <button type="button" key={row.id} className="cete_session_row" data-global="true" aria-current={row.id === sessions.key}
                  title={[titleFor(row), ownerName, row.project?.cwd].filter(Boolean).join('\n')} onClick={() => openSession(row)}>
                  {owner ? avatarFor(owner, 22, botStateFor(owner.id).state, false) : <Icon name="dshQueue" size={14} />}
                  <span className="cete_session_row_body">
                    <span className="cete_session_row_top">
                      {row.archivedAtMs !== undefined ? <Icon name="archive" size={11} /> : sessions.pins.has(row.id) ? <Icon name="pin" size={11} /> : row.draft ? <Icon name="edit" size={11} /> : null}
                      <span className="cete_session_row_title">{titleFor(row)}</span>
                      {isSessionUnread(row) && <i className="cete_unread" role="img" aria-label={t("未读消息")} />}
                      <small>{row.draft ? t("草稿") : relativeTime(row.lastAtMs)}</small>
                    </span>
                    <em className="cete_session_row_sub">{subParts.join(' · ') || '\u00a0'}</em>
                  </span>
                </button>
              )
            }
            return (
              <button type="button" key={row.id} className="cete_session_row" aria-current={row.id === sessions.key}
                title={[titleFor(row), row.project?.cwd].filter(Boolean).join('\n')} onClick={() => openSession(row)}>
                <Icon name={row.archivedAtMs !== undefined ? 'archive' : sessions.pins.has(row.id) ? 'pin' : row.draft ? 'edit' : 'dshQueue'} size={14} />
                <span>{titleFor(row)}{row.project && <em>{row.project.cwd || t("托管工作区")}</em>}{prefs.sessionPreview && row.lastPreview && <em>{displayTaskMessage(row.lastPreview)}</em>}</span>
                {isSessionUnread(row) && <i className="cete_unread" role="img" aria-label={t("未读消息")} />}
                <small>{row.draft ? t("草稿") : relativeTime(row.lastAtMs)}</small>
              </button>
            )
          })}
          {!inbox && sessions.error && <button type="button" className="cete_text_action" onClick={() => void sessions.refresh(selectedId)}>{t("重试加载会话")}</button>}
        </div>}
        {sidebarLayout === 'project' && <select className="cete_input cete_channel_project" value={filter} aria-label={t("按项目筛选")}
          onChange={event => setProject(event.target.value)}>
          <option value="*">{t("全部项目")}</option>
          {projects.map(dir => <option key={dir} value={dir}>{dir || t("未绑定项目")}</option>)}
        </select>}
        <div className="cete_channel_navigation">
          {rail && <nav className="cete_group_rail" aria-label={t("群组与频道")}>
            <button type="button" title={t("私聊")} aria-pressed={!selectedGroup} disabled={!soloBots.length} onClick={() => selectItem(soloBots[0]!.id)}>
              <Icon name="mail" size={21} /><span>{t("私聊")}</span>
            </button>
            {[...channels].map(([name, members]) => <button type="button" key={name} title={name}
              aria-pressed={name === selectedGroup} onClick={() => selectItem(members[0]!.id)}>
              {avatarFor(members[0]!, 26)}<span>{name}</span>
            </button>)}
          </nav>}
          <div className="cete_channel_sections">
            {!minimal && (!rail || selectedGroup || !soloBots.length) && renderSection('rooms', t("群组与频道"), rooms, 'room')}
            {(!rail || !selectedGroup) && renderSection('bots', minimal ? t("我的助手") : t("私聊"), soloBots, 'bot')}
          </div>
        </div>
      </div>

      {grouping && <div className="cete_backdrop" onClick={e => { if (e.target === e.currentTarget) setGrouping(undefined) }}>
        <form className="cete_modal cete_group_form" role="dialog" aria-label={t("移动到分组")}
          onKeyDown={e => { if (e.key === 'Escape') setGrouping(undefined) }}
          onSubmit={event => {
            event.preventDefault()
            const next = new Map(groups)
            const name = groupName.trim()
            next.set(grouping.id, name)
            setGroups(next)
            try { localStorage.setItem('cete.channelGroups', JSON.stringify([...next])) } catch { /* In-memory only. */ }
            setGrouping(undefined)
          }}>
          <strong>{t("移动到分组")} · {grouping.name}</strong>
          <input className="cete_input" autoFocus maxLength={48} aria-label={t("分组名称")} value={groupName} onChange={e => setGroupName(e.target.value)} placeholder={t("已有群聊")} />
          <select className="cete_input" aria-label={t("选择已有分组")} value="" onChange={event => setGroupName(event.target.value)}>
            <option disabled value="">{t("选择已有分组")}</option>
            {[...new Set(allRooms.map(groupFor))].map(value => <option key={value} value={value}>{value}</option>)}
          </select>
          <small>{t("输入新分组或选择已有分组。仅更改本机侧栏，不改变频道成员和权限。")}</small>
          <div><button className="cete_btn cete_btn_primary">{t("保存")}</button>
            <button type="button" className="cete_btn" onClick={() => setGrouping(undefined)}>{t("取消")}</button></div>
        </form>
      </div>}
      <div className="cete_sidebar_foot">
        <Viewer identity={viewer} subtitle={statusSummary} statusTone={statusTone} onRefresh={onRefresh} onSettings={openSettings} />
        <div className="cete_foot_actions">
          <button
            type="button"
            className="cete_foot_theme_btn"
            aria-label={isDarkUi ? t("切换浅色主题") : t("切换深色主题")}
            title={isDarkUi ? t("切换浅色主题") : t("切换深色主题")}
            onClick={toggleTheme}
          >
            <Icon name={isDarkUi ? 'sun' : 'moon'} size={16} />
          </button>
          <button
            ref={settingsTriggerRef}
            type="button"
            className="cete_foot_settings_btn"
            aria-label={t("设置")} title={t("打开 Cete 设置")}
            aria-haspopup="dialog"
            aria-expanded={settingsOpen}
            onClick={openSettings}
          >
            <Icon name="settings" size={16} />
          </button>
        </div>
      </div>
    </aside>
  )
}
