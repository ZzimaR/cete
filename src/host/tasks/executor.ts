import { randomUUID } from 'node:crypto'
import type { AgentHandle } from '@deepseek-ai/dsh-agent'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { BotRecord, CollabTaskLiveProgress, CollabTaskRecord, ContextTrace, MessageUsage, ToolStep } from '../../shared/types.ts'
import type { ResolvedCeteConfig } from '../config.ts'
import { CeteError, errorMessage, isAbortError } from '../errors.ts'
import type { CeteStore } from '../store.ts'
import { clip } from '../text.ts'
import { deliverTaskNotice, reportTaskError } from './lifecycle.ts'
import type { CeteTaskInboxService } from './service.ts'

export const MAX_ASYNC_HOPS = 12
export const MAX_STEER_FOLLOWUPS = 4
export const TASK_LEASE_TTL_MS = 90_000
export const TASK_LEASE_HEARTBEAT_MS = 30_000
export const MAX_DM_CALLS_PER_RUN = 4

export interface TaskProgress {
  startedAtMs: number
  lastActivityAtMs: number
  stepCount: number
  recentSteps: ToolStep[]
  previewText: string
}

export function describeProgress(live: TaskProgress, canSteer: boolean): CollabTaskLiveProgress {
  const runningStep = [...live.recentSteps].reverse().find(s => s.status === 'running')
  const lastStep = runningStep ?? live.recentSteps[live.recentSteps.length - 1]
  return {
    elapsedMs: Math.max(0, Date.now() - live.startedAtMs),
    lastActivityAtMs: live.lastActivityAtMs,
    stepCount: live.stepCount,
    ...(lastStep ? { currentStep: `${lastStep.name}${lastStep.status === 'running' ? ' (运行中)' : ''}` } : {}),
    ...(live.recentSteps.length > 0
      ? {
          recentSteps: live.recentSteps.slice(-5).map(s => ({
            name: s.name,
            status: s.status,
            argsPreview: clip(s.argsPreview, 120),
          })),
        }
      : {}),
    ...(live.previewText.trim() ? { previewText: live.previewText.trim().slice(-240) } : {}),
    canSteer,
  }
}

export interface ActiveAsyncTaskState extends TaskProgress {
  controller: AbortController
  taskId: string
  agent?: AgentHandle['agent']
  guidance: string
  runner: string
  checkInTimer?: ReturnType<typeof setInterval>
  leaseTimer?: ReturnType<typeof setInterval>
}

export interface CollaborationContext {
  onDmActivity?: (botId: string, senderName: string, active: boolean) => void
  reviewOnly?: boolean
  chainId?: string
  /** Present when running inside a Team Room; undefined in 1:1 DM. */
  room?: BotRecord
  /** Originating conversation ID (room.id or bot.id) for task & inbox routing. */
  conversationId: string
  conversationName?: string
  /** Optional parent task ID when running inside an async or nested task. */
  parentTaskId?: string
  /** Reachable peer bots (room members in a Room, or other workspace bots in 1:1 DM). */
  peers: BotRecord[]
  dmBudget: { remaining: number }
  /** When true (relay or coordinator with sufficient turns), speaker may call `cete_handoff` to explicitly pass the public floor. */
  allowHandoff?: boolean
  /** Populated during a speaker turn if the bot explicitly invokes `cete_handoff`. */
  handoffTargets?: BotRecord[]
  assignments?: Map<string, string>
  privateConsultation?: boolean
}

export interface TeammateResult {
  text: string
  reasoning?: string
  steps?: ToolStep[]
  contextTrace?: ContextTrace
  durationMs?: number
  modelUsed?: string
  usage?: MessageUsage
  handoffTargets?: BotRecord[]
  assignments?: Map<string, string>
}

export class TaskExecutor {
  readonly instanceId = `host-${randomUUID().slice(0, 8)}`
  private readonly activeAsyncTasks = new Map<string, ActiveAsyncTaskState>()
  private disposed = false

  constructor(
    private readonly tasks: CeteTaskInboxService,
    private readonly store: CeteStore,
    private readonly getConfig: () => ResolvedCeteConfig,
    private readonly runTurn: (
      sender: BotRecord, owner: BotRecord, prompt: string, context: CollaborationContext,
      config: ResolvedCeteConfig, live: ActiveAsyncTaskState, timeoutSec: number,
    ) => Promise<TeammateResult>,
    private readonly advanceAfterAsyncTask: (
      task: CollabTaskRecord, owner: BotRecord, output: TeammateResult | undefined, post: boolean,
    ) => void,
  ) {}

