import { requestRetries, temporary, temporaryFault, temporaryStatus } from '../runtime/retry.ts'
import type { PublicAttachment } from '@cete/contracts/types.ts'
import { providerUsage, ReplyTelemetry } from './telemetry.ts'
import { CeteError } from '../errors.ts'
import type { ResolvedRoute } from '../model-routing.ts'
import type { CeteStore } from '../store.ts'
import type { ChatHistoryItem, TurnOutput, TurnStreamCallbacks } from './types.ts'

type OpenAIUsage = Parameters<typeof providerUsage>[0]

export async function runCustomOpenAiTurn(
  store: Pick<CeteStore, 'readAttachmentBytes'>,
  route: ResolvedRoute,
  systemPrompt: string,
  history: ChatHistoryItem[],
  signal: AbortSignal,
  callbacks?: TurnStreamCallbacks,
): Promise<TurnOutput> {
  const record = route.meter?.()
  const retries = requestRetries(signal)
  while (true) {
    const received = { text: 0, reasoning: 0 }
    try {
      return await requestReply(store, route, systemPrompt, history, signal, record, {
        onTextDelta(delta) {
          received.text += delta.length
          callbacks?.onTextDelta?.(delta)
        },
        onReasoningDelta(delta) {
          received.reasoning += delta.length
          callbacks?.onReasoningDelta?.(delta)
        },
      })
    } catch (error) {
      const notice = retries.next(error)
      if (!notice) throw error
      callbacks?.onRetry?.(notice, received)
      await retries.wait(notice)
    }
  }
}

