import { redactSecrets } from '../memory/extraction.ts'
import type { Context } from '@deepseek-ai/cordis'
import {
  createAssistantMessage,
  createToolResultMessage,
  createUserMessage,
  ReasoningEffortId,
  type ContentBlock,
  type LlmRuntime,
  type RequestMessage,
  type ToolCallBlock,
  type ToolCallId,
  type ToolSchema,
} from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { BotRecord, MessageUsage, ToolStep } from '../../shared/types.ts'
import {
  CETE_ASK_USER_TOOL_SCHEMA, CETE_DELEGATE_ASYNC_TOOL_SCHEMA, createDmToolSchema, CETE_HANDOFF_TOOL_SCHEMA, CETE_TASK_STATUS_TOOL_SCHEMA,
} from '../collaboration/tool-schemas.ts'
import { MAX_DM_DEPTH, delegationOptions, type CollaborationTurnTools } from '../collaboration/turn-tools.ts'
import type { ResolvedCeteConfig } from '../config.ts'
import { estimateTokens } from '../context/budget.ts'
import { CeteError, errorMessage } from '../errors.ts'
import { ACCOUNT_PROVIDER_ROUTE, OFFICIAL_PROVIDER_ROUTE, isMissingCredentialError, type ResolvedRoute } from '../model-routing.ts'
import { safeGetService } from '../services.ts'
import { MAX_DM_CALLS_PER_RUN, type CollaborationContext } from '../tasks/executor.ts'
import { clip } from '../text.ts'
import type { DshTurnImages } from './dsh-images.ts'
import type { ChatHistoryItem, TurnOutput, TurnStreamCallbacks } from './types.ts'

// Providers can ignore abort and leave next() pending indefinitely.
async function* cancellable<T>(stream: AsyncIterable<T>, signal: AbortSignal) {
  const iterator = stream[Symbol.asyncIterator]()
  const cancelled = () => new CeteError('Turn cancelled.', 'CETE_ABORTED')
  let done = false
  try {
    while (!signal.aborted) {
      const pending = Promise.withResolvers<IteratorResult<T>>()
      const stop = () => pending.reject(cancelled())
      signal.addEventListener('abort', stop, { once: true })
      try {
        void iterator.next().then(pending.resolve, pending.reject)
        const item = await pending.promise
        if (item.done) { done = true; return }
        if (!signal.aborted) yield item.value
      } finally {
        signal.removeEventListener('abort', stop)
      }
    }
    throw cancelled()
  } finally {
    if (!done) void iterator.return?.().catch(() => {})
  }
}

export class DshChatRunner {
  constructor(
    private readonly ctx: Context,
    private readonly images: DshTurnImages,
    private readonly collaboration: CollaborationTurnTools,
  ) {}

