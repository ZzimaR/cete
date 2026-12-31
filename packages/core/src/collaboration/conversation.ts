import { randomUUID } from 'node:crypto'
import { formatQuotedContext, sanitizeQuotes } from '@cete/contracts/quote.ts'
import { historyTarget } from '@cete/contracts/sessions/catalog.ts'
import { inAddressedOrder } from '@cete/contracts/sessions/reply-group.ts'
import { roomTurns, settings, withinLimits } from '@cete/contracts/settings.ts'
import { planRoomReply, type ReplyOrder } from '@cete/contracts/speaker-plan.ts'
import {
  DEFAULT_ROOM_MODE, type BotRecord, type CeteStreamEvent, type DispatchMode,
  type MessageQuote, type MessageRecord, type OutgoingMessage, type RoomMode,
} from '@cete/contracts/types.ts'
import type { ResolvedCeteConfig } from '../config.ts'
import { buildAttachmentContext, resolveAttachments } from '../context/attachments.ts'
import { CeteError, errorMessage } from '../errors.ts'
import type { BackgroundTasks } from '../tasks/background.ts'
import { taskCommandReply } from '../tasks/commands.ts'
import { MAX_DM_CALLS_PER_RUN, type CollaborationContext } from '../tasks/executor.ts'
import { executeSpeakerTurn, type SpeakerRun, type SpeakerServices } from '../turns/speaker.ts'
import type { ToolCatalog } from '../turns/tool-catalog.ts'
import { openingTurns, planRoomContinuation, takeTurns, type QueuedTurn } from './room-queue.ts'
import { extractExplicitRoomMentions, isCoordinatorAssignment, reviewAssignment, routeRoomSpeakers, validateSequence } from './router.ts'
import type { CollaborationService } from './service.ts'

interface ActiveRun {
  sessionId?: string
  afterDispatch?: () => void
  runId: string
  botId: string
  controller: AbortController
  startedAtMs: number
}

export interface AskOptions {
  sessionId?: string
  botIdOrName: string
  text: string
  attachmentIds?: string[]
  files?: string[]
  timeoutSec?: number
  roomMode?: RoomMode
  maxTurns?: number
  /** When true in a room, dispatch targeted/assigned specialists as background async tasks and return immediately. */
  asyncDispatch?: boolean
  dispatchMode?: DispatchMode
  reviewReworks?: number
  /** Overrides the order read from the message when several members are mentioned. */
  replyOrder?: ReplyOrder
  signal?: AbortSignal
  onEvent?: (event: CeteStreamEvent) => void
  /** Explicit skill IDs invoked by the user via /skill picker. */
  explicitSkillIds?: string[]
  /** Optional quoted message reference attached to the user's message. */
  replyTo?: MessageQuote
  /** Further passages quoted by the same message. */
  moreQuotes?: MessageQuote[]
  /** Breakpoint resume: retry/continue starting from this aborted or failed bot message without re-running earlier speakers. */
  resumeFromMessageId?: string
  /** Internal: attribution when a message is sent by another Bot via cete_dm. */
  dmFrom?: { id: string; name: string; color: string; avatar?: string }
  /** Internal: active DM call stack for cycle/depth prevention. */
  dmCallStack?: string[]
  /** A scheduled prompt is not a new user statement. */
  scheduled?: boolean
  /** Nobody wrote this message. It tells the agent how its background command ended. */
  finishedCommand?: MessageRecord['finishedCommand']
}

export interface AskResult {
  sessionId?: string
  runId: string
  target: BotRecord
  userMessage: MessageRecord
  replies: MessageRecord[]
}

interface ConversationHost {
  services: SpeakerServices
  background: BackgroundTasks
  collaboration: CollaborationService
  catalog: ToolCatalog
  getConfig(): ResolvedCeteConfig
  isDisposed(): boolean
}

/** One accepted request, before anything is written to the conversation. */
interface Request {
  runId: string
  sessionId?: string
  target: BotRecord
  /** Room members, or the target itself in a direct message. */
  members: BotRecord[]
  coordinator?: BotRecord
  roomMode: RoomMode
  dispatch: DispatchMode
  review?: ReturnType<typeof reviewAssignment>
  text: string
  attachments: ReturnType<typeof resolveAttachments>
  options: AskOptions
  cfg: ResolvedCeteConfig
  signal: AbortSignal
  emit: (event: CeteStreamEvent) => void
}

