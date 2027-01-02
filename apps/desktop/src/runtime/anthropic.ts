import { createHash } from 'node:crypto'
import { temporary } from '@cete/core/runtime/retry.ts'
import type { Block, Call, Input, Message } from './providers.ts'
import type { Effort } from '@cete/contracts/reasoning.ts'

// Accepted by Anthropic and by the compatible gateways of other vendors.
const VERSION = '2023-06-01'

type Json = Record<string, unknown>
interface Turn { role: 'user' | 'assistant'; content: Json[] }
interface Event {
  type?: string
  index?: number
  message?: { usage?: Usage }
  content_block?: Json & { type?: string; id?: string; name?: string }
  delta?: { type?: string; text?: string; thinking?: string; signature?: string; partial_json?: string; stop_reason?: string }
  usage?: Usage
}
interface Usage {
  input_tokens?: number
  output_tokens?: number
  cache_read_input_tokens?: number
  cache_creation_input_tokens?: number
}

/** The user may paste the address with or without its version. */
export function anthropicUrl(baseUrl: string, path: 'messages' | 'models') {
  return baseUrl + (/\/v\d+$/.test(baseUrl) ? '/' : '/v1/') + path
}

export function anthropicHeaders(key: string, isCustom: boolean): Record<string, string> {
  return { 'anthropic-version': VERSION, ...(key ? { 'x-api-key': key } : {}),
    // Compatible gateways often read the bearer header only.
    ...(key && isCustom ? { Authorization: 'Bearer ' + key } : {}) }
}

/**
 * Thinking is signed for the exact conversation that produced it. Keep it by the first tool call of its turn, and
 * send it back only while everything before it is unchanged. Leaving all of it out is always allowed.
 */
export class ThinkingStore {
  private turns = new Map<string, { blocks: Json[]; prefix: string }>()

  remember(call: string, blocks: Json[], prefix: string) {
    this.turns.set(call, { blocks, prefix })
    if (this.turns.size > 200) this.turns.delete(this.turns.keys().next().value!)
  }

  find(call: string) { return this.turns.get(call) }
}

