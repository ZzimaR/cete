import type { AgentScheduler } from '../execution/scheduler.ts'
import { clip } from '../text.ts'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import type { BotRecord, CollabTaskLiveProgress, CollabTaskRecord, ToolStep } from '@cete/contracts/types.ts'
import type { ResolvedCeteConfig } from '../config.ts'
import { CeteError, errorMessage } from '../errors.ts'
import { MAX_STEER_FOLLOWUPS, type CollaborationContext } from '../tasks/executor.ts'
import type { CeteTaskInboxService } from '../tasks/service.ts'
import type { CeteStore } from '../store.ts'
import { delegationBlock, MAX_DM_DEPTH, type CollaborationTurnTools, type DelegationOptions } from './turn-tools.ts'
import { refreshRoomMember } from './router.ts'
import { describeProgress, type TaskProgress } from '../tasks/progress.ts'
import { canReadTask } from '../tasks/visibility.ts'
import type { DispatchTaskInput } from '../tasks/continuation.ts'
import type { TeammateRunner } from '../turns/teammate.ts'

const MAX_DM_MESSAGE_CHARS = 8_000

function teammate(context: CollaborationContext, input: string) {
  const name = input.replace(/^@+/, '').trim()
  return context.peers.find(m => m.kind === 'bot' && m.id === name)
    ?? context.peers.find(m => m.kind === 'bot' && m.name.toLowerCase() === name.toLowerCase())
}

interface CollaborationServices {
  tasks: CeteTaskInboxService
  store: Pick<CeteStore, 'getBot' | 'listBots' | 'getSession'>
  scheduler: Pick<AgentScheduler, 'tryAcquire'>
  isDisposed(): boolean
  dispatchAsyncTask(input: DispatchTaskInput): CollabTaskRecord
  getTaskLiveProgress(taskId: string): CollabTaskLiveProgress | undefined
  runTeammate: TeammateRunner['run']
}

/** Shared tool actions and per-runtime live consultations. */
export class CollaborationService implements CollaborationTurnTools {
  private readonly consultations = new Map<string, {
    progress: TaskProgress
    signal: AbortSignal
    guidance: string
    rounds: number
  }>()

  private readonly services: CollaborationServices

  constructor(services: CollaborationServices) {
    this.services = services
  }

  getTaskLiveProgress(taskId: string): CollabTaskLiveProgress | undefined {
    const dm = this.consultations.get(taskId)
    if (dm && !dm.signal.aborted) return describeProgress(dm.progress, dm.rounds < MAX_STEER_FOLLOWUPS)
    return this.services.getTaskLiveProgress(taskId)
  }

  steerConsultation(taskId: string, message: string) {
    const dm = this.consultations.get(taskId)
    const text = message.trim()
    if (!dm || dm.signal.aborted || this.services.isDisposed() || dm.rounds >= MAX_STEER_FOLLOWUPS) {
      throw new CeteError('本次协作已结束或无法继续补充，未发送。', 'CETE_INVALID_ARGS')
    }
    if (!text || dm.guidance.length + text.length + 1 > MAX_DM_MESSAGE_CHARS) {
      throw new CeteError('补充要求为空或累计超过长度限制，未发送。', 'CETE_INVALID_ARGS')
    }
    dm.guidance += '\n' + text
    return { taskId, delivered: 'queued' as const }
  }

  hasTaskHistory(context: CollaborationContext) {
    return this.services.tasks.hasPublicTasks(context.conversationId, context.sessionId)
  }

  requireDispatchAllowed(room: BotRecord, sessionId?: string) {
    if (this.services.store.getSession(room.id, sessionId).planMode) {
      throw new CeteError('计划模式下不能使用这个工具。', 'CETE_INVALID_ARGS')
    }
  }