/** Who speaks first, about what, and what came before. */
interface Opening {
  userMessage: MessageRecord
  taskContent: string
  speakers: BotRecord[]
  queue: QueuedTurn[]
  pendingSynthesis: boolean
  excluded?: ReadonlySet<BotRecord>
  resume?: { messageId: string; history: MessageRecord[]; context: MessageRecord['resumeContext'] }
}

/** Foreground conversations: one message in, one or more members answering. */
export class ConversationRuns {
  private readonly host: ConversationHost
  private readonly active = new Map<string, ActiveRun>()

  constructor(host: ConversationHost) {
    this.host = host
  }

  get count(): number {
    return this.active.size
  }

  speakingBots(): string[] {
    return [...this.active.values()].map(run => run.botId)
  }

  find(botId: string, sessionId?: string, exactSession = false): ActiveRun | undefined {
    for (const run of this.active.values()) {
      if (run.botId !== botId) continue
      if (exactSession) {
        if (run.sessionId === sessionId) return run
      } else if (sessionId === undefined || run.sessionId === sessionId) {
        return run
      }
    }
    return undefined
  }

  cancel(runId: string): boolean {
    const run = this.active.get(runId)
    if (!run) return false
    run.controller.abort(new CeteError('Run cancelled by user.', 'CETE_ABORTED'))
    return true
  }

  dispose(): void {
    for (const run of this.active.values()) {
      run.controller.abort(new CeteError('Plugin unloaded.', 'CETE_ABORTED'))
    }
    this.active.clear()
  }

  /** Wake a finished chain only after the conversation that started it has dispatched every sibling. */
  afterDispatch(chainId: string | undefined, wake: () => void): void {
    // A fast worker may finish before the coordinator dispatches its siblings.
    const run = chainId && this.active.get(chainId)
    if (!run) return wake()
    const previous = run.afterDispatch
    run.afterDispatch = () => {
      previous?.()
      wake()
    }
  }

  async ask(options: AskOptions): Promise<AskResult> {
    if (options.signal?.aborted) {
      throw new CeteError('Run cancelled.', 'CETE_ABORTED')
    }
    const { store, maintenance } = this.host.services
    const cfg = this.host.getConfig()
    const targetId = store.requireBot(options.botIdOrName).id
    const sessionId = store.resolveSessionId(targetId, options.sessionId, true)
    const cleanContext = sessionId ? store.getSession(targetId, sessionId).contextMode === 'clean' : false

    const runId = `run-${randomUUID().slice(0, 10)}`
    // Between these two events a failure must also reach the listener.
    let started = false
    let eventSeq = 0
    let reportedEventError = false
    const emit = (event: CeteStreamEvent): void => {
      if (event.type === 'run-start') started = true
      if (event.type === 'run-done') started = false
      try {
        options.onEvent?.(sessionId ? { ...event, targetId, sessionId, eventSeq: ++eventSeq } : event)
      } catch (error) {
        if (reportedEventError) return
        reportedEventError = true
        console.warn('[cete] run event callback failed', runId, event.type, error instanceof Error ? error.name : 'unknown')
      }
    }
    const controller = new AbortController()
    const onParentAbort = (): void => {
      controller.abort(options.signal?.reason ?? new CeteError('Operation cancelled.', 'CETE_ABORTED'))
    }

    const conversation = store.claimRun(historyTarget(targetId, sessionId))
    try {
      const target = store.requireBot(targetId)
      const resumeMessageId = String(options.resumeFromMessageId || '').trim()
      const text = String(options.text || '').trim()
      const attachments = resolveAttachments(store, options.attachmentIds, options.files, cfg.maxAttachmentMb)
      if (!resumeMessageId && !text && attachments.length === 0) {
        throw new CeteError('Message text and attachments cannot both be empty.', 'CETE_INVALID_ARGS')
      }
      if (options.signal) {
        if (options.signal.aborted) onParentAbort()
        else options.signal.addEventListener('abort', onParentAbort, { once: true })
      }
      controller.signal.throwIfAborted()
      this.active.set(runId, { runId, sessionId, botId: target.id, controller, startedAtMs: Date.now() })

      const request = this.readRequest({ runId, sessionId, target, text, attachments, options, cfg, signal: controller.signal, emit })
      let opening: Opening
      if (resumeMessageId) {
        opening = this.resume(request, resumeMessageId)
      } else {
        const accepted = await this.open(request)
        if ('reply' in accepted) {
          const { userMessage, reply } = accepted
          emit({ type: 'bot-done', runId, botId: reply.senderId!, message: reply })
          emit({ type: 'run-done', runId, replies: [reply] })
          return { runId, ...(sessionId ? { sessionId } : {}), target, userMessage, replies: [reply] }
        }
        opening = accepted
      }

      const replies = await this.takeAllTurns(request, opening, cleanContext, conversation.removePassedReply)
      emit({ type: 'run-done', runId, replies })
      // Fire-and-forget async memory extraction (aggregated once per run, never blocks reply delivery).
      // Skip if an Agent speaker already invoked a cete_memory_* write tool during this run to avoid duplicate suggestions.
      const agentHandledMemory = replies.some(r =>
        r.steps?.some(st =>
          st.status === 'done'
          && (st.name === 'cete_memory_save' || st.name === 'cete_memory_update' || st.name === 'cete_memory_forget'),
        ),
      )
      if (!cleanContext && !options.scheduled && !options.dmFrom && !agentHandledMemory && replies.some(r => r.status === 'done')) {
        void maintenance.extractMemoriesForRun(target, opening.userMessage, replies, { sessionId })
      }
      return { runId, ...(sessionId ? { sessionId } : {}), target, userMessage: opening.userMessage, replies }
    } catch (err) {
      if (started) emit({ type: 'run-error', runId, error: errorMessage(err) })
      throw err
    } finally {
      options.signal?.removeEventListener('abort', onParentAbort)
      const afterDispatch = this.active.get(runId)?.afterDispatch
      this.active.delete(runId)
      conversation.release()
      if (!this.host.isDisposed()) afterDispatch?.()
    }
  }

