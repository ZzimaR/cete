import { roomTurns } from '@cete/contracts/settings.ts'
import { MenuButton, MenuItem } from '../../components/ui/Menu.tsx'
import { t } from '../../i18n/index.ts'
import React, { useState } from 'react'
import { DEFAULT_ROOM_MODE, isRoomMode, type PublicBotRecord, type RoomMode } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { withKeys } from '../../components/ui/shortcuts.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { avatarFor } from '../../components/avatars/avatars.tsx'
import { ROOM_MODE_META, ROOM_MODE_ORDER } from '../teams/roomModes.ts'
import type { EditorMode } from '../agents/BotEditorModal.tsx'
import type { BotStateFor } from '../attention/NeedMark.tsx'
import type { Conversation } from './useRunStream.ts'

import { SessionActions } from '../sessions/SessionActions.tsx'
import type { WorkSessions } from '../sessions/useWorkSessions.ts'
import { projectName } from '../workspace/projects.ts'

interface Props {
  archived: boolean
  sidebarOpen: boolean
  hasUnread: boolean
  panelOpen: boolean
  setSidebarOpen: React.Dispatch<React.SetStateAction<boolean>>
  openFiles: () => void
  selectedName: string
  roomMembers: PublicBotRecord[]
  selectedBot: PublicBotRecord | null
  sessions?: WorkSessions
  sessionTitle: string
  onNewSession: () => void
  onHandoff: () => void
  activityCount: number
  onToggleActivity: () => void
  onCompact?: () => void
  compacting: boolean
  botStateFor: BotStateFor
  setEditorMode: (value: EditorMode) => void
  handleClearMessages: () => void
  refreshAll: (id?: string) => Promise<void>
  conversation: Pick<Conversation,
    'sessionId' | 'messages' | 'loadingEarlier' | 'sending' | 'setBannerError'>
}

