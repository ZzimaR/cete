import { inspectChange, outsideData } from './execution/changes.ts'
import { join } from 'node:path'
import { containsSecretPattern } from '../shared/secret-patterns.ts'
import { historyTarget, type SessionAccess, type SessionContextMode } from '../shared/sessions/catalog.ts'
import { readFile } from 'node:fs/promises'
import type { MemorySource } from '../shared/consolidation.ts'
import { previewDelivery, previewWorkspaceFile } from './tasks/delivery-audit.ts'
import { resolveWorkingDirectory } from './context/workspace.ts'
import { resolveAttachments } from './context/attachments.ts'
import type { Context } from '@deepseek-ai/cordis'
import type { ConnectionFetchRoute, HostConnectionHandle } from '@deepseek-ai/dsh-client-connection'
import type { ApprovalDecision, DispatchMode, CeteStreamEvent, CollabTaskStatus, MemoryRecord, MemoryScope, MemoryStatus, MemoryType, MessageQuote, RoomMode, ScheduledTask, TeamDraft } from '../shared/types.ts'
import { sanitizeQuotes } from '../shared/quote.ts'
import type { ReplyOrder } from '../shared/speaker-plan.ts'
import type { CeteRuntime } from './engine.ts'
import { CeteError, errorMessage } from './errors.ts'
import { correctedQuotes } from './memory/atlas-reader.ts'
import type { ConfirmPendingInput, CreateMemoryInput, UpdateMemoryInput } from './memory/service.ts'
import { exportSkillToMarkdown, parseSkillMarkdown } from './skills/importer.ts'
import { normalizeAndValidateCwd, type CeteStore, type SaveBotInput, type SaveSkillInput, toPublicAttachment, toPublicBot } from './store.ts'
import { testCustomModelEndpoint } from './custom-model.ts'

const DANGEROUS_MIME_RE = /(?:svg|html|xhtml|xml|javascript|ecmascript)/i

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

function errorToStatus(err: unknown): number {
  if (err instanceof CeteError) {
    switch (err.code) {
      case 'CETE_NOT_FOUND': return 404
      case 'CETE_INVALID_ARGS':
      case 'CETE_ATTACHMENT_ERROR': return 400
      case 'CETE_MESSAGE_CONFLICT':
      case 'CETE_RUN_ACTIVE': return 409
      case 'CETE_MODEL_UNAVAILABLE':
      case 'CETE_AGENT_UNAVAILABLE': return 503
      case 'CETE_ABORTED': return 499
      default: return 500
    }
  }
  return 500
}

async function readJson<T>(req: Request, scoped = false): Promise<T & { sessionId?: string }> {
  let body: T & { sessionId?: string }
  try {
    body = await req.json()
  } catch {
    throw new CeteError('Invalid JSON request body.', 'CETE_INVALID_ARGS')
  }
  if (!scoped && body && typeof body === 'object' && Object.hasOwn(body, 'sessionId')) {
    throw new CeteError('This endpoint does not support a session selector.', 'CETE_INVALID_ARGS')
  }
  return body
}

function replyOrder(value: unknown): { replyOrder?: ReplyOrder } {
  return value === 'together' || value === 'in-order' ? { replyOrder: value } : {}
}

