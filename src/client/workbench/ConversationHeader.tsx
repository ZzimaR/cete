import { menuHighlight } from '../menuHighlight.ts'
import { t } from '../i18n.ts'
import { OpenPage } from '../WorkspaceLink.tsx'
import React, { useContext, useState } from 'react'
import type { PublicBotRecord, RoomMode } from '../../shared/types.ts'
import { ceteApi } from '../api.ts'
import { Icon } from '../icons.tsx'
import { avatarFor, ROOM_MODE_META, type EditorMode, type BotStateFor, type Conversation } from './display.tsx'

import type { WorkSessions } from './useWorkSessions.ts'

interface Props {
  archived: boolean
  onCreateWithButler: () => void
  sidebarOpen: boolean
  hasUnread: boolean
  projectDrawerOpen: boolean
  isBotActivityTab: boolean
  modeMenuOpen: boolean
  setSidebarOpen: React.Dispatch<React.SetStateAction<boolean>>
  setModeMenuOpen: React.Dispatch<React.SetStateAction<boolean>>
  setProjectDrawerOpen: React.Dispatch<React.SetStateAction<boolean>>
  setCompactionExpanded: React.Dispatch<React.SetStateAction<boolean>>
  selectedName: string
  roomMembers: PublicBotRecord[]
  selectedBot: PublicBotRecord | null
  sessions?: WorkSessions
  sessionTitle: string
  onNewSession: () => void
  onHandoff: () => void
  activityCount: number
  onToggleActivity: () => void
  botStateFor: BotStateFor
  setEditorMode: (value: EditorMode) => void
  handleClearMessages: () => void
  refreshAll: (id?: string) => Promise<void>
  conversation: Pick<Conversation,
    'sessionId' | 'messages' | 'setCompaction' | 'loadingEarlier' | 'sending' | 'setBannerError'>
}

