import { roomTurns } from '@cete/contracts/settings.ts'
import { MenuButton, MenuItem } from '../../components/ui/Menu.tsx'
import { t } from '../../i18n/index.ts'
import { OpenPage } from '../../components/markdown/WorkspaceLink.tsx'
import React, { useContext, useState } from 'react'
import { DEFAULT_ROOM_MODE, isRoomMode, type PublicBotRecord, type RoomMode } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { withKeys } from '../../components/ui/shortcuts.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { avatarFor } from '../../components/avatars/avatars.tsx'
import { ROOM_MODE_META, ROOM_MODE_ORDER } from '../teams/roomModes.ts'
import type { EditorMode } from '../agents/BotEditorModal.tsx'
import type { BotStateFor } from '../attention/NeedMark.tsx'
import type { Conversation } from './useRunStream.ts'

import type { WorkSessions } from '../sessions/useWorkSessions.ts'
import { projectName } from '../workspace/projects.ts'

interface Props {
  archived: boolean
  sidebarOpen: boolean
  hasUnread: boolean
  projectDrawerOpen: boolean
  isBotActivityTab: boolean
  setSidebarOpen: React.Dispatch<React.SetStateAction<boolean>>
  setProjectDrawerOpen: React.Dispatch<React.SetStateAction<boolean>>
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
  archived, hasUnread, sidebarOpen, projectDrawerOpen, isBotActivityTab, setSidebarOpen,
  setProjectDrawerOpen, selectedName, roomMembers,
  sessions, sessionTitle, onNewSession, onHandoff, activityCount, onToggleActivity, onCompact, compacting,
  selectedBot, botStateFor, setEditorMode, handleClearMessages, refreshAll,
  conversation,
}: Props) {
  const { messages, loadingEarlier, sending, setBannerError } = conversation
  const openPage = useContext(OpenPage)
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
  const title = sessions?.unavailable ? t("会话不可用")
    : active?.legacy && !active.title ? '' : sessionTitle
  const activityLabel = isBotActivityTab ? t("收起会话侧栏") : t("群聊动态")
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
                  ? projectName(workspace.cwd)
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
                const activeMode = isRoomMode(selectedBot.roomMode) ? selectedBot.roomMode : DEFAULT_ROOM_MODE
                const meta = ROOM_MODE_META[activeMode]
                return (
                  <>
                  {cwdPill}
                  <MenuButton label={t("切换协作模式")} className="cete_mode_pill" align="start" disabled={sending}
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
            {messages.length > 0 && <button type="button" className="cete_icon_btn" title={t("带交接内容新建")} onClick={onHandoff}>
              <Icon name="relay" size={16} />
            </button>}
            <button type="button" className="cete_icon_btn cete_quick_new" title={withKeys(t("新会话"), 'new')} aria-label={t("新会话")} onClick={onNewSession}><Icon name="plus" size={17} /></button>
          </>}
          {sessions && selectedBot.kind === 'bot' && (
            <button type="button" className="cete_icon_btn cete_activity_toggle" aria-label={activityLabel} title={activityLabel}
              aria-expanded={isBotActivityTab} onClick={onToggleActivity}>
              <Icon name="sidebar" size={17} />
              {activityCount > 0 && !isBotActivityTab && <span className="cete_count">{activityCount}</span>}
            </button>
          )}
          {selectedBot.kind === 'room' ? (
            <button
              type="button"
              className="cete_proj_drawer_toggle" aria-label={t("群聊面板")}
              aria-expanded={projectDrawerOpen}
              data-active={projectDrawerOpen}
              title={t("群聊面板（备忘、共享目录与成员）")}
              onClick={() => { setProjectDrawerOpen(v => !v) }}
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
            onClick={() => { setEditorMode({ open: true, target: selectedBot, workspace: true }) }}>
            <Icon name="settings" size={16} />
          </button>}
          <MenuButton key={selectedBot.id} label={t("更多会话操作")} className="cete_icon_btn cete_header_more">{() => <>
            {sessions && active && <div role="group">
              {!active.draft && <MenuItem icon="pin" onClick={() => sessions.pin(active.id)}>
                {sessions.pins.has(active.id) ? t("取消置顶") : t("置顶")}</MenuItem>}
              <MenuItem icon="edit" disabled={sessions.pending} onClick={() => {
                setName(sessionTitle)
                setEditing(true)
              }}>{t("重命名会话")}</MenuItem>
              {!active.legacy && !active.draft && <MenuItem icon="archive" disabled={sending} onClick={() => {
                void sessions.save(active, archived ? 'restore' : 'archive').catch(error => setBannerError(String(error)))
              }}>{archived ? t("恢复会话") : t("归档会话")}</MenuItem>}
            </div>}
            <div role="group">
              <MenuItem icon="settings" onClick={() => setEditorMode({ open: true, target: selectedBot })}>{t("编辑")}</MenuItem>
              {openPage && !window.ceteDesktop && <MenuItem icon="globe" onClick={() => {
                const button = document.querySelector<HTMLElement>('.cete_header_more')
                if (button) openPage(undefined, button)
              }}>{t("打开网页")}</MenuItem>}
              <MenuItem icon="layers" disabled={!onCompact} onClick={() => onCompact?.()}>
                {compacting ? t("正在整理…") : t("整理较早的内容")}</MenuItem>
              <MenuItem icon="trash" disabled={archived || sending || loadingEarlier || messages.length === 0}
                onClick={() => void handleClearMessages()}>{t("清空记录")}</MenuItem>
            </div>
          </>}</MenuButton>
        </div>
      ) : null}
    </header>
  )
}
