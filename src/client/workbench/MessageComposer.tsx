import { extractExplicitRoomMentions, isDirectAssignment, suggestReview } from '../../shared/mentions.ts'
import { MemberChip } from '../markdown.tsx'
import { ceteApi } from '../api.ts'
import { localize, t } from '../i18n.ts'
import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { ProjectPicker } from './ProjectPicker.tsx'
import { ModelControl } from './ComposerControls.tsx'
import type { CeteStatusSnapshot, DispatchMode, PublicBotRecord, SkillRecord } from '../../shared/types.ts'
import { Icon } from '../icons.tsx'
import { DesktopModelPicker } from '../settings/DesktopOptions.tsx'
import { useWorkbenchPreferences } from '../workbenchPreferences.ts'
import { chosenOrder, ReplyOrderLine, type ChosenOrder } from './ReplyOrderLine.tsx'
import { SessionTelemetry } from './SessionTelemetry.tsx'
import { avatarFor, modelLabel, type Conversation } from './display.tsx'

const DISPATCH_OPTIONS = localize([
  { mode: 'parallel', icon: 'layers', label: '后台并行', hint: '@ 多位成员，同时开工' },
  { mode: 'sequence', icon: 'arrowRight', label: '后台接力', hint: '开头依次 @ 成员，前一位成功后交接' },
  { mode: 'review', icon: 'check', label: '交付验收', hint: '先 @ 执行人，再 @ 复核人' },
  { mode: 'coordinator', icon: 'sparkle', label: '本次由总管带队', hint: '首位群成员分工并在群里汇总' },
] as const)

export interface Arrangement {
  mode: DispatchMode
  limit?: number
  original?: { before: string; after: string }
  order?: ChosenOrder
}

// The suggested partner is advisory. Explicit mentions and queued reviews never change.
function ReviewPartner({ roomId, sessionId, members, onSelect }: {
  sessionId?: string
  roomId: string; members: PublicBotRecord[]; onSelect: (member: PublicBotRecord) => void
}) {
  const [load, setLoad] = useState<Map<string, number>>()
  const [chosen, setChosen] = useState('')
  useEffect(() => {
    if (members.length < 2) return
    let active = true
    void ceteApi.listTasks({ conversationId: roomId, sessionId, status: 'active', limit: 200 }).then(({ tasks, activeCount }) => {
      if (!active || activeCount > tasks.length) return
      const counts = new Map<string, number>()
      for (const task of tasks) {
        if (task.status === 'paused') continue
        for (const id of [task.ownerId, task.acceptance?.reviewer?.id]) {
          if (id) counts.set(id, (counts.get(id) ?? 0) + 1)
        }
      }
      setLoad(counts)
    }).catch(() => { /* A missing snapshot still allows manual choice. */ })
    return () => { active = false }
  }, [roomId, sessionId, members.length])
  const count = (m: PublicBotRecord) => load?.get(m.id) ?? 0
  const partner = members.find(m => m.id === chosen) ?? members.reduce((a, b) => count(b) < count(a) ? b : a)
  return <div className="cete_review_roles">
    <button type="button" className="cete_text_action" onClick={() => onSelect(partner)}>
      <Icon name="check" size={13} />{t("加入验收")}
    </button>
    {members.length === 1 ? <MemberChip id={partner.id} name={partner.name} /> :
      <select className="cete_input cete_review_partner" aria-label={t("选择复核人")} value={partner.id}
        onChange={e => setChosen(e.target.value)}>
        {members.map(m => <option key={m.id} value={m.id}>{m.name}{load && ' · ' + t("本群 {count} 项待办", { count: count(m) })}</option>)}
      </select>}
  </div>
}

interface Props {
  sessions: import('./useWorkSessions.ts').WorkSessions
  sessionId?: string
  onComposingChange?: (composing: boolean, text: string) => void
  onEditModel?: () => void
  onConfigure: () => void
  onMissingKey: () => void
  /** A send that was held back for a missing key may go now. */
  resume?: boolean
  onResumed: () => void
  onEditAccess: () => void
  onBotSaved: (updated: PublicBotRecord) => void
  modelStatus?: Pick<CeteStatusSnapshot, 'models' | 'defaultSelection' | 'permissionPresets'> | null
  needsCredential?: boolean
  inlineStop: boolean
  arrangement: Arrangement
  setArrangement: (value: Arrangement) => void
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
    'messages' | 'earlierUsage' | 'compaction' |
    'composerText' | 'setComposerText' | 'pendingAtts' | 'setPendingAtts' | 'replyTo' | 'setReplyTo' | 'uploading' | 'uploadFiles' | 'sending' | 'handleSend' | 'handleStop' | 'stopping'>
}

