import { historyTarget, legacySessionId } from '@cete/contracts/sessions/catalog.ts'
import { appendReplyStage, rewindReplyStages, type ReplyStage } from '@cete/contracts/sessions/reply-stages.ts'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import { isUserCorrection } from '../memory/extraction.ts'
import { forbidsShell } from './agent-tool-policy.ts'
import { updateThinking, type ThinkingTime } from '@cete/contracts/thinking.ts'
import type { Context } from '../services.ts'
import type { BotRecord, CeteStreamEvent, CollabTaskRecord, MessageRecord, RoomMode, ToolStep } from '@cete/contracts/types.ts'
import { BUTLER_CREATION_GUIDANCE, BUTLER_SYSTEM_PROMPT, LEGACY_BUTLER_PROMPT } from '@cete/contracts/butler.ts'
import { buildDmRosterHint, buildRoomContextHint } from '../collaboration/prompts.ts'
import { forbidsPublicHandoff, isPersonalLookup } from '../collaboration/router.ts'
import { selectHandoffTargets, type QueuedTurn, type RoomTurnOutcome } from '../collaboration/room-queue.ts'
import { collaborationToolAccess } from '../collaboration/turn-tools.ts'
import type { ResolvedCeteConfig } from '../config.ts'
import { buildAgentPrompt, buildChatHistory, buildConversationEntries, fitConversation } from '../context/conversation.ts'
import { prepareHistory } from '../context/history.ts'
import { countTokens } from '@cete/contracts/token-count.ts'
import { currentDateHint } from '../context/date.ts'
import type { ConversationMaintenance } from '../context/maintenance.ts'
import type { AskOptions } from '../collaboration/conversation.ts'
import { CeteError, errorMessage, isAbortError } from '../errors.ts'
import type { AgentScheduler } from '../execution/scheduler.ts'
import type { CeteMemoryService } from '../memory/service.ts'
import { resolveModelRoute, type ResolvedRoute } from '../model-routing.ts'
import type { CeteStore } from '../store.ts'
import type { CollaborationContext } from '../tasks/executor.ts'
import type { CeteTaskInboxService } from '../tasks/service.ts'
import { combineSignalsWithWatchdog } from '../watchdog.ts'
import { runCustomOpenAiTurn } from './custom-openai.ts'
import type { AgentTurnRunner } from './agent.ts'
import type { ChatTurnRunner } from './chat.ts'
import type { TurnOutput, TurnStreamCallbacks } from './types.ts'

const ROUNDTABLE_PASS_RE = /^`?\[PASS\]`?[.。!！]?$/i

function isRoundtablePass(item: QueuedTurn, output: TurnOutput, replies: MessageRecord[]) {
  const text = output.text.trim()
  if (ROUNDTABLE_PASS_RE.test(text)) return true
  // Preserve agreement between members, new tool evidence and corrections.
  if (item.round <= 1 || !text || output.steps?.length) return false
  const previous = replies.findLast(reply => reply.senderId === item.bot.id)
  return previous?.status === 'done' && !previous.steps?.length && previous.text.trim() === text
}

export interface SpeakerServices {
  ctx: Context
  store: CeteStore
  usage: import('../usage.ts').UsageLedger
  tasks: CeteTaskInboxService
  scheduler: AgentScheduler
  memory: CeteMemoryService
  maintenance: ConversationMaintenance
  agentRunner: AgentTurnRunner
  chatRunner: ChatTurnRunner
}

export interface SpeakerRun {
  runId: string
  target: BotRecord
  userMessage: MessageRecord
  originalTaskContent: string
  options: AskOptions
  cfg: ResolvedCeteConfig
  signal: AbortSignal
  emit: (event: CeteStreamEvent) => void
  turnTimeoutSec: number
  roomMode: RoomMode
  initialSpeakers: BotRecord[]
  maxTurns: number
  coordinatorBot?: BotRecord
  collabContext: CollaborationContext
  hostToolNames: ReadonlySet<string>
  replies: MessageRecord[]
  resumeHistory?: MessageRecord[]
  compaction?: Promise<unknown>
  resumeContext: NonNullable<MessageRecord['resumeContext']>
  removePassedReply: (messageId: string) => void
}