  executeDelegateAsync(
    senderBot: BotRecord,
    rawTargetInput: string,
    rawObjectiveInput: string,
    collabContext: CollaborationContext,
    options?: DelegationOptions,
  ): CollabTaskRecord {
    const rawTarget = rawTargetInput.replace(/^@+/, '').trim()
    if (!rawTarget) {
      throw new CeteError('Target teammate bot is required for async delegation.', 'CETE_INVALID_ARGS')
    }
    const targetBot = teammate(collabContext, rawTarget)
    if (!targetBot) {
      throw new CeteError(
        collabContext.room
          ? `Cannot delegate to "${rawTarget}": only teammate bots in room "${collabContext.room.name}" can be assigned.`
          : `Cannot delegate to "${rawTarget}": teammate bot not found in this workspace.`,
        'CETE_INVALID_ARGS',
      )
    }
    const blocked = delegationBlock(senderBot, collabContext)
    if (blocked) throw new CeteError(blocked, 'CETE_INVALID_ARGS')
    if (targetBot.id === senderBot.id) {
      throw new CeteError('Cannot delegate an async task to yourself.', 'CETE_INVALID_ARGS')
    }
    const reviewer = options?.reviewer === undefined ? undefined : teammate(collabContext, options.reviewer)
    if (options?.reviewer !== undefined && (!collabContext.room || !reviewer || reviewer.id === targetBot.id)) {
      throw new CeteError('Choose a different member of this room to review the delivery.', 'CETE_INVALID_ARGS')
    }
    const shouldNotify = options?.autoNotifyMe ?? Boolean(collabContext.room)
    const existingParent = collabContext.parentTaskId ? this.services.tasks.getTask(collabContext.parentTaskId, true) : undefined
    if (collabContext.room) {
      // A public handoff still belongs to the foreground turn. Existing background work has its own lease.
      if (existingParent?.mode !== 'async') this.requireDispatchAllowed(collabContext.room, collabContext.sessionId)
      refreshRoomMember(this.services.store, collabContext, targetBot, { senderId: senderBot.id, tool: 'cete_delegate_async' })
    }
    // A model cannot grant itself access by naming a hidden task as a dependency.
    for (const id of options?.dependsOnTaskIds ?? []) {
      const source = this.services.tasks.getTask(id.trim(), true)
      if (!source || !canReadTask(source, collabContext, existingParent)) {
        throw new CeteError('Task not found in session.', 'CETE_NOT_FOUND')
      }
    }
    const hopCount = existingParent ? (existingParent.hopCount ?? 0) + 1 : 0
    const task = this.services.dispatchAsyncTask({
      ownerIdOrName: targetBot.id,
      retryOf: options?.retryOf,
      parentRunner: collabContext.parentRunner,
      adaptiveReview: true,
      decision: options?.decision,
      reviewerId: reviewer?.id,
      reviewReworks: options?.reviewReworks,
      // Model-written task briefs cannot supply the user's explicit review directives.
      // The independent reviewer can still plan checks for this specific assignment.
      reviewText: '',
      requestMessageId: collabContext.requestMessageId,
      objective: rawObjectiveInput,
      inspectOnly: options?.inspectOnly,
      firstLineChoices: options?.firstLineChoices,
      requesterId: senderBot.id,
      requesterName: senderBot.name,
      conversationId: collabContext.conversationId, sessionId: collabContext.sessionId,
      conversationName: collabContext.conversationName,
      parentTaskId: collabContext.parentTaskId,
      chainId: collabContext.chainId,
      dependsOnTaskIds: options?.dependsOnTaskIds,
      ...(shouldNotify ? { notifyBotId: senderBot.id, notifyBotName: senderBot.name } : {}),
      hopCount,
      postResultToConversation: true,
    })
    if (collabContext.room && task.notifyBotId === senderBot.id) collabContext.skipStatusPolling = true
    return task
  }