  /** Send a queued message to background members while its conversation is still busy. */
  dispatchDuringRun(room: BotRecord, members: BotRecord[], item: OutgoingMessage) {
    const { store } = this.host.services
    const attachments = resolveAttachments(store, item.attachmentIds, undefined, this.host.getConfig().maxAttachmentMb)
    const message = store.appendMessage(historyTarget(room.id, item.sessionId), {
      role: 'user', text: item.text, attachments, explicitSkillIds: item.explicitSkillIds,
      ...sanitizeQuotes(item), status: 'done',
    })
    const coordinator = room.roomMode === 'coordinator' ? store.requireBot(room.memberIds[0]!) : undefined
    this.host.background.dispatchToMembers(room, `run-${randomUUID().slice(0, 10)}`, 'parallel', members, this.taskContent(message), message.id, coordinator, item.sessionId)
  }

  /** Check the mode, members and assignment before the user message is saved. */
  private readRequest(input: Omit<Request, 'members' | 'coordinator' | 'roomMode' | 'dispatch' | 'review'>): Request {
    const { target, text, options } = input
    const room = target.kind === 'room'
    const members = room ? this.roomMembers(target) : [target]
    const dispatch = options.dispatchMode ?? (options.asyncDispatch ? 'parallel' : 'chat')
    const review = dispatch === 'review' ? reviewAssignment(text, room ? members : [], options.reviewReworks) : undefined
    if (dispatch === 'sequence') validateSequence(text, members)
    const roomMode: RoomMode = room
      ? (dispatch === 'coordinator' ? 'coordinator' : options.roomMode ?? target.roomMode ?? DEFAULT_ROOM_MODE)
      : 'once'
    return { ...input, members, dispatch, review, roomMode, coordinator: room && roomMode === 'coordinator' ? members[0] : undefined }
  }

  private roomMembers(room: BotRecord): BotRecord[] {
    const members = room.memberIds
      .map(id => this.host.services.store.getBot(id))
      .filter((b): b is BotRecord => Boolean(b && b.kind === 'bot'))
    if (members.length === 0) {
      throw new CeteError(
        `Room "${room.name}" has no member bots. Add bots to the room first.`,
        'CETE_INVALID_ARGS',
      )
    }
    return members
  }

