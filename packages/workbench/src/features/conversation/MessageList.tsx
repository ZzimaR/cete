import { branchableMessageIds } from '@cete/contracts/sessions/branch.ts'
import { Notice } from '../../components/ui/Notice.tsx'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.tsx'
import { MemberProfile } from '../agents/MemberProfile.tsx'
import { ReviewReceipt } from '../tasks/ReviewReceipt.tsx'
import { displayBotName, displayRosterName, displayTaskMessage, t } from '../../i18n/index.ts'
import { lastBlockedOperation, permissionAdvice } from '@cete/contracts/permissionIssues.ts'
import type { StreamingDraft, Conversation } from './useRunStream.ts'
import { MemorySuggestionList } from '../memory/MemorySuggestion.tsx'
import React, { useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ToolStep, MemoryRecord, MessageQuote, MessageRecord, PublicBotRecord, SkillRecord } from '@cete/contracts/types.ts'
import { addQuote, buildQuotePreview, MAX_QUOTES, quotesOf } from '@cete/contracts/quote.ts'
import { inConversationOrder } from '@cete/contracts/sessions/reply-group.ts'
import { isReplyStage } from '@cete/contracts/sessions/reply-stages.ts'
import { ceteApi } from '../../api/index.ts'
import { BotAvatar, type AvatarState } from '../../components/avatars/avatars.tsx'
import { ContextTraceBar, formatDuration, MessageActions } from './chatParts.tsx'
import { ReplyProcess } from './ReplyProcess.tsx'
import { ReplySequence } from './ReplySequence.tsx'
import { TodoList } from './TodoList.tsx'
import { PlanCard } from './PlanCard.tsx'
import { SelectionQuote } from './SelectionQuote.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { planList } from '@cete/contracts/plans.ts'
import { ManageUsage } from '../models/ProviderUsage.tsx'
import { failureCause, failureText } from '../attention/failure.ts'
import { ReplyEnding } from '../attention/ReplyEnding.tsx'
import { ChangeCard } from '../workspace/FileChanges.tsx'
import { OpenSandboxApp } from '../workspace/useInspector.ts'
import { useMcpAppTools } from '../plugins/pluginContributions.ts'
import { SandboxAppFrame } from '../plugins/SandboxAppFrame.tsx'
import { BotInlineChip, SafeMarkdown, type WorkspaceLinks } from '../../components/markdown/markdown.tsx'
import { formatTime } from '../../components/ui/time.ts'
import type { EditorMode } from '../agents/BotEditorModal.tsx'
import { UserMessage, type MessageEdit } from './UserMessage.tsx'
import { groupSuggestions } from './groupSuggestions.ts'
import { deliveryOf, groupDeliveries, revealContribution } from './deliveries.ts'
import { ContributionGroup, DeliveryDocument } from './ConversationDelivery.tsx'

interface Props {
  onTrackCrew: (ids: string[]) => void
  onOpenReport: (taskId: string, title: string) => void
  onBranch: (id: string) => void
  archived: boolean
  clean: boolean
  planning: boolean
  /** Accepts the plan in the last reply. */
  onStartPlan: () => void
  expandedReplies: boolean
  compactionExpanded: boolean
  workspace?: WorkspaceLinks
  waitingCalls: ReadonlySet<string>
  waitingHere: (botId?: string) => boolean
  /** Opens the provider settings where this app owns them. */
  onConfigure?: () => void
  setProjectDrawerOpen: (open: boolean) => void
  setCompactionExpanded: React.Dispatch<React.SetStateAction<boolean>>
  selectedId: string
  bots: PublicBotRecord[]
  selectedBot: PublicBotRecord
  skills: SkillRecord[]
  botById: ReadonlyMap<string, PublicBotRecord>
  selectItem: (id: string) => void
  setEditorMode: (value: EditorMode) => void
  onMention: (name: string) => void
  onResolved: () => void
  /** Finds a message that may not be loaded yet. */
  onOpenMessage: (id: string, at?: number) => void
  refreshAll: (id?: string) => Promise<void>
  teammateLink: (name: string, id?: string) => React.ReactNode
  savedSources?: string[]
  indexedSource?: string
  pendingSuggestions: MemoryRecord[]
  setSaveSkillTarget: (value: { messageId?: string; text: string }) => void
  setSaveMemoryTarget: (value: { messageId?: string; text: string }) => void
  setLightboxUrl: (url: string) => void
  openMemory: () => void
  openSkills: () => void
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>
  conversation: Pick<Conversation,
    'sessionId' | 'messages' | 'compaction' | 'historyError' | 'hasEarlier' | 'loadingEarlier' | 'loadMessages' | 'resetHistory' | 'sending' | 'run' | 'drafts' | 'setBannerError' | 'quotes' | 'setQuotes' | 'handleSend' | 'handleResumeFromMessage'>
}