  dispose(): void {
    this.disposed = true
    for (const id of this.activeAsyncTasks.keys()) this.stop(id)
  }

  stop(id: string): void {
    const live = this.activeAsyncTasks.get(id)
    if (!live) return
    live.controller.abort(new CeteError('Task execution stopped.', 'CETE_ABORTED'))
    this.release(live)
  }

  private release(live: ActiveAsyncTaskState): void {
    if (live.checkInTimer) clearInterval(live.checkInTimer)
    if (live.leaseTimer) clearInterval(live.leaseTimer)
    if (this.activeAsyncTasks.get(live.taskId) === live) this.activeAsyncTasks.delete(live.taskId)
  }

  steer(id: string): boolean {
    const live = this.activeAsyncTasks.get(id)
    return live ? this.forwardGuidance(live) : false
  }

  getTaskLiveProgress(taskId: string): CollabTaskLiveProgress | undefined {
    const live = this.activeAsyncTasks.get(taskId)
    if (!live || live.controller.signal.aborted) return undefined
    return describeProgress(live, true)
  }

  forwardGuidance(live: ActiveAsyncTaskState): boolean {
    const current = this.tasks.guidanceForRunner(live.taskId, live.runner)
    if (current === undefined) {
      live.controller.abort()
      this.release(live)
      return false
    }
    if (!live.agent || current === live.guidance) return false
    try {
      live.agent.followup(createUserMessage({
        content: [{ type: 'text', text: current.slice(live.guidance.length) }],
        source: { kind: 'user' },
      }))
      live.guidance = current
      return true
    } catch { return false }
  }

