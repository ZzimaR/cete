import type { Context } from '@deepseek-ai/cordis'
import type { ConnectionFetchRoute, HostConnectionHandle } from '@deepseek-ai/dsh-client-connection'
import type { CeteStreamEvent, ProjectStreamEvent, RoomMode, ScheduledTask, TeamDraft } from '../shared/types.ts'
import type { CeteRuntime } from './engine.ts'
import { CeteError, errorMessage } from './errors.ts'
import type { CreateProjectInput, UpdateProjectInput } from './projects.ts'
import { type SaveBotInput, type SaveSkillInput, toPublicAttachment, toPublicBot } from './store.ts'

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
      case 'CETE_RUN_ACTIVE': return 409
      case 'CETE_MODEL_UNAVAILABLE':
      case 'CETE_AGENT_UNAVAILABLE': return 503
      case 'CETE_ABORTED': return 499
      default: return 500
    }
  }
  return 500
}

async function readJson<T>(req: Request): Promise<T> {
  try {
    return await req.json() as T
  } catch {
    throw new CeteError('Invalid JSON request body.', 'CETE_INVALID_ARGS')
  }
}

function createRoutes(runtime: CeteRuntime): ConnectionFetchRoute[] {
  const store = runtime.getStore()

  const wrap = (fn: (req: Request) => Promise<Response>): ((req: Request) => Promise<Response>) => {
    return async (req: Request) => {
      try {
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
      path: '/api/cete/status',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: wrap(async () => {
        const status = await runtime.getStatus()
        return jsonResponse(status)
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
        return jsonResponse({ ok: true, hits: store.searchHistory(params.get('q') ?? '', params.get('botId') ?? undefined) })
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
      fetch: wrap(async () => jsonResponse({ ok: true, tools: runtime.listHostTools() })),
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
      path: '/api/cete/projects-confirm',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async req => {
        const body = await readJson<{ id: string; revision: string }>(req)
        return jsonResponse({ ok: true, project: runtime.getProjectRunner().confirmProject(body.id, body.revision) })
      }),
    },
    {
      path: '/api/cete/bots-save',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const body = await readJson<SaveBotInput>(req)
        const saved = store.saveBot(body)
        return jsonResponse({ ok: true, bot: toPublicBot(saved) })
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
        return jsonResponse({ ok: true, ...store.listWorkspaceFiles(botId) })
      }),
    },
    {
      path: '/api/cete/bots-delete',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const body = await readJson<{ id?: string; deleteWorkspace?: boolean }>(req)
        if (!body?.id) throw new CeteError('Missing bot id.', 'CETE_INVALID_ARGS')
        const { deleted, workspaceRemoved } = store.deleteBot(body.id, { deleteWorkspace: body.deleteWorkspace === true })
        return jsonResponse({ ok: true, deletedId: deleted.id, workspaceRemoved })
      }),
    },
    {
      path: '/api/cete/storage-cleanup',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        if (runtime.getActiveRunsCount() > 0) {
          throw new CeteError('Cannot clean up storage while a conversation run is active.', 'CETE_RUN_ACTIVE')
        }
        const body = await readJson<{ clearHistory?: boolean; clearAttachments?: boolean; clearWorkspaces?: boolean }>(req)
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
        const limit = Number(url.searchParams.get('limit') || 60)
        const afterSeq = Number(url.searchParams.get('afterSeq') || 0)
        const beforeSeq = Number(url.searchParams.get('beforeSeq') || 0)
        const page = store.getMessagePage(bot.id, { limit, afterSeq, beforeSeq, prefix: url.searchParams.get('prefix') || undefined, cursorId: url.searchParams.get('cursorId') || undefined })
        return jsonResponse({ ok: true, bot: toPublicBot(bot), ...page, compaction: store.getCompaction(bot.id) })
      }),
    },
    {
      path: '/api/cete/compact',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const body = await readJson<{ botId?: string; keepRecent?: number }>(req)
        if (!body?.botId) throw new CeteError('Missing botId.', 'CETE_INVALID_ARGS')
        const target = store.requireBot(body.botId)
        const activeRunId = runtime.getActiveRunIdForTarget(target.id)
        if (activeRunId) {
          throw new CeteError(`Cannot compact while a run is active for "${target.name}" (${activeRunId}).`, 'CETE_RUN_ACTIVE')
        }
        const res = await runtime.compactHistory(target.id, { keepRecent: body.keepRecent, signal: req.signal })
        return jsonResponse({ ok: true, ...res })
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
        const body = await readJson<{ botId?: string }>(req)
        if (!body?.botId) throw new CeteError('Missing botId.', 'CETE_INVALID_ARGS')
        const result = store.clearMessages(body.botId)
        return jsonResponse({ ok: true, ...result })
      }),
    },
    {
      path: '/api/cete/messages-delete',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const body = await readJson<{ botId?: string; messageId?: string; truncateAfter?: boolean }>(req)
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
        const result = store.deleteMessage(target.id, body.messageId, { truncateAfter: body.truncateAfter === true })
        return jsonResponse({ ok: true, ...result })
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
          stream?: boolean
          timeoutSec?: number
          roomMode?: RoomMode
          maxTurns?: number
          resumeFromMessageId?: string
        }>(req)
        if (!body?.botId) throw new CeteError('Missing botId.', 'CETE_INVALID_ARGS')

        const wantStream = body.stream !== false
        if (!wantStream) {
          const result = await runtime.ask({
            botIdOrName: body.botId,
            text: body.text || '',
            attachmentIds: body.attachmentIds,
            timeoutSec: body.timeoutSec,
            roomMode: body.roomMode,
            maxTurns: body.maxTurns,
            resumeFromMessageId: body.resumeFromMessageId,
            signal: req.signal,
          })
          return jsonResponse({
            ok: true,
            runId: result.runId,
            userMessage: result.userMessage,
            replies: result.replies,
          })
        }

        // Validate bot existence and target availability before opening the SSE stream so 404/400/409 returns clean JSON
        const target = store.requireBot(body.botId)
        const activeRunId = runtime.getActiveRunIdForTarget(target.id)
        if (activeRunId) {
          throw new CeteError(
            `A run is already active for "${target.name}" (${activeRunId}). Wait for it to finish or cancel it first.`,
            'CETE_RUN_ACTIVE',
          )
        }
        const encoder = new TextEncoder()
        const streamController = new AbortController()
        const onReqAbort = (): void => {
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

            void runtime.ask({
              botIdOrName: body.botId!,
              text: body.text || '',
              attachmentIds: body.attachmentIds,
              timeoutSec: body.timeoutSec,
              roomMode: body.roomMode,
              maxTurns: body.maxTurns,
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
      path: '/api/cete/projects',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: wrap(async () => {
        const projects = runtime.getProjectRunner().listProjects()
        return jsonResponse({ ok: true, projects })
      }),
    },
    {
      path: '/api/cete/project',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const url = new URL(req.url)
        const id = url.searchParams.get('id') || ''
        if (!id) throw new CeteError('Query parameter "id" is required.', 'CETE_INVALID_ARGS')
        const project = runtime.getProjectRunner().requireProject(id)
        return jsonResponse({ ok: true, project: runtime.projectWithJobStatus(project) })
      }),
    },
    {
      path: '/api/cete/project-stream',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const url = new URL(req.url)
        const id = url.searchParams.get('id') || ''
        if (!id) throw new CeteError('Query parameter "id" is required.', 'CETE_INVALID_ARGS')
        const runner = runtime.getProjectRunner()
        const initial = runtime.projectWithJobStatus(runner.requireProject(id))
        const encoder = new TextEncoder()

        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            let closed = false
            const send = (ev: ProjectStreamEvent) => {
              if (closed) return
              try {
                controller.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`))
              } catch {
                cleanup()
              }
            }
            const unsubscribe = runner.subscribe(id, (ev) => {
              if (ev.type === 'project-update') {
                send({ type: 'project-update', project: runtime.projectWithJobStatus(ev.project) })
              } else {
                send(ev)
              }
            })
            const heartbeat = setInterval(() => {
              if (closed) return
              try { controller.enqueue(encoder.encode(': ping\n\n')) } catch { cleanup() }
            }, 15_000)
            const cleanup = () => {
              if (closed) return
              closed = true
              clearInterval(heartbeat)
              unsubscribe()
              req.signal.removeEventListener('abort', cleanup)
              try { controller.close() } catch {}
            }
            if (req.signal.aborted) {
              cleanup()
              return
            }
            req.signal.addEventListener('abort', cleanup, { once: true })
            send({ type: 'project-update', project: initial })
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
      path: '/api/cete/projects-create',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const body = await readJson<CreateProjectInput>(req)
        const project = runtime.getProjectRunner().createProject(body)
        return jsonResponse({ ok: true, project })
      }),
    },
    {
      path: '/api/cete/projects-update',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const body = await readJson<UpdateProjectInput>(req)
        if (!body?.id) throw new CeteError('Missing project id.', 'CETE_INVALID_ARGS')
        const project = runtime.getProjectRunner().updateProject(body)
        return jsonResponse({ ok: true, project })
      }),
    },
    {
      path: '/api/cete/projects-action',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const body = await readJson<{ id?: string; action?: 'pause' | 'resume' | 'stop' }>(req)
        if (!body?.id) throw new CeteError('Missing project id.', 'CETE_INVALID_ARGS')
        const runner = runtime.getProjectRunner()
        let project
        if (body.action === 'pause') {
          project = runner.pauseProject(body.id)
        } else if (body.action === 'resume') {
          project = runner.resumeProject(body.id)
        } else if (body.action === 'stop') {
          project = runner.stopProject(body.id)
        } else {
          throw new CeteError(`Invalid project action "${String(body.action ?? '')}"; expected pause, resume, or stop.`, 'CETE_INVALID_ARGS')
        }
        return jsonResponse({ ok: true, project })
      }),
    },
    {
      path: '/api/cete/projects-delete',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: wrap(async (req) => {
        const body = await readJson<{ id?: string }>(req)
        if (!body?.id) throw new CeteError('Missing project id.', 'CETE_INVALID_ARGS')
        const { deleted } = runtime.getProjectRunner().deleteProject(body.id)
        return jsonResponse({ ok: true, deletedId: deleted.id })
      }),
    },
  ]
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
