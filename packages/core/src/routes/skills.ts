import type { SkillDraftRequest, SkillImportPayload, SkillSavePayload } from '@cete/contracts/requests.ts'
import { notice } from '@cete/contracts/notice.ts'
import { cetePaths, type FetchRoute } from '@cete/contracts/route.ts'
import type { CeteRuntime } from '../engine.ts'
import { CeteError } from '../errors.ts'
import { exportSkillToMarkdown, parseSkillMarkdown } from '../skills/importer.ts'
import { defineRoute, jsonResponse, readJson } from './http.ts'

export function skillsRoutes(runtime: CeteRuntime): FetchRoute[] {
  const store = runtime.getStore()
  return [
    defineRoute(cetePaths.skills, { methods: ['GET'] }, async () => {
      return jsonResponse({ ok: true, skills: store.listSkills() })
    }),
    defineRoute(cetePaths.skillsSave, { methods: ['POST'] }, async req => {
      const body = await readJson<SkillSavePayload>(req)
      const saved = store.saveSkill(body)
      return jsonResponse({ ok: true, skill: saved })
    }),
    defineRoute(cetePaths.skillsDelete, { methods: ['POST'] }, async req => {
      const body = await readJson<{ id?: string }>(req)
      if (!body?.id) throw new CeteError(notice("Missing skill id."), 'CETE_INVALID_ARGS')
      const { deleted } = store.deleteSkill(body.id)
      return jsonResponse({ ok: true, deletedId: deleted.id })
    }),
    defineRoute(cetePaths.skillsDraft, { methods: ['POST'] }, async req => {
      const body = await readJson<SkillDraftRequest>(req, true)
      if (!body?.botId) throw new CeteError(notice("Missing botId."), 'CETE_INVALID_ARGS')
      const draft = await runtime.draftSkillFromConversation(body.botId, {
        sessionId: store.resolveSessionId(body.botId, body.sessionId),
        messageId: body.messageId,
        scope: body.scope,
        hint: body.hint,
        signal: req.signal,
      })
      return jsonResponse({ ok: true, draft })
    }),
    defineRoute(cetePaths.skillsRollback, { methods: ['POST'] }, async req => {
      const body = await readJson<{ id?: string; version?: number }>(req)
      if (!body?.id || typeof body.version !== 'number') {
        throw new CeteError(notice("Missing skill id or target version."), 'CETE_INVALID_ARGS')
      }
      const skill = store.rollbackSkill(body.id, body.version)
      return jsonResponse({ ok: true, skill })
    }),
    defineRoute(cetePaths.skillsImport, { methods: ['POST'] }, async req => {
      const body = await readJson<SkillImportPayload>(req)
      if (!body?.markdown?.trim()) throw new CeteError(notice("SKILL.md content is required."), 'CETE_INVALID_ARGS')
      const parsed = parseSkillMarkdown(body.markdown)
      const existing = store.getSkill(parsed.name)
      const skill = store.saveSkill({
        ...parsed,
        ...(existing && body.overwrite ? { id: existing.id } : {}),
      })
      return jsonResponse({ ok: true, skill })
    }),
    defineRoute(cetePaths.skillsExport, { methods: ['GET'] }, async req => {
      const url = new URL(req.url, 'http://localhost')
      const id = url.searchParams.get('id') || ''
      if (!id) throw new CeteError(notice("Query parameter \"id\" is required."), 'CETE_INVALID_ARGS')
      const skill = store.requireSkill(id)
      const markdown = exportSkillToMarkdown(skill)
      const safeName = skill.name.replace(/[/\\:*?"<>|\s]+/g, '-').slice(0, 60) || skill.id
      return jsonResponse({ ok: true, fileName: `${safeName}.SKILL.md`, markdown })
    }),
  ]
}
