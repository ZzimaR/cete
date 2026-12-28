import type { SkillSavePayload as SaveSkillInput } from '@cete/contracts/requests.ts'
import { readRepairable } from '../storage/damaged.ts'
import { atomicWriteJson, withStoreLock } from '../persistence.ts'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { BotRecord, SkillInput, SkillRecord, SkillSource, SkillVersionSnapshot } from '@cete/contracts/types.ts'
import { CeteError } from '../errors.ts'

const MAX_SKILL_INSTRUCTIONS_CHARS = 24_000

/** Keep skill revisions and removal of roster bindings under the same store lock. */
export class SkillStore {
  private readonly dir: string
  private readonly skillsFile: string
  private readonly botsFile: string
  private readonly listBots: () => BotRecord[]

  constructor(dir: string, botsFile: string, listBots: () => BotRecord[]) {
    this.dir = dir
    this.skillsFile = join(dir, 'skills.json')
    this.botsFile = botsFile
    this.listBots = listBots
  }

  listSkills(): SkillRecord[] {
    const raw = readRepairable<SkillRecord[]>(this.dir, 'skills', this.skillsFile, [], () => [])
    return (Array.isArray(raw) ? raw : []).sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0))
  }

  getSkill(idOrName: string): SkillRecord | undefined {
    const wanted = String(idOrName || '').trim()
    if (!wanted) return undefined
    const skills = this.listSkills()
    const exact = skills.find(s => s.id === wanted || s.name === wanted)
    if (exact) return exact
    const lower = wanted.toLowerCase()
    return skills.find(s => s.name.toLowerCase() === lower)
  }

  requireSkill(idOrName: string): SkillRecord {
    const skill = this.getSkill(idOrName)
    if (!skill) {
      throw new CeteError(`Skill "${idOrName}" not found.`, 'CETE_NOT_FOUND')
    }
    return skill
  }

  saveSkill(input: SaveSkillInput): SkillRecord {
    return withStoreLock(this.dir, () => {
      const name = String(input.name || '').trim()
      if (!name) throw new CeteError('Skill name is required.', 'CETE_INVALID_ARGS')
      if (name.length > 80) throw new CeteError('Skill name must be 80 characters or fewer.', 'CETE_INVALID_ARGS')

      const description = String(input.description ?? '').trim()
      if (description.length > 200) {
        throw new CeteError('Skill description must be 200 characters or fewer.', 'CETE_INVALID_ARGS')
      }

      const instructions = String(input.instructions ?? '').trim()
      if (!instructions) throw new CeteError('Skill instructions are required.', 'CETE_INVALID_ARGS')
      if (instructions.length > MAX_SKILL_INSTRUCTIONS_CHARS) {
        throw new CeteError(
          `Skill instructions must be ${MAX_SKILL_INSTRUCTIONS_CHARS} characters or fewer.`,
          'CETE_INVALID_ARGS',
        )
      }

      const skills = this.listSkills()
      const existingIdx = input.id ? skills.findIndex(s => s.id === input.id) : -1
      const existing = existingIdx >= 0 ? skills[existingIdx] : undefined

      const duplicate = skills.find(s => s.name.toLowerCase() === name.toLowerCase() && s.id !== existing?.id)
      if (duplicate) {
        throw new CeteError(`A skill named "${name}" already exists.`, 'CETE_INVALID_ARGS')
      }

      const now = Date.now()
      const cleanList = (arr: unknown, maxItems = 24, maxLen = 120): string[] | undefined => {
        if (!Array.isArray(arr)) return undefined
        const out = [...new Set(arr.map(x => String(x ?? '').trim().slice(0, maxLen)).filter(Boolean))].slice(0, maxItems)
        return out.length > 0 ? out : undefined
      }
      const cleanInputs = (arr: unknown): SkillInput[] | undefined => {
        if (!Array.isArray(arr)) return undefined
        const out: SkillInput[] = []
        for (const item of arr) {
          if (!item || typeof item !== 'object') continue
          const nameVal = String((item as SkillInput).name ?? '').trim().slice(0, 80)
          if (!nameVal) continue
          const descVal = String((item as SkillInput).description ?? '').trim().slice(0, 200)
          out.push({
            name: nameVal,
            ...(descVal ? { description: descVal } : {}),
            ...((item as SkillInput).required ? { required: true } : {}),
          })
          if (out.length >= 16) break
        }
        return out.length > 0 ? out : undefined
      }
      const triggers = input.triggers !== undefined ? cleanList(input.triggers) : existing?.triggers
      const tags = input.tags !== undefined ? cleanList(input.tags, 16, 40) : existing?.tags
      const inputs = input.inputs !== undefined ? cleanInputs(input.inputs) : existing?.inputs
      const outputFormat = input.outputFormat !== undefined
        ? (String(input.outputFormat).trim().slice(0, 4000) || undefined)
        : existing?.outputFormat
      const validation = input.validation !== undefined ? cleanList(input.validation, 16, 240) : existing?.validation
      const requiredTools = input.requiredTools !== undefined ? cleanList(input.requiredTools, 16, 80) : existing?.requiredTools
      const source: SkillSource = input.source ?? existing?.source ?? 'manual'
      const version = existing ? (existing.version ?? 1) + 1 : 1
      let history: SkillVersionSnapshot[] | undefined = existing?.history ? [...existing.history] : undefined
      if (existing) {
        const snapshot: SkillVersionSnapshot = {
          version: existing.version ?? 1,
          name: existing.name,
          description: existing.description,
          instructions: existing.instructions,
          ...(existing.triggers ? { triggers: existing.triggers } : {}),
          ...(existing.tags ? { tags: existing.tags } : {}),
          ...(existing.inputs ? { inputs: existing.inputs } : {}),
          ...(existing.outputFormat ? { outputFormat: existing.outputFormat } : {}),
          ...(existing.validation ? { validation: existing.validation } : {}),
          ...(existing.requiredTools ? { requiredTools: existing.requiredTools } : {}),
          savedAtMs: existing.updatedAtMs,
        }
        history = [snapshot, ...(history ?? [])].slice(0, 10)
      }

      const saved: SkillRecord = {
        id: existing?.id ?? `skill-${randomUUID().slice(0, 8)}`,
        name,
        description,
        instructions,
        ...(triggers ? { triggers } : {}),
        ...(tags ? { tags } : {}),
        ...(inputs ? { inputs } : {}),
        ...(outputFormat ? { outputFormat } : {}),
        ...(validation ? { validation } : {}),
        ...(requiredTools ? { requiredTools } : {}),
        version,
        source,
        ...(history && history.length > 0 ? { history } : {}),
        createdAtMs: existing?.createdAtMs ?? now,
        updatedAtMs: now,
      }

      if (existingIdx >= 0) {
        skills[existingIdx] = saved
      } else {
        skills.unshift(saved)
      }
      atomicWriteJson(this.skillsFile, skills)
      return saved
    })
  }

  rollbackSkill(idOrName: string, targetVersion: number): SkillRecord {
    const existing = this.requireSkill(idOrName)
    const snap = (existing.history ?? []).find(h => h.version === targetVersion)
    if (!snap) {
      throw new CeteError(`Skill "${existing.name}" does not have saved version v${targetVersion}.`, 'CETE_NOT_FOUND')
    }
    return this.saveSkill({
      id: existing.id,
      name: snap.name,
      description: snap.description,
      instructions: snap.instructions,
      triggers: snap.triggers ?? [],
      tags: snap.tags ?? [],
      inputs: snap.inputs ?? [],
      outputFormat: snap.outputFormat ?? '',
      validation: snap.validation ?? [],
      requiredTools: snap.requiredTools ?? [],
      source: existing.source ?? 'manual',
    })
  }

  deleteSkill(idOrName: string): { deleted: SkillRecord } {
    return withStoreLock(this.dir, () => {
      const target = this.requireSkill(idOrName)
      const remaining = this.listSkills().filter(s => s.id !== target.id)
      atomicWriteJson(this.skillsFile, remaining)

      // Remove deleted skill from all bots' skillIds and skillBindings
      const bots = this.listBots()
      let botsChanged = false
      const updatedBots = bots.map((b) => {
        const hasInIds = Boolean(b.skillIds?.includes(target.id))
        const hasInBindings = Boolean(b.skillBindings?.some(sb => sb.skillId === target.id))
        if (hasInIds || hasInBindings) {
          botsChanged = true
          const next: BotRecord = { ...b }
          const nextIds = (b.skillIds ?? []).filter(sid => sid !== target.id)
          if (nextIds.length > 0) next.skillIds = nextIds
          else delete next.skillIds
          const nextBindings = (b.skillBindings ?? []).filter(sb => sb.skillId !== target.id)
          if (nextBindings.length > 0) next.skillBindings = nextBindings
          else delete next.skillBindings
          return next
        }
        return b
      })
      if (botsChanged) atomicWriteJson(this.botsFile, updatedBots)
      return { deleted: target }
    })
  }
}
