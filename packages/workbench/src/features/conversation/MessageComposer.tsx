import { extractExplicitRoomMentions, isDirectAssignment, suggestReview } from '@cete/contracts/mentions.ts'
import { MemberChip } from '../../components/markdown/markdown.tsx'
import { ceteApi } from '../../api/index.ts'
import { displayBotDescription, displayQuotePreview, displayRosterName, localize, t } from '../../i18n/index.ts'
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { WindowCapture } from './WindowCapture.tsx'
import { ProjectPicker } from '../workspace/ProjectPicker.tsx'
import { AgentModelPicker } from '../models/AgentModelPicker.tsx'
import { DEFAULT_ROOM_MODE, type CeteStatusSnapshot, type DispatchMode, type PublicBotRecord, type SkillRecord } from '@cete/contracts/types.ts'
import { FileIcon } from '../../components/ui/FileIcon.tsx'
import { Dialog, DialogHead } from '../../components/ui/Dialog.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { MenuButton, MenuItem } from '../../components/ui/Menu.tsx'
import { useWorkbenchPreferences } from '../../preferences/workbenchPreferences.ts'
import { usePluginCommands, type InstalledPluginCommand } from '../plugins/pluginContributions.ts'
import { chosenOrder, ReplyOrderLine, type ChosenOrder } from './ReplyOrderLine.tsx'
import { SessionTelemetry } from '../sessions/SessionTelemetry.tsx'
import { avatarFor } from '../../components/avatars/avatars.tsx'
import type { Conversation } from './useRunStream.ts'
import { continueMarkdownList } from './listFormat.ts'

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
        {members.map(m => <option key={m.id} value={m.id}>{displayRosterName(m)}{load && ' · ' + t("本群 {count} 项待办", { count: count(m) })}</option>)}
      </select>}
  </div>
}

interface Props {
  sessions: import('../sessions/useWorkSessions.ts').WorkSessions
  sessionId?: string
  onComposingChange?: (composing: boolean, text: string) => void
  onEditModel?: () => void
  onCompact?: () => void
  compacting: boolean
  onUsage: () => void
  onConfigure: () => void
  onMissingKey: () => void
  /** A send that was held back for a missing key may go now. */
  resume?: boolean
  onResumed: () => void
  onEditAccess: () => void
  onProjectMoved: () => void
  onBotSaved: (updated: PublicBotRecord) => void
  modelStatus?: Pick<CeteStatusSnapshot, 'models' | 'defaultSelection'> | null
  needsCredential?: boolean
  inlineStop: boolean
  arrangement: Arrangement
  setArrangement: (value: Arrangement) => void
  selectedName: string
  selectedId: string
  bots: PublicBotRecord[]
  roomMembers: PublicBotRecord[]
  selectedBot: PublicBotRecord
  skills: SkillRecord[]
  selectedSkillIds: string[]
  setSelectedSkillIds: React.Dispatch<React.SetStateAction<string[]>>
  textareaRef: React.RefObject<HTMLTextAreaElement | null>
  selectedIdRef: React.RefObject<string>
  conversation: Pick<Conversation,
    'messages' | 'earlierUsage' | 'compaction' |
    'composerText' | 'setComposerText' | 'pendingAtts' | 'setPendingAtts' | 'quotes' | 'setQuotes' | 'uploading' | 'uploadFiles' | 'sending' | 'handleSend' | 'handleStop' | 'stopping'>
}