function ownPart(speaker: BotRecord, item: QueuedTurn, roomMode: RoomMode, hasEarlierReplies: boolean): string {
  const who = `Reply only as ${speaker.name} (${speaker.description || 'team member'}).`
  if (item.together && roomMode === 'roundtable') {
    return `${who} Every member is giving an independent first view right now, so you cannot see theirs yet. Discussion follows in the next round.`
  }
  return [
    who,
    item.together ? 'Other members are answering separately at the same time.' : 'Other members answer their own parts in their own turns.',
    "Identify the part assigned to your role, check it against the user's inputs, and return just that part in the requested format.",
    hasEarlierReplies ? 'Earlier members have already replied to this message. Build on their results where your part depends on them.' : '',
    item.together && speaker.mode === 'agent' ? 'Teammates may be changing files in the same folder. Edit only what your part needs, and read a file again right before you change it.' : '',
  ].filter(Boolean).join(' ')
}

async function runModel(
  services: SpeakerServices, run: SpeakerRun, collabContext: CollaborationContext, earlierReplies: readonly MessageRecord[],
  item: QueuedTurn, turnsExecuted: number,
  route: ResolvedRoute, signal: AbortSignal, callbacks: TurnStreamCallbacks,
) {
  const { target, roomMode, maxTurns, coordinatorBot, hostToolNames, options,
    userMessage, originalTaskContent, cfg } = run
  const speaker = item.bot
  const turnsRemaining = maxTurns - turnsExecuted + 1
  // Teammates who answer at the same time are busy, so asking one would wait for a reply that is still running.
  const separateReplies = Boolean(item.together) || (Boolean(item.shared) && (roomMode === 'relay' || roomMode === 'coordinator'))
  const personalLookup = speaker.mode === 'chat' && target.kind === 'room' && roomMode === 'relay'
    && !item.replyTo && isPersonalLookup(userMessage.text, speaker, collabContext.peers)
  collabContext.allowHandoff = !separateReplies && !personalLookup && target.kind === 'room'
    && collabContext.peers.some(peer => peer.id !== speaker.id) && !forbidsPublicHandoff(userMessage.text)
    && !speaker.deniedTools?.includes('cete_handoff') && (
      (roomMode === 'relay' && turnsRemaining > 1) ||
      (roomMode === 'coordinator' && speaker.id === coordinatorBot?.id && !item.isSynthesis && turnsRemaining >= 3)
    )
  collabContext.handoffTargets = []
  collabContext.noShell = forbidsShell(userMessage.text, [speaker, ...collabContext.peers])
  collabContext.assignments = new Map()
  const stack = options.dmCallStack ? [...options.dmCallStack] : [speaker.id]
  if (!stack.includes(speaker.id)) stack.push(speaker.id)
  const canUseDmTool = !separateReplies && !personalLookup && route.source === 'dsh'
    && collaborationToolAccess(speaker.mode, speaker, collabContext, stack).consult
  const roomHint = target.kind === 'room'
    ? buildRoomContextHint(
        speaker,
        target,
        collabContext.peers,
        roomMode,
        turnsRemaining,
        item.isSynthesis === true,
        hostToolNames,
        canUseDmTool,
        collabContext.allowHandoff && route.source === 'dsh',
      )
    : buildDmRosterHint(speaker, collabContext.peers, hostToolNames, canUseDmTool)
  const basePrompt = speaker.canManageBots && (!speaker.systemPrompt.trim() || speaker.systemPrompt.trim() === LEGACY_BUTLER_PROMPT)
    ? BUTLER_SYSTEM_PROMPT[services.store.language()]
    : speaker.systemPrompt
  // Apply creation guidance to existing Butler records as well as newly seeded ones.
  const creationGuidance = speaker.canManageBots ? `\n\n${BUTLER_CREATION_GUIDANCE}` : ''
  const builtContext = await services.maintenance.buildContext({
    speaker,
    sessionId: collabContext.sessionId,
    room: target.kind === 'room' ? target : undefined,
    baseSystemPrompt: `${basePrompt}${creationGuidance}`,
    userText: originalTaskContent || userMessage.text,
    beforeSeq: userMessage.seq,
    personalTurn: target.kind === 'bot' && !options.scheduled && !options.dmFrom && !userMessage.dmFromBotId,
    explicitSkillIds: userMessage.explicitSkillIds ?? options.explicitSkillIds,
    allSkills: services.store.listSkills(),
    memoryService: services.memory,
    roomContextHint: roomHint || undefined,
  }, signal)
  collabContext.decisionRefs = builtContext.decisionRefs
  const nativeAgent = speaker.mode === 'agent' && route.source === 'dsh'
  const directAssignment = collabContext.directAssignment
    ? '\nThis turn is addressed to you alone. Do the work yourself using the available tools. If you lack a necessary capability, explain what access is missing. Do not delegate.'
    : ''
  const effectiveSystem = builtContext.systemPrompt.trim() + currentDateHint() + directAssignment + (personalLookup
    ? '\nThis lookup was assigned directly to you. Explain your tool permissions and recommend an eligible teammate if you cannot perform it. Wait for the user to authorize contact.'
    : '')

  let output: TurnOutput
  let conversationTokens: number
  const activeWindow = speaker.mode === 'agent' ? Math.min(cfg.maxHistoryMessages, 16) : cfg.maxHistoryMessages
  // An opaque checkpoint or the raw conversation can repeat a rejected
  // clause. Atlas returns the eligible live window from the same snapshot.
  const { messages, compaction, earlier } = builtContext.atlasHistory
    ? { messages: [...builtContext.atlasHistory, userMessage], compaction: null, earlier: '' }
    : await prepareHistory(
        services.store, services.maintenance, target.id, run, activeWindow, signal, earlierReplies, collabContext.sessionId,
      )
  const isRoom = target.kind === 'room'
  const entries = buildConversationEntries(services.store, messages, {
    speaker, isRoom, currentUserMessageId: userMessage.id,
  })
  const assignment = item.objective ?? (separateReplies ? ownPart(speaker, item, roomMode, earlierReplies.length > 0) : undefined)
  const promptInput = fitConversation({
    entries, speaker, isRoom, originalTaskContent, assignment, replyToBotName: item.replyTo?.name, compaction, earlier,
  }, route, effectiveSystem)
  if (nativeAgent) {
    const promptWithHistory = buildAgentPrompt(promptInput)
    conversationTokens = countTokens(promptWithHistory)
    const turnImages = (userMessage.attachments ?? []).filter(a => a.isImage)
    collabContext.correction = isUserCorrection(userMessage.text)
    collabContext.excludedMemoryKeys = builtContext.excludedMemoryKeys
    collabContext.atlasMode = builtContext.trace.atlas
    output = await services.agentRunner.run(
      speaker,
      route,
      effectiveSystem,
      promptWithHistory,
      signal,
      callbacks,
      stack,
      separateReplies ? { ...collabContext, peers: [] } : collabContext,
      turnImages.length > 0 ? turnImages : undefined,
    )
  } else {
    const history = buildChatHistory(promptInput)
    conversationTokens = history.reduce((sum, message) => sum + countTokens(message.content), 0)
    if (route.source === 'custom') {
      output = await runCustomOpenAiTurn(services.store, route, effectiveSystem, history, signal, callbacks)
    } else {
      output = await services.chatRunner.run(
        route,
        effectiveSystem,
        history,
        signal,
        callbacks,
        canUseDmTool || collabContext.allowHandoff
          ? {
              senderBot: speaker,
              collabContext,
              cfg,
              dmCallStack: stack,
            }
          : undefined,
      )
    }
  }

  const { memory, skills } = builtContext.sectionTokens
  output.usage = {
    ...output.usage,
    ...(route.contextWindow ? { contextWindow: route.contextWindow } : {}),
    promptEstimate: {
      memory, skills, conversation: conversationTokens,
      system: Math.max(0, countTokens(effectiveSystem) - memory - skills),
    },
  }
  return { output, trace: builtContext.trace }
}

