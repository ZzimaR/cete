import type { InboxPayload, TaskActionPayload } from '@cete/contracts/requests.ts'
import { notice } from '@cete/contracts/notice.ts'
import { cetePaths, type FetchRoute } from '@cete/contracts/route.ts'
import { historyTarget } from '@cete/contracts/sessions/catalog.ts'
import type { StudioInput } from '@cete/contracts/studios.ts'
import type { CollabTaskStatus } from '@cete/contracts/types.ts'
import { resolveWorkingDirectory } from '../context/workspace.ts'
import type { CeteRuntime } from '../engine.ts'
import { CeteError } from '../errors.ts'
import { startStudio, studioArchive } from '../studios/service.ts'
import { studios } from '../studios/templates.ts'
import { previewDelivery } from '../tasks/file-preview.ts'
import { readReport } from '../tasks/reports.ts'
import { defineRoute, jsonResponse, readJson } from './http.ts'

export function tasksRoutes(runtime: CeteRuntime): FetchRoute[] {
  const store = runtime.getStore()
  return [
    defineRoute(cetePaths.taskText, { methods: ['GET'] }, async req => {
      const params = new URL(req.url).searchParams
      const field = params.get('field')
      if (field !== 'body' && field !== 'objective' && field !== 'result') {
        throw new CeteError(notice("Invalid content field."), 'CETE_INVALID_ARGS')
      }
      const scope = field === 'body' ? 'user' : params.get('conversationId') ?? ''
      const download = params.get('download') === '1'
      const page = runtime.tasks.readText(params.get('id') ?? '', scope, field, Number(params.get('offset') ?? 0), download)
      if (!download) return jsonResponse(page)
      return new Response(page.text, { headers: {
        'content-type': 'text/plain; charset=utf-8',
        'content-disposition': `attachment; filename="cete-${field}.txt"`,
        'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
      } })
    }),
    defineRoute(cetePaths.tasks, { methods: ['GET', 'POST'], sessionQuery: ['GET'] }, async req => {
      if (req.method === 'GET') {
        const params = new URL(req.url).searchParams
        const sessionId = store.resolveSessionId(params.get('conversationId') ?? '', params.get('sessionId') ?? undefined)
        const report = params.get('report')
        if (report !== null) {
          const scope = { conversationId: params.get('conversationId') ?? '', sessionId }
          const response = jsonResponse(readReport(runtime.tasks, store, scope, report))
          response.headers.set('Cache-Control', 'no-store')
          return response
        }
        const reviewId = params.get('reviewTask')
        if (params.get('results') === '1') {
          const room = store.getBot(params.get('conversationId') ?? '')
          if (!room || room.kind !== 'room' || room.id !== params.get('conversationId')) {
            throw new CeteError(notice("The group chat was not found."), 'CETE_NOT_FOUND')
          }
          const tasks = runtime.tasks.listTasks({ conversationId: room.id, sessionId, results: true, preview: true,
            beforeResult: params.get('before') ?? undefined, limit: 31 })
          return jsonResponse({ tasks: runtime.attachLiveProgress(tasks.slice(0, 30)), more: tasks.length > 30 })
        }
        if (reviewId !== null) {
          const task = runtime.tasks.getTask(reviewId, true)
          if (!task?.acceptance?.reviewer || task.sessionId !== sessionId || task.status !== 'completed' ||
            task.conversationId !== params.get('conversationId')) {
            throw new CeteError(notice("The review record was not found."), 'CETE_NOT_FOUND')
          }
          const file = params.get('file')
          if (file !== null) {
            const room = store.getBot(task.conversationId)
            const owner = store.getBot(task.ownerId)
            if (!room || room.kind !== 'room' || !owner) throw new CeteError(notice("The workspace was not found."), 'CETE_NOT_FOUND')
            const { cwd } = resolveWorkingDirectory(store, owner, room, store.getSession(room.id, sessionId))
            const text = await previewDelivery(cwd, task.acceptance, file)
            const response = jsonResponse({ text: text ?? null })
            response.headers.set('Cache-Control', 'no-store')
            return response
          }
          const requestId = task.acceptance.requestMessageId
          const source = requestId && store.getBot(task.conversationId)?.kind === 'room'
            ? store.getMessagesAround(historyTarget(task.conversationId, task.sessionId), requestId, 0)?.[0] : undefined
          const requestText = source?.role === 'user' && !source.dmFromBotId ? source.text : undefined
          const response = jsonResponse({ ok: true, task: runtime.attachLiveProgress([task])[0], requestText })
          response.headers.set('Cache-Control', 'no-store')
          return response
        }
        const version = params.get('acceptedVersion')
        if (version !== null) {
          const task = runtime.tasks.getTask(version, true)
          if (!task || task.sessionId !== sessionId || task.conversationId !== params.get('conversationId') || task.status !== 'completed') {
            throw new CeteError(notice("The accepted version was not found."), 'CETE_NOT_FOUND')
          }
          const artifacts = runtime.tasks.runs.artifacts(task.id)
          if (!artifacts) throw new CeteError(notice("The accepted version was not found."), 'CETE_NOT_FOUND')
          return jsonResponse({ ok: true, taskId: task.id, manifest: task.acceptance?.manifest, artifacts })
        }
        const rawStatus = params.get('status') ?? undefined
        const status = (rawStatus === 'active' || rawStatus === 'all' || rawStatus === 'pending' || rawStatus === 'running' || rawStatus === 'paused' || rawStatus === 'waiting' || rawStatus === 'completed' || rawStatus === 'failed' || rawStatus === 'cancelled')
          ? rawStatus as CollabTaskStatus | 'active' | 'all'
          : undefined
        const limit = params.get('limit') ? Number(params.get('limit')) : undefined
        const tasks = runtime.attachLiveProgress(runtime.tasks.listTasks({
          preview: params.get('preview') === '1',
          reviewsOnly: params.get('reviewsOnly') === '1',
          taskId: params.get('taskId') ?? undefined,
          chainId: params.get('chainId') ?? undefined,
          status,
          ownerId: params.get('ownerId') ?? undefined,
          conversationId: params.get('conversationId') ?? undefined, sessionId,
          parentTaskId: params.get('parentTaskId') ?? undefined,
          ...(Number.isFinite(limit) ? { limit } : {}),
        }))
        return jsonResponse({ ok: true, tasks, activeCount: runtime.tasks.countActiveTasks(params.get('conversationId') ?? undefined, sessionId) })
      }
      const body = await readJson<TaskActionPayload>(req, true)
      if (body.sessionId !== undefined && body.action !== 'create') {
        const task = body.taskId && runtime.tasks.getTask(body.taskId, true)
        if (!task || task.sessionId !== store.resolveSessionId(task.conversationId, body.sessionId)) {
          throw new CeteError(notice("Task not found in session."), 'CETE_NOT_FOUND')
        }
      }
      if (body.action === 'create') {
        const task = runtime.dispatchAsyncTask({
          firstLineChoices: body.firstLineChoices,
          inspectOnly: body.inspectOnly,
          dependsOnTaskIds: body.dependsOnTaskIds,
          reviewerId: body.reviewerId,
          reviewReworks: body.reviewReworks,
          ownerIdOrName: String(body.ownerIdOrName ?? ''),
          objective: String(body.objective ?? ''),
          conversationId: body.conversationId, sessionId: body.sessionId,
          notifyBotId: body.notifyBotId,
          notifyBotName: body.notifyBotName,
          postResultToConversation: body.postResultToConversation,
        })
        return jsonResponse({ ok: true, task })
      }
      if (body.action === 'answer' && typeof body.taskId === 'string' && typeof body.conversationId === 'string' && typeof body.questionId === 'string') {
        const saved = runtime.answerTask(body.taskId, body.conversationId, body.questionId, body.message, body.quiet === true)
        return jsonResponse({ ok: true, saved })
      }
      if (body.action === 'steer-dm' && body.taskId) {
        return jsonResponse({ ok: true, ...runtime.steerConsultation(body.taskId, String(body.message ?? '')) })
      }
      if (body.action === 'steer' && body.taskId) {
        const steered = runtime.steerAsyncTask(body.taskId, String(body.message ?? ''))
        return jsonResponse({ ok: true, ...steered })
      }
      if (body.action === 'retry-review' && body.taskId) {
        if (!Number.isSafeInteger(body.reviewAtMs) || !(body.reviewAtMs! > 0)) {
          throw new CeteError(notice("The task has changed. Refresh and try again."), 'CETE_INVALID_ARGS')
        }
        return jsonResponse({ ok: true, task: runtime.setTaskPaused(body.taskId, false, body.reviewAtMs) })
      }
      if ((body.action === 'pause' || body.action === 'resume') && body.taskId) {
        return jsonResponse({ ok: true, task: runtime.setTaskPaused(body.taskId, body.action === 'pause') })
      }
      if (body.action === 'cancel' && body.taskId) {
        const task = runtime.cancelAsyncTask(body.taskId)
        return jsonResponse({ ok: true, task })
      }
      if (body.action === 'delete' && body.taskId) {
        const deleted = runtime.tasks.deleteTask(body.taskId)
        return jsonResponse({ ok: true, deleted })
      }
      throw new CeteError(notice("Invalid task action."), 'CETE_INVALID_ARGS')
    }),
    defineRoute(cetePaths.inbox, { methods: ['GET', 'POST'] }, async req => {
      if (req.method === 'GET') {
        const params = new URL(req.url).searchParams
        const unreadOnly = params.get('unreadOnly') === '1' || params.get('unreadOnly') === 'true'
        const limit = params.get('limit') ? Number(params.get('limit')) : undefined
        const items = runtime.tasks.inbox.list({
          preview: params.get('preview') === '1',
          recipientId: params.get('recipientId') ?? 'user',
          unreadOnly,
          ...(Number.isFinite(limit) ? { limit } : {}),
        })
        return jsonResponse({ ok: true, items, unreadCount: runtime.tasks.inbox.unreadCount('user') })
      }
      const body = await readJson<InboxPayload>(req)
      if (body.action === 'read' && body.id) {
        runtime.tasks.inbox.markRead(body.id)
        return jsonResponse({ ok: true, unreadCount: runtime.tasks.inbox.unreadCount('user') })
      }
      if (body.action === 'read_all') {
        runtime.tasks.inbox.markAllRead('user')
        return jsonResponse({ ok: true, unreadCount: 0 })
      }
      if (body.action === 'delete' && body.id) {
        runtime.tasks.inbox.remove(body.id)
        return jsonResponse({ ok: true, unreadCount: runtime.tasks.inbox.unreadCount('user') })
      }
      throw new CeteError(notice("Invalid inbox action."), 'CETE_INVALID_ARGS')
    }),
    defineRoute(cetePaths.studios, { methods: ['GET', 'POST'], sessionQuery: ['GET'] }, async req => {
      if (req.method === 'GET') {
        const p = new URL(req.url).searchParams
        if (!p.has('id')) return jsonResponse({ studios })
        const delivery = runtime.studioRuns.delivery({ id: p.get('id')!, conversationId: p.get('conversationId') ?? '',
          sessionId: p.get('sessionId') ?? undefined })
        return new Response(new Uint8Array(studioArchive(delivery)), { headers: {
          'Content-Type': 'application/zip', 'Cache-Control': 'no-store',
          'Content-Disposition': 'attachment; filename="' + delivery.g.id + '.zip"',
        } })
      }
      const body = await readJson<(StudioInput & { action: 'start' }) |
        { action: 'search'; provider: 'deepseek' | 'crossref'; query: string }>(req, true)
      if (body?.action === 'search') return jsonResponse({ sources: await runtime.searchStudio(body.provider, body.query, req.signal) })
      if (body?.action !== 'start') throw new CeteError(notice("Unknown studio action."), 'CETE_INVALID_ARGS')
      return jsonResponse({ run: await startStudio(runtime, body, req.signal) })
    }),
    defineRoute(cetePaths.studioRuns, { methods: ['GET', 'POST'], sessionQuery: ['GET'] }, async req => {
      if (req.method === 'GET') {
        const params = new URL(req.url).searchParams
        const scope = { conversationId: params.get('conversationId') ?? '', sessionId: params.get('sessionId') ?? undefined }
        const id = params.get('id')
        return jsonResponse(id === null ? { runs: runtime.studioRuns.list(scope) } : { run: runtime.studioRuns.get({ ...scope, id }) })
      }
      const body = await readJson<Parameters<typeof runtime.studioRuns.control>[0]>(req, true)
      if (!body?.action) throw new CeteError(notice("Specify a studio action."), 'CETE_INVALID_ARGS')
      return jsonResponse({ run: runtime.studioRuns.control(body) })
    }),
  ]
}
