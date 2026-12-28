import { historyTarget } from '@cete/contracts/sessions/catalog.ts'
import { inAddressedOrder } from '@cete/contracts/sessions/reply-group.ts'
import { planSpeakers, type ReplyOrder } from '@cete/contracts/speaker-plan.ts'
import { formatQuotedContext, sanitizeQuotes } from '@cete/contracts/quote.ts'
import type { MemorySource } from '@cete/contracts/consolidation.ts'
import { ROLE_DESIGN } from '@cete/contracts/roles.ts'
import { containsSecretPattern } from './memory/extraction.ts'
import { UsageLedger } from './usage.ts'
import { taskCommandReply } from './tasks/commands.ts'
import { parseAnswer } from './tasks/questions.ts'
import { MessageOutbox } from './messages/outbox.ts'
import { AgentScheduler } from './execution/scheduler.ts'
import { reviewWorkspace } from './context/workspace.ts'
import { randomUUID } from 'node:crypto'
import { type BackgroundJobs, type Context, safeGetService } from './services.ts'
import type { JobId, LlmRuntime, SessionId } from './turns/protocol.ts'
import {
  type DispatchMode, type CeteStatusSnapshot, type CeteStreamEvent, type BotRecord,
  type CollabTaskLiveProgress, type CollabTaskRecord, type CompactionSummary, type HostToolInfo,
  type MessageQuote, type MessageRecord, type OutgoingMessage, type RoomMode, type TeamDraft,
  type AttentionSnapshot, DEFAULT_ROOM_MODE, isRoomMode,
} from '@cete/contracts/types.ts'
import { type RawCeteConfig, readCeteConfig, type ResolvedCeteConfig } from './config.ts'
import { CeteError, errorMessage, isAbortError } from './errors.ts'
import { CeteSchedules } from './schedules.ts'
import { CeteMemoryService } from './memory/service.ts'
import { cascadeFailDependents, deliverTaskNotice, reportTaskError } from './tasks/lifecycle.ts'
import {
  buildRoutingPrompt, extractExplicitRoomMentions, parseSpeakers, reviewAssignment,
  validateSequence,
} from './collaboration/router.ts'
import { openingTurns, planRoomContinuation, takeTurns, type QueuedTurn } from './collaboration/room-queue.ts'
import { combineSignals } from './watchdog.ts'
import {
  TaskExecutor, type TaskVerifier, MAX_ASYNC_HOPS, MAX_DM_CALLS_PER_RUN, TASK_LEASE_HEARTBEAT_MS,
  type CollaborationContext,
} from './tasks/executor.ts'
import { parseChecks, requireCommandSupport } from './tasks/delivery-audit.ts'
import { ROOM_REVIEW, planAcceptance, roomCriteria, withFirstLineChoices, type AcceptancePolicy } from './tasks/acceptance.ts'
import { CeteTaskInboxService } from './tasks/service.ts'
import { buildAttachmentContext, resolveAttachments } from './context/attachments.ts'
import { executeSpeakerTurn } from './turns/speaker.ts'
import { availablePermissionPresets } from './turns/permissions.ts'
import { ConversationMaintenance } from './context/maintenance.ts'
import type { SkillDraft } from './skills/generator.ts'
import type { CeteStore } from './store.ts'
import { validateTaskConstraints } from './collaboration/turn-tools.ts'
import { GoalService } from './tasks/goals.ts'
import { searchSources } from './studios/sources.ts'
import { effectiveSelection, listHostModels, resolveModelRoute } from './model-routing.ts'
import { ToolCatalog } from './turns/tool-catalog.ts'
import { AgentTurnRunner } from './turns/agent.ts'
import { ChatTurnRunner } from './turns/chat.ts'
import { TurnImages } from './turns/images.ts'
import { ApprovalDesk } from './approvals.ts'
import { damagedFiles } from './storage/damaged.ts'
import { CollaborationService } from './collaboration/service.ts'
import { TeammateRunner } from './turns/teammate.ts'
import { continueTaskChain, MAX_TASKS_PER_CHAIN, type DispatchTaskInput } from './tasks/continuation.ts'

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
  /** Optional parent DSH session id for native approval routing when invoked from a DSH agent tool. */
  parentSessionId?: SessionId
  /** Optional delegation depth when invoked from a DSH agent tool. */
  delegationDepth?: number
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
}

export interface AskResult {
  sessionId?: string
  runId: string
  target: BotRecord
  userMessage: MessageRecord
  replies: MessageRecord[]
}

export class CeteRuntime {
  readonly usage: UsageLedger
  private recoveryTimer?: ReturnType<typeof setInterval>
  private readonly scheduler: AgentScheduler
  private readonly executor: TaskExecutor
  private readonly collaboration: CollaborationService
  private readonly teammate: TeammateRunner
  private readonly activeRuns = new Map<string, ActiveRun>()
  private readonly chatRunner: ChatTurnRunner
  private readonly agentRunner: AgentTurnRunner
  private readonly maintenance: ConversationMaintenance
  private readonly catalog: ToolCatalog
  private disposed = false
  readonly schedules = new CeteSchedules(this)
  readonly memory: CeteMemoryService
  readonly outbox: MessageOutbox
  readonly tasks: CeteTaskInboxService
  readonly goals: GoalService
  readonly approvals = new ApprovalDesk()

  constructor(
    private readonly ctx: Context,
    private readonly store: CeteStore,
    private readonly rawConfig?: RawCeteConfig,
  ) {
    this.memory = new CeteMemoryService(this.store.dataDir, () => this.getConfig().memoryAtlas)
    this.tasks = new CeteTaskInboxService(this.store.dataDir,
      (room, refs) => this.memory.revisedRoomDecisions(room, refs))
    this.usage = new UsageLedger(this.tasks)
    this.outbox = new MessageOutbox(this.tasks.database, store,
      options => this.ask(options),
      (room, members, item) => this.dispatchDuringRun(room, members, item),
      (target, sessionId) => this.findActiveRunForTarget(target, sessionId),
    )
    this.scheduler = new AgentScheduler(store.dataDir, ownerId => {
      if (this.disposed) return
      try {
        const next = this.tasks.runs.nextPending(ownerId)
        if (next) this.startReadyTask(next)
      } catch (error) { reportTaskError('pending task dispatch failed', error) }
    })
    this.executor = new TaskExecutor(
      this.tasks, store, () => this.getConfig(),
      (sender, owner, prompt, context, config, live, timeoutSec) => this.teammate.run(
        sender, owner, prompt, context, config, live.controller.signal, [sender.id, owner.id],
        undefined, undefined, { isAsyncTask: true, timeoutSec, allowHandoff: context.allowHandoff, liveState: live },
      ),
      (task, owner, output, post) => this.advanceAfterAsyncTask(task, owner, output, post),
      (task, guidance, refs) => {
        void this.maintenance.learnFromTask(task, guidance, () => {
          const current = this.tasks.getTask(task.id)
          return current?.status === task.status && current.updatedAtMs === task.updatedAtMs
        }, refs)
      },
      refs => this.memory.publicationRefs(refs),
    )
    this.goals = new GoalService(this, id => this.executor.stop(id), task => this.startReadyTask(task))
    this.collaboration = new CollaborationService({
      tasks: this.tasks, store, scheduler: this.scheduler,
      isDisposed: () => this.disposed,
      dispatchAsyncTask: input => this.dispatchAsyncTask(input),
      getTaskLiveProgress: id => this.executor.getTaskLiveProgress(id),
      runTeammate: (...args) => this.teammate.run(...args),
    })
    const collaboration = this.collaboration
    const images = new TurnImages(ctx, store)
    this.chatRunner = new ChatTurnRunner(ctx, images, collaboration)
    this.maintenance = new ConversationMaintenance(
      ctx, store, this.memory, this.chatRunner, this.usage, () => this.getConfig(), () => this.disposed,
    )
    this.catalog = new ToolCatalog(ctx, store)
    this.agentRunner = new AgentTurnRunner({
      ctx,
      store,
      memory: this.memory,
      approvals: this.approvals,
      images,
      collaboration,
      getConfig: () => this.getConfig(),
      recordDiscoveredPresetTools: defs => this.catalog.recordPreset(defs),
      forwardGuidance: live => this.executor.forwardGuidance(live),
    })
    this.teammate = new TeammateRunner({
      ctx, store, usage: this.usage, memory: this.memory, maintenance: this.maintenance,
      executor: this.executor, agentRunner: this.agentRunner, chatRunner: this.chatRunner,
      listEffectiveHostTools: () => this.listEffectiveHostTools(),
    })
    // Reconcile stale records immediately, but wait for injected execution services to run work.
    try {
      this.reconcileTasks()
    } catch (error) {
      reportTaskError('startup reconciliation failed', error)
    }
  }