export async function executeSpeakerTurn(
  services: SpeakerServices, run: SpeakerRun, item: QueuedTurn, turnsExecuted: number,
  queue: readonly QueuedTurn[], replacesMessageId?: string,
): Promise<RoomTurnOutcome> {
  const { runId, target, cfg, signal, emit, turnTimeoutSec, maxTurns, roomMode, replies, resumeContext } = run
  // Turns can overlap, so each one keeps its own handoffs, evidence and task. The consultation budget stays shared.
  const collabContext = { ...run.collabContext }
  const earlierReplies = [...replies]
  const speaker = item.bot
  const slotScope = `${target.id}::${collabContext.sessionId ?? '__legacy__'}`
  const releaseAgent = await services.scheduler.acquire(speaker, signal, () => {
    emit({ type: 'agent-waiting', runId, botId: speaker.id, botName: speaker.name })
  }, slotScope)
  const turnStartedAt = Date.now()
  let thinking: ThinkingTime = {}
  let partialText = ''
  let partialReasoning = ''
  let stages: ReplyStage[] = []
  const partialSteps: ToolStep[] = []
  let partialChanges: TurnOutput['changes']
  let publicTask: CollabTaskRecord | undefined
  let replyCommitted = false
  let modelUsedForErr = ''
  const speakerTimeoutSec = speaker.timeoutSec ?? turnTimeoutSec
  const turnWatchdog = combineSignalsWithWatchdog(
    signal,
    speakerTimeoutSec * 1000,
    Math.max(speakerTimeoutSec * 1000 * 3, 4 * 3_600_000),
  )
  const turnController = turnWatchdog.controller
  const cleanupTurn = turnWatchdog.cleanup

  const visibleStages = (finalText: string) => {
    const last = stages.at(-1)
    if (!last || stages.length < 2 || [partialText, partialReasoning, finalText].some(value => redactSecrets(value) !== value)) return
    const final = finalText.trim()
    if (stages.map(stage => stage.text).join('').trim() === final) return stages
    if (!last.text.trim() && stages.findLast(stage => stage.text.trim())?.text.trim() === final) return stages
    // Agent providers can finalize only their last message. Keep the preceding progress in the transcript.
    return [...stages.slice(0, -1), { ...last, text: finalText }]
  }

  const replyMetadata = () => ({
    senderId: speaker.id,
    senderName: speaker.name,
    senderColor: speaker.avatarColor,
    ...(speaker.avatarPreset ? { senderAvatar: speaker.avatarPreset } : {}),
    ...(item.replyTo ? { replyToBotId: item.replyTo.id, replyToBotName: item.replyTo.name } : {}),
    ...(target.kind === 'room' ? { round: item.round } : {}),
    ...(item.together ? { together: item.together } : {}),
    thinkingMs: updateThinking(thinking, false).thinkingMs,
    durationMs: Date.now() - turnStartedAt,
    modeUsed: speaker.mode,
  })

  try {
    collabContext.parentTaskId = undefined
    if (item.objective && item.replyTo) {
      publicTask = services.tasks.createTask({
        conversationId: target.id, sessionId: collabContext.sessionId, conversationName: target.name, mode: 'public',
        ownerId: speaker.id, ownerName: speaker.name, objective: item.objective,
        requesterId: item.replyTo.id, requesterName: item.replyTo.name,
      })
      services.tasks.markRunning(publicTask.id)
      collabContext.parentTaskId = publicTask.id
    }
    // A session has its own strength and speed only in a direct chat. Room members and consulted teammates use their default.
    const session = target.kind === 'bot' && !run.options.dmFrom ? services.store.getSession(target.id, collabContext.sessionId) : undefined
    const route = await resolveModelRoute(services.ctx, speaker, cfg, { room: collabContext.room, effort: session?.reasoningEffort, fast: session?.fast })
    route.meter = services.usage.meter(route, {
      session: collabContext.sessionId ?? legacySessionId(collabContext.conversationId),
      bot: speaker.id, room: collabContext.room?.id, task: publicTask?.id, kind: speaker.mode,
    })
    const modelLabel = route.source === 'custom' ? `custom/${route.model}` : `${route.provider}/${route.model}`
    modelUsedForErr = modelLabel

    emit({
      type: 'bot-start',
      runId,
      botId: speaker.id,
      botName: speaker.name,
      botColor: speaker.avatarColor,
      ...(speaker.avatarPreset ? { botAvatar: speaker.avatarPreset } : {}),
      mode: speaker.mode,
      modelUsed: modelLabel,
      ...(item.replyTo ? { replyToBotName: item.replyTo.name } : {}),
      ...(item.together ? { together: item.together } : {}),
      ...(target.kind === 'room' ? { turnIndex: turnsExecuted, maxTurns } : {}),
    })

    const callbacks: TurnStreamCallbacks = {
      onChanges: changes => { partialChanges = changes },
      onReasoningDelta: (delta) => {
        if (turnController.signal.aborted) return
        turnWatchdog.touch()
        thinking = updateThinking(thinking, true)
        partialReasoning += delta
        stages = appendReplyStage(stages, { reasoning: delta })
        emit({ type: 'reasoning-delta', runId, botId: speaker.id, delta })
      },
      onTextDelta: (delta) => {
        if (turnController.signal.aborted) return
        turnWatchdog.touch()
        thinking = updateThinking(thinking, false)
        partialText += delta
        stages = appendReplyStage(stages, { text: delta })
        emit({ type: 'text-delta', runId, botId: speaker.id, delta })
      },
      onWaiting: () => { if (!turnController.signal.aborted) turnWatchdog.touch() },
      onRetry: (notice, discarded) => {
        if (turnController.signal.aborted) return
        turnWatchdog.touch(notice.delayMs)
        thinking = updateThinking(thinking, false)
        partialText = partialText.slice(0, partialText.length - discarded.text)
        partialReasoning = partialReasoning.slice(0, partialReasoning.length - discarded.reasoning)
        stages = rewindReplyStages(stages, discarded)
        emit({ type: 'model-retry', runId, botId: speaker.id, notice, discarded })
      },
      onToolCall: (step) => {
        if (turnController.signal.aborted) return
        turnWatchdog.touch()
        thinking = updateThinking(thinking, false)
        partialSteps.push({ ...step })
        stages = appendReplyStage(stages, { callId: step.callId })
        emit({ type: 'tool-call', runId, botId: speaker.id, step })
      },
      onToolResult: (step) => {
        if (turnController.signal.aborted) return
        turnWatchdog.touch()
        const idx = partialSteps.findIndex(s => s.callId === step.callId)
        if (idx >= 0) partialSteps[idx] = { ...step }
        else {
          partialSteps.push({ ...step })
          stages = appendReplyStage(stages, { callId: step.callId })
        }
        emit({ type: 'tool-result', runId, botId: speaker.id, step })
      },
      onToolProgress: step => callbacks.onToolResult?.(step),
    }

    const { output, trace } = await runModel(services, run, collabContext, earlierReplies, item, turnsExecuted, route, turnController.signal, callbacks)

    partialChanges = output.changes
    if (turnController.signal.aborted) throw new CeteError('Turn cancelled.', 'CETE_ABORTED')
    if (!output.changes?.length && roomMode === 'roundtable' && isRoundtablePass(item, output, earlierReplies)) {
      if (replacesMessageId) run.removePassedReply(replacesMessageId)
      replyCommitted = true
      if (publicTask) services.tasks.markCompleted(publicTask.id, output.text)
      emit({
        type: 'bot-pass',
        ...(replacesMessageId ? { replacesMessageId } : {}),
        runId,
        botId: speaker.id,
        botName: speaker.name,
        round: item.round,
      })
      return { kind: 'pass' }
    }

    const explicitHandoffTargets = selectHandoffTargets(
      roomMode, queue, maxTurns - turnsExecuted, collabContext.handoffTargets ?? [],
    )
    const publicMentionNames = explicitHandoffTargets.map(m => m.name)

    // Merge dynamically invoked Agent skills (via cete_skill_read) into ContextTrace
    if (output.invokedSkillIds && output.invokedSkillIds.length > 0) {
      trace.invokedSkillIds = [...output.invokedSkillIds]
      const allSkillMap = new Map(services.store.listSkills().map(s => [s.id, s]))
      for (const sid of output.invokedSkillIds) {
        if (!trace.loadedSkills.some(ls => ls.id === sid)) {
          const sk = allSkillMap.get(sid)
          if (sk) {
            trace.loadedSkills.push({
              id: sk.id,
              name: sk.name,
              mode: 'manual',
              reason: 'invoked',
            })
          }
        }
      }
    }

    const saved = services.store.appendMessage(historyTarget(target.id, collabContext.sessionId), {
      role: 'bot',
      ...replyMetadata(),
      ...(replacesMessageId ? { resumeContext } : {}),
      ...(publicMentionNames.length > 0 ? { mentionedBotNames: publicMentionNames } : {}),
      changes: output.changes,
      text: output.text,
      replyStages: output.plan ? undefined : visibleStages(output.text),
      sharedDecisionRefs: services.memory.publicationRefs(collabContext.decisionRefs),
      ...(output.reasoning ? { reasoning: output.reasoning } : {}),
      ...(output.steps ? { steps: output.steps } : {}),
      ...(output.plan ? { plan: output.plan } : {}),
      modelUsed: output.modelUsed,
      ...(output.usage ? { usage: output.usage } : {}),
      ...(trace.atlas && !(target.kind === 'room' && trace.atlasReason === 'changed') || trace.memoryGap || trace.loadedMemories.length > 0 || trace.loadedSkills.length > 0
        ? { contextTrace: trace }
        : {}),
      status: 'done',
    }, { replaceMessageId: replacesMessageId })
    replyCommitted = true
    replies.push(saved)
    if (publicTask) services.tasks.markCompleted(publicTask.id, saved.text, collabContext.decisionRefs)
    emit({
      type: 'bot-done', runId, botId: speaker.id, message: saved,
      ...(replacesMessageId ? { replacesMessageId } : {}),
    })

    return { kind: 'reply', handoffs: explicitHandoffTargets, assignments: collabContext.assignments }
  } catch (err) {
    if (replyCommitted) throw err
    const timedOut = turnWatchdog.timedOut() || (turnController.signal.aborted && !signal.aborted)
    const userAborted = signal.aborted
    const aborted = timedOut || userAborted || isAbortError(err)
    const abortedReason: 'timeout' | 'user' | undefined = timedOut ? 'timeout' : (aborted ? 'user' : undefined)
    const msg = timedOut
      ? `单轮无进展超时（连续 ${speakerTimeoutSec} 秒无新进展或达安全上限），可在群聊或智能体设置中调高超时阈值。`
      : errorMessage(err)
    if (publicTask) {
      if (userAborted) services.tasks.markCancelled(publicTask.id, '任务已由用户取消')
      else services.tasks.markFailed(publicTask.id, msg, timedOut ? 'timeout' : 'error')
    }
    const savedErr = services.store.appendMessage(historyTarget(target.id, collabContext.sessionId), {
      role: 'bot',
      ...replyMetadata(),
      resumeContext: {
        ...resumeContext,
        replyIds: [...(resumeContext.replyIds ?? []), ...earlierReplies.map(reply => reply.id)],
      },
      changes: partialChanges,
      text: partialText.trim(),
      replyStages: visibleStages(partialText),
      ...(item.objective ? { handoffObjective: item.objective } : {}),
      ...(partialReasoning.trim() ? { reasoning: partialReasoning.trim() } : {}),
      ...(partialSteps.length > 0 ? { steps: partialSteps } : {}),
      ...(modelUsedForErr ? { modelUsed: modelUsedForErr } : {}),
      status: aborted ? 'aborted' : 'error',
      ...(abortedReason ? { abortedReason } : {}),
      error: msg,
    }, { replaceMessageId: replacesMessageId })
    replies.push(savedErr)
    emit({
      type: 'bot-error', runId, botId: speaker.id, error: msg, message: savedErr,
      ...(replacesMessageId ? { replacesMessageId } : {}),
    })
    if (target.kind === 'bot' || aborted) {
      throw timedOut ? new CeteError(msg, 'CETE_ABORTED') : err
    }
    return { kind: 'error' }
  } finally {
    cleanupTurn()
    releaseAgent()
  }
}