  async run(
    route: ResolvedRoute,
    systemPrompt: string,
    history: ChatHistoryItem[],
    signal: AbortSignal,
    callbacks?: TurnStreamCallbacks,
    dmToolOpts?: {
      askUser?: (input: Record<string, unknown>) => void
      senderBot: BotRecord
      collabContext: CollaborationContext
      cfg: ResolvedCeteConfig
      dmCallStack: string[]
      parentSessionId?: SessionId
      delegationDepth?: number
    },
  ): Promise<TurnOutput> {
    const llm = safeGetService<LlmRuntime>(this.ctx, 'llm')
    if (!llm) {
      throw new CeteError('DSH LLM runtime (ctx.llm) is unavailable.', 'CETE_MODEL_UNAVAILABLE')
    }

    const candidateProviders = [route.provider]
    if (
      route.provider === OFFICIAL_PROVIDER_ROUTE
      && typeof llm.listProviders === 'function'
      && llm.listProviders().some(p => p.id === ACCOUNT_PROVIDER_ROUTE)
    ) {
      candidateProviders.push(ACCOUNT_PROVIDER_ROUTE)
    }

    const dmPeers = dmToolOpts?.collabContext.peers.filter(
      p => p.kind === 'bot' && p.id !== dmToolOpts.senderBot.id && !dmToolOpts.dmCallStack.includes(p.id),
    ) ?? []
    const dmToolsEnabled = Boolean(
      dmToolOpts
      && dmToolOpts.dmCallStack.length < MAX_DM_DEPTH
      && dmToolOpts.collabContext.dmBudget.remaining > 0
      && !(dmToolOpts.senderBot.deniedTools ?? []).includes('cete_dm')
      && dmPeers.length > 0,
    )

    const taskReader = !!dmToolOpts?.collabContext.taskReadIds?.length &&
      !dmToolOpts.senderBot.deniedTools?.includes('cete_task_status')
    let lastError: unknown = null
    for (const activeProvider of candidateProviders) {
      const requestMessages: RequestMessage[] = await Promise.all(history.map(async (item) => {
        if (item.role === 'user') {
          const imageBlocks = await this.images.resolve(item.images)
          return createUserMessage({
            content: [{ type: 'text', text: item.content }, ...imageBlocks],
            source: { kind: 'user' },
          })
        }
        return createAssistantMessage({
          content: [{ type: 'text', text: item.content }],
          source: { provider: activeProvider, model: route.model },
        })
      }))

      let text = ''
      let reasoning = ''
      let usage: MessageUsage | undefined
      let deliveredAny = false
      let retryWithAccount = false
      const steps: ToolStep[] = []
      const readBudget = dmToolOpts?.collabContext.taskReadBudget ?? 10000
      const pages: { index: number; tokens: number; callId: ToolCallId }[] = []
      let pageTokens = 0
      const maxLoops = taskReader ? 64 : dmToolsEnabled || dmToolOpts?.collabContext.allowHandoff || dmToolOpts?.askUser ? MAX_DM_CALLS_PER_RUN + 2 : 1

      for (let loopIdx = 0; loopIdx < maxLoops; loopIdx += 1) {
        let finished = false
        let stepText = ''
        let stepReasoning = ''
        const pendingToolCalls = new Map<number, { id: ToolCallId; name: string; arguments: string }>()
        const completedToolCalls: ToolCallBlock[] = []

        const activeToolsList: ToolSchema[] = []
        if (dmToolOpts?.askUser) activeToolsList.push(CETE_ASK_USER_TOOL_SCHEMA)
        if (dmToolsEnabled && dmToolOpts && dmToolOpts.collabContext.dmBudget.remaining > 0) {
          activeToolsList.push(createDmToolSchema(dmPeers))
          if (!dmToolOpts.collabContext.reviewOnly && !dmToolOpts.collabContext.privateConsultation && !dmToolOpts.senderBot.deniedTools?.includes('cete_delegate_async')) {
            activeToolsList.push(CETE_DELEGATE_ASYNC_TOOL_SCHEMA)
          }
          if (!taskReader && !dmToolOpts.collabContext.freshEvidence && !dmToolOpts.senderBot.deniedTools?.includes('cete_task_status')) activeToolsList.push(CETE_TASK_STATUS_TOOL_SCHEMA)
        }
        if (dmToolOpts?.collabContext.room && dmToolOpts.collabContext.allowHandoff) {
          activeToolsList.push(CETE_HANDOFF_TOOL_SCHEMA)
        }
        if (taskReader) activeToolsList.push(CETE_TASK_STATUS_TOOL_SCHEMA)
        const activeTools = activeToolsList.length > 0 ? activeToolsList : undefined

        const record = route.meter?.(activeProvider)
        let counters: import('@deepseek-ai/dsh-llm').TokenUsage | undefined
        try {
          for await (const chunk of cancellable(llm.stream({
            provider: activeProvider,
            model: route.model,
            ...(route.reasoningEffort ? { reasoningEffort: ReasoningEffortId(route.reasoningEffort) } : {}),
            ...(systemPrompt ? { system: systemPrompt } : {}),
            messages: requestMessages,
            ...(activeTools ? { tools: activeTools } : {}),
            ...(route.temperature !== undefined ? { temperature: route.temperature } : {}),
            ...(route.maxTokens !== undefined ? { maxTokens: route.maxTokens } : {}),
            signal,
          }), signal)) {
            if (chunk.type === 'text-delta') {
              deliveredAny = true
              const prefix = text && !stepText ? '\n\n' : ''
              stepText += chunk.text
              text += `${prefix}${chunk.text}`
              callbacks?.onTextDelta?.(`${prefix}${chunk.text}`)
            } else if (chunk.type === 'reasoning-delta') {
              deliveredAny = true
              stepReasoning += chunk.text
              reasoning += chunk.text
              callbacks?.onReasoningDelta?.(chunk.text)
            } else if (chunk.type === 'tool-call-delta') {
              deliveredAny = true
              const existing = pendingToolCalls.get(chunk.index)
              if (existing) {
                if (chunk.name) existing.name = chunk.name
                existing.arguments += chunk.argumentsDelta
              } else {
                pendingToolCalls.set(chunk.index, {
                  id: chunk.id,
                  name: chunk.name ?? '',
                  arguments: chunk.argumentsDelta,
                })
              }
            } else if (chunk.type === 'block-end' && chunk.block.type === 'tool-call') {
              deliveredAny = true
              completedToolCalls.push(chunk.block)
              pendingToolCalls.delete(chunk.index)
            } else if (chunk.type === 'usage') {
              counters = chunk.usage
              usage = {
                inputTokens: (usage?.inputTokens ?? 0) + chunk.usage.inputTokens + (chunk.usage.cacheReadTokens ?? 0) + (chunk.usage.cacheWriteTokens ?? 0),
                outputTokens: (usage?.outputTokens ?? 0) + chunk.usage.outputTokens,
              }
            } else if (chunk.type === 'finish') {
              finished = true
              if (chunk.reason.kind === 'max-tokens') {
                throw new CeteError('模型达到输出上限，回复不完整。', 'CETE_RUN_FAILED')
              }
              if (chunk.reason.kind === 'aborted') {
                throw new CeteError(chunk.reason.failure?.message || 'LLM call aborted.', 'CETE_ABORTED')
              }
              if (chunk.reason.kind === 'error') {
                const fail = chunk.reason.failure
                if (!deliveredAny && activeProvider === OFFICIAL_PROVIDER_ROUTE && candidateProviders.length > 1 && isMissingCredentialError(fail)) {
                  lastError = new CeteError(fail?.message || 'Missing API key.', 'CETE_MODEL_UNAVAILABLE')
                  retryWithAccount = true
                  break
                }
                throw new CeteError(fail?.message || 'LLM call failed.', 'CETE_RUN_FAILED')
              }
            }
          }
        } finally {
          if (!retryWithAccount) record?.(counters)
        }
        if (signal.aborted) throw new CeteError('Turn cancelled.', 'CETE_ABORTED')
        if (retryWithAccount) break
        if (!finished) throw new CeteError('模型输出流意外中断，未收到结束标记。', 'CETE_RUN_FAILED')

        // Collect any tool calls that came via tool-call-delta without a block-end
        for (const pending of pendingToolCalls.values()) {
          if (pending.name && !completedToolCalls.some(tc => tc.id === pending.id)) {
            completedToolCalls.push({
              type: 'tool-call',
              id: pending.id,
              name: pending.name,
              arguments: pending.arguments,
            })
          }
        }

        if (completedToolCalls.length === 0) {
          if (taskReader) text = stepText
          break
        }

        if (!dmToolOpts || loopIdx === maxLoops - 1) {
          throw new CeteError('工具调用尚未完成，未收到最终回复。', 'CETE_RUN_FAILED')
        }
        const assistantBlocks: ContentBlock[] = []
        if (stepReasoning) assistantBlocks.push({ type: 'reasoning', text: stepReasoning })
        if (stepText) assistantBlocks.push({ type: 'text', text: stepText })
        for (const tc of completedToolCalls) assistantBlocks.push(tc)
        requestMessages.push(createAssistantMessage({
          content: assistantBlocks,
          source: { provider: activeProvider, model: route.model },
        }))

        for (const tc of completedToolCalls) {
          const step: ToolStep = {
            callId: String(tc.id || `call-${steps.length + 1}`),
            name: tc.name,
            argsPreview: clip(redactSecrets(tc.arguments || '{}'), 1200),
            status: 'running',
            startedAtMs: Date.now(),
          }
          steps.push(step)
          callbacks?.onToolCall?.({ ...step })

          let resultText = ''
          let isError = false
          try {
            if (!activeToolsList.some(tool => tool.name === tc.name)) throw new CeteError('Tool unavailable for this turn.', 'CETE_INVALID_ARGS')
            const parsedArgs: Record<string, unknown> = JSON.parse(tc.arguments || '{}')
            if (!parsedArgs || typeof parsedArgs !== 'object' || Array.isArray(parsedArgs)) {
              throw new CeteError(`Invalid arguments for ${tc.name}.`, 'CETE_INVALID_ARGS')
            }
            if (tc.name === 'cete_ask_user' && dmToolOpts.askUser) {
              if (completedToolCalls.length !== 1) throw new CeteError('请单独调用提问工具。', 'CETE_INVALID_ARGS')
              signal.throwIfAborted()
              dmToolOpts.askUser(parsedArgs)
              return { text: '', modelUsed: `${activeProvider}/${route.model}` }
            } else if (tc.name === 'cete_handoff') {
              const hRes = this.collaboration.executeRoomHandoff(
                dmToolOpts.senderBot,
                String(parsedArgs.bot ?? ''),
                String(parsedArgs.reason ?? ''),
                dmToolOpts.collabContext,
              )
              resultText = `已安排 @${hRes.targetName} 在你之后公开发言（原因：${hRes.reason}）。请简洁结束本轮回复。`
              step.status = 'done'
            } else if (tc.name === 'cete_delegate_async') {
              const task = this.collaboration.executeDelegateAsync(
                dmToolOpts.senderBot,
                String(parsedArgs.bot ?? ''),
                String(parsedArgs.objective ?? ''),
                dmToolOpts.collabContext,
                delegationOptions(parsedArgs),
              )
              const depNote = task.dependsOnTaskIds?.length ? `（等待前置任务 ${task.dependsOnTaskIds.join(', ')} 完成后自动启动）` : ''
              resultText = `已将后台异步任务 ${task.id} 派发给 @${task.ownerName}${depNote}（无进展超时阈值 ${task.timeoutSec ?? 180}s，持续有进展不会被硬切）。完成后会自动回填群聊并推进后续依赖/唤醒协调者；请勿原地等待，直接结束本轮汇报即可。`
              step.status = 'done'
              step.dmTargetId = task.ownerId
              step.dmTargetName = task.ownerName
            } else if (tc.name === 'cete_task_status') {
              resultText = this.collaboration.queryTaskStatusSummary(String(parsedArgs.taskId ?? ''), dmToolOpts.collabContext, parsedArgs.field, parsedArgs.offset, parsedArgs.query)
              step.status = 'done'
            } else if (tc.name === 'cete_dm') {
              const dmRes = await this.collaboration.executeTeammateDm(
                dmToolOpts.senderBot,
                String(parsedArgs.bot ?? ''),
                String(parsedArgs.message ?? ''),
                dmToolOpts.collabContext,
                dmToolOpts.cfg,
                signal,
                dmToolOpts.dmCallStack,
                dmToolOpts.parentSessionId,
                dmToolOpts.delegationDepth,
              )
              resultText = `[私信回复 · ${dmRes.targetName}]:\n${dmRes.reply}`
              step.status = 'done'
              step.dmTargetId = dmRes.targetId
              step.dmTargetName = dmRes.targetName
              if (dmRes.reasoning) step.subReasoning = clip(dmRes.reasoning, 4000)
              if (dmRes.steps && dmRes.steps.length > 0) step.subSteps = dmRes.steps
            } else {
              throw new CeteError(`Tool "${tc.name}" is not available in Chat mode.`, 'CETE_INVALID_ARGS')
            }
          } catch (err) {
            isError = true
            resultText = errorMessage(err)
            step.status = 'error'
          }
          step.resultPreview = clip(redactSecrets(resultText), tc.name === 'cete_task_status' ? 300 : 8000)
          // Keep call/result pairs valid while retiring older pages from the model context.
          if (taskReader && tc.name === 'cete_task_status' && !isError) {
            const tokens = estimateTokens(resultText)
            pageTokens += tokens
            while (pageTokens > readBudget && pages.length) {
              const old = pages.shift()!
              pageTokens -= old.tokens
              requestMessages[old.index] = createToolResultMessage({
                callId: old.callId,
                content: [{ type: 'text', text: '该段已移出上下文，可按原参数重新读取。' }],
                isError: false,
              })
            }
            pages.push({ index: requestMessages.length, tokens, callId: tc.id })
          }
          step.endedAtMs = Date.now()
          callbacks?.onToolResult?.({ ...step })

          requestMessages.push(createToolResultMessage({
            callId: tc.id,
            content: [{ type: 'text', text: resultText }],
            isError,
          }))
        }
      }

      if (retryWithAccount) continue

      return {
        text: text.trim() ? text : '',
        ...(reasoning.trim() ? { reasoning: reasoning.trim() } : {}),
        ...(steps.length > 0 ? { steps } : {}),
        modelUsed: `${activeProvider}/${route.model}`,
        ...(usage ? { usage } : {}),
      }
    }

    throw lastError instanceof Error ? lastError : new CeteError('DSH LLM call failed.', 'CETE_RUN_FAILED')
  }
}
