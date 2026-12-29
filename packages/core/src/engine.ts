import { setTimeout as sleep } from 'node:timers/promises'
import type { MemorySource } from '@cete/contracts/consolidation.ts'
import { historyTarget } from '@cete/contracts/sessions/catalog.ts'
import type {
  AttentionSnapshot, BotRecord, CeteStatusSnapshot, CollabTaskLiveProgress, CollabTaskRecord,
  CompactionSummary, HostToolInfo, MessageRecord, RunningCommand, TeamDraft,
} from '@cete/contracts/types.ts'
import { ApprovalDesk } from './approvals.ts'
import { startBackgroundJob } from './background-job.ts'
import { ConversationRuns, type AskOptions, type AskResult } from './collaboration/conversation.ts'
import { CollaborationService } from './collaboration/service.ts'
import { draftTeam } from './collaboration/team-draft.ts'
import { type RawCeteConfig, readCeteConfig, type ResolvedCeteConfig } from './config.ts'
import { ConversationMaintenance } from './context/maintenance.ts'
import { CeteError } from './errors.ts'
import { AgentScheduler } from './execution/scheduler.ts'
import { CeteMemoryService } from './memory/service.ts'
import { MessageOutbox } from './messages/outbox.ts'
import { effectiveSelection, listHostModels } from './model-routing.ts'
import { CeteSchedules } from './schedules.ts'
import { type BackgroundJobs, type Context, safeGetService } from './services.ts'
import type { SkillDraft } from './skills/generator.ts'
import { damagedFiles } from './storage/damaged.ts'
import type { CeteStore } from './store.ts'
import { searchSources } from './studios/sources.ts'
import type { AcceptancePolicy } from './tasks/acceptance.ts'
import { BackgroundTasks } from './tasks/background.ts'
import type { DispatchTaskInput } from './tasks/continuation.ts'
import { TaskExecutor, type TaskVerifier, TASK_LEASE_HEARTBEAT_MS } from './tasks/executor.ts'
import { GoalService } from './tasks/goals.ts'
import { reportTaskError } from './tasks/lifecycle.ts'
import { CeteTaskInboxService } from './tasks/service.ts'
import { AgentTurnRunner } from './turns/agent.ts'
import { ChatTurnRunner } from './turns/chat.ts'
import { TurnImages } from './turns/images.ts'
import { availablePermissionPresets } from './turns/permissions.ts'
import type { SessionId } from './turns/protocol.ts'
import { TeammateRunner } from './turns/teammate.ts'
import { ToolCatalog } from './turns/tool-catalog.ts'
import { UsageLedger } from './usage.ts'

const MAX_COMMAND_ROUNDS = 8

