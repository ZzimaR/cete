import type { createToolRegistry } from '../tools/registry.ts'
import type { Block, Call, Chunk, Input, Message, ModelStream } from './model.ts'
import { executeTool, type ToolMiddleware } from './tool-execution.ts'

import { MAX_TOOL_STEPS } from '@cete/contracts/tools.ts'
import { cancellable } from './stream.ts'

const MAX_CALLS_PER_STEP = 16
const MAX_RESULT_LENGTH = 60_000

interface TurnOptions {
  model: ModelStream
  agentOptions: Omit<Input, 'messages'>
  sessionId: string
  signal: AbortSignal
  maxToolSteps: () => number
  systemPrompt: () => string
  tools: ReturnType<typeof createToolRegistry>
  middleware: () => readonly ToolMiddleware[]
  frame: (value: { type: 'start' } | { type: 'chunk'; chunk: Chunk }) => void
  emit: (type: string, data: unknown) => void
}

/** Executes one turn, sharing its completion across callers waiting for idle. */
export function createTurnRunner(options: TurnOptions) {
  const { model, agentOptions, sessionId, signal, frame, emit } = options
  const messages: Message[] = []
  const pending: Message[] = []
  let completion: Promise<void> | undefined
  let finished = false
  let completed = false

  async function invoke(call: Call, offered: ReturnType<TurnOptions['tools']['snapshot']>) {
    signal.throwIfAborted()
    emit('tool/call', { name: call.name, arguments: call.arguments, callId: call.id })
    let text: string
    let failed = false
    try {
      const { tool, assertAuthorized } = offered.resolve(call.name)
      text = await executeTool(tool, call, sessionId, signal, options.middleware(), assertAuthorized)
    } catch (error) {
      signal.throwIfAborted()
      failed = true
      text = error instanceof Error ? error.message : 'Tool failed'
    }
    signal.throwIfAborted()
    const message: Message = { role: 'tool', toolCallId: call.id, isError: failed,
      content: [{ type: 'text', text: text.slice(0, MAX_RESULT_LENGTH) || '(empty)' }] }
    messages.push(message)
    emit('tool/result', { message })
  }

  async function run() {
    signal.throwIfAborted()
    const configuredLimit = options.maxToolSteps()
    const max = Number.isFinite(configuredLimit) ? Math.min(MAX_TOOL_STEPS, Math.max(0, Math.floor(configuredLimit))) : 0
    const callIds = new Set<string>()

    for (let step = 0; step <= max; step++) {
      signal.throwIfAborted()
      messages.push(...pending.splice(0))
      const offered = step < max ? options.tools.snapshot() : undefined
      frame({ type: 'start' })
      signal.throwIfAborted()
      let text = '', thinking = ''
      let usage
      const calls: Call[] = []
      for await (const chunk of cancellable(model.stream({
        ...agentOptions, system: options.systemPrompt(), messages: [...messages], tools: offered?.tools ?? [], signal,
      }), signal)) {
        frame({ type: 'chunk', chunk })
        signal.throwIfAborted()
        if (chunk.type === 'retry') {
          // Tools only run after a complete response, so nothing from this attempt took effect.
          text = thinking = ''
          usage = undefined
          for (const call of calls.splice(0)) callIds.delete(call.id)
        }
        if (chunk.type === 'text-delta') text += chunk.text
        if (chunk.type === 'reasoning-delta') thinking += chunk.text
        if (chunk.type === 'usage') usage = chunk.usage
        if (chunk.type === 'finish' && chunk.reason.kind === 'max-tokens') throw Error('模型达到输出上限。')
        if (chunk.type === 'finish' && chunk.reason.kind === 'error') throw Error(chunk.reason.failure?.message ?? '模型请求失败。')
        if (chunk.type !== 'block-end' || chunk.block.type !== 'tool-call') continue
        const call = chunk.block
        if (typeof call.id !== 'string' || !call.id.trim() || typeof call.name !== 'string' || !call.name.trim() ||
            typeof call.arguments !== 'string') throw Error('模型返回了无效的工具调用。')
        if (callIds.has(call.id)) throw Error('模型返回了重复的工具调用。')
        if (!offered || calls.length >= MAX_CALLS_PER_STEP) throw Error('已达到工具调用上限。')
        callIds.add(call.id)
        calls.push(call)
      }
      signal.throwIfAborted()
      const content: Block[] = []
      if (thinking) content.push({ type: 'reasoning', text: thinking })
      if (text) content.push({ type: 'text', text })
      content.push(...calls)
      const message: Message = { role: 'assistant', content }
      messages.push(message)
      emit('assistant/message', { message, usage })
      signal.throwIfAborted()
      if (!calls.length && !pending.length) {
        if (!text) throw Error('模型没有返回文本。')
        emit('turn/end', { reason: { kind: 'stop' } })
        return
      }
      if (!offered) throw Error('已达到工具调用上限。')
      for (const call of calls) await invoke(call, offered)
    }
  }

  const enqueue = (message: Message) => {
    if (!finished && !signal.aborted) pending.push(message)
  }
  return {
    followup: enqueue,
    steer: enqueue,
    whenIdle() {
      if (completed && signal.aborted) return Promise.reject(signal.reason)
      return completion ??= Promise.resolve().then(run).then(() => { completed = true }).finally(() => {
        finished = true
        messages.length = pending.length = 0
      })
    },
  }
}
