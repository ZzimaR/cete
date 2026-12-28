import type { AgentScheduler } from '../execution/scheduler.ts'
import { clip } from '../text.ts'
import type { SessionId } from '../turns/protocol.ts'
import type { BotRecord, CollabTaskLiveProgress, CollabTaskRecord, ToolStep } from '@cete/contracts/types.ts'
import type { ResolvedCeteConfig } from '../config.ts'
import { CeteError, errorMessage } from '../errors.ts'
import { MAX_STEER_FOLLOWUPS, type CollaborationContext } from '../tasks/executor.ts'
import type { CeteTaskInboxService } from '../tasks/service.ts'
import type { CeteStore } from '../store.ts'
import { MAX_DM_DEPTH, type CollaborationTurnTools, type DelegationOptions } from './turn-tools.ts'
import { describeProgress, type TaskProgress } from '../tasks/progress.ts'
import type { DispatchTaskInput } from '../tasks/continuation.ts'
import type { TeammateRunner } from '../turns/teammate.ts'

const MAX_DM_MESSAGE_CHARS = 8_000

interface CollaborationServices {
  tasks: CeteTaskInboxService
  store: Pick<CeteStore, 'getBot'>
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

  constructor(private readonly services: CollaborationServices) {}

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
    if (collabContext.reviewOnly) throw new CeteError('只读复核不能重新派发任务。', 'CETE_INVALID_ARGS')
    if (collabContext.privateConsultation || senderBot.deniedTools?.includes('cete_delegate_async')) {
      throw new CeteError('Private consultations cannot spawn independent background tasks.', 'CETE_INVALID_ARGS')
    }
    if (targetBot.id === senderBot.id) {
      throw new CeteError('Cannot delegate an async task to yourself.', 'CETE_INVALID_ARGS')
    }
    const shouldNotify = options?.autoNotifyMe ?? Boolean(collabContext.room)
    const existingParent = collabContext.parentTaskId ? this.services.tasks.getTask(collabContext.parentTaskId, true) : undefined
    const hopCount = existingParent ? (existingParent.hopCount ?? 0) + 1 : 0
    return this.services.dispatchAsyncTask({
      ownerIdOrName: targetBot.id,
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
  }

  queryTaskStatusSummary(rawTaskId: string, collabContext: CollaborationContext, field?: unknown, offset: unknown = 0, query?: unknown): string {
    const taskId = rawTaskId.trim()
    const current = (id: string) => this.services.tasks.canReuseResult(id, collabContext.conversationId, collabContext.decisionRefs)
    const stale = '这份交付所依据的群决定已变化或待核实。请依据当前材料独立处理。'
    if (collabContext.reviewOnly && !collabContext.taskReadIds?.includes(taskId)) return '仅可读取分配给本次复核的任务。'
    if (collabContext.freshEvidence && taskId !== collabContext.parentTaskId &&
        !collabContext.taskReadIds?.includes(taskId) && (!taskId || !collabContext.parentTaskId ||
          this.services.tasks.getTask(taskId, true)?.parentTaskId !== collabContext.parentTaskId)) {
      return '历史交付无法证明本次结论。请核对本次材料、指定依赖或向用户求证。'
    }
    if (field !== undefined || query !== undefined) {
      if (!taskId || (field !== 'objective' && field !== 'result') || typeof offset !== 'number') {
        throw new CeteError('Invalid task text request.', 'CETE_INVALID_ARGS')
      }
      const candidate = this.services.tasks.getTask(taskId, true)
      if (!candidate || candidate.conversationId !== collabContext.conversationId || candidate.sessionId !== collabContext.sessionId) {
        throw new CeteError('Task not found in session.', 'CETE_NOT_FOUND')
      }
      if (field === 'result' && !current(taskId)) return stale
      if (query !== undefined) {
        return JSON.stringify(this.services.tasks.findText(taskId, collabContext.conversationId, field, offset, query))
      }
      return JSON.stringify(this.services.tasks.readText(taskId, collabContext.conversationId, field, offset, false, collabContext.taskReadBudget))
    }
    if (taskId) {
      const task = this.services.tasks.getTask(taskId, true)
      if (!task || task.conversationId !== collabContext.conversationId || task.sessionId !== collabContext.sessionId) return `未找到任务 ${taskId}。`
      const live = this.getTaskLiveProgress(task.id)
      const parts = [
        `任务 ${task.id}（${task.status}${task.terminationReason ? `/${task.terminationReason}` : ''} · ${task.mode}${task.timeoutSec ? ` · 无进展超时阈值 ${task.timeoutSec}s` : ''}）`,
        `负责人：@${task.ownerName}（由 @${task.requesterName} 发起）`,
        ...(task.question ? ['等待用户答复：' + task.question.question] : []),
        ...(task.reviewPhase ? [task.reviewPhase === 'plan' ? '验收方案阶段' : '已交稿，等待验收结论'] : []),
        ...(task.dependsOnTaskIds?.length ? [`前置依赖：${task.dependsOnTaskIds.join(', ')}`] : []),
        ...(task.notifyBotName ? [`完成后唤醒：@${task.notifyBotName}`] : []),
        ...(live
          ? [
              `实时进度：已运行 ${Math.max(1, Math.round(live.elapsedMs / 1000))}s，已发起 ${live.stepCount} 次工具调用${live.currentStep ? `，当前步骤：${live.currentStep}` : ''}${live.previewText ? `\n最近输出：${live.previewText}` : ''}`,
            ]
          : []),
        `目标：${task.objectiveMore ? task.objective + ' (field=objective, offset=0)' : task.objective}`,
      ]
      if (task.result) parts.push(!current(task.id) ? stale : `结果：\n${task.resultMore ? task.result + ' (field=result, offset=0)' : task.result}`)
      if (task.error) parts.push(`错误：${task.error}`)
      return parts.join('\n')
    }
    const recent = this.services.tasks.listTasks({ conversationId: collabContext.conversationId, sessionId: collabContext.sessionId, limit: 8, preview: true })
    if (recent.length === 0) return '当前会话暂无协作任务记录。'
    return recent.map(t => {
      const live = this.getTaskLiveProgress(t.id)
      const liveTag = live
        ? ` | 实时: ${Math.max(1, Math.round(live.elapsedMs / 1000))}s, ${live.stepCount}步${live.currentStep ? ` (${live.currentStep})` : ''}`
        : ''
      return `- ${t.id} [${t.status}${t.terminationReason ? `/${t.terminationReason}` : ''}/${t.mode}] @${t.requesterName} → @${t.ownerName}: ${clip(t.objective, 120)}${liveTag}${t.dependsOnTaskIds?.length ? ` (依赖: ${t.dependsOnTaskIds.join(',')})` : ''}${t.result ? !current(t.id) ? ` | ${stale}` : ` | 结果: ${clip(t.result, 120)}` : ''}${t.error ? ` | 错误: ${clip(t.error, 100)}` : ''}`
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

  async executeTeammateDm(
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
      reply: '对方正在忙，本次同步咨询未投递。需要稍后处理时请使用后台委托。',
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
      ...(syncTask ? { parentTaskId: syncTask.id } : {}),
    }
    try {
      const now = Date.now()
      const progress: TaskProgress = { startedAtMs: now, lastActivityAtMs: now, stepCount: 0, recentSteps: [], previewText: '' }
      const dm = { progress, signal, guidance: '', rounds: 0 }
      if (syncTask) this.consultations.set(syncTask.id, dm)
      collabContext.onDmActivity?.(targetBot.id, senderBot.name, true)
      const run = (prompt: string) => this.services.runTeammate(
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
        const revised = await run([
          '原始协作任务：', dmText,
          '上一轮阶段性结果：', clip(dmOut.text, 4000),
          '用户补充要求：', applied,
          '请落实补充要求，返回更新后的完整结果。',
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