  startTaskRecovery(): void {
    if (this.disposed || this.recoveryTimer) return
    this.recoverTasks()
    this.recoveryTimer = setInterval(() => this.recoverTasks(), TASK_LEASE_HEARTBEAT_MS)
    this.recoveryTimer.unref?.()
  }

  stopTaskRecovery(): void {
    clearInterval(this.recoveryTimer)
    this.recoveryTimer = undefined
  }

  private reconcileTasks(): CollabTaskRecord[] {
    const { ready, paused } = this.tasks.reconcileInterruptedTasks()
    for (const task of paused) {
      if (task.id.startsWith('task-goal-')) continue
      deliverTaskNotice(this.tasks, {
        taskId: task.id, conversationId: task.conversationId, fromBotId: task.ownerId,
        fromBotName: task.ownerName, kind: 'note', title: `${task.ownerName} 的后台任务已中断并暂停`,
        body: '宿主重启或租约过期。请核对工作区后恢复任务，或取消任务。',
      })
    }
    return ready
  }

  recoverTasks(): void {
    if (this.disposed) return
    try {
      this.outbox.recover()
      const ready = this.reconcileTasks()
      this.goals.recover()
      for (const task of ready) {
        try {
          this.startReadyTask(task)
        } catch (error) {
          reportTaskError('ready task recovery failed', error, task.id)
        }
      }
    } catch (error) {
      reportTaskError('recovery failed', error)
    }
    try {
      this.tasks.inbox.retryDeferred()
    } catch (error) {
      reportTaskError('inbox retry failed', error)
    }
  }

  private resolveTaskOwner(task: CollabTaskRecord): BotRecord | undefined {
    const owner = this.store.getBot(task.ownerId)
    const conversation = this.store.getBot(task.conversationId)
    if (task.sessionId) {
      try { this.store.resolveSessionId(task.conversationId, task.sessionId, true) } catch { return undefined }
    }
    const parent = task.parentTaskId && this.tasks.getTask(task.parentTaskId, true)
    if (!owner || owner.kind !== 'bot' || owner.id !== task.ownerId || !conversation || conversation.id !== task.conversationId ||
      (conversation.kind === 'room' && !conversation.memberIds.includes(owner.id)) ||
      (parent && (parent.conversationId !== task.conversationId || parent.sessionId !== task.sessionId))) return undefined
    return owner
  }

  private startReadyTask(task: CollabTaskRecord): boolean {
    const owner = this.resolveTaskOwner(task)
    if (!owner) {
      const failed = this.tasks.failWaiting(task.id, '会话、任务成员或上游任务已不可用。')
      if (failed) cascadeFailDependents(this.tasks, failed)
      return false
    }
    this.launchAsyncTask(task, owner)
    return true
  }

  private launchAsyncTask(task: CollabTaskRecord, owner: BotRecord): void {
    // Each stage owns exactly one slot. Missing reviewers are handled by the executor
    // under the task lease, before a worker can perform any side effects.
    const reviewer = task.reviewPhase && task.acceptance?.reviewer
      ? this.store.getBot(task.acceptance.reviewer.id) : undefined
    const slotScope = `${task.conversationId}::${task.sessionId ?? '__legacy__'}`
    const releaseAgent = reviewer ? this.scheduler.tryExclusive(reviewer, slotScope) : this.scheduler.tryAcquire(owner, slotScope)
    if (!releaseAgent) {
      this.tasks.runs.markReady(task.id)
      return
    }
    void this.executor.execute(task, owner, task.postResultToConversation !== false)
      .finally(() => {
        releaseAgent()
        if (this.disposed) return
        if (task.id.startsWith('task-goal-') && task.chainId) this.goals.advance(task.chainId)
        const next = this.tasks.getTask(task.id, true)
        if (next?.status === 'pending') this.startReadyTask(next)
      })
      .catch(error => reportTaskError('background execution failed', error, task.id))
  }

  getTaskLiveProgress(taskId: string): CollabTaskLiveProgress | undefined {
    return this.collaboration.getTaskLiveProgress(taskId)
  }

  attachLiveProgress(tasks: CollabTaskRecord[]): CollabTaskRecord[] {
    const outdated = this.tasks.outdatedResults(tasks)
    return tasks.map(t => {
      if (outdated.has(t.id)) return { ...t, outdatedBasis: true }
      const live = t.status === 'running' ? this.getTaskLiveProgress(t.id) : undefined
      return live ? { ...t, liveProgress: live } : t
    })
  }

  steerConsultation(taskId: string, message: string) {
    return this.collaboration.steerConsultation(taskId, message)
  }

  canLearnJudgments() {
    const cfg = this.getConfig()
    return cfg.memoryWritePolicy !== 'manual' && cfg.semanticRecall && cfg.backgroundModelMode !== 'off'
  }

  reportMemoryMisuse(conversationId: string, messageId: string, memoryId: string, withdraw = false, sessionId?: string) {
    const target = this.store.getBot(conversationId)
    const reply = target && this.store.getMessagesAround(historyTarget(conversationId, sessionId), messageId, 0)?.at(-1)
    const ref = reply?.contextTrace?.loadedMemories.find(m => m.id === memoryId)?.judgmentRef
    if (!this.canLearnJudgments() || !target || !ref || ref.id !== memoryId || reply?.role !== 'bot' ||
        reply.status !== 'done' || (target.kind === 'room' && !target.memberIds.includes(reply.senderId ?? '')) ||
        !(withdraw ? this.memory.feedback.withdraw(ref, reply.id) :
          this.memory.feedback.record(ref, conversationId, 'misused', reply.id,
            target.useRoleMemory !== false ? reply.senderId : undefined))) {
      throw new CeteError('记忆或反馈状态已变化，请刷新后查看。', 'CETE_INVALID_ARGS')
    }
  }

