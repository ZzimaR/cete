import { sanitizeQuotes } from '@cete/contracts/quote.ts'
import type { OutboxPayload, SendPayload } from '@cete/contracts/requests.ts'
import { notice } from '@cete/contracts/notice.ts'
import { cetePaths, type FetchRoute } from '@cete/contracts/route.ts'
import { historyTarget } from '@cete/contracts/sessions/catalog.ts'
import type { ReplyOrder } from '@cete/contracts/speaker-plan.ts'
import type { CeteStreamEvent } from '@cete/contracts/types.ts'
import { resolveAttachments } from '../context/attachments.ts'
import type { CeteRuntime } from '../engine.ts'
import { CeteError, errorMessage } from '../errors.ts'
import { toPublicAttachment } from '../store.ts'
import { defineRoute, jsonResponse, readJson } from './http.ts'

const DANGEROUS_MIME_RE = /(?:svg|html|xhtml|xml|javascript|ecmascript)/i

function replyOrder(value: unknown): { replyOrder?: ReplyOrder } {
  return value === 'together' || value === 'in-order' ? { replyOrder: value } : {}
}

export function messagesRoutes(runtime: CeteRuntime): FetchRoute[] {
  const store = runtime.getStore()
  return [
    defineRoute(cetePaths.outbox, { methods: ['GET', 'POST'], sessionQuery: ['GET', 'POST'] }, async req => {
      const params = new URL(req.url).searchParams
      const botId = params.get('botId') || ''
      const target = store.requireBot(botId)
      const queryId = params.get('sessionId') ?? undefined
      let sessionId = store.resolveSessionId(botId, queryId)
      if (req.method === 'POST') {
        const body = await readJson<OutboxPayload>(req, true)
        if (body?.sessionId !== undefined) {
          if (queryId !== undefined && body.sessionId !== queryId) throw new CeteError(notice("Conflicting session ids."), 'CETE_INVALID_ARGS')
          sessionId = store.resolveSessionId(botId, body.sessionId)
        }
        if (!body || typeof body.id !== 'string' || !/^[a-zA-Z0-9_-]{8,100}$/.test(body.id)) {
          throw new CeteError(notice("The message ID is invalid."), 'CETE_INVALID_ARGS')
        }
        if (body.action === 'submit') {
          const text = typeof body.text === 'string' ? body.text.trim() : ''
          const attachments = resolveAttachments(store, body.attachmentIds, undefined, runtime.getConfig().maxAttachmentMb)
          runtime.outbox.submit(target.id, {
            id: body.id, sessionId, text, attachmentIds: attachments.map(a => a.id), fileNames: attachments.map(a => a.fileName),
            explicitSkillIds: Array.isArray(body.explicitSkillIds) ? body.explicitSkillIds.map(String) : undefined,
            ...sanitizeQuotes(body),
            dispatchMode: body.dispatchMode, reviewReworks: body.reviewReworks, ...replyOrder(body.replyOrder),
          }, { interrupt: body.interrupt === true })
        } else {
          runtime.outbox.change(target.id, body.id, body.action, body.text, sessionId)
        }
      }
      return jsonResponse(runtime.outbox.snapshot(target.id, sessionId))
    }),
    defineRoute(cetePaths.send, { methods: ['POST'] }, async req => {
      const body = await readJson<SendPayload>(req, true)
      if (!body?.botId) throw new CeteError(notice("Missing botId."), 'CETE_INVALID_ARGS')

      const quotes = sanitizeQuotes(body)
      const sessionId = store.resolveSessionId(body.botId, body.sessionId, true)
      const wantStream = body.stream !== false
      if (!wantStream) {
        const result = await runtime.ask({
          botIdOrName: body.botId, sessionId,
          dispatchMode: body.dispatchMode, reviewReworks: body.reviewReworks, ...replyOrder(body.replyOrder),
          text: body.text || '',
          attachmentIds: body.attachmentIds,
          explicitSkillIds: body.explicitSkillIds,
          ...quotes,
          timeoutSec: body.timeoutSec,
          maxTurns: body.maxTurns,
          asyncDispatch: body.asyncDispatch,
          resumeFromMessageId: body.resumeFromMessageId,
          signal: req.signal,
        })
        return jsonResponse({
          ok: true,
          runId: result.runId, sessionId,
          userMessage: result.userMessage,
          replies: result.replies,
        })
      }

      // Validate bot existence and target session availability before opening the SSE stream so 404/400/409 returns clean JSON
      const target = store.requireBot(body.botId)
      if (!body.watchId && store.isConversationBusy(historyTarget(target.id, sessionId))) {
        throw new CeteError(
          notice('A run or history operation is already active for "{name}". Wait for it to finish or cancel it first.', { name: target.name }),
          'CETE_RUN_ACTIVE',
        )
      }
      const encoder = new TextEncoder()
      const streamController = new AbortController()
      let unsubscribe: (() => void) | undefined
      const onReqAbort = (): void => {
        unsubscribe?.()
        streamController.abort(new CeteError('Stream aborted by client.', 'CETE_ABORTED'))
      }
      if (req.signal.aborted) {
        onReqAbort()
      } else {
        req.signal.addEventListener('abort', onReqAbort, { once: true })
      }

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          let closed = false
          let sawTerminalEvent = false
          const emit = (ev: CeteStreamEvent): void => {
            if (closed) return
            if (ev.type === 'run-done' || ev.type === 'run-error') sawTerminalEvent = true
            try {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`))
            } catch {
              closed = true
            }
          }
          const close = (): void => {
            req.signal.removeEventListener('abort', onReqAbort)
            if (closed) return
            closed = true
            try { controller.close() } catch {}
          }

          if (body.watchId) {
            if (req.signal.aborted) return close()
            unsubscribe = runtime.outbox.subscribe(target.id, body.watchId, { emit, close }, sessionId)
            return
          }
          void runtime.ask({
            botIdOrName: body.botId!, sessionId,
            dispatchMode: body.dispatchMode, reviewReworks: body.reviewReworks, ...replyOrder(body.replyOrder),
            text: body.text || '',
            attachmentIds: body.attachmentIds,
            explicitSkillIds: body.explicitSkillIds,
            ...quotes,
            timeoutSec: body.timeoutSec,
            maxTurns: body.maxTurns,
            asyncDispatch: body.asyncDispatch,
            resumeFromMessageId: body.resumeFromMessageId,
            signal: streamController.signal,
            onEvent: emit,
          }).catch((err) => {
            // Avoid duplicate run-error if runtime.ask already emitted one
            if (!closed && !sawTerminalEvent) {
              emit({ type: 'run-error', runId: '', error: errorMessage(err) })
            }
          }).finally(() => {
            close()
          })
        },
        cancel() {
          unsubscribe?.()
          req.signal.removeEventListener('abort', onReqAbort)
          streamController.abort(new CeteError('Stream cancelled by client.', 'CETE_ABORTED'))
        },
      })

      return new Response(stream, {
        status: 200,
        headers: {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache, no-store',
          connection: 'keep-alive',
        },
      })
    }),
    defineRoute(cetePaths.cancel, { methods: ['POST'] }, async req => {
      const body = await readJson<{ runId?: string }>(req)
      if (!body?.runId) throw new CeteError(notice("Missing runId."), 'CETE_INVALID_ARGS')
      const cancelled = runtime.cancelRun(body.runId)
      return jsonResponse({ ok: true, cancelled })
    }),
    defineRoute(cetePaths.attachmentUpload, { methods: ['POST'] }, async req => {
      const cfg = runtime.getConfig()
      const maxBytes = cfg.maxAttachmentMb * 1024 * 1024
      const contentType = (req.headers.get('content-type') || '').toLowerCase()

      let fileName = 'attachment.bin'
      let buffer: Buffer

      if (contentType.includes('multipart/form-data')) {
        const form = await req.formData()
        const file = form.get('file')
        if (!file || typeof file === 'string') {
          throw new CeteError(notice("Missing \"file\" field in multipart upload."), 'CETE_ATTACHMENT_ERROR')
        }
        fileName = file.name || 'attachment.bin'
        buffer = Buffer.from(await file.arrayBuffer())
      } else {
        const body = await readJson<{ fileName?: string; base64?: string }>(req)
        if (!body?.base64) throw new CeteError(notice("Missing base64 attachment payload."), 'CETE_ATTACHMENT_ERROR')
        fileName = body.fileName || 'attachment.bin'
        buffer = Buffer.from(body.base64, 'base64')
      }

      const saved = store.saveAttachmentBuffer(fileName, buffer, maxBytes)
      return jsonResponse({ ok: true, attachment: toPublicAttachment(saved) })
    }),
    defineRoute(cetePaths.avatar, { methods: ['GET', 'HEAD'] }, async req => {
      const photo = store.photos.read(new URL(req.url).searchParams.get('id') ?? '')
      if (!photo) return new Response(null, { status: 404 })
      return new Response(req.method === 'HEAD' ? null : new Uint8Array(photo.bytes), {
        headers: {
          'content-type': photo.type, 'content-length': String(photo.bytes.length), 'x-content-type-options': 'nosniff',
          // The id changes with the picture.
          'cache-control': 'private, max-age=31536000, immutable',
        },
      })
    }),
    defineRoute(cetePaths.attachmentFile, { methods: ['GET', 'HEAD'] }, async req => {
      const url = new URL(req.url)
      const id = url.searchParams.get('id') || ''
      const forceDownload = url.searchParams.get('download') === '1'
      if (!id) throw new CeteError(notice("Query parameter \"id\" is required."), 'CETE_ATTACHMENT_ERROR')

      const { record, buffer } = store.readAttachmentBytes(id)
      const isDangerous = DANGEROUS_MIME_RE.test(record.mime)
      const headers = new Headers({
        'content-type': record.mime,
        'content-length': String(buffer.length),
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, max-age=3600',
      })
      if (isDangerous || forceDownload || !record.isImage) {
        headers.set(
          'content-disposition',
          `attachment; filename*=UTF-8''${encodeURIComponent(record.fileName)}`,
        )
      }
      if (isDangerous) {
        headers.set('content-security-policy', "sandbox; default-src 'none'")
      }
      return new Response(req.method === 'HEAD' ? null : new Uint8Array(buffer), {
        status: 200,
        headers,
      })
    }),
  ]
}
