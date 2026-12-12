import { parseTaskCommand } from './tasks/commands.ts'
import { MessageOutbox } from './messages/outbox.ts'
import { AgentScheduler } from './execution/scheduler.ts'
import { clip } from './text.ts'
import manifest from '../../package.json'
import { createHash, randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import type { JobRegistry, JobId } from '@deepseek-ai/dsh-jobs'
import type { LlmRuntime } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type {
  DispatchMode,
  CeteStatusSnapshot,
  CeteStreamEvent,
  BotRecord,
  CollabTaskLiveProgress,
  CollabTaskRecord,
  CompactionSummary,
  HostToolInfo,
  MessageRecord,
  RoomMode,
  ToolStep,
  TeamDraft,
} from '../shared/types.ts'
import { type RawCeteConfig, readCeteConfig, type ResolvedCeteConfig } from './config.ts'
import { CeteError, errorMessage, isAbortError } from './errors.ts'
import { BUTLER_CREATION_GUIDANCE, BUTLER_SYSTEM_PROMPT, LEGACY_BUTLER_PROMPT } from '../shared/butler.ts'
import { CeteSchedules } from './schedules.ts'
import { CeteMemoryService } from './memory/service.ts'
import { buildDeliveryStageSummary, cascadeFailDependents, reportTaskError } from './tasks/lifecycle.ts'
import {
  buildRoutingPrompt, speakerCapabilityHint, extractExplicitRoomMentions,
  isDirectAssignment, parseSpeakers, validateSequence,
} from './collaboration/router.ts'
import { planRoomContinuation, selectHandoffTargets, type QueuedTurn, type RoomTurnOutcome } from './collaboration/room-queue.ts'
import { combineSignals, combineSignalsWithWatchdog } from './watchdog.ts'
import {
  TaskExecutor, MAX_ASYNC_HOPS, MAX_DM_CALLS_PER_RUN, TASK_LEASE_HEARTBEAT_MS,
  describeProgress, MAX_STEER_FOLLOWUPS, type TaskProgress,
  type ActiveAsyncTaskState, type CollaborationContext, type TeammateResult,
} from './tasks/executor.ts'
import { CeteTaskInboxService } from './tasks/service.ts'
import { buildAttachmentContext, resolveAttachments } from './context/attachments.ts'
import { buildTurnContext } from './context/builder.ts'
import { buildAgentPrompt, buildChatHistory, buildConversationEntries } from './context/conversation.ts'
import { ConversationMaintenance } from './context/maintenance.ts'
import type { SkillDraft } from './skills/generator.ts'
import type { CeteStore } from './store.ts'

import { buildDmRosterHint, buildRoomContextHint } from './collaboration/prompts.ts'
import { MAX_DM_DEPTH, type CollaborationTurnTools } from './collaboration/turn-tools.ts'
import { listDshModels, resolveModelRoute } from './model-routing.ts'
import { safeGetService } from './services.ts'
import { ToolCatalog } from './turns/tool-catalog.ts'
import { runCustomOpenAiTurn } from './turns/custom-openai.ts'
import { DshAgentRunner } from './turns/dsh-agent.ts'
import { DshChatRunner } from './turns/dsh-chat.ts'
import { DshTurnImages } from './turns/dsh-images.ts'
import type { TurnOutput, TurnStreamCallbacks } from './turns/types.ts'

export { listDshModels } from './model-routing.ts'
export const CETE_VERSION = manifest.version

interface ActiveRun {
  afterDispatch?: () => void
  runId: string
  botId: string
  controller: AbortController
  startedAtMs: number
}

export interface AskOptions {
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
  signal?: AbortSignal
  onEvent?: (event: CeteStreamEvent) => void
  /** Optional parent DSH session id for native approval routing when invoked from a DSH agent tool. */
  parentSessionId?: SessionId
  /** Optional delegation depth when invoked from a DSH agent tool. */
  delegationDepth?: number
  /** Explicit skill IDs invoked by the user via /skill picker. */
  explicitSkillIds?: string[]
  /** Breakpoint resume: retry/continue starting from this aborted or failed bot message without re-running earlier speakers. */
  resumeFromMessageId?: string
  /** Internal: attribution when a message is sent by another Bot via cete_dm. */
  dmFrom?: { id: string; name: string; color: string; avatar?: string }
  /** Internal: active DM call stack for cycle/depth prevention. */
  dmCallStack?: string[]
}

export interface AskResult {
  runId: string
  target: BotRecord
  userMessage: MessageRecord
  replies: MessageRecord[]
}

const MAX_TASKS_PER_CHAIN = 24

const MAX_DM_MESSAGE_CHARS = 8_000
const ROUNDTABLE_PASS_RE = /^`?\[PASS\]`?[.。!！]?$/i

export class CeteRuntime {
  private recoveryTimer?: ReturnType<typeof setInterval>
  private readonly scheduler: AgentScheduler
  private readonly executor: TaskExecutor
  private readonly consultations = new Map<string, {
    progress: TaskProgress
    signal: AbortSignal
    guidance: string
    rounds: number
  }>()
  private readonly activeRuns = new Map<string, ActiveRun>()
  private readonly chatRunner: DshChatRunner
  private readonly agentRunner: DshAgentRunner
  private readonly maintenance: ConversationMaintenance
  private readonly catalog: ToolCatalog
  private disposed = false
  readonly schedules = new CeteSchedules(this)
  readonly memory: CeteMemoryService
  readonly outbox: MessageOutbox
  readonly tasks: CeteTaskInboxService

  constructor(
    private readonly ctx: Context,
    private readonly store: CeteStore,
    private readonly rawConfig?: RawCeteConfig,
  ) {
    this.memory = new CeteMemoryService(this.store.dataDir)
    this.tasks = new CeteTaskInboxService(this.store.dataDir)
    this.outbox = new MessageOutbox(this.tasks.database, options => this.ask(options))
    this.scheduler = new AgentScheduler(store.dataDir, ownerId => {
      if (this.disposed) return
      try {
        const next = this.tasks.nextPending(ownerId)
        if (next) this.startReadyTask(next)
      } catch (error) { reportTaskError('pending task dispatch failed', error) }
    })
    this.executor = new TaskExecutor(
      this.tasks, store, () => this.getConfig(),
      (sender, owner, prompt, context, config, live, timeoutSec) => this.runTeammateDmTurn(
        sender, owner, prompt, context, config, live.controller.signal, [sender.id, owner.id],
        undefined, undefined, { isAsyncTask: true, timeoutSec, allowHandoff: context.allowHandoff, liveState: live },
      ),
      (task, owner, output, post) => this.advanceAfterAsyncTask(task, owner, output, post),
    )
    const collaboration: CollaborationTurnTools = {
      executeDelegateAsync: this.executeDelegateAsync.bind(this),
      queryTaskStatusSummary: this.queryTaskStatusSummary.bind(this),
      executeRoomHandoff: this.executeRoomHandoff.bind(this),
      executeTeammateDm: this.executeTeammateDm.bind(this),
    }
    const images = new DshTurnImages(ctx, store)
    this.chatRunner = new DshChatRunner(ctx, images, collaboration)
    this.maintenance = new ConversationMaintenance(
      ctx, store, this.memory, this.chatRunner, () => this.getConfig(), () => this.disposed,
    )
    this.catalog = new ToolCatalog(ctx, store)
    this.agentRunner = new DshAgentRunner({
      ctx,
      store,
      memory: this.memory,
      images,
      collaboration,
      getConfig: () => this.getConfig(),
      recordDiscoveredPresetTools: defs => this.catalog.recordPreset(defs),
      forwardGuidance: live => this.executor.forwardGuidance(live),
    })
    // Reconcile stale records immediately, but wait for injected execution services to run work.
    try {
      this.tasks.reconcileInterruptedTasks()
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

  recoverTasks(): void {
    if (this.disposed) return
    try {
      this.outbox.recover()
      const { ready } = this.tasks.reconcileInterruptedTasks()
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
      this.tasks.retryNotices()
    } catch (error) {
      reportTaskError('inbox retry failed', error)
    }
  }

  private resolveTaskOwner(task: CollabTaskRecord): BotRecord | undefined {
    const owner = this.store.getBot(task.ownerId)
    const conversation = this.store.getBot(task.conversationId)
    const parent = task.parentTaskId && this.tasks.getTask(task.parentTaskId)
    if (!owner || owner.kind !== 'bot' || owner.id !== task.ownerId || !conversation || conversation.id !== task.conversationId ||
      (conversation.kind === 'room' && !conversation.memberIds.includes(owner.id)) ||
      (parent && parent.conversationId !== task.conversationId)) return undefined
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
    const releaseAgent = this.scheduler.tryAcquire(owner)
    if (!releaseAgent) {
      this.tasks.markReady(task.id)
      return
    }
    void this.executor.execute(task, owner, task.postResultToConversation !== false)
      .finally(releaseAgent)
      .catch(error => reportTaskError('background execution failed', error, task.id))
  }

  getTaskLiveProgress(taskId: string): CollabTaskLiveProgress | undefined {
    const dm = this.consultations.get(taskId)
    if (dm && !dm.signal.aborted) return describeProgress(dm.progress, dm.rounds < MAX_STEER_FOLLOWUPS)
    return this.executor.getTaskLiveProgress(taskId)
  }

  attachLiveProgress(tasks: CollabTaskRecord[]): CollabTaskRecord[] {
    return tasks.map(t => {
      const live = t.status === 'running' ? this.getTaskLiveProgress(t.id) : undefined
      return live ? { ...t, liveProgress: live } : t
    })
  }

  steerConsultation(taskId: string, message: string) {
    const dm = this.consultations.get(taskId)
    const text = message.trim()
    if (!dm || dm.signal.aborted || this.disposed || dm.rounds >= MAX_STEER_FOLLOWUPS) {
      throw new CeteError('本次协作已结束或无法继续补充，未发送。', 'CETE_INVALID_ARGS')
    }
    if (!text || dm.guidance.length + text.length + 1 > MAX_DM_MESSAGE_CHARS) {
      throw new CeteError('补充要求为空或累计超过长度限制，未发送。', 'CETE_INVALID_ARGS')
    }
    dm.guidance += '\n' + text
    return { taskId, delivered: 'queued' as const }
  }

  steerAsyncTask(taskId: string, rawGuidance: string): { taskId: string; ownerName: string; delivered: 'live' | 'queued' } {
    const guidance = String(rawGuidance || '').trim()
    if (!guidance) {
      throw new CeteError('Guidance message cannot be empty.', 'CETE_INVALID_ARGS')
    }
    const task = this.tasks.getTask(taskId)
    if (!task) {
      throw new CeteError(`Task "${taskId}" not found.`, 'CETE_NOT_FOUND')
    }
    if (!this.tasks.enqueueGuidance(taskId, `\n\n[用户补充指令] ${guidance}`)) {
      throw new CeteError('任务已结束或补充指令超出长度限制，未发送。', 'CETE_INVALID_ARGS')
    }
    const delivered = this.executor.steer(taskId) ? 'live' : 'queued'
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
    const cfg = this.getConfig()
    const route = await resolveModelRoute(this.ctx, { modelConfig: { source: 'dsh', maxTokens: 1800 } }, cfg)
    const { controller, cleanup } = combineSignals(signal, cfg.defaultTimeoutSec * 1000)
    try {
      const output = await this.chatRunner.run(route, [
        'Draft a Cete role or project channel in the language of the user. Output only a JSON object.',
        'Schema: { "name": string, "description": string, "roles": [{ "name": string, "description": string, "mode": "chat" or "agent", "systemPrompt": string }] }.',
        singleRole ? 'Return exactly one role and an empty team name.' : 'Return 2 to 8 distinct roles and a project name.',
        'Use agent only for jobs that need files or native tools. Never include credentials, a custom endpoint, or file locations.',
      ].join(' '), [{ role: 'user', content: instruction.trim() }], controller.signal)
      try {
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
        return { name, description: String(draft.description ?? '').slice(0, 200), roles }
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

  getStore(): CeteStore {
    return this.store
  }

  getActiveRunsCount(): number {
    return this.activeRuns.size
  }

  private findActiveRunForTarget(botId: string): ActiveRun | undefined {
    for (const run of this.activeRuns.values()) {
      if (run.botId === botId) return run
    }
    return undefined
  }

  getActiveRunIdForTarget(botId: string): string | undefined {
    return this.findActiveRunForTarget(botId)?.runId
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
    this.schedules.dispose()
    clearInterval(this.recoveryTimer)
    this.executor.dispose()
    this.outbox.dispose()
    this.scheduler.dispose()
    this.tasks.dispose()
    this.memory.dispose()
    for (const run of this.activeRuns.values()) {
      run.controller.abort(new CeteError('Plugin unloaded.', 'CETE_ABORTED'))
    }
    this.activeRuns.clear()
  }

  dispatchAsyncTask(input: {
    wakeKey?: string
    deferStart?: boolean
    ownerIdOrName: string
    objective: string
    requesterId?: string
    requesterName?: string
    conversationId?: string
    conversationName?: string
    parentTaskId?: string
    chainId?: string
    dependsOnTaskIds?: string[]
    notifyBotId?: string
    notifyBotName?: string
    hopCount?: number
    postResultToConversation?: boolean
  }): CollabTaskRecord {
    const rawOwner = String(input.ownerIdOrName || '').replace(/^@+/, '').trim()
    const owner = this.store.getBot(rawOwner)
    if (!owner || owner.kind !== 'bot') {
      throw new CeteError(`Target bot "${rawOwner}" not found.`, 'CETE_NOT_FOUND')
    }
    const objective = String(input.objective || '').trim()
    if (!objective) {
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
    const conv = this.store.getBot(conversationId)
    if (!conv || conv.id !== conversationId) throw new CeteError('任务会话不存在。', 'CETE_NOT_FOUND')
    const room = conv.kind === 'room' ? conv : undefined
    const notify = input.notifyBotId ? this.store.getBot(input.notifyBotId) : undefined
    if ((room && !room.memberIds.includes(owner.id)) ||
      (input.notifyBotId && (!notify || notify.kind !== 'bot' || notify.id !== input.notifyBotId ||
        (room ? !room.memberIds.includes(notify.id) : notify.id !== conversationId)))) {
      throw new CeteError('任务负责人或验收人不属于当前会话成员。', 'CETE_INVALID_ARGS')
    }
    const cfg = this.getConfig()
    const effectiveTimeoutSec = Math.max(owner.timeoutSec ?? room?.timeoutSec ?? cfg.defaultTimeoutSec, 60)

    const cleanDeps = [...new Set((input.dependsOnTaskIds ?? []).map(s => String(s || '').trim()).filter(Boolean))]
    const badDeps: string[] = []
    const pendingDeps: string[] = []
    let inheritedChainId: string | undefined
    for (const depId of cleanDeps) {
      const dep = this.tasks.getTask(depId)
      if (!dep || dep.conversationId !== conversationId) {
        badDeps.push(`${depId}(当前会话中不存在)`)
      } else if (dep.status === 'failed' || dep.status === 'cancelled') {
        badDeps.push(`${dep.id}(@${dep.ownerName}:${dep.status})`)
      } else {
        if (!inheritedChainId && dep.chainId) inheritedChainId = dep.chainId
        if (dep.status === 'pending' || dep.status === 'running' || dep.status === 'waiting' || dep.status === 'paused') {
          pendingDeps.push(depId)
        }
      }
    }
    if (badDeps.length > 0) {
      throw new CeteError(
        `前置依赖任务不可用或已失败/取消，无法派发下游任务：${badDeps.join(', ')}`,
        'CETE_INVALID_ARGS',
      )
    }

    const parentTask = input.parentTaskId ? this.tasks.getTask(input.parentTaskId) : undefined
    if (input.parentTaskId && parentTask?.conversationId !== conversationId) {
      throw new CeteError('父任务不属于当前会话。', 'CETE_INVALID_ARGS')
    }
    const chainId = input.chainId?.trim() || parentTask?.chainId || inheritedChainId || `chain-${randomUUID().slice(0, 8)}`
    if (this.tasks.countChainTasks(conversationId, chainId) >= MAX_TASKS_PER_CHAIN) {
      throw new CeteError(
        `当前交付链 ${chainId} 已达到累计任务数上限（${MAX_TASKS_PER_CHAIN} 个），已阻止继续自动派发。`,
        'CETE_INVALID_ARGS',
      )
    }

    const task = this.tasks.createTask({
      wakeKey: input.wakeKey,
      parentTaskId: input.parentTaskId,
      chainId,
      conversationId,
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
      initialStatus: pendingDeps.length > 0 ? 'waiting' : 'pending',
    })
    if (!input.deferStart && task.status === 'pending') this.launchAsyncTask(task, owner)
    return this.tasks.getTask(task.id) ?? task
  }

  setTaskPaused(taskId: string, pause: boolean): CollabTaskRecord {
    const task = this.tasks.getTask(taskId)
    if (!task || task.mode !== 'async') throw new CeteError('找不到后台任务。', 'CETE_NOT_FOUND')
    if (pause) {
      const live = this.getTaskLiveProgress(taskId)
      const checkpoint = `\n[暂停后恢复] 请先检查工作区，保留已有成果，避免重复执行。${live?.previewText ? '暂停前输出片段：' + live.previewText : ''}`
      if (!this.tasks.pauseAsync(taskId, checkpoint)) throw new CeteError('只能暂停运行中的任务。', 'CETE_INVALID_ARGS')
      this.executor.stop(taskId)
    } else {
      const owner = this.resolveTaskOwner(task)
      if (!owner || task.status !== 'paused') throw new CeteError('无法恢复该任务，请检查成员和任务状态。', 'CETE_INVALID_ARGS')
      if (this.tasks.enqueueResume(taskId)) this.launchAsyncTask(task, owner)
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

  /**
   * Event-driven channel continuation after an async background task settles:
   * 1. Inspect existing waiting dependent tasks first (dedup against worker `cete_handoff` to the same role!).
   * 2. Dispatch explicit `cete_handoff` targets that don't already have a waiting dependent task.
   * 3. Unblock ready dependent tasks (or cascade-fail them if upstream failed).
   * 4. If no downstream tasks remain active, auto-wake `notifyBotId` (Coordinator) with the full stage table.
   */
  private advanceAfterAsyncTask(
    settledTask: CollabTaskRecord,
    owner: BotRecord,
    dmOut: { text: string; handoffTargets?: BotRecord[]; assignments?: Map<string, string> } | undefined,
    postResultToConversation: boolean,
  ): void {
    if (this.disposed) return
    const nextHop = (settledTask.hopCount ?? 0) + 1
    let spawnedDownstream = 0

    // If upstream failed/cancelled, cascade-fail all waiting downstream dependents immediately.
    if (settledTask.status !== 'completed') {
      cascadeFailDependents(this.tasks, settledTask)
    } else {
      const dependents = this.tasks.listDependentTasks(settledTask)
      const waitingDepByOwner = new Map<string, CollabTaskRecord>()
      for (const dep of dependents) {
        if (!waitingDepByOwner.has(dep.ownerId)) waitingDepByOwner.set(dep.ownerId, dep)
      }

      // 1. Explicit handoffs requested by the completed worker (deduplicated against pre-scheduled dependent tasks)
      if (dmOut?.handoffTargets && dmOut.handoffTargets.length > 0) {
        if (nextHop <= MAX_ASYNC_HOPS) {
          for (const nextBot of dmOut.handoffTargets) {
            const reason = dmOut.assignments?.get(nextBot.id) || '请接手继续推进'
            const handoffNote = [
              `[来自 @${owner.name} 的自动交接（前置任务 ${settledTask.id} 已完成）]`,
              `交接说明：${reason}`,
              `前置交付摘要：\n${clip(dmOut.text, 2400)}`,
            ].join('\n\n')
            const existingWaiting = waitingDepByOwner.get(nextBot.id)
            if (existingWaiting) {
              // Merge handoff context into the already-scheduled dependent task instead of spawning a duplicate!
              this.tasks.appendObjectiveNote(existingWaiting.id, handoffNote)
              continue
            }
            try {
              this.dispatchAsyncTask({
                ownerIdOrName: nextBot.id,
                objective: handoffNote,
                requesterId: owner.id,
                requesterName: owner.name,
                conversationId: settledTask.conversationId,
                conversationName: settledTask.conversationName,
                parentTaskId: settledTask.id,
                chainId: settledTask.chainId,
                notifyBotId: settledTask.notifyBotId,
                notifyBotName: settledTask.notifyBotName,
                hopCount: nextHop,
                postResultToConversation,
              })
              spawnedDownstream += 1
            } catch (error) { reportTaskError('handoff failed', error, settledTask.id) }
          }
        } else if (postResultToConversation && this.store.getBot(settledTask.conversationId)) {
          try {
            this.store.appendMessage(settledTask.conversationId, {
              role: 'bot',
              senderId: owner.id,
              senderName: owner.name,
              senderColor: owner.avatarColor,
              text: `**[自动接力已暂停]** 已达到最大自动接力上限（${MAX_ASYNC_HOPS} 棒），请确认当前进展并决定是否继续推进。`,
              modeUsed: owner.mode,
              status: 'done',
            })
          } catch {}
        }
      }

      // 2. Unblock ready waiting dependent tasks
      for (const depTask of dependents) {
        const refreshed = this.tasks.getTask(depTask.id) ?? depTask
        const check = this.tasks.evaluateDependencies(refreshed)
        if (check.ready && this.startReadyTask(refreshed)) spawnedDownstream += 1
      }
    }

    if (spawnedDownstream > 0) return
    // A fast worker may finish before the foreground coordinator has dispatched its siblings.
    const run = settledTask.chainId && this.activeRuns.get(settledTask.chainId)
    const wake = () => this.wakeCoordinator(settledTask, owner, postResultToConversation)
    if (run) run.afterDispatch = wake
    else wake()
  }

  private wakeCoordinator(settledTask: CollabTaskRecord, owner: BotRecord, postResultToConversation: boolean): void {
    const nextHop = (settledTask.hopCount ?? 0) + 1
    const partialReview = settledTask.status === 'cancelled' || Boolean(settledTask.chainId && this.tasks.listTasks({
      conversationId: settledTask.conversationId, chainId: settledTask.chainId, status: 'cancelled', limit: 1,
    }).length)
    if (settledTask.status === 'cancelled') {
      // Never restart a cancelled standalone job. Review only work already delivered by siblings.
      if (!settledTask.chainId || !this.tasks.listTasks({
        conversationId: settledTask.conversationId, chainId: settledTask.chainId, status: 'completed',
      }).length) return
    }
    if (
      settledTask.notifyBotId
      && settledTask.notifyBotId !== owner.id
      && nextHop <= MAX_ASYNC_HOPS
    ) {
      const stillActive = this.tasks.listTasks(
        settledTask.chainId
          ? { conversationId: settledTask.conversationId, chainId: settledTask.chainId, status: 'active', limit: 20 }
          : { conversationId: settledTask.conversationId, status: 'active', limit: 20 },
      ).filter(t => t.mode === 'async' && t.id !== settledTask.id)
      if (stillActive.length === 0) {
        const notifyBot = this.store.getBot(settledTask.notifyBotId)
        if (notifyBot && notifyBot.kind === 'bot') {
          const outcomeLine = settledTask.status === 'completed'
            ? `@${owner.name} 已完成后台任务 ${settledTask.id}。\n最新交付摘要：\n${clip(settledTask.result ?? '', 2400)}`
            : `@${owner.name} 的后台任务 ${settledTask.id} 未成功（状态：${settledTask.status}${settledTask.terminationReason ? `/${settledTask.terminationReason}` : ''}）：${settledTask.error ?? '未知原因'}`
          const stageTable = buildDeliveryStageSummary(this.tasks, settledTask.conversationId, settledTask.chainId)
          const wakeObjective = [
            `[自动唤醒 · 后台任务阶段已收口]`,
            outcomeLine,
            ...(stageTable ? [stageTable] : []),
            partialReview
              ? '用户已取消部分工作。仅汇总已完成的成果和取消造成的缺口，不要重新派发或接力。'
              : '请基于完整阶段状态和产物证据判断：若还有必选的下一步验收/审查角色未执行或前置失败需返工，请直接用 cete_delegate_async 派发；若所有必选证据已齐备，请给出精炼的最终裁定与验收清单（结论 / 验收项 / 风险 / 产物路径）。',
          ].join('\n\n')
          try {
            const stageIds = this.tasks.listTasks({
              conversationId: settledTask.conversationId, chainId: settledTask.chainId, limit: MAX_TASKS_PER_CHAIN,
            }).filter(task => task.notifyBotId === notifyBot.id).map(task => task.id).sort()
            const wakeKey = createHash('sha256').update(JSON.stringify([notifyBot.id, stageIds])).digest('hex')
            this.dispatchAsyncTask({
              wakeKey: 'task-review-' + wakeKey.slice(0, 24),
              ownerIdOrName: notifyBot.id,
              objective: wakeObjective,
              requesterId: owner.id,
              requesterName: owner.name,
              conversationId: settledTask.conversationId,
              conversationName: settledTask.conversationName,
              parentTaskId: settledTask.id,
              chainId: settledTask.chainId,
              hopCount: nextHop,
              postResultToConversation,
            })
          } catch (error) { reportTaskError('review dispatch failed', error, settledTask.id) }
        }
      }
    }
  }

  isExtractingMemories(conversationId: string): boolean {
    return this.maintenance.isExtractingMemories(conversationId)
  }

  extractMemoriesForRun(
    target: BotRecord,
    userMessage: MessageRecord,
    replies: MessageRecord[],
    options?: { force?: boolean; signal?: AbortSignal },
  ): Promise<number> {
    return this.maintenance.extractMemoriesForRun(target, userMessage, replies, options)
  }

  draftSkillFromConversation(
    botId: string,
    options?: { messageId?: string; scope?: 'turn' | 'recent3'; hint?: string; signal?: AbortSignal },
  ): Promise<SkillDraft> {
    return this.maintenance.draftSkillFromConversation(botId, options)
  }

  async getStatus(): Promise<CeteStatusSnapshot> {
    const bots = this.store.listBots()
    const skills = this.store.listSkills()
    const memCounts = this.memory.counts()
    const { models, defaultSelection } = await listDshModels(this.ctx)
    return {
      ok: true,
      version: CETE_VERSION,
      dataDir: this.store.dataDir,
      botsCount: bots.filter(b => b.kind === 'bot').length,
      roomsCount: bots.filter(b => b.kind === 'room').length,
      skillsCount: skills.length,
      memoriesCount: memCounts.active,
      pendingMemoriesCount: memCounts.pending,
      activeTasksCount: this.tasks.countActiveTasks(),
      unreadInboxCount: this.tasks.getUnreadCount('user'),
      activeRunsCount: this.activeRuns.size,
      hasLlm: Boolean(safeGetService(this.ctx, 'llm')),
      hasAgents: Boolean(safeGetService(this.ctx, 'agents')),
      hasJobs: Boolean(safeGetService(this.ctx, 'jobs')),
      hasApproval: Boolean(safeGetService(this.ctx, 'approval')),
      defaultSelection,
      models,
    }
  }

  /**
   * Semantic routing for unaddressed messages and ambiguous member references.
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
  ): Promise<BotRecord[]> {
    if (!allMembers.length) return []
    const leading = extractExplicitRoomMentions(userText, allMembers)[0]
    const addressed = leading && userText.trimStart().toLowerCase().startsWith('@' + leading.name.toLowerCase()) ? leading : undefined
    const fallback = () => {
      if (addressed) return [addressed]
      const active = this.tasks.listTasks({ conversationId: room.id, status: 'active', limit: 20 })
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
        cfg,
      ).catch(() => resolveModelRoute(this.ctx, allMembers[0]!, cfg))
      if (route.source !== 'dsh') return fallback()

      const { system, prompt } = buildRoutingPrompt(room, allMembers, hostToolNames, userText,
        this.store.getMessages(room.id, { limit: 5 }))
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

  private executeDelegateAsync(
    senderBot: BotRecord,
    rawTargetInput: string,
    rawObjectiveInput: string,
    collabContext: CollaborationContext,
    options?: { dependsOnTaskIds?: string[]; autoNotifyMe?: boolean },
  ): CollabTaskRecord {
    const rawTarget = rawTargetInput.replace(/^@+/, '').trim()
    if (!rawTarget) {
      throw new CeteError('Target teammate bot is required for async delegation.', 'CETE_INVALID_ARGS')
    }
    const lower = rawTarget.toLowerCase()
    const targetBot = collabContext.peers.find(
      m => m.kind === 'bot' && (m.id === rawTarget || m.name === rawTarget || m.name.toLowerCase() === lower),
    )
    if (!targetBot) {
      throw new CeteError(
        collabContext.room
          ? `Cannot delegate to "${rawTarget}": only teammate bots in room "${collabContext.room.name}" can be assigned.`
          : `Cannot delegate to "${rawTarget}": teammate bot not found in this workspace.`,
        'CETE_INVALID_ARGS',
      )
    }
    if (collabContext.reviewOnly) throw new CeteError('取消后的汇总不能重新派发任务。', 'CETE_INVALID_ARGS')
    if (collabContext.privateConsultation || senderBot.deniedTools?.includes('cete_delegate_async')) {
      throw new CeteError('Private consultations cannot spawn independent background tasks.', 'CETE_INVALID_ARGS')
    }
    if (targetBot.id === senderBot.id) {
      throw new CeteError('Cannot delegate an async task to yourself.', 'CETE_INVALID_ARGS')
    }
    const shouldNotify = options?.autoNotifyMe ?? Boolean(collabContext.room)
    const existingParent = collabContext.parentTaskId ? this.tasks.getTask(collabContext.parentTaskId) : undefined
    const hopCount = existingParent ? (existingParent.hopCount ?? 0) + 1 : 0
    return this.dispatchAsyncTask({
      ownerIdOrName: targetBot.id,
      objective: rawObjectiveInput,
      requesterId: senderBot.id,
      requesterName: senderBot.name,
      conversationId: collabContext.conversationId,
      conversationName: collabContext.conversationName,
      parentTaskId: collabContext.parentTaskId,
      chainId: collabContext.chainId,
      dependsOnTaskIds: options?.dependsOnTaskIds,
      ...(shouldNotify ? { notifyBotId: senderBot.id, notifyBotName: senderBot.name } : {}),
      hopCount,
      postResultToConversation: true,
    })
  }

  private queryTaskStatusSummary(rawTaskId: string, collabContext: CollaborationContext): string {
    const taskId = rawTaskId.trim()
    if (taskId) {
      const task = this.tasks.getTask(taskId)
      if (!task || task.conversationId !== collabContext.conversationId) return `未找到任务 ${taskId}。`
      const live = this.getTaskLiveProgress(task.id)
      const parts = [
        `任务 ${task.id}（${task.status}${task.terminationReason ? `/${task.terminationReason}` : ''} · ${task.mode}${task.timeoutSec ? ` · 无进展超时阈值 ${task.timeoutSec}s` : ''}）`,
        `负责人：@${task.ownerName}（由 @${task.requesterName} 发起）`,
        ...(task.dependsOnTaskIds?.length ? [`前置依赖：${task.dependsOnTaskIds.join(', ')}`] : []),
        ...(task.notifyBotName ? [`完成后唤醒：@${task.notifyBotName}`] : []),
        ...(live
          ? [
              `实时进度：已运行 ${Math.max(1, Math.round(live.elapsedMs / 1000))}s，已发起 ${live.stepCount} 次工具调用${live.currentStep ? `，当前步骤：${live.currentStep}` : ''}${live.previewText ? `\n最近输出：${live.previewText}` : ''}`,
            ]
          : []),
        `目标：${task.objective}`,
      ]
      if (task.result) parts.push(`结果：\n${task.result}`)
      if (task.error) parts.push(`错误：${task.error}`)
      return parts.join('\n')
    }
    const recent = this.tasks.listTasks({ conversationId: collabContext.conversationId, limit: 8 })
    if (recent.length === 0) return '当前会话暂无协作任务记录。'
    return recent.map(t => {
      const live = this.getTaskLiveProgress(t.id)
      const liveTag = live
        ? ` | 实时: ${Math.max(1, Math.round(live.elapsedMs / 1000))}s, ${live.stepCount}步${live.currentStep ? ` (${live.currentStep})` : ''}`
        : ''
      return `- ${t.id} [${t.status}${t.terminationReason ? `/${t.terminationReason}` : ''}/${t.mode}] @${t.requesterName} → @${t.ownerName}: ${clip(t.objective, 120)}${liveTag}${t.dependsOnTaskIds?.length ? ` (依赖: ${t.dependsOnTaskIds.join(',')})` : ''}${t.result ? ` | 结果: ${clip(t.result, 120)}` : ''}${t.error ? ` | 错误: ${clip(t.error, 100)}` : ''}`
    }).join('\n')
  }

  private executeRoomHandoff(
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
    const lower = rawTarget.toLowerCase()
    const targetBot = collabContext.peers.find(
      m => m.kind === 'bot' && (m.id === rawTarget || m.name === rawTarget || m.name.toLowerCase() === lower),
    )
    if (!targetBot) {
      throw new CeteError(`Cannot hand off to "${rawTarget}": teammate not found in room "${collabContext.room.name}".`, 'CETE_INVALID_ARGS')
    }
    if (targetBot.id === senderBot.id) {
      throw new CeteError('Cannot hand off to yourself.', 'CETE_INVALID_ARGS')
    }
    const reason = rawReasonInput.trim() || '请接手继续回复'
    collabContext.handoffTargets = collabContext.handoffTargets ?? []
    if (!collabContext.handoffTargets.some(b => b.id === targetBot.id)) {
      collabContext.handoffTargets.push(targetBot)
      collabContext.assignments?.set(targetBot.id, reason)
    }
    return { targetId: targetBot.id, targetName: targetBot.name, reason }
  }

  private async executeTeammateDm(
    senderBot: BotRecord,
    rawTargetInput: string,
    rawMessageInput: string,
    collabContext: CollaborationContext,
    cfg: ResolvedCeteConfig,
    signal: AbortSignal,
    dmCallStack: string[],
    parentSessionId?: SessionId,
    delegationDepth?: number,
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

    const lower = rawTarget.toLowerCase()
    const targetBot = collabContext.peers.find(
      m => m.kind === 'bot' && (m.id === rawTarget || m.name === rawTarget || m.name.toLowerCase() === lower),
    )
    if (!targetBot) {
      if (collabContext.room && (rawTarget === collabContext.room.id || lower === collabContext.room.name.toLowerCase())) {
        throw new CeteError(
          `Cannot DM "${collabContext.room.name}" because it is a room. Mention teammates in the room or DM a room member.`,
          'CETE_INVALID_ARGS',
        )
      }
      const maybeRoom = this.store.getBot(rawTarget)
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
    const releaseAgent = this.scheduler.tryAcquire(targetBot)
    if (!releaseAgent) return {
      targetId: targetBot.id, targetName: targetBot.name,
      reply: '对方正在忙，本次同步咨询未投递。需要稍后处理时请使用后台委托。',
    }
    let syncTask: CollabTaskRecord | undefined
    try {
      syncTask = this.tasks.createTask({
        parentTaskId: collabContext.parentTaskId,
        conversationId: collabContext.conversationId,
        conversationName: collabContext.conversationName,
        requesterId: senderBot.id,
        requesterName: senderBot.name,
        ownerId: targetBot.id,
        ownerName: targetBot.name,
        objective: dmText,
        mode: 'sync',
      })
      this.tasks.markRunning(syncTask.id)
    } catch {}

    const childCollab: CollaborationContext = {
      ...collabContext,
      ...(syncTask ? { parentTaskId: syncTask.id } : {}),
    }
    try {
      const now = Date.now()
      const progress: TaskProgress = { startedAtMs: now, lastActivityAtMs: now, stepCount: 0, recentSteps: [], previewText: '' }
      const dm = { progress, signal, guidance: '', rounds: 0 }
      if (syncTask) this.consultations.set(syncTask.id, dm)
      collabContext.onDmActivity?.(targetBot.id, senderBot.name, true)
      const run = (prompt: string) => this.runTeammateDmTurn(
        senderBot, targetBot, prompt, childCollab, cfg, signal,
        [...dmCallStack, targetBot.id], parentSessionId, delegationDepth, { progress },
      )
      let dmOut = await run(dmText)
      // Keep the same scheduler slot until the requester receives the revised answer.
      let applied = ''
      while (dm.guidance !== applied) {
        signal.throwIfAborted()
        applied = dm.guidance
        dm.rounds++
        progress.previewText = ''
        const revised = await run([
          '原始协作任务：', dmText,
          '上一轮阶段性结果：', clip(dmOut.text, 4000),
          '用户补充要求：', applied,
          '请落实补充要求，返回更新后的完整结果。',
        ].join('\n'))
        dmOut = { ...revised, steps: [...(dmOut.steps ?? []), ...(revised.steps ?? [])] }
      }
      if (syncTask) {
        try { this.tasks.markCompleted(syncTask.id, dmOut.text) } catch {}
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
        try { this.tasks.markFailed(syncTask.id, errorMessage(err)) } catch {}
      }
      throw err
    } finally {
      if (syncTask) this.consultations.delete(syncTask.id)
      releaseAgent()
      collabContext.onDmActivity?.(targetBot.id, senderBot.name, false)
    }
  }

  private async runTeammateDmTurn(
    senderBot: BotRecord,
    targetBot: BotRecord,
    dmText: string,
    collabContext: CollaborationContext,
    cfg: ResolvedCeteConfig,
    signal: AbortSignal,
    dmCallStack: string[],
    parentSessionId?: SessionId,
    delegationDepth?: number,
    turnOptions?: {
      isAsyncTask?: boolean
      timeoutSec?: number
      allowHandoff?: boolean
      progress?: TaskProgress
      liveState?: ActiveAsyncTaskState
    },
  ): Promise<TeammateResult> {
    const isAsyncTask = turnOptions?.isAsyncTask === true
    const liveState = turnOptions?.liveState ?? turnOptions?.progress
    const baseTimeout = turnOptions?.timeoutSec ?? (
      isAsyncTask
        ? (targetBot.timeoutSec ?? collabContext.room?.timeoutSec ?? cfg.defaultTimeoutSec)
        : (collabContext.room?.timeoutSec ?? targetBot.timeoutSec ?? cfg.defaultTimeoutSec)
    )
    const stallTimeoutSec = isAsyncTask
      ? Math.max(baseTimeout, 60)
      : Math.min(Math.max(baseTimeout, 60), 300)
    // Async background tasks have NO fixed total-duration kill (only stall detection + periodic check-in).
    const ceilingMs = isAsyncTask
      ? undefined
      : Math.max(stallTimeoutSec * 1000 * 2, 600_000)
    const watchdog = combineSignalsWithWatchdog(signal, stallTimeoutSec * 1000, ceilingMs)
    const startedAtMs = Date.now()
    try {
      const route = await resolveModelRoute(this.ctx, targetBot, cfg)
      const hostToolNames = new Set((await this.listEffectiveHostTools()).map(t => t.name))
      const selfCaps = speakerCapabilityHint(targetBot)
      const whereHint = collabContext.room
        ? `room teammate "${senderBot.name}" inside project channel "${collabContext.room.name}"`
        : `workspace teammate "${senderBot.name}"`
      const childPeers = collabContext.room
        ? collabContext.peers
        : this.store.listBots().filter(b => b.kind === 'bot' && b.id !== targetBot.id)
      const allowHandoff = Boolean(isAsyncTask && turnOptions?.allowHandoff && collabContext.room)
      const childCollab: CollaborationContext = {
        ...collabContext,
        peers: childPeers,
        privateConsultation: !isAsyncTask,
        allowHandoff,
        handoffTargets: [],
        assignments: new Map(),
      }
      const reachableChildPeers = childPeers.filter(
        p => p.kind === 'bot' && p.id !== targetBot.id && !dmCallStack.includes(p.id),
      )
      const canChildUseDm = route.source === 'dsh'
        && dmCallStack.length < MAX_DM_DEPTH
        && childCollab.dmBudget.remaining > 0
        && !(targetBot.deniedTools ?? []).includes('cete_dm')
        && reachableChildPeers.length > 0
      const childRosterHint = reachableChildPeers.length > 0
        ? buildDmRosterHint(targetBot, reachableChildPeers, hostToolNames, canChildUseDm)
        : ''
      const dmSystemHint = isAsyncTask
        ? `\n\n[Background Project Task Context]\nYou are "${targetBot.name}" (${selfCaps}) executing an independent background task assigned by ${whereHint}.\nYour work runs asynchronously without a fixed total-time cutoff (only an inactivity stall guard of ${stallTimeoutSec}s while idle). When finished, your reply is posted directly to the channel and Inbox.\nDeliver concisely using a 4-part structure: (1) Artifacts/paths, (2) Verified results, (3) Gaps/failures, (4) Next owner & exact check. Do not re-run upstream checks that already have verified evidence—verify only your own scope.${allowHandoff ? '\nIf another room teammate should immediately take the next stage (e.g. Dev -> QA -> Review, or QA -> Dev on failure), call `cete_handoff` so Cete automatically starts them in the background.' : ''}${childRosterHint}`
        : `\n\n[Private Teammate DM Context]\nYou are "${targetBot.name}" (${selfCaps}) receiving a private direct message from ${whereHint}.\nThis consultation is ephemeral and isolated from your standalone 1:1 conversation history. Return the requested result or actionable blocker concisely, with any necessary evidence. A brief thanks can accompany the result. Do not contact a teammate solely to acknowledge their reply. If the request requires a permission you do not have (e.g. web search or terminal access), either consult a capable teammate via \`cete_dm\` if available, or clearly explain your role permission boundary and name capable teammates with @Name.${childRosterHint}`
      const built = buildTurnContext({
        speaker: targetBot,
        room: collabContext.room,
        baseSystemPrompt: targetBot.systemPrompt,
        userText: dmText,
        allSkills: this.store.listSkills(),
        memoryService: this.memory,
        roomContextHint: dmSystemHint,
      })
      const effectiveSystem = built.systemPrompt.trim()
      const dmPrompt = isAsyncTask
        ? (collabContext.room
            ? `[来自同事 ${senderBot.name} 在项目频道「${collabContext.room.name}」派发的后台任务]:\n${dmText}`
            : `[来自同事 ${senderBot.name} 派发的后台任务]:\n${dmText}`)
        : (collabContext.room
            ? `[来自同事 ${senderBot.name} 在房间「${collabContext.room.name}」的私信]:\n${dmText}`
            : `[来自同事 ${senderBot.name} 的私信]:\n${dmText}`)

      const activityCallbacks: TurnStreamCallbacks = {
        onTextDelta: (delta) => {
          watchdog.touch()
          if (liveState) {
            liveState.lastActivityAtMs = Date.now()
            liveState.previewText = (liveState.previewText + delta).slice(-600)
          }
        },
        onReasoningDelta: () => {
          watchdog.touch()
          if (liveState) liveState.lastActivityAtMs = Date.now()
        },
        onToolCall: (step) => {
          watchdog.touch()
          if (liveState) {
            liveState.lastActivityAtMs = Date.now()
            liveState.stepCount += 1
            liveState.recentSteps.push({ ...step })
            if (liveState.recentSteps.length > 30) liveState.recentSteps.shift()
          }
        },
        onToolResult: (step) => {
          watchdog.touch()
          if (liveState) {
            liveState.lastActivityAtMs = Date.now()
            const idx = liveState.recentSteps.findIndex(s => s.callId === step.callId)
            if (idx >= 0) liveState.recentSteps[idx] = { ...step }
            else liveState.recentSteps.push({ ...step })
          }
        },
      }

      let output: TurnOutput
      if (targetBot.mode === 'agent' && route.source === 'dsh') {
        output = await this.agentRunner.run(
          targetBot,
          route,
          effectiveSystem,
          dmPrompt,
          watchdog.controller.signal,
          activityCallbacks,
          dmCallStack,
          childCollab,
          parentSessionId,
          delegationDepth,
          undefined,
          turnOptions?.liveState,
        )
      } else if (route.source === 'custom') {
        output = await runCustomOpenAiTurn(
          this.store,
          route,
          effectiveSystem,
          [{ role: 'user', content: dmPrompt }],
          watchdog.controller.signal,
          activityCallbacks,
        )
      } else {
        output = await this.chatRunner.run(
          route,
          effectiveSystem,
          [{ role: 'user', content: dmPrompt }],
          watchdog.controller.signal,
          activityCallbacks,
          canChildUseDm
            ? {
                senderBot: targetBot,
                collabContext: childCollab,
                cfg,
                dmCallStack,
                parentSessionId,
                delegationDepth,
              }
            : undefined,
        )
      }
      if (output.invokedSkillIds && output.invokedSkillIds.length > 0) {
        built.trace.invokedSkillIds = [...output.invokedSkillIds]
        const allSkillMap = new Map(this.store.listSkills().map(s => [s.id, s]))
        for (const sid of output.invokedSkillIds) {
          if (!built.trace.loadedSkills.some(ls => ls.id === sid)) {
            const sk = allSkillMap.get(sid)
            if (sk) {
              built.trace.loadedSkills.push({
                id: sk.id,
                name: sk.name,
                mode: 'manual',
                reason: 'invoked',
              })
            }
          }
        }
      }
      return {
        text: output.text || '(empty reply)',
        ...(output.reasoning?.trim() ? { reasoning: output.reasoning.trim() } : {}),
        ...(output.steps && output.steps.length > 0 ? { steps: output.steps } : {}),
        contextTrace: built.trace,
        durationMs: Date.now() - startedAtMs,
        ...(output.modelUsed ? { modelUsed: output.modelUsed } : {}),
        ...(output.usage ? { usage: output.usage } : {}),
        ...(childCollab.handoffTargets && childCollab.handoffTargets.length > 0
          ? { handoffTargets: childCollab.handoffTargets, assignments: childCollab.assignments }
          : {}),
      }
    } finally {
      watchdog.cleanup()
    }
  }

  compactHistory(
    botIdOrName: string,
    options?: { keepRecent?: number; signal?: AbortSignal },
  ): Promise<{ compaction: CompactionSummary | null; summarizedNow: number }> {
    return this.maintenance.compactHistory(botIdOrName, options)
  }

  async ask(options: AskOptions): Promise<AskResult> {
    if (options.signal?.aborted) {
      throw new CeteError('Run cancelled.', 'CETE_ABORTED')
    }
    const cfg = this.getConfig()
    const targetId = this.store.requireBot(options.botIdOrName).id
    const resumeMessageId = String(options.resumeFromMessageId || '').trim()
    const text = String(options.text || '').trim()

    const runId = `run-${randomUUID().slice(0, 10)}`
    let reportedEventError = false
    const emit = (event: CeteStreamEvent): void => {
      try {
        options.onEvent?.(event)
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

    const releaseConversation = this.store.claimConversation(targetId)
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
      this.activeRuns.set(runId, { runId, botId: target.id, controller, startedAtMs: Date.now() })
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
      const background = dispatch === 'parallel' || dispatch === 'sequence'
      if (dispatch === 'sequence') validateSequence(text, allMembers)
      const roomMode: RoomMode = target.kind === 'room'
        ? (dispatch === 'coordinator' ? 'coordinator' : options.roomMode ?? target.roomMode ?? 'relay')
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
        const checkpoint = this.store.getResumeContext(target.id, resumeMessageId)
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
        const userAtts = userMessage.attachments ?? []
        originalTaskContent = [
          userMessage.text,
          userAtts.length ? buildAttachmentContext(this.store, userAtts) : '',
        ].filter(Boolean).join('\n\n')
        initialSpeakers = [resumeSpeaker]
        queue = [{
          bot: resumeSpeaker,
          ...(failedMsg.replyToBotId && failedMsg.replyToBotName
            ? { replyTo: { id: failedMsg.replyToBotId, name: failedMsg.replyToBotName } }
            : {}),
          round: failedMsg.round ?? 1,
        }]
        if (target.kind === 'room' && roomMode === 'coordinator' && coordinatorBot && resumeSpeaker.id !== coordinatorBot.id) {
          pendingCoordinatorSynthesis = true
        }
        emit({ type: 'run-start', runId, botId: target.id, userMessage })
        emitRunErrorOnThrow = true
      } else {
        const cleanExplicitSkills = [...new Set((options.explicitSkillIds ?? []).map(s => String(s).trim()).filter(Boolean))]
        userMessage = this.store.appendMessage(target.id, {
          role: 'user',
          text,
          attachments,
          ...(cleanExplicitSkills.length > 0 ? { explicitSkillIds: cleanExplicitSkills } : {}),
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
        const explicitUserMentions = target.kind === 'room'
          ? extractExplicitRoomMentions(text, allMembers)
          : []
        if (target.kind === 'room') {
          if (dispatch === 'coordinator') {
            initialSpeakers = [allMembers[0]!]
          } else if (isDirectAssignment(text, explicitUserMentions, background)) {
            initialSpeakers = explicitUserMentions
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
            )
          } else {
            initialSpeakers = allMembers
          }
        } else {
          initialSpeakers = [target]
        }

        if (controller.signal.aborted) throw new CeteError('Run cancelled.', 'CETE_ABORTED')
        originalTaskContent = [
          text,
          attachments.length ? buildAttachmentContext(this.store, attachments) : '',
        ].filter(Boolean).join('\n\n')

        // Resolve the task from shared storage, including work owned by another host.
        if (target.kind === 'room' && explicitUserMentions.length === 1 && dispatch === 'chat'
          && text.trimStart().toLowerCase().startsWith('@' + explicitUserMentions[0]!.name.toLowerCase())) {
          const targetBot = explicitUserMentions[0]!
          const candidates = this.tasks.listTasks({
            conversationId: target.id, ownerId: targetBot.id, status: 'active', limit: 200,
          }).filter(t => t.mode === 'async')
          const command = text.trimStart().slice(targetBot.name.length + 1).replace(/^[\s,，:：]+/, '').trim()
          const control = parseTaskCommand(command)
          if (control && (candidates.length || control.taskId)) {
            const selected = control.taskId ? candidates.find(t => t.id === control.taskId)
              : candidates.length === 1 ? candidates[0] : undefined
            let replyText: string
            if (!candidates.length) {
              replyText = '没有匹配的进行中任务，请在任务面板核对状态。'
            } else if (!selected) {
              replyText = [
                '请指定任务后再操作，例如 `@' + targetBot.name + ' ' + candidates[0]!.id + ' 暂停`。本次未更改任何任务。',
                ...candidates.map(t => `- ${t.id} · ${clip(t.objective, 68)}`),
              ].join('\n')
            } else if (control.action === 'cancel') {
              this.cancelAsyncTask(selected.id)
              replyText = `**[已停止后台任务 · ${selected.id}]** 已取消任务并中止等待它的下游任务。`
            } else if (control.action === 'pause' && selected.status !== 'running') {
              replyText = selected.status === 'paused' ? '该任务已暂停。' : '任务尚未开始，可在任务面板取消。'
            } else if (control.action === 'pause') {
              this.setTaskPaused(selected.id, true)
              replyText = `**[已暂停 · ${selected.id}]** 下游继续等待。发送 \`@${targetBot.name} ${selected.id} 恢复\` 可从现有工作区继续。`
            } else if (control.action === 'resume' && selected.status === 'paused') {
              this.setTaskPaused(selected.id, false)
              replyText = `**[已恢复 · ${selected.id}]** 将先检查已有成果，再继续执行。`
            } else if (control.action !== 'steer') {
              const live = this.getTaskLiveProgress(selected.id)
              const info = live ? `已耗时 ${Math.round(live.elapsedMs / 1000)} 秒，工具调用 ${live.stepCount} 次。${live.previewText ?? ''}`
                : selected.status === 'paused' ? '已暂停' : selected.status === 'waiting' ? '等待前置任务' : selected.status === 'pending' ? '等待空闲' : '正在后台执行'
              replyText = `**[实时进度 · ${selected.id}]** ${info}`
            } else {
              const steered = this.steerAsyncTask(selected.id, originalTaskContent)
              replyText = steered.delivered === 'live'
                ? `**[已收到中途补充指令 · ${selected.id}]** 已实时注入当前执行会话，将在下一步前按新要求调整推进。`
                : `**[已收到补充指令 · ${selected.id}]** 已加入补充队列，将在任务执行或恢复时处理。`
            }
            const ack = this.store.appendMessage(target.id, {
              role: 'bot',
              senderId: targetBot.id,
              senderName: targetBot.name,
              senderColor: targetBot.avatarColor,
              ...(targetBot.avatarPreset ? { senderAvatar: targetBot.avatarPreset } : {}),
              text: replyText,
              modeUsed: targetBot.mode,
              status: 'done',
            })
            emitRunErrorOnThrow = false
            emit({ type: 'bot-done', runId, botId: targetBot.id, message: ack })
            emit({ type: 'run-done', runId, replies: [ack] })
            return { runId, target, userMessage, replies: [ack] }
          }
        }

        // 2. Direct room async dispatch ("后台派活"): dispatch targeted specialist(s) in background
        //    and return immediately so the user can monitor live progress, steer, or chat freely.
        if (target.kind === 'room' && background) {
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
                conversationId: target.id,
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
          const summaryLines = dispatched.map(t =>
            `- **@${t.ownerName}**（任务 \`${t.id}\`，无进展超时阈值 ${t.timeoutSec ?? 180}s${t.notifyBotName ? `，完成后自动唤醒 @${t.notifyBotName}` : ''}）`,
          )
          const ack = this.store.appendMessage(target.id, {
            role: 'bot',
            senderId: ackBot.id,
            senderName: ackBot.name,
            senderColor: ackBot.avatarColor,
            ...(ackBot.avatarPreset ? { senderAvatar: ackBot.avatarPreset } : {}),
            text: `**[已后台派发 · ${dispatch === 'sequence' ? '按点名顺序执行' : '并行执行'}]**\n${summaryLines.join('\n')}\n\n干活期间可随时查看实时进度，或在任务上点击「插话」补充要求。`,
            modeUsed: ackBot.mode,
            status: 'done',
          })
          emitRunErrorOnThrow = false
          emit({ type: 'bot-done', runId, botId: ackBot.id, message: ack })
          emit({ type: 'run-done', runId, replies: [ack] })
          return { runId, target, userMessage, replies: [ack] }
        }

        queue = initialSpeakers.map(bot => ({ bot, round: 1 }))
      }

      const hostToolNames = new Set(this.listHostTools().map(t => t.name))
      const collabContext: CollaborationContext = target.kind === 'room'
        ? {
            chainId: runId,
            room: target,
            conversationId: target.id,
            conversationName: target.name,
            peers: allMembers,
            dmBudget: { remaining: MAX_DM_CALLS_PER_RUN },
          }
        : {
            conversationId: target.id,
            conversationName: target.name,
            peers: this.store.listBots().filter(b => b.kind === 'bot' && b.id !== target.id),
            dmBudget: { remaining: MAX_DM_CALLS_PER_RUN },
          }

      collabContext.onDmActivity = (botId, senderName, active) => {
        emit({ type: 'dm-activity', runId, botId, senderName, active })
      }

      let turnsExecuted = 0
      let consecutivePasses = 0

      while (queue.length > 0 && turnsExecuted < maxTurns) {
        if (controller.signal.aborted) {
          throw new CeteError('Run cancelled.', 'CETE_ABORTED')
        }
        const item = queue.shift()!
        const speaker = item.bot
        turnsExecuted += 1

        const replacesMessageId = turnsExecuted === 1 ? resumeMessageId || undefined : undefined
        const emitQueueUpdate = (): void => {
          emit({
            type: 'queue-update',
            runId,
            currentBotId: speaker.id,
            queuedBotIds: queue.map(q => q.bot.id),
            turnIndex: turnsExecuted,
            maxTurns,
          })
        }
        if (target.kind === 'room') emitQueueUpdate()

        const continueRoom = (outcome: RoomTurnOutcome): void => {
          if (target.kind !== 'room') return
          const next = planRoomContinuation({
            mode: roomMode,
            current: item,
            queue,
            initialSpeakers,
            turnsRemaining: maxTurns - turnsExecuted,
            coordinator: coordinatorBot,
            pendingSynthesis: pendingCoordinatorSynthesis,
            outcome,
          })
          pendingCoordinatorSynthesis = next.pendingSynthesis
          if (!next.added.length) return
          queue.push(...next.added)
          emitQueueUpdate()
        }

        const releaseAgent = await this.scheduler.acquire(speaker, controller.signal, () => {
          emit({ type: 'agent-waiting', runId, botId: speaker.id, botName: speaker.name })
        })
        const turnStartedAt = Date.now()
        let firstReasoningAt = 0
        let firstTextAt = 0
        let partialText = ''
        let partialReasoning = ''
        const partialSteps: ToolStep[] = []
        let publicTask: CollabTaskRecord | undefined
        let replyCommitted = false
        let modelUsedForErr = ''
        const speakerTimeoutSec = speaker.timeoutSec ?? turnTimeoutSec
        const turnWatchdog = combineSignalsWithWatchdog(
          controller.signal,
          speakerTimeoutSec * 1000,
          Math.max(speakerTimeoutSec * 1000 * 3, 1_800_000),
        )
        const turnController = turnWatchdog.controller
        const cleanupTurn = turnWatchdog.cleanup

        try {
          collabContext.parentTaskId = undefined
          if (item.objective && item.replyTo) {
            publicTask = this.tasks.createTask({
              conversationId: target.id, conversationName: target.name, mode: 'public',
              ownerId: speaker.id, ownerName: speaker.name, objective: item.objective,
              requesterId: item.replyTo.id, requesterName: item.replyTo.name,
            })
            this.tasks.markRunning(publicTask.id)
            collabContext.parentTaskId = publicTask.id
          }
          const route = await resolveModelRoute(this.ctx, speaker, cfg)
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
            ...(target.kind === 'room' ? { turnIndex: turnsExecuted, maxTurns } : {}),
          })

          const turnsRemaining = maxTurns - turnsExecuted + 1
          collabContext.allowHandoff = target.kind === 'room' && !speaker.deniedTools?.includes('cete_handoff') && (
            (roomMode === 'relay' && turnsRemaining > 1) ||
            (roomMode === 'coordinator' && speaker.id === coordinatorBot?.id && !item.isSynthesis && turnsRemaining >= 3)
          )
          collabContext.handoffTargets = []
          collabContext.assignments = new Map()
          const stack = options.dmCallStack ? [...options.dmCallStack] : [speaker.id]
          if (!stack.includes(speaker.id)) stack.push(speaker.id)
          const canUseDmTool = route.source === 'dsh'
            && stack.length < MAX_DM_DEPTH
            && collabContext.dmBudget.remaining > 0
            && !(speaker.deniedTools ?? []).includes('cete_dm')
            && collabContext.peers.some(p => p.kind === 'bot' && p.id !== speaker.id && !stack.includes(p.id))
          const roomHint = target.kind === 'room'
            ? buildRoomContextHint(
                speaker,
                target,
                allMembers,
                roomMode,
                turnsRemaining,
                item.isSynthesis === true,
                hostToolNames,
                canUseDmTool,
              )
            : buildDmRosterHint(speaker, collabContext.peers, hostToolNames, canUseDmTool)
          const basePrompt = speaker.canManageBots && (!speaker.systemPrompt.trim() || speaker.systemPrompt.trim() === LEGACY_BUTLER_PROMPT)
            ? BUTLER_SYSTEM_PROMPT
            : speaker.systemPrompt
          // Apply naming guidance to existing Butler records as well as newly seeded ones.
          const creationGuidance = speaker.canManageBots ? `\n\n${BUTLER_CREATION_GUIDANCE}` : ''
          const builtContext = buildTurnContext({
            speaker,
            room: target.kind === 'room' ? target : undefined,
            baseSystemPrompt: `${basePrompt}${creationGuidance}`,
            userText: originalTaskContent || userMessage.text,
            explicitSkillIds: userMessage.explicitSkillIds ?? options.explicitSkillIds,
            allSkills: this.store.listSkills(),
            memoryService: this.memory,
            roomContextHint: roomHint || undefined,
          })
          const effectiveSystem = builtContext.systemPrompt.trim()
          const turnContent = item.objective
            ? originalTaskContent + '\n\nTeammate assignment: ' + item.objective : originalTaskContent

          const callbacks: TurnStreamCallbacks = {
            onReasoningDelta: (delta) => {
              if (turnController.signal.aborted) return
              turnWatchdog.touch()
              if (!firstReasoningAt) firstReasoningAt = Date.now()
              partialReasoning += delta
              emit({ type: 'reasoning-delta', runId, botId: speaker.id, delta })
            },
            onTextDelta: (delta) => {
              if (turnController.signal.aborted) return
              turnWatchdog.touch()
              if (!firstTextAt) firstTextAt = Date.now()
              partialText += delta
              emit({ type: 'text-delta', runId, botId: speaker.id, delta })
            },
            onToolCall: (step) => {
              if (turnController.signal.aborted) return
              turnWatchdog.touch()
              partialSteps.push({ ...step })
              emit({ type: 'tool-call', runId, botId: speaker.id, step })
            },
            onToolResult: (step) => {
              if (turnController.signal.aborted) return
              turnWatchdog.touch()
              const idx = partialSteps.findIndex(s => s.callId === step.callId)
              if (idx >= 0) partialSteps[idx] = { ...step }
              else partialSteps.push({ ...step })
              emit({ type: 'tool-result', runId, botId: speaker.id, step })
            },
          }

          let output: TurnOutput
          // Auto-compact older history when unsummarized overflow grows beyond the active window
          const activeWindow = speaker.mode === 'agent' ? Math.min(cfg.maxHistoryMessages, 16) : cfg.maxHistoryMessages
          let compaction = resumeHistory ? null : this.store.getCompaction(target.id)
          const totalCount = this.store.getMessageCount(target.id)
          if (!resumeHistory && totalCount > activeWindow + 6) {
            const compacted = await this.compactHistory(target.id, {
              keepRecent: Math.max(8, Math.min(activeWindow - 4, 14)),
              signal: turnController.signal,
            }).catch(() => null)
            if (compacted) compaction = compacted.compaction
          }

          const isRoom = target.kind === 'room'
          const messages = resumeHistory
            ? [...resumeHistory, ...replies].slice(-activeWindow)
            : this.store.getMessages(target.id, { limit: activeWindow })
          const entries = buildConversationEntries(this.store, messages, {
            speaker, isRoom, currentUserMessageId: userMessage.id, compaction,
          })
          const promptInput = {
            entries, speaker, isRoom, originalTaskContent: turnContent, replyToBotName: item.replyTo?.name, compaction,
          }
          if (speaker.mode === 'agent' && route.source === 'dsh') {
            const promptWithHistory = buildAgentPrompt(promptInput)
            const turnImages = (resumeHistory ? userMessage.attachments ?? [] : attachments).filter(a => a.isImage)
            output = await this.agentRunner.run(
              speaker,
              route,
              effectiveSystem,
              promptWithHistory,
              turnController.signal,
              callbacks,
              stack,
              collabContext,
              options.parentSessionId,
              options.delegationDepth,
              turnImages.length > 0 ? turnImages : undefined,
            )
          } else {
            const history = buildChatHistory(promptInput)
            if (route.source === 'custom') {
              output = await runCustomOpenAiTurn(this.store, route, effectiveSystem, history, turnController.signal, callbacks)
            } else {
              output = await this.chatRunner.run(
                route,
                effectiveSystem,
                history,
                turnController.signal,
                callbacks,
                canUseDmTool || collabContext.allowHandoff
                  ? {
                      senderBot: speaker,
                      collabContext,
                      cfg,
                      dmCallStack: stack,
                      parentSessionId: options.parentSessionId,
                      delegationDepth: options.delegationDepth,
                    }
                  : undefined,
              )
            }
          }

          if (turnController.signal.aborted) throw new CeteError('Turn cancelled.', 'CETE_ABORTED')
          // In roundtable mode, a member can reply `[PASS]` to yield without cluttering the thread.
          if (target.kind === 'room' && roomMode === 'roundtable' && ROUNDTABLE_PASS_RE.test(output.text.trim())) {
            consecutivePasses += 1
            emit({
              type: 'bot-pass',
              runId,
              botId: speaker.id,
              botName: speaker.name,
              round: item.round,
            })
            if (consecutivePasses >= initialSpeakers.length) break
            continueRoom({ kind: 'pass' })
            continue
          }
          consecutivePasses = 0

          const explicitHandoffTargets = selectHandoffTargets(
            roomMode, queue, maxTurns - turnsExecuted, collabContext.handoffTargets ?? [],
          )
          const publicMentionNames = explicitHandoffTargets.map(m => m.name)

          // Merge dynamically invoked Agent skills (via cete_skill_read) into ContextTrace
          if (output.invokedSkillIds && output.invokedSkillIds.length > 0) {
            builtContext.trace.invokedSkillIds = [...output.invokedSkillIds]
            const allSkillMap = new Map(this.store.listSkills().map(s => [s.id, s]))
            for (const sid of output.invokedSkillIds) {
              if (!builtContext.trace.loadedSkills.some(ls => ls.id === sid)) {
                const sk = allSkillMap.get(sid)
                if (sk) {
                  builtContext.trace.loadedSkills.push({
                    id: sk.id,
                    name: sk.name,
                    mode: 'manual',
                    reason: 'invoked',
                  })
                }
              }
            }
          }

          const saved = this.store.appendMessage(target.id, {
            role: 'bot',
            senderId: speaker.id,
            senderName: speaker.name,
            senderColor: speaker.avatarColor,
            ...(speaker.avatarPreset ? { senderAvatar: speaker.avatarPreset } : {}),
            ...(item.replyTo ? { replyToBotId: item.replyTo.id, replyToBotName: item.replyTo.name } : {}),
            ...(publicMentionNames.length > 0 ? { mentionedBotNames: publicMentionNames } : {}),
            ...(target.kind === 'room' ? { round: item.round } : {}),
            ...(replacesMessageId && resumeContext ? { resumeContext } : {}),
            text: output.text,
            ...(output.reasoning ? { reasoning: output.reasoning } : {}),
            ...(output.steps ? { steps: output.steps } : {}),
            ...(firstReasoningAt ? { thinkingMs: (firstTextAt || Date.now()) - firstReasoningAt } : {}),
            durationMs: Date.now() - turnStartedAt,
            modelUsed: output.modelUsed,
            modeUsed: speaker.mode,
            ...(output.usage ? { usage: output.usage } : {}),
            ...(builtContext.trace.loadedMemories.length > 0 || builtContext.trace.loadedSkills.length > 0
              ? { contextTrace: builtContext.trace }
              : {}),
            status: 'done',
          }, { replaceMessageId: replacesMessageId })
          replyCommitted = true
          replies.push(saved)
          if (publicTask) this.tasks.markCompleted(publicTask.id, saved.text)
          emit({
            type: 'bot-done', runId, botId: speaker.id, message: saved,
            ...(replacesMessageId ? { replacesMessageId } : {}),
          })

          continueRoom({ kind: 'reply', handoffs: explicitHandoffTargets, assignments: collabContext.assignments })
        } catch (err) {
          if (replyCommitted) throw err
          const timedOut = turnWatchdog.timedOut() || (turnController.signal.aborted && !controller.signal.aborted)
          const userAborted = controller.signal.aborted
          const aborted = timedOut || userAborted || isAbortError(err)
          const abortedReason: 'timeout' | 'user' | undefined = timedOut ? 'timeout' : (aborted ? 'user' : undefined)
          const msg = timedOut
            ? `单轮无进展超时（连续 ${speakerTimeoutSec} 秒无新进展或达安全上限），可在群组/角色设置中调高超时阈值。`
            : errorMessage(err)
          if (publicTask) {
            if (userAborted) this.tasks.markCancelled(publicTask.id, '任务已由用户取消')
            else this.tasks.markFailed(publicTask.id, msg, timedOut ? 'timeout' : 'error')
          }
          const savedErr = this.store.appendMessage(target.id, {
            role: 'bot',
            senderId: speaker.id,
            senderName: speaker.name,
            senderColor: speaker.avatarColor,
            ...(speaker.avatarPreset ? { senderAvatar: speaker.avatarPreset } : {}),
            ...(item.replyTo ? { replyToBotId: item.replyTo.id, replyToBotName: item.replyTo.name } : {}),
            ...(target.kind === 'room' ? { round: item.round } : {}),
            ...(replacesMessageId && resumeContext ? { resumeContext } : {}),
            text: partialText.trim(),
            ...(partialReasoning.trim() ? { reasoning: partialReasoning.trim() } : {}),
            ...(partialSteps.length > 0 ? { steps: partialSteps } : {}),
            ...(firstReasoningAt ? { thinkingMs: (firstTextAt || Date.now()) - firstReasoningAt } : {}),
            durationMs: Date.now() - turnStartedAt,
            ...(modelUsedForErr ? { modelUsed: modelUsedForErr } : {}),
            modeUsed: speaker.mode,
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
          continueRoom({ kind: 'error' })
        } finally {
          cleanupTurn()
          releaseAgent()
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
      if (!options.dmFrom && !agentHandledMemory && replies.some(r => r.status === 'done')) {
        void this.extractMemoriesForRun(target, userMessage, replies)
      }
      return { runId, target, userMessage, replies }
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
      releaseConversation()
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
    const jobs = this.ctx.get('jobs') as JobRegistry | undefined
    if (!jobs || typeof jobs.start !== 'function') return null

    const target = this.store.requireBot(options.botIdOrName)
    const label = `${target.name}: ${String(options.text || '').replace(/\s+/g, ' ').slice(0, 60)}`

    try {
      const jobId = jobs.start({
        kind: 'cete' as never,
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
