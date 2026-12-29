import { readFile } from 'node:fs/promises'
import type { ApprovalPayload, CommandPayload, SchedulePayload } from '@cete/contracts/requests.ts'
import { cetePaths, type FetchRoute } from '@cete/contracts/route.ts'
import type { CeteRuntime } from '../engine.ts'
import { CeteError } from '../errors.ts'
import { defineRoute, jsonResponse, readJson } from './http.ts'

export function systemRoutes(runtime: CeteRuntime): FetchRoute[] {
  return [
    defineRoute(cetePaths.usage, { methods: ['GET', 'POST'] }, async req => {
      if (req.method === 'POST') runtime.usage.change(await readJson(req))
      return jsonResponse(runtime.usage.report(new URL(req.url).searchParams.get('range')))
    }),
    defineRoute(cetePaths.workbenchPreview, { methods: ['GET'] }, async req => {
      const params = new URL(req.url).searchParams
      const folder = params.get('lang') === 'en' ? 'en/' : ''
      const asset = new URL(`../docs/screenshots/${folder}butler-home.png`, import.meta.url)
      return new Response(new Uint8Array(await readFile(asset)), {
        headers: { 'content-type': 'image/png', 'cache-control': 'private, max-age=3600' },
      })
    }),
    defineRoute(cetePaths.diagram, { methods: ['GET'] }, async () => new Response(new Uint8Array(await readFile(new URL('./diagram.js', import.meta.url))), {
      headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' },
    })),
    defineRoute(cetePaths.status, { methods: ['GET'] }, async () => {
      const status = await runtime.getStatus()
      return jsonResponse(status)
    }),
    defineRoute(cetePaths.attention, { methods: ['GET', 'POST'] }, async req => {
      if (req.method === 'POST') {
        const body = await readJson<ApprovalPayload>(req)
        if (typeof body?.id !== 'string' || !['allow', 'allow-session', 'deny'].includes(String(body.decision))) {
          throw new CeteError('Invalid approval decision.', 'CETE_INVALID_ARGS')
        }
        if (!runtime.approvals.decide(body.id, body.decision)) {
          throw new CeteError('这次请求已处理或已取消。', 'CETE_NOT_FOUND')
        }
      }
      return jsonResponse(runtime.attention())
    }),
    defineRoute(cetePaths.commands, { methods: ['POST'] }, async req => {
      const { stop } = await readJson<CommandPayload>(req, true)
      if (typeof stop !== 'string' || !runtime.commands?.stop(stop)) throw new CeteError('这条命令已经结束。', 'CETE_NOT_FOUND')
      return jsonResponse(runtime.attention())
    }),
    defineRoute(cetePaths.schedules, { methods: ['GET', 'POST'] }, async req => {
      if (req.method === 'GET') return jsonResponse({ ok: true, ...runtime.schedules.list() })
      const input = await readJson<SchedulePayload>(req)
      if (input.action === 'save' && input.task) runtime.schedules.save(input.task)
      else if (input.action === 'remove' && input.id) runtime.schedules.remove(input.id)
      else if (input.action === 'run' && input.id) runtime.schedules.tick(input.id)
      else throw new CeteError('Invalid schedule action.', 'CETE_INVALID_ARGS')
      return jsonResponse({ ok: true, ...runtime.schedules.list() })
    }),
  ]
}
