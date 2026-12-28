import type { SkillDraftPayload, SkillDraftRequest, SkillImportPayload, SkillSavePayload } from '@cete/contracts/requests.ts'
import { cetePaths } from '@cete/contracts/route.ts'
import type { SkillRecord } from '@cete/contracts/types.ts'
import { fetchJson } from './http.ts'

export const skillsApi = {
  async listSkills(): Promise<SkillRecord[]> {
    const res = await fetchJson<{ ok: true; skills: SkillRecord[] }>(cetePaths.skills)
    return res.skills
  },

  async saveSkill(payload: SkillSavePayload): Promise<SkillRecord> {
    const res = await fetchJson<{ ok: true; skill: SkillRecord }>(cetePaths.skillsSave, {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    return res.skill
  },

  async deleteSkill(id: string): Promise<void> {
    await fetchJson<{ ok: true }>(cetePaths.skillsDelete, {
      method: 'POST',
      body: JSON.stringify({ id }),
    })
  },

  async draftSkill(payload: SkillDraftRequest, signal?: AbortSignal): Promise<SkillDraftPayload> {
    const res = await fetchJson<{ ok: true; draft: SkillDraftPayload }>(cetePaths.skillsDraft, {
      method: 'POST',
      body: JSON.stringify(payload),
      signal,
    })
    return res.draft
  },

  async rollbackSkill(id: string, version: number): Promise<SkillRecord> {
    const res = await fetchJson<{ ok: true; skill: SkillRecord }>(cetePaths.skillsRollback, {
      method: 'POST',
      body: JSON.stringify({ id, version }),
    })
    return res.skill
  },

  async importSkillMarkdown(markdown: string, overwrite = false): Promise<SkillRecord> {
    const res = await fetchJson<{ ok: true; skill: SkillRecord }>(cetePaths.skillsImport, {
      method: 'POST',
      body: JSON.stringify({ markdown, overwrite } satisfies SkillImportPayload),
    })
    return res.skill
  },

  async exportSkillMarkdown(id: string): Promise<{ fileName: string; markdown: string }> {
    return fetchJson<{ fileName: string; markdown: string }>(
      `${cetePaths.skillsExport}?id=${encodeURIComponent(id)}`,
    )
  },
}