  async execute(
    task: CollabTaskRecord,
    owner: BotRecord,
    postResultToConversation: boolean,
  ): Promise<void> {
    if (this.disposed) return
    const runner = `${this.instanceId}/${randomUUID()}`
    if (!this.tasks.claimAsync(task.id, runner, Date.now() + TASK_LEASE_TTL_MS)) return
    const guidance = this.tasks.guidanceForRunner(task.id, runner)
    if (guidance === undefined) return
    const controller = new AbortController()
    const startedAtMs = Date.now()
    const liveState: ActiveAsyncTaskState = {
      controller,
      taskId: task.id,
      startedAtMs,
      lastActivityAtMs: startedAtMs,
      stepCount: 0,
      recentSteps: [],
      previewText: '',
      guidance,
      runner,
    }
    // Cross-host ownership lease heartbeat so other hosts never misclassify active tasks as crashed.
    let nextRenewal = Date.now() + TASK_LEASE_HEARTBEAT_MS
    liveState.leaseTimer = setInterval(() => {
      if (this.disposed || controller.signal.aborted) return
      try {
        if (Date.now() >= nextRenewal) {
          if (!this.tasks.renewLease(task.id, runner, Date.now() + TASK_LEASE_TTL_MS)) {
            controller.abort()
            this.release(liveState)
            return
          }
          nextRenewal = Date.now() + TASK_LEASE_HEARTBEAT_MS
        }
        this.forwardGuidance(liveState)
      } catch { /* Retry transient database contention on the next poll. */ }
    }, 1000)
    liveState.leaseTimer.unref?.()
    // Non-intrusive periodic check-in (every 15 minutes) instead of hard-killing active work.
    liveState.checkInTimer = setInterval(() => {
      if (this.disposed || controller.signal.aborted) return
      const mins = Math.max(1, Math.round((Date.now() - liveState.startedAtMs) / 60_000))
      const live = this.getTaskLiveProgress(task.id)
      const stepNote = live?.currentStep ? `，当前步骤：${live.currentStep}` : ''
      deliverTaskNotice(this.tasks, {
        recipientId: 'user',
        fromBotId: owner.id,
        fromBotName: owner.name,
        conversationId: task.conversationId,
        conversationName: task.conversationName,
        taskId: task.id,
        kind: 'note',
        title: `${owner.name} 仍在持续推进（已运行 ${mins} 分钟）`,
        body: `已发起 ${live?.stepCount ?? 0} 次工具调用${stepNote}。你可以随时查看进度、发消息插话指导或手动取消。`,
      })
    }, 15 * 60_000)
    liveState.checkInTimer.unref?.()
    this.activeAsyncTasks.set(task.id, liveState)
    let effectiveTimeoutSec = task.timeoutSec ?? 60
    try {
      const cfg = this.getConfig()
      const conv = this.store.getBot(task.conversationId)
      const room = conv?.kind === 'room' ? conv : undefined
      effectiveTimeoutSec = Math.max(task.timeoutSec ?? owner.timeoutSec ?? room?.timeoutSec ?? cfg.defaultTimeoutSec, 60)
      const peers = room
        ? room.memberIds.map(id => this.store.getBot(id)).filter((b): b is BotRecord => Boolean(b && b.kind === 'bot'))
        : this.store.listBots().filter(b => b.kind === 'bot' && b.id !== owner.id)
      const reviewOnly = Boolean(task.chainId && task.parentTaskId && this.tasks.listTasks({
        conversationId: task.conversationId, chainId: task.chainId, status: 'cancelled', limit: 1,
      }).length && this.tasks.getTask(task.parentTaskId)?.notifyBotId === owner.id)
      const collabContext: CollaborationContext = {
        reviewOnly,
        ...(room ? { room } : {}),
        conversationId: task.conversationId,
        conversationName: task.conversationName ?? conv?.name,
        parentTaskId: task.id,
        peers,
        dmBudget: { remaining: MAX_DM_CALLS_PER_RUN },
        allowHandoff: Boolean(!reviewOnly && room && !owner.deniedTools?.includes('cete_handoff') && (task.hopCount ?? 0) < MAX_ASYNC_HOPS),
        handoffTargets: [],
        assignments: new Map(),
      }
      const requesterBot = this.store.getBot(task.requesterId)
      const senderStub: BotRecord = requesterBot ?? {
        ...owner,
        id: task.requesterId,
        name: task.requesterName,
      }
      const latestObjective = this.tasks.getTask(task.id)?.objective ?? task.objective
      const run = (prompt: string) => this.runTurn(senderStub, owner, prompt, collabContext, cfg, liveState, effectiveTimeoutSec)
      const upstream = (task.dependsOnTaskIds ?? []).flatMap(id => {
        const previous = this.tasks.getTask(id)
        if (previous?.conversationId !== task.conversationId || previous.status !== 'completed') return []
        return [`@${previous.ownerName} (${id}): ${clip(previous.result ?? '', 1200)}`]
      })
      const context = upstream.length ? '\n\n[前置交付摘要，仅供核验]\n' + clip(upstream.join('\n'), 4000) : ''
      let dmOut = await run(`[后台异步任务 #${task.id}]\n${latestObjective}${context}${guidance}`)
      let completed: CollabTaskRecord | undefined
      let steerRounds = 0
      while (!this.disposed && !controller.signal.aborted) {
        completed = this.tasks.finishAsync(task.id, runner, liveState.guidance, dmOut.text)
        if (completed) break
        const current = this.tasks.guidanceForRunner(task.id, runner)
        if (current === undefined) return
        if (++steerRounds > MAX_STEER_FOLLOWUPS) {
          throw new CeteError('已达到插话续跑上限，最后的补充要求尚未落实，请重新派发。', 'CETE_INVALID_ARGS')
        }
        liveState.guidance = current
        const followPrompt = [
          `[后台异步任务 #${task.id} · 中途补充指令续跑 #${steerRounds}]`,
          `原任务目标：\n${latestObjective}`,
          `你刚才的阶段性交付：\n${clip(dmOut.text, 4000)}`,
          `你在执行期间收到了新的补充指令：\n${current}`,
          '请基于已有工作成果，落实上述补充指令并给出更新后的完整交付结论。',
        ].join('\n\n')
        const followOut = await run(followPrompt)
        const mergedSteps = [...(dmOut.steps ?? []), ...(followOut.steps ?? [])]
        const mergedHandoffs = [...(dmOut.handoffTargets ?? [])]
        for (const h of followOut.handoffTargets ?? []) {
          if (!mergedHandoffs.some(x => x.id === h.id)) mergedHandoffs.push(h)
        }
        const mergedAssignments = new Map(dmOut.assignments ?? [])
        for (const [k, v] of followOut.assignments ?? []) mergedAssignments.set(k, v)
        dmOut = {
          ...followOut,
          ...(mergedSteps.length > 0 ? { steps: mergedSteps } : {}),
          ...(mergedHandoffs.length > 0 ? { handoffTargets: mergedHandoffs, assignments: mergedAssignments } : {}),
          durationMs: Date.now() - startedAtMs,
        }
      }
      if (!completed) return
      deliverTaskNotice(this.tasks, {
        recipientId: 'user',
        fromBotId: owner.id,
        fromBotName: owner.name,
        conversationId: task.conversationId,
        conversationName: task.conversationName,
        taskId: task.id,
        kind: 'task_completed',
        title: `${owner.name} 完成了后台任务`,
        body: dmOut.text,
      })
      if (postResultToConversation && this.store.getBot(task.conversationId)) {
        try {
          const handoffNames = (dmOut.handoffTargets ?? []).map(b => b.name)
          this.store.appendMessage(task.conversationId, {
            role: 'bot',
            senderId: owner.id,
            senderName: owner.name,
            senderColor: owner.avatarColor,
            ...(owner.avatarPreset ? { senderAvatar: owner.avatarPreset } : {}),
            ...(requesterBot && requesterBot.id !== owner.id
              ? { replyToBotId: requesterBot.id, replyToBotName: requesterBot.name }
              : {}),
            ...(handoffNames.length > 0 ? { mentionedBotNames: handoffNames } : {}),
            text: `**[后台任务已完成 · ${task.id}]**\n\n${dmOut.text}`,
            ...(dmOut.reasoning ? { reasoning: dmOut.reasoning } : {}),
            ...(dmOut.steps && dmOut.steps.length > 0 ? { steps: dmOut.steps } : {}),
            durationMs: dmOut.durationMs ?? (Date.now() - startedAtMs),
            ...(dmOut.modelUsed ? { modelUsed: dmOut.modelUsed } : {}),
            modeUsed: owner.mode,
            ...(dmOut.usage ? { usage: dmOut.usage } : {}),
            ...(dmOut.contextTrace && (dmOut.contextTrace.loadedMemories.length > 0 || dmOut.contextTrace.loadedSkills.length > 0)
              ? { contextTrace: dmOut.contextTrace }
              : {}),
            status: 'done',
          })
        } catch (error) { reportTaskError('conversation delivery failed', error, task.id) }
      }
      this.advanceAfterAsyncTask(completed, owner, dmOut, postResultToConversation)
    } catch (err) {
      if (this.disposed || controller.signal.aborted) return
      const isTimeoutAbort = isAbortError(err)
      const msg = isTimeoutAbort
        ? `后台任务无进展超时（连续 ${effectiveTimeoutSec} 秒无新进展）。如有临时启动的测试服务，请检查并确认已退出。`
        : errorMessage(err)
      const failed = this.tasks.finishAsync(task.id, runner, '', msg, isTimeoutAbort ? 'timeout' : 'error')
      if (!failed) {
        reportTaskError('task finalization interrupted', err, task.id)
        return
      }
      deliverTaskNotice(this.tasks, {
        recipientId: 'user',
        fromBotId: owner.id,
        fromBotName: owner.name,
        conversationId: task.conversationId,
        conversationName: task.conversationName,
        taskId: task.id,
        kind: 'task_failed',
        title: isTimeoutAbort ? `${owner.name} 的后台任务无进展超时` : `${owner.name} 的后台任务执行失败`,
        body: msg,
      })
      if (postResultToConversation && this.store.getBot(task.conversationId)) {
        try {
          this.store.appendMessage(task.conversationId, {
            role: 'bot',
            senderId: owner.id,
            senderName: owner.name,
            senderColor: owner.avatarColor,
            ...(owner.avatarPreset ? { senderAvatar: owner.avatarPreset } : {}),
            text: `**[后台任务${isTimeoutAbort ? '超时终止' : '执行失败'} · ${task.id}]**\n\n${msg}`,
            durationMs: Date.now() - startedAtMs,
            modeUsed: owner.mode,
            status: isTimeoutAbort ? 'aborted' : 'error',
            ...(isTimeoutAbort ? { abortedReason: 'timeout' as const } : {}),
            error: msg,
          })
        } catch (error) { reportTaskError('conversation delivery failed', error, task.id) }
      }
      this.advanceAfterAsyncTask(failed, owner, undefined, postResultToConversation)
    } finally {
      this.release(liveState)
    }
  }
}