  answerTask(taskId: string, conversationId: string, questionId: string, value: unknown, quiet = false) {
    const task = this.tasks.getTask(taskId, true)
    if (!task?.question || task.conversationId !== conversationId || task.question.id !== questionId ||
        !this.resolveTaskOwner(task) || !this.tasks.runs.answer(taskId, conversationId, questionId, parseAnswer(value))) {
      throw new CeteError('问题已处理或任务已变化，请刷新后查看。', 'CETE_RUN_ACTIVE')
    }
    // A committed answer must resume even when saving optional feedback fails.
    let saved = false
    try {
      if (quiet && task.question.memoryRef && this.canLearnJudgments()) {
        const target = this.store.getBot(conversationId)
        saved = this.memory.feedback.record(task.question.memoryRef, conversationId, 'quiet', questionId,
          target?.useRoleMemory !== false ? task.ownerId : undefined)
      }
    } catch { /* The response indicates that the preference was not saved. */ }
    const ready = this.tasks.getTask(taskId, true)
    if (ready?.status === 'pending') this.startReadyTask(ready)
    return saved
  }

  steerAsyncTask(taskId: string, rawGuidance: string): { taskId: string; ownerName: string; delivered: 'live' | 'queued' } {
    const guidance = String(rawGuidance || '').trim()
    if (!guidance) {
      throw new CeteError('Guidance message cannot be empty.', 'CETE_INVALID_ARGS')
    }
    const task = this.tasks.getTask(taskId, true)
    if (!task) {
      throw new CeteError(`Task "${taskId}" not found.`, 'CETE_NOT_FOUND')
    }
    if (!this.tasks.runs.addGuidance(taskId, `\n\n[用户补充指令] ${guidance}`)) {
      throw new CeteError('任务已结束或补充指令超出长度限制，未发送。', 'CETE_INVALID_ARGS')
    }
    const delivered = this.executor.steer(taskId) ? 'live' : 'queued'
    if (task.reviewPhase) {
      const ready = this.tasks.getTask(taskId, true)
      if (ready?.status === 'pending') this.startReadyTask(ready)
    }
    return { taskId, ownerName: task.ownerName, delivered }
  }

  listHostTools(): Array<{ name: string; description: string }> {
    return this.catalog.list().map(({ name, description }) => ({ name, description }))
  }

  listEffectiveHostTools(botId?: string): Promise<HostToolInfo[]> {
    return this.catalog.effective(botId)
  }