/** Builds the services once and is the single entry point for the plugin, Desktop and routes. */
export class CeteRuntime {
  readonly usage: UsageLedger
  private recoveryTimer?: ReturnType<typeof setInterval>
  private readonly scheduler: AgentScheduler
  private readonly executor: TaskExecutor
  private readonly collaboration: CollaborationService
  private readonly teammate: TeammateRunner
  private readonly conversations: ConversationRuns
  private readonly background: BackgroundTasks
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
      (room, members, item) => this.conversations.dispatchDuringRun(room, members, item),
      (target, sessionId) => this.conversations.find(target, sessionId),
    )
    this.scheduler = new AgentScheduler(store.dataDir, ownerId => {
      if (this.disposed) return
      try {
        const next = this.tasks.runs.nextPending(ownerId)
        if (next) this.background.startReady(next)
      } catch (error) { reportTaskError('pending task dispatch failed', error) }
    })
    this.executor = new TaskExecutor(
      this.tasks, store, () => this.getConfig(),
      (sender, owner, prompt, context, config, live, timeoutSec) => this.teammate.run(
        sender, owner, prompt, context, config, live.controller.signal, [sender.id, owner.id],
        undefined, undefined, { isAsyncTask: true, timeoutSec, allowHandoff: context.allowHandoff, liveState: live },
      ),
      (task, owner, output, post) => this.background.advance(task, owner, output, post),
      (task, guidance, refs) => {
        void this.maintenance.learnFromTask(task, guidance, () => {
          const current = this.tasks.getTask(task.id)
          return current?.status === task.status && current.updatedAtMs === task.updatedAtMs
        }, refs)
      },
      refs => this.memory.publicationRefs(refs),
    )
    this.goals = new GoalService(this, id => this.executor.stop(id), task => this.background.startReady(task))
    this.collaboration = new CollaborationService({
      tasks: this.tasks, store, scheduler: this.scheduler,
      isDisposed: () => this.disposed,
      dispatchAsyncTask: input => this.background.dispatch(input),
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
    this.background = new BackgroundTasks({
      tasks: this.tasks, store, memory: this.memory, scheduler: this.scheduler, executor: this.executor,
      getConfig: () => this.getConfig(),
      isDisposed: () => this.disposed,
      canLearn: () => this.canLearnJudgments(),
      advanceGoal: chainId => this.goals.advance(chainId),
      afterDispatch: (chainId, wake) => this.conversations.afterDispatch(chainId, wake),
    })
    this.conversations = new ConversationRuns({
      services: {
        ctx, store, tasks: this.tasks, scheduler: this.scheduler, memory: this.memory, usage: this.usage,
        maintenance: this.maintenance, agentRunner: this.agentRunner, chatRunner: this.chatRunner,
      },
      background: this.background,
      collaboration,
      catalog: this.catalog,
      getConfig: () => this.getConfig(),
      isDisposed: () => this.disposed,
    })
    // Reconcile stale records immediately, but wait for injected execution services to run work.
    try {
      this.background.reconcile()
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

  recoverTasks(): void {
    if (this.disposed) return
    try {
      this.outbox.recover()
      const ready = this.background.reconcile()
      this.goals.recover()
      for (const task of ready) {
        try {
          this.background.startReady(task)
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

  ask(options: AskOptions): Promise<AskResult> {
    return this.conversations.ask(options)
  }

  /**
   * Let an agent pick its conversation up again after a background command. Waits while the conversation is busy.
   * A chain of these without a word from the user ends after a few rounds, because each one costs money.
   */
  async resumeAfterCommand(ref: { targetId: string; sessionId?: string }, text: string,
    finishedCommand: NonNullable<MessageRecord['finishedCommand']>): Promise<void> {
    while (!this.disposed) {
      if (this.store.getBot(ref.targetId)?.kind !== 'bot') return
      if (!this.conversations.find(ref.targetId, ref.sessionId, true)) {
        const said = this.store.getMessages(historyTarget(ref.targetId, ref.sessionId)).filter(m => m.role === 'user').slice(-MAX_COMMAND_ROUNDS)
        if (said.length === MAX_COMMAND_ROUNDS && said.every(m => m.finishedCommand)) return
        try {
          await this.ask({ botIdOrName: ref.targetId, sessionId: ref.sessionId, text, scheduled: true, finishedCommand })
          return
        } catch (error) {
          if (!(error instanceof CeteError) || error.code !== 'CETE_RUN_ACTIVE') throw error
        }
      }
      await sleep(2000)
    }
  }

  /** Commands that go on without a reply. Only a host with its own terminal has any. */
  get commands() {
    return safeGetService<{ list(): RunningCommand[]; stop(id: string): boolean }>(this.ctx, 'commands')
  }

  /** Run a turn as a DSH job. Returns `null` when the host has no job controller. */
  tryStartBackgroundJob(options: AskOptions & { owner?: SessionId; callId?: string; rootCallId?: string }) {
    const jobs = safeGetService<BackgroundJobs>(this.ctx, 'jobs')
    if (!jobs || typeof jobs.start !== 'function') return null
    return startBackgroundJob(jobs, this.store.requireBot(options.botIdOrName),
      request => this.ask(request), runId => this.cancelRun(runId), options)
  }

  draftTeam(instruction: string, singleRole: boolean, signal: AbortSignal): Promise<TeamDraft> {
    return draftTeam({ ctx: this.ctx, cfg: this.getConfig(), usage: this.usage, chatRunner: this.chatRunner }, instruction, singleRole, signal)
  }

  registerTaskVerifier(id: string, verify: TaskVerifier, policy?: AcceptancePolicy): () => void {
    return this.background.registerVerifier(id, verify, policy)
  }

  dispatchAsyncTask(input: DispatchTaskInput): CollabTaskRecord {
    return this.background.dispatch(input)
  }

  setTaskPaused(taskId: string, pause: boolean, reviewAtMs?: number): CollabTaskRecord {
    return this.background.setPaused(taskId, pause, reviewAtMs)
  }

  cancelAsyncTask(taskId: string): CollabTaskRecord {
    return this.background.cancel(taskId)
  }

  steerAsyncTask(taskId: string, guidance: string) {
    return this.background.steer(taskId, guidance)
  }

  answerTask(taskId: string, conversationId: string, questionId: string, value: unknown, quiet = false) {
    return this.background.answer(taskId, conversationId, questionId, value, quiet)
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

  listHostTools(): Array<{ name: string; description: string }> {
    return this.catalog.list().map(({ name, description }) => ({ name, description }))
  }

  listEffectiveHostTools(botId?: string): Promise<HostToolInfo[]> {
    return this.catalog.effective(botId)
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
    return this.conversations.count
  }

  getActiveRunIdForTarget(botId: string, sessionId?: string, exactSession = false): string | undefined {
    return this.conversations.find(botId, sessionId, exactSession)?.runId
  }

  cancelRun(runId: string): boolean {
    return this.conversations.cancel(runId)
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
    this.conversations.dispose()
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
      activeRunsCount: this.conversations.count,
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
    const running = new Set([...this.executor.busyOwners(), ...this.conversations.speakingBots()])
    const rooms = new Map(this.store.listBots().filter(bot => bot.kind === 'room').map(room => [room.id, new Set(room.memberIds)]))
    return {
      approvals: this.approvals.list(), commands: this.commands?.list() ?? [], failures: this.store.listFailures(),
      tasks: rooms.size ? this.tasks.issues(rooms) : [], running: [...running],
    }
  }

  compactHistory(
    botIdOrName: string,
    options?: { sessionId?: string; keepRecent?: number; signal?: AbortSignal },
  ): Promise<{ compaction: CompactionSummary | null; summarizedNow: number }> {
    return this.maintenance.compactHistory(botIdOrName, options)
  }
}
