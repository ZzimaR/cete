import type { createToolRegistry } from '../tools/registry.ts'
import type { Block, Call, Chunk, Input, Message, ModelStream } from './model.ts'
import { executeTool, type ToolMiddleware } from './tool-execution.ts'
import { MODEL_NO_TEXT, MODEL_REQUEST_FAILED } from '../errors.ts'

import { MAX_TOOL_STEPS } from '@cete/contracts/tools.ts'
import { inspectTools } from '../turns/plan.ts'
import { compactable, compactionLimit, compactMessages, estimateMessages, usedTokens } from './compaction.ts'
import { isContextOverflow } from './model.ts'
import { cancellable, untilAborted } from './stream.ts'

const MAX_CALLS_PER_STEP = 64
const TOOL_CALL_LIMIT = 'The tool call limit was reached.'
const MAX_RESULT_LENGTH = 60_000
/** A model that keeps repeating one call learns nothing new from it. */
const MAX_REPEATS = 3

const lastStep = '[Step limit] This is your last step and no more tools will run. Reply to the user now: what you did, what is left, and what to do next.'
const repeatedCall = 'You made this exact call several times in a row, so it was not run again. Use the earlier result, change the approach, or tell the user what blocks you.'
const repeatedReads = '[Repeated inspection] These reads keep returning the same information. Change approach or report what remains unverified. Do not wait for another worker by repeatedly reading files.'

/** Which conversation a turn on this machine belongs to, and what its model can read. */
export interface LocalTurn {
  targetId: string
  sessionId?: string
  botId: string
  contextWindow?: number
  compactAt?: number
  /** The conversation can be picked up again after the turn has ended. */
  resumable: boolean
}

interface TurnOptions {
  model: ModelStream
  agentOptions: Omit<Input, 'messages'>
  sessionId: string
  signal: AbortSignal
  maxToolSteps: () => number
  /** Refresh the workspace before offering tools for the next model request. */
  beforeStep?: () => void
  systemPrompt: () => string
  /** What the model can read at once. */
  contextWindow?: number
  /** The percentage of it at which earlier steps are summarized. */
  compactAt?: number
  /** Continue an earlier turn. The caller keeps the array, and it grows with this turn. */
  history?: Message[]
  /** Work started by this turn that must report back before the turn may end. */
  outstanding?: () => Promise<unknown> | undefined
  tools: ReturnType<typeof createToolRegistry>
  middleware: () => readonly ToolMiddleware[]
  frame: (value: { type: 'start' } | { type: 'chunk'; chunk: Chunk }) => void
  emit: (type: string, data: unknown) => void
}

type Offered = ReturnType<TurnOptions['tools']['snapshot']>

