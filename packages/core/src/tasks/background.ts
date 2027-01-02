import { randomUUID } from 'node:crypto'
import { formatNotice, notice, type Notice } from '@cete/contracts/notice.ts'
import { historyTarget } from '@cete/contracts/sessions/catalog.ts'
import type { BotRecord, CollabTaskRecord, MessageRecord } from '@cete/contracts/types.ts'
import { validateTaskConstraints } from '../collaboration/turn-tools.ts'
import type { ResolvedCeteConfig } from '../config.ts'
import { reviewWorkspace } from '../context/workspace.ts'
import { CeteError } from '../errors.ts'
import type { AgentScheduler } from '../execution/scheduler.ts'
import type { CeteMemoryService } from '../memory/service.ts'
import type { CeteStore } from '../store.ts'
import { ROOM_REVIEW, planAcceptance, roomCriteria, withFirstLineChoices, type AcceptancePolicy } from './acceptance.ts'
import { continueTaskChain, enqueueSummary, type DispatchTaskInput } from './continuation.ts'
import { parseChecks, requireCommandSupport } from './delivery-audit.ts'
import { resumeAssignment } from './decisions.ts'
import { retryTaskDeliveries } from './delivery.ts'
import { MAX_ASYNC_HOPS, type TaskExecutor, type TaskVerifier } from './executor.ts'
import { cascadeFailDependents, deliverTaskNotice, reportTaskError } from './lifecycle.ts'
import { parseAnswer } from './questions.ts'
import type { CeteTaskInboxService } from './service.ts'

interface BackgroundHost {
  tasks: CeteTaskInboxService
  store: CeteStore
  memory: CeteMemoryService
  scheduler: AgentScheduler
  executor: TaskExecutor
  getConfig(): ResolvedCeteConfig
  isDisposed(): boolean
  canLearn(): boolean
  runningStudios(): string[]
  advanceStudio(chainId: string): void
  /** Hold a wake-up until the conversation that started this chain finishes dispatching. */
  afterDispatch(chainId: string | undefined, wake: () => void): void
}

/** Validates, starts and controls background tasks. The executor performs the work. */
export class BackgroundTasks {
  private readonly host: BackgroundHost
  private readonly acceptancePolicies = new Map<string, AcceptancePolicy>()

  constructor(host: BackgroundHost) {
    this.host = host
  }

  reconcile(start = true): CollabTaskRecord[] {
    retryTaskDeliveries(this.host.tasks, this.host.store)
    const { ready, paused } = this.host.tasks.reconcileInterruptedTasks()
    if (start) for (const id of this.host.runningStudios()) {
      try { this.host.advanceStudio(id) } catch (error) { reportTaskError('studio recovery failed', error, id) }
    }
    for (const task of paused) {
      if (task.kind === 'studio' || task.needsDecision) continue
      deliverTaskNotice(this.host.tasks, {
        taskId: task.id, conversationId: task.conversationId, fromBotId: task.ownerId,
        fromBotName: task.ownerName, kind: 'note', title: `${task.ownerName} 的后台任务已中断并暂停`,
        body: '应用重启或租约过期。请核对工作区后恢复任务，或取消任务。',
      })
    }
    for (const task of this.host.tasks.pendingSummaries()) {
      // The originating conversation may still be assigning siblings on a
      // different host. A crashed process releases its session claim.
      if (this.host.store.isConversationBusy(historyTarget(task.conversationId, task.sessionId))) continue
      const summary = enqueueSummary({
        tasks: this.host.tasks, store: this.host.store, dispatchAsyncTask: input => this.dispatch(input),
      }, task)
      if (summary?.status === 'pending') ready.push(summary)
    }
    return ready
  }