function digest(...parts: unknown[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('base64')
}

function parseArguments(raw: string): Json {
  try {
    const value = JSON.parse(raw || '{}')
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch { return {} }
}

function encodeBlock(block: Block): Json[] {
  if (block.type === 'text') return block.text.trim() ? [{ type: 'text', text: block.text }] : []
  if (block.type === 'tool-call') return [{ type: 'tool_use', id: block.id, name: block.name, input: parseArguments(block.arguments) }]
  if (block.type !== 'image') return []
  const data = /^data:([^;,]+);base64,(.*)$/s.exec(block.attachment.url)
  return [{ type: 'image', source: data
    ? { type: 'base64', media_type: data[1], data: data[2] } : { type: 'url', url: block.attachment.url } }]
}

/** Tool results and the user's words that follow an answer belong to one user turn, results first. */
function encodeTurns(messages: readonly Message[]) {
  const turns: Turn[] = []
  for (const message of messages) {
    if (message.role === 'system') continue
    const content = message.role === 'tool'
      ? [{ type: 'tool_result', tool_use_id: message.toolCallId, content: message.content.flatMap(encodeBlock),
          ...(message.isError ? { is_error: true } : {}) }]
      : message.content.flatMap(encodeBlock)
    if (!content.length) continue
    const role = message.role === 'assistant' ? 'assistant' : 'user'
    const last = turns.at(-1)
    if (last?.role === role) last.content.push(...content)
    else turns.push({ role, content })
  }
  if (turns[0]?.role === 'assistant') turns.unshift({ role: 'user', content: [{ type: 'text', text: '(continued)' }] })
  return turns
}

export function anthropicRequest(input: Input, options: {
  model: string; adaptiveEffort?: Exclude<Effort, 'off'>; isCustom: boolean; thinking: ThinkingStore
}) {
  const { model, isCustom, thinking, adaptiveEffort } = options
  const system = [input.system, ...input.messages.flatMap(m => m.role === 'system'
    ? m.content.flatMap(b => b.type === 'text' ? [b.text] : []) : [])].filter(Boolean).join('\n\n')
  const plain = encodeTurns(input.messages)
  const called = [...new Set(plain.flatMap(turn => turn.content.flatMap(b => b.type === 'tool_use' ? [String(b.name)] : [])))]
  // A history with tool calls needs tool definitions, even when no more calls are allowed.
  const closed = !input.tools?.length && called.length > 0
  const tools = closed
    ? called.map(name => ({ name, description: 'No longer available.', input_schema: { type: 'object' } }))
    : (input.tools ?? []).map(({ name, description, parameters }) => ({ name, description, input_schema: parameters }))
  const prefix = (turns: Turn[]) => digest(model, system, tools, turns)

  let turns: Turn[] = []
  let intact = true
  for (const turn of plain) {
    const first = turn.role === 'assistant' ? turn.content.find(b => b.type === 'tool_use') : undefined
    const kept = first && thinking.find(String(first.id))
    if (kept && kept.prefix !== prefix(turns)) { intact = false; break }
    turns.push(kept ? { ...turn, content: [...kept.blocks, ...turn.content] } : turn)
  }
  if (!intact) turns = plain

  return {
    prefix: prefix(turns),
    body: {
      model, stream: true, messages: turns,
      // Thinking counts towards the limit, so a short answer still needs room for it.
      max_tokens: input.maxTokens ? input.maxTokens + (adaptiveEffort ? 8192 : 0) : isCustom ? 32000 : 64000,
      ...(system ? { system } : {}),
      ...(tools.length ? { tools } : {}),
      ...(closed ? { tool_choice: { type: 'none' } } : {}),
      ...(isCustom ? {} : { cache_control: { type: 'ephemeral' } }),
      ...(adaptiveEffort ? {
        thinking: { type: 'adaptive', display: 'summarized' },
        output_config: { effort: adaptiveEffort },
      } : {}),
    },
  }
}

/** Translate Anthropic's events into the chunks the runtime reads. */
export async function* readAnthropic(frames: AsyncIterable<unknown>, remember: (call: string, blocks: Json[]) => void) {
  const calls = new Map<number, Call>()
  const thoughts = new Map<number, Json>()
  const usage: Usage = {}
  let stop: string | undefined
  for await (const raw of frames) {
    const event = raw as Event
    const index = event.index ?? 0
    Object.assign(usage, event.message?.usage, event.usage)
    if (event.type === 'content_block_start' && event.content_block) {
      const block = event.content_block
      if (block.type === 'tool_use') calls.set(index, { type: 'tool-call', id: block.id ?? '', name: block.name ?? '', arguments: '' })
      if (block.type === 'thinking' || block.type === 'redacted_thinking') thoughts.set(index, { ...block })
    }
    if (event.type === 'content_block_delta' && event.delta) {
      const { type, text, thinking, signature, partial_json: json } = event.delta
      const thought = thoughts.get(index)
      if (type === 'text_delta' && text) yield { type: 'text-delta' as const, index: 1, text }
      if (type === 'thinking_delta' && thinking) {
        if (thought) thought.thinking = String(thought.thinking ?? '') + thinking
        yield { type: 'reasoning-delta' as const, index: 0, text: thinking }
      }
      if (type === 'signature_delta' && thought) thought.signature = String(thought.signature ?? '') + (signature ?? '')
      const call = calls.get(index)
      if (type === 'input_json_delta' && call) call.arguments += json ?? ''
    }
    if (event.delta?.stop_reason) stop = event.delta.stop_reason
  }
  if (stop === 'refusal') throw Error('The model refused this request. Rephrase it or switch models.')
  if (stop === 'model_context_window_exceeded') throw Error('The conversation is longer than the model\'s context window.')
  if (!stop) throw temporary(Error('The model network connection dropped. Try again.'))
  if (!['end_turn', 'stop_sequence', 'tool_use', 'max_tokens'].includes(stop)) throw Error('The model ended the reply early. It is incomplete.')
  yield { type: 'usage' as const, usage: {
    inputTokens: usage.input_tokens, outputTokens: usage.output_tokens,
    ...(usage.cache_read_input_tokens !== undefined ? { cacheReadTokens: usage.cache_read_input_tokens } : {}),
    ...(usage.cache_creation_input_tokens !== undefined ? { cacheWriteTokens: usage.cache_creation_input_tokens } : {}),
  } }
  if (stop === 'tool_use') {
    if (!calls.size) throw Error('The tool request is incomplete.')
    const [first] = calls.values()
    if (thoughts.size) remember(first!.id, [...thoughts.values()])
    for (const [index, block] of calls) {
      if (!block.name || !block.id) throw Error('The tool request has no ID.')
      yield { type: 'block-end' as const, index, block }
    }
  }
  yield { type: 'finish' as const, reason: { kind: stop === 'max_tokens' ? 'max-tokens' : 'stop' } }
}