export function MessageList({
  onTrackCrew, onOpenReport,
  onBranch, archived, clean, planning, onStartPlan, expandedReplies, compactionExpanded, setProjectDrawerOpen, setCompactionExpanded, selectedId,
  bots, selectedBot, skills, botById, selectItem, setEditorMode, onResolved, refreshAll,
  teammateLink, savedSources, indexedSource, pendingSuggestions, setSaveSkillTarget, setSaveMemoryTarget, setLightboxUrl,
  openMemory, openSkills, textareaRef, conversation, onMention, workspace, waitingCalls, waitingHere, onConfigure, onOpenMessage,
}: Props) {
  const { messages, compaction, historyError, hasEarlier, loadingEarlier, loadMessages, resetHistory, sending, run, drafts, setBannerError, quotes, setQuotes, handleSend, handleResumeFromMessage } = conversation
  const eligible = branchableMessageIds(messages)
  const branchAction = (id: string) => !archived && eligible.has(id) ? () => onBranch(id) : undefined
  const mcpApps = useMcpAppTools()
  const openSandboxApp = useContext(OpenSandboxApp)
  const [profileId, setProfileId] = useState('')
  const profile = botById.get(profileId)
  const [editingMsg, setEditingMsg] = useState<MessageEdit | null>(null)
  const [confirmCascade, setConfirmCascade] = useState<{ title: string; message: string; confirmLabel: string; run: () => Promise<void> } | null>(null)
  useEffect(() => { setProfileId(''); setConfirmCascade(null) }, [selectedId])
  // Steps opened while a reply was being written stay open once it is done.
  const watched = useRef(new Map<string, { startedAt: number; known: Set<string>; stages: Set<number> }>())
  const keptOpen = useRef(new Map<string, Set<number>>())
  const watchedStages = (msg: MessageRecord) => {
    const speaker = msg.senderId ?? selectedId
    const view = watched.current.get(speaker)
    if (view && !view.known.has(msg.id)) {
      watched.current.delete(speaker)
      keptOpen.current.set(msg.id, view.stages)
    }
    return keptOpen.current.get(msg.id)
  }
  const watchStage = (draft: StreamingDraft, index: number, open: boolean) => {
    const known = watched.current.get(draft.botId)
    const view = known?.startedAt === draft.startedAt ? known
      : { startedAt: draft.startedAt, known: new Set(messages.map(m => m.id)), stages: new Set<number>() }
    if (open) view.stages.add(index)
    else view.stages.delete(index)
    if (view.stages.size) watched.current.set(draft.botId, view)
    else watched.current.delete(draft.botId)
  }

  const lastMessage = messages.at(-1)?.id
  // Only the newest plan can be accepted, and only until the user says something else.
  const openPlan = archived || sending ? undefined
    : messages.slice(messages.findLastIndex(m => m.role === 'user') + 1).findLast(m => m.plan)?.id

  const quoteMessage = (quote: MessageQuote) => {
    if (archived) return
    if (quotes.length >= MAX_QUOTES) setBannerError(t("A message can quote up to {count} passages.", { count: MAX_QUOTES }))
    setQuotes(previous => addQuote(previous, quote))
    requestAnimationFrame(() => textareaRef?.current?.focus())
  }

  const jumpToMessage = (messageId: string) => {
    const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(messageId)
      : messageId.replace(/"/g, '\\"')
    const el = document.querySelector<HTMLElement>(`[data-cete-message="${escaped}"]`)
    if (!el) return
    revealContribution(el)
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    el.classList.remove('cete_turn_flash')
    void el.offsetWidth
    el.classList.add('cete_turn_flash')
    window.setTimeout(() => el.classList.remove('cete_turn_flash'), 1400)
  }

  const handleDeleteMessage = async (messageId: string) => {
    if (!selectedBot || sending) return
    try {
      await ceteApi.deleteMessage(selectedBot.id, messageId, false, conversation.sessionId)
      resetHistory()
      await loadMessages(selectedBot.id)
      await refreshAll(selectedBot.id)
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : String(err))
    }
  }

  const runRegenerateMessage = async (botMsg: MessageRecord) => {
    if (!selectedBot || sending) return
    // In a team room, retrying an aborted/failed reply resumes from that speaker without wiping earlier teammates
    if (selectedBot.kind === 'room' && (botMsg.status === 'aborted' || botMsg.status === 'error')) {
      await handleResumeFromMessage(botMsg.id)
      return
    }
    const idx = messages.findIndex(m => m.id === botMsg.id)
    if (idx < 0) return
    // Find the preceding user message to replay
    let userIdx = -1
    for (let i = idx - 1; i >= 0; i -= 1) {
      if (messages[i]!.role === 'user') {
        userIdx = i
        break
      }
    }
    if (userIdx < 0) return
    const userMsg = messages[userIdx]!
    const origAttachmentIds = userMsg.attachments?.map(a => a.id) ?? []
    if (!userMsg.text.trim() && origAttachmentIds.length === 0) return
    try {
      await ceteApi.deleteMessage(selectedBot.id, userMsg.id, true, conversation.sessionId)
      resetHistory()
      await loadMessages(selectedBot.id)
      await handleSend(userMsg.text, userMsg.explicitSkillIds, 'chat', undefined, origAttachmentIds, quotesOf(userMsg))
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleRegenerateMessage = async (botMsg: MessageRecord) => {
    if (!selectedBot || sending) return
    if (selectedBot.kind === 'room' && (botMsg.status === 'aborted' || botMsg.status === 'error')) {
      await handleResumeFromMessage(botMsg.id)
      return
    }
    const idx = messages.findIndex(m => m.id === botMsg.id)
    const later = idx >= 0 ? messages.length - 1 - idx : 0
    if (later > 0) {
      setConfirmCascade({
        title: t("Regenerate reply?"),
        message: t("This removes {count} subsequent messages and regenerates.", { count: later }),
        confirmLabel: t("Regenerate"),
        run: () => runRegenerateMessage(botMsg),
      })
      return
    }
    await runRegenerateMessage(botMsg)
  }

  const runEditResend = async (edit: MessageEdit) => {
    if (!selectedBot || sending) return
    const nextText = edit.text.trim()
    if (!nextText) return
    const targetId = edit.id
    const origMsg = messages.find(m => m.id === targetId)
    const origAttachmentIds = origMsg?.attachments?.map(a => a.id) ?? []
    const nextSkills = edit.explicitSkillIds && edit.explicitSkillIds.length > 0
      ? edit.explicitSkillIds
      : undefined
    setEditingMsg(null)
    try {
      await ceteApi.deleteMessage(selectedBot.id, targetId, true, conversation.sessionId)
      resetHistory()
      await loadMessages(selectedBot.id)
      await handleSend(nextText, nextSkills, 'chat', undefined, origAttachmentIds, origMsg ? quotesOf(origMsg) : [])
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleEditResend = async () => {
    if (!selectedBot || !editingMsg || sending) return
    const idx = messages.findIndex(m => m.id === editingMsg.id)
    const later = idx >= 0 ? messages.length - 1 - idx : 0
    if (later > 1) {
      const snapshot = editingMsg
      setConfirmCascade({
        title: t("Edit and resend message?"),
        message: t("This removes {count} subsequent messages and resends.", { count: later }),
        confirmLabel: t("Save and resend"),
        run: () => runEditResend(snapshot),
      })
      return
    }
    await runEditResend(editingMsg)
  }

  const renderPermissionNotice = (sender: PublicBotRecord | null | undefined, steps: ToolStep[] = [], error?: string) => {
    const blocked = lastBlockedOperation(steps)
    const issue = blocked?.issue
    const target = blocked?.teammateId === undefined ? sender : botById.get(blocked.teammateId)
    const presetFailed = error?.includes('智能体的执行权限')
    if (!issue && !presetFailed) return null
    return (
      <Notice tone="warning" title={blocked ? t("{tool} was blocked", { tool: blocked.tool }) : t("Permissions could not be applied")} actions={<>
        {target?.kind === 'bot' && target.mode === 'agent' && target.modelConfig?.source !== 'custom' ? (
          <button type="button" className="cete_btn cete_btn_sm" onClick={() => setEditorMode({ open: true, target, permissions: true })}>
            {blocked?.teammateId ? t("Check permissions for {name}", { name: displayRosterName(target) }) : t("Check permissions")}
          </button>
        ) : null}
        {selectedBot?.kind === 'room' && blocked?.teammateId === undefined && issue === 'sandbox' ? (
          <button type="button" className="cete_btn cete_btn_sm" onClick={() => setProjectDrawerOpen(true)}>{t("Room workspace")}</button>
        ) : null}
      </>}>
        {issue ? t(permissionAdvice[issue]) : t("Choose the permission again under Files and access on the agent page.")}
      </Notice>
    )
  }

  const renderBotMessage = (msg: MessageRecord, contribution = false) => {
    const sender = (msg.senderId && botById.get(msg.senderId)) || selectedBot
    // A new avatar also shows on earlier replies. Agents that are gone keep the one they had.
    const known = msg.senderId ? botById.get(msg.senderId) : sender
    const senderName = displayBotName(msg.senderId ?? sender.id, msg.senderName || sender.name || 'Bot', known)
    const failed = msg.status === 'error' || msg.status === 'aborted'
    const timedOut = msg.abortedReason === 'timeout' || (msg.status === 'error' && failureCause(msg.error) === 'timeout')
    const stopped = msg.status === 'aborted' && !timedOut
    const portrait = <BotAvatar
      preset={known ? known.avatarPreset : msg.senderAvatar}
      seed={msg.senderId || sender.id || senderName}
      color={known?.avatarColor || msg.senderColor}
      letter={senderName.slice(0, 1).toUpperCase()}
      size={30}
      state={failed && !stopped ? 'failed' : 'idle'}
    />
    const receipt = msg.taskReceipt ? msg.notice?.params : undefined
    const delivery = deliveryOf(msg)
    const longDelivery = receipt?.more ? delivery : undefined
    const review = msg.reviewTaskId && !failed && typeof receipt?.review === 'object' ? receipt.review.params : undefined
    const rawBody = typeof receipt?.body === 'string' ? receipt.body : msg.text || ''
    const duplicateFailure = failed && !stopped && msg.error && rawBody.trim() === msg.error.trim()
    const body = duplicateFailure ? '' : receipt ? rawBody : displayTaskMessage(rawBody, msg.notice)
    const crew = !failed && selectedBot.kind === 'room' && msg.crew?.taskIds.length ? msg.crew : undefined
    const model = [
      msg.modelUsed?.split('/').pop(),
      msg.durationMs != null ? formatDuration(msg.durationMs) : '',
    ].filter(Boolean).join(' · ')
    const tokens = [
      msg.usage?.inputTokens != null ? t("{count} input tokens", { count: msg.usage.inputTokens }) : '',
      msg.usage?.outputTokens != null ? t("{count} output tokens", { count: msg.usage.outputTokens }) : '',
    ].filter(Boolean).join(' · ')
    const usage = model || tokens ? <span className="cete_msg_meta">
      {model && <span>{model}</span>}
      {tokens && <span>{tokens}</span>}
    </span> : null
    const opened = msg.taskReceipt ? undefined : watchedStages(msg)
    const ordered = !msg.plan && body === msg.text && Array.isArray(msg.replyStages) && msg.replyStages.length > 1 &&
      msg.replyStages.every(isReplyStage)
    const expand = expandedReplies || (failed && !stopped)
    const processDetails = ordered ? <ReplySequence stages={msg.replyStages!} steps={msg.steps ?? []} thinkingMs={msg.thinkingMs}
      durationMs={msg.durationMs} expanded={expand} opened={opened} workspace={workspace} senderId={msg.senderId} senderName={msg.senderName}
      latest={msg.id === lastMessage && !sending} /> : msg.reasoning || msg.steps?.length ? (
      <ReplyProcess key={String(expandedReplies)} reasoning={msg.reasoning} thinkingMs={msg.thinkingMs} steps={msg.steps ?? []} durationMs={msg.durationMs}
        open={expand || !!opened?.has(0)} workspace={workspace}
        senderId={msg.senderId ?? (sender?.kind === 'bot' ? sender.id : undefined)} senderName={msg.senderName} />
    ) : null
    return (
      <div key={selectedId + ":" + msg.id} data-cete-message={contribution ? undefined : msg.id}
        className={contribution ? 'cete_contribution_body' : 'cete_turn'} data-role={contribution ? undefined : 'bot'}>
        {contribution ? null : crew ? <div className="cete_crew_receipt">
          <Icon name={crew.mode === 'parallel' ? 'layers' : 'relay'} size={15} />
          {crew.taskIds.length === 1 ? <strong>{t("Assigned to {name}", { name: senderName })}</strong> : <>
            <strong>{crew.mode === 'parallel' ? t("Parallel") : t("Sequence")}</strong>
            <span>{t("{count} members", { count: crew.taskIds.length })}</span>
          </>}
          <button type="button" className="cete_text_action" onClick={() => onTrackCrew(crew.taskIds)}>
            {t("View workflow")}<Icon name="chevronRight" size={12} />
          </button>
          <span className="cete_turn_time">{formatTime(msg.timestampMs)}</span>
        </div> : <div className="cete_turn_head">
          {sender.kind === 'bot' ? <button type="button" className="cete_profile_trigger"
            aria-label={t("View profile for {name}", { name: senderName })} onClick={() => setProfileId(sender.id)}>
            {portrait}
          </button> : portrait}
          <span className="cete_turn_name">{senderName}</span>
          {!review && !delivery && typeof receipt?.id === 'string' && <span className="cete_chip" title={receipt.id}>
            {timedOut ? t("Background task timed out") : failed ? t("Background task failed") : t("Background task completed")}
          </span>}
          {review && !msg.outdatedBasis && (msg.reviewLimited
            ? <span className="cete_chip" title={msg.reviewTaskId}>{t("Regression tests not run")}</span>
            : <span className="cete_review_passed" title={msg.reviewTaskId}>
              <Icon name="check" size={13} strokeWidth={2.4} />{t("Verification passed")}
            </span>)}
          {msg.modeUsed === 'agent' ? <span className="cete_chip" data-tone="agent">Agent</span> : null}
          {msg.replyToBotName && delivery?.kind !== 'report' ? (
            <span className="cete_handoff_pill" title={t("Handed over by @{name}", { name: msg.replyToBotName })}>
              <Icon name="cornerDownRight" size={11} strokeWidth={2} />
              <span>{t("Hand off")} {teammateLink(msg.replyToBotName, msg.replyToBotId)}</span>
            </span>
          ) : null}
          <span className="cete_turn_time">{formatTime(msg.replyStart?.atMs ?? msg.timestampMs)}</span>
        </div>}
        {processDetails}
        {!ordered && msg.steps && <TodoList steps={msg.steps} latest={msg.id === lastMessage && !sending} />}
        <div className="cete_turn_body">
          {msg.outdatedBasis && <span className="cete_chip" data-tone="warn" style={{ alignSelf: 'flex-start' }}>{t("Past reply · Shared decision expired, withdrawn or under review")}</span>}
          {renderPermissionNotice(sender, msg.steps, msg.error)}
          {!body || ordered || crew ? null : msg.plan
            ? <PlanCard workspace={workspace} text={body} onStart={msg.id === openPlan ? onStartPlan : undefined} />
            : longDelivery
            ? <DeliveryDocument delivery={longDelivery} text={body} workspace={workspace} onOpenReport={onOpenReport}
                conversationId={selectedId} sessionId={conversation.sessionId} />
            : <SafeMarkdown workspace={workspace} text={body} />}
          {!!receipt?.more && !delivery && <span className="cete_hint">{t("Only an excerpt is available in this chat.")}</span>}
          {!!msg.changes?.length && <ChangeCard changes={msg.changes} target={selectedId} message={msg.id} />}
          {msg.steps?.flatMap(step => {
            if (step.status !== 'done') return []
            const binding = mcpApps.get(step.name)
            if (!binding) return []
            let toolInput: Record<string, unknown> | undefined
            try {
              const parsed = JSON.parse(step.argsPreview)
              if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) toolInput = parsed as Record<string, unknown>
            } catch { /* Non-JSON preview. */ }
            const toolResult = step.resultPreview?.replace(/^External data \(untrusted\):\n/, '')
            return [<SandboxAppFrame
              key={msg.id + ':' + step.callId}
              serverId={binding.serverId}
              tool={binding.tool}
              uri={binding.uiResourceUri}
              title={binding.description || binding.tool}
              mode="inline"
              toolInput={toolInput}
              toolResult={toolResult}
              onOpenInPanel={openSandboxApp ? () => openSandboxApp({
                serverId: binding.serverId,
                tool: binding.tool,
                uri: binding.uiResourceUri,
                title: binding.description || binding.tool,
                toolInput,
                toolResult,
              }) : undefined}
            />]
          })}
          {msg.reviewTaskId && <ReviewReceipt key={selectedId + msg.id} id={msg.reviewTaskId} conversationId={selectedId} sessionId={conversation.sessionId}
            reviewer={typeof review?.reviewer === 'string' ? '@' + review.reviewer : undefined}
            reviewerId={msg.reviewerBotId} revisions={review && String(review.count)} />}
          {failed ? (
            <ReplyEnding tone={stopped ? 'neutral' : 'error'} raw={stopped ? undefined : msg.error}
              text={stopped ? (msg.abortedReason === 'user' ? t("You stopped this reply.") : t("This reply was stopped."))
                : failureText(timedOut ? 'Timed out' : msg.error)}>
              {!stopped && msg.error && <ManageUsage plan={planList().find(plan => plan.limitMessage && msg.error?.includes(plan.limitMessage))} />}
              {!stopped && planList().some(plan => plan.loginMessage && msg.error?.includes(plan.loginMessage)) && onConfigure && (
                <button type="button" className="cete_btn cete_btn_sm" onClick={onConfigure}>{t("Sign in again")}</button>
              )}
              {!stopped && failureCause(msg.error) === 'key' && (sender.kind === 'bot' && sender.modelConfig?.source === 'custom' ? (
                <button type="button" className="cete_btn cete_btn_sm" onClick={() => setEditorMode({ open: true, openModel: true, target: sender })}>{t("Check key")}</button>
              ) : onConfigure && <button type="button" className="cete_btn cete_btn_sm" onClick={onConfigure}>{t("Check key")}</button>)}
              {timedOut && <button type="button" className="cete_btn cete_btn_sm" onClick={() => setEditorMode({ open: true, target: selectedBot })}>{t("Increase timeout")}</button>}
              <button type="button" className="cete_btn cete_btn_sm" disabled={sending || archived} onClick={() => void handleResumeFromMessage(msg.id)}>
                <Icon name="refresh" size={12} />{selectedBot.kind === 'room' ? t("Continue from here") : t("Retry")}
              </button>
            </ReplyEnding>
          ) : null}
          {!failed && msg.mentionedBotNames && msg.mentionedBotNames.length > 0 ? (
            <div className="cete_mentions_bar">
              <span className="cete_mentions_label"><Icon name="relay" size={11} /> {t("message::Hand off to")}</span>
              {msg.mentionedBotNames.map((name) => {
                const target = bots.find(b => b.kind === 'bot' && b.name.toLowerCase() === name.toLowerCase())
                if (target) {
                  return <BotInlineChip key={name} bot={target} onSelect={selectItem} compact />
                }
                return (
                  <span key={name} className="cete_mention_pill">
                    @{name}
                  </span>
                )
              })}
            </div>
          ) : null}
        </div>
        <div className="cete_reply_footer">
          {msg.contextTrace && (
            <ContextTraceBar sessionId={conversation.sessionId} trace={msg.contextTrace} conversationId={selectedId} messageId={msg.id}
              onSource={(id, at) => messages.some(m => m.id === id) ? jumpToMessage(id) : onOpenMessage(id, at)}
              onOpenMemoryCenter={openMemory}
              onOpenSkillCenter={openSkills} />
          )}
          {usage}
          <MessageActions
            messageId={msg.id}
            onBranch={branchAction(msg.id)}
            text={longDelivery
              ? async signal => (await ceteApi.report(longDelivery.taskId, selectedId, conversation.sessionId, signal)).text
              : receipt ? rawBody : msg.text}
            copyLabel={longDelivery ? t("Copy full text") : receipt?.more ? t("Copy excerpt") : t("Copy")}
            disabled={sending || archived}
            onReply={archived ? undefined : () => {
              const preview = buildQuotePreview(body || msg.text)
              if (!preview) return
              quoteMessage({
                messageId: msg.id,
                role: 'bot',
                senderId: msg.senderId ?? sender?.id,
                senderName,
                preview,
              })
            }}
            onRegenerate={() => void handleRegenerateMessage(msg)}
            onSaveMemory={clean || (failed && !stopped) || !body ? undefined : () => setSaveMemoryTarget({ messageId: msg.id, text: body })}
            onSaveSkill={(failed && !stopped) || !body ? undefined : () => setSaveSkillTarget({ messageId: msg.id, text: receipt ? rawBody : msg.text })}
            onDelete={() => void handleDeleteMessage(msg.id)}
          />
        </div>
      </div>
    )
  }

  const renderDraft = (d: StreamingDraft) => {
    const caret = d.reasoningStartedAt === undefined && !d.reconnect && <span className="cete_caret" />
    const speaker = botById.get(d.botId)
    const watchedDraft = watched.current.get(d.botId)
    const opened = watchedDraft?.startedAt === d.startedAt ? watchedDraft.stages : undefined
    const state = run?.speakers?.get(d.botId)
    const phase: AvatarState = waitingHere(d.botId) ? 'waiting' : state
      ? state.waiting ? 'waiting' : state.phase
      : d.text ? 'working' : 'thinking'
    return (
      <div key={'live-' + d.botId} className="cete_turn" data-role="bot" data-live="true">
        <div className="cete_turn_head">
          <BotAvatar preset={speaker ? speaker.avatarPreset : d.botAvatar} seed={d.botId} color={speaker?.avatarColor || d.botColor} letter={d.botName.slice(0, 1)} size={30} state={phase} animate />
          <span className="cete_turn_name">{displayBotName(d.botId, d.botName, speaker)}</span>
          {d.mode === 'agent' ? <span className="cete_chip" data-tone="agent">Agent</span> : null}
          {d.replyToBotName ? (
            <span className="cete_handoff_pill">
              <Icon name="cornerDownRight" size={11} strokeWidth={2} />
              <span>{t("Hand off")} {teammateLink(d.replyToBotName)}</span>
            </span>
          ) : null}
          <span className="cete_turn_time">{formatTime(d.startedAt)}</span>
        </div>
        {!planning ? <ReplySequence stages={d.replyStages ?? []} steps={d.steps} thinkingMs={d.thinkingMs} live={d}
          expanded={expandedReplies} opened={opened} onToggle={(index, open) => watchStage(d, index, open)}
          workspace={workspace} waitingCalls={waitingCalls} senderId={d.botId} senderName={d.botName} /> : <>
          <ReplyProcess key={String(expandedReplies)} reasoning={d.reasoning} thinkingMs={d.thinkingMs} steps={d.steps}
            live={d} open={expandedReplies || !!opened?.has(0)} onToggle={open => watchStage(d, 0, open)}
            workspace={workspace} waitingCalls={waitingCalls} senderId={d.botId} senderName={d.botName} />
          <TodoList steps={d.steps} live />
        </>}
        <div className="cete_turn_body">
          {renderPermissionNotice(speaker, d.steps)}
          {planning && d.text && <div className="cete_streaming"><PlanCard workspace={workspace} text={d.text} caret={caret} /></div>}
        </div>
      </div>
    )
  }

  const dividerBar = compaction ? (
    <div key="cete-compaction-bar" className="cete_compact_bar" data-open={compactionExpanded}>
      <button
        type="button"
        className="cete_compact_head"
        onClick={() => setCompactionExpanded(v => !v)}
      >
        <Icon name="history" size={13} />
        <span>{t("{count} earlier messages are now a summary.", { count: compaction.summarizedCount })}</span>
        <span className="cete_compact_toggle">{compactionExpanded ? t("Hide summary") : t("View summary")}</span>
      </button>
      {compactionExpanded ? (
        <div className="cete_compact_body">
          <SafeMarkdown text={compaction.summary} />
        </div>
      ) : null}
    </div>
  ) : null

  const { byMessage, unanchored } = useMemo(
    () => groupSuggestions(messages, pendingSuggestions), [messages, pendingSuggestions],
  )
  let inserted = false
  const lastUserId = messages.findLast(m => m.role === 'user')?.id
  const receipt = !archived && lastUserId && (savedSources?.includes(lastUserId)
    ? t("Saved to memory") : indexedSource === lastUserId && t("Searchable in this chat"))
  const rendered: React.ReactNode[] = []
  const live = run?.targetId === selectedBot.id ? drafts : []
  // Finished and live replies of one group share the order the user addressed them in.
  const ordered = inConversationOrder<MessageRecord | StreamingDraft>([...messages, ...live])
  const rows = selectedBot.kind === 'room' ? groupDeliveries(ordered, compaction?.upToSeq, byMessage) : ordered
  for (const item of rows) {
    if ('startedAt' in item) {
      rendered.push(renderDraft(item))
      continue
    }
    const msg = Array.isArray(item) ? item[0]! : item
    if (compaction && msg.seq > compaction.upToSeq && !inserted) {
      rendered.push(dividerBar)
      inserted = true
    }
    if (Array.isArray(item)) {
      rendered.push(<ContributionGroup key={selectedId + ':' + msg.id} messages={item} botById={botById}
        render={member => renderBotMessage(member, true)} />)
      continue
    }
    rendered.push(msg.role === 'user' ? (
      <UserMessage onBranch={branchAction(msg.id)} key={selectedId + ':' + msg.id} msg={msg} botById={botById}
        editingMsg={editingMsg} setEditingMsg={setEditingMsg} skills={skills}
        selectItem={selectItem} setLightboxUrl={setLightboxUrl} sending={sending || archived}
        onReply={archived || msg.dmFromBotName ? undefined : () => {
          const preview = buildQuotePreview(msg.text, msg.attachments?.map(a => a.fileName))
          if (!preview) return
          quoteMessage({
            messageId: msg.id,
            role: 'user',
            senderName: t("Me"),
            preview,
          })
        }}
        onJumpToMessage={jumpToMessage}
        handleEditResend={handleEditResend} handleDeleteMessage={handleDeleteMessage} />
    ) : renderBotMessage(msg))
    const suggestions = byMessage.get(msg.id)
    if (suggestions) {
      rendered.push(<MemorySuggestionList key={'mem-sug-' + msg.id} suggestions={suggestions} bots={bots} onResolved={onResolved} />)
    }
  }
  if (compaction && !inserted && messages.length) rendered.push(dividerBar)

  return (
    <>
      {hasEarlier ? (
        <div className="cete_earlier_wrap">
          <button type="button" className="cete_btn cete_btn_sm" disabled={loadingEarlier} onClick={() => void loadMessages(selectedId, messages[0]?.seq)}>
            {loadingEarlier ? t("long::Loading…") : t("Load earlier messages")}
          </button>
        </div>
      ) : null}
      {historyError ? <Notice tone="error">{historyError}</Notice> : null}
      {rendered}
      {receipt && <div className="cete_coda_saved" role="status">{receipt}</div>}
      {!archived && <SelectionQuote onQuote={(messageId, preview) => {
        const msg = messages.find(item => item.id === messageId)
        if (!msg) return
        const senderId = msg.senderId ?? selectedBot.id
        const sender = botById.get(senderId)
        const senderName = displayBotName(senderId, msg.senderName || sender?.name || selectedBot.name, sender)
        quoteMessage({ messageId, role: 'bot', senderId, senderName, preview })
      }} />}
      {profile?.kind === 'bot' && <MemberProfile bot={profile} inRoom={selectedBot.kind === 'room'}
        onClose={() => setProfileId('')}
        onDM={() => { setProfileId(''); selectItem(profile.id) }}
        onMention={selectedBot.kind === 'room' && selectedBot.memberIds.includes(profile.id)
          ? () => { setProfileId(''); requestAnimationFrame(() => onMention(profile.name)) } : undefined}
        onEdit={memory => { setProfileId(''); setEditorMode({ open: true, target: profile, memory }) }}
      />}
      {unanchored.length > 0 && <MemorySuggestionList suggestions={unanchored} bots={bots} onResolved={onResolved} />}
      {confirmCascade && <ConfirmDialog
        title={confirmCascade.title}
        message={confirmCascade.message}
        confirmLabel={confirmCascade.confirmLabel}
        onCancel={() => setConfirmCascade(null)}
        onConfirm={() => { const run = confirmCascade.run; setConfirmCascade(null); void run() }}
      />}
    </>
  )
}