function createRoutes(runtime: CeteRuntime): ConnectionFetchRoute[] {
  const store = runtime.getStore()

  const wrap = (fn: (req: Request) => Promise<Response>): ((req: Request) => Promise<Response>) => {
    return async (req: Request) => {
      try {
        const url = new URL(req.url)
        const scopedQuery = url.pathname.endsWith('/outbox') || url.pathname.endsWith('/changes') || (req.method === 'GET' &&
          ['/messages', '/history-search', '/tasks', '/workspace-files', '/workspace-preview'].some(key => url.pathname.endsWith(key)))
        if (url.searchParams.has('sessionId') && (!scopedQuery || url.searchParams.getAll('sessionId').length !== 1)) {
          throw new CeteError('This endpoint does not support a session selector.', 'CETE_INVALID_ARGS')
        }
        return await fn(req)
      } catch (err) {
        return jsonResponse(
          {
            ok: false,
            error: errorMessage(err),
            code: err instanceof CeteError ? err.code : 'CETE_RUN_FAILED',
          },
          errorToStatus(err),
        )
      }
    }
  }

  return [
    {
      path: '/api/cete/projects',
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: wrap(async req => {
        if (req.method === 'GET') return jsonResponse({ paths: store.recentProjects() })
        const body = await readJson<{ cwd: string; remove?: boolean }>(req)
        if (typeof body?.cwd !== 'string') throw new CeteError('Invalid directory.', 'CETE_INVALID_ARGS')
        return jsonResponse({ paths: store.recentProjects(body) })
      }),
    },
    {
      path: '/api/cete/sessions',
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: wrap(async req => {
        if (req.method === 'GET') {
          const url = new URL(req.url)
          if (url.searchParams.get('scope') === 'all') {
            return jsonResponse({ ok: true, sessions: store.listAllSessions() })
          }
          const target = url.searchParams.get('botId')
          if (!target) throw new CeteError('Missing botId.', 'CETE_INVALID_ARGS')
          return jsonResponse({ ok: true, sessions: store.listSessions(target) })
        }
        const body = await readJson<{
          botId: string; action: string; title: string; notes?: string; expected?: string; messageId?: string; clientRequestId?: string; contextMode?: SessionContextMode; reasoningEffort?: string
        } & SessionAccess>(req, true)
        if (!body?.botId) throw new CeteError('Missing botId.', 'CETE_INVALID_ARGS')
        const { botId, action, sessionId } = body
        if (action === 'create' || action === 'configure') {
          if (body.project && [body.project.cwd, ...(Array.isArray(body.project.extraCwds) ? body.project.extraCwds : [])].some(path =>
            path && typeof path === 'string' && !outsideData(store, normalizeAndValidateCwd(path) ?? '', runtime.desktop))) {
            throw new CeteError('禁止访问 Cete 个人数据目录。', 'CETE_INVALID_ARGS')
          }
          if (body.permission !== undefined && !runtime.getPermissionPresets().includes(body.permission)) {
            throw new CeteError('所选权限不可用。', 'CETE_INVALID_ARGS')
          }
        }
        if (action === 'create' && sessionId === undefined) {
          return jsonResponse({ ok: true, session: store.createSession(botId, body) })
        }
        if (!sessionId) throw new CeteError('Missing session id.', 'CETE_INVALID_ARGS')
        if (action === 'configure') {
          const resolvedSid = store.resolveSessionId(botId, sessionId)
          runtime.outbox.assertIdle(botId, { sessionId: resolvedSid })
          if (runtime.tasks.countActiveTasks(botId, store.resolveSessionId(botId, sessionId))) {
            throw new CeteError('有未完成的任务，请稍后调整权限。', 'CETE_RUN_ACTIVE')
          }
          return jsonResponse({ session: store.configureSession(botId, sessionId, body) })
        }
        if (action === 'notes') {
          if (body.notes !== undefined && (typeof body.notes !== 'string' || body.notes.length > 2400 ||
            typeof body.expected !== 'string' || containsSecretPattern(body.notes))) {
            throw new CeteError('项目约定过长或含有疑似密钥。', 'CETE_INVALID_ARGS')
          }
          return jsonResponse({ notes: store.projectNotes(botId, sessionId,
            body.notes === undefined ? undefined : { notes: body.notes, expected: body.expected! }) })
        }
        if (action === 'branch' && body.messageId) {
          return jsonResponse({ ok: true, session: store.branchSession(botId, sessionId, body.messageId, body) })
        }
        if (action === 'archive') {
          const resolvedSid = store.resolveSessionId(botId, sessionId)
          runtime.outbox.assertIdle(botId, { sessionId: resolvedSid })
          if (runtime.tasks.countActiveTasks(botId, sessionId)) throw new CeteError('Unfinished tasks in session.', 'CETE_RUN_ACTIVE')
          return jsonResponse({ ok: true, session: store.archiveSession(botId, sessionId) })
        }
        if (action === 'effort' && typeof body.reasoningEffort === 'string') {
          return jsonResponse({ ok: true, session: store.setSessionEffort(botId, sessionId, body.reasoningEffort) })
        }
        if (action === 'rename') return jsonResponse({ ok: true, session: store.renameSession(botId, sessionId, body.title) })
        if (action === 'restore') return jsonResponse({ ok: true, session: store.restoreSession(botId, sessionId) })
        throw new CeteError('Invalid session action.', 'CETE_INVALID_ARGS')
      }),
    },
    {
      path: '/api/cete/usage',
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: wrap(async req => {
        if (req.method === 'POST') runtime.usage.change(await readJson(req))
        return jsonResponse(runtime.usage.report(new URL(req.url).searchParams.get('range')))
      }),
    },
    {
      path: '/api/cete/workbench-preview',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: wrap(async req => {
        const params = new URL(req.url).searchParams
        const folder = params.get('lang') === 'en' ? 'en/' : ''
        const asset = new URL(`../docs/screenshots/${folder}butler-home.png`, import.meta.url)
        return new Response(new Uint8Array(await readFile(asset)), {
          headers: { 'content-type': 'image/png', 'cache-control': 'private, max-age=3600' },
        })
      }),
    },
    {
      path: '/api/cete/diagram',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: wrap(async () => new Response(new Uint8Array(await readFile(new URL('./diagram.js', import.meta.url))), {
        headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' },
      })),
    },
    {
      path: '/api/cete/status',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: wrap(async () => {
        const status = await runtime.getStatus()
        return jsonResponse(status)
      }),
    },
    {
      path: '/api/cete/attention',
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: wrap(async req => {
        if (req.method === 'POST') {
          const body = await readJson<{ id?: string; decision?: string }>(req)
          if (typeof body?.id !== 'string' || !['allow', 'allow-session', 'deny'].includes(String(body.decision))) {
            throw new CeteError('Invalid approval decision.', 'CETE_INVALID_ARGS')
          }
          if (!runtime.approvals.decide(body.id, body.decision as ApprovalDecision)) {
            throw new CeteError('这次请求已处理或已取消。', 'CETE_NOT_FOUND')
          }
        }
        return jsonResponse(runtime.attention())
      }),
    },
    {
      path: '/api/cete/starters',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async req => {
        const body = await readJson<{ id: string }>(req)
        const bot = store.openStarter(body?.id)
        const names = new Map(store.listBots().map(member => [member.id, member.name]))
        return jsonResponse({ id: bot.id, members: bot.memberIds.map(id => ({ id, name: names.get(id) })) })
      }),
    },
    {
      path: '/api/cete/bots',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: wrap(async () => {
        return jsonResponse({ ok: true, bots: store.listPublicBots() })
      }),
    },
    {
      path: '/api/cete/history-search',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: wrap(async req => {
        const params = new URL(req.url).searchParams
        const botId = params.get('botId') ?? undefined
        const sessionId = store.resolveSessionId(botId ?? '', params.get('sessionId') ?? undefined)
        return jsonResponse({ ok: true, hits: store.searchHistory(params.get('q') ?? '', botId ? historyTarget(botId, sessionId) : undefined) })
      }),
    },
    {
      path: '/api/cete/team-draft',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async req => {
        const body = await readJson<{ prompt: string; singleRole?: boolean }>(req)
        return jsonResponse({ ok: true, draft: await runtime.draftTeam(String(body.prompt ?? ''), body.singleRole === true, req.signal) })
      }),
    },
    {
      path: '/api/cete/team-draft-save',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async req => {
        const saved = store.saveTeamDraft(await readJson<TeamDraft>(req))
        return jsonResponse({ ok: true, bots: saved.map(bot => toPublicBot(bot)) })
      }),
    },
    {
      path: '/api/cete/host-tools',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const botId = new URL(req.url).searchParams.get('botId') ?? undefined
        return jsonResponse({ ok: true, tools: await runtime.listEffectiveHostTools(botId) })
      }),
    },
    {
      path: '/api/cete/task-text',
      requestBody: 'buffered',
      methods: ['GET'],
      fetch: wrap(async req => {
        const params = new URL(req.url).searchParams
        const field = params.get('field')
        if (field !== 'body' && field !== 'objective' && field !== 'result') {
          throw new CeteError('Invalid content field.', 'CETE_INVALID_ARGS')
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
    },
    {
      path: '/api/cete/tasks',
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        if (req.method === 'GET') {
          const params = new URL(req.url).searchParams
          const sessionId = store.resolveSessionId(params.get('conversationId') ?? '', params.get('sessionId') ?? undefined)
          const reviewId = params.get('reviewTask')
          if (params.get('results') === '1') {
            const room = store.getBot(params.get('conversationId') ?? '')
            if (!room || room.kind !== 'room' || room.id !== params.get('conversationId')) {
              throw new CeteError('未找到群聊。', 'CETE_NOT_FOUND')
            }
            const tasks = runtime.tasks.listTasks({ conversationId: room.id, sessionId, results: true, preview: true,
              beforeResult: params.get('before') ?? undefined, limit: 31 })
            return jsonResponse({ tasks: runtime.attachLiveProgress(tasks.slice(0, 30)), more: tasks.length > 30 })
          }
          if (reviewId !== null) {
            const task = runtime.tasks.getTask(reviewId, true)
            if (!task?.acceptance?.reviewer || task.sessionId !== sessionId || task.status !== 'completed' ||
              task.conversationId !== params.get('conversationId')) {
              throw new CeteError('未找到验收记录。', 'CETE_NOT_FOUND')
            }
            const file = params.get('file')
            if (file !== null) {
              const room = store.getBot(task.conversationId)
              const owner = store.getBot(task.ownerId)
              if (!room || room.kind !== 'room' || !owner) throw new CeteError('未找到工作区。', 'CETE_NOT_FOUND')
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
              throw new CeteError('未找到已验收版本。', 'CETE_NOT_FOUND')
            }
            const artifacts = runtime.tasks.getAcceptedArtifacts(task.id)
            if (!artifacts) throw new CeteError('未找到已验收版本。', 'CETE_NOT_FOUND')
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
        const body = await readJson<{
          action: 'create' | 'cancel' | 'delete' | 'steer' | 'steer-dm' | 'pause' | 'resume' | 'answer' | 'retry-review'
          reviewAtMs?: number
          questionId?: string
          quiet?: boolean
          taskId?: string
          message?: string
          ownerIdOrName?: string
          objective?: string
          conversationId?: string
          dependsOnTaskIds?: string[]
          reviewerId?: string
          reviewReworks?: number
          notifyBotId?: string
          notifyBotName?: string
          firstLineChoices?: string[]
          inspectOnly?: boolean
          postResultToConversation?: boolean
        }>(req, true)
        if (body.sessionId !== undefined && body.action !== 'create') {
          const task = body.taskId && runtime.tasks.getTask(body.taskId, true)
          if (!task || task.sessionId !== store.resolveSessionId(task.conversationId, body.sessionId)) {
            throw new CeteError('Task not found in session.', 'CETE_NOT_FOUND')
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
            throw new CeteError('任务已变化，请刷新后再操作。', 'CETE_INVALID_ARGS')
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
        throw new CeteError('Invalid task action.', 'CETE_INVALID_ARGS')
      }),
    },
    {
      path: '/api/cete/inbox',
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        if (req.method === 'GET') {
          const params = new URL(req.url).searchParams
          const unreadOnly = params.get('unreadOnly') === '1' || params.get('unreadOnly') === 'true'
          const limit = params.get('limit') ? Number(params.get('limit')) : undefined
          const items = runtime.tasks.listInbox({
            preview: params.get('preview') === '1',
            recipientId: params.get('recipientId') ?? 'user',
            unreadOnly,
            ...(Number.isFinite(limit) ? { limit } : {}),
          })
          return jsonResponse({ ok: true, items, unreadCount: runtime.tasks.getUnreadCount('user') })
        }
        const body = await readJson<{ action: 'read' | 'read_all' | 'delete'; id?: string }>(req)
        if (body.action === 'read' && body.id) {
          runtime.tasks.markRead(body.id)
          return jsonResponse({ ok: true, unreadCount: runtime.tasks.getUnreadCount('user') })
        }
        if (body.action === 'read_all') {
          runtime.tasks.markAllRead('user')
          return jsonResponse({ ok: true, unreadCount: 0 })
        }
        if (body.action === 'delete' && body.id) {
          runtime.tasks.deleteInboxItem(body.id)
          return jsonResponse({ ok: true, unreadCount: runtime.tasks.getUnreadCount('user') })
        }
        throw new CeteError('Invalid inbox action.', 'CETE_INVALID_ARGS')
      }),
    },
    {
      path: '/api/cete/schedules',
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: wrap(async req => {
        if (req.method === 'GET') return jsonResponse({ ok: true, ...runtime.schedules.list() })
        const input = await readJson<{
          action: 'save' | 'remove' | 'run'; task?: Omit<ScheduledTask, 'id' | 'nextAtMs'> & { id?: string }; id?: string
        }>(req)
        if (input.action === 'save' && input.task) runtime.schedules.save(input.task)
        else if (input.action === 'remove' && input.id) runtime.schedules.remove(input.id)
        else if (input.action === 'run' && input.id) runtime.schedules.tick(input.id)
        else throw new CeteError('Invalid schedule action.', 'CETE_INVALID_ARGS')
        return jsonResponse({ ok: true, ...runtime.schedules.list() })
      }),
    },
    {
      path: '/api/cete/bots-save',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const body = await readJson<SaveBotInput>(req)
        if (body.permissionPreset != null && !runtime.getPermissionPresets().includes(body.permissionPreset)) {
          throw new CeteError('当前 DSH 不支持所选执行权限，请刷新后重新选择。', 'CETE_INVALID_ARGS')
        }
        const saved = store.saveBot(body)
        return jsonResponse({ ok: true, bot: toPublicBot(saved) })
      }),
    },
    {
      path: '/api/cete/custom-model-test',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        if (runtime.desktop) {
          throw new CeteError('请在桌面设置中配置模型服务商。', 'CETE_INVALID_ARGS')
        }
        const body = await readJson<{
          botId?: string
          baseUrl?: string
          apiKey?: string
          apiKeyEnv?: string
          model?: string
        }>(req)
        const savedBot = body.botId ? store.getBot(body.botId) : undefined
        const result = await testCustomModelEndpoint({
          baseUrl: body.baseUrl,
          apiKey: body.apiKey,
          apiKeyEnv: body.apiKeyEnv,
          savedBaseUrl: savedBot?.modelConfig.baseUrl,
          savedApiKey: savedBot?.modelConfig.apiKey,
          model: body.model,
          signal: req.signal,
        })
        return jsonResponse({ ok: true, ...result })
      }),
    },
    {
      path: '/api/cete/changes',
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: wrap(async req => {
        const params = new URL(req.url).searchParams
        const target = params.get('botId') ?? ''
        const write = req.method === 'POST'
        const sid = store.resolveSessionId(target, params.get('sessionId') ?? undefined, write)
        const message = params.get('message') ?? ''
        const id = params.get('change') ?? ''
        if (!write) return jsonResponse(inspectChange(store, target, sid, message, id, runtime.desktop))
        const body = await readJson<{ action: 'undo' | 'redo'; confirm: string }>(req)
        if (body?.confirm !== id || !['undo', 'redo'].includes(body.action)) throw new CeteError('Confirm a file version.', 'CETE_INVALID_ARGS')
        runtime.outbox.assertIdle(target, { sessionId: sid })
        if (runtime.tasks.countActiveTasks(target, sid)) throw new CeteError('请等待任务结束后再操作。', 'CETE_RUN_ACTIVE')
        const release = store.claimSession(historyTarget(target, sid))
        try { return jsonResponse(inspectChange(store, target, sid, message, id, runtime.desktop, body.action)) }
        finally { release() }
      }),
    },
    {
      path: '/api/cete/workspace-preview',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: wrap(async req => {
        const params = new URL(req.url, 'http://localhost').searchParams
        const file = params.get('file') ?? ''
        const { workspaceDir, isCustomCwd, status } = store.listWorkspaceFiles(params.get('botId') ?? '', true, params.get('sessionId') ?? undefined)
        const text = status === 'ok' && (!isCustomCwd || outsideData(store, join(workspaceDir, file), runtime.desktop))
          ? await previewWorkspaceFile(workspaceDir, file) : undefined
        return jsonResponse({ text: text ?? null })
      }),
    },
    {
      path: '/api/cete/workspace-files',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const url = new URL(req.url, 'http://localhost')
        const botId = url.searchParams.get('botId')?.trim()
        if (!botId) throw new CeteError('Missing botId.', 'CETE_INVALID_ARGS')
        return jsonResponse({ ok: true, ...store.listWorkspaceFiles(botId, url.searchParams.get('preview') === '1', url.searchParams.get('sessionId') ?? undefined, url.searchParams.get('subpath') ?? undefined) })
      }),
    },
    {
      path: '/api/cete/bots-delete',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const body = await readJson<{ id?: string; deleteWorkspace?: boolean }>(req)
        if (!body?.id) throw new CeteError('Missing bot id.', 'CETE_INVALID_ARGS')
        const { deleted, workspaceRemoved, archivedMemories } = runtime.deleteBot(body.id, body.deleteWorkspace === true)
        return jsonResponse({ ok: true, deletedId: deleted.id, workspaceRemoved, archivedMemories })
      }),
    },
    {
      path: '/api/cete/storage-cleanup',
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        if (req.method === 'GET') return jsonResponse({ ok: true, workspaces: store.measureWorkspaces() })
        if (runtime.getActiveRunsCount() > 0) {
          throw new CeteError('Cannot clean up storage while a conversation run is active.', 'CETE_RUN_ACTIVE')
        }
        const body = await readJson<{ clearHistory?: boolean; clearAttachments?: boolean; clearWorkspaces?: boolean }>(req)
        runtime.outbox.assertIdle()
        const result = store.cleanupStorage({
          clearHistory: body.clearHistory === true,
          clearAttachments: body.clearAttachments === true,
          clearWorkspaces: body.clearWorkspaces === true,
        })
        return jsonResponse({ ok: true, ...result })
      }),
    },
    {
      path: '/api/cete/skills',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: wrap(async () => {
        return jsonResponse({ ok: true, skills: store.listSkills() })
      }),
    },
    {
      path: '/api/cete/skills-save',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const body = await readJson<SaveSkillInput>(req)
        const saved = store.saveSkill(body)
        return jsonResponse({ ok: true, skill: saved })
      }),
    },
    {
      path: '/api/cete/skills-delete',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const body = await readJson<{ id?: string }>(req)
        if (!body?.id) throw new CeteError('Missing skill id.', 'CETE_INVALID_ARGS')
        const { deleted } = store.deleteSkill(body.id)
        return jsonResponse({ ok: true, deletedId: deleted.id })
      }),
    },
    {
      path: '/api/cete/messages',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const url = new URL(req.url)
        const botId = url.searchParams.get('botId') || ''
        if (!botId) throw new CeteError('Query parameter "botId" is required.', 'CETE_INVALID_ARGS')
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
        const messages = runtime.canLearnJudgments() ? history : history.map(message => {
          const trace = message.contextTrace
          if (!trace?.loadedMemories.some(m => m.judgmentRef)) return message
          return { ...message, contextTrace: { ...trace,
            loadedMemories: trace.loadedMemories.map(m => ({ ...m, judgmentRef: undefined })),
          } }
        })
        return jsonResponse({ ok: true, bot: toPublicBot(bot), ...page, sessionId, messages, compaction: store.getCompaction(ref) })
      }),
    },
    {
      path: '/api/cete/compact',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const body = await readJson<{ botId?: string; keepRecent?: number }>(req, true)
        if (!body?.botId) throw new CeteError('Missing botId.', 'CETE_INVALID_ARGS')
        const target = store.requireBot(body.botId)
        const sessionId = store.resolveSessionId(body.botId, body.sessionId, true)
        const activeRunId = runtime.getActiveRunIdForTarget(target.id, sessionId, true)
        if (activeRunId) {
          throw new CeteError(`Cannot compact while a run is active for "${target.name}" (${activeRunId}).`, 'CETE_RUN_ACTIVE')
        }
        const release = store.claimSession(historyTarget(target.id, sessionId))
        try {
          const res = await runtime.compactHistory(target.id, { sessionId, keepRecent: body.keepRecent, signal: req.signal })
          return jsonResponse({ ok: true, ...res })
        } finally {
          release()
        }
      }),
    },
    {
      path: '/api/cete/bot-team-activity',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const url = new URL(req.url)
        const botId = url.searchParams.get('botId') || ''
        if (!botId) throw new CeteError('Query parameter "botId" is required.', 'CETE_INVALID_ARGS')
        const limitParam = url.searchParams.get('limit')
        const limit = limitParam ? Number(limitParam) : 50
        const { bot, items, total, hasMore } = store.getBotTeamActivity(botId, { limit })
        return jsonResponse({ ok: true, bot: toPublicBot(bot), items, total, hasMore })
      }),
    },
    {
      path: '/api/cete/messages-clear',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const body = await readJson<{ botId?: string }>(req, true)
        if (!body?.botId) throw new CeteError('Missing botId.', 'CETE_INVALID_ARGS')
        const target = store.requireBot(body.botId)
        const sessionId = store.resolveSessionId(body.botId, body.sessionId, true)
        runtime.outbox.assertIdle(target.id, { sessionId })
        const result = store.clearMessages(historyTarget(target.id, sessionId))
        return jsonResponse({ ok: true, ...result })
      }),
    },
    {
      path: '/api/cete/messages-delete',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const body = await readJson<{ botId?: string; messageId?: string; truncateAfter?: boolean }>(req, true)
        if (!body?.botId || !body?.messageId) {
          throw new CeteError('Missing botId or messageId.', 'CETE_INVALID_ARGS')
        }
        const target = store.requireBot(body.botId)
        const activeRunId = runtime.getActiveRunIdForTarget(target.id)
        if (activeRunId) {
          throw new CeteError(
            `Cannot delete messages while a run is active for "${target.name}" (${activeRunId}).`,
            'CETE_RUN_ACTIVE',
          )
        }
        const sessionId = store.resolveSessionId(body.botId, body.sessionId, true)
        runtime.outbox.assertIdle(target.id, { sessionId })
        const result = store.deleteMessage(historyTarget(target.id, sessionId), body.messageId, { truncateAfter: body.truncateAfter === true })
        return jsonResponse({ ok: true, ...result })
      }),
    },
    {
      path: '/api/cete/outbox',
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: wrap(async req => {
        const params = new URL(req.url).searchParams
        const botId = params.get('botId') || ''
        const target = store.requireBot(botId)
        const queryId = params.get('sessionId') ?? undefined
        let sessionId = store.resolveSessionId(botId, queryId)
        if (req.method === 'POST') {
          const body = await readJson<{
            action: string; id: string; text?: string; attachmentIds?: string[]
            explicitSkillIds?: string[]; replyTo?: MessageQuote; moreQuotes?: MessageQuote[]; dispatchMode?: DispatchMode; reviewReworks?: number; replyOrder?: ReplyOrder
          }>(req, true)
          if (body?.sessionId !== undefined) {
            if (queryId !== undefined && body.sessionId !== queryId) throw new CeteError('Conflicting session ids.', 'CETE_INVALID_ARGS')
            sessionId = store.resolveSessionId(botId, body.sessionId)
          }
          if (!body || typeof body.id !== 'string' || !/^[a-zA-Z0-9_-]{8,100}$/.test(body.id)) {
            throw new CeteError('消息编号无效。', 'CETE_INVALID_ARGS')
          }
          if (body.action === 'submit') {
            const text = typeof body.text === 'string' ? body.text.trim() : ''
            const attachments = resolveAttachments(store, body.attachmentIds, undefined, runtime.getConfig().maxAttachmentMb)
            runtime.outbox.submit(target.id, {
              id: body.id, sessionId, text, attachmentIds: attachments.map(a => a.id), fileNames: attachments.map(a => a.fileName),
              explicitSkillIds: Array.isArray(body.explicitSkillIds) ? body.explicitSkillIds.map(String) : undefined,
              ...sanitizeQuotes(body),
              dispatchMode: body.dispatchMode, reviewReworks: body.reviewReworks, ...replyOrder(body.replyOrder),
            })
          } else {
            runtime.outbox.change(target.id, body.id, body.action, body.text, sessionId)
          }
        }
        return jsonResponse(runtime.outbox.snapshot(target.id, sessionId))
      }),
    },
    {
      path: '/api/cete/send',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const body = await readJson<{
          botId?: string
          text?: string
          attachmentIds?: string[]
          explicitSkillIds?: string[]
          replyTo?: MessageQuote
          moreQuotes?: MessageQuote[]
          stream?: boolean
          timeoutSec?: number
          roomMode?: RoomMode
          maxTurns?: number
          asyncDispatch?: boolean
          watchId?: string
          resumeFromMessageId?: string
          dispatchMode?: DispatchMode
          reviewReworks?: number
          replyOrder?: ReplyOrder
        }>(req, true)
        if (!body?.botId) throw new CeteError('Missing botId.', 'CETE_INVALID_ARGS')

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
            roomMode: body.roomMode,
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
            `A run or history operation is already active for "${target.name}". Wait for it to finish or cancel it first.`,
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
              roomMode: body.roomMode,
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
    },
    {
      path: '/api/cete/cancel',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const body = await readJson<{ runId?: string }>(req)
        if (!body?.runId) throw new CeteError('Missing runId.', 'CETE_INVALID_ARGS')
        const cancelled = runtime.cancelRun(body.runId)
        return jsonResponse({ ok: true, cancelled })
      }),
    },
    {
      path: '/api/cete/attachment-upload',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const cfg = runtime.getConfig()
        const maxBytes = cfg.maxAttachmentMb * 1024 * 1024
        const contentType = (req.headers.get('content-type') || '').toLowerCase()

        let fileName = 'attachment.bin'
        let buffer: Buffer

        if (contentType.includes('multipart/form-data')) {
          const form = await req.formData()
          const file = form.get('file')
          if (!file || typeof file === 'string') {
            throw new CeteError('Missing "file" field in multipart upload.', 'CETE_ATTACHMENT_ERROR')
          }
          fileName = file.name || 'attachment.bin'
          buffer = Buffer.from(await file.arrayBuffer())
        } else {
          const body = await readJson<{ fileName?: string; base64?: string }>(req)
          if (!body?.base64) throw new CeteError('Missing base64 attachment payload.', 'CETE_ATTACHMENT_ERROR')
          fileName = body.fileName || 'attachment.bin'
          buffer = Buffer.from(body.base64, 'base64')
        }

        const saved = store.saveAttachmentBuffer(fileName, buffer, maxBytes)
        return jsonResponse({ ok: true, attachment: toPublicAttachment(saved) })
      }),
    },
    {
      path: '/api/cete/avatar',
      methods: ['GET', 'HEAD'],
      requestBody: 'buffered',
      fetch: wrap(async req => {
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
    },
    {
      path: '/api/cete/attachment-file',
      methods: ['GET', 'HEAD'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const url = new URL(req.url)
        const id = url.searchParams.get('id') || ''
        const forceDownload = url.searchParams.get('download') === '1'
        if (!id) throw new CeteError('Query parameter "id" is required.', 'CETE_ATTACHMENT_ERROR')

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
    },
    {
      path: '/api/cete/memory-feedback',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async req => {
        const body = await readJson<{ action: string; id: string; version: number; conversationId: string; messageId: string }>(req, true)
        if (body?.action === 'reset' && typeof body.id === 'string' && Number.isSafeInteger(body.version)) {
          runtime.memory.feedback.reset(body.id, body.version)
        } else if ((body?.action === 'misused' || body?.action === 'withdraw') && typeof body.id === 'string' &&
            typeof body.conversationId === 'string' && typeof body.messageId === 'string') {
          runtime.reportMemoryMisuse(body.conversationId, body.messageId, body.id, body.action === 'withdraw', store.resolveSessionId(body.conversationId, body.sessionId))
        } else throw new CeteError('反馈参数无效。', 'CETE_INVALID_ARGS')
        return jsonResponse({ ok: true })
      }),
    },
    {
      path: '/api/cete/memories',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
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
        const corrected = correctedQuotes(runtime.memory, memories)
        const atlas = runtime.getConfig().memoryAtlas
        return jsonResponse({
          ok: true,
          memories: memories.map(m => {
            const sourceSession = messageSource(store, m)
            return { ...m,
              ...(held.has(m.id) && { recallPaused: true }),
              ...(corrected.has(m.id) && { correctedBy: corrected.get(m.id) }),
              ...(sourceSession && { sourceSession }),
              // The same boundary as private recall in service.ts.
              ...(atlas && m.scope === 'bot' && m.dmOnly && m.sourceConversationId === m.scopeId && !m.lessonKind && { sessionOnly: true }),
            }
          }),
          consolidations: runtime.memory.consolidations.visible(memories),
          findings: runtime.memory.organization.visible(memories),
          counts: runtime.memory.counts(),
          ...(sourceConversationId ? { extracting: runtime.isExtractingMemories(sourceConversationId) } : {}),
        })
      }),
    },
    {
      path: '/api/cete/memories-consolidate',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async req => {
        const body = await readJson<{ action: string; sources: MemorySource[]; summary: string; id: string }>(req)
        if (body?.action === 'dismiss' && typeof body.id === 'string') {
          runtime.memory.organization.dismiss(body.id)
          return jsonResponse({ ok: true })
        }
        if (body?.action === 'draft') return jsonResponse({ ok: true, summary: await runtime.draftConsolidation(body.sources) })
        if (body?.action === 'save') return jsonResponse({ ok: true, group: runtime.memory.consolidations.save(body.sources, body.summary) })
        if (body?.action !== 'release' || typeof body.id !== 'string') throw new CeteError('Invalid action.', 'CETE_INVALID_ARGS')
        runtime.memory.consolidations.release(body.id)
        return jsonResponse({ ok: true })
      }),
    },
    {
      path: '/api/cete/memories-history',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const id = new URL(req.url, 'http://localhost').searchParams.get('id') ?? ''
        return jsonResponse({ ok: true, history: runtime.memory.history(id) })
      }),
    },
    {
      path: '/api/cete/memories-publish',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const body = await readJson<{ id: string; updatedAtMs: number; roomId: string; content: string; pinned?: boolean }>(req)
        const room = typeof body?.roomId === 'string' && store.getBot(body.roomId)
        if (!room || room.kind !== 'room') throw new CeteError('目标群聊已不存在。', 'CETE_NOT_FOUND')
        const memory = runtime.memory.publish({ id: body.id, updatedAtMs: body.updatedAtMs }, room.id, body.content, body.pinned === true)
        return jsonResponse({ ok: true, memory })
      }),
    },
    {
      path: '/api/cete/memories-save',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const body = await readJson<(CreateMemoryInput & { id?: string }) | (UpdateMemoryInput & { id: string })>(req)
        const memory = body?.id
          ? runtime.memory.update(body.id, body as UpdateMemoryInput)
          : runtime.memory.create(body as CreateMemoryInput)
        return jsonResponse({ ok: true, memory, counts: runtime.memory.counts() })
      }),
    },
    {
      path: '/api/cete/memories-delete',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const body = await readJson<{ id?: string; action?: 'archive' | 'restore' | 'remove' }>(req)
        if (!body?.id) throw new CeteError('Missing memory id.', 'CETE_INVALID_ARGS')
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
    },
    {
      path: '/api/cete/memories-confirm',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const body = await readJson<ConfirmPendingInput & { id?: string }>(req)
        if (!body?.id) throw new CeteError('Missing memory id.', 'CETE_INVALID_ARGS')
        if (body.action !== 'approve' && body.action !== 'dismiss' && body.action !== 'replace') {
          throw new CeteError('action must be "approve", "replace" or "dismiss".', 'CETE_INVALID_ARGS')
        }
        const result = runtime.memory.confirmPending(body.id, body)
        return jsonResponse({ ok: true, ...result, counts: runtime.memory.counts() })
      }),
    },
    {
      path: '/api/cete/skills-draft',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const body = await readJson<{ botId?: string; messageId?: string; scope?: 'turn' | 'recent3'; hint?: string }>(req, true)
        if (!body?.botId) throw new CeteError('Missing botId.', 'CETE_INVALID_ARGS')
        const draft = await runtime.draftSkillFromConversation(body.botId, {
          sessionId: store.resolveSessionId(body.botId, body.sessionId),
          messageId: body.messageId,
          scope: body.scope,
          hint: body.hint,
          signal: req.signal,
        })
        return jsonResponse({ ok: true, draft })
      }),
    },
    {
      path: '/api/cete/skills-rollback',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const body = await readJson<{ id?: string; version?: number }>(req)
        if (!body?.id || typeof body.version !== 'number') {
          throw new CeteError('Missing skill id or target version.', 'CETE_INVALID_ARGS')
        }
        const skill = store.rollbackSkill(body.id, body.version)
        return jsonResponse({ ok: true, skill })
      }),
    },
    {
      path: '/api/cete/skills-import',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const body = await readJson<{ markdown?: string; overwrite?: boolean }>(req)
        if (!body?.markdown?.trim()) throw new CeteError('SKILL.md content is required.', 'CETE_INVALID_ARGS')
        const parsed = parseSkillMarkdown(body.markdown)
        const existing = store.getSkill(parsed.name)
        const skill = store.saveSkill({
          ...parsed,
          ...(existing && body.overwrite ? { id: existing.id } : {}),
        })
        return jsonResponse({ ok: true, skill })
      }),
    },
    {
      path: '/api/cete/skills-export',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const url = new URL(req.url, 'http://localhost')
        const id = url.searchParams.get('id') || ''
        if (!id) throw new CeteError('Query parameter "id" is required.', 'CETE_INVALID_ARGS')
        const skill = store.requireSkill(id)
        const markdown = exportSkillToMarkdown(skill)
        const safeName = skill.name.replace(/[/\\:*?"<>|\s]+/g, '-').slice(0, 60) || skill.id
        return jsonResponse({ ok: true, fileName: `${safeName}.SKILL.md`, markdown })
      }),
    },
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

/**
 * Register all `/api/cete/*` routes on DSH's carrier-neutral `ctx.connection.fetch`
 * (works identically on Web and Electron Desktop `dsh-app://app/`, and degrades silently in CLI/headless).
 */
export function registerCeteRoutes(ctx: Context, runtime: CeteRuntime): void {
  const routes = createRoutes(runtime)

  if (typeof ctx.inject === 'function') {
    ctx.inject(['connection' as never], (connCtx: Context) => {
      const conn = (connCtx.get('connection' as never) as HostConnectionHandle | undefined)
      if (!conn?.fetch || typeof conn.fetch.register !== 'function') return
      const disposers = routes.map(route => conn.fetch.register(route))
      connCtx.effect(() => async () => {
        for (const dispose of disposers) {
          try { await dispose() } catch {}
        }
      }, 'dsh-cete: connection fetch routes')
    })
  }
}

export { createRoutes as createCeteFetchRoutes }