export function MessageComposer({
  sessions, inlineStop, arrangement, setArrangement, selectedName, selectedId, roomMembers, selectedBot, skills, selectedSkillIds,
  setSelectedSkillIds, textareaRef, selectedIdRef, conversation, sessionId, onComposingChange, onEditModel, onConfigure, onMissingKey, resume, onResumed, onEditAccess, onBotSaved, needsCredential, modelStatus,
}: Props) {
  const modifier = useWorkbenchPreferences().sendShortcut === 'modifier'
  const { composerText, setComposerText, pendingAtts, setPendingAtts, replyTo, setReplyTo, uploading, uploadFiles, sending, handleSend } = conversation
  const [dragging, setDragging] = useState(false)
  const [mentionIdx, setMentionIdx] = useState(0)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [toolsOpen, setToolsOpen] = useState<'tools' | 'dispatch' | null>(null)
  const { mode: dispatchMode, limit: reviewReworks = 1 } = arrangement
  useEffect(() => { setToolsOpen(null) }, [selectedId])
  // Autosize composer.
  useLayoutEffect(() => {
    const ta = textareaRef.current
    if (!ta) return
    const resize = () => {
      ta.style.height = 'auto'
      const next = ta.scrollHeight + 1
      ta.style.height = Math.min(next, 220) + 'px'
      ta.style.overflowY = next > 220 ? 'auto' : 'hidden'
    }
    resize()
    let width = ta.clientWidth
    const observer = new ResizeObserver(() => {
      if (ta.clientWidth === width) return
      width = ta.clientWidth
      resize()
    })
    observer.observe(ta)
    return () => observer.disconnect()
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
  const suggestion = selectedBot.kind === 'room' && dispatchMode === 'chat' && composerText.trimStart().startsWith('@')
    ? suggestReview(composerText, roomMembers) : undefined
  const dispatchOption = DISPATCH_OPTIONS.find(option => option.mode === dispatchMode)
  const insertShortcut = (shortcut: string) => {
    setComposerText(text => text.trimEnd() ? text.trimEnd() + ' ' + shortcut : shortcut)
    setMentionIdx(0)
    textareaRef.current?.focus()
  }
  const mentions = selectedBot.kind === 'room' && composerText.trimStart().startsWith('@')
    ? extractExplicitRoomMentions(composerText, roomMembers) : []
  const first = roomMembers[0]
  const second = roomMembers[1]
  const direct = isDirectAssignment(composerText, mentions, true)
  const parallel = sending && direct && dispatchMode === 'parallel'
  const worker = mentions[0]
  const canTest = !window.ceteDesktop && dispatchMode === 'review' && worker?.mode === 'agent' && worker.modelConfig.source !== 'custom'
  const hasTest = canTest && /^\s*(?:验收命令|Check command)\s*[:：]/im.test(composerText)
  const hasFile = canTest && /^\s*(?:交付文件|Deliverable file)\s*[:：][^\S\r\n]*\S/im.test(composerText)
  const hasProject = canTest && /^\s*(?:工程验收|Project check)\s*[:：]/im.test(composerText)
  const body = worker ? composerText.trimStart().slice(worker.name.length + 1).replace(/^[\s,，]+/, '') : ''
  const partners = dispatchMode === 'chat' && !sending && direct && mentions.length === 1 && worker &&
    !selectedSkillIds.length && !body.includes('@') && body.trim().length >= 4
    ? roomMembers.filter(member => member.id !== worker.id) : []
  const selectReview = (text: string, limit: number) => {
    setArrangement({ mode: 'review', limit, original: { before: composerText, after: text } })
    setComposerText(text)
    textareaRef.current?.focus()
  }
  const addCheck = (prefix: string) => {
    if (!composerText.trimEnd().endsWith(prefix.trim())) setComposerText(composerText.trimEnd() + '\n' + prefix)
    // Focus within the click so the first keystroke reaches the draft even on slow frames.
    const input = textareaRef.current
    input?.focus()
    input?.setSelectionRange(input.value.length, input.value.length)
  }
  const sendComposer = async (mode = dispatchMode) => {
    if (needsCredential && (composerText.trim() || pendingAtts.length)) {
      onMissingKey()
      return
    }
    const skillsToSend = selectedSkillIds.length > 0 ? [...selectedSkillIds] : undefined
    if (await handleSend(undefined, skillsToSend, mode, mode === 'review' ? reviewReworks : undefined,
      undefined, undefined, mode === 'chat' && selectedBot.kind === 'room' ? chosenOrder(composerText, roomMembers, arrangement.order) : undefined)) {
      setArrangement({ mode: 'chat' })
      if (skillsToSend && selectedIdRef.current === selectedId) setSelectedSkillIds([])
    }
  }

  useEffect(() => {
    if (!resume || needsCredential) return
    onResumed()
    void sendComposer()
  }, [resume, needsCredential])

  const showMention = mentionOptions.length > 0
  const showSlash = !showMention && slashOptions.length > 0
  const config = selectedBot.modelConfig
  const inheritedModel = modelStatus?.defaultSelection
  const reasoning = config.source === 'custom' ? undefined : modelStatus?.models.find(model =>
    model.id === (config.model || inheritedModel?.model) &&
    model.provider === (config.provider || inheritedModel?.provider))?.reasoning
  const level = config.reasoningEffort || (!config.model && inheritedModel?.reasoningEffort) || reasoning?.defaultEffort
  const currentEffort = reasoning?.efforts.find(e => e.id === level)
  const effortId = useId()
  const [savingEffort, setSavingEffort] = useState(false)
  const [effortError, setEffortError] = useState(false)
  const saveEffort = async (reasoningEffort: string) => {
    if (savingEffort) return
    setSavingEffort(true)
    setEffortError(false)
    try {
      const saved = await ceteApi.saveBot({
        id: selectedBot.id, name: selectedBot.name, modelConfig: { reasoningEffort },
      })
      onBotSaved(saved)
      document.getElementById(effortId)?.hidePopover()
    } catch {
      setEffortError(true)
    } finally {
      setSavingEffort(false)
    }
  }
  const desktopDefaults = !!window.ceteDesktop && selectedBot.kind === 'bot' &&
    config.source !== 'custom' && !config.model && !config.reasoningEffort

  return (
    <>
    <div
      className="cete_composer"
      data-drag={dragging}
      onDragOver={(e) => {
        if (!Array.from(e.dataTransfer.types).includes('Files')) return
        e.preventDefault()
        setDragging(true)
      }}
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

      {replyTo ? (
        <div className="cete_reply_bar" role="status" aria-label={t("正在引用回复")} title={`${replyTo.senderName}: ${replyTo.preview}`}>
          <span className="cete_reply_bar_icon" aria-hidden="true"><Icon name="quote" size={14} /></span>
          <span className="cete_reply_bar_who">{replyTo.senderName}</span>
          <span className="cete_reply_bar_sep" aria-hidden="true">·</span>
          <span className="cete_reply_bar_text">{replyTo.preview}</span>
          <button
            type="button"
            className="cete_reply_bar_close"
            title={t("取消引用")}
            aria-label={t("取消引用")}
            onClick={() => setReplyTo(null)}
          >
            <Icon name="close" size={12} />
          </button>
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

      {partners.length > 0 && worker && !showSlash && !showMention &&
        <ReviewPartner key={selectedId + ':' + worker.id} roomId={selectedBot.id} sessionId={sessionId} members={partners}
          onSelect={partner => selectReview('@' + worker.name + ' @' + partner.name + ' ' + body, 1)} />}
      {suggestion && <div className="cete_review_roles">
        <button type="button" className="cete_text_action" onClick={() => {
          selectReview(suggestion.text, suggestion.limit)
        }}>{t("改用交付验收")}</button>
        <MemberChip id={suggestion.reviewer.id} name={suggestion.reviewer.name} />
        <span>{t("只读复核")} · {t("返工 ≤ {count} 次", { count: suggestion.limit })}</span>
      </div>}
      {dispatchMode === 'chat' && selectedBot.kind === 'room' && (
        <ReplyOrderLine text={composerText} members={roomMembers} roomMode={selectedBot.roomMode ?? 'relay'}
          chosen={arrangement.order} onChoose={order => setArrangement({ ...arrangement, order })} />
      )}
      {dispatchMode === 'review' && (
        <div className="cete_review_roles" aria-live="polite">
          {direct && mentions.length === 2 ? <>
            <div className="cete_review_pair">
              <span>{t("执行")} <MemberChip id={mentions[0]!.id} name={mentions[0]!.name} /></span>
              <Icon name="arrowRight" size={14} />
              <span title={t("复核人只检查结果，不能修改文件或执行命令。")}>{t("复核")} <MemberChip id={mentions[1]!.id} name={mentions[1]!.name} /></span>
            </div>
            <button type="button" className="cete_check_action" aria-label={t("添加验收项")}
              onClick={() => addCheck(t("验收项："))}><Icon name="plus" size={14} />{t("验收项")}</button>
            {canTest && !hasTest &&
              <button type="button" className="cete_check_action" aria-label={t("添加测试命令")}
                onClick={() => addCheck(t("验收命令："))} title={t("执行人运行命令，验收人只读复核")}>
                <Icon name="terminal" size={14} />{t("测试命令")}
              </button>}
            {canTest && (hasTest || hasProject) && !hasFile &&
              <button type="button" className="cete_check_action" aria-label={t("添加交付文件")}
                onClick={() => addCheck(t("交付文件："))} title={t("填入相对路径，核对测试后文件是否变化。")}>
                <Icon name="file" size={14} />{t("交付文件")}
              </button>}
            {hasFile && hasTest && !hasProject &&
              <button type="button" className="cete_check_action" aria-label={t("添加回归测试")}
                onClick={() => addCheck(t("工程验收："))} title={t("加跑项目原有测试，检查其他功能。")}>
                <Icon name="plus" size={14} />{t("回归测试")}
              </button>}
          </> : !first || !second ? t("再邀请一位成员，就能互相验收了。")
            : direct && mentions.length === 1 ? <>
              <MemberChip id={mentions[0]!.id} name={mentions[0]!.name} />
              {t("来执行，再 @ 另一位成员检查。")}
            </> : <>
              {composerText.trim() ? t("先 @ 执行人，再 @ 复核人") : t("一位成员执行，另一位验收。")}
              {!composerText.trim() && <button type="button" className="cete_text_action" onClick={() => {
                setComposerText('@' + first.name + ' @' + second.name + ' ' + t("写一份周报，列出进展、风险和下周计划。") + '\n' +
                  t("验收项：每项进展附上数据来源") + '\n' + t("验收项：下周计划写明负责人和日期"))
                textareaRef.current?.focus()
              }}>{t("试填一个例子")}</button>}
            </>}
          <details className="cete_check_help">
            <summary>{t("如何验收")}</summary>
            <p>{t("复核人只检查结果，不能修改文件或执行命令。")}</p>
            {!window.ceteDesktop && <p>{t("需要跑测试时，选能执行命令的成员来动手。每个交付文件写一行相对路径。")}</p>}
            <p>{t("返工会重新验证。验收中断时可保留原稿，补充要求会交回执行人。")}</p>
          </details>
        </div>
      )}
      <textarea
        ref={textareaRef}
        className="cete_composer_input"
        rows={1}
        value={composerText}
        onCompositionStart={event => onComposingChange?.(true, event.currentTarget.value)}
        onCompositionEnd={event => onComposingChange?.(false, event.currentTarget.value)}
        onChange={e => { setComposerText(e.target.value); setMentionIdx(0) }}
        onPaste={(e) => {
          const files = e.clipboardData?.files
          if (files && files.length > 0) {
            e.preventDefault()
            void uploadFiles(files)
          }
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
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
          if (e.key === 'Escape' && !showMention && !showSlash && replyTo && !composerText) {
            e.preventDefault()
            setReplyTo(null)
            return
          }
          if (e.key === 'Enter' && !e.shiftKey && (!modifier || e.ctrlKey || e.metaKey)) {
            e.preventDefault()
            void sendComposer()
          }
        }}
        placeholder={dispatchMode === 'review' ? t("@执行人 @验收人 写明任务和验收要求…") : sending
          ? selectedBot.kind === 'room' ? t("开头 @ 成员可并行派发，普通消息将排队…") : t("输入下一条消息，本轮结束后发送…")
          : selectedBot.kind === 'room' && (selectedBot.roomMode ?? 'relay') === 'relay' && dispatchMode === 'chat'
          ? t("直接说目标，自动选人。也可 @ 指定成员…")
          : (selectedBot.kind === 'room' ? selectedBot.name : selectedName).length > 14
          ? t("发送消息…")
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
              <button type="button" className="cete_shortcut cete_quick_tool" title={t("点名")} aria-label={t("点名")}
                onClick={() => { setToolsOpen(null); insertShortcut('@') }}>
                <Icon name="atSign" size={15} />
              </button>
            )}
            {skills.length > 0 && (
              <button type="button" className="cete_shortcut cete_quick_tool" title={t("调用技能")} aria-label={t("调用技能")}
                onClick={() => { setToolsOpen(null); insertShortcut('/') }}>
                <Icon name="book" size={16} />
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
                        onClick={() => { setArrangement({ mode: option.mode }); textareaRef.current?.focus() }}>
                        <span className="cete_pop_opt_title"><Icon name={option.icon} size={14} />{option.label}</span>
                        <span className="cete_pop_opt_desc">{option.hint}</span>
                      </button>
                    ))}
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
          <ProjectPicker bot={selectedBot} sessions={sessions} edit={onEditAccess} presets={modelStatus?.permissionPresets ?? []} />
          {selectedBot.kind === 'room' && dispatchOption ? (
            <button type="button" className="cete_dispatch_tag" title={t("取消本次安排，恢复群聊默认")} onClick={() => {
              const original = arrangement.original
              if (original && composerText === original.after) setComposerText(original.before)
              setArrangement({ mode: 'chat' })
            }}>
              <Icon name={dispatchOption.icon} size={13} />{dispatchOption.label}<Icon name="close" size={12} />
            </button>
          ) : null}
          {dispatchMode === 'review' && (
            <button type="button" className="cete_dispatch_tag" title={t("点击切换自动返工上限（0–3 次）")}
              onClick={() => setArrangement({ ...arrangement, limit: (reviewReworks + 1) % 4 })}>
              {reviewReworks ? t("返工 ≤ {count} 次", { count: reviewReworks }) : t("不自动返工")}
            </button>
          )}
          <span className="cete_composer_hint">{modifier ? t("Ctrl / ⌘ + Enter 发送")
            : sending && !parallel ? t("Enter 加入排队 · Shift+Enter 换行") : t("Enter 发送 · Shift+Enter 换行")}</span>
        </div>
        {desktopDefaults ? <DesktopModelPicker onConfigure={onConfigure} /> :
          selectedBot.kind === 'bot' && onEditModel && <ModelControl onEdit={onEditModel}
            scope={t("编辑智能体的模型与推理设置")} model={modelLabel(config.model || t("默认模型"))}
            reasoning={currentEffort && reasoning ? {
              id: effortId, selected: currentEffort.id, inherited: !config.reasoningEffort,
              options: reasoning.efforts.map(e => ({ id: e.id, name: t(e.name) })),
              busy: savingEffort, error: effortError, select: saveEffort, reset: () => void saveEffort(''),
            } : undefined} />}
        <div className="cete_composer_right">
          {sending && direct && dispatchMode === 'chat' && !selectedSkillIds.length && (
            <button type="button" className="cete_btn" disabled={uploading}
              title={t("让点名成员在后台处理，不打断当前回复")}
              onClick={() => void sendComposer('parallel')}>
              {t("并行派发")}
            </button>
          )}
          {inlineStop && (
            <button type="button" className="cete_send cete_stop_run" title={t("停止")}
              aria-label={conversation.stopping ? t("正在停止…") : t("停止本轮")}
              disabled={conversation.stopping} onClick={conversation.handleStop}>
              <Icon name="stop" size={16} />
            </button>
          )}
          {(!inlineStop || composerText.trim() || pendingAtts.length > 0) && <button
            type="button"
            className="cete_send"
            data-queue={sending}
            disabled={uploading || (!composerText.trim() && pendingAtts.length === 0)}
            onClick={() => void sendComposer()}
            title={parallel ? t("并行派发") : sending ? t("加入发送队列") : t("发送")}
          >
            {parallel ? t("并行派发") : sending ? t("排队发送") : <Icon name="arrowUp" size={17} strokeWidth={2.2} />}
          </button>}
        </div>
      </div>
    </div>
    <SessionTelemetry messages={conversation.messages} earlierUsage={conversation.earlierUsage}
      compaction={conversation.compaction} composerText={composerText} sending={sending} />
    </>
  )
}
