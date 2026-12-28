import type {
  BotDeletePayload,
  BotSavePayload,
  CustomModelTestPayload,
  StarterPayload,
  TeamDraftRequest,
} from '@cete/contracts/requests.ts'
import { cetePaths } from '@cete/contracts/route.ts'
import type { TeamDraft, BotTeamActivityResult, PublicBotRecord } from '@cete/contracts/types.ts'
import { fetchJson } from './http.ts'

export const botsApi = {
  async listBots(): Promise<PublicBotRecord[]> {
    const res = await fetchJson<{ ok: true; bots: PublicBotRecord[] }>(cetePaths.bots)
    return res.bots
  },

  openStarter(id: StarterPayload['id']) {
    return fetchJson<{ id: string; members: { id: string; name?: string }[] }>(cetePaths.starters, {
      method: 'POST', body: JSON.stringify({ id } satisfies StarterPayload),
    })
  },

  async saveBot(payload: BotSavePayload): Promise<PublicBotRecord> {
    const res = await fetchJson<{ ok: true; bot: PublicBotRecord }>(cetePaths.botsSave, {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    return res.bot
  },

  async testCustomModel(payload: CustomModelTestPayload): Promise<{ status: 'listed' | 'unlisted' | 'unsupported'; models?: string[] }> {
    return fetchJson<{ ok: true; status: 'listed' | 'unlisted' | 'unsupported'; models?: string[] }>(cetePaths.customModelTest, {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  async deleteBot(id: string, deleteWorkspace = false): Promise<{ workspaceRemoved?: boolean }> {
    return fetchJson<{ ok: true; deletedId: string; workspaceRemoved?: boolean }>(cetePaths.botsDelete, {
      method: 'POST',
      body: JSON.stringify({ id, deleteWorkspace } satisfies BotDeletePayload),
    })
  },

  async getBotTeamActivity(botId: string, limit = 50): Promise<BotTeamActivityResult> {
    const res = await fetchJson<{ ok: true } & BotTeamActivityResult>(
      `${cetePaths.botTeamActivity}?botId=${encodeURIComponent(botId)}&limit=${limit}`,
    )
    return {
      bot: res.bot,
      items: res.items,
      total: res.total,
      hasMore: res.hasMore,
    }
  },

  async draftTeam(prompt: string, singleRole: boolean, signal: AbortSignal): Promise<TeamDraft> {
    const res = await fetchJson<{ draft: TeamDraft }>(cetePaths.teamDraft, {
      method: 'POST', body: JSON.stringify({ prompt, singleRole } satisfies TeamDraftRequest), signal,
    })
    return res.draft
  },

  async saveTeamDraft(draft: TeamDraft): Promise<PublicBotRecord[]> {
    const res = await fetchJson<{ bots: PublicBotRecord[] }>(cetePaths.teamDraftSave, {
      method: 'POST', body: JSON.stringify(draft),
    })
    return res.bots
  },

  async listHostTools(botId?: string): Promise<Array<{ name: string; description: string; source?: 'global' | 'preset'; denied?: boolean }>> {
    const qs = botId ? `?botId=${encodeURIComponent(botId)}` : ''
    const res = await fetchJson<{ tools: Array<{ name: string; description: string; source?: 'global' | 'preset'; denied?: boolean }> }>(`${cetePaths.hostTools}${qs}`)
    return res.tools
  },
}