  private resolveOwner(task: CollabTaskRecord): BotRecord | undefined {
    const owner = this.host.store.getBot(task.ownerId)
    const conversation = this.host.store.getBot(task.conversationId)
    if (task.sessionId) {
      try { this.host.store.resolveSessionId(task.conversationId, task.sessionId, true) } catch { return undefined }
    }
    const parent = task.parentTaskId && this.host.tasks.getTask(task.parentTaskId, true)
    if (!owner || owner.kind !== 'bot' || owner.id !== task.ownerId || !conversation || conversation.id !== task.conversationId ||
      (conversation.kind === 'room' && !conversation.memberIds.includes(owner.id)) ||
      (parent && (parent.conversationId !== task.conversationId || parent.sessionId !== task.sessionId))) return undefined
    return owner
  }

  startReady(task: CollabTaskRecord): boolean {
    const owner = this.resolveOwner(task)
    if (!owner) {
      const failed = this.host.tasks.failWaiting(task.id, '会话、任务成员或上游任务已不可用。')
      if (failed) {
        cascadeFailDependents(this.host.tasks, failed)
        if (failed.kind === 'studio' && failed.chainId) this.host.advanceStudio(failed.chainId)
      }
      return false
    }
    this.launch(task, owner)
    return true
  }

  private launch(task: CollabTaskRecord, owner: BotRecord): void {
    // Each stage owns exactly one slot. Missing reviewers are handled by the executor
    // under the task lease, before a worker can perform any side effects.
    const reviewer = task.reviewPhase && task.acceptance?.reviewer
      ? this.host.store.getBot(task.acceptance.reviewer.id) : undefined
    const slotScope = `${task.conversationId}::${task.sessionId ?? '__legacy__'}`
    const releaseAgent = reviewer ? this.host.scheduler.tryExclusive(reviewer, slotScope) : this.host.scheduler.tryAcquire(owner, slotScope)
    if (!releaseAgent) {
      this.host.tasks.runs.markReady(task.id)
      return
    }
    void this.host.executor.execute(task, owner, task.postResultToConversation !== false)
      .finally(() => {
        releaseAgent()
        if (this.host.isDisposed()) return
        if (task.kind === 'studio' && task.chainId) this.host.advanceStudio(task.chainId)
        const next = this.host.tasks.getTask(task.id, true)
        if (next?.status === 'pending') this.startReady(next)
        if (next?.status === 'paused' && next.needsDecision) this.advance(next, owner, undefined, next.postResultToConversation !== false)
      })
      .catch(error => reportTaskError('background execution failed', error, task.id))
  }

