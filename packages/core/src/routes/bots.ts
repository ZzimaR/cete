import type {
  BotDeletePayload,
  BotSavePayload,
  CustomModelTestPayload,
  StarterPayload,
  TeamDraftRequest,
} from '@cete/contracts/requests.ts'
import { cetePaths, type FetchRoute } from '@cete/contracts/route.ts'
import type { TeamDraft } from '@cete/contracts/types.ts'
import { testCustomModelEndpoint } from '../custom-model.ts'
import type { CeteRuntime } from '../engine.ts'
import { CeteError } from '../errors.ts'
import { toPublicBot } from '../store.ts'
import { defineRoute, jsonResponse, readJson } from './http.ts'

export function botsRoutes(runtime: CeteRuntime): FetchRoute[] {
  const store = runtime.getStore()
  return [
    defineRoute(cetePaths.starters, { methods: ['POST'] }, async req => {
      const body = await readJson<StarterPayload>(req)
      const bot = store.openStarter(body?.id)
      const names = new Map(store.listBots().map(member => [member.id, member.name]))
      return jsonResponse({ id: bot.id, members: bot.memberIds.map(id => ({ id, name: names.get(id) })) })
    }),
    defineRoute(cetePaths.bots, { methods: ['GET'] }, async () => {
      return jsonResponse({ ok: true, bots: store.listPublicBots() })
    }),
    defineRoute(cetePaths.teamDraft, { methods: ['POST'] }, async req => {
      const body = await readJson<TeamDraftRequest>(req)
      return jsonResponse({ ok: true, draft: await runtime.draftTeam(String(body.prompt ?? ''), body.singleRole === true, req.signal) })
    }),
    defineRoute(cetePaths.teamDraftSave, { methods: ['POST'] }, async req => {
      const saved = store.saveTeamDraft(await readJson<TeamDraft>(req))
      return jsonResponse({ ok: true, bots: saved.map(bot => toPublicBot(bot)) })
    }),
    defineRoute(cetePaths.hostTools, { methods: ['GET'] }, async req => {
      const botId = new URL(req.url).searchParams.get('botId') ?? undefined
      return jsonResponse({ ok: true, tools: await runtime.listEffectiveHostTools(botId) })
    }),
    defineRoute(cetePaths.botsSave, { methods: ['POST'] }, async req => {
      const body = await readJson<BotSavePayload>(req)
      if (body.permissionPreset != null && !runtime.getPermissionPresets().includes(body.permissionPreset)) {
        throw new CeteError('当前 DSH 不支持所选执行权限，请刷新后重新选择。', 'CETE_INVALID_ARGS')
      }
      const saved = store.saveBot(body)
      return jsonResponse({ ok: true, bot: toPublicBot(saved) })
    }),
    defineRoute(cetePaths.customModelTest, { methods: ['POST'] }, async req => {
      if (runtime.desktop) {
        throw new CeteError('请在桌面设置中配置模型服务商。', 'CETE_INVALID_ARGS')
      }
      const body = await readJson<CustomModelTestPayload>(req)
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
    defineRoute(cetePaths.botsDelete, { methods: ['POST'] }, async req => {
      const body = await readJson<BotDeletePayload>(req)
      if (!body?.id) throw new CeteError('Missing bot id.', 'CETE_INVALID_ARGS')
      const { deleted, workspaceRemoved, archivedMemories } = runtime.deleteBot(body.id, body.deleteWorkspace === true)
      return jsonResponse({ ok: true, deletedId: deleted.id, workspaceRemoved, archivedMemories })
    }),
    defineRoute(cetePaths.botTeamActivity, { methods: ['GET'] }, async req => {
      const url = new URL(req.url)
      const botId = url.searchParams.get('botId') || ''
      if (!botId) throw new CeteError('Query parameter "botId" is required.', 'CETE_INVALID_ARGS')
      const limitParam = url.searchParams.get('limit')
      const limit = limitParam ? Number(limitParam) : 50
      const { bot, items, total, hasMore } = store.getBotTeamActivity(botId, { limit })
      return jsonResponse({ ok: true, bot: toPublicBot(bot), items, total, hasMore })
    }),
  ]
}
