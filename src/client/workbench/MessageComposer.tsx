import { extractExplicitRoomMentions, isDirectAssignment } from '../../shared/mentions.ts'
import { localize, t } from '../i18n.ts'
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { DispatchMode, PublicBotRecord, SkillRecord } from '../../shared/types.ts'
import { Icon } from '../icons.tsx'
import { avatarFor, type Conversation } from './display.tsx'

const DISPATCH_OPTIONS = localize([
  { mode: 'parallel', icon: 'layers', label: '后台并行', hint: '@ 多位成员，同时开工' },
  { mode: 'sequence', icon: 'arrowRight', label: '后台接力', hint: '开头依次 @ 成员，前一位成功后交接' },
  { mode: 'coordinator', icon: 'sparkle', label: '本次由总管带队', hint: '首位群成员分工并在群里汇总' },
] as const)

interface Props {
  selectedName: string
  selectedId: string
  roomMembers: PublicBotRecord[]
  selectedBot: PublicBotRecord
  skills: SkillRecord[]
  selectedSkillIds: string[]
  setSelectedSkillIds: React.Dispatch<React.SetStateAction<string[]>>
  textareaRef: React.RefObject<HTMLTextAreaElement | null>
  selectedIdRef: React.RefObject<string>
  conversation: Pick<Conversation,
    'composerText' | 'setComposerText' | 'pendingAtts' | 'setPendingAtts' | 'uploading' | 'uploadFiles' | 'sending' | 'handleSend'>
}