  dispatch(input: DispatchTaskInput): CollabTaskRecord {
    validateTaskConstraints(input)
    if (input.verifierId !== undefined && !this.host.executor.hasVerifier(input.verifierId)) {
      throw new CeteError('未注册该任务验收器。', 'CETE_INVALID_ARGS')
    }
    const rawOwner = String(input.ownerIdOrName || '').replace(/^@+/, '').trim()
    const owner = this.host.store.getBot(rawOwner)
    if (!owner || owner.kind !== 'bot') {
      throw new CeteError(`Target bot "${rawOwner}" not found.`, 'CETE_NOT_FOUND')
    }
    const objective = String(input.objective || '')
    if (!objective.trim()) {
      throw new CeteError('Task objective cannot be empty.', 'CETE_INVALID_ARGS')
    }
    const hopCount = Math.max(0, Math.floor(input.hopCount ?? 0))
    if (hopCount > MAX_ASYNC_HOPS) {
      throw new CeteError(
        `已达到最大自动接力深度上限（${MAX_ASYNC_HOPS} 棒），为避免循环委派已阻止继续派发。`,
        'CETE_INVALID_ARGS',
      )
    }

    const conversationId = input.conversationId?.trim() || owner.id
    const sessionId = this.host.store.resolveSessionId(conversationId, input.sessionId, true)
    const conv = this.host.store.getBot(conversationId)
    if (!conv || conv.id !== conversationId) throw new CeteError('任务会话不存在。', 'CETE_NOT_FOUND')
    const room = conv.kind === 'room' ? conv : undefined
    const parentTask = input.parentTaskId ? this.host.tasks.getTask(input.parentTaskId, true) : undefined
    if (input.parentTaskId && (parentTask?.conversationId !== conversationId || parentTask.sessionId !== sessionId)) {
      throw new CeteError('父任务不属于当前会话。', 'CETE_INVALID_ARGS')
    }
    const reviewerId = input.reviewerId
    const reviewer = reviewerId === undefined ? undefined : this.host.store.getBot(reviewerId)
    if (reviewerId !== undefined && (!room || !reviewer || reviewer.id !== reviewerId ||
      reviewer.kind !== 'bot' || reviewer.id === owner.id || !room.memberIds.includes(reviewer.id) || input.verifierId)) {
      throw new CeteError('验收人必须是群内另一位成员。', 'CETE_INVALID_ARGS')
    }
    const notify = input.notifyBotId ? this.host.store.getBot(input.notifyBotId) : undefined
    if ((room && !room.memberIds.includes(owner.id)) ||
      (input.notifyBotId && (!notify || notify.kind !== 'bot' || notify.id !== input.notifyBotId ||
        (room ? !room.memberIds.includes(notify.id) : notify.id !== conversationId)))) {
      throw new CeteError('任务负责人或验收人不属于当前会话成员。', 'CETE_INVALID_ARGS')
    }
    if (input.retryOf !== undefined) {
      const task = resumeAssignment(this.host.tasks, this.host.store, room, owner, input)
      if (!input.deferStart && task.status === 'pending') this.startReady(task)
      return task
    }
    const cfg = this.host.getConfig()
    const effectiveTimeoutSec = Math.max(owner.timeoutSec ?? room?.timeoutSec ?? cfg.defaultTimeoutSec, 60)

    const cleanDeps = [...new Set((input.dependsOnTaskIds ?? []).map(id => id.trim()))]
    const deps = this.host.tasks.evaluateDependencies({ conversationId, sessionId, dependsOnTaskIds: cleanDeps })
    if (deps.blockers) {
      throw new CeteError(`前置依赖任务不可用或已失败/取消，无法派发下游任务：${deps.blockers}`, 'CETE_INVALID_ARGS')
    }

    const chainId = input.chainId?.trim() || parentTask?.chainId || deps.chainId || `chain-${randomUUID().slice(0, 8)}`

    const policy = input.verifierId ? this.acceptancePolicies.get(input.verifierId) : undefined
    const checks = reviewer ? parseChecks(input.reviewText ?? objective) : undefined
    const items = reviewer ? roomCriteria(input.reviewText ?? objective) : []
    requireCommandSupport(checks, owner.mode === 'agent' && owner.modelConfig.source !== 'custom' && !input.inspectOnly)
    const acceptance = reviewer && room ? {
      ...(input.adaptiveReview && input.reviewReworks === undefined && { adaptive: true }),
      ...planAcceptance({ criteria: () => items.length ? items : ['执行人严格按任务指定的内容和格式交付。验收人逐项独立核对，在验收记录中给出可核验的依据。'], maxReworks: input.reviewReworks ?? 1 }, objective),
      ...(items.length > 0 && { itemized: true }),
      ...(input.requestMessageId && { requestMessageId: input.requestMessageId }),
      reviewer: { id: reviewer.id, name: reviewer.name },
      workspace: reviewWorkspace(this.host.store, owner, room, sessionId),
      checks,
    } : policy ? planAcceptance(policy, objective) : undefined
    const task = this.host.tasks.createTask({
      kind: input.kind,
      studioPhase: input.studioPhase,
      decision: input.decision,
      decisionFor: input.decisionFor,
      noShell: input.noShell || parentTask?.noShell,
      acceptance: withFirstLineChoices(acceptance, input.firstLineChoices),
      wakeKey: input.wakeKey,
      requestMessageId: input.requestMessageId,
      verifierId: reviewer ? ROOM_REVIEW : input.verifierId,
      inspectOnly: input.inspectOnly,
      parentTaskId: input.parentTaskId,
      chainId,
      conversationId, sessionId,
      conversationName: input.conversationName ?? conv?.name ?? owner.name,
      requesterId: input.requesterId || 'user',
      requesterName: input.requesterName || '用户',
      ownerId: owner.id,
      ownerName: owner.name,
      objective,
      mode: 'async',
      postResultToConversation: parentTask?.postResultToConversation === false ? false : input.postResultToConversation,
      dependsOnTaskIds: cleanDeps.length > 0 ? cleanDeps : undefined,
      notifyBotId: input.notifyBotId,
      notifyBotName: notify?.name,
      hopCount,
      timeoutSec: effectiveTimeoutSec,
      initialStatus: deps.ready ? 'pending' : 'waiting',
    })
    if (!input.deferStart && task.status === 'pending') this.launch(task, owner)
    return this.host.tasks.getTask(task.id) ?? task
  }

