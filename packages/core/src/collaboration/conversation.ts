import { randomUUID } from 'node:crypto'
import { notice } from '@cete/contracts/notice.ts'
import { formatQuotedContext, sanitizeQuotes } from '@cete/contracts/quote.ts'
import { historyTarget } from '@cete/contracts/sessions/catalog.ts'
import { inAddressedOrder } from '@cete/contracts/sessions/reply-group.ts'
import { roomTurns, settings, withinLimits } from '@cete/contracts/settings.ts'
import { planRoomReply, type ReplyOrder } from '@cete/contracts/speaker-plan.ts'
import {
  DISPATCH_MODES, type BotRecord, type CeteStreamEvent, type DispatchMode,
  type MessageQuote, type MessageRecord, type OutgoingMessage,
} from '@cete/contracts/types.ts'
import type { ResolvedCeteConfig } from '../config.ts'
import { buildAttachmentContext, resolveAttachments } from '../context/attachments.ts'
import { CeteError, errorMessage } from '../errors.ts'
import type { BackgroundTasks } from '../tasks/background.ts'
import { parseTaskCommand, taskCommandReply } from '../tasks/commands.ts'
import { MAX_DM_CALLS_PER_RUN, type CollaborationContext } from '../tasks/executor.ts'
import { executeSpeakerTurn, type SpeakerRun, type SpeakerServices } from '../turns/speaker.ts'
import type { ToolCatalog } from '../turns/tool-catalog.ts'
import { openingTurns, takeTurns, type QueuedTurn } from './room-queue.ts'
import { isSoloAssignment, reviewAssignment, routeRoomSpeakers, validateSequence } from './router.ts'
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
    // A fast worker may finish before the requester dispatches its siblings.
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

      const replies = await this.takeAllTurns(request, opening, cleanContext)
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
    this.host.collaboration.requireDispatchAllowed(room, item.sessionId)
    const { excluded } = planRoomReply(item.text, members)
    const recipients = members.filter(member => !excluded.has(member))
    if (!recipients.length) throw new CeteError('所有群成员都被排除了，请至少保留一位成员回复。', 'CETE_INVALID_ARGS')
    const { store } = this.host.services
    const attachments = resolveAttachments(store, item.attachmentIds, undefined, this.host.getConfig().maxAttachmentMb)
    const message = store.appendMessage(historyTarget(room.id, item.sessionId), {
      role: 'user', text: item.text, attachments, explicitSkillIds: item.explicitSkillIds,
      ...sanitizeQuotes(item), status: 'done',
    })
    this.host.services.maintenance.reviseProjectEvidence(room, item.sessionId, message)
    this.host.background.dispatchToMembers(room, `run-${randomUUID().slice(0, 10)}`, 'parallel', recipients, this.taskContent(message), message.id, item.sessionId)
  }

  /** Check the mode, members and assignment before the user message is saved. */
  private readRequest(input: Omit<Request, 'members' | 'dispatch' | 'review'>): Request {
    const { target, text, options } = input
    const room = target.kind === 'room'
    const members = room ? this.roomMembers(target) : [target]
    const requested = options.dispatchMode ?? (options.asyncDispatch ? 'parallel' : 'chat')
    const dispatch = DISPATCH_MODES.includes(requested) ? requested : 'chat'
    if (room && dispatch !== 'chat' && !options.resumeFromMessageId?.trim()) this.host.collaboration.requireDispatchAllowed(target, input.sessionId)
    const review = dispatch === 'review' ? reviewAssignment(text, room ? members : [], options.reviewReworks) : undefined
    if (dispatch === 'sequence') validateSequence(text, members)
    return { ...input, members, dispatch, review }
  }

  private roomMembers(room: BotRecord): BotRecord[] {
    const members = this.host.services.store.roomMembers(room)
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
  private resume({ runId, sessionId, target, members, emit }: Request, messageId: string): Opening {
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
      resume: { messageId, history: preceding, context: checkpoint.resumeContext },
    }
    emit({ type: 'run-start', runId, botId: target.id, userMessage: prevUser })
    return opening
  }

  /** Save the user message, then choose the speakers or hand the work to background tasks. */
  private async open(request: Request): Promise<Opening | { userMessage: MessageRecord; reply: MessageRecord }> {
    const { runId, sessionId, target, review, text, attachments, options, signal, emit } = request
    const command = target.kind === 'room' && request.dispatch === 'chat' && !options.dmFrom && !options.scheduled && !options.finishedCommand
      ? parseTaskCommand(text, request.members) : undefined
    const plan = target.kind === 'room' && !command ? planRoomReply(text, request.members, options.replyOrder) : undefined
    if (plan && plan.excluded.size === request.members.length) {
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
    if (!command) this.host.services.maintenance.reviseProjectEvidence(target, sessionId, userMessage)
    emit({ type: 'run-start', runId, botId: target.id, userMessage })

    signal.throwIfAborted()
    if (command) {
      const { background, collaboration, services: { tasks } } = this.host
      if (command.guidance) command.guidance = this.taskContent({ ...userMessage, text: command.guidance })
      const response = taskCommandReply({ tasks, background, collaboration }, target.id, command, sessionId)
      return { userMessage, reply: background.acknowledge(target, command.target, response, sessionId) }
    }
    const hostToolNames = new Set(this.host.catalog.list().map(t => t.name))
    const { speakers, stages } = plan ? await this.chooseSpeakers(request, userMessage, hostToolNames, plan)
      : { speakers: [target], stages: [[target]] }
    if (signal.aborted) throw new CeteError('Run cancelled.', 'CETE_ABORTED')
    // A user can switch to planning while the semantic router is choosing the speakers.
    if (plan && request.dispatch !== 'chat') this.host.collaboration.requireDispatchAllowed(target, sessionId)
    const taskContent = this.taskContent(review ? { ...userMessage, text: review.objective } : userMessage)
    const reply = this.handOver(request, userMessage, taskContent, speakers)
    return reply ? { userMessage, reply }
      : { userMessage, taskContent, speakers, queue: openingTurns(stages),
        excluded: request.dispatch === 'chat' ? plan?.excluded : undefined }
  }

  /** Members in one stage answer together. Stages answer in turn. */
  private async chooseSpeakers(
    { sessionId, target, members, review, cfg, signal }: Request,
    message: MessageRecord, hostToolNames: ReadonlySet<string>,
    { stages: planned, excluded }: ReturnType<typeof planRoomReply<BotRecord>>,
  ): Promise<{ speakers: BotRecord[]; stages: BotRecord[][] }> {
    // The user's own choice of speakers. A router could return fewer and drop someone silently.
    const addressed = [...new Set(planned.flat())]
    const together = (speakers: BotRecord[]) => ({ speakers, stages: [speakers] })
    if (review) return together([review.owner])
    if (addressed.length) return { speakers: addressed, stages: planned }
    // Both semantic routing and the local fallback must respect the same exclusions.
    return together(await routeRoomSpeakers(
      this.host.services, target, members.filter(bot => !excluded.has(bot)), message, hostToolNames, cfg, signal, sessionId,
    ))
  }

  /** Reviews and background dispatch get an acknowledgement instead of a conversation. */
  private handOver(
    { runId, sessionId, target, dispatch, review }: Request,
    userMessage: MessageRecord, taskContent: string, speakers: BotRecord[],
  ): MessageRecord | undefined {
    const { background } = this.host
    if (review) {
      const task = background.dispatch({
        ownerIdOrName: review.owner.id, reviewText: review.objective, reviewerId: review.reviewer.id, reviewReworks: review.limit,
        requestMessageId: userMessage.id,
        conversationId: target.id, sessionId, chainId: runId, postResultToConversation: true,
        objective: taskContent,
      })
      const message = notice('**[Delivery review]** @{worker} will do the work. @{reviewer} will review it read-only. Revision limit {count}. Task `{id}`', {
        worker: review.owner.name, reviewer: review.reviewer.name, count: review.limit, id: task.id,
      })
      return background.acknowledge(target, review.owner, message, sessionId)
    }
    if (target.kind !== 'room') return
    if (dispatch === 'parallel' || dispatch === 'sequence') {
      return background.dispatchToMembers(target, runId, dispatch, speakers, taskContent, userMessage.id, sessionId)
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

  /** Let members speak until the queue is empty or the turn limit is reached. */
  private async takeAllTurns(request: Request, opening: Opening, cleanContext: boolean): Promise<MessageRecord[]> {
    // A handoff or private consultation uses the same roster as the opening reply.
    const { excluded } = opening
    if (excluded?.size) request = {
      ...request,
      members: request.members.filter(member => !excluded.has(member)),
    }
    const { runId, target, options, cfg, signal, emit } = request
    const { userMessage, speakers, queue, resume } = opening
    // A job addressed directly to one agent stays with that agent unless delegation was requested.
    const direct = target.kind === 'room' && request.dispatch === 'chat' && speakers.length === 1 &&
      isSoloAssignment(userMessage.text, speakers[0]!, request.members)
    const collabContext = this.collaborationContext(direct ? { ...request, members: speakers } : request, cleanContext)
    if (target.kind === 'room' && !userMessage.dmFromBotId && !userMessage.dmFromBotName) {
      collabContext.requestMessageId = userMessage.id
    }
    if (direct) collabContext.directAssignment = true
    const room = target.kind === 'room'
    const maxTurns = room ? withinLimits(options.maxTurns ?? target.maxTurns, roomTurns) : 1
    const replies: MessageRecord[] = []
    const run: SpeakerRun = {
      runId, target, userMessage, originalTaskContent: opening.taskContent, options, cfg, signal, emit,
      turnTimeoutSec: withinLimits(options.timeoutSec || target.timeoutSec || cfg.defaultTimeoutSec, settings.defaultTimeoutSec),
      maxTurns,
      collabContext,
      hostToolNames: new Set(this.host.catalog.list().map(t => t.name)), replies,
      resumeHistory: resume?.history,
      resumeContext: resume?.context ?? { userMessageId: userMessage.id, beforeSeq: userMessage.seq + 1 },
    }
    let turnsExecuted = 0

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
      for (const result of results) {
        if (result.status === 'rejected') throw result.reason
        if (!result.value.length) continue
        queue.push(...result.value)
        emitQueueUpdate()
      }
    }
    return replies
  }
}
