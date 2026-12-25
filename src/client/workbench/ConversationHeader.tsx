import { t } from '../i18n.ts'
import { OpenPage } from '../WorkspaceLink.tsx'
import React, { useContext, useState } from 'react'
import type { CeteStatusSnapshot, PublicBotRecord, RoomMode } from '../../shared/types.ts'
import { ceteApi } from '../api.ts'
import { Icon } from '../icons.tsx'
import { avatarFor, ROOM_MODE_META, type EditorMode, type BotStateFor, type Conversation } from './display.tsx'


function modeLabel(bot: PublicBotRecord): string {
  return bot.kind === 'room' ? t("群聊") : bot.mode === 'agent' ? t("Agent · 执行") : t("Chat · 对话")
}

interface Props {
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
  status: CeteStatusSnapshot | null
  botStateFor: BotStateFor
  setEditorMode: (value: EditorMode) => void
  handleClearMessages: () => void
  refreshAll: (id?: string) => Promise<void>
  conversation: Pick<Conversation,
    'messages' | 'setCompaction' | 'loadingEarlier' | 'sending' | 'setBannerError'>
}

export function ConversationHeader({
  onCreateWithButler, hasUnread, sidebarOpen, projectDrawerOpen, isBotActivityTab, modeMenuOpen, setSidebarOpen,
  setModeMenuOpen, setProjectDrawerOpen, setCompactionExpanded, selectedName, roomMembers,
  selectedBot, status, botStateFor, setEditorMode, handleClearMessages, refreshAll,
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

  const modelBadgeText = selectedBot
    ? selectedBot.kind === 'room'
      ? t("{count} 名成员", { count: roomMembers.length })
      : selectedBot.modelConfig.source === 'custom'
        ? `Custom · ${selectedBot.modelConfig.model || '未配置'}`
        : selectedBot.modelConfig.provider && selectedBot.modelConfig.model
          ? selectedBot.modelConfig.model
          : status?.defaultSelection
            ? t("默认 · {model}", { model: status.defaultSelection.model })
            : t("DSH 默认模型")
    : ''


  return (
    <header className="cete_header" data-window-drag="">
      <div className="cete_header_left" data-window-drag-controls="">
        <button type="button" className="cete_icon_btn" title={sidebarOpen ? t("收起侧栏") : t("展开侧栏")} onClick={() => setSidebarOpen(v => !v)}>
          <Icon name="sidebar" size={16} />
          {hasUnread && <span className="cete_unread cete_nav_unread" role="img" aria-label={t("未读消息")} />}
        </button>
        {selectedBot ? (
          <>
            <span className="cete_header_identity">
              {avatarFor(selectedBot, 30, 'idle')}
              <span className="cete_header_title" title={selectedName}>{selectedName}</span>
            </span>
            <div className="cete_header_meta">
              <span className="cete_chip" data-tone={selectedBot.kind === 'room' ? 'room' : selectedBot.mode === 'agent' ? 'agent' : undefined}>
                {modeLabel(selectedBot)}
              </span>
              {selectedBot.kind === 'room' ? (() => {
                const activeMode: RoomMode = selectedBot.roomMode ?? 'relay'
                const meta = ROOM_MODE_META[activeMode]
                const cwdBase = selectedBot.cwd
                  ? selectedBot.cwd.replace(/[/\\]+$/, '').split(/[/\\]/).pop() || selectedBot.cwd
                  : ''
                const extraCount = selectedBot.extraCwds?.length ?? 0
                return (
                  <>
                  {cwdBase ? (
                    <button
                      type="button"
                      className="cete_header_cwd_pill"
                      data-active={projectDrawerOpen}
                      title={[selectedBot.cwd, ...(selectedBot.extraCwds ?? [])].join('\n')}
                      onClick={() => { setProjectDrawerOpen(v => !v); setModeMenuOpen(false) }}
                    >
                      <Icon name="folder" size={12} />
                      <span>{cwdBase}</span>
                      {extraCount > 0 ? <span className="cete_header_cwd_extra">+{extraCount}</span> : null}
                    </button>
                  ) : null}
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
                      <span>{t("群聊默认 · ")}{meta.short}</span>
                      <Icon name="chevronDown" size={11} />
                    </button>
                    {modeMenuOpen ? (
                      <div className="cete_pop_menu">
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
              })() : (
                <>
                  {modelBadgeText ? <span className="cete_chip" data-tone="model">{modelBadgeText}</span> : null}
                  {selectedBot.modelConfig.reasoningEffort ? (() => {
                    const effId = selectedBot.modelConfig.reasoningEffort!
                    const matchedModel = status?.models.find(m =>
                      selectedBot.modelConfig.provider && selectedBot.modelConfig.model
                        ? m.provider === selectedBot.modelConfig.provider && m.id === selectedBot.modelConfig.model
                        : status.defaultSelection && m.provider === status.defaultSelection.provider && m.id === status.defaultSelection.model,
                    )
                    const effLabel = matchedModel?.reasoning?.efforts.find(e => e.id === effId)?.name ?? effId
                    return (
                      <span className="cete_chip" title={`思考程度：${effLabel}`}>
                        <Icon name="brain" size={11} /> {effLabel}
                      </span>
                    )
                  })() : null}
                </>
              )}
            </div>
          </>
        ) : <span className="cete_header_title">Cete</span>}
      </div>
      {selectedBot ? (
        <div className="cete_header_actions" data-window-drag-controls="">
          {selectedBot?.canManageBots && (
            <button className="cete_btn cete_btn_sm" type="button" onClick={onCreateWithButler}>
              <Icon name="sparkle" size={14} />{t("创建向导")}
            </button>
          )}
          {selectedBot.kind === 'room' ? (
            <button
              type="button"
              className="cete_proj_drawer_toggle"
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
              <span>{t("群聊面板")}</span>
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
            <summary className="cete_icon_btn" aria-label={t("更多会话操作")}>⋯</summary>
            <div className="cete_pop_menu">
              <button type="button" className="cete_pop_opt" onClick={event => {
                event.currentTarget.closest('details')?.removeAttribute('open')
                setEditorMode({ open: true, target: selectedBot })
              }}>{t("编辑")}</button>
              {openPage && <button type="button" className="cete_pop_opt" onClick={event => {
                const menu = event.currentTarget.closest('details')
                if (!menu) return
                menu.open = false
                openPage(undefined, menu.querySelector('summary') ?? event.currentTarget)
              }}>{t("打开网页")}</button>}
              <button type="button" className="cete_pop_opt" disabled={sending || compacting || loadingEarlier || isBotActivityTab || messages.length <= 4} onClick={event => {
                event.currentTarget.closest('details')?.removeAttribute('open')
                if (!selectedBot) return
                setCompacting(true)
                void ceteApi.compactHistory(selectedBot.id, Math.min(6, Math.max(2, Math.floor(messages.length / 2))))
                  .then(res => {
                    if (res.compaction) {
                      setCompaction(res.compaction)
                      setCompactionExpanded(true)
                    }
                  })
                  .catch(err => setBannerError(err instanceof Error ? err.message : String(err)))
                  .finally(() => setCompacting(false))
              }}>{compacting ? t("正在压缩…") : t("压缩上下文")}</button>
              <button type="button" className="cete_pop_opt" disabled={sending || loadingEarlier || isBotActivityTab || messages.length === 0} onClick={event => {
                event.currentTarget.closest('details')?.removeAttribute('open')
                void handleClearMessages()
              }}>{t("清空记录")}</button>
            </div>
          </details>
        </div>
      ) : null}
    </header>
  )
}