  dispatchToMembers(
    target: BotRecord, runId: string, dispatch: 'sequence' | 'parallel',
    initialSpeakers: BotRecord[], originalTaskContent: string, requestMessageId: string, sessionId?: string,
  ): MessageRecord {
    const dispatched: CollabTaskRecord[] = []
    this.host.tasks.transaction(() => {
      for (const sp of initialSpeakers) {
        const t = this.dispatch({
          ownerIdOrName: sp.id,
          deferStart: true,
          chainId: runId,
          objective: originalTaskContent, requestMessageId,
          dependsOnTaskIds: dispatch === 'sequence' && dispatched.length ? [dispatched.at(-1)!.id] : undefined,
          requesterId: 'user',
          requesterName: '用户',
          conversationId: target.id, sessionId,
          conversationName: target.name,
          postResultToConversation: true,
        })
        dispatched.push(t)
      }
    })
    for (const task of dispatched) {
      if (task.status === 'pending') this.startReady(task)
    }
    const ackBot = dispatched[0] ? initialSpeakers[0]! : target
    const names = dispatched.map(task => '@' + task.ownerName).join(dispatch === 'sequence' ? ' → ' : ' · ')
    const message = dispatch === 'sequence' ? notice('**[Background tasks · In order]** {names}', { names })
      : notice('**[Background tasks · Parallel]** {names}', { names })
    return this.acknowledge(target, ackBot, message, sessionId, { mode: dispatch, taskIds: dispatched.map(task => task.id) })
  }

  // StudioRuns owns the report budget, guidance and deadline across all stages.
  private taskForControl(taskId: string, preview = false) {
    const task = this.host.tasks.getTask(taskId, preview)
    if (!task) throw new CeteError('找不到后台任务。', 'CETE_NOT_FOUND')
    if (task.kind === 'studio') throw new CeteError('请在群聊中管理工作室报告，不能单独操作其中的步骤。', 'CETE_INVALID_ARGS')
    return task
  }

  setPaused(taskId: string, pause: boolean, reviewAtMs?: number): CollabTaskRecord {
    const task = this.taskForControl(taskId)
    if (task.mode !== 'async') throw new CeteError('找不到后台任务。', 'CETE_NOT_FOUND')
    if (pause) {
      if (!this.host.executor.pause(task)) throw new CeteError('只能暂停运行中的任务。', 'CETE_INVALID_ARGS')
    } else {
      const owner = this.resolveOwner(task)
      if (task.question) throw new CeteError('请先回答任务中的问题。', 'CETE_INVALID_ARGS')
      if (!owner || task.status !== 'paused') throw new CeteError('无法恢复该任务，请检查成员和任务状态。', 'CETE_INVALID_ARGS')
      const candidate = reviewAtMs ?? (task.reviewPhase === 'review' ? task.reviewQueuedAtMs : undefined)
      if (this.host.tasks.runs.resume(taskId, candidate)) this.launch(task, owner)
      else if (candidate != null) throw new CeteError('任务已变化，请刷新后再操作。', 'CETE_MESSAGE_CONFLICT')
    }
    return this.host.tasks.getTask(taskId)!
  }