  async draftTeam(instruction: string, singleRole: boolean, signal: AbortSignal): Promise<TeamDraft> {
    if (!instruction?.trim() || instruction.length > 4000) {
      throw new CeteError('Provide a description of up to 4,000 characters.', 'CETE_INVALID_ARGS')
    }
    if (containsSecretPattern(instruction)) throw new CeteError('请移除凭据后再生成草稿。', 'CETE_INVALID_ARGS')
    const cfg = this.getConfig()
    const route = await resolveModelRoute(this.ctx, { modelConfig: { source: 'dsh', maxTokens: 3200 } }, cfg)
    const { controller, cleanup } = combineSignals(signal, cfg.defaultTimeoutSec * 1000)
    try {
      route.meter = this.usage.meter(route, { kind: 'team' })
      const output = await this.chatRunner.run(route, [
        'Draft a Cete role or project channel in the language of the user. Output only a JSON object.',
        'Schema: { "name": string, "description": string, "roles": [{ "name": string, "description": string, "mode": "chat" or "agent", "systemPrompt": string }] }.',
        singleRole ? 'Return exactly one role and an empty team name.' : 'Return 2 to 8 distinct roles and a project name. Include roomMode (coordinator with the lead first, relay for flexible turns, roundtable for debate, once for one turn each) and channelMemory for shared project goals and constraints.',
        ROLE_DESIGN,
        'Use the user’s requested language and names. For Chinese defaults use short names such as 开发鱼. Keep each prompt under 160 words. Avoid duplicate names.',
        'Use agent only for jobs that need files or native tools. Never include credentials, a custom endpoint, or file locations.',
      ].join(' '), [{ role: 'user', content: instruction.trim() }], controller.signal)
      try {
        if (containsSecretPattern(output.text)) throw new Error()
        const draft = JSON.parse(output.text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')) as TeamDraft
        if (!Array.isArray(draft.roles) || (singleRole ? draft.roles.length !== 1 : draft.roles.length < 2 || draft.roles.length > 8)) throw new Error()
        const roles = draft.roles.map(role => {
          if (typeof role.name !== 'string' || !role.name.trim() || typeof role.systemPrompt !== 'string' || !role.systemPrompt.trim()) throw new Error()
          const mode = role.mode === 'agent' ? 'agent' : 'chat'
          return {
            name: role.name.trim().slice(0, 80), description: String(role.description ?? '').slice(0, 200),
            systemPrompt: role.systemPrompt.trim().slice(0, 4000), mode,
          } as const
        })
        const name = singleRole ? '' : String(draft.name ?? '').trim().slice(0, 80)
        if (!singleRole && !name) throw new Error()
        const roomMode = isRoomMode(draft.roomMode) ? draft.roomMode : DEFAULT_ROOM_MODE
        return { name, description: String(draft.description ?? '').slice(0, 200), roles,
          ...(!singleRole ? { roomMode, channelMemory: String(draft.channelMemory ?? '').trim().slice(0, 8000) } : {}) }
      } catch {
        throw new CeteError('The model did not return a usable team draft. Try a shorter description.', 'CETE_RUN_FAILED')
      }
    } finally {
      cleanup()
    }
  }

  getConfig(): ResolvedCeteConfig {
    return readCeteConfig(this.rawConfig)
  }

  canReadHistory(sessionId: string, targetId: string) {
    return this.agentRunner.canReadHistory(sessionId, targetId)
  }

  historySessionId(hostSessionId: string) {
    return this.agentRunner.historySessionId(hostSessionId)
  }

  getStore(): CeteStore {
    return this.store
  }

  private get version() {
    return this.ctx.version ?? 'dev'
  }

  async searchStudio(provider: 'crossref' | 'deepseek', query: string, signal: AbortSignal) {
    const version = this.version
    if (provider !== 'deepseek') return searchSources(provider, query, signal, version)
    const credentials = safeGetService<{ resolve?: (ref: string) => Promise<{ value?: string } | undefined> }>(this.ctx, 'credentials')
    const hit = await credentials?.resolve?.('DEEPSEEK_API_KEY')
    return searchSources(provider, query, signal, version, hit?.value || (this.desktop ? undefined : process.env.DEEPSEEK_API_KEY))
  }

  deleteBot(idOrName: string, deleteWorkspace = false) {
    const result = this.store.deleteBot(idOrName, {
      deleteWorkspace,
      assertIdle: id => this.outbox.assertIdle(id),
    })
    const archivedMemories = this.memory.archiveByScope(result.deleted.kind, result.deleted.id)
    return { ...result, archivedMemories }
  }

  getActiveRunsCount(): number {
    return this.activeRuns.size
  }

  private findActiveRunForTarget(botId: string, sessionId?: string, exactSession = false): ActiveRun | undefined {
    for (const run of this.activeRuns.values()) {
      if (run.botId !== botId) continue
      if (exactSession) {
        if (run.sessionId === sessionId) return run
      } else if (sessionId === undefined || run.sessionId === sessionId) {
        return run
      }
    }
    return undefined
  }

  getActiveRunIdForTarget(botId: string, sessionId?: string, exactSession = false): string | undefined {
    return this.findActiveRunForTarget(botId, sessionId, exactSession)?.runId
  }

  cancelRun(runId: string): boolean {
    const run = this.activeRuns.get(runId)
    if (!run) return false
    run.controller.abort(new CeteError('Run cancelled by user.', 'CETE_ABORTED'))
    return true
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.approvals.dispose()
    this.schedules.dispose()
    this.stopTaskRecovery()
    this.goals.dispose()
    this.executor.dispose()
    this.outbox.dispose()
    this.scheduler.dispose()
    this.tasks.dispose()
    this.maintenance.atlas.clear()
    this.maintenance.localRecall?.dispose()
    this.memory.dispose()
    for (const run of this.activeRuns.values()) {
      run.controller.abort(new CeteError('Plugin unloaded.', 'CETE_ABORTED'))
    }
    this.activeRuns.clear()
  }

  private readonly acceptancePolicies = new Map<string, AcceptancePolicy>()

  registerTaskVerifier(id: string, verify: TaskVerifier, policy?: AcceptancePolicy): () => void {
    const unregister = this.executor.registerVerifier(id, verify)
    if (policy) this.acceptancePolicies.set(id, policy)
    let active = true
    return () => {
      if (!active) return
      active = false
      unregister()
      this.acceptancePolicies.delete(id)
    }
  }

  dispatchAsyncTask(input: DispatchTaskInput): CollabTaskRecord {
    validateTaskConstraints(input)
    if (input.verifierId !== undefined && !this.executor.hasVerifier(input.verifierId)) {
      throw new CeteError('未注册该任务验收器。', 'CETE_INVALID_ARGS')
    }
    const rawOwner = String(input.ownerIdOrName || '').replace(/^@+/, '').trim()
    const owner = this.store.getBot(rawOwner)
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
    const sessionId = this.store.resolveSessionId(conversationId, input.sessionId, true)
    const conv = this.store.getBot(conversationId)
    if (!conv || conv.id !== conversationId) throw new CeteError('任务会话不存在。', 'CETE_NOT_FOUND')
    const room = conv.kind === 'room' ? conv : undefined
    const reviewer = input.reviewerId === undefined ? undefined : this.store.getBot(input.reviewerId)
    if (input.reviewerId !== undefined && (!room || !reviewer || reviewer.id !== input.reviewerId ||
      reviewer.kind !== 'bot' || reviewer.id === owner.id || !room.memberIds.includes(reviewer.id) || input.verifierId)) {
      throw new CeteError('验收人必须是群内另一位成员。', 'CETE_INVALID_ARGS')
    }
    const notify = input.notifyBotId ? this.store.getBot(input.notifyBotId) : undefined
    if ((room && !room.memberIds.includes(owner.id)) ||
      (input.notifyBotId && (!notify || notify.kind !== 'bot' || notify.id !== input.notifyBotId ||
        (room ? !room.memberIds.includes(notify.id) : notify.id !== conversationId)))) {
      throw new CeteError('任务负责人或验收人不属于当前会话成员。', 'CETE_INVALID_ARGS')
    }
    const cfg = this.getConfig()
    const effectiveTimeoutSec = Math.max(owner.timeoutSec ?? room?.timeoutSec ?? cfg.defaultTimeoutSec, 60)

    const cleanDeps = [...new Set(input.dependsOnTaskIds?.map(id => id.trim()))]
    const deps = this.tasks.evaluateDependencies({ conversationId, sessionId, dependsOnTaskIds: cleanDeps })
    if (deps.blockers) {
      throw new CeteError(`前置依赖任务不可用或已失败/取消，无法派发下游任务：${deps.blockers}`, 'CETE_INVALID_ARGS')
    }

    const parentTask = input.parentTaskId ? this.tasks.getTask(input.parentTaskId, true) : undefined
    if (input.parentTaskId && (parentTask?.conversationId !== conversationId || parentTask.sessionId !== sessionId)) {
      throw new CeteError('父任务不属于当前会话。', 'CETE_INVALID_ARGS')
    }
    const chainId = input.chainId?.trim() || parentTask?.chainId || deps.chainId || `chain-${randomUUID().slice(0, 8)}`
    if (this.tasks.countChainTasks(conversationId, chainId) >= MAX_TASKS_PER_CHAIN) {
      throw new CeteError(
        `当前交付链 ${chainId} 已达到累计任务数上限（${MAX_TASKS_PER_CHAIN} 个），已阻止继续自动派发。`,
        'CETE_INVALID_ARGS',
      )
    }

    const policy = input.verifierId ? this.acceptancePolicies.get(input.verifierId) : undefined
    const checks = reviewer ? parseChecks(input.reviewText ?? objective) : undefined
    const items = reviewer ? roomCriteria(input.reviewText ?? objective) : []
    requireCommandSupport(checks, owner.mode === 'agent' && owner.modelConfig.source !== 'custom' && !input.inspectOnly)
    const acceptance = reviewer && room ? {
      ...planAcceptance({ criteria: () => items.length ? items : ['执行人严格按任务指定的内容和格式交付。验收人逐项独立核对，在验收记录中给出可核验的依据。'], maxReworks: input.reviewReworks ?? 1 }, objective),
      ...(items.length > 0 && { itemized: true }),
      ...(input.requestMessageId && { requestMessageId: input.requestMessageId }),
      reviewer: { id: reviewer.id, name: reviewer.name },
      workspace: reviewWorkspace(this.store, owner, room, sessionId),
      checks,
    } : policy ? planAcceptance(policy, objective) : undefined
    const task = this.tasks.createTask({
      acceptance: withFirstLineChoices(acceptance, input.firstLineChoices),
      wakeKey: input.wakeKey,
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
      postResultToConversation: input.postResultToConversation,
      dependsOnTaskIds: cleanDeps.length > 0 ? cleanDeps : undefined,
      notifyBotId: input.notifyBotId,
      notifyBotName: notify?.name,
      hopCount,
      timeoutSec: effectiveTimeoutSec,
      initialStatus: deps.ready ? 'pending' : 'waiting',
    })
    if (!input.deferStart && task.status === 'pending') this.launchAsyncTask(task, owner)
    return this.tasks.getTask(task.id) ?? task
  }

  setTaskPaused(taskId: string, pause: boolean, reviewAtMs?: number): CollabTaskRecord {
    const task = this.tasks.getTask(taskId)
    if (!task || task.mode !== 'async') throw new CeteError('找不到后台任务。', 'CETE_NOT_FOUND')
    if (pause) {
      if (!this.executor.pause(task)) throw new CeteError('只能暂停运行中的任务。', 'CETE_INVALID_ARGS')
    } else {
      const owner = this.resolveTaskOwner(task)
      if (task.question) throw new CeteError('请先回答任务中的问题。', 'CETE_INVALID_ARGS')
      if (!owner || task.status !== 'paused') throw new CeteError('无法恢复该任务，请检查成员和任务状态。', 'CETE_INVALID_ARGS')
      const candidate = reviewAtMs ?? (task.reviewPhase === 'review' ? task.reviewQueuedAtMs : undefined)
      if (this.tasks.runs.resume(taskId, candidate)) this.launchAsyncTask(task, owner)
      else if (candidate != null) throw new CeteError('任务已变化，请刷新后再操作。', 'CETE_MESSAGE_CONFLICT')
    }
    return this.tasks.getTask(taskId)!
  }

  cancelAsyncTask(taskId: string): CollabTaskRecord {
    const existing = this.tasks.getTask(taskId)
    if (!existing) {
      throw new CeteError(`Task "${taskId}" not found.`, 'CETE_NOT_FOUND')
    }
    if (existing.mode !== 'async') throw new CeteError('Only background tasks can be cancelled independently.', 'CETE_INVALID_ARGS')
    const cancelled = this.tasks.markCancelled(taskId, '任务已由用户取消')
    if (!cancelled) return this.tasks.getTask(taskId) ?? existing
    this.executor.stop(taskId)
    const owner = this.store.getBot(cancelled.ownerId)
    if (owner) this.advanceAfterAsyncTask(cancelled, owner, undefined, cancelled.postResultToConversation !== false)
    else cascadeFailDependents(this.tasks, cancelled)
    return cancelled
  }

  private advanceAfterAsyncTask(
    settledTask: CollabTaskRecord,
    owner: BotRecord,
    dmOut: { text: string; handoffTargets?: BotRecord[]; assignments?: Map<string, string> } | undefined,
    postResultToConversation: boolean,
  ): void {
    if (this.disposed) return
    continueTaskChain({
      tasks: this.tasks, store: this.store,
      dispatchAsyncTask: input => this.dispatchAsyncTask(input),
      startReadyTask: task => this.startReadyTask(task),
      afterDispatch: (chainId, wake) => {
        // A fast worker may finish before the coordinator dispatches its siblings.
        const run = chainId && this.activeRuns.get(chainId)
        if (!run) return wake()
        const previous = run.afterDispatch
        run.afterDispatch = () => {
          previous?.()
          wake()
        }
      },
    }, settledTask, owner, dmOut, postResultToConversation)
  }

  isExtractingMemories(conversationId: string): boolean {
    return this.maintenance.isExtractingMemories(conversationId)
  }

  extractMemoriesForRun(
    target: BotRecord,
    userMessage: MessageRecord,
    replies: MessageRecord[],
    options?: { sessionId?: string; force?: boolean; signal?: AbortSignal },
  ): Promise<number> {
    return this.maintenance.extractMemoriesForRun(target, userMessage, replies, options)
  }

  draftConsolidation(sources: MemorySource[]) {
    return this.maintenance.draftConsolidation(sources)
  }

  draftSkillFromConversation(
    botId: string,
    options?: { sessionId?: string; messageId?: string; scope?: 'turn' | 'recent3'; hint?: string; signal?: AbortSignal },
  ): Promise<SkillDraft> {
    return this.maintenance.draftSkillFromConversation(botId, options)
  }

  get desktop() { return safeGetService(this.ctx, 'ceteDesktop') === true }

  getPermissionPresets() {
    return availablePermissionPresets(this.ctx)
  }

  async getStatus(): Promise<CeteStatusSnapshot> {
    const bots = this.store.listBots()
    const skills = this.store.listSkills()
    const memCounts = this.memory.counts()
    const { models, defaultSelection } = await listHostModels(this.ctx)
    return {
      ok: true,
      version: this.version,
      workspaceHost: {
        platform: process.platform,
        systemDrive: process.platform === 'win32' ? process.env.SystemDrive?.match(/^[a-z]:$/i)?.[0] : undefined,
      },
      dataDir: this.store.dataDir,
      damaged: damagedFiles(this.store.dataDir),
      botsCount: bots.filter(b => b.kind === 'bot').length,
      roomsCount: bots.filter(b => b.kind === 'room').length,
      skillsCount: skills.length,
      memoriesCount: memCounts.active,
      pendingMemoriesCount: memCounts.pending,
      activeTasksCount: this.tasks.countActiveTasks(),
      unreadInboxCount: this.tasks.inbox.unreadCount('user'),
      activeRunsCount: this.activeRuns.size,
      hasLlm: Boolean(safeGetService(this.ctx, 'llm')),
      hasAgents: Boolean(safeGetService(this.ctx, 'agents')),
      hasJobs: Boolean(safeGetService(this.ctx, 'jobs')),
      hasApproval: Boolean(safeGetService(this.ctx, 'approval')),
      permissionPresets: this.getPermissionPresets(),
      defaultSelection: effectiveSelection(this.getConfig(), models, defaultSelection),
      models,
    }
  }

  /** Everything that needs the user, across conversations. Polling also proves someone can answer. */
  attention(): AttentionSnapshot {
    this.approvals.markSeen()
    const running = new Set(this.executor.busyOwners())
    for (const run of this.activeRuns.values()) running.add(run.botId)
    const rooms = new Map(this.store.listBots().filter(bot => bot.kind === 'room').map(room => [room.id, new Set(room.memberIds)]))
    return {
      approvals: this.approvals.list(), failures: this.store.listFailures(),
      tasks: rooms.size ? this.tasks.issues(rooms) : [], running: [...running],
    }
  }

  /**
   * Semantic routing for messages that address nobody, or only talk about a member.
   * Uses a tiny structured LLM call to choose which member(s) should respond, falling back
   * to one active owner or the first member on unparseable output or error.
   */
  private async routeRoomSpeakers(
    room: BotRecord,
    allMembers: BotRecord[],
    userText: string,
    hostToolNames: ReadonlySet<string>,
    cfg: ResolvedCeteConfig,
    signal: AbortSignal,
    mentioned: BotRecord[],
    sessionId?: string,
  ): Promise<BotRecord[]> {
    if (!allMembers.length) return []
    const fallback = () => {
      if (mentioned.length) return mentioned
      const active = this.tasks.listTasks({ preview: true, conversationId: room.id, sessionId, status: 'active', limit: 20 })
        .find(task => task.mode !== 'sync' && allMembers.some(member => member.id === task.ownerId))
      return [allMembers.find(m => m.id === active?.ownerId) ?? allMembers[0]!]
    }
    const llm = safeGetService<LlmRuntime>(this.ctx, 'llm')
    if (!llm) return fallback()

    const { controller, cleanup } = combineSignals(signal, 12_000)
    try {
      const route = await resolveModelRoute(
        this.ctx,
        { modelConfig: { source: 'dsh', maxTokens: 200, temperature: 0 } },
        cfg, { purpose: 'routing' },
      ).catch(() => resolveModelRoute(this.ctx, allMembers[0]!, cfg))
      if (route.source !== 'dsh') return fallback()

      const { system, prompt } = buildRoutingPrompt(room, allMembers, hostToolNames, userText,
        this.maintenance.forPrompt(room.id, this.store.getMessages(historyTarget(room.id, sessionId), { limit: 5 })))
      route.meter = this.usage.meter(route, { room: room.id, kind: 'routing' })
      const out = await this.chatRunner.run(
        route,
        system,
        [{ role: 'user', content: prompt }],
        controller.signal,
      )
      return parseSpeakers(out.text, allMembers) ?? fallback()
    } catch (err) {
      if (signal.aborted) throw err
      return fallback()
    } finally {
      cleanup()
    }
  }

  compactHistory(
    botIdOrName: string,
    options?: { sessionId?: string; keepRecent?: number; signal?: AbortSignal },
  ): Promise<{ compaction: CompactionSummary | null; summarizedNow: number }> {
    return this.maintenance.compactHistory(botIdOrName, options)
  }

  private taskContent(message: MessageRecord): string {
    const attachments = message.attachments ?? []
    return [
      formatQuotedContext(message),
      message.text,
      attachments.length ? buildAttachmentContext(this.store, attachments) : '',
    ].filter(Boolean).join('\n\n')
  }

  private dispatchDuringRun(room: BotRecord, members: BotRecord[], item: OutgoingMessage) {
    const attachments = resolveAttachments(this.store, item.attachmentIds, undefined, this.getConfig().maxAttachmentMb)
    const message = this.store.appendMessage(historyTarget(room.id, item.sessionId), {
      role: 'user', text: item.text, attachments, explicitSkillIds: item.explicitSkillIds,
      ...sanitizeQuotes(item), status: 'done',
    })
    const coordinator = room.roomMode === 'coordinator' ? this.store.requireBot(room.memberIds[0]!) : undefined
    this.dispatchBackgroundTasks(room, `run-${randomUUID().slice(0, 10)}`, 'parallel', members, this.taskContent(message), coordinator, item.sessionId)
  }

  private dispatchBackgroundTasks(
    target: BotRecord, runId: string, dispatch: 'sequence' | 'parallel',
    initialSpeakers: BotRecord[], originalTaskContent: string, coordinatorBot?: BotRecord, sessionId?: string,
  ): MessageRecord {
    const dispatched: CollabTaskRecord[] = []
    this.tasks.transaction(() => {
      for (const sp of initialSpeakers) {
        const shouldWakeCoord = Boolean(coordinatorBot && coordinatorBot.id !== sp.id)
        const t = this.dispatchAsyncTask({
          ownerIdOrName: sp.id,
          deferStart: true,
          chainId: runId,
          objective: originalTaskContent,
          dependsOnTaskIds: dispatch === 'sequence' && dispatched.length ? [dispatched.at(-1)!.id] : undefined,
          requesterId: 'user',
          requesterName: '用户',
          conversationId: target.id, sessionId,
          conversationName: target.name,
          ...(shouldWakeCoord ? { notifyBotId: coordinatorBot!.id, notifyBotName: coordinatorBot!.name } : {}),
          postResultToConversation: true,
        })
        dispatched.push(t)
      }
    })
    for (const task of dispatched) {
      if (task.status === 'pending') this.startReadyTask(task)
    }
    const ackBot = dispatched[0] ? initialSpeakers[0]! : target
    const names = dispatched.map(task => '@' + task.ownerName).join(dispatch === 'sequence' ? ' → ' : ' · ')
    const text = '**[已后台派发 · ' + (dispatch === 'sequence' ? '按点名顺序执行' : '并行执行') + ']** ' + names
    return this.taskAcknowledgement(target, ackBot, text, sessionId)
  }

  private taskAcknowledgement(target: BotRecord, speaker: BotRecord, text: string, sessionId?: string): MessageRecord {
    return this.store.appendMessage(historyTarget(target.id, sessionId), {
      role: 'bot',
      senderId: speaker.id,
      senderName: speaker.name,
      senderColor: speaker.avatarColor,
      ...(speaker.avatarPreset ? { senderAvatar: speaker.avatarPreset } : {}),
      text,
      modeUsed: speaker.mode,
      status: 'done',
    })
  }

  async ask(options: AskOptions): Promise<AskResult> {
    if (options.signal?.aborted) {
      throw new CeteError('Run cancelled.', 'CETE_ABORTED')
    }
    const cfg = this.getConfig()
    const targetId = this.store.requireBot(options.botIdOrName).id
    const sessionId = this.store.resolveSessionId(targetId, options.sessionId, true)
    const cleanContext = sessionId ? this.store.getSession(targetId, sessionId).contextMode === 'clean' : false
    const ref = historyTarget(targetId, sessionId)
    let eventSeq = 0
    const resumeMessageId = String(options.resumeFromMessageId || '').trim()
    const text = String(options.text || '').trim()

    const runId = `run-${randomUUID().slice(0, 10)}`
    let reportedEventError = false
    const emit = (event: CeteStreamEvent): void => {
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
    const cleanup = (): void => {
      if (options.signal) options.signal.removeEventListener('abort', onParentAbort)
    }

    const conversation = this.store.claimRun(ref)
    let emitRunErrorOnThrow = false
    const replies: MessageRecord[] = []
    try {
      const target = this.store.requireBot(targetId)
      const attachments = resolveAttachments(this.store, options.attachmentIds, options.files, cfg.maxAttachmentMb)
      if (!resumeMessageId && !text && attachments.length === 0) {
        throw new CeteError('Message text and attachments cannot both be empty.', 'CETE_INVALID_ARGS')
      }
      const turnTimeoutSec = Math.min(Math.max(Number(options.timeoutSec || target.timeoutSec || cfg.defaultTimeoutSec), 10), 1800)
      if (options.signal) {
        if (options.signal.aborted) onParentAbort()
        else options.signal.addEventListener('abort', onParentAbort, { once: true })
      }
      controller.signal.throwIfAborted()
      this.activeRuns.set(runId, { runId, sessionId, botId: target.id, controller, startedAtMs: Date.now() })
      const allMembers: BotRecord[] = target.kind === 'room'
        ? (() => {
            const members = target.memberIds
              .map(id => this.store.getBot(id))
              .filter((b): b is BotRecord => Boolean(b && b.kind === 'bot'))
            if (members.length === 0) {
              throw new CeteError(
                `Room "${target.name}" has no member bots. Add bots to the room first.`,
                'CETE_INVALID_ARGS',
              )
            }
            return members
          })()
        : [target]

      const dispatch = options.dispatchMode ?? (options.asyncDispatch ? 'parallel' : 'chat')
      const review = dispatch === 'review'
        ? reviewAssignment(text, target.kind === 'room' ? allMembers : [], options.reviewReworks) : undefined
      const background = dispatch === 'parallel' || dispatch === 'sequence'
      if (dispatch === 'sequence') validateSequence(text, allMembers)
      const roomMode: RoomMode = target.kind === 'room'
        ? (dispatch === 'coordinator' ? 'coordinator' : options.roomMode ?? target.roomMode ?? DEFAULT_ROOM_MODE)
        : 'once'
      const maxTurns = target.kind === 'room'
        ? Math.min(Math.max(Math.round(Number(options.maxTurns ?? target.maxTurns ?? 8) || 8), 1), 16)
        : 1

      let resumeHistory: MessageRecord[] | undefined
      let resumeContext: MessageRecord['resumeContext']
      let userMessage: MessageRecord
      let originalTaskContent: string
      let queue: QueuedTurn[]
      let initialSpeakers: BotRecord[]
      let pendingCoordinatorSynthesis = false
      const coordinatorBot = target.kind === 'room' && roomMode === 'coordinator' ? allMembers[0] : undefined

      if (resumeMessageId) {
        const checkpoint = this.store.getResumeContext(ref, resumeMessageId)
        const { failedMsg, prevUser, preceding } = checkpoint
        const resumeSpeaker = target.kind === 'room'
          ? (allMembers.find(m => m.id === failedMsg.senderId) ?? (failedMsg.senderId ? this.store.getBot(failedMsg.senderId) : undefined))
          : target
        if (!resumeSpeaker || resumeSpeaker.kind !== 'bot') {
          throw new CeteError('Original speaker is no longer available to resume.', 'CETE_NOT_FOUND')
        }
        resumeHistory = preceding
        resumeContext = checkpoint.resumeContext
        userMessage = prevUser
        originalTaskContent = this.taskContent(userMessage)
        initialSpeakers = [resumeSpeaker]
        queue = [{
          bot: resumeSpeaker,
          objective: failedMsg.handoffObjective,
          ...(failedMsg.replyToBotId && failedMsg.replyToBotName
            ? { replyTo: { id: failedMsg.replyToBotId, name: failedMsg.replyToBotName } }
            : {}),
          round: failedMsg.round ?? 1,
          ...(failedMsg.together ? { together: failedMsg.together } : {}),
        }]
        if (target.kind === 'room' && roomMode === 'coordinator' && coordinatorBot && resumeSpeaker.id !== coordinatorBot.id) {
          pendingCoordinatorSynthesis = true
        }
        emit({ type: 'run-start', runId, botId: target.id, userMessage })
        emitRunErrorOnThrow = true
      } else {
        const cleanExplicitSkills = [...new Set((options.explicitSkillIds ?? []).map(s => String(s).trim()).filter(Boolean))]
        userMessage = this.store.appendMessage(historyTarget(target.id, sessionId), {
          role: 'user',
          text,
          attachments,
          ...(cleanExplicitSkills.length > 0 ? { explicitSkillIds: cleanExplicitSkills } : {}),
          ...sanitizeQuotes(options),
          ...(options.dmFrom ? {
            dmFromBotId: options.dmFrom.id,
            dmFromBotName: options.dmFrom.name,
            dmFromColor: options.dmFrom.color,
            ...(options.dmFrom.avatar ? { dmFromAvatar: options.dmFrom.avatar } : {}),
          } : {}),
          status: 'done',
        })
        emit({ type: 'run-start', runId, botId: target.id, userMessage })
        emitRunErrorOnThrow = true

        const hostToolNamesForRoute = new Set((await this.catalog.effective()).map(t => t.name))
        controller.signal.throwIfAborted()
        let stages: BotRecord[][]
        const explicitUserMentions = target.kind === 'room'
          ? extractExplicitRoomMentions(text, allMembers)
          : []
        if (target.kind === 'room') {
          // The user's own choice of speakers. A router could return fewer and drop someone silently.
          stages = planSpeakers(text, allMembers, options.replyOrder)
          const addressed = [...new Set(stages.flat())]
          if (review) {
            initialSpeakers = [review.owner]
          } else if (dispatch === 'coordinator') {
            initialSpeakers = [allMembers[0]!]
          } else if (addressed.length) {
            initialSpeakers = addressed
          } else if (roomMode === 'coordinator' && !explicitUserMentions.length) {
            initialSpeakers = [allMembers[0]!]
          } else if (roomMode === 'relay' || explicitUserMentions.length) {
            initialSpeakers = await this.routeRoomSpeakers(
              target,
              allMembers,
              text,
              hostToolNamesForRoute,
              cfg,
              controller.signal,
              explicitUserMentions, sessionId,
            )
            stages = [initialSpeakers]
          } else {
            initialSpeakers = allMembers
            // Independent first views, then a discussion. Single-round members answer in turn.
            stages = roomMode === 'roundtable' ? [allMembers] : allMembers.map(member => [member])
          }
          if (dispatch === 'coordinator' || !stages.length) stages = [initialSpeakers]
        } else {
          initialSpeakers = [target]
          stages = [initialSpeakers]
        }

        if (controller.signal.aborted) throw new CeteError('Run cancelled.', 'CETE_ABORTED')
        originalTaskContent = this.taskContent(review ? { ...userMessage, text: review.objective } : userMessage)

        let ack: MessageRecord | undefined
        if (review) {
          const task = this.dispatchAsyncTask({
            ownerIdOrName: review.owner.id, reviewText: review.objective, reviewerId: review.reviewer.id, reviewReworks: review.limit,
            requestMessageId: userMessage.id,
            conversationId: target.id, sessionId, chainId: runId, postResultToConversation: true,
            objective: originalTaskContent,
          })
          ack = this.taskAcknowledgement(target, review.owner,
            `**[交付验收]** @${review.owner.name} 执行，@${review.reviewer.name} 只读验收，最多返工 ${review.limit} 次。任务 \`${task.id}\``, sessionId)
        } else if (target.kind === 'room' && explicitUserMentions.length === 1 && dispatch === 'chat'
          && text.trimStart().toLowerCase().startsWith('@' + explicitUserMentions[0]!.name.toLowerCase())) {
          const recipient = explicitUserMentions[0]!
          const reply = taskCommandReply(this, target.id, recipient, text, originalTaskContent, sessionId)
          if (reply) ack = this.taskAcknowledgement(target, recipient, reply, sessionId)
        } else if (target.kind === 'room' && background) {
          ack = this.dispatchBackgroundTasks(target, runId, dispatch, initialSpeakers, originalTaskContent, coordinatorBot, sessionId)
        }
        if (ack) {
          emitRunErrorOnThrow = false
          emit({ type: 'bot-done', runId, botId: ack.senderId!, message: ack })
          emit({ type: 'run-done', runId, replies: [ack] })
          return { runId, ...(sessionId ? { sessionId } : {}), target, userMessage, replies: [ack] }
        }

        queue = openingTurns(stages)
      }

      const hostToolNames = new Set(this.listHostTools().map(t => t.name))
      const collabContext: CollaborationContext = target.kind === 'room'
        ? {
            chainId: runId,
            room: target,
            conversationId: target.id, sessionId, cleanContext,
            conversationName: target.name,
            peers: allMembers,
            dmBudget: { remaining: MAX_DM_CALLS_PER_RUN },
          }
        : {
            conversationId: target.id, sessionId, cleanContext,
            conversationName: target.name,
            peers: this.store.listBots().filter(b => b.kind === 'bot' && b.id !== target.id),
            dmBudget: { remaining: MAX_DM_CALLS_PER_RUN },
          }

      collabContext.onDmActivity = (botId, senderName, active) => {
        emit({ type: 'dm-activity', runId, botId, senderName, active })
      }

      const services = {
        ctx: this.ctx, store: this.store, tasks: this.tasks, scheduler: this.scheduler,
        memory: this.memory, usage: this.usage, maintenance: this.maintenance, agentRunner: this.agentRunner, chatRunner: this.chatRunner,
      }
      const run = {
        runId, target, userMessage, originalTaskContent, options, cfg, signal: controller.signal, emit,
        turnTimeoutSec, roomMode, initialSpeakers, maxTurns, coordinatorBot, collabContext, hostToolNames, replies,
        resumeHistory, removePassedReply: conversation.removePassedReply,
        resumeContext: resumeContext ?? { userMessageId: userMessage.id, beforeSeq: userMessage.seq + 1 },
      }
      let turnsExecuted = 0
      let consecutivePasses = 0

      while (queue.length > 0 && turnsExecuted < maxTurns) {
        if (controller.signal.aborted) {
          throw new CeteError('Run cancelled.', 'CETE_ABORTED')
        }
        // Usually one member. Several when the user addressed them together.
        const turns = takeTurns(queue, maxTurns - turnsExecuted)
        const firstTurn = turnsExecuted + 1
        turnsExecuted += turns.length

        const replacesMessageId = firstTurn === 1 ? resumeMessageId || undefined : undefined
        const active = new Set(turns.map(turn => turn.bot.id))
        const emitQueueUpdate = (): void => {
          if (target.kind !== 'room') return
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
            return await executeSpeakerTurn(services, run, item, firstTurn + index, queue, replacesMessageId)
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
        if (target.kind !== 'room') continue

        for (const outcome of outcomes) {
          if (outcome.kind === 'pass') consecutivePasses += 1
          else if (outcome.kind === 'reply') consecutivePasses = 0
        }
        if (consecutivePasses >= initialSpeakers.length) break
        for (const [index, item] of turns.entries()) {
          const next = planRoomContinuation({
            mode: roomMode,
            current: item,
            queue,
            initialSpeakers,
            turnsRemaining: maxTurns - turnsExecuted,
            coordinator: coordinatorBot,
            pendingSynthesis: pendingCoordinatorSynthesis,
            outcome: outcomes[index]!,
          })
          pendingCoordinatorSynthesis = next.pendingSynthesis
          if (!next.added.length) continue
          queue.push(...next.added)
          emitQueueUpdate()
        }
      }

      emitRunErrorOnThrow = false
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
        void this.extractMemoriesForRun(target, userMessage, replies, { sessionId })
      }
      return { runId, ...(sessionId ? { sessionId } : {}), target, userMessage, replies }
    } catch (err) {
      if (emitRunErrorOnThrow) {
        const msg = errorMessage(err)
        emit({ type: 'run-error', runId, error: msg })
      }
      throw err
    } finally {
      cleanup()
      const afterDispatch = this.activeRuns.get(runId)?.afterDispatch
      this.activeRuns.delete(runId)
      conversation.release()
      if (!this.disposed) afterDispatch?.()
    }
  }

  /**
   * Launch an asynchronous Bot/Room turn tracked by DSH's native `ctx.jobs` registry
   * so completion automatically wakes/notifies the owning agent session.
   * Returns `null` if `ctx.jobs` or a job controller (`tool-jobs`) is unavailable.
   */
  tryStartBackgroundJob(
    options: AskOptions & { owner?: SessionId; callId?: string; rootCallId?: string },
  ): { jobId: JobId; target: BotRecord } | null {
    const jobs = safeGetService<BackgroundJobs>(this.ctx, 'jobs')
    if (!jobs || typeof jobs.start !== 'function') return null

    const target = this.store.requireBot(options.botIdOrName)
    const label = `${target.name}: ${String(options.text || '').replace(/\s+/g, ' ').slice(0, 60)}`

    try {
      const jobId = jobs.start({
        kind: 'cete',
        label,
        ...(options.owner ? { owner: options.owner } : {}),
        run: (jobHandle) => {
          const ctrl = new AbortController()
          let activeRunId = ''
          const done = (async () => {
            try {
              jobHandle.updateProgress(`Waiting for ${target.name}…`)
              const result = await this.ask({
                ...options,
                signal: ctrl.signal,
                onEvent: (ev) => {
                  if (ev.type === 'run-start') activeRunId = ev.runId
                  if (ev.type === 'bot-start') {
                    jobHandle.updateProgress(`${ev.botName} (${ev.mode}) thinking…`)
                  } else if (ev.type === 'bot-done') {
                    const header = target.kind === 'room' ? `[${ev.message.senderName}] ` : ''
                    jobHandle.append(`${header}${ev.message.text}\n`, { channel: 'stdout' })
                  } else if (ev.type === 'bot-error') {
                    jobHandle.append(`[error] ${ev.error}\n`, { channel: 'stderr' })
                  }
                },
              })
              const doneReplies = result.replies.filter(r => r.status === 'done')
              if (result.replies.length > 0 && doneReplies.length === 0) {
                const detail = result.replies.map(r => r.error).filter(Boolean).join('; ') || 'All speakers failed.'
                return { status: 'failed' as const, detail }
              }
              const summaryText = doneReplies
                .map(r => (target.kind === 'room' ? `[${r.senderName}]: ${r.text}` : r.text))
                .join('\n\n')
              return {
                status: 'completed' as const,
                result: summaryText || '(no reply)',
              }
            } catch (err) {
              if (ctrl.signal.aborted || isAbortError(err)) {
                return { status: 'killed' as const, detail: errorMessage(err) }
              }
              return { status: 'failed' as const, detail: errorMessage(err) }
            }
          })()

          return {
            cancel: (reason?: string) => {
              ctrl.abort(new CeteError(reason || 'Job cancelled.', 'CETE_ABORTED'))
              if (activeRunId) this.cancelRun(activeRunId)
            },
            done,
          }
        },
      })
      return { jobId, target }
    } catch (err) {
      // If no job controller is attached (JOB_CONTROLLER_UNAVAILABLE), let caller fall back cleanly
      if (err && typeof err === 'object' && (err as { code?: string }).code === 'JOB_CONTROLLER_UNAVAILABLE') {
        return null
      }
      throw err
    }
  }
}
