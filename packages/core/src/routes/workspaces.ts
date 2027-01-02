import { join } from 'node:path'
import type { StorageCleanupPayload, WorkspaceChangePayload } from '@cete/contracts/requests.ts'
import { notice } from '@cete/contracts/notice.ts'
import { cetePaths, type FetchRoute } from '@cete/contracts/route.ts'
import { historyTarget } from '@cete/contracts/sessions/catalog.ts'
import type { CeteRuntime } from '../engine.ts'
import { CeteError } from '../errors.ts'
import { inspectChange, outsideData } from '../execution/changes.ts'
import { previewWorkspaceFile } from '../tasks/file-preview.ts'
import { defineRoute, jsonResponse, readJson } from './http.ts'

export function workspacesRoutes(runtime: CeteRuntime): FetchRoute[] {
  const store = runtime.getStore()
  return [
    defineRoute(cetePaths.changes, { methods: ['GET', 'POST'], sessionQuery: ['GET', 'POST'] }, async req => {
      const params = new URL(req.url).searchParams
      const target = params.get('botId') ?? ''
      const write = req.method === 'POST'
      const sid = store.resolveSessionId(target, params.get('sessionId') ?? undefined, write)
      const message = params.get('message') ?? ''
      const id = params.get('change') ?? ''
      if (!write) return jsonResponse(inspectChange(store, target, sid, message, id))
      const body = await readJson<WorkspaceChangePayload>(req)
      if (body?.confirm !== id || !['undo', 'redo'].includes(body.action)) throw new CeteError(notice("Confirm a file version."), 'CETE_INVALID_ARGS')
      runtime.outbox.assertIdle(target, { sessionId: sid })
      if (runtime.tasks.countActiveTasks(target, sid)) throw new CeteError(notice("Wait for the task to finish first."), 'CETE_RUN_ACTIVE')
      const release = store.claimSession(historyTarget(target, sid))
      try { return jsonResponse(inspectChange(store, target, sid, message, id, body.action)) }
      finally { release() }
    }),
    defineRoute(cetePaths.workspacePreview, { methods: ['GET'], sessionQuery: ['GET'] }, async req => {
      const params = new URL(req.url, 'http://localhost').searchParams
      const file = params.get('file') ?? ''
      const { workspaceDir, isCustomCwd, status } = store.listWorkspaceFiles(params.get('botId') ?? '', true,
        params.get('sessionId') ?? undefined, undefined, params.get('root') ?? undefined)
      const text = status === 'ok' && (!isCustomCwd || outsideData(store, join(workspaceDir, file)))
        ? await previewWorkspaceFile(workspaceDir, file) : undefined
      return jsonResponse({ text: text ?? null })
    }),
    defineRoute(cetePaths.workspaceFiles, { methods: ['GET'], sessionQuery: ['GET'] }, async req => {
      const url = new URL(req.url, 'http://localhost')
      const botId = url.searchParams.get('botId')?.trim()
      if (!botId) throw new CeteError(notice("Missing botId."), 'CETE_INVALID_ARGS')
      return jsonResponse({ ok: true, ...store.listWorkspaceFiles(botId, url.searchParams.get('preview') === '1', url.searchParams.get('sessionId') ?? undefined, url.searchParams.get('subpath') ?? undefined, url.searchParams.get('root') ?? undefined) })
    }),
    defineRoute(cetePaths.storageCleanup, { methods: ['GET', 'POST'] }, async req => {
      if (req.method === 'GET') return jsonResponse({ ok: true, workspaces: store.measureWorkspaces() })
      if (runtime.getActiveRunsCount() > 0) {
        throw new CeteError(notice("Cannot clean up storage while a conversation run is active."), 'CETE_RUN_ACTIVE')
      }
      const body = await readJson<StorageCleanupPayload>(req)
      runtime.outbox.assertIdle()
      const result = store.cleanupStorage({
        clearHistory: body.clearHistory === true,
        clearAttachments: body.clearAttachments === true,
        clearWorkspaces: body.clearWorkspaces === true,
      })
      return jsonResponse({ ok: true, ...result })
    }),
  ]
}