  private taskContent(message: MessageRecord): string {
    const attachments = message.attachments ?? []
    return [
      formatQuotedContext(message),
      message.text,
      attachments.length ? buildAttachmentContext(this.host.services.store, attachments) : '',
    ].filter(Boolean).join('\n\n')
  }

  /** Continue from a stopped or failed reply without re-running earlier speakers. */
  private resume({ runId, sessionId, target, members, coordinator, emit }: Request, messageId: string): Opening {
    const { store } = this.host.services
    const checkpoint = store.getResumeContext(historyTarget(target.id, sessionId), messageId)
    const { failedMsg, prevUser, preceding } = checkpoint
    const excluded = target.kind === 'room' ? planRoomReply(prevUser.text, members).excluded : undefined
    const speaker = target.kind === 'room'
      ? members.find(m => m.id === failedMsg.senderId && !excluded?.has(m))
      : target
    if (!speaker || speaker.kind !== 'bot') {
      throw new CeteError('原发言人已无法参与本轮对话，请重新指定成员。', 'CETE_NOT_FOUND')
    }
    const opening: Opening = {
      userMessage: prevUser, excluded,
      taskContent: this.taskContent(prevUser),
      speakers: [speaker],
      queue: [{
        bot: speaker,
        objective: failedMsg.handoffObjective,
        ...(failedMsg.replyToBotId && failedMsg.replyToBotName
          ? { replyTo: { id: failedMsg.replyToBotId, name: failedMsg.replyToBotName } }
          : {}),
        round: failedMsg.round ?? 1,
        ...(failedMsg.together ? { together: failedMsg.together } : {}),
      }],
      pendingSynthesis: !!coordinator && speaker.id !== coordinator.id,
      resume: { messageId, history: preceding, context: checkpoint.resumeContext },
    }
    emit({ type: 'run-start', runId, botId: target.id, userMessage: prevUser })
    return opening
  }

  /** Save the user message, then choose the speakers or hand the work to background tasks. */
  private async open(request: Request): Promise<Opening | { userMessage: MessageRecord; reply: MessageRecord }> {
    const { runId, sessionId, target, review, text, attachments, options, signal, emit } = request
    const plan = target.kind === 'room' ? planRoomReply(text, request.members, options.replyOrder) : undefined
    if (plan && request.dispatch === 'chat' && plan.excluded.size === request.members.length) {
      throw new CeteError('所有群成员都被排除了，请至少保留一位成员回复。', 'CETE_INVALID_ARGS')
    }
    const skills = [...new Set((options.explicitSkillIds ?? []).map(s => String(s).trim()).filter(Boolean))]
    const userMessage = this.host.services.store.appendMessage(historyTarget(target.id, sessionId), {
      role: 'user',
      text,
      attachments,
      ...(skills.length > 0 ? { explicitSkillIds: skills } : {}),
      ...sanitizeQuotes(options),
      ...(options.dmFrom ? {
        dmFromBotId: options.dmFrom.id,
        dmFromBotName: options.dmFrom.name,
        dmFromColor: options.dmFrom.color,
        ...(options.dmFrom.avatar ? { dmFromAvatar: options.dmFrom.avatar } : {}),
      } : {}),
      // The origin keeps the text out of memories and quotes of the user.
      ...(options.finishedCommand ? { finishedCommand: options.finishedCommand, dmFromBotId: target.id } : {}),
      status: 'done',
    })
    emit({ type: 'run-start', runId, botId: target.id, userMessage })

    const hostToolNames = new Set(this.host.catalog.list().map(t => t.name))
    signal.throwIfAborted()
    const mentions = target.kind === 'room' ? extractExplicitRoomMentions(text, request.members) : []
    const { speakers, stages } = plan ? await this.chooseSpeakers(request, mentions, hostToolNames, plan)
      : { speakers: [target], stages: [[target]] }
    if (signal.aborted) throw new CeteError('Run cancelled.', 'CETE_ABORTED')
    const taskContent = this.taskContent(review ? { ...userMessage, text: review.objective } : userMessage)
    const reply = this.handOver(request, userMessage, taskContent, speakers, mentions)
    return reply ? { userMessage, reply }
      : { userMessage, taskContent, speakers, queue: openingTurns(stages), pendingSynthesis: false,
        excluded: request.dispatch === 'chat' ? plan?.excluded : undefined }
  }

