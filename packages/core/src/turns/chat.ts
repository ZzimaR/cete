import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import { validateToolArguments, type ToolSchema } from '../tools/index.ts'
import { dmReply } from '@cete/contracts/tools.ts'
import type { BotRecord, ToolStep } from '@cete/contracts/types.ts'
import { ReplyTelemetry } from './telemetry.ts'
import {
  askUserTool, chatToolSchema, CONSULTATION_TOOL_NAME, consultationTool, delegationTool, handoffTool, taskStatusTool,
  assignedReceipt, handoffReceipt,
} from '../collaboration/tool-schemas.ts'
import { collaborationToolAccess, delegationOptions, type CollaborationTurnTools } from '../collaboration/turn-tools.ts'
import type { ResolvedCeteConfig } from '../config.ts'
import { estimateTokens } from '../context/budget.ts'
import { CeteError, errorMessage } from '../errors.ts'
import { type ResolvedRoute } from '../model-routing.ts'
import { safeGetService, type Context } from '../services.ts'
import { MAX_DM_CALLS_PER_RUN, type CollaborationContext } from '../tasks/executor.ts'
import { clip } from '../text.ts'
import type { TurnImages } from './images.ts'
import { type ContentBlock, type LlmRuntime, type RequestMessage, type ToolCallBlock, type ToolCallId } from './protocol.ts'
import type { ProviderUsage } from './telemetry.ts'
import type { ChatHistoryItem, TurnOutput, TurnStreamCallbacks } from './types.ts'

import { cancellable } from '../runtime/stream.ts'

const askUserSchema = chatToolSchema(askUserTool)
const delegationSchema = chatToolSchema(delegationTool)
const handoffSchema = chatToolSchema(handoffTool)
const taskStatusSchema = chatToolSchema(taskStatusTool)

export class ChatTurnRunner {
  private readonly ctx: Context
  private readonly images: TurnImages
  private readonly collaboration: CollaborationTurnTools

