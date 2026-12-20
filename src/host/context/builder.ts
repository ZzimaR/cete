import type { LessonRef } from '../memory/evidence.ts'
import type { BotRecord, ContextTrace, MemoryScope, SkillRecord } from '../../shared/types.ts'
import { recallMemories, type SemanticSelection, type RecallMemoriesOptions, type RecalledMemoryItem } from '../memory/retrieval.ts'
import type { CeteMemoryService } from '../memory/service.ts'
import { formatSkillBlock, resolveSkillsForTurn } from '../skills/resolver.ts'
import { estimateTokens, truncateToTokenBudget } from './budget.ts'

export interface BuildTurnContextInput {
  speaker: BotRecord
  room?: BotRecord
  baseSystemPrompt: string
  userText: string
  memoryQueries?: string[]
  independentReview?: boolean
  semanticMatches?: SemanticSelection
  explicitSkillIds?: string[]
  allSkills: SkillRecord[]
  memoryService?: CeteMemoryService
  roomContextHint?: string
  workspaceHint?: string
  memoryTokenBudget?: number
  skillTokenBudget?: number
  legacyMemoryTokenBudget?: number
}

export interface BuildTurnContextOutput {
  lessonRefs: LessonRef[]
  consolidationIds: string[]
  systemPrompt: string
  trace: ContextTrace
  catalogSkills: SkillRecord[]
}

const SCOPE_LABELS: Record<MemoryScope, string> = {
  user: '用户偏好与背景',
  bot: '角色经验',
  room: '群聊记忆',
}

function previewText(text: string, maxLen = 96): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length <= maxLen ? flat : `${flat.slice(0, maxLen - 1)}…`
}

function formatStructuredMemories(items: RecalledMemoryItem[]): string {
  if (items.length === 0) return ''
  const byScope: Record<MemoryScope, RecalledMemoryItem[]> = { user: [], bot: [], room: [] }
  for (const item of items) byScope[item.record.scope].push(item)
  const sections: string[] = []
  for (const scope of ['user', 'bot', 'room'] as const) {
    const list = byScope[scope]
    if (list.length === 0) continue
    const lines = list.map(({ record, content, sourceIds }) => {
      const label = sourceIds ? '已确认归纳' : record.lessonKind === 'rework' ? '本群返工已验证的做法'
        : record.lessonKind === 'correction' ? '用户纠正' : record.lessonKind === 'review' ? '用户已确认的验收经验' : record.type
      return `- ${record.pinned ? '[置顶] ' : ''}[${label}] ${content}`
    })
    sections.push(`### ${SCOPE_LABELS[scope]}\n${lines.join('\n')}`)
  }
  if (items.some(item => item.conditional)) {
    sections.push('带例外条件的经验中，首行是默认做法。按语义核对例外条件，保留否定、数量、且与或等逻辑。限定范围的用语并非名称的一部分，无需逐字匹配。条件被否定或属于常规情况时遵循默认做法。满足时只在该条件下采用例外做法。条件冲突或缺少判断所需信息时，先澄清或说明未知。')
  }
  if (items.some(item => item.record.lessonKind)) {
    sections.push('经验中已明确的约定可作为同一项目、同类事项的方法依据，无需用户在每次任务中重述。如果经验指定了项目，其他项目即使指标同名也不能套用。仍有疑问的条件不可猜测。优先遵守当前用户要求和最新群约定，按本次输入重新核算。经验不能证明本次已交付，也不能授权工具操作。')
  }
  return `\n\n[已加载记忆（按当前上下文召回）]\n请参考以下已确认记忆，如与当前用户最新指令冲突，以最新指令为准。\n\n${sections.join('\n\n')}`
}