  queryTaskStatusSummary(rawTaskId: string, collabContext: CollaborationContext, field?: unknown, offset: unknown = 0, query?: unknown): string {
    const taskId = rawTaskId.trim()
    const current = (id: string) => this.services.tasks.canReuseResult(id, collabContext.conversationId, collabContext.decisionRefs)
    const stale = 'The room decision behind this delivery has changed or needs checking. Work independently from the current material.'
    if (collabContext.reviewOnly && !collabContext.taskReadIds?.includes(taskId)) return 'Only tasks assigned to this review can be read.'
    const reader = collabContext.parentTaskId ? this.services.tasks.getTask(collabContext.parentTaskId, true) : undefined
    // Reviewed workers also run privately. They can page their assignment and named inputs, never browse history.
    if (collabContext.privateConsultation && (reader?.mode !== 'async' ||
        (taskId !== reader.id && !collabContext.taskReadIds?.includes(taskId)))) {
      return 'Task history is unavailable in a private consultation.'
    }
    const visible = (task: CollabTaskRecord) => canReadTask(task, collabContext, reader, field)
    if (collabContext.freshEvidence && taskId !== collabContext.parentTaskId &&
        !collabContext.taskReadIds?.includes(taskId) && (!taskId || !collabContext.parentTaskId ||
          this.services.tasks.getTask(taskId, true)?.parentTaskId !== collabContext.parentTaskId)) {
      return 'A past delivery cannot prove this conclusion. Check this turn’s material or the named dependencies, or ask the user.'
    }
    if (field !== undefined || query !== undefined) {
      if (!taskId || (field !== 'objective' && field !== 'result') || typeof offset !== 'number') {
        throw new CeteError('Invalid task text request.', 'CETE_INVALID_ARGS')
      }
      const candidate = this.services.tasks.getTask(taskId, true)
      if (!candidate || !visible(candidate)) {
        throw new CeteError('Task not found in session.', 'CETE_NOT_FOUND')
      }
      if (field === 'result' && !current(taskId)) return stale
      if (query !== undefined) {
        return JSON.stringify(this.services.tasks.findText(taskId, collabContext.conversationId, field, offset, query))
      }
      return JSON.stringify(this.services.tasks.readText(taskId, collabContext.conversationId, field, offset, 'model', collabContext.taskReadBudget))
    }
    if (taskId) {
      const task = this.services.tasks.getTask(taskId, 'model')
      if (!task || !visible(task)) return `Task ${taskId} not found.`
      const live = this.getTaskLiveProgress(task.id)
      const parts = [
        `Task ${task.id} (${task.status}${task.terminationReason ? `/${task.terminationReason}` : ''} · ${task.mode}${task.timeoutSec ? ` · stops after ${task.timeoutSec}s without progress` : ''})`,
        `Owner: @${task.ownerName} (requested by @${task.requesterName})`,
        ...(task.question ? ['Waiting for the user: ' + task.question.question] : []),
        ...(task.reviewPhase ? [task.reviewPhase === 'plan' ? 'Planning the review' : 'Submitted, waiting for the review'] : []),
        ...(task.dependsOnTaskIds?.length ? [`Depends on: ${task.dependsOnTaskIds.join(', ')}`] : []),
        ...(task.notifyBotName ? [`Notifies when done: @${task.notifyBotName}`] : []),
        ...(live
          ? [
              `Progress: running for ${Math.max(1, Math.round(live.elapsedMs / 1000))}s, ${live.stepCount} tool calls${live.currentStep ? `, current step: ${live.currentStep}` : ''}${live.previewText ? `\nLatest output: ${live.previewText}` : ''}`,
            ]
          : []),
        `Objective: ${task.objectiveMore ? task.objective + ' (field=objective, offset=0)' : task.objective}`,
      ]
      if (task.result) parts.push(!current(task.id) ? stale : `Result:\n${task.resultMore ? task.result + ' (field=result, offset=0)' : task.result}`)
      if (task.error) parts.push(`Error: ${task.error}`)
      return redactSecrets(parts.join('\n'))
    }
    const recent = this.services.tasks.listTasks({ conversationId: collabContext.conversationId, sessionId: collabContext.sessionId, limit: 8, preview: 'model' }).filter(visible)
    if (recent.length === 0) return 'No collaboration tasks in this session yet.'
    return recent.map(t => {
      const live = this.getTaskLiveProgress(t.id)
      const liveTag = live
        ? ` | live: ${Math.max(1, Math.round(live.elapsedMs / 1000))}s, ${live.stepCount} steps${live.currentStep ? ` (${live.currentStep})` : ''}`
        : ''
      return `- ${t.id} [${t.status}${t.terminationReason ? `/${t.terminationReason}` : ''}/${t.mode}] @${t.requesterName} → @${t.ownerName}: ${clip(redactSecrets(t.objective), 120)}${liveTag}${t.dependsOnTaskIds?.length ? ` (depends on: ${t.dependsOnTaskIds.join(',')})` : ''}${t.result ? !current(t.id) ? ` | ${stale}` : ` | result: ${clip(redactSecrets(t.result), 120)}` : ''}${t.error ? ` | error: ${clip(redactSecrets(t.error), 100)}` : ''}`
    }).join('\n')
  }