  cancel(taskId: string): CollabTaskRecord {
    const existing = this.taskForControl(taskId)
    if (existing.mode !== 'async') throw new CeteError('Only background tasks can be cancelled independently.', 'CETE_INVALID_ARGS')
    const cancelled = this.host.tasks.markCancelled(taskId, '任务已由用户取消')
    if (!cancelled) return this.host.tasks.getTask(taskId) ?? existing
    this.host.executor.stop(taskId)
    const owner = this.host.store.getBot(cancelled.ownerId)
    if (owner) this.advance(cancelled, owner, undefined, cancelled.postResultToConversation !== false)
    else cascadeFailDependents(this.host.tasks, cancelled)
    return cancelled
  }

  steer(taskId: string, rawGuidance: string): { taskId: string; ownerName: string; delivered: 'live' | 'queued' } {
    const guidance = String(rawGuidance || '').trim()
    if (!guidance) {
      throw new CeteError('Guidance message cannot be empty.', 'CETE_INVALID_ARGS')
    }
    const task = this.taskForControl(taskId, true)
    if (!this.host.tasks.runs.addGuidance(taskId, `\n\n[User follow-up] ${guidance}`)) {
      throw new CeteError('任务已结束或补充指令超出长度限制，未发送。', 'CETE_INVALID_ARGS')
    }
    const delivered = this.host.executor.steer(taskId) ? 'live' : 'queued'
    if (task.reviewPhase) {
      const ready = this.host.tasks.getTask(taskId, true)
      if (ready?.status === 'pending') this.startReady(ready)
    }
    return { taskId, ownerName: task.ownerName, delivered }
  }

  answer(taskId: string, conversationId: string, questionId: string, value: unknown, quiet = false) {
    const task = this.host.tasks.getTask(taskId, true)
    if (!task?.question || task.conversationId !== conversationId || task.question.id !== questionId ||
        !this.resolveOwner(task) || !this.host.tasks.runs.answer(taskId, conversationId, questionId, parseAnswer(value))) {
      throw new CeteError('问题已处理或任务已变化，请刷新后查看。', 'CETE_RUN_ACTIVE')
    }
    // A committed answer must resume even when saving optional feedback fails.
    let saved = false
    try {
      if (quiet && task.question.memoryRef && this.host.canLearn()) {
        const target = this.host.store.getBot(conversationId)
        saved = this.host.memory.feedback.record(task.question.memoryRef, conversationId, 'quiet', questionId,
          target?.useRoleMemory !== false ? task.ownerId : undefined)
      }
    } catch { /* The response indicates that the preference was not saved. */ }
    const ready = this.host.tasks.getTask(taskId, true)
    if (ready?.status === 'pending') this.startReady(ready)
    return saved
  }

  advance(
    settledTask: CollabTaskRecord,
    owner: BotRecord,
    dmOut: { text: string; handoffTargets?: BotRecord[]; assignments?: Map<string, string> } | undefined,
    postResultToConversation: boolean,
  ): void {
    if (this.host.isDisposed() || settledTask.kind === 'studio') return
    continueTaskChain({
      tasks: this.host.tasks, store: this.host.store,
      dispatchAsyncTask: input => this.dispatch(input),
      startReadyTask: task => this.startReady(task),
      afterDispatch: (chainId, wake) => this.host.afterDispatch(chainId, wake),
    }, settledTask, owner, dmOut, postResultToConversation)
  }

  registerVerifier(id: string, verify: TaskVerifier, policy?: AcceptancePolicy): () => void {
    const unregister = this.host.executor.registerVerifier(id, verify)
    if (policy) this.acceptancePolicies.set(id, policy)
    let active = true
    return () => {
      if (!active) return
      active = false
      unregister()
      this.acceptancePolicies.delete(id)
    }
  }

  acknowledge(target: BotRecord, speaker: BotRecord, message: Notice, sessionId?: string, crew?: MessageRecord['crew']): MessageRecord {
    return this.host.store.appendMessage(historyTarget(target.id, sessionId), {
      role: 'bot',
      senderId: speaker.id,
      senderName: speaker.name,
      senderColor: speaker.avatarColor,
      ...(speaker.avatarPreset ? { senderAvatar: speaker.avatarPreset } : {}),
      ...(crew ? { crew } : {}),
      notice: message, text: formatNotice(message),
      modeUsed: speaker.mode,
      status: 'done',
    })
  }
}
