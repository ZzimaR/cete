import { displayBotDescription, displayBotName, displayTaskMessage, t } from '../i18n.ts'
import React, { useLayoutEffect, useRef, useState } from 'react'
import { Viewer, type ViewerIdentity } from './Viewer.tsx'
import type { PublicBotRecord } from '../../shared/types.ts'
import { useWorkbenchPreferences } from '../workbenchPreferences.ts'
import { channelGroupName, readChannelGroups } from './channelGroups.ts'
import { sessionList, type SessionFilter } from './sessionList.ts'
import { SessionListMenu } from './SessionListMenu.tsx'
import { SidebarInbox } from './SidebarInbox.tsx'
import type { WorkSession, WorkSessions } from './useWorkSessions.ts'
import { CeteLogo } from '../avatars.tsx'
import { Icon } from '../icons.tsx'
import { avatarFor, type EditorMode, type BotStateFor, type Conversation } from './display.tsx'

function relativeTime(ts?: number): string {
  if (!ts) return ''
  const diff = Date.now() - ts
  if (diff < 60_000) return t("刚刚")
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h`
  return `${Math.floor(diff / 86_400_000)}d`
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
  sessions, titleFor, openSession, startSession, settingsOpen, selectedId, bots, isUnread, isSessionUnread, settingsTriggerRef, viewer, botStateFor,
  selectItem, setEditorMode, openSettings, openInbox, unreadInboxCount, onRefresh, children, conversation,
}: Props) {
  const { run } = conversation
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const prefs = useWorkbenchPreferences()
  const { sidebarLayout } = prefs
  const [inbox, setInbox] = useState(false)
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [status, setStatus] = useState<SessionFilter>('active')
  const recent = sessionList(sessions.sorted, selectedId, sessions.key, sessions.pins, status, prefs, titleFor)
  useLayoutEffect(() => {
    if (sessions.key.startsWith('draft:')) { setInbox(false); setStatus('active') }
  }, [sessions.key])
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
  const soloBots = bots.filter(b => b.kind === 'bot')
  const allRooms = bots.filter(b => b.kind === 'room')
  const groupFor = (room: PublicBotRecord) => channelGroupName(groups, room.id)
  const projects = [...new Set(allRooms.map(room => room.cwd ?? ''))]
  const filter = sidebarLayout === 'project' && projects.includes(project) ? project : '*'
  const rooms = allRooms.filter(room => filter === '*' || filter === (room.cwd ?? ''))

  const channels = new Map<string, PublicBotRecord[]>()
  for (const room of rooms) {
    const group = groupFor(room)
    channels.set(group, [...(channels.get(group) ?? []), room])
  }
  const selected = bots.find(bot => bot.id === selectedId)
  const rail = sidebarLayout === 'rail'
  const selectedGroup = selected?.kind === 'room' ? groupFor(selected) : undefined
  const toggle = (key: string) => setCollapsed(prev => ({ ...prev, [key]: !prev[key] }))
  const renderRosterItem = (bot: PublicBotRecord) => {
    const live = botStateFor(bot.id)
    const description = displayBotDescription(bot)
    const preview = live.label ?? (displayTaskMessage(bot.lastMessagePreview ?? ''))
    const unread = isUnread(bot)
    return (
      <div
        key={bot.id}
        role="button"
        tabIndex={0}
        className="cete_item" data-channel={bot.kind === 'room'}
        title={description || undefined}
        data-selected={bot.id === selectedId}
        data-live={live.label !== undefined}
        onClick={() => selectItem(bot.id)}
        onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); selectItem(bot.id) } }}
      >
        {bot.kind === 'room' ? <span className="cete_channel_prefix" aria-hidden="true">#</span>
          : avatarFor(bot, 26, live.state, live.state !== 'idle' && bot.id !== selectedId)}
        <div className="cete_item_meta">
          <div className="cete_item_name">
            <span>{displayBotName(bot.id, bot.name)}</span>
            {bot.mode === 'agent' && bot.kind === 'bot' ? <span className="cete_agent_mark" title={t("Agent 模式 · 可调用工具")}><Icon name="terminal" size={12} strokeWidth={1.9} /></span> : null}
          </div>
          {preview && <div className="cete_item_sub" data-live={live.label !== undefined}>{preview}</div>}
        </div>
        <div className="cete_item_tail">
          {bot.kind === 'room' && <button type="button" className="cete_icon_btn cete_item_group" title={t("移动到分组")}
            onClick={event => { event.stopPropagation(); setGrouping(bot); setGroupName(groupFor(bot) === t("已有群聊") ? '' : groupFor(bot)) }}>
            <Icon name="folder" size={14} />
          </button>}
          <button type="button" className="cete_icon_btn cete_item_new" title={t("与 {name} 开新会话", { name: bot.name })}
            onClick={event => { event.stopPropagation(); startSession(bot.id) }}>
            <Icon name="plus" size={14} />
          </button>
          {unread ? <span className="cete_unread" role="img" aria-label={t("未读消息")} /> : <span className="cete_item_time">{relativeTime(bot.lastMessageAtMs)}</span>}
          <button
            type="button"
            className="cete_icon_btn cete_item_edit"
            title={t("编辑")}
            onClick={(e) => { e.stopPropagation(); setEditorMode({ open: true, target: bot }) }}
          >
            <Icon name="more" size={15} />
          </button>
        </div>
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
          {collapsed[key] && items.some(isUnread) && <span className="cete_unread" role="img" aria-label={t("未读消息")} />}
        </button>
        <button
          type="button"
          className="cete_icon_btn"
          title={kind === 'room' ? t("新建群聊") : t("新建智能体")}
          onClick={() => setEditorMode({ open: true, target: null, defaultKind: kind })}
        >
          <Icon name="plus" size={14} />
        </button>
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
                  {collapsed[group] && members.some(isUnread) && <i className="cete_unread" aria-label={t("未读消息")} />}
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
        <span className="cete_brand_logo"><CeteLogo size={26} active={Boolean(run)} /></span>
        <span className="cete_brand_name">Cete</span>
      </div>
      {children}

      <div ref={roster} className="cete_sidebar_scroll">
        {selected && <div className="cete_sessions_recent">
          <div className="cete_recent_bar">
            <button type="button" className="cete_recent_head" aria-expanded={!collapsed.recent} onClick={() => toggle('recent')}>
              <Icon name={collapsed.recent ? 'chevronRight' : 'chevronDown'} size={12} />
              {inbox ? <span>{unreadOnly ? t("未读通知") : t("收件箱")}</span> : <>
                <span>{status === 'archived' ? t("已归档") : status === 'drafts' ? t("仅草稿") : status === 'pinned' ? t("仅置顶")
                  : status === 'active' && prefs.sessionSort === 'activity' ? t("最近会话") : t("会话列表")}</span>
                <small>· {displayBotName(selected.id, selected.name)}</small>
              </>}
            </button>
            {inbox ? <button type="button" className="cete_icon_btn" title={t("打开收件箱")} aria-label={t("打开收件箱")} onClick={() => openInbox()}>
              <Icon name="external" size={15} />
            </button> : <button type="button" className="cete_icon_btn" title={t("切换会话")} aria-label={t("切换会话")} onClick={() => sessions.setBrowser(true)}>
              <Icon name="history" size={15} />
            </button>}
            <SessionListMenu inbox={inbox} switchList={value => { setInbox(value); setCollapsed(c => ({ ...c, recent: false })) }}
              filter={status} setFilter={setStatus} unreadOnly={unreadOnly} setUnreadOnly={setUnreadOnly} openSettings={openSettings} />
          </div>
          {!collapsed.recent && inbox && <SidebarInbox unreadCount={unreadInboxCount} unreadOnly={unreadOnly}
            limit={prefs.recentLimit} preview={prefs.sessionPreview} openInbox={openInbox} />}
          {!collapsed.recent && !inbox && !recent.length && status !== 'active' &&
            <button type="button" className="cete_text_action" onClick={() => setStatus('active')}>{t("无匹配会话，清除筛选")}</button>}
          {!collapsed.recent && !inbox && recent.map(row => (
            <button type="button" key={row.id} className="cete_session_row" aria-current={row.id === sessions.key}
              title={titleFor(row)} onClick={() => openSession(row)}>
              <Icon name={row.archivedAtMs !== undefined ? 'archive' : sessions.pins.has(row.id) ? 'pin' : row.draft ? 'edit' : 'dshQueue'} size={14} />
              <span>{titleFor(row)}{prefs.sessionPreview && row.lastPreview && <em>{displayTaskMessage(row.lastPreview)}</em>}</span>
              {isSessionUnread(row) && <i className="cete_unread" role="img" aria-label={t("未读消息")} />}
              <small>{row.draft ? t("草稿") : relativeTime(row.lastAtMs)}</small>
            </button>
          ))}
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
            {(!rail || selectedGroup || !soloBots.length) && renderSection('rooms', t("群组与频道"), rooms, 'room')}
            {(!rail || !selectedGroup) && renderSection('bots', t("私聊"), soloBots, 'bot')}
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
        <Viewer identity={viewer} onRefresh={onRefresh} onSettings={openSettings} />
        <div className="cete_foot_actions">
          <button
            ref={settingsTriggerRef}
            type="button"
            className="cete_foot_settings_btn"
            aria-label={t("设置")} title={t("打开 Cete 设置")}
            aria-haspopup="dialog"
            aria-expanded={settingsOpen}
            onClick={openSettings}
          >
            <Icon name="settings" size={17} />
          </button>
        </div>
      </div>
    </aside>
  )
}
