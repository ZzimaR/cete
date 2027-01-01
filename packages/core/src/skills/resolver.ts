import type { BotRecord, ContextTraceSkillItem, SkillBinding, SkillLoadMode, SkillRecord } from '@cete/contracts/types.ts'
import { extractSearchTerms } from '../memory/recall/retrieval.ts'

export interface ResolvedSkillEntry {
  skill: SkillRecord
  mode: SkillLoadMode
  reason: ContextTraceSkillItem['reason']
}

export interface ResolveSkillsResult {
  loaded: ResolvedSkillEntry[]
  catalog: SkillRecord[]
}

/**
 * Normalize a bot's skill bindings while staying backward-compatible with legacy `skillIds`.
 * Legacy `skillIds` without explicit `skillBindings` entries default to `mode: 'always'`.
 */
export function normalizeSkillBindings(bot: Pick<BotRecord, 'skillIds' | 'skillBindings'>): SkillBinding[] {
  const byId = new Map<string, SkillLoadMode>()
  for (const id of bot.skillIds ?? []) {
    const clean = String(id ?? '').trim()
    if (clean) byId.set(clean, 'always')
  }
  for (const b of bot.skillBindings ?? []) {
    const clean = String(b?.skillId ?? '').trim()
    if (!clean) continue
    const mode: SkillLoadMode = b.mode === 'always' || b.mode === 'manual' ? b.mode : 'auto'
    byId.set(clean, mode)
  }
  return [...byId.entries()].map(([skillId, mode]) => ({ skillId, mode }))
}

function scoreSkillMatch(skill: SkillRecord, queryLower: string, allTerms: string[]): number {
  if (!queryLower) return 0
  let score = 0
  const nameLower = skill.name.toLowerCase()
  const descLower = (skill.description ?? '').toLowerCase()
  const triggers = (skill.triggers ?? []).map(t => t.toLowerCase()).filter(Boolean)
  const tags = (skill.tags ?? []).map(t => t.toLowerCase()).filter(Boolean)

  // Direct name or trigger containment in user query
  if (nameLower.length >= 2 && queryLower.includes(nameLower)) score += 6
  for (const tr of triggers) {
    if (tr.length >= 2 && queryLower.includes(tr)) score += 5
  }
  for (const tag of tags) {
    if (tag.length >= 2 && queryLower.includes(tag)) score += 3
  }

  // Term overlap against name, triggers, tags, description
  for (const term of allTerms) {
    if (term.length < 2) continue
    if (nameLower.includes(term)) score += 2
    if (triggers.some(tr => tr.includes(term))) score += 2
    if (tags.some(tag => tag === term || tag.includes(term))) score += 1.5
    if (descLower.includes(term)) score += 1
  }
  return score
}

/**
 * Resolve which skills should be loaded in full for this turn, and which remain as a compact catalog.
 */
export function resolveSkillsForTurn(options: {
  allSkills: SkillRecord[]
  bot: Pick<BotRecord, 'skillIds' | 'skillBindings'>
  userText: string
  explicitSkillIds?: string[]
  maxAutoSkills?: number
}): ResolveSkillsResult {
  const byId = new Map(options.allSkills.map(s => [s.id, s]))
  const bindings = normalizeSkillBindings(options.bot)
  const bindingById = new Map(bindings.map(b => [b.skillId, b.mode]))

  const loadedMap = new Map<string, ResolvedSkillEntry>()

  // 1. Explicit /skill invocations (can invoke any skill in library)
  for (const sid of options.explicitSkillIds ?? []) {
    const skill = byId.get(sid)
    if (!skill) continue
    const mode = bindingById.get(sid) ?? 'manual'
    loadedMap.set(sid, { skill, mode, reason: 'explicit' })
  }

  // 2. Always-enabled bound skills
  for (const binding of bindings) {
    if (binding.mode !== 'always') continue
    if (loadedMap.has(binding.skillId)) continue
    const skill = byId.get(binding.skillId)
    if (skill) loadedMap.set(skill.id, { skill, mode: 'always', reason: 'always' })
  }

  // 3. Auto-matched bound skills
  const maxAuto = options.maxAutoSkills ?? 2
  const queryLower = String(options.userText ?? '').trim().toLowerCase()
  const { allTerms } = extractSearchTerms(queryLower)
  if (queryLower && maxAuto > 0) {
    const candidates: Array<{ skill: SkillRecord; score: number }> = []
    for (const binding of bindings) {
      if (binding.mode !== 'auto') continue
      if (loadedMap.has(binding.skillId)) continue
      const skill = byId.get(binding.skillId)
      if (!skill) continue
      const score = scoreSkillMatch(skill, queryLower, allTerms)
      if (score >= 2) candidates.push({ skill, score })
    }
    candidates.sort((a, b) => b.score - a.score || b.skill.updatedAtMs - a.skill.updatedAtMs)
    for (const item of candidates.slice(0, maxAuto)) {
      loadedMap.set(item.skill.id, { skill: item.skill, mode: 'auto', reason: 'matched' })
    }
  }

  // 4. Remaining bound skills form a compact catalog (name + description only)
  const catalog: SkillRecord[] = []
  for (const binding of bindings) {
    if (loadedMap.has(binding.skillId)) continue
    const skill = byId.get(binding.skillId)
    if (skill) catalog.push(skill)
  }

  return {
    loaded: [...loadedMap.values()],
    catalog,
  }
}

export function formatSkillBlock(skill: SkillRecord): string {
  const lines: string[] = [
    skill.description ? `### ${skill.name} — ${skill.description}` : `### ${skill.name}`,
  ]
  if (skill.inputs && skill.inputs.length > 0) {
    lines.push('**Inputs**: ' + skill.inputs.map(i => `${i.name}${i.required ? ' (required)' : ''}${i.description ? `: ${i.description}` : ''}`).join('; '))
  }
  lines.push(skill.instructions.trim())
  if (skill.outputFormat?.trim()) {
    lines.push(`**Output format**:\n${skill.outputFormat.trim()}`)
  }
  if (skill.validation && skill.validation.length > 0) {
    lines.push('**Checks**:\n' + skill.validation.map(v => `- ${v}`).join('\n'))
  }
  return lines.join('\n')
}