  /** Members in one stage answer together. Stages answer in turn. */
  private async chooseSpeakers(
    { sessionId, target, members, roomMode, dispatch, review, text, cfg, signal }: Request,
    mentions: BotRecord[], hostToolNames: ReadonlySet<string>,
    { stages: planned, excluded }: ReturnType<typeof planRoomReply<BotRecord>>,
  ): Promise<{ speakers: BotRecord[]; stages: BotRecord[][] }> {
    // The user's own choice of speakers. A router could return fewer and drop someone silently.
    const addressed = [...new Set(planned.flat())]
    const together = (speakers: BotRecord[]) => ({ speakers, stages: [speakers] })
    const inPlannedOrder = (speakers: BotRecord[]) => ({ speakers, stages: planned.length ? planned : [speakers] })
    if (review) return inPlannedOrder([review.owner])
    if (dispatch === 'coordinator') return together([members[0]!])
    if (addressed.length) return inPlannedOrder(addressed)
    if (roomMode === 'coordinator' && !mentions.length) return together([members[0]!])
    if (roomMode === 'relay' || mentions.length) {
      // Both semantic routing and the local fallback must respect the same exclusions.
      const eligible = (bot: BotRecord) => dispatch !== 'chat' || !excluded.has(bot)
      return together(await routeRoomSpeakers(
        this.host.services, target, members.filter(eligible), text, hostToolNames, cfg, signal, mentions.filter(eligible), sessionId,
      ))
    }
    // Independent first views, then a discussion. Single-round members answer in turn.
    return { speakers: members, stages: roomMode === 'roundtable' ? [members] : members.map(member => [member]) }
  }

  /** Reviews, task commands and background dispatch get an acknowledgement instead of a conversation. */
  private handOver(
    { runId, sessionId, target, coordinator, dispatch, review, text }: Request,
    userMessage: MessageRecord, taskContent: string, speakers: BotRecord[], mentions: BotRecord[],
  ): MessageRecord | undefined {
    const { background, collaboration, services: { tasks } } = this.host
    if (review) {
      const task = background.dispatch({
        ownerIdOrName: review.owner.id, reviewText: review.objective, reviewerId: review.reviewer.id, reviewReworks: review.limit,
        requestMessageId: userMessage.id,
        conversationId: target.id, sessionId, chainId: runId, postResultToConversation: true,
        objective: taskContent,
      })
      return background.acknowledge(target, review.owner,
        `**[交付验收]** @${review.owner.name} 执行，@${review.reviewer.name} 只读验收，最多返工 ${review.limit} 次。任务 \`${task.id}\``, sessionId)
    }
    if (target.kind !== 'room') return
    const recipient = mentions[0]
    if (recipient && mentions.length === 1 && dispatch === 'chat'
      && text.trimStart().toLowerCase().startsWith('@' + recipient.name.toLowerCase())) {
      const reply = taskCommandReply({ tasks, background, collaboration }, target.id, recipient, text, taskContent, sessionId)
      return reply ? background.acknowledge(target, recipient, reply, sessionId) : undefined
    }
    if (dispatch === 'parallel' || dispatch === 'sequence') {
      return background.dispatchToMembers(target, runId, dispatch, speakers, taskContent, userMessage.id, coordinator, sessionId)
    }
  }

  private collaborationContext({ runId, sessionId, target, members, emit }: Request, cleanContext: boolean): CollaborationContext {
    return {
      ...(target.kind === 'room' ? { chainId: runId, room: target } : {}),
      conversationId: target.id, sessionId, cleanContext,
      conversationName: target.name,
      peers: target.kind === 'room' ? members
        : this.host.services.store.listBots().filter(b => b.kind === 'bot' && b.id !== target.id),
      dmBudget: { remaining: MAX_DM_CALLS_PER_RUN },
      onDmActivity: (botId, senderName, active) => {
        emit({ type: 'dm-activity', runId, botId, senderName, active })
      },
    }
  }