export function MessageComposer({
  sessions, inlineStop, arrangement, setArrangement, selectedName, selectedId, bots, roomMembers, selectedBot, skills, selectedSkillIds,
  setSelectedSkillIds, textareaRef, selectedIdRef, conversation, sessionId, onComposingChange, onEditModel, onCompact, compacting, onUsage, onConfigure, onMissingKey, resume, onResumed, onEditAccess, onProjectMoved, onBotSaved, needsCredential, modelStatus,
}: Props) {
  const { sendShortcut, busySendBehavior } = useWorkbenchPreferences()
  const modifier = sendShortcut === 'modifier'
  const interruptDefault = busySendBehavior === 'interrupt'
  const { composerText, setComposerText, pendingAtts, setPendingAtts, quotes, setQuotes, uploading, uploadFiles, sending, handleSend } = conversation
  const [capture, setCapture] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [mentionIdx, setMentionIdx] = useState(0)
  const [popDismissed, setPopDismissed] = useState(false)
  const [failedThumbs, setFailedThumbs] = useState<ReadonlySet<string>>(() => new Set())
  const [previewImg, setPreviewImg] = useState<{ url: string; fileName: string } | null>(null)
  useEffect(() => { setPopDismissed(false) }, [selectedId])
  useEffect(() => { if (!composerText) setPopDismissed(false) }, [composerText])
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const { mode: dispatchMode, limit: reviewReworks = 1 } = arrangement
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

  const pluginCommands = usePluginCommands()
  const slashMatch = !mentionOptions.length ? /(?:^|\s)\/([^\s]*)$/.exec(composerText) : null
  const slashQuery = (slashMatch?.[1] ?? '').toLowerCase()
  const slashOptions: Array<
    | { kind: 'skill'; key: string; skill: SkillRecord }
    | { kind: 'command'; key: string; entry: InstalledPluginCommand }
  > = slashMatch ? [
    ...pluginCommands
      .filter(entry =>
        entry.command.name.toLowerCase().includes(slashQuery)
        || entry.command.description.toLowerCase().includes(slashQuery))
      .map(entry => ({ kind: 'command' as const, key: 'cmd:' + entry.key, entry })),
    ...skills
      .filter(s =>
        !selectedSkillIds.includes(s.id)
        && (s.name.toLowerCase().includes(slashQuery)
          || (s.tags ?? []).some(tag => tag.toLowerCase().includes(slashQuery))))
      .map(skill => ({ kind: 'skill' as const, key: 'skill:' + skill.id, skill })),
  ] : []
  const applySlashOption = (option: (typeof slashOptions)[number]) => {
    if (option.kind === 'skill') {
      setSelectedSkillIds(prev => prev.includes(option.skill.id) ? prev : [...prev, option.skill.id])
      setComposerText(prev => prev.replace(/(?:^|\s)\/([^\s]*)$/, '').trimStart())
    } else {
      setComposerText(prev => prev.replace(/(^|\s)\/([^\s]*)$/, (_, lead: string) => lead + option.entry.command.prompt))
    }
    setMentionIdx(0)
    textareaRef.current?.focus()
  }
  const suggestion = selectedBot.kind === 'room' && dispatchMode === 'chat' && composerText.trimStart().startsWith('@')
    ? suggestReview(composerText, roomMembers) : undefined
  const dispatchOption = DISPATCH_OPTIONS.find(option => option.mode === dispatchMode)
  const arrangements = selectedBot?.kind === 'room' && <div role="group" aria-label={t("本条安排")}>
    <span className="cete_menu_title">{t("仅本条消息 · 发送后恢复群聊默认")}</span>
    {DISPATCH_OPTIONS.map(option => <MenuItem key={option.mode} icon={option.icon} checked={dispatchMode === option.mode} hint={option.hint}
      onClick={() => { setArrangement({ mode: option.mode }); textareaRef.current?.focus() }}>{option.label}</MenuItem>)}
  </div>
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
  const canPlan = selectedBot.kind === 'room' || selectedBot.mode === 'agent'
  const planning = canPlan && sessions.active?.planMode === true
  const setPlanning = (on: boolean) => void sessions.setPlanMode(on).catch(() => {})
  const canTest = dispatchMode === 'review' && worker?.mode === 'agent' && worker.modelConfig.source !== 'custom'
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
  const sendComposer = async (mode = dispatchMode, interrupt = false) => {
    if (needsCredential && (composerText.trim() || pendingAtts.length)) {
      onMissingKey()
      return
    }
    const skillsToSend = selectedSkillIds.length > 0 ? [...selectedSkillIds] : undefined
    if (await handleSend(undefined, skillsToSend, mode, mode === 'review' ? reviewReworks : undefined,
      undefined, undefined, mode === 'chat' && selectedBot.kind === 'room' ? chosenOrder(composerText, roomMembers, arrangement.order) : undefined, interrupt)) {
      setArrangement({ mode: 'chat' })
      if (skillsToSend && selectedIdRef.current === selectedId) setSelectedSkillIds([])
    }
  }

  useEffect(() => {
    if (!resume || needsCredential) return
    onResumed()
    void sendComposer()
  }, [resume, needsCredential])

  const showMention = !popDismissed && mentionOptions.length > 0
  const showSlash = !popDismissed && !showMention && slashOptions.length > 0

  return (
    <>
    {capture && <WindowCapture close={() => setCapture(false)} upload={uploadFiles} />}
    {previewImg && (
      <Dialog className="cete_att_lightbox" label={previewImg.fileName} onClose={() => setPreviewImg(null)}>
        <DialogHead title={previewImg.fileName} onClose={() => setPreviewImg(null)} />
        <div className="cete_att_lightbox_body">
          <img src={previewImg.url} alt={previewImg.fileName} />
        </div>
      </Dialog>
    )}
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
        <div className="cete_mention_pop" role="listbox" aria-label={t("点名成员")}>
          {mentionOptions.map((m, i) => {
            const active = i === mentionIdx % mentionOptions.length
            return (
              <button
                key={m.id}
                type="button"
                role="option"
                aria-selected={active}
                className="cete_mention_opt"
                data-active={active}
                onMouseEnter={() => setMentionIdx(i)}
                onMouseDown={(e) => { e.preventDefault(); applyMention(m.name) }}
              >
                {avatarFor(m, 20)}
                <span>{displayRosterName(m)}</span>
                <span className="cete_mention_desc">{displayBotDescription(m)}</span>
              </button>
            )
          })}
        </div>
      ) : showSlash ? (
        <div className="cete_mention_pop" role="listbox" aria-label={t("快捷技能")}>
          {slashOptions.map((opt, i) => {
            const active = i === mentionIdx % slashOptions.length
            return (
              <button
                key={opt.key}
                type="button"
                role="option"
                aria-selected={active}
                className="cete_mention_opt"
                data-active={active}
                onMouseEnter={() => setMentionIdx(i)}
                onMouseDown={(e) => { e.preventDefault(); applySlashOption(opt) }}
              >
                <Icon name={opt.kind === 'command' ? 'terminal' : 'sparkle'} size={14} />
                <span>/{opt.kind === 'command' ? opt.entry.command.name : opt.skill.name}</span>
                <span className="cete_mention_desc">{opt.kind === 'command' ? opt.entry.command.description : opt.skill.description}</span>
              </button>
            )
          })}
        </div>
      ) : null}

      {quotes.length > 0 && (
        <div className="cete_quote_row" role="group" aria-label={t("引用的内容")}>
          {quotes.map(quote => {
            const preview = displayQuotePreview(quote.preview)
            return (
            <span key={quote.messageId + quote.preview} className="cete_reply_bar" title={`${quote.senderName}: ${preview}`}>
              <span className="cete_reply_bar_icon" aria-hidden="true"><Icon name="quote" size={14} /></span>
              <span className="cete_reply_bar_who">{quote.senderName}</span>
              <span className="cete_reply_bar_text">{preview}</span>
              <button
                type="button"
                className="cete_reply_bar_close"
                title={t("取消引用")}
                aria-label={t("取消引用") + ' · ' + quote.senderName + ' · ' + preview.slice(0, 40)}
                onClick={() => {
                  setQuotes(previous => previous.filter(item => item !== quote))
                  textareaRef.current?.focus()
                }}
              >
                <Icon name="close" size={12} />
              </button>
            </span>
            )
          })}
        </div>
      )}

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
          {pendingAtts.map((att, index) => {
            const showThumb = att.isImage && att.url && !failedThumbs.has(att.id)
            if (showThumb) {
              return (
                <div key={att.id} className="cete_att_thumb" title={att.fileName}>
                  <button
                    type="button"
                    className="cete_att_thumb_open"
                    aria-label={t("预览图片") + ' · ' + att.fileName}
                    onClick={() => setPreviewImg({ url: att.url, fileName: att.fileName })}
                  >
                    <img
                      src={att.url}
                      alt={att.fileName}
                      onError={() => setFailedThumbs(prev => new Set(prev).add(att.id))}
                    />
                    <span className="cete_att_thumb_idx" aria-hidden="true">{index + 1}</span>
                  </button>
                  <button
                    type="button"
                    className="cete_att_thumb_remove"
                    aria-label={t("移除附件") + ' · ' + att.fileName}
                    onClick={() => setPendingAtts(prev => prev.filter(x => x.id !== att.id))}
                  >
                    <Icon name="close" size={11} />
                  </button>
                </div>
              )
            }
            return (
              <span key={att.id} className="cete_att_chip">
                <FileIcon path={att.fileName} />
                <span>{att.fileName}</span>
                <button type="button" className="cete_icon_btn cete_icon_btn_xs" onClick={() => setPendingAtts(prev => prev.filter(x => x.id !== att.id))}>
                  <Icon name="close" size={11} />
                </button>
              </span>
            )
          })}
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
        <ReplyOrderLine text={composerText} members={roomMembers} roomMode={selectedBot.roomMode ?? DEFAULT_ROOM_MODE}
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
            <p>{t("需要跑测试时，选能执行命令的成员来动手。每个交付文件写一行相对路径。")}</p>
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
        onChange={e => { setComposerText(e.target.value); setMentionIdx(0); setPopDismissed(false) }}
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
            if (e.key === 'Escape') { e.preventDefault(); setPopDismissed(true); return }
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
            if (e.key === 'Escape') { e.preventDefault(); setPopDismissed(true); return }
            if (e.key === 'ArrowDown') { e.preventDefault(); setMentionIdx(i => i + 1); return }
            if (e.key === 'ArrowUp') { e.preventDefault(); setMentionIdx(i => (i - 1 + slashOptions.length) % slashOptions.length); return }
            if (e.key === 'Enter' || e.key === 'Tab') {
              e.preventDefault()
              const pick = slashOptions[mentionIdx % slashOptions.length]
              if (pick) applySlashOption(pick)
              return
            }
          }
          if (e.key === 'Escape' && !showMention && !showSlash && quotes.length && !composerText) {
            e.preventDefault()
            setQuotes(previous => previous.slice(0, -1))
            return
          }
          if (e.key === 'Enter') {
            const isSend = !e.shiftKey && !e.altKey && (!modifier || e.ctrlKey || e.metaKey)
            const isAltToggle = !e.shiftKey && sending && !parallel && e.altKey && !e.ctrlKey && !e.metaKey
            if (isAltToggle) {
              e.preventDefault()
              void sendComposer(dispatchMode, !interruptDefault)
              return
            }
            if (isSend) {
              e.preventDefault()
              void sendComposer(dispatchMode, sending && !parallel ? interruptDefault : false)
              return
            }
            if (!e.ctrlKey && !e.metaKey && !e.altKey) {
              const target = e.currentTarget
              const edit = continueMarkdownList(composerText, target.selectionStart, target.selectionEnd)
              if (edit) {
                e.preventDefault()
                setComposerText(edit.text)
                requestAnimationFrame(() => {
                  textareaRef.current?.setSelectionRange(edit.cursor, edit.cursor)
                })
              }
            }
          }
        }}
        placeholder={dispatchMode === 'review' ? t("@执行人 @验收人 写明任务和验收要求…") : sending
          ? selectedBot.kind === 'room' ? t("开头 @ 成员可并行派发，普通消息将排队…")
            : interruptDefault ? t("输入消息，发送时将打断当前回复…") : t("输入下一条消息，本轮结束后发送…")
          : selectedBot.kind === 'room' && (selectedBot.roomMode ?? DEFAULT_ROOM_MODE) === 'relay' && dispatchMode === 'chat'
          ? t("直接说目标，自动选人。也可 @ 指定成员…")
          : selectedName.length > 14
          ? t("发送消息…")
          : selectedBot.kind === 'room'
          ? t("给「{name}」发消息…", { name: selectedName })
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
          <MenuButton label={t("消息工具")} className="cete_icon_btn cete_tools_toggle" side="above" align="start"
            face={uploading ? <span className="cete_spinner" /> : <Icon name="plus" size={17} />}>{() => <>
            <div role="group">
              <MenuItem icon="image" disabled={uploading} onClick={() => setCapture(true)}>{t("窗口截图")}</MenuItem>
              <MenuItem icon="paperclip" disabled={uploading} onClick={() => fileInputRef.current?.click()}>{t("添加附件")}</MenuItem>
              {selectedBot.kind === 'room' && <MenuItem icon="users" onClick={() => insertShortcut('@')}>{t("点名成员 @")}</MenuItem>}
              {skills.length > 0 && <MenuItem icon="book" onClick={() => insertShortcut('/')}>{t("调用技能 /")}</MenuItem>}
              {canPlan && <MenuItem icon="plan" checked={planning} hint={t("先查资料、列计划，不改文件也不运行命令")}
                onClick={() => setPlanning(!planning)}>{t("计划模式")}</MenuItem>}
            </div>
            {arrangements}
          </>}</MenuButton>
          {selectedBot.kind === 'room' && (
            <button type="button" className="cete_shortcut cete_quick_tool" title={t("点名")} aria-label={t("点名")} onClick={() => insertShortcut('@')}>
              <Icon name="atSign" size={15} />
            </button>
          )}
          {skills.length > 0 && (
            <button type="button" className="cete_shortcut cete_quick_tool" title={t("调用技能")} aria-label={t("调用技能")} onClick={() => insertShortcut('/')}>
              <Icon name="book" size={16} />
            </button>
          )}
          {selectedBot.kind === 'room' && !dispatchOption && <MenuButton label={t("本条安排")} text={t("本条安排")} className="cete_shortcut"
            side="above" align="start" face={<><Icon name="layers" size={14} />{t("本条安排")}<Icon name="chevronDown" size={12} /></>}>
            {() => arrangements}
          </MenuButton>}
          <ProjectPicker bot={selectedBot} bots={bots} sessions={sessions} edit={onEditAccess} onMoved={onProjectMoved} />
          {planning && (
            <button type="button" className="cete_dispatch_tag" title={t("退出计划模式")} onClick={() => setPlanning(false)}>
              <Icon name="plan" size={13} />{t("计划模式")}<Icon name="close" size={12} />
            </button>
          )}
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
        </div>
        {selectedBot.kind === 'bot' && onEditModel && <AgentModelPicker bot={selectedBot} session={sessions.active} setSessionEffort={sessions.setEffort} setSessionFast={sessions.setFast}
          status={modelStatus} onSaved={onBotSaved} onMore={onEditModel}
          onProviders={onConfigure} />}
        <div className="cete_composer_right">
          {sending && direct && dispatchMode === 'chat' && !selectedSkillIds.length && (
            <button type="button" className="cete_btn" disabled={uploading}
              title={t("让点名成员在后台处理，不打断当前回复")}
              onClick={() => void sendComposer('parallel')}>
              {t("并行派发")}
            </button>
          )}
          {sending && !parallel && (composerText.trim() || pendingAtts.length > 0) && (
            <button type="button" className="cete_btn" disabled={uploading}
              title={interruptDefault ? t("加入发送队列，本轮结束后发送（Alt+Enter）") : t("打断当前回复并立即发送（Alt+Enter）")}
              onClick={() => void sendComposer(dispatchMode, !interruptDefault)}>
              {interruptDefault ? t("排队发送") : t("打断发送")}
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
            onClick={() => void sendComposer(dispatchMode, sending && !parallel ? interruptDefault : false)}
            title={parallel ? t("并行派发") : sending ? (interruptDefault ? t("打断当前回复并立即发送") : t("加入发送队列")) : t("发送")}
          >
            {parallel ? t("并行派发") : sending ? (interruptDefault ? t("打断发送") : t("排队发送")) : <Icon name="arrowUp" size={17} strokeWidth={2.2} />}
          </button>}
        </div>
      </div>
    </div>
    <SessionTelemetry messages={conversation.messages} earlierUsage={conversation.earlierUsage}
      compaction={conversation.compaction} composerText={composerText} onCompact={onCompact} compacting={compacting} onUsage={onUsage} />
    </>
  )
}