  constructor(
    ctx: Context,
    images: TurnImages,
    collaboration: CollaborationTurnTools,
  ) {
    this.ctx = ctx
    this.images = images
    this.collaboration = collaboration
  }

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
    },
  ): Promise<TurnOutput> {
    const llm = safeGetService<LlmRuntime>(this.ctx, 'llm')
    if (!llm) {
      throw new CeteError('Model client is unavailable.', 'CETE_MODEL_UNAVAILABLE')
    }

    const toolAccess = () => dmToolOpts && collaborationToolAccess('chat', dmToolOpts.senderBot, dmToolOpts.collabContext, dmToolOpts.dmCallStack)
    const initialAccess = toolAccess()
    const taskReader = initialAccess?.readAssignedTasks ?? false
    const requestMessages: RequestMessage[] = history.map(({ role, content, images }) => ({
      role, content: [{ type: 'text', text: content }, ...role === 'user' ? this.images.read(images) : []],
    }))

    let text = ''
    let reasoning = ''
    const telemetry = new ReplyTelemetry()
    const steps: ToolStep[] = []
    const readBudget = dmToolOpts?.collabContext.taskReadBudget ?? 10000
    const pages: { index: number; tokens: number; callId: ToolCallId }[] = []
    let pageTokens = 0
    const maxLoops = taskReader ? 64 : initialAccess?.consult || dmToolOpts?.collabContext.allowHandoff || dmToolOpts?.askUser ? MAX_DM_CALLS_PER_RUN + 2 : 1

    for (let loopIdx = 0; loopIdx < maxLoops; loopIdx += 1) {
      let finished = false
      let stepText = ''
      const textBefore = text.length
      let stepReasoning = ''
      const pendingToolCalls = new Map<number, { id: ToolCallId; name: string; arguments: string }>()
      const completedToolCalls: ToolCallBlock[] = []

      const toolsAvailable = toolAccess()
      const activeToolsList: ToolSchema[] = []
      if (dmToolOpts?.askUser && toolsAvailable?.askUser) activeToolsList.push(askUserSchema)
      if (initialAccess?.consult && toolsAvailable?.consult) {
        activeToolsList.push(chatToolSchema(consultationTool(toolsAvailable.peers, true)))
        if (toolsAvailable.delegate) activeToolsList.push(delegationSchema)
        if (!taskReader && toolsAvailable.browseTaskStatus && dmToolOpts &&
          this.collaboration.hasTaskHistory(dmToolOpts.collabContext)) activeToolsList.push(taskStatusSchema)
      }
      if (toolsAvailable?.handoff) activeToolsList.push(handoffSchema)
      if (taskReader) activeToolsList.push(taskStatusSchema)
      const activeTools = activeToolsList.length > 0 ? activeToolsList : undefined

      const record = route.meter?.()
      let counters: ProviderUsage | undefined
      try {
        for await (const chunk of cancellable(llm.stream({
          provider: route.provider,
          model: route.model,
          ...(route.reasoningEffort ? { reasoningEffort: route.reasoningEffort } : {}),
          ...(route.fast ? { fast: true } : {}),
          ...(systemPrompt ? { system: systemPrompt } : {}),
          messages: requestMessages,
          ...(activeTools ? { tools: activeTools } : {}),
          ...(route.temperature !== undefined ? { temperature: route.temperature } : {}),
          ...(route.maxTokens !== undefined ? { maxTokens: route.maxTokens } : {}),
          signal,
        }), signal, () => new CeteError('Turn cancelled.', 'CETE_ABORTED'))) {
          if (chunk.type === 'retry') {
            const discarded = { text: text.length - textBefore, reasoning: stepReasoning.length }
            text = text.slice(0, textBefore)
            reasoning = reasoning.slice(0, reasoning.length - stepReasoning.length)
            stepText = stepReasoning = ''
            pendingToolCalls.clear()
            completedToolCalls.length = 0
            counters = undefined
            telemetry.start()
            callbacks?.onRetry?.(chunk.notice, discarded)
          } else if (chunk.type === 'text-delta') {
            if (chunk.text) telemetry.delta()
            const prefix = text && !stepText ? '\n\n' : ''
            stepText += chunk.text
            text += `${prefix}${chunk.text}`
            callbacks?.onTextDelta?.(`${prefix}${chunk.text}`)
          } else if (chunk.type === 'reasoning-delta') {
            if (chunk.text) telemetry.delta()
            stepReasoning += chunk.text
            reasoning += chunk.text
            callbacks?.onReasoningDelta?.(chunk.text)
          } else if (chunk.type === 'tool-call-delta') {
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
            completedToolCalls.push(chunk.block)
            pendingToolCalls.delete(chunk.index)
          } else if (chunk.type === 'usage') {
            counters = chunk.usage
          } else if (chunk.type === 'finish') {
            finished = true
            if (chunk.reason.kind === 'max-tokens') {
              throw new CeteError('模型达到输出上限，回复不完整。', 'CETE_RUN_FAILED')
            }
            if (chunk.reason.kind === 'aborted') {
              throw new CeteError(chunk.reason.failure?.message || 'LLM call aborted.', 'CETE_ABORTED')
            }
            if (chunk.reason.kind === 'error') {
              throw new CeteError(chunk.reason.failure?.message || 'LLM call failed.', 'CETE_RUN_FAILED')
            }
          }
        }
      } finally {
        record?.(counters)
      }
      if (signal.aborted) throw new CeteError('Turn cancelled.', 'CETE_ABORTED')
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

      telemetry.finish(counters, completedToolCalls.length > 0)
      if (completedToolCalls.length === 0) {
        if (taskReader || dmToolOpts?.collabContext.taskObjective) text = stepText
        break
      }

      if (!dmToolOpts || loopIdx === maxLoops - 1) {
        throw new CeteError('工具调用尚未完成，未收到最终回复。', 'CETE_RUN_FAILED')
      }
      const assistantBlocks: ContentBlock[] = []
      if (stepReasoning) assistantBlocks.push({ type: 'reasoning', text: stepReasoning })
      if (stepText) assistantBlocks.push({ type: 'text', text: stepText })
      for (const tc of completedToolCalls) assistantBlocks.push(tc)
      requestMessages.push({ role: 'assistant', content: assistantBlocks })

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
          const definition = activeToolsList.find(tool => tool.name === tc.name)
          if (!definition) throw new CeteError('Tool unavailable for this turn.', 'CETE_INVALID_ARGS')
          const parsedArgs: unknown = JSON.parse(tc.arguments || '{}')
          validateToolArguments(definition.parameters, parsedArgs)
          signal.throwIfAborted()
          if (tc.name === askUserTool.name && dmToolOpts.askUser) {
            if (completedToolCalls.length !== 1) throw new CeteError('请单独调用提问工具。', 'CETE_INVALID_ARGS')
            signal.throwIfAborted()
            dmToolOpts.askUser(parsedArgs)
            return { text: '', modelUsed: `${route.provider}/${route.model}` }
          } else if (tc.name === handoffTool.name) {
            const hRes = this.collaboration.executeRoomHandoff(
              dmToolOpts.senderBot,
              String(parsedArgs.bot ?? ''),
              String(parsedArgs.reason ?? ''),
              dmToolOpts.collabContext,
            )
            resultText = handoffReceipt(hRes.targetName, hRes.reason)
            step.status = 'done'
          } else if (tc.name === delegationTool.name) {
            const task = this.collaboration.executeDelegateAsync(
              dmToolOpts.senderBot,
              String(parsedArgs.bot ?? ''),
              String(parsedArgs.objective ?? ''),
              dmToolOpts.collabContext,
              delegationOptions(parsedArgs),
            )
            resultText = assignedReceipt(task.id, task.ownerName, task.timeoutSec, task.status === 'waiting', task.acceptance?.reviewer?.name)
            step.status = 'done'
            step.dmTargetId = task.ownerId
            step.dmTargetName = task.ownerName
          } else if (tc.name === taskStatusTool.name) {
            resultText = this.collaboration.queryTaskStatusSummary(String(parsedArgs.taskId ?? ''), dmToolOpts.collabContext, parsedArgs.field, parsedArgs.offset, parsedArgs.query)
            step.status = 'done'
          } else if (tc.name === CONSULTATION_TOOL_NAME) {
            const dmRes = await this.collaboration.executeTeammateDm(
              dmToolOpts.senderBot,
              String(parsedArgs.bot ?? ''),
              String(parsedArgs.message ?? ''),
              dmToolOpts.collabContext,
              dmToolOpts.cfg,
              signal,
              dmToolOpts.dmCallStack,
            )
            resultText = dmReply(dmRes.targetName, dmRes.reply)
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
        step.resultPreview = clip(redactSecrets(resultText), tc.name === taskStatusTool.name ? 300 : 8000)
        // Keep call/result pairs valid while retiring older pages from the model context.
        if (taskReader && tc.name === taskStatusTool.name && !isError) {
          const tokens = estimateTokens(resultText)
          pageTokens += tokens
          while (pageTokens > readBudget && pages.length) {
            const old = pages.shift()!
            pageTokens -= old.tokens
            requestMessages[old.index] = {
              role: 'tool', toolCallId: old.callId, isError: false,
              content: [{ type: 'text', text: 'This part was dropped from the context. Read it again with the same arguments.' }],
            }
          }
          pages.push({ index: requestMessages.length, tokens, callId: tc.id })
        }
        step.endedAtMs = Date.now()
        callbacks?.onToolResult?.({ ...step })

        requestMessages.push({
          role: 'tool', toolCallId: tc.id, isError,
          content: [{ type: 'text', text: resultText }],
        })
      }
    }

    const usage = telemetry.result(route.contextWindow)

    return {
      text: text.trim() ? text : '',
      ...(reasoning.trim() ? { reasoning: reasoning.trim() } : {}),
      ...(steps.length > 0 ? { steps } : {}),
      modelUsed: `${route.provider}/${route.model}`,
      ...(usage ? { usage } : {}),
    }
  }
}
