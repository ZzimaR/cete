import { displayBotName, displayTaskMessage, t } from '../i18n.ts'
import { BUTLER_DESCRIPTION } from '../../shared/butler.ts'
import React, { useEffect, useState } from 'react'
import type { CeteStatusSnapshot, PublicBotRecord } from '../../shared/types.ts'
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

function readLastSeen(id: string): number {
  try { return Number(localStorage.getItem(`cete:seen:${id}`) || 0) } catch { return 0 }
}

function writeLastSeen(id: string, ts: number): void {
  try { localStorage.setItem(`cete:seen:${id}`, String(ts)) } catch {}
}

interface Props {
  settingsOpen: boolean
  selectedId: string
  bots: PublicBotRecord[]
  selectedBot: PublicBotRecord | null
  settingsTriggerRef: React.RefObject<HTMLButtonElement | null>
  status: CeteStatusSnapshot | null
  botStateFor: BotStateFor
  selectItem: (id: string) => void
  setEditorMode: (value: EditorMode) => void
  onGuide: () => void
  onCreateTeam: () => void
  openSettings: () => void
  onRefresh: () => void
  children: React.ReactNode
  conversation: Pick<Conversation,
    'run'>
}

export function ConversationSidebar({
  settingsOpen, selectedId, bots, selectedBot, settingsTriggerRef, status, botStateFor,
  selectItem, setEditorMode, onGuide, onCreateTeam, openSettings, onRefresh, children, conversation,
}: Props) {
  const { run } = conversation
  const [search, setSearch] = useState('')
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [, forceSeen] = useState(0)
  // Mark the open conversation as seen.
  useEffect(() => {
    if (!selectedBot) return
    const last = selectedBot.lastMessageAtMs ?? 0
    if (last > readLastSeen(selectedBot.id)) {
      writeLastSeen(selectedBot.id, last)
      forceSeen(n => n + 1)
    }
  }, [selectedBot])

  const q = search.trim().toLowerCase()
  const matches = (b: PublicBotRecord) => !q || b.name.toLowerCase().includes(q) || b.description.toLowerCase().includes(q)
  const soloBots = bots.filter(b => b.kind === 'bot' && matches(b))
  const rooms = bots.filter(b => b.kind === 'room' && matches(b))

  const renderRosterItem = (bot: PublicBotRecord) => {
    const live = botStateFor(bot.id)
    const description = bot.description === BUTLER_DESCRIPTION ? t(BUTLER_DESCRIPTION) : bot.description
    const preview = live.label ?? (displayTaskMessage(bot.lastMessagePreview ?? '') || (q && description))
    const unread = bot.id !== selectedId && (bot.lastMessageAtMs ?? 0) > readLastSeen(bot.id) && (bot.messageCount ?? 0) > 0
    return (
      <div
        key={bot.id}
        role="button"
        tabIndex={0}
        className="cete_item"
        title={description || undefined}
        data-selected={bot.id === selectedId}
        data-live={live.label !== undefined}
        onClick={() => selectItem(bot.id)}
        onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); selectItem(bot.id) } }}
      >
        {avatarFor(bot, 30, live.state, true)}
        <div className="cete_item_meta">
          <div className="cete_item_name">
            <span>{displayBotName(bot.id, bot.name)}</span>
            {bot.mode === 'agent' && bot.kind === 'bot' ? <span className="cete_agent_mark" title={t("Agent 模式 · 可调用工具")}><Icon name="terminal" size={12} strokeWidth={1.9} /></span> : null}
          </div>
          {preview && <div className="cete_item_sub" data-live={live.label !== undefined}>{preview}</div>}
        </div>
        <div className="cete_item_tail">
          {unread ? <span className="cete_unread" /> : <span className="cete_item_time">{relativeTime(bot.lastMessageAtMs)}</span>}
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
        <button type="button" className="cete_section_toggle" onClick={() => setCollapsed(c => ({ ...c, [key]: !c[key] }))}>
          <Icon name={collapsed[key] ? 'chevronRight' : 'chevronDown'} size={12} />
          <span>{title}</span>
          <span className="cete_section_count">{items.length}</span>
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
          {items.length === 0 ? <div className="cete_section_empty">{q ? t("没有匹配项") : t("还没有条目")}</div> : items.map(renderRosterItem)}
        </div>
      ) : null}
    </div>
  )

  const defaultModelValue = !status
    ? t("连接中…")
    : status.defaultSelection?.model
      ? status.defaultSelection.model
      : status.hasLlm
        ? t("DSH 默认")
        : t("未连接")
  const defaultModelTitle = status?.defaultSelection
    ? `默认模型（DSH 默认）：${status.defaultSelection.provider}/${status.defaultSelection.model}`
    : status?.hasLlm
      ? t("默认模型：跟随 DSH 默认")
      : t("DSH LLM 未连接")


  return (
    <aside className="cete_sidebar">
      <div className="cete_brand" data-window-drag="">
        <span className="cete_brand_logo"><CeteLogo size={26} active={Boolean(run)} /></span>
        <span className="cete_brand_name">Cete</span>
        <button type="button" className="cete_guide_link" onClick={onGuide} aria-label={t("使用指南")}>
          <Icon name="book" size={14} />{t("指南")}
        </button>
      </div>

      <div className="cete_create_row">
        <button type="button" className="cete_new_btn" onClick={() => setEditorMode({ open: true, target: null, defaultKind: 'bot' })}>
          <Icon name="plus" size={15} />
          <span>{t("新建智能体")}</span>
        </button>
        <button type="button" className="cete_team_btn" onClick={onCreateTeam}>
          <Icon name="users" size={16} />
          <span>{t("组建团队")}</span>
        </button>
      </div>

      <div className="cete_search">
        <Icon name="search" size={14} />
        <input placeholder={t("筛选智能体和群聊")} value={search} onChange={e => setSearch(e.target.value)} />
        {search ? <button type="button" className="cete_icon_btn" onClick={() => setSearch('')}><Icon name="close" size={12} /></button> : null}
      </div>

      {children}

      <div className="cete_sidebar_scroll">
        {renderSection('bots', t("智能体"), soloBots, 'bot')}
        {renderSection('rooms', t("群聊"), rooms, 'room')}
      </div>

      <div className="cete_sidebar_foot">
        <div className="cete_foot_model_row" title={defaultModelTitle}>
          <span className="cete_status_dot" data-ok={Boolean(status?.hasLlm)} />
          <div className="cete_foot_model_info">
            <span className="cete_foot_label">{t("默认模型")}</span>
            <span className="cete_foot_text">{defaultModelValue}</span>
          </div>
        </div>
        <div className="cete_foot_actions">
          <button
            ref={settingsTriggerRef}
            type="button"
            className="cete_foot_settings_btn"
            title={t("打开 Cete 设置")}
            aria-haspopup="dialog"
            aria-expanded={settingsOpen}
            onClick={openSettings}
          >
            <Icon name="settings" size={14} />
            <span>{t("设置")}</span>
          </button>
          <button type="button" className="cete_icon_btn" title={t("刷新")} onClick={onRefresh}>
            <Icon name="refresh" size={14} />
          </button>
        </div>
      </div>
    </aside>
  )
}
