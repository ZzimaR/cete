import type { OutboxPayload, SendPayload } from '@cete/contracts/requests.ts'
import { cetePaths } from '@cete/contracts/route.ts'
import type { CeteStreamEvent, DeliverySnapshot, PublicAttachment } from '@cete/contracts/types.ts'
import { t } from '../i18n/index.ts'
import { fetchJson } from './http.ts'

export const messagesApi = {
  async cancelRun(runId: string): Promise<void> {
    await fetchJson<{ ok: true }>(cetePaths.cancel, {
      method: 'POST',
      body: JSON.stringify({ runId }),
    })
  },

  async uploadFile(file: File): Promise<PublicAttachment> {
    const form = new FormData()
    form.append('file', file, file.name)
    const res = await fetchJson<{ ok: true; attachment: PublicAttachment }>(cetePaths.attachmentUpload, {
      method: 'POST',
      body: form,
    })
    return res.attachment
  },

  outbox(botId: string, body?: OutboxPayload, sessionId?: string) {
    const params = new URLSearchParams({ botId })
    if (sessionId !== undefined) params.set('sessionId', sessionId)
    return fetchJson<DeliverySnapshot>(cetePaths.outbox + '?' + params, body ? {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, sessionId }),
    } : {})
  },

  async sendStream(
    params: Omit<SendPayload, 'stream'>,
    onEvent: (event: CeteStreamEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const res = await fetch(cetePaths.send, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'content-type': 'application/json',
        accept: 'text/event-stream',
      },
      body: JSON.stringify({ ...params, stream: true }),
      signal,
    })

    if (!res.ok) {
      const txt = await res.text().catch(() => '')
      let parsedError = ''
      if (txt) {
        try {
          const parsed = JSON.parse(txt) as { error?: string }
          if (typeof parsed?.error === 'string') parsedError = parsed.error
        } catch {
          // Non-JSON error body; fall through to raw text / HTTP status
        }
      }
      throw new Error((parsedError && t(parsedError)) || txt || `HTTP ${res.status}`)
    }

    if (!res.body) return
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''

    const emitBlock = (block: string) => {
      for (const rawLine of block.split(/\r?\n/)) {
        const line = rawLine.trim()
        if (!line.startsWith('data:')) continue
        const payload = line.slice(5).trim()
        if (!payload) continue
        try {
          onEvent(JSON.parse(payload) as CeteStreamEvent)
        } catch {
          // Ignore malformed SSE line
        }
      }
    }

    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) {
          buffer += decoder.decode()
          if (buffer.trim()) emitBlock(buffer)
          break
        }
        buffer += decoder.decode(value, { stream: true })
        const parts = buffer.split(/\r?\n\r?\n/)
        buffer = parts.pop() ?? ''
        for (const block of parts) emitBlock(block)
      }
    } finally {
      reader.releaseLock()
    }
  },
}