async function requestReply(
  store: Pick<CeteStore, 'readAttachmentBytes'>,
  route: ResolvedRoute,
  systemPrompt: string,
  history: ChatHistoryItem[],
  signal: AbortSignal,
  record: ReturnType<NonNullable<ResolvedRoute['meter']>> | undefined,
  callbacks: Required<Pick<TurnStreamCallbacks, 'onTextDelta' | 'onReasoningDelta'>>,
): Promise<TurnOutput> {
  const telemetry = new ReplyTelemetry()
  const account = (usage?: OpenAIUsage) => {
    const counts = usage ? providerUsage(usage) : undefined
    telemetry.finish(counts)
    record?.(counts)
  }
  const endpoint = route.baseUrl!

  const messages: Array<{ role: string; content: string | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }> }> = []
  if (systemPrompt) messages.push({ role: 'system', content: systemPrompt })
  for (const item of history) {
    const imageParts = item.role === 'user' ? buildCustomOpenAiImages(store, item.images) : []
    if (imageParts.length > 0) {
      messages.push({
        role: item.role,
        content: [{ type: 'text', text: item.content }, ...imageParts],
      })
    } else {
      messages.push({ role: item.role, content: item.content })
    }
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream, application/json',
  }
  if (route.apiKey) headers.Authorization = `Bearer ${route.apiKey}`

  const body: Record<string, unknown> = {
    model: route.model,
    messages,
    stream: true,
    stream_options: { include_usage: true },
    ...(route.temperature !== undefined ? { temperature: route.temperature } : {}),
    ...(route.maxTokens !== undefined ? { max_tokens: route.maxTokens } : {}),
    ...(route.reasoningEffort ? { reasoning_effort: route.reasoningEffort } : {}),
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    redirect: 'error',
    headers,
    body: JSON.stringify(body),
    signal,
  })

  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    const error = new CeteError(
      `Custom model endpoint returned HTTP ${res.status}: ${errText.slice(0, 300) || res.statusText}`,
      'CETE_RUN_FAILED',
    )
    throw temporaryStatus(res.status) && !/insufficient_quota/.test(errText) ? temporary(error, res) : error
  }

  const contentType = res.headers.get('content-type') || ''
  if (!contentType.includes('text/event-stream') || !res.body) {
    const json = await res.json() as {
      error?: unknown
      choices?: Array<{ finish_reason?: string | null; message?: { content?: string; reasoning_content?: string } }>
      usage?: OpenAIUsage
    }
    account(json.usage)
    const choice = json.choices?.[0]
    const text = choice?.message?.content
    if (json.error || (choice?.finish_reason !== undefined && choice.finish_reason !== 'stop') ||
        typeof text !== 'string' || !text.trim()) {
      throw new CeteError('Custom model stopped without a complete text response.', 'CETE_RUN_FAILED')
    }
    const reasoning = choice?.message?.reasoning_content || undefined
    if (reasoning) callbacks.onReasoningDelta(reasoning)
    if (text) callbacks.onTextDelta(text)
    return {
      text,
      ...(reasoning ? { reasoning } : {}),
      modelUsed: `custom/${route.model}`,
      ...(json.usage ? { usage: telemetry.result(route.contextWindow) } : {}),
    }
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let text = ''
  let reasoning = ''
  let rawUsage: OpenAIUsage | undefined

  let stopped = false
  let ended = false
  try {
    stream: while (true) {
      const { done, value } = await reader.read()
      ended = done
      buffer += decoder.decode(value, { stream: !done })
      if (done && buffer) buffer += '\n'
      let idx: number
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx).trim()
        buffer = buffer.slice(idx + 1)
        if (!line.startsWith('data:')) continue
        const data = line.slice(5).trim()
        if (!data) continue
        if (data === '[DONE]') {
          stopped = true
          break stream
        }
        let parsed: {
          choices?: Array<{ delta?: { content?: string; reasoning_content?: string }; finish_reason?: string | null }>
          usage?: OpenAIUsage
          error?: unknown
        }
        try {
          parsed = JSON.parse(data)
        } catch {
          // A dropped connection usually cuts the last line short.
          throw temporary(new CeteError('Custom model returned malformed stream data.', 'CETE_RUN_FAILED'))
        }
        if (!parsed || parsed.error) {
          const error = new CeteError('Custom model reported a stream error.', 'CETE_RUN_FAILED')
          throw temporaryFault(parsed?.error) ? temporary(error) : error
        }
        const choice = parsed.choices?.[0]
        const delta = choice?.delta
        if (delta?.reasoning_content || delta?.content) telemetry.delta()
        if (delta?.reasoning_content) {
          reasoning += delta.reasoning_content
          callbacks.onReasoningDelta(delta.reasoning_content)
        }
        if (delta?.content) {
          text += delta.content
          callbacks.onTextDelta(delta.content)
        }
        if (parsed.usage) rawUsage = parsed.usage
        if (choice?.finish_reason) {
          if (choice.finish_reason !== 'stop') {
            throw new CeteError('Custom model stopped without a complete text response.', 'CETE_RUN_FAILED')
          }
          stopped = true
        }
      }
      if (done) break
    }
    if (!stopped || !text.trim()) {
      const error = new CeteError('Custom model stream ended without a complete response.', 'CETE_RUN_FAILED')
      throw stopped ? error : temporary(error)
    }
  } finally {
    if (!ended) await reader.cancel().catch(() => {})
    reader.releaseLock()
    account(rawUsage)
  }

  const usage = telemetry.result(route.contextWindow)
  return {
    text,
    ...(reasoning.trim() ? { reasoning: reasoning.trim() } : {}),
    modelUsed: `custom/${route.model}`,
    ...(usage ? { usage } : {}),
  }
}

function buildCustomOpenAiImages(store: Pick<CeteStore, 'readAttachmentBytes'>, attachments?: PublicAttachment[]): Array<{ type: 'image_url'; image_url: { url: string } }> {
  if (!attachments || attachments.length === 0) return []
  const parts: Array<{ type: 'image_url'; image_url: { url: string } }> = []
  for (const att of attachments) {
    if (!att.isImage) continue
    try {
      const { buffer } = store.readAttachmentBytes(att.id)
      parts.push({
        type: 'image_url',
        image_url: { url: `data:${att.mime};base64,${buffer.toString('base64')}` },
      })
    } catch {
      // Ignore unreadable image attachment
    }
  }
  return parts
}