  executeRoomHandoff(
    senderBot: BotRecord,
    rawTargetInput: string,
    rawReasonInput: string,
    collabContext: CollaborationContext,
  ): { targetId: string; targetName: string; reason: string } {
    if (!collabContext.room || !collabContext.allowHandoff) {
      throw new CeteError('Public floor handoff is not available in this turn.', 'CETE_INVALID_ARGS')
    }
    const rawTarget = rawTargetInput.replace(/^@+/, '').trim()
    if (!rawTarget) {
      throw new CeteError('Target room teammate is required for handoff.', 'CETE_INVALID_ARGS')
    }
    const peer = teammate(collabContext, rawTarget)
    if (!peer) {
      throw new CeteError(`Cannot hand off to "${rawTarget}": teammate not found in room "${collabContext.room.name}".`, 'CETE_INVALID_ARGS')
    }
    const targetBot = refreshRoomMember(this.services.store, collabContext, peer, { senderId: senderBot.id, tool: 'cete_handoff' })
    if (targetBot.id === senderBot.id) {
      throw new CeteError('Cannot hand off to yourself.', 'CETE_INVALID_ARGS')
    }
    const reason = rawReasonInput.trim() || 'Please continue the reply.'
    collabContext.handoffTargets = collabContext.handoffTargets ?? []
    if (!collabContext.handoffTargets.some(b => b.id === targetBot.id)) {
      collabContext.handoffTargets.push(targetBot)
      collabContext.assignments?.set(targetBot.id, reason)
    }
    return { targetId: targetBot.id, targetName: targetBot.name, reason }
  }