  /** Let members speak until the queue is empty, everyone passes or the turn limit is reached. */
  private async takeAllTurns(
    request: Request, opening: Opening, cleanContext: boolean, removePassedReply: SpeakerRun['removePassedReply'],
  ): Promise<MessageRecord[]> {
    // A handoff, private consultation or final summary uses the same roster as the opening reply.
    const { excluded } = opening
    if (excluded?.size) request = {
      ...request,
      members: request.members.filter(member => !excluded.has(member)),
      coordinator: request.coordinator && excluded.has(request.coordinator) ? undefined : request.coordinator,
    }
    const { runId, target, options, cfg, signal, emit } = request
    const { userMessage, speakers, queue, resume } = opening
    const direct = request.dispatch === 'chat' && !!request.coordinator && speakers.length === 1 &&
      speakers[0]?.id === request.coordinator.id && isCoordinatorAssignment(userMessage.text, request.coordinator, request.members)
    const roomMode = direct ? 'once' : request.roomMode
    const coordinator = direct ? undefined : request.coordinator
    // A direct reply has no other member eligible for consultation, handoff or background dispatch.
    const collabContext = this.collaborationContext(direct ? { ...request, members: speakers } : request, cleanContext)
    if (direct) collabContext.directAssignment = true
    const room = target.kind === 'room'
    const maxTurns = room ? withinLimits(options.maxTurns ?? target.maxTurns, roomTurns) : 1
    const replies: MessageRecord[] = []
    const run: SpeakerRun = {
      runId, target, userMessage, originalTaskContent: opening.taskContent, options, cfg, signal, emit,
      turnTimeoutSec: withinLimits(options.timeoutSec || target.timeoutSec || cfg.defaultTimeoutSec, settings.defaultTimeoutSec),
      roomMode, initialSpeakers: speakers, maxTurns, coordinatorBot: coordinator,
      collabContext,
      hostToolNames: new Set(this.host.catalog.list().map(t => t.name)), replies,
      resumeHistory: resume?.history, removePassedReply,
      resumeContext: resume?.context ?? { userMessageId: userMessage.id, beforeSeq: userMessage.seq + 1 },
    }
    let pendingSynthesis = !direct && opening.pendingSynthesis
    let turnsExecuted = 0
    let consecutivePasses = 0

    while (queue.length > 0 && turnsExecuted < maxTurns) {
      if (signal.aborted) {
        throw new CeteError('Run cancelled.', 'CETE_ABORTED')
      }
      // Usually one member. Several when the user addressed them together.
      const turns = takeTurns(queue, maxTurns - turnsExecuted)
      const firstTurn = turnsExecuted + 1
      turnsExecuted += turns.length

      const replacesMessageId = firstTurn === 1 ? resume?.messageId : undefined
      const active = new Set(turns.map(turn => turn.bot.id))
      const emitQueueUpdate = (): void => {
        if (!room) return
        emit({
          type: 'queue-update',
          runId,
          currentBotId: [...active][0] ?? turns[0]!.bot.id,
          ...(turns.length > 1 ? { activeBotIds: [...active] } : {}),
          queuedBotIds: queue.map(q => q.bot.id),
          turnIndex: turnsExecuted,
          maxTurns,
        })
      }
      emitQueueUpdate()

      const repliesBefore = replies.length
      // Wait for everyone. One failure must not discard what the others are writing.
      const results = await Promise.allSettled(turns.map(async (item, index) => {
        try {
          return await executeSpeakerTurn(this.host.services, run, item, firstTurn + index, queue, replacesMessageId)
        } finally {
          active.delete(item.bot.id)
          if (active.size) emitQueueUpdate()
        }
      }))
      if (turns.length > 1) replies.push(...inAddressedOrder(replies.splice(repliesBefore)))
      const outcomes = results.map(result => {
        if (result.status === 'rejected') throw result.reason
        return result.value
      })
      if (!room) continue

      for (const outcome of outcomes) {
        if (outcome.kind === 'pass') consecutivePasses += 1
        else if (outcome.kind === 'reply') consecutivePasses = 0
      }
      if (consecutivePasses >= speakers.length) break
      for (const [index, item] of turns.entries()) {
        const next = planRoomContinuation({
          mode: roomMode,
          current: item,
          queue,
          initialSpeakers: speakers,
          turnsRemaining: maxTurns - turnsExecuted,
          coordinator,
          pendingSynthesis,
          outcome: outcomes[index]!,
        })
        pendingSynthesis = next.pendingSynthesis
        if (!next.added.length) continue
        queue.push(...next.added)
        emitQueueUpdate()
      }
    }
    return replies
  }
}
