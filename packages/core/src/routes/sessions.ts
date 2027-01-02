import type {
  CompactPayload,
  ConversationPayload,
  MessageDeletePayload,
  SessionChangePayload,
} from '@cete/contracts/requests.ts'
import type { ProjectPayload } from '@cete/contracts/projects.ts'
import { notice } from '@cete/contracts/notice.ts'
import { cetePaths, type FetchRoute } from '@cete/contracts/route.ts'
import { containsSecretPattern } from '@cete/contracts/secret-patterns.ts'
import { historyTarget } from '@cete/contracts/sessions/catalog.ts'
import { isAgentPermissionPreset } from '@cete/contracts/types.ts'
import type { CeteRuntime } from '../engine.ts'
import { CeteError } from '../errors.ts'
import { outsideData } from '../execution/changes.ts'
import { normalizeAndValidateCwd, toPublicBot } from '../store.ts'
import { restoreDeliveryLinks } from '../tasks/reports.ts'
import { defineRoute, jsonResponse, readJson } from './http.ts'

export function sessionsRoutes(runtime: CeteRuntime): FetchRoute[] {
  const store = runtime.getStore()
  const assertOutsideData = (path: string) => {
    if (path && !outsideData(store, normalizeAndValidateCwd(path) ?? '')) {
      throw new CeteError(notice("Cete's own data folder cannot be used."), 'CETE_INVALID_ARGS')
    }
  }
  return [
    defineRoute(cetePaths.projects, { methods: ['GET', 'POST'] }, async req => {
      const target = new URL(req.url).searchParams.get('targetId') ?? undefined
      if (req.method === 'GET') return jsonResponse({ projects: store.listProjects(target) })
      const body = await readJson<ProjectPayload>(req)
      if (body?.action === 'open' || body?.action === 'move') {
        if (typeof body.cwd !== 'string') throw new CeteError(notice("Invalid directory."), 'CETE_INVALID_ARGS')
        assertOutsideData(body.cwd)
        if (body.action === 'open') store.openProject(body.cwd, body.targetId)
        else store.moveProject(body.id, body.cwd)
      } else if (body?.action === 'hide') {
        store.hideProject(body.id, body.targetId)
      } else if (body?.action === 'notes') {
        if (body.notes === undefined) return jsonResponse(store.projectNotes(body.id, body.targetId))
        if (typeof body.notes !== 'string' || body.notes.length > 2400 ||
            typeof body.expected !== 'string' || containsSecretPattern(body.notes)) {
          throw new CeteError(notice("The project notes are too long or seem to contain a key."), 'CETE_INVALID_ARGS')
        }
        return jsonResponse(store.projectNotes(body.id, body.targetId, { notes: body.notes, expected: body.expected }))
      } else throw new CeteError(notice("Invalid project action."), 'CETE_INVALID_ARGS')
      return jsonResponse({ projects: store.listProjects(body.action === 'open' || body.action === 'hide' ? body.targetId ?? target : target) })
    }),
    defineRoute(cetePaths.sessions, { methods: ['GET', 'POST'] }, async req => {
      if (req.method === 'GET') {
        const url = new URL(req.url)
        if (url.searchParams.get('scope') === 'all') {
          return jsonResponse({ ok: true, sessions: store.listAllSessions() })
        }
        const target = url.searchParams.get('botId')
        if (!target) throw new CeteError(notice("Missing botId."), 'CETE_INVALID_ARGS')
        return jsonResponse({ ok: true, sessions: store.listSessions(target) })
      }
      const body = await readJson<SessionChangePayload>(req, true)
      if (!body?.botId) throw new CeteError(notice("Missing botId."), 'CETE_INVALID_ARGS')
      const { botId, action, sessionId } = body
      if (action === 'create' || action === 'configure') {
        // The store rejects anything that is not a list of paths.
        for (const folders of [body.project ?? { cwd: '', extraCwds: body.extraCwds }, body.workspace]) {
          if (!folders) continue
          const extra = folders.extraCwds
          for (const path of [folders.cwd, ...(Array.isArray(extra) ? extra : [])]) {
            if (path && typeof path === 'string') assertOutsideData(path)
          }
        }
        if (body.permission !== undefined && !isAgentPermissionPreset(body.permission)) {
          throw new CeteError(notice("The selected permission is not available."), 'CETE_INVALID_ARGS')
        }
        if (body.memberPermissions !== undefined) {
          if (!body.memberPermissions || typeof body.memberPermissions !== 'object' || Array.isArray(body.memberPermissions) ||
            Object.entries(body.memberPermissions).some(([id, preset]) => !id || !isAgentPermissionPreset(preset))) {
            throw new CeteError(notice("The selected permission is not available."), 'CETE_INVALID_ARGS')
          }
        }
      }
      if (action === 'create' && sessionId === undefined) {
        return jsonResponse({ ok: true, session: store.createSession(botId, body) })
      }
      if (!sessionId) throw new CeteError(notice("Missing session id."), 'CETE_INVALID_ARGS')
      if (action === 'configure') {
        return jsonResponse({ session: store.configureSession(botId, sessionId, body) })
      }
      if (action === 'branch' && body.messageId) {
        return jsonResponse({ ok: true, session: store.branchSession(botId, sessionId, body.messageId, body) })
      }
      if (action === 'archive') {
        const resolvedSid = store.resolveSessionId(botId, sessionId)
        runtime.outbox.assertIdle(botId, { sessionId: resolvedSid })
        if (runtime.tasks.countActiveTasks(botId, sessionId)) throw new CeteError(notice("Unfinished tasks in session."), 'CETE_RUN_ACTIVE')
        return jsonResponse({ ok: true, session: store.archiveSession(botId, sessionId) })
      }
      if (action === 'effort' && typeof body.reasoningEffort === 'string') {
        return jsonResponse({ ok: true, session: store.setSessionEffort(botId, sessionId, body.reasoningEffort) })
      }
      if (action === 'fast' && typeof body.fast === 'boolean') {
        return jsonResponse({ ok: true, session: store.setSessionFast(botId, sessionId, body.fast) })
      }
      if (action === 'organize') {
        return jsonResponse({ session: store.organizeSession(botId, sessionId, body) })
      }
      if (action === 'plan' && typeof body.planMode === 'boolean') {
        return jsonResponse({ ok: true, session: store.setSessionPlanMode(botId, sessionId, body.planMode) })
      }
      if (action === 'rename') return jsonResponse({ ok: true, session: store.renameSession(botId, sessionId, body.title) })
      if (action === 'restore') return jsonResponse({ ok: true, session: store.restoreSession(botId, sessionId) })
      throw new CeteError(notice("Invalid session action."), 'CETE_INVALID_ARGS')
    }),
    defineRoute(cetePaths.historySearch, { methods: ['GET'], sessionQuery: ['GET'] }, async req => {
      const params = new URL(req.url).searchParams
      const botId = params.get('botId') ?? undefined
      const sessionId = store.resolveSessionId(botId ?? '', params.get('sessionId') ?? undefined)
      return jsonResponse({ ok: true, hits: store.searchHistory(params.get('q') ?? '', botId ? historyTarget(botId, sessionId) : undefined) })
    }),
    defineRoute(cetePaths.messages, { methods: ['GET'], sessionQuery: ['GET'] }, async req => {
      const url = new URL(req.url)
      const botId = url.searchParams.get('botId') || ''
      if (!botId) throw new CeteError(notice("Query parameter \"botId\" is required."), 'CETE_INVALID_ARGS')
      const bot = store.requireBot(botId)
      const sessionId = store.resolveSessionId(botId, url.searchParams.get('sessionId') ?? undefined)
      const ref = historyTarget(bot.id, sessionId)
      const limit = Number(url.searchParams.get('limit') || 60)
      const afterSeq = Number(url.searchParams.get('afterSeq') || 0)
      const beforeSeq = Number(url.searchParams.get('beforeSeq') || 0)
      const page = store.getMessagePage(ref, { limit, afterSeq, beforeSeq, includeUsage: true,
        prefix: url.searchParams.get('prefix') || undefined, cursorId: url.searchParams.get('cursorId') || undefined })
      // Older messages may predate a change of memory policy. Keep the trace
      // but do not offer a feedback action the host would reject.
      const history = runtime.memory.markSharedReplies(bot.id, page.messages)
      restoreDeliveryLinks(runtime.tasks, { conversationId: bot.id, sessionId }, history)
      const messages = runtime.canLearnJudgments() ? history : history.map(message => {
        const trace = message.contextTrace
        if (!trace?.loadedMemories.some(m => m.judgmentRef)) return message
        return { ...message, contextTrace: { ...trace,
          loadedMemories: trace.loadedMemories.map(m => ({ ...m, judgmentRef: undefined })),
        } }
      })
      return jsonResponse({ ok: true, bot: toPublicBot(bot), ...page, sessionId, messages, compaction: store.getCompaction(ref) })
    }),
    defineRoute(cetePaths.compact, { methods: ['POST'] }, async req => {
      const body = await readJson<CompactPayload>(req, true)
      if (!body?.botId) throw new CeteError(notice("Missing botId."), 'CETE_INVALID_ARGS')
      const target = store.requireBot(body.botId)
      const sessionId = store.resolveSessionId(body.botId, body.sessionId, true)
      const activeRunId = runtime.getActiveRunIdForTarget(target.id, sessionId, true)
      if (activeRunId) {
        throw new CeteError(notice('Cannot summarize while a run is active for "{name}" ({id}).', { name: target.name, id: activeRunId }), 'CETE_RUN_ACTIVE')
      }
      const release = store.claimSession(historyTarget(target.id, sessionId))
      try {
        const res = await runtime.compactHistory(target.id, { sessionId, keepRecent: body.keepRecent, signal: req.signal })
        return jsonResponse({ ok: true, ...res })
      } finally {
        release()
      }
    }),
    defineRoute(cetePaths.messagesClear, { methods: ['POST'] }, async req => {
      const body = await readJson<ConversationPayload>(req, true)
      if (!body?.botId) throw new CeteError(notice("Missing botId."), 'CETE_INVALID_ARGS')
      const target = store.requireBot(body.botId)
      const sessionId = store.resolveSessionId(body.botId, body.sessionId, true)
      runtime.outbox.assertIdle(target.id, { sessionId })
      const result = store.clearMessages(historyTarget(target.id, sessionId))
      if (target.kind === 'bot') runtime.memory.coda.prune(target.id, sessionId ?? '', [])
      return jsonResponse({ ok: true, ...result })
    }),
    defineRoute(cetePaths.messagesDelete, { methods: ['POST'] }, async req => {
      const body = await readJson<MessageDeletePayload>(req, true)
      if (!body?.botId || !body?.messageId) {
        throw new CeteError(notice("Missing botId or messageId."), 'CETE_INVALID_ARGS')
      }
      const target = store.requireBot(body.botId)
      const activeRunId = runtime.getActiveRunIdForTarget(target.id)
      if (activeRunId) {
        throw new CeteError(
          notice('Cannot delete messages while a run is active for "{name}" ({id}).', { name: target.name, id: activeRunId }),
          'CETE_RUN_ACTIVE',
        )
      }
      const sessionId = store.resolveSessionId(body.botId, body.sessionId, true)
      runtime.outbox.assertIdle(target.id, { sessionId })
      const ref = historyTarget(target.id, sessionId)
      const result = store.deleteMessage(ref, body.messageId, { truncateAfter: body.truncateAfter === true })
      if (result.deletedCount && target.kind === 'bot') {
        runtime.memory.coda.prune(target.id, sessionId ?? '', store.readAllMessages(ref))
      }
      return jsonResponse({ ok: true, ...result })
    }),
  ]
}