/** Executes one turn, sharing its completion across callers waiting for idle. */
export function createTurnRunner(options: TurnOptions) {
  const { model, agentOptions, sessionId, signal, frame, emit } = options
  const messages: Message[] = options.history ?? []
  const pending: Message[] = []
  let completion: Promise<void> | undefined
  let finished = false
  let completed = false
  let lastCall = ''
  let repeats = 0
  let unchanged = 0
  let lastReads = ''
  let compactions = 0

  /** Shown as a step, because it takes time and changes what the model remembers. */
  async function compact() {
    const callId = `compact-${sessionId}-${++compactions}`
    emit('tool/call', { name: 'compact_context', arguments: '{}', callId })
    let failure: string | undefined
    try {
      const result = await compactMessages(messages, { model, agentOptions, window: options.contextWindow, signal })
      messages.splice(0, messages.length, ...result.messages)
      emit('turn/usage', { usage: result.usage })
    } catch (error) {
      signal.throwIfAborted()
      failure = error instanceof Error ? error.message : 'Compaction failed'
    }
    emit('tool/result', { message: { role: 'tool', toolCallId: callId, isError: failure !== undefined,
      content: [{ type: 'text', text: failure ?? 'Earlier steps were summarized.' }] } })
    return failure === undefined
  }

  async function invoke(call: Call, offered: Offered) {
    signal.throwIfAborted()
    emit('tool/call', { name: call.name, arguments: call.arguments, callId: call.id })
    let text: string
    let failed = false
    try {
      const signature = call.name + '\0' + call.arguments
      repeats = signature === lastCall ? repeats + 1 : 0
      lastCall = signature
      if (repeats >= MAX_REPEATS) throw Error(repeatedCall)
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
    emit('tool/result', { message })
    return message
  }

  /** Neighboring calls that only read run together. Everything else keeps the order the model chose. */
  async function invokeAll(calls: readonly Call[], offered: Offered) {
    const reads = new Set(offered.tools.filter(tool => tool.concurrent).map(tool => tool.name))
    const results: Message[] = []
    for (let index = 0; index < calls.length;) {
      let end = index + 1
      if (reads.has(calls[index]!.name)) while (end < calls.length && reads.has(calls[end]!.name)) end++
      results.push(...await Promise.all(calls.slice(index, end).map(call => invoke(call, offered))))
      index = end
    }
    return results
  }

  async function run() {
    signal.throwIfAborted()
    const configuredLimit = options.maxToolSteps()
    const max = Number.isFinite(configuredLimit) ? Math.min(MAX_TOOL_STEPS, Math.max(0, Math.floor(configuredLimit))) : 0
    const callIds = new Set<string>()
    // Counted by the provider when it reports usage, estimated otherwise.
    let size: number | undefined
    let canCompact = true

    for (let step = 0; ; step++) {
      signal.throwIfAborted()
      if (pending.length) {
        lastReads = ''
        unchanged = 0
      }
      messages.push(...pending.splice(0))
      if (canCompact && (size ?? estimateMessages(messages)) > compactionLimit(options.contextWindow, options.compactAt) &&
          compactable(messages, options.contextWindow)) canCompact = await compact()
      options.beforeStep?.()
      const offered = step < max && unchanged <= MAX_REPEATS ? options.tools.snapshot() : undefined
      const reply = await respond(offered, callIds).catch(async error => {
        // The provider knows its own limit best. Shrink the record and ask once more.
        if (!isContextOverflow(error) || !canCompact || !compactable(messages, options.contextWindow) || !await compact()) throw error
        return respond(offered, callIds)
      })
      const { text, calls, usage } = reply
      if (text || calls.length) messages.push({ role: 'assistant', content: reply.content })
      emit('assistant/message', { message: { role: 'assistant', content: reply.content }, usage })
      signal.throwIfAborted()
      if (!calls.length) {
        while (offered && !pending.length) {
          const work = options.outstanding?.()
          if (!work) break
          await untilAborted(work, signal)
        }
        if (!pending.length || !offered) {
          if (!text) throw Error(offered ? MODEL_NO_TEXT : TOOL_CALL_LIMIT)
          finished = true
          return
        }
      }
      const results = offered ? await invokeAll(calls, offered) : []
      // A batch such as list(A), list(B) never trips the per-call guard.
      // Only count identical observations. New data or user guidance resets the limit.
      const reads = calls.length && calls.every(call => inspectTools.has(call.name))
        ? JSON.stringify(calls.map(({ name, arguments: args }, i) => [name, args, results[i]?.isError, results[i]?.content]))
        : ''
      unchanged = !reads ? 0 : reads === lastReads ? unchanged + 1 : 1
      lastReads = reads
      messages.push(...results)
      const used = usedTokens(usage)
      size = used === undefined ? undefined : used + estimateMessages([...results, ...pending])
    }
  }

  async function respond(offered: Offered | undefined, callIds: Set<string>) {
    frame({ type: 'start' })
    signal.throwIfAborted()
    let text = '', thinking = ''
    let usage
    const calls: Call[] = []
    // Without tools a model may still try to call them, so say plainly that this is the end.
    const request = [...messages]
    const hint = !offered && messages.length >= 2 ? lastStep : unchanged === MAX_REPEATS ? repeatedReads : undefined
    if (hint) request.push({ role: 'user', content: [{ type: 'text', text: hint }] })
    for await (const chunk of cancellable(model.stream({
      ...agentOptions, system: options.systemPrompt(), messages: request, tools: offered?.tools ?? [], signal,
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
      if (chunk.type === 'finish' && chunk.reason.kind === 'max-tokens') throw Error('The model reached its output limit.')
      if (chunk.type === 'finish' && chunk.reason.kind === 'error') throw Error(chunk.reason.failure?.message ?? MODEL_REQUEST_FAILED)
      if (chunk.type !== 'block-end' || chunk.block.type !== 'tool-call') continue
      const call = chunk.block
      if (typeof call.id !== 'string' || !call.id.trim() || typeof call.name !== 'string' || !call.name.trim() ||
          typeof call.arguments !== 'string') throw Error('The model returned an invalid tool call.')
      if (callIds.has(call.id)) throw Error('The model returned a duplicate tool call.')
      if (!offered || calls.length >= MAX_CALLS_PER_STEP) throw Error(TOOL_CALL_LIMIT)
      callIds.add(call.id)
      calls.push(call)
    }
    signal.throwIfAborted()
    const content: Block[] = []
    if (thinking) content.push({ type: 'reasoning', text: thinking })
    if (text) content.push({ type: 'text', text })
    content.push(...calls)
    return { text, calls, usage, content }
  }

  /** False when the turn is over, so the message has to reach the model some other way. */
  const enqueue = (message: Message) => {
    if (finished || signal.aborted) return false
    pending.push(message)
    return true
  }
  return {
    followup: enqueue,
    steer: enqueue,
    whenIdle() {
      if (completed && signal.aborted) return Promise.reject(signal.reason)
      return completion ??= Promise.resolve().then(run).then(() => { completed = true }).finally(() => {
        finished = true
        pending.length = 0
        if (!options.history) messages.length = 0
      })
    },
  }
}
