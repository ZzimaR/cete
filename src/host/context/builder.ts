import type { BotRecord, ContextTrace, MemoryRecord, MemoryScope, SkillRecord } from '../../shared/types.ts'
import { recallMemories } from '../memory/retrieval.ts'
import type { CeteMemoryService } from '../memory/service.ts'
import { formatSkillBlock, resolveSkillsForTurn } from '../skills/resolver.ts'
import { estimateTokens, truncateToTokenBudget } from './budget.ts'

export interface BuildTurnContextInput {
  speaker: BotRecord
  room?: BotRecord
  baseSystemPrompt: string
  userText: string
  explicitSkillIds?: string[]
  allSkills: SkillRecord[]
  memoryService?: CeteMemoryService
  roomContextHint?: string
  workspaceHint?: string
  memoryTokenBudget?: number
  skillTokenBudget?: number
}

export interface BuildTurnContextOutput {
  systemPrompt: string
  trace: ContextTrace
  catalogSkills: SkillRecord[]
}

const SCOPE_LABELS: Record<MemoryScope, string> = {
  user: '用户偏好与背景',
  bot: '角色经验',
  room: '项目记忆',
}

function previewText(text: string, maxLen = 96): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length <= maxLen ? flat : `${flat.slice(0, maxLen - 1)}…`
}

function formatStructuredMemories(memories: MemoryRecord[]): string {
  if (memories.length === 0) return ''
  const byScope: Record<MemoryScope, MemoryRecord[]> = { user: [], bot: [], room: [] }
  for (const m of memories) byScope[m.scope].push(m)
  const sections: string[] = []
  for (const scope of ['user', 'bot', 'room'] as const) {
    const list = byScope[scope]
    if (list.length === 0) continue
    const lines = list.map(m => `- ${m.pinned ? '[置顶] ' : ''}[${m.type}] ${m.content}`)
    sections.push(`### ${SCOPE_LABELS[scope]}\n${lines.join('\n')}`)
  }
  return `\n\n[已加载记忆（按当前上下文召回）]\n请参考以下已确认记忆，如与当前用户最新指令冲突，以最新指令为准。\n\n${sections.join('\n\n')}`
}

/**
 * Unified Context Builder for DM, Room, cete_dm, and Scheduled runs.
 * Handles:
 * - Role persona
 * - Legacy roleMemory & channelMemory (backward compatible, respecting room.useRoleMemory)
 * - Scoped hybrid memory recall with token budget
 * - Progressive skill loading (always / explicit / auto-matched + compact catalog)
 * - ContextTrace generation
 */
export function buildTurnContext(input: BuildTurnContextInput): BuildTurnContextOutput {
  const { speaker, room, baseSystemPrompt, userText, explicitSkillIds, allSkills, memoryService } = input
  const allowBotMemory = room ? room.useRoleMemory !== false : true

  const parts: string[] = [baseSystemPrompt]

  // 1. Legacy roleMemory (kept for backward compatibility)
  if (allowBotMemory && speaker.roleMemory?.enabled && speaker.roleMemory.content.trim()) {
    parts.push(`\n\n[角色长期记忆（仅对你生效）]\n${speaker.roleMemory.content.trim()}`)
  }

  // 2. Legacy channelMemory (kept for backward compatibility)
  if (room && room.channelMemory?.trim()) {
    parts.push(`\n\n[项目备忘（本频道所有成员共享）]\n${room.channelMemory.trim()}`)
  }

  // 3. Structured memory recall (scope-filtered + hybrid FTS5/short-word + token budget)
  const recalled = memoryService
    ? recallMemories(memoryService, {
        botId: speaker.id,
        roomId: room?.id,
        includeBotMemory: allowBotMemory,
        queryText: userText,
        tokenBudget: input.memoryTokenBudget ?? 1500,
      })
    : { memories: [], estimatedTokens: 0 }

  if (recalled.memories.length > 0) {
    parts.push(formatStructuredMemories(recalled.memories))
    memoryService?.markUsed(recalled.memories.map(m => m.id))
  }

  // 4. Progressive skill resolution (always / explicit / auto-matched)
  const skillResolution = resolveSkillsForTurn({
    allSkills,
    bot: speaker,
    userText,
    explicitSkillIds,
    maxAutoSkills: 2,
  })

  const skillBudget = input.skillTokenBudget ?? 4500
  let usedSkillTokens = 0
  const includedSkills: typeof skillResolution.loaded = []
  const skillBlocks: string[] = []

  for (const entry of skillResolution.loaded) {
    const formatted = formatSkillBlock(entry.skill)
    const cost = estimateTokens(formatted)
    if (includedSkills.length > 0 && usedSkillTokens + cost > skillBudget) {
      // Explicit and always skills get truncated rather than silently dropped
      if (entry.reason === 'explicit' || entry.reason === 'always') {
        const remaining = Math.max(200, skillBudget - usedSkillTokens)
        skillBlocks.push(truncateToTokenBudget(formatted, remaining))
        includedSkills.push(entry)
        usedSkillTokens = skillBudget
      }
      continue
    }
    skillBlocks.push(formatted)
    includedSkills.push(entry)
    usedSkillTokens += cost
  }

  if (skillBlocks.length > 0) {
    parts.push(
      `\n\n[Assigned Private Skills (Instruction-Only)]\nFollow these skill instructions when relevant. These skills are instruction-only and do not bypass native DSH tool or approval policies.\n\n${skillBlocks.join('\n\n')}`,
    )
  }

  // Compact catalog of remaining bound skills (for Agent mode awareness)
  if (speaker.mode === 'agent' && skillResolution.catalog.length > 0) {
    const catalogLines = skillResolution.catalog.map(s =>
      `- ${s.name}${s.description ? `: ${s.description}` : ''}`,
    )
    parts.push(
      `\n\n[其他可用技能目录（按需加载）]\n以下技能已绑定到你但本轮未展开全文：\n${catalogLines.join('\n')}`,
    )
  }

  // 5. Room & workspace hints
  if (input.roomContextHint) parts.push(input.roomContextHint)
  if (input.workspaceHint) parts.push(input.workspaceHint)

  const systemPrompt = parts.join('')
  const trace: ContextTrace = {
    loadedMemories: recalled.memories.map(m => ({
      id: m.id,
      scope: m.scope,
      type: m.type,
      preview: previewText(m.content),
      ...(m.pinned ? { pinned: true } : {}),
    })),
    loadedSkills: includedSkills.map(e => ({
      id: e.skill.id,
      name: e.skill.name,
      mode: e.mode,
      reason: e.reason,
    })),
    estimatedTokens: estimateTokens(systemPrompt),
  }

  return {
    systemPrompt,
    trace,
    catalogSkills: skillResolution.catalog,
  }
}