export function ConversationHeader({
  archived, onCreateWithButler, hasUnread, sidebarOpen, projectDrawerOpen, isBotActivityTab, modeMenuOpen, setSidebarOpen,
  setModeMenuOpen, setProjectDrawerOpen, setCompactionExpanded, selectedName, roomMembers,
  sessions, sessionTitle, onNewSession, onHandoff, activityCount, onToggleActivity,
  selectedBot, botStateFor, setEditorMode, handleClearMessages, refreshAll,
  conversation,
}: Props) {
  const { messages, setCompaction, loadingEarlier, sending, setBannerError } = conversation
  const openPage = useContext(OpenPage)
  const [compacting, setCompacting] = useState(false)
  const handleQuickRoomMode = async (nextMode: RoomMode) => {
    if (!selectedBot || selectedBot.kind !== 'room' || sending) return
    setModeMenuOpen(false)
    if ((selectedBot.roomMode ?? 'relay') === nextMode) return
    try {
      await ceteApi.saveBot({
        id: selectedBot.id,
        name: selectedBot.name,
        kind: 'room',
        roomMode: nextMode,
        maxTurns: selectedBot.maxTurns ?? 8,
      })
      await refreshAll(selectedBot.id)
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : String(err))
    }
  }

  const active = sessions?.active
  const title = sessions?.unavailable ? t("会话不可用")
    : active?.legacy && !active.title ? '' : sessionTitle
  const activityLabel = isBotActivityTab ? t("收起会话侧栏") : t("团队动态")
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState('')
  React.useEffect(() => setEditing(false), [active?.id, selectedBot?.id])
  const rename = () => {
    if (!sessions || !active || !name.trim()) return
    setEditing(false)
    void sessions.save(active, 'rename', name.trim()).catch(error => setBannerError(String(error)))
  }

  return (
    <header className="cete_header" data-window-drag="">
      <div className="cete_header_left" data-window-drag-controls="">
        {!sidebarOpen && (
          <button type="button" className="cete_icon_btn" title={t("展开侧栏")} aria-label={t("展开侧栏")} onClick={() => setSidebarOpen(true)}>
            <Icon name="sidebar" size={16} />
            {hasUnread && <span className="cete_unread cete_nav_unread" role="img" aria-label={t("未读消息")} />}
          </button>
        )}
        {selectedBot ? (
          <>
            {editing ? (
              <form className="cete_title_form" onSubmit={e => { e.preventDefault(); rename() }}>
                <input aria-label={t("重命名会话")} autoFocus value={name} maxLength={160}
                  onChange={e => setName(e.target.value)} onFocus={e => e.target.select()}
                  onBlur={() => setEditing(false)} onKeyDown={e => { if (e.key === 'Escape') setEditing(false) }} />
                <button type="submit" className="cete_icon_btn" title={t("保存")} onMouseDown={e => e.preventDefault()}><Icon name="check" size={15} /></button>
              </form>
            ) : (
              <button type="button" className="cete_session_select" data-named={!!title}
                title={sessions ? t("查看 {name} 的全部会话", { name: selectedName }) : selectedName}
                disabled={!sessions} onClick={() => sessions?.openBrowser(selectedBot.id)}>
                {avatarFor(selectedBot, 24, botStateFor(selectedBot.id).state === 'failed' ? 'failed' : 'idle')}
                <span className="cete_header_title" title={selectedName}>{selectedName}</span>
                {title && <><span className="cete_crumb" aria-hidden="true">/</span><strong title={title}>{title}</strong></>}
                {sessions && <Icon name="chevronDown" size={13} />}
              </button>
            )}
            {active?.contextMode === 'clean' &&
              <span className="cete_session_clean" title={t("长期记忆读写已关闭，工作目录仍然共用。")}>
                <Icon name="sparkle" size={14} /><span>{t("全新上下文")}</span>
              </span>}
            <div className="cete_header_meta">
              {(() => {
                const workspace = active?.project ?? selectedBot
                const cwdBase = (selectedBot.kind === 'room' || selectedBot.mode === 'agent') && workspace.cwd
                  ? workspace.cwd.replace(/[/\\]+$/, '').split(/[/\\]/).pop() || workspace.cwd
                  : ''
                const extraCount = workspace.extraCwds?.length ?? 0
                const cwdPill = cwdBase ? (
                  <button
                    type="button"
                    className="cete_header_cwd_pill"
                    data-active={selectedBot.kind === 'room' ? projectDrawerOpen : isBotActivityTab}
                    title={[workspace.cwd, ...(workspace.extraCwds ?? [])].join('\n')}
                    onClick={() => {
                      if (selectedBot.kind === 'room') {
                        setProjectDrawerOpen(v => !v)
                        setModeMenuOpen(false)
                      } else {
                        onToggleActivity()
                      }
                    }}
                  >
                    <Icon name="folder" size={12} />
                    <span>{cwdBase}</span>
                    {extraCount > 0 ? <span className="cete_header_cwd_extra">+{extraCount}</span> : null}
                  </button>
                ) : null
                if (selectedBot.kind !== 'room') return cwdPill
                const activeMode: RoomMode = selectedBot.roomMode ?? 'relay'
                const meta = ROOM_MODE_META[activeMode]
                return (
                  <>
                  {cwdPill}
                  <div className="cete_pop_anchor" onBlur={event => {
                    if (!event.currentTarget.contains(event.relatedTarget)) setModeMenuOpen(false)
                  }} onKeyDown={event => {
                    if (event.key !== 'Escape' || !modeMenuOpen) return
                    event.stopPropagation()
                    setModeMenuOpen(false)
                    event.currentTarget.querySelector('button')?.focus()
                  }}>
                    <button
                      type="button"
                      className="cete_mode_pill"
                      aria-expanded={modeMenuOpen}
                      data-mode={activeMode}
                      disabled={sending}
                      title={t("切换团队协作模式")}
                      onClick={() => { setModeMenuOpen(v => !v) }}
                    >
                      <Icon name={meta.icon} size={12} />
                      <span>{meta.short}</span>
                      <Icon name="chevronDown" size={11} />
                    </button>
                    {modeMenuOpen ? (
                      <div className="cete_pop_menu cete_tracking" {...menuHighlight}>
                        {(['relay', 'coordinator', 'roundtable', 'once'] as RoomMode[]).map((m) => {
                          const info = ROOM_MODE_META[m]
                          return (
                            <button
                              key={m}
                              type="button"
                              className="cete_pop_opt"
                              data-active={activeMode === m}
                              onClick={() => void handleQuickRoomMode(m)}
                            >
                              <span className="cete_pop_opt_title">
                                <Icon name={info.icon} size={13} />
                                <span>{info.label}</span>
                              </span>
                              <span className="cete_pop_opt_desc">{info.desc}</span>
                            </button>
                          )
                        })}
                      </div>
                    ) : null}
                  </div>
                  </>
                )
              })()}
            </div>
          </>
        ) : <span className="cete_header_title">Cete</span>}
      </div>
      {selectedBot ? (
        <div className="cete_header_actions cete_session_strip" data-window-drag-controls="">
          {sessions && <>
            {messages.length > 0 && <button type="button" className="cete_icon_btn" title={t("带交接内容新建")} onClick={onHandoff}>
              <Icon name="relay" size={16} />
            </button>}
            <button type="button" className="cete_icon_btn cete_quick_new" title={t("新会话")} onClick={onNewSession}><Icon name="plus" size={17} /></button>
          </>}
          {sessions && selectedBot.kind === 'bot' && (
            <button type="button" className="cete_icon_btn cete_activity_toggle" aria-label={activityLabel} title={activityLabel}
              aria-expanded={isBotActivityTab} onClick={onToggleActivity}>
              <Icon name="sidebar" size={17} />
              {activityCount > 0 && !isBotActivityTab && <span className="cete_tab_count">{activityCount}</span>}
            </button>
          )}
          {selectedBot?.canManageBots && (
            <button className="cete_btn cete_btn_sm cete_header_wizard" aria-label={t("创建向导")} title={t("创建向导")} type="button" onClick={onCreateWithButler}>
              <Icon name="sparkle" size={14} /><span>{t("创建向导")}</span>
            </button>
          )}
          {selectedBot.kind === 'room' ? (
            <button
              type="button"
              className="cete_proj_drawer_toggle" aria-label={t("群聊面板")}
              aria-expanded={projectDrawerOpen}
              data-active={projectDrawerOpen}
              title={t("群聊面板（备忘、共享目录与成员）")}
              onClick={() => { setProjectDrawerOpen(v => !v); setModeMenuOpen(false) }}
            >
              <span className="cete_member_stack" aria-hidden="true">
                {roomMembers.slice(0, 4).map(m => (
                  <span key={m.id} className="cete_member_stack_item">{avatarFor(m, 22, botStateFor(m.id).state, false)}</span>
                ))}
              </span>
              <span className="cete_member_count" aria-hidden="true">{roomMembers.length}</span>
              <span className="cete_panel_name">{t("群聊面板")}</span><span className="cete_panel_glyph"><Icon name="sidebar" size={16} /></span>
            </button>
          ) : null}
          {selectedBot.kind === 'room' && <button type="button" className="cete_icon_btn"
            title={t("项目设置")} aria-label={t("项目设置")}
            onClick={() => { setModeMenuOpen(false); setEditorMode({ open: true, target: selectedBot, workspace: true }) }}>
            <Icon name="settings" size={16} />
          </button>}
          <details key={selectedBot.id} className="cete_header_more" onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false
          }} onKeyDown={event => {
            if (event.key !== 'Escape' || !event.currentTarget.open) return
            event.stopPropagation()
            event.currentTarget.open = false
            event.currentTarget.querySelector('summary')?.focus()
          }}>
            <summary className="cete_icon_btn" aria-label={t("更多会话操作")}><Icon name="more" size={18} /></summary>
            <div className="cete_pop_menu cete_tracking" {...menuHighlight}>
              {sessions && active && <>
                {!active.draft && <button type="button" className="cete_pop_opt" onClick={event => {
                  event.currentTarget.closest('details')?.removeAttribute('open')
                  sessions.pin(active.id)
                }}><Icon name="pin" size={15} />{sessions.pins.has(active.id) ? t("取消置顶") : t("置顶")}</button>}
                <button type="button" className="cete_pop_opt" disabled={sessions.pending} onClick={event => {
                  event.currentTarget.closest('details')?.removeAttribute('open')
                  setName(sessionTitle)
                  setEditing(true)
                }}><Icon name="edit" size={15} />{t("重命名会话")}</button>
                {!active.legacy && !active.draft && <button type="button" className="cete_pop_opt" disabled={sending} onClick={event => {
                  event.currentTarget.closest('details')?.removeAttribute('open')
                  void sessions.save(active, archived ? 'restore' : 'archive').catch(error => setBannerError(String(error)))
                }}><Icon name="archive" size={15} />{archived ? t("恢复会话") : t("归档会话")}</button>}
                <hr />
              </>}
              <button type="button" className="cete_pop_opt" onClick={event => {
                event.currentTarget.closest('details')?.removeAttribute('open')
                setEditorMode({ open: true, target: selectedBot })
              }}><Icon name="settings" size={15} />{t("编辑")}</button>
              {openPage && !window.ceteDesktop && <button type="button" className="cete_pop_opt" onClick={event => {
                const menu = event.currentTarget.closest('details')
                if (!menu) return
                menu.open = false
                openPage(undefined, menu.querySelector('summary') ?? event.currentTarget)
              }}><Icon name="globe" size={15} />{t("打开网页")}</button>}
              <button type="button" className="cete_pop_opt" disabled={archived || sending || compacting || loadingEarlier || messages.length <= 4} onClick={event => {
                event.currentTarget.closest('details')?.removeAttribute('open')
                if (!selectedBot) return
                setCompacting(true)
                void ceteApi.compactHistory(selectedBot.id, Math.min(6, Math.max(2, Math.floor(messages.length / 2))), conversation.sessionId)
                  .then(res => {
                    if (res.compaction) {
                      setCompaction(res.compaction)
                      setCompactionExpanded(true)
                    }
                  })
                  .catch(err => setBannerError(err instanceof Error ? err.message : String(err)))
                  .finally(() => setCompacting(false))
              }}><Icon name="layers" size={15} />{compacting ? t("正在压缩…") : t("压缩上下文")}</button>
              <button type="button" className="cete_pop_opt" disabled={archived || sending || loadingEarlier || messages.length === 0} onClick={event => {
                event.currentTarget.closest('details')?.removeAttribute('open')
                void handleClearMessages()
              }}><Icon name="trash" size={15} />{t("清空记录")}</button>
            </div>
          </details>
        </div>
      ) : null}
    </header>
  )
}