export function MessageComposer({
  selectedName, selectedId, roomMembers, selectedBot, skills, selectedSkillIds,
  setSelectedSkillIds, textareaRef, selectedIdRef, conversation,
}: Props) {
  const { composerText, setComposerText, pendingAtts, setPendingAtts, uploading, uploadFiles, sending, handleSend } = conversation
  const [dragging, setDragging] = useState(false)
  const [mentionIdx, setMentionIdx] = useState(0)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [toolsOpen, setToolsOpen] = useState<'tools' | 'dispatch' | null>(null)
  const [dispatchMode, setDispatchMode] = useState<DispatchMode>('chat')
  useEffect(() => {
    setToolsOpen(null)
    setDispatchMode('chat')
  }, [selectedId])
  // Autosize composer.
  useLayoutEffect(() => {
    const ta = textareaRef.current
    if (!ta) return
    ta.style.height = 'auto'
    const next = Math.ceil(ta.scrollHeight) + 1
    ta.style.height = `${Math.min(next, 220)}px`
    ta.style.overflowY = next > 220 ? 'auto' : 'hidden'
  }, [composerText, selectedId])

  // @mention autocomplete (rooms only) & /skill autocomplete (any conversation)
  const mentionMatch = selectedBot?.kind === 'room' ? /(^|\s)@([^\s@]*)$/.exec(composerText) : null
  const mentionOptions = mentionMatch
    ? roomMembers.filter(m => m.name.toLowerCase().startsWith((mentionMatch[2] ?? '').toLowerCase()))
    : []
  const applyMention = (name: string) => {
    setComposerText(prev => prev.replace(/(^|\s)@([^\s@]*)$/, `$1@${name} `))
    setMentionIdx(0)
    textareaRef.current?.focus()
  }

  const slashMatch = !mentionOptions.length ? /(?:^|\s)\/([^\s]*)$/.exec(composerText) : null
  const slashOptions = slashMatch
    ? skills.filter(s =>
        !selectedSkillIds.includes(s.id)
        && (s.name.toLowerCase().includes((slashMatch[1] ?? '').toLowerCase())
          || (s.tags ?? []).some(t => t.toLowerCase().includes((slashMatch[1] ?? '').toLowerCase()))),
      )
    : []
  const applySlashSkill = (skill: SkillRecord) => {
    setSelectedSkillIds(prev => prev.includes(skill.id) ? prev : [...prev, skill.id])
    setComposerText(prev => prev.replace(/(?:^|\s)\/([^\s]*)$/, '').trimStart())
    setMentionIdx(0)
    textareaRef.current?.focus()
  }
  const dispatchOption = DISPATCH_OPTIONS.find(option => option.mode === dispatchMode)
  const insertShortcut = (shortcut: string) => {
    setComposerText(text => text.trimEnd() ? text.trimEnd() + ' ' + shortcut : shortcut)
    setMentionIdx(0)
    textareaRef.current?.focus()
  }
  const mentions = sending && selectedBot.kind === 'room' && composerText.trimStart().startsWith('@')
    ? extractExplicitRoomMentions(composerText, roomMembers) : []
  const direct = isDirectAssignment(composerText, mentions, true)
  const parallel = direct && dispatchMode === 'parallel'
  const sendComposer = async (mode = dispatchMode) => {
    const skillsToSend = selectedSkillIds.length > 0 ? [...selectedSkillIds] : undefined
    if (await handleSend(undefined, skillsToSend, mode)) {
      if (selectedIdRef.current !== selectedId) return
      if (skillsToSend) setSelectedSkillIds([])
      setDispatchMode('chat')
    }
  }

  const showMention = mentionOptions.length > 0
  const showSlash = !showMention && slashOptions.length > 0

  return (
    <div
      className="cete_composer"
      data-drag={dragging}
      onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        if (e.dataTransfer.files?.length) void uploadFiles(e.dataTransfer.files)
      }}
    >
      {showMention ? (
        <div className="cete_mention_pop">
          {mentionOptions.map((m, i) => (
            <button
              key={m.id}
              type="button"
              className="cete_mention_opt"
              data-active={i === mentionIdx % mentionOptions.length}
              onMouseDown={(e) => { e.preventDefault(); applyMention(m.name) }}
            >
              {avatarFor(m, 20)}
              <span>{m.name}</span>
              <span className="cete_mention_desc">{m.description}</span>
            </button>
          ))}
        </div>
      ) : showSlash ? (
        <div className="cete_mention_pop" role="listbox" aria-label={t("快捷技能")}>
          {slashOptions.map((sk, i) => (
            <button
              key={sk.id}
              type="button"
              className="cete_mention_opt"
              data-active={i === mentionIdx % slashOptions.length}
              onMouseDown={(e) => { e.preventDefault(); applySlashSkill(sk) }}
            >
              <Icon name="sparkle" size={14} />
              <span>/{sk.name}</span>
              <span className="cete_mention_desc">{sk.description}</span>
            </button>
          ))}
        </div>
      ) : null}

      {selectedSkillIds.length > 0 ? (
        <div className="cete_att_list">
          {selectedSkillIds.map(sid => {
            const sk = skills.find(s => s.id === sid)
            if (!sk) return null
            return (
              <span key={sid} className="cete_skill_tag">
                <Icon name="sparkle" size={12} />
                <span>{sk.name}</span>
                <button type="button" className="cete_icon_btn cete_icon_btn_xs" onClick={() => setSelectedSkillIds(prev => prev.filter(x => x !== sid))}>
                  <Icon name="close" size={11} />
                </button>
              </span>
            )
          })}
        </div>
      ) : null}

      {pendingAtts.length > 0 ? (
        <div className="cete_att_list">
          {pendingAtts.map(att => (
            <span key={att.id} className="cete_att_chip">
              <Icon name={att.isImage ? 'image' : 'file'} size={13} />
              <span>{att.fileName}</span>
              <button type="button" className="cete_icon_btn cete_icon_btn_xs" onClick={() => setPendingAtts(prev => prev.filter(x => x.id !== att.id))}>
                <Icon name="close" size={11} />
              </button>
            </span>
          ))}
        </div>
      ) : null}

      <textarea
        ref={textareaRef}
        className="cete_composer_input"
        rows={1}
        value={composerText}
        onChange={e => { setComposerText(e.target.value); setMentionIdx(0) }}
        onPaste={(e) => {
          const files = e.clipboardData?.files
          if (files && files.length > 0) {
            e.preventDefault()
            void uploadFiles(files)
          }
        }}
        onKeyDown={(e) => {
          if (showMention) {
            if (e.key === 'ArrowDown') { e.preventDefault(); setMentionIdx(i => i + 1); return }
            if (e.key === 'ArrowUp') { e.preventDefault(); setMentionIdx(i => (i - 1 + mentionOptions.length) % mentionOptions.length); return }
            if (e.key === 'Enter' || e.key === 'Tab') {
              e.preventDefault()
              const pick = mentionOptions[mentionIdx % mentionOptions.length]
              if (pick) applyMention(pick.name)
              return
            }
          }
          if (showSlash) {
            if (e.key === 'ArrowDown') { e.preventDefault(); setMentionIdx(i => i + 1); return }
            if (e.key === 'ArrowUp') { e.preventDefault(); setMentionIdx(i => (i - 1 + slashOptions.length) % slashOptions.length); return }
            if (e.key === 'Enter' || e.key === 'Tab') {
              e.preventDefault()
              const pick = slashOptions[mentionIdx % slashOptions.length]
              if (pick) applySlashSkill(pick)
              return
            }
          }
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            void sendComposer()
          }
        }}
        placeholder={sending
          ? selectedBot.kind === 'room' ? t("开头 @ 成员可并行派发，普通消息将排队…") : t("输入下一条消息，本轮结束后发送…")
          : selectedBot.kind === 'room'
          ? t("给「{name}」发消息…", { name: selectedBot.name })
          : t("给 {name} 发消息…", { name: selectedName })}
      />

      <div className="cete_composer_foot">
        <div className="cete_composer_tools">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            style={{ display: 'none' }}
            onChange={(e) => {
              if (e.target.files?.length) void uploadFiles(e.target.files)
              e.target.value = ''
            }}
          />
          <div className="cete_pop_anchor" onBlur={e => {
            if (!e.currentTarget.contains(e.relatedTarget)) setToolsOpen(null)
          }} onKeyDown={e => { if (e.key === 'Escape') { setToolsOpen(null); textareaRef.current?.focus() } }}>
            <button type="button" className="cete_icon_btn cete_tools_toggle" aria-expanded={toolsOpen === 'tools'}
              title={t("消息工具")} aria-label={t("消息工具")} onClick={() => setToolsOpen(open => open === 'tools' ? null : 'tools')}>
              {uploading ? <span className="cete_spinner" /> : <Icon name="plus" size={17} />}
            </button>
            {selectedBot.kind === 'room' && (
              <button type="button" className="cete_shortcut" onClick={() => { setToolsOpen(null); insertShortcut('@') }}>
                <span aria-hidden="true">@</span>{t("点名")}
              </button>
            )}
            {skills.length > 0 && (
              <button type="button" className="cete_shortcut" onClick={() => { setToolsOpen(null); insertShortcut('/') }}>
                <Icon name="book" size={14} />{t("调用技能")}
              </button>
            )}
            {selectedBot.kind === 'room' && !dispatchOption && (
              <button type="button" className="cete_shortcut" aria-expanded={toolsOpen === 'dispatch'}
                onClick={() => setToolsOpen(open => open === 'dispatch' ? null : 'dispatch')}>
                <Icon name="layers" size={14} />{t("本条安排")}<Icon name="chevronDown" size={12} />
              </button>
            )}
            {toolsOpen ? (
              <div className="cete_pop_menu cete_tools_menu" onClick={() => setToolsOpen(null)}>
                {toolsOpen === 'tools' && (
                  <>
                    <button type="button" className="cete_pop_opt" disabled={uploading} onClick={() => fileInputRef.current?.click()}>
                      <span className="cete_pop_opt_title"><Icon name="paperclip" size={14} />{t("添加附件")}</span>
                    </button>
                    {selectedBot.kind === 'room' ? (
                      <button type="button" className="cete_pop_opt" onClick={() => insertShortcut('@')}>
                        <span className="cete_pop_opt_title"><Icon name="users" size={14} />{t("点名成员 @")}</span>
                      </button>
                    ) : null}
                    {skills.length ? (
                      <button type="button" className="cete_pop_opt" onClick={() => insertShortcut('/')}>
                        <span className="cete_pop_opt_title"><Icon name="book" size={14} />{t("调用技能 /")}</span>
                      </button>
                    ) : null}
                  </>
                )}
                {selectedBot.kind === 'room' ? (
                  <>
                    <div className="cete_tools_heading">{t("仅本条消息 · 发送后恢复群聊默认")}</div>
                    {DISPATCH_OPTIONS.map(option => (
                      <button key={option.mode} type="button" className="cete_pop_opt" data-active={dispatchMode === option.mode}
                        onClick={() => { setDispatchMode(option.mode); textareaRef.current?.focus() }}>
                        <span className="cete_pop_opt_title"><Icon name={option.icon} size={14} />{option.label}</span>
                        <span className="cete_pop_opt_desc">{option.hint}</span>
                      </button>
                    ))}
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
          {selectedBot.kind === 'room' && dispatchOption ? (
            <button type="button" className="cete_dispatch_tag" title={t("取消本次安排，恢复群聊默认")} onClick={() => setDispatchMode('chat')}>
              <Icon name={dispatchOption.icon} size={13} />{dispatchOption.label}<Icon name="close" size={12} />
            </button>
          ) : null}
          <span className="cete_composer_hint">{sending && !parallel ? t("Enter 加入排队 · Shift+Enter 换行") : t("Enter 发送 · Shift+Enter 换行")}</span>
        </div>
        <div className="cete_composer_right">
          {direct && dispatchMode === 'chat' && !selectedSkillIds.length && (
            <button type="button" className="cete_btn" disabled={uploading}
              title={t("让点名成员在后台处理，不打断当前回复")}
              onClick={() => void sendComposer('parallel')}>
              {t("并行派发")}
            </button>
          )}
          <button
            type="button"
            className="cete_send"
            data-queue={sending}
            disabled={uploading || (!composerText.trim() && pendingAtts.length === 0)}
            onClick={() => void sendComposer()}
            title={parallel ? t("并行派发") : sending ? t("加入发送队列") : t("发送")}
          >
            {parallel ? t("并行派发") : sending ? t("排队发送") : <Icon name="arrowUp" size={17} strokeWidth={2.2} />}
          </button>
        </div>
      </div>
    </div>
  )
}