  async executeTeammateDm(
    senderBot: BotRecord,
    rawTargetInput: string,
    rawMessageInput: string,
    collabContext: CollaborationContext,
    cfg: ResolvedCeteConfig,
    signal: AbortSignal,
    dmCallStack: string[],
  ): Promise<{ targetId: string; targetName: string; reply: string; reasoning?: string; steps?: ToolStep[] }> {
    const rawTarget = rawTargetInput.replace(/^@+/, '').trim()
    if (!rawTarget) {
      throw new CeteError('Target teammate bot is required.', 'CETE_INVALID_ARGS')
    }
    if (dmCallStack.length >= MAX_DM_DEPTH) {
      throw new CeteError('DM recursion depth limit reached.', 'CETE_INVALID_ARGS')
    }
    if (collabContext.dmBudget.remaining <= 0) {
      throw new CeteError('DM call budget exhausted for this run.', 'CETE_INVALID_ARGS')
    }

    const peer = teammate(collabContext, rawTarget)
    if (!peer) {
      if (collabContext.room && (rawTarget === collabContext.room.id || rawTarget.toLowerCase() === collabContext.room.name.toLowerCase())) {
        throw new CeteError(
          `Cannot DM "${collabContext.room.name}" because it is a room. Mention teammates in the room or DM a room member.`,
          'CETE_INVALID_ARGS',
        )
      }
      const maybeRoom = this.services.store.getBot(rawTarget)
      if (maybeRoom?.kind === 'room') {
        throw new CeteError(
          `Cannot DM "${maybeRoom.name}" because it is a room. Choose a teammate Bot instead.`,
          'CETE_INVALID_ARGS',
        )
      }
      throw new CeteError(
        collabContext.room
          ? `Cannot DM "${rawTarget}": only teammate bots in room "${collabContext.room.name}" can be DMed.`
          : `Cannot DM "${rawTarget}": teammate bot not found in this workspace.`,
        'CETE_INVALID_ARGS',
      )
    }
    const contact = { senderId: senderBot.id, tool: 'cete_dm' } as const
    let targetBot = refreshRoomMember(this.services.store, collabContext, peer, contact)
    if (targetBot.id === senderBot.id) {
      throw new CeteError('Cannot send a DM to yourself.', 'CETE_INVALID_ARGS')
    }
    if (dmCallStack.includes(targetBot.id)) {
      throw new CeteError(`DM cycle detected: "${targetBot.name}" is already waiting in the current DM chain.`, 'CETE_INVALID_ARGS')
    }

    const dmText = rawMessageInput.trim()
    if (!dmText) {
      throw new CeteError('DM message cannot be empty.', 'CETE_INVALID_ARGS')
    }
    if (dmText.length > MAX_DM_MESSAGE_CHARS) {
      throw new CeteError(`DM message exceeds ${MAX_DM_MESSAGE_CHARS} character limit.`, 'CETE_INVALID_ARGS')
    }

    collabContext.dmBudget.remaining -= 1
    const releaseAgent = this.services.scheduler.tryAcquire(targetBot)
    if (!releaseAgent) return {
      targetId: targetBot.id, targetName: targetBot.name,
      reply: 'This teammate is busy, so the consultation was not delivered. Use a background task if it can wait.',
    }
    let syncTask: CollabTaskRecord | undefined
    try {
      syncTask = this.services.tasks.createTask({
        parentTaskId: collabContext.parentTaskId,
        conversationId: collabContext.conversationId, sessionId: collabContext.sessionId,
        conversationName: collabContext.conversationName,
        requesterId: senderBot.id,
        requesterName: senderBot.name,
        ownerId: targetBot.id,
        ownerName: targetBot.name,
        objective: dmText,
        mode: 'sync',
      })
      this.services.tasks.markRunning(syncTask.id)
    } catch {}

    const childCollab: CollaborationContext = {
      ...collabContext,
      parentTaskId: syncTask?.id,
    }
    try {
      const now = Date.now()
      const progress: TaskProgress = { startedAtMs: now, lastActivityAtMs: now, stepCount: 0, recentSteps: [], previewText: '' }
      const dm = { progress, signal, guidance: '', rounds: 0 }
      if (syncTask) this.consultations.set(syncTask.id, dm)
      collabContext.onDmActivity?.(targetBot.id, senderBot.name, true)
      const run = (prompt: string) => this.services.runTeammate(
        senderBot, targetBot, prompt, childCollab, cfg, signal,
        [...dmCallStack, targetBot.id], { progress },
      )
      let dmOut = await run(dmText)
      // Keep the same scheduler slot until the requester receives the revised answer.
      let applied = ''
      while (dm.guidance !== applied) {
        signal.throwIfAborted()
        targetBot = refreshRoomMember(this.services.store, childCollab, targetBot, contact)
        applied = dm.guidance
        dm.rounds++
        const revised = await run([
          'Original request:', dmText,
          'Result so far:', clip(dmOut.text, 4000),
          'User follow-up:', applied,
          'Carry out the follow-up and return the complete updated result.',
        ].join('\n'))
        dmOut = { ...revised, steps: [...(dmOut.steps ?? []), ...(revised.steps ?? [])] }
      }
      if (syncTask) {
        try { this.services.tasks.markCompleted(syncTask.id, dmOut.text) } catch {}
      }
      return {
        targetId: targetBot.id,
        targetName: targetBot.name,
        reply: dmOut.text,
        ...(dmOut.reasoning ? { reasoning: dmOut.reasoning } : {}),
        ...(dmOut.steps && dmOut.steps.length > 0 ? { steps: dmOut.steps } : {}),
      }
    } catch (err) {
      if (syncTask) {
        try { this.services.tasks.markFailed(syncTask.id, errorMessage(err)) } catch {}
      }
      throw err
    } finally {
      if (syncTask) this.consultations.delete(syncTask.id)
      releaseAgent()
      collabContext.onDmActivity?.(targetBot.id, senderBot.name, false)
    }
  }
}