export function ConversationHeader({
  archived, hasUnread, sidebarOpen, panelOpen, setSidebarOpen, openFiles, selectedName, roomMembers,
  sessions, sessionTitle, onNewSession, onHandoff, activityCount, onToggleActivity, onCompact, compacting,
  selectedBot, botStateFor, setEditorMode, handleClearMessages, refreshAll,
  conversation,
}: Props) {
  const { messages, loadingEarlier, sending, setBannerError } = conversation
  const handleQuickRoomMode = async (nextMode: RoomMode) => {
    if (!selectedBot || selectedBot.kind !== 'room' || sending) return
    if ((selectedBot.roomMode ?? DEFAULT_ROOM_MODE) === nextMode) return
    try {
      await ceteApi.saveBot({
        id: selectedBot.id,
        name: selectedBot.name,
        kind: 'room',
        roomMode: nextMode,
        maxTurns: selectedBot.maxTurns ?? roomTurns.default,
      })
      await refreshAll(selectedBot.id)
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : String(err))
    }
  }

  const active = sessions?.active
  const title = sessions?.unavailable ? t("Session unavailable")
    : active?.legacy && !active.title ? '' : sessionTitle
  const activityLabel = panelOpen ? t("Close session panel") : t("Session panel")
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
          <button type="button" className="cete_icon_btn" title={t("Expand sidebar")} aria-label={t("Expand sidebar")} onClick={() => setSidebarOpen(true)}>
            <Icon name="sidebar" size={16} />
            {hasUnread && <span className="cete_unread cete_nav_unread" role="img" aria-label={t("Unread messages")} />}
          </button>
        )}
        {selectedBot ? (
          <>
            {editing ? (
              <form className="cete_title_form" onSubmit={e => { e.preventDefault(); rename() }}>
                <input aria-label={t("Rename session")} autoFocus value={name} maxLength={160}
                  onChange={e => setName(e.target.value)} onFocus={e => e.target.select()}
                  onBlur={() => setEditing(false)} onKeyDown={e => { if (e.key === 'Escape') setEditing(false) }} />
                <button type="submit" className="cete_icon_btn" title={t("Save")} onMouseDown={e => e.preventDefault()}><Icon name="check" size={15} /></button>
              </form>
            ) : (
              <button type="button" className="cete_session_select" data-named={!!title}
                title={sessions ? t("View all sessions for {name}", { name: selectedName }) : selectedName}
                disabled={!sessions} onClick={() => sessions?.openBrowser(selectedBot.id)}>
                {avatarFor(selectedBot, 24, botStateFor(selectedBot.id).state === 'failed' ? 'failed' : 'idle')}
                <span className="cete_header_title" title={selectedName}>{selectedName}</span>
                {title && <><span className="cete_crumb" aria-hidden="true">/</span><strong title={title}>{title}</strong></>}
                {sessions && <Icon name="chevronDown" size={13} />}
              </button>
            )}
            {active?.contextMode === 'clean' &&
              <span className="cete_session_clean" title={t("Long-term memory is off. The working directory is still shared.")}>
                <Icon name="sparkle" size={14} /><span>{t("Clean context")}</span>
              </span>}
            <div className="cete_header_meta">
              {(() => {
                const workspace = active?.project ?? selectedBot
                const cwdBase = (selectedBot.kind === 'room' || selectedBot.mode === 'agent') && workspace.cwd
                  ? projectName(workspace.cwd)
                  : ''
                const extraCount = workspace.extraCwds?.length ?? 0
                const cwdPill = cwdBase ? (
                  <button
                    type="button"
                    className="cete_header_cwd_pill"
                    data-active={panelOpen}
                    title={[workspace.cwd, ...(workspace.extraCwds ?? [])].join('\n')}
                    onClick={openFiles}
                  >
                    <Icon name="folder" size={12} />
                    <span>{cwdBase}</span>
                    {extraCount > 0 ? <span className="cete_header_cwd_extra">+{extraCount}</span> : null}
                  </button>
                ) : null
                if (selectedBot.kind !== 'room') return cwdPill
                const activeMode = isRoomMode(selectedBot.roomMode) ? selectedBot.roomMode : DEFAULT_ROOM_MODE
                const meta = ROOM_MODE_META[activeMode]
                return (
                  <>
                  {cwdPill}
                  <MenuButton label={t("Switch collaboration mode")} className="cete_mode_pill" align="start" disabled={sending}
                    face={<><Icon name={meta.icon} size={12} /><span>{meta.short}</span><Icon name="chevronDown" size={11} /></>}>
                    {() => ROOM_MODE_ORDER.map(mode =>
                      <MenuItem key={mode} icon={ROOM_MODE_META[mode].icon} checked={mode === activeMode} hint={ROOM_MODE_META[mode].desc}
                        onClick={() => void handleQuickRoomMode(mode)}>{ROOM_MODE_META[mode].label}</MenuItem>)}
                  </MenuButton>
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
            {messages.length > 0 && <button type="button" className="cete_icon_btn" title={t("New session with handoff")} onClick={onHandoff}>
              <Icon name="relay" size={16} />
            </button>}
            <button type="button" className="cete_icon_btn cete_quick_new" title={withKeys(t("New session"), 'new')} aria-label={t("New session")} onClick={onNewSession}><Icon name="plus" size={17} /></button>
          </>}
          {sessions && selectedBot.kind === 'bot' && (
            <button type="button" className="cete_icon_btn cete_activity_toggle" aria-label={activityLabel} title={activityLabel}
              aria-expanded={panelOpen} onClick={onToggleActivity}>
              <Icon name="sidebar" size={17} />
              {activityCount > 0 && !panelOpen && <span className="cete_count">{activityCount}</span>}
            </button>
          )}
          {selectedBot.kind === 'room' ? (
            <button
              type="button"
              className="cete_proj_drawer_toggle" aria-label={t("Room panel")}
              aria-expanded={panelOpen}
              data-active={panelOpen}
              title={t("Room panel (notes, shared directory, and members)")}
              onClick={onToggleActivity}
            >
              <span className="cete_member_stack" aria-hidden="true">
                {roomMembers.slice(0, 4).map(m => (
                  <span key={m.id} className="cete_member_stack_item">{avatarFor(m, 22, botStateFor(m.id).state, false)}</span>
                ))}
              </span>
              <span className="cete_member_count" aria-hidden="true">{roomMembers.length}</span>
              <span className="cete_panel_name">{t("Room panel")}</span><span className="cete_panel_glyph"><Icon name="sidebar" size={16} /></span>
            </button>
          ) : null}
          {selectedBot.kind === 'room' && <button type="button" className="cete_icon_btn"
            title={t("Project settings")} aria-label={t("Project settings")}
            onClick={() => { setEditorMode({ open: true, target: selectedBot, workspace: true }) }}>
            <Icon name="settings" size={16} />
          </button>}
          <MenuButton key={selectedBot.id} label={t("More session actions")} className="cete_icon_btn cete_header_more">{() => <>
            {sessions && active && <SessionActions row={active} sessions={sessions} busy={sending}
              rename={() => { setName(sessionTitle); setEditing(true) }} />}
            <div role="group">
              <MenuItem icon="settings" onClick={() => setEditorMode({ open: true, target: selectedBot })}>{t("Edit")}</MenuItem>
              <MenuItem icon="layers" disabled={!onCompact} onClick={() => onCompact?.()}>
                {compacting ? t("Summarizing…") : t("Summarize earlier messages")}</MenuItem>
              <MenuItem icon="trash" disabled={archived || sending || loadingEarlier || messages.length === 0}
                onClick={() => void handleClearMessages()}>{t("chat::Clear history")}</MenuItem>
            </div>
          </>}</MenuButton>
        </div>
      ) : null}
    </header>
  )
}