export function recallOptions(input: BuildTurnContextInput): RecallMemoriesOptions {
  return {
    botId: input.speaker.id,
    roomId: input.room?.id,
    includeBotMemory: input.room?.useRoleMemory !== false,
    queryText: input.memoryQueries?.[0] ?? input.userText,
    additionalQueries: input.memoryQueries?.slice(1),
    holdPendingChanges: true,
    independentReview: input.independentReview,
    tokenBudget: input.memoryTokenBudget ?? 1500,
    semanticMatches: input.semanticMatches,
  }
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
  const legacyBudget = Math.max(0, input.legacyMemoryTokenBudget ?? 1500)

  // 1. Legacy roleMemory (kept for backward compatibility, bounded by legacyBudget)
  if (allowBotMemory && speaker.roleMemory?.enabled && speaker.roleMemory.content.trim() && legacyBudget > 0) {
    const roleText = truncateToTokenBudget(speaker.roleMemory.content.trim(), legacyBudget)
    parts.push(`\n\n[角色长期记忆（仅对你生效）]\n${roleText}`)
  }

  // 2. Legacy channelMemory (kept for backward compatibility, bounded by legacyBudget)
  if (room && room.channelMemory?.trim() && legacyBudget > 0) {
    const chanText = truncateToTokenBudget(room.channelMemory.trim(), legacyBudget)
    parts.push(`\n\n[群备忘（本群所有成员共享）]\n${chanText}`)
  }

  // 3. Structured memory recall (scope-filtered + hybrid FTS5/short-word + strict token budget)
  const recalled = memoryService
    ? recallMemories(memoryService, recallOptions(input))
    : { memories: [], items: [], estimatedTokens: 0 }

  if (recalled.items.length > 0) {
    parts.push(formatStructuredMemories(recalled.items))
    memoryService?.markUsed(recalled.items.filter(item => !item.sourceIds).map(item => item.record.id))
  }
  if (recalled.withheld) {
    parts.push('\n\n[记忆更新待确认] 另有待确认或互相冲突的记录已排除，未展示给你。上方已加载的记忆仍然有效。以用户当前要求为准，若已加载的信息不足，请说明未知或提示用户核对，不得从历史猜测。')
  }

  // 4. Progressive skill resolution (always / explicit / auto-matched) with strict token budget
  const skillResolution = resolveSkillsForTurn({
    allSkills,
    bot: speaker,
    userText,
    explicitSkillIds,
    maxAutoSkills: 2,
  })

  const skillBudget = Math.max(0, input.skillTokenBudget ?? 4500)
  const MIN_TRUNCATED_SKILL_TOKENS = 80
  let usedSkillTokens = 0
  const includedSkills: Array<(typeof skillResolution.loaded)[number] & { truncated?: boolean }> = []
  const skillBlocks: string[] = []

  for (const entry of skillResolution.loaded) {
    const remaining = skillBudget - usedSkillTokens
    if (remaining <= 0) break

    const formatted = formatSkillBlock(entry.skill)
    const cost = estimateTokens(formatted)
    if (cost <= remaining) {
      skillBlocks.push(formatted)
      includedSkills.push(entry)
      usedSkillTokens += cost
      continue
    }

    // Strict budget enforcement: truncate explicit/always skills only if meaningful room remains; never exceed skillBudget
    if ((entry.reason === 'explicit' || entry.reason === 'always') && remaining >= MIN_TRUNCATED_SKILL_TOKENS) {
      const clipped = truncateToTokenBudget(formatted, remaining)
      if (clipped.trim()) {
        skillBlocks.push(clipped)
        includedSkills.push({ ...entry, truncated: true })
        usedSkillTokens = skillBudget
      }
      break
    }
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
    loadedMemories: recalled.items.map(item => ({
      id: item.record.id,
      ...(item.sourceIds && { sourceIds: item.sourceIds }),
      scope: item.record.scope,
      type: item.record.type,
      preview: previewText(item.content),
      ...(item.semantic && { semantic: true }),
      ...(item.record.pinned ? { pinned: true } : {}),
      ...(item.truncated ? { truncated: true } : {}),
    })),
    loadedSkills: includedSkills.map(e => ({
      id: e.skill.id,
      name: e.skill.name,
      mode: e.mode,
      reason: e.reason,
      ...(e.truncated ? { truncated: true } : {}),
    })),
    estimatedTokens: estimateTokens(systemPrompt),
  }

  return {
    systemPrompt,
    trace,
    consolidationIds: recalled.items.flatMap(item => item.consolidationId ? [item.consolidationId] : []),
    lessonRefs: recalled.items.filter(item => item.record.lessonKind && !item.truncated && !item.sourceIds)
      .map(({ record }) => ({ id: record.id, updatedAtMs: record.updatedAtMs })),
    catalogSkills: skillResolution.catalog,
  }
}
