import type {
  MemoryActionPayload,
  MemoryConfirmPayload,
  MemoryConsolidationPayload,
  MemoryFeedbackPayload,
  MemoryPublishPayload,
  MemorySavePayload,
} from '@cete/contracts/requests.ts'
import { notice } from '@cete/contracts/notice.ts'
import { cetePaths, type FetchRoute } from '@cete/contracts/route.ts'
import type { MemoryRecord, MemoryScope, MemoryStatus, MemoryType } from '@cete/contracts/types.ts'
import type { CeteRuntime } from '../engine.ts'
import { CeteError } from '../errors.ts'
import { codaEnabled } from '../memory/coda/request.ts'
import { correctedQuotes } from '../memory/coda/reader.ts'
import type { CeteStore } from '../store.ts'
import { defineRoute, jsonResponse, readJson } from './http.ts'

export function memoryRoutes(runtime: CeteRuntime): FetchRoute[] {
  const store = runtime.getStore()
  return [
    defineRoute(cetePaths.memoryFeedback, { methods: ['POST'] }, async req => {
      const body = await readJson<MemoryFeedbackPayload>(req, true)
      if (body?.action === 'reset' && typeof body.id === 'string' && Number.isSafeInteger(body.version)) {
        runtime.memory.feedback.reset(body.id, body.version)
      } else if ((body?.action === 'misused' || body?.action === 'withdraw') && typeof body.id === 'string' &&
          typeof body.conversationId === 'string' && typeof body.messageId === 'string') {
        runtime.reportMemoryMisuse(body.conversationId, body.messageId, body.id, body.action === 'withdraw', store.resolveSessionId(body.conversationId, body.sessionId))
      } else throw new CeteError(notice("Invalid feedback."), 'CETE_INVALID_ARGS')
      return jsonResponse({ ok: true })
    }),
    defineRoute(cetePaths.memories, { methods: ['GET'] }, async req => {
      const url = new URL(req.url, 'http://localhost')
      const scope = url.searchParams.get('scope') as MemoryScope | null
      const scopeId = url.searchParams.get('scopeId') || undefined
      const status = (url.searchParams.get('status') || 'active') as MemoryStatus | 'all'
      const type = url.searchParams.get('type') as MemoryType | null
      const sourceConversationId = url.searchParams.get('sourceConversationId') || undefined
      const sourceSessionId = url.searchParams.get('sourceSessionId') ?? undefined
      if (sourceSessionId !== undefined) store.resolveSessionId(sourceConversationId ?? '', sourceSessionId)
      const query = url.searchParams.get('query') || undefined
      const limitRaw = Number(url.searchParams.get('limit') || 200)
      const availability = url.searchParams.get('availability')
      const memories = runtime.memory.list({
        ...(availability === 'current' || availability === 'expired' ? { availability } : {}),
        lessonsOnly: url.searchParams.get('lessonsOnly') === '1',
        ...(scope ? { scope } : {}),
        ...(scopeId ? { scopeId } : {}),
        status,
        ...(type ? { type } : {}),
        ...(sourceConversationId ? { sourceConversationId } : {}),
        ...(sourceSessionId ? { sourceSessionId } : {}),
        ...(query ? { query } : {}),
        limit: Number.isFinite(limitRaw) ? limitRaw : 200,
      })
      runtime.memory.feedback.annotate(memories)
      runtime.memory.annotatePublications(memories)
      const held = runtime.memory.pendingChangeIds(memories)
      // Reuse the post-turn suggestions poll. Never send a second copy
      // of the saved text just to acknowledge an automatic write.
      const savedSources = sourceConversationId && status === 'pending' && !query
        ? runtime.memory.list({ status: 'active', sourceConversationId, sourceSessionId, availability: 'current', limit: 8 })
          .flatMap(m => m.sourceMessageId && m.sourceSessionId === sourceSessionId && !m.lessonKind ? [m.sourceMessageId] : [])
        : undefined
      const cfg = runtime.getConfig()
      const indexedSource = savedSources && sourceConversationId && codaEnabled() &&
        cfg.memoryWritePolicy === 'local' && store.getBot(sourceConversationId)?.kind === 'bot' &&
        store.getSession(sourceConversationId, sourceSessionId).contextMode !== 'clean'
        ? runtime.memory.coda.latest(sourceConversationId, sourceSessionId ?? '', store.projectFor(sourceConversationId, sourceSessionId)?.id)
        : undefined
      const corrected = correctedQuotes(runtime.memory, memories)
      const sessionScoped = codaEnabled()
      return jsonResponse({
        ok: true,
        savedSources, indexedSource, sessionScoped,
        memories: memories.map(m => {
          const sourceSession = messageSource(store, m)
          return { ...m,
            ...(held.has(m.id) && { recallPaused: true }),
            ...(corrected.has(m.id) && { correctedBy: corrected.get(m.id) }),
            ...(sourceSession && { sourceSession }),
            // Older manual notes can identify a DM without identifying a message or session.
            ...(sessionScoped && (m.sourceSessionId || m.sourceMessageId) && m.scope === 'bot' && m.dmOnly && m.sourceConversationId === m.scopeId && !m.lessonKind && { sessionOnly: true }),
          }
        }),
        consolidations: runtime.memory.consolidations.visible(memories),
        findings: runtime.memory.organization.visible(memories),
        counts: runtime.memory.counts(),
        ...(sourceConversationId ? { extracting: runtime.isExtractingMemories(sourceConversationId) } : {}),
      })
    }),
    defineRoute(cetePaths.memoriesConsolidate, { methods: ['POST'] }, async req => {
      const body = await readJson<MemoryConsolidationPayload>(req)
      if (body?.action === 'dismiss' && typeof body.id === 'string') {
        runtime.memory.organization.dismiss(body.id)
        return jsonResponse({ ok: true })
      }
      if (body?.action === 'draft') return jsonResponse({ ok: true, summary: await runtime.draftConsolidation(body.sources) })
      if (body?.action === 'save') return jsonResponse({ ok: true, group: runtime.memory.consolidations.save(body.sources, body.summary) })
      if (body?.action !== 'release' || typeof body.id !== 'string') throw new CeteError(notice("Invalid action."), 'CETE_INVALID_ARGS')
      runtime.memory.consolidations.release(body.id)
      return jsonResponse({ ok: true })
    }),
    defineRoute(cetePaths.memoriesHistory, { methods: ['GET'] }, async req => {
      const id = new URL(req.url, 'http://localhost').searchParams.get('id') ?? ''
      return jsonResponse({ ok: true, history: runtime.memory.history(id) })
    }),
    defineRoute(cetePaths.memoriesPublish, { methods: ['POST'] }, async req => {
      const body = await readJson<MemoryPublishPayload>(req)
      const room = typeof body?.roomId === 'string' && store.getBot(body.roomId)
      if (!room || room.kind !== 'room') throw new CeteError(notice("The destination group chat no longer exists."), 'CETE_NOT_FOUND')
      const memory = runtime.memory.publish({ id: body.id, updatedAtMs: body.updatedAtMs }, room.id, body.content, body.pinned === true)
      return jsonResponse({ ok: true, memory })
    }),
    defineRoute(cetePaths.memoriesSave, { methods: ['POST'] }, async req => {
      const body = await readJson<MemorySavePayload>(req)
      if (body?.projectId) store.requireProject(body.projectId)
      const memory = body?.id
        ? runtime.memory.update(body.id, body)
        : runtime.memory.create(body)
      return jsonResponse({ ok: true, memory, counts: runtime.memory.counts() })
    }),
    defineRoute(cetePaths.memoriesDelete, { methods: ['POST'] }, async req => {
      const body = await readJson<MemoryActionPayload>(req)
      if (!body?.id) throw new CeteError(notice("Missing memory id."), 'CETE_INVALID_ARGS')
      if (body.action === 'restore') {
        const memory = runtime.memory.restore(body.id)
        return jsonResponse({ ok: true, memory, counts: runtime.memory.counts() })
      }
      if (body.action === 'remove') {
        const removed = runtime.memory.remove(body.id)
        return jsonResponse({ ok: true, removed, counts: runtime.memory.counts() })
      }
      const memory = runtime.memory.archive(body.id)
      return jsonResponse({ ok: true, memory, counts: runtime.memory.counts() })
    }),
    defineRoute(cetePaths.memoriesConfirm, { methods: ['POST'] }, async req => {
      const body = await readJson<MemoryConfirmPayload>(req)
      if (!body?.id) throw new CeteError(notice("Missing memory id."), 'CETE_INVALID_ARGS')
      if (body.action !== 'approve' && body.action !== 'dismiss' && body.action !== 'replace') {
        throw new CeteError(notice("action must be \"approve\", \"replace\" or \"dismiss\"."), 'CETE_INVALID_ARGS')
      }
      if (body.projectId) store.requireProject(body.projectId)
      // A restored backup names projects this computer does not have. Never widen such a memory without asking.
      const project = body.action === 'approve' && body.projectId === undefined ? runtime.memory.get(body.id)?.projectId : undefined
      if (project && !store.listProjects().some(item => item.id === project)) {
        throw new CeteError(notice("Its project is not on this computer. Edit it and choose the projects first."), 'CETE_INVALID_ARGS')
      }
      const result = runtime.memory.confirmPending(body.id, body)
      return jsonResponse({ ok: true, ...result, counts: runtime.memory.counts() })
    }),
  ]
}

/** The conversation a memory was saved from. Shared copies never point back to their private source. */
function messageSource(store: CeteStore, memory: MemoryRecord): MemoryRecord['sourceSession'] {
  if (!memory.sourceMessageId || !memory.sourceConversationId || memory.published || memory.lessonKind) return
  try {
    const { title, legacy } = store.getSession(memory.sourceConversationId, memory.sourceSessionId)
    return { title, legacy }
  } catch {
    // The conversation was deleted after the memory was saved.
    return
  }
}
