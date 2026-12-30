import { contextOverflow, type Chunk, type Input } from '@cete/core/runtime/model.ts'
import { providerUsage } from '@cete/core/turns/telemetry.ts'
import { providers } from '@cete/contracts/providers.ts'
import { CHATGPT_LIMIT, FAST_TIER } from '@cete/contracts/desktop.ts'
import type { Effort } from '@cete/contracts/reasoning.ts'
import type { parseStream } from './providers.ts'

export type Access = (model: string, signal?: AbortSignal) => Promise<string | undefined>
export type ChatGPTSession = { controller: AbortController; retryAt?: number }
type Fault = { code?: string; resets_at?: number; resets_in_seconds?: number }
type Event = {
  type: string
  delta?: string
  code?: string
  item?: { type: string; call_id: string; name: string; namespace?: string; arguments: string }
  response?: { error?: Fault; usage?: {
    input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number }
  } }
}

const namespace = 'cete'
function history(input: Input) {
  const items: unknown[] = []
  for (const message of input.messages) {
    const content = message.content.flatMap(b => b.type === 'text' ? [b.text] : []).join('\n')
    if (message.role === 'tool') {
      items.push({ type: 'function_call_output', call_id: message.toolCallId, output: content })
    } else if (message.role === 'user') {
      items.push({ role: 'user', content: message.content.map(b => b.type === 'image'
        ? { type: 'input_image', image_url: b.attachment.url }
        : { type: 'input_text', text: b.type === 'text' ? b.text : '' }) })
    } else {
      if (content) items.push({ role: message.role === 'system' ? 'developer' : 'assistant', content })
      for (const block of message.content) if (block.type === 'tool-call') {
        items.push({ type: 'function_call', call_id: block.id, name: block.name, namespace, arguments: block.arguments })
      }
    }
  }
  return items
}

function limited(until: number): never {
  throw Error(Number.isFinite(until)
    ? CHATGPT_LIMIT + '，可重试时间 ' + new Date(until).toLocaleString()
    : CHATGPT_LIMIT + '。请在 ChatGPT 设置中管理用量，恢复后刷新模型。')
}

function checkSession(session: ChatGPTSession) {
  session.controller.signal.throwIfAborted()
  if (session.retryAt && session.retryAt > Date.now()) limited(session.retryAt)
}

function failed(session: ChatGPTSession, fault?: Fault, response?: Response): never {
  if (fault?.code === 'context_length_exceeded') throw contextOverflow('上下文超出模型限制。')
  if (fault?.code === 'subscription_sharing_usage_limit_exceeded') {
    const now = Date.now()
    const retry = response?.headers.get('retry-after') ?? ''
    const when = [
      typeof fault.resets_at === 'number' ? fault.resets_at * 1000 : 0,
      typeof fault.resets_in_seconds === 'number' ? now + fault.resets_in_seconds * 1000 : 0,
      /^\d+$/.test(retry) ? now + Number(retry) * 1000 : Date.parse(retry),
    ].find(time => time > now && time < 8.64e15)
    // The limit may be app-specific. Never infer a plan reset from the error code.
    session.retryAt = Math.max(session.retryAt ?? 0, when ?? Infinity)
    limited(session.retryAt)
  }
  if (response?.status === 429) throw Error('ChatGPT 请求过于频繁，请稍后重试。')
  if (response?.status === 401) throw Error('请重新登录 ChatGPT。')
  if (response?.status === 403) throw Error('当前账号、工作区或地区不允许使用 ChatGPT 方案。')
  throw Error('ChatGPT 请求未完成，请检查模型和方案权限。')
}

export async function* responses(input: Input, model: string, access: Access | undefined, parse: typeof parseStream, session: ChatGPTSession,
  { effort, fast }: { effort?: Effort; fast?: boolean } = {}): AsyncGenerator<Chunk> {
  checkSession(session)
  const token = await access?.(model, input.signal)
  checkSession(session)
  if (!token) throw Error('请重新登录 ChatGPT。')
  const tools = input.tools?.length ? [{
    type: 'namespace', name: namespace, description: 'Tools available in this Cete session.',
    tools: input.tools.map(({ name, description, parameters }) => ({ type: 'function', name, description, parameters, strict: false })),
  }] : undefined
  const response = await fetch(providers.chatgpt.url + '/responses', {
    method: 'POST', signal: input.signal, redirect: 'error',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model, store: false, stream: true, instructions: input.system, input: history(input), tools,
      // The reply always names the default tier, even when this one was used.
      service_tier: fast ? FAST_TIER : undefined,
      reasoning: effort ? { effort: effort === 'off' ? 'none' : effort } : undefined,
    }),
  })
  if (!response.ok || !response.body) {
    const body = await response.json().catch(() => undefined) as { error?: Fault } | undefined
    failed(session, body?.error, response)
  }
  const calls = new Set<string>()
  for await (const event of parse<Event>(response.body, true)) {
    if (event.type === 'response.output_text.delta' && event.delta) yield { type: 'text-delta', text: event.delta }
    if (event.type === 'response.output_item.done' && event.item?.type === 'function_call') {
      const { call_id: id, name, arguments: args, namespace: scope } = event.item
      if (!id || calls.has(id) || (scope && scope !== namespace) || typeof args !== 'string' ||
          !input.tools?.some(tool => tool.name === name)) failed(session)
      calls.add(id)
      yield { type: 'block-end', block: { type: 'tool-call', id, name, arguments: args } }
    }
    if (event.type === 'response.completed') {
      const usage = event.response?.usage
      if (usage) yield { type: 'usage', usage: providerUsage({ prompt_tokens: usage.input_tokens,
        completion_tokens: usage.output_tokens, prompt_tokens_details: usage.input_tokens_details }) }
      yield { type: 'finish', reason: { kind: 'stop' } }
      return
    }
    if (['response.failed', 'response.incomplete', 'error'].includes(event.type)) failed(session, event.response?.error ?? event, response)
  }
  failed(session)
}
