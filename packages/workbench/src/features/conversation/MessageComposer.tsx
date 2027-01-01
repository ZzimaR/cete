import { SessionPermissions } from '../sessions/SessionPermissions.tsx'
import { folderLabel, folderReference, sessionWorkspace } from '@cete/contracts/sessions/workspace.ts'
import { extractExplicitRoomMentions, isDirectAssignment, suggestReview } from '@cete/contracts/mentions.ts'
import { MemberChip } from '../../components/markdown/markdown.tsx'
import { ceteApi } from '../../api/index.ts'
import { displayBotDescription, displayQuotePreview, displayRosterName, localize, t } from '../../i18n/index.ts'
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { WindowCapture } from './WindowCapture.tsx'
import { LaunchCrew } from './LaunchCrew.tsx'
import { ProjectPicker } from '../workspace/ProjectPicker.tsx'
import { AgentModelPicker } from '../models/AgentModelPicker.tsx'
import type { CeteStatusSnapshot, DispatchMode, PublicBotRecord, SkillRecord } from '@cete/contracts/types.ts'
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
import { continueList, DraftEditor, formatShortcut } from './DraftEditor.tsx'
import { onMac } from '../../components/ui/shortcuts.ts'

const DISPATCH_OPTIONS = localize([
  { mode: 'parallel', icon: 'layers', label: 'Parallel', hint: '@ several members to start at once' },
  { mode: 'sequence', icon: 'arrowRight', label: 'Sequence', hint: '@ members in order, and hand off after each success' },
  { mode: 'review', icon: 'check', label: 'Review delivery', hint: 'Mention the assignee first, then the reviewer' },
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
      <Icon name="check" size={13} />{t("Add reviewer")}
    </button>
    {members.length === 1 ? <MemberChip id={partner.id} name={partner.name} /> :
      <select className="cete_input cete_review_partner" aria-label={t("Select reviewer")} value={partner.id}
        onChange={e => setChosen(e.target.value)}>
        {members.map(m => <option key={m.id} value={m.id}>{displayRosterName(m)}{load && ' · ' + t("Open in this room ({count})", { count: count(m) })}</option>)}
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
  const [editingDraft, setEditingDraft] = useState(false)
  const [crew, setCrew] = useState(false)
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

  const workspace = sessionWorkspace(selectedBot, sessions.active)
  const folders = [workspace.cwd, ...workspace.extraCwds].filter(Boolean)
  const mentionPattern = /(^|[\s\p{Script=Han}，。])@([^\s@`]*$)/u
  const query = mentionPattern.exec(composerText)?.[2]?.toLowerCase()
  const mentionOptions = query === undefined ? [] : [
    ...(selectedBot.kind === 'room' ? roomMembers : [])
      .filter(member => [member.name, displayRosterName(member)].some(name => name.toLowerCase().startsWith(query)))
      .map(member => ({ member, key: member.id, token: '@' + member.name, label: displayRosterName(member), hint: displayBotDescription(member) })),
    ...folders.map(path => ({
      member: undefined, key: path, token: folderReference(path, folders), label: folderLabel(path, folders),
      hint: path === workspace.cwd ? t("Primary") + ' · ' + path : path,
    })).filter(item => item.label.toLowerCase().includes(query)),
  ]
  const applyMention = (token: string) => {
    setComposerText(prev => prev.replace(mentionPattern, (_, prefix) => prefix + token + ' '))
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
  const arrangements = selectedBot?.kind === 'room' && <div role="group" aria-label={t("This message")}>
    <span className="cete_menu_title">{t("This message only")}</span>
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
  const sendComposer = async (mode = dispatchMode, interrupt = false, text = composerText) => {
    if (needsCredential && (text.trim() || pendingAtts.length)) {
      onMissingKey()
      return
    }
    const skillsToSend = selectedSkillIds.length > 0 ? [...selectedSkillIds] : undefined
    if (await handleSend(text, skillsToSend, mode, mode === 'review' ? reviewReworks : undefined,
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
    {editingDraft && <DraftEditor text={composerText} update={setComposerText} composer={textareaRef} onClose={() => setEditingDraft(false)} />}
    {crew && <LaunchCrew members={roomMembers} draft={composerText} initialMode={dispatchMode === 'sequence' ? 'sequence' : 'parallel'}
      queued={sending} onClose={() => setCrew(false)} onApply={(mode, text, send, before) => {
        setCrew(false)
        setComposerText(text)
        setArrangement({ mode, original: { before, after: text } })
        if (send) void sendComposer(mode, false, text)
        else requestAnimationFrame(() => textareaRef.current?.focus())
      }} />}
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
        <div className="cete_mention_pop" role="listbox" aria-label={t("Mention")}>
          {mentionOptions.map((m, i) => {
            const active = i === mentionIdx % mentionOptions.length
            return (
              <button
                key={m.key}
                type="button"
                role="option"
                aria-selected={active}
                className="cete_mention_opt"
                data-active={active}
                onMouseEnter={() => setMentionIdx(i)}
                onMouseDown={(e) => { e.preventDefault(); applyMention(m.token) }}
              >
                {m.member ? avatarFor(m.member, 20) : <Icon name="folder" size={16} />}
                <span>{m.label}</span>
                <span className="cete_mention_desc" title={m.hint}>{m.hint}</span>
              </button>
            )
          })}
        </div>
      ) : showSlash ? (
        <div className="cete_mention_pop" role="listbox" aria-label={t("Quick skills")}>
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
        <div className="cete_quote_row" role="group" aria-label={t("Quoted passages")}>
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
                title={t("Clear quote")}
                aria-label={t("Clear quote") + ' · ' + quote.senderName + ' · ' + preview.slice(0, 40)}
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
                    aria-label={t("Preview image") + ' · ' + att.fileName}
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
                    aria-label={t("Remove attachment") + ' · ' + att.fileName}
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
        }}>{t("Use delivery review")}</button>
        <MemberChip id={suggestion.reviewer.id} name={suggestion.reviewer.name} />
        <span>{t("Read-only review")} · {t("Retries ≤ {count}", { count: suggestion.limit })}</span>
      </div>}
      {dispatchMode === 'chat' && selectedBot.kind === 'room' && (
        <ReplyOrderLine text={composerText} members={roomMembers}
          chosen={arrangement.order} onChoose={order => setArrangement({ ...arrangement, order })} />
      )}
      {dispatchMode === 'review' && (
        <div className="cete_review_roles" aria-live="polite">
          {direct && mentions.length === 2 ? <>
            <div className="cete_review_pair">
              <span>{t("Worker")} <MemberChip id={mentions[0]!.id} name={mentions[0]!.name} /></span>
              <Icon name="arrowRight" size={14} />
              <span title={t("The reviewer can inspect results but cannot change files or run commands.")}>{t("Review")} <MemberChip id={mentions[1]!.id} name={mentions[1]!.name} /></span>
            </div>
            <button type="button" className="cete_check_action" aria-label={t("Add review item")}
              onClick={() => addCheck(t("Review item: "))}><Icon name="plus" size={14} />{t("Criterion")}</button>
            {canTest && !hasTest &&
              <button type="button" className="cete_check_action" aria-label={t("Add test command")}
                onClick={() => addCheck(t("Check command: "))} title={t("The assignee runs the command. The reviewer has read-only access.")}>
                <Icon name="terminal" size={14} />{t("Test command")}
              </button>}
            {canTest && (hasTest || hasProject) && !hasFile &&
              <button type="button" className="cete_check_action" aria-label={t("Add a deliverable file")}
                onClick={() => addCheck(t("Deliverable file: "))} title={t("Add the relative path to check for changes after testing.")}>
                <Icon name="file" size={14} />{t("Deliverables")}
              </button>}
            {hasFile && hasTest && !hasProject &&
              <button type="button" className="cete_check_action" aria-label={t("Add a regression check")}
                onClick={() => addCheck(t("Project check: "))} title={t("Run the project's existing tests too, to check other features.")}>
                <Icon name="plus" size={14} />{t("Regression check")}
              </button>}
          </> : !first || !second ? t("Invite one more member to review each other’s work.")
            : direct && mentions.length === 1 ? <>
              <MemberChip id={mentions[0]!.id} name={mentions[0]!.name} />
              {t("will do the work. Mention another member to review it.")}
            </> : <>
              {composerText.trim() ? t("Mention the assignee first, then the reviewer") : t("One member does the work, another reviews it.")}
              {!composerText.trim() && <button type="button" className="cete_text_action" onClick={() => {
                setComposerText('@' + first.name + ' @' + second.name + ' ' + t("Write a weekly update with progress, risks and plans for next week.") + '\n' +
                  t("Review item: Cite the data source for each update") + '\n' + t("Review item: Name the owner and date for next week's plans"))
                textareaRef.current?.focus()
              }}>{t("composer::Try an example")}</button>}
            </>}
          <details className="cete_check_help">
            <summary>{t("How reviews work")}</summary>
            <p>{t("The reviewer can inspect results but cannot change files or run commands.")}</p>
            <p>{t("For tests, choose a worker who can run commands. List one relative deliverable path per line.")}</p>
            <p>{t("Revisions are checked again. An interrupted review can keep the draft. New instructions go back to the worker.")}</p>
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
          if (formatShortcut(e, setComposerText, () => setEditingDraft(true))) return
          if (showMention) {
            if (e.key === 'Escape') { e.preventDefault(); setPopDismissed(true); return }
            if (e.key === 'ArrowDown') { e.preventDefault(); setMentionIdx(i => i + 1); return }
            if (e.key === 'ArrowUp') { e.preventDefault(); setMentionIdx(i => (i - 1 + mentionOptions.length) % mentionOptions.length); return }
            if (e.key === 'Enter' || e.key === 'Tab') {
              e.preventDefault()
              const pick = mentionOptions[mentionIdx % mentionOptions.length]
              if (pick) applyMention(pick.token)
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
            continueList(e, setComposerText)
          }
        }}
        placeholder={dispatchMode === 'review' ? t("@Worker @Reviewer Describe the task and acceptance criteria…") : sending
          ? selectedBot.kind === 'room' ? t("Start with @ to assign in parallel, or queue a message…")
            : interruptDefault ? t("Type a message to interrupt the current reply…") : t("Queue a message for after this run…")
          : selectedBot.kind === 'room' && dispatchMode === 'chat'
          ? t("Describe your goal or @ a member…")
          : selectedName.length > 14
          ? t("Send a message…")
          : selectedBot.kind === 'room'
          ? t("room::Message {name}…", { name: selectedName })
          : t("Message {name}…", { name: selectedName })}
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
          <MenuButton label={t("Message tools")} className="cete_icon_btn cete_tools_toggle" side="above" align="start"
            face={uploading ? <span className="cete_spinner" /> : <Icon name="plus" size={17} />}>{() => <>
            <div role="group">
              <MenuItem icon="image" disabled={uploading} onClick={() => setCapture(true)}>{t("Window screenshot")}</MenuItem>
              <MenuItem icon="paperclip" disabled={uploading} onClick={() => fileInputRef.current?.click()}>{t("Add attachment")}</MenuItem>
              <MenuItem icon="edit" onClick={() => setEditingDraft(true)}>
                <span>{t("Format and preview")}</span><small>{onMac() ? '⇧⌘P' : 'Ctrl+Shift+P'}</small>
              </MenuItem>
              {selectedBot.kind === 'room' && <MenuItem icon="users" onClick={() => insertShortcut('@')}>{t("Mention a member @")}</MenuItem>}
              {skills.length > 0 && <MenuItem icon="book" onClick={() => insertShortcut('/')}>{t("Use a skill /")}</MenuItem>}
              {canPlan && <MenuItem icon="plan" checked={planning} hint={t("Research and plan first, without changing files or running commands")}
                onClick={() => setPlanning(!planning)}>{t("Plan mode")}</MenuItem>}
            </div>
            {arrangements}
          </>}</MenuButton>
          {(selectedBot.kind === 'room' || folders.length > 0) && (
            <button type="button" className="cete_shortcut cete_quick_tool" title={t("Mention")} aria-label={t("Mention")} onClick={() => insertShortcut('@')}>
              <Icon name="atSign" size={15} />
            </button>
          )}
          {skills.length > 0 && (
            <button type="button" className="cete_shortcut cete_quick_tool" title={t("composer::Skills")} aria-label={t("composer::Skills")} onClick={() => insertShortcut('/')}>
              <Icon name="book" size={16} />
            </button>
          )}
          <ProjectPicker key={sessions.key} bot={selectedBot} bots={bots} sessions={sessions} edit={onEditAccess} onMoved={onProjectMoved} />
          <SessionPermissions key={'permissions-' + sessions.key} bot={selectedBot} bots={bots} sessions={sessions} edit={onEditAccess} />
          {planning && (
            <button type="button" className="cete_dispatch_tag" title={t("Leave plan mode")} onClick={() => setPlanning(false)}>
              <Icon name="plan" size={13} />{t("Plan mode")}<Icon name="close" size={12} />
            </button>
          )}
          {selectedBot.kind === 'room' && dispatchOption ? (
            <button type="button" className="cete_dispatch_tag" title={t("Cancel this arrangement")} onClick={() => {
              const original = arrangement.original
              if (original && composerText === original.after) setComposerText(original.before)
              setArrangement({ mode: 'chat' })
            }}>
              <Icon name={dispatchOption.icon} size={13} />{dispatchOption.label}<Icon name="close" size={12} />
            </button>
          ) : null}
          {dispatchMode === 'review' && (
            <button type="button" className="cete_dispatch_tag" title={t("Cycle through automatic retry limits (0–3)")}
              onClick={() => setArrangement({ ...arrangement, limit: (reviewReworks + 1) % 4 })}>
              {reviewReworks ? t("Retries ≤ {count}", { count: reviewReworks }) : t("No retries")}
            </button>
          )}
        </div>
        {selectedBot.kind === 'bot' && onEditModel && <AgentModelPicker bot={selectedBot} session={sessions.active} setSessionEffort={sessions.setEffort} setSessionFast={sessions.setFast}
          status={modelStatus} onSaved={onBotSaved} onMore={onEditModel}
          onProviders={onConfigure} />}
        <div className="cete_composer_right">
          {selectedBot.kind === 'room' && roomMembers.length >= 2 && dispatchMode !== 'review' && (
            <button type="button" className="cete_btn cete_btn_subtle cete_crew_open" aria-haspopup="dialog" disabled={uploading}
              title={t("Launch crew")} aria-label={t("Launch crew")} onClick={() => setCrew(true)}>
              <Icon name="users" size={15} /><span>{t("Launch crew")}</span>
            </button>
          )}
          {sending && direct && dispatchMode === 'chat' && !selectedSkillIds.length && (
            <button type="button" className="cete_btn" disabled={uploading}
              title={t("Assign to mentioned members in the background without interrupting the current reply")}
              onClick={() => void sendComposer('parallel')}>
              {t("Run in parallel")}
            </button>
          )}
          {sending && !parallel && (composerText.trim() || pendingAtts.length > 0) && (
            <button type="button" className="cete_btn" disabled={uploading}
              title={interruptDefault ? t("Add to queue after this turn (Alt+Enter)") : t("Interrupt current reply and send now (Alt+Enter)")}
              onClick={() => void sendComposer(dispatchMode, !interruptDefault)}>
              {interruptDefault ? t("Queue message") : t("Send now")}
            </button>
          )}
          {inlineStop && (
            <button type="button" className="cete_send cete_stop_run" title={t("Stop")}
              aria-label={conversation.stopping ? t("Stopping…") : t("Stop run")}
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
            title={parallel ? t("Run in parallel") : sending ? (interruptDefault ? t("Interrupt current reply and send now") : t("Add to queue")) : t("Send")}
          >
            {parallel ? t("Run in parallel") : sending ? (interruptDefault ? t("Send now") : t("Queue message")) : <Icon name="arrowUp" size={17} strokeWidth={2.2} />}
          </button>}
        </div>
      </div>
    </div>
    <SessionTelemetry messages={conversation.messages} earlierUsage={conversation.earlierUsage}
      compaction={conversation.compaction} composerText={composerText} onCompact={onCompact} compacting={compacting} onUsage={onUsage} />
    </>
  )
}
