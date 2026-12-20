import type { Context } from '@deepseek-ai/cordis'
import type { BotRecord, CompactionSummary, MessageRecord } from '../../shared/types.ts'
import type { ResolvedCeteConfig } from '../config.ts'
import { CeteError } from '../errors.ts'
import {
  buildMemoryExtractionPrompt,
  MEMORY_EXTRACTION_SYSTEM_PROMPT,
  parseExtractionSuggestions,
  redactSecrets,
  shouldAttemptMemoryExtraction,
} from '../memory/extraction.ts'
import { recallMemories } from '../memory/retrieval.ts'
import type { CeteMemoryService } from '../memory/service.ts'
import { resolveModelRoute } from '../model-routing.ts'
import { buildSkillDraftPrompt, parseSkillDraft, SKILL_DRAFT_SYSTEM_PROMPT, type SkillDraft } from '../skills/generator.ts'
import type { CeteStore } from '../store.ts'
import { checkpointTranscript } from './history.ts'
import { estimateTokens, textBudget } from './budget.ts'
import { runCustomOpenAiTurn } from '../turns/custom-openai.ts'
import type { DshChatRunner } from '../turns/dsh-chat.ts'
import { combineSignals } from '../watchdog.ts'

export class ConversationMaintenance {
  private readonly extractingCounts = new Map<string, number>()

  constructor(
    private readonly ctx: Context,
    private readonly store: CeteStore,
    private readonly memory: CeteMemoryService,
    private readonly chatRunner: DshChatRunner,
    private readonly usage: import('../usage.ts').UsageLedger,
    private readonly getConfig: () => ResolvedCeteConfig,
    private readonly isDisposed: () => boolean,
  ) {}

  isExtractingMemories(conversationId: string): boolean {
    return (this.extractingCounts.get(conversationId) ?? 0) > 0
  }

  /**
   * Asynchronously extract durable memory suggestions (ADD / UPDATE / MERGE / ARCHIVE)
   * after a conversation run finishes. Runs once per run (aggregated for rooms),
   * respects memoryWritePolicy & backgroundModelMode, and never throws to callers.
   */
  async extractMemoriesForRun(
    target: BotRecord,
    userMessage: MessageRecord,
    replies: MessageRecord[],
    options?: { force?: boolean; signal?: AbortSignal },
  ): Promise<number> {
    if (this.isDisposed()) return 0
    const cfg = this.getConfig()
    if (cfg.backgroundModelMode === 'off' || cfg.memoryWritePolicy === 'manual') return 0
    const doneReplies = replies.filter(r => r.status === 'done' && r.text.trim())
    if (doneReplies.length === 0) return 0
    if (!options?.force && !shouldAttemptMemoryExtraction(userMessage.text, doneReplies)) return 0

    this.extractingCounts.set(target.id, (this.extractingCounts.get(target.id) ?? 0) + 1)
    try {
      const primaryBot = target.kind === 'bot'
        ? target
        : (this.store.getBot(doneReplies[0]!.senderId ?? '') ?? { modelConfig: { source: 'dsh' as const } })
      const routeBot: Pick<BotRecord, 'modelConfig'> = cfg.backgroundModelMode === 'dsh_default'
        ? { modelConfig: { source: 'dsh', maxTokens: 1200 } }
        : cfg.backgroundModelMode === 'custom' && (cfg.backgroundProvider || cfg.backgroundModel)
          ? { modelConfig: { source: 'dsh', provider: cfg.backgroundProvider, model: cfg.backgroundModel, maxTokens: 1200 } }
          : { modelConfig: { ...primaryBot.modelConfig, maxTokens: 1200 } }

      const route = await resolveModelRoute(this.ctx, routeBot, cfg)
      route.meter = this.usage.meter(route, { kind: 'memory', room: target.kind === 'room' ? target.id : undefined, bot: target.kind === 'bot' ? target.id : doneReplies[0]?.senderId })
      if (this.isDisposed()) return 0

      const botIdForScope = target.kind === 'bot' ? target.id : (doneReplies[0]!.senderId ?? target.id)
      const allowBotScope = target.kind === 'room' ? target.useRoleMemory !== false : true
      const existing = recallMemories(this.memory, {
        botId: botIdForScope,
        roomId: target.kind === 'room' ? target.id : undefined,
        includeBotMemory: allowBotScope,
        queryText: userMessage.text,
        maxRegular: 16,
        maxPinned: 8,
        tokenBudget: 2400,
      }).memories
      const existingById = new Map(existing.map(m => [m.id, m]))

      const prompt = buildMemoryExtractionPrompt({
        isRoom: target.kind === 'room',
        allowBotScope,
        conversationName: target.name,
        userText: userMessage.text,
        replies: doneReplies,
        existingMemories: existing,
      })

      const { controller, cleanup } = combineSignals(options?.signal, 45_000)
      let rawText = ''
      try {
        const out = route.source === 'custom'
          ? await runCustomOpenAiTurn(this.store, route, MEMORY_EXTRACTION_SYSTEM_PROMPT, [{ role: 'user', content: prompt }], controller.signal)
          : await this.chatRunner.run(route, MEMORY_EXTRACTION_SYSTEM_PROMPT, [{ role: 'user', content: prompt }], controller.signal)
        rawText = out.text
      } finally {
        cleanup()
      }

      if (this.isDisposed() || !rawText.trim()) return 0

      const allowedScopes = new Set<'user' | 'bot' | 'room'>(
        target.kind === 'room'
          ? (allowBotScope ? ['user', 'room', 'bot'] : ['user', 'room'])
          : ['user', 'bot'],
      )
      const suggestions = parseExtractionSuggestions(rawText, existingById, allowedScopes)
      let createdCount = 0
      for (const s of suggestions) {
        if (this.isDisposed()) break
        const scopeId = s.scope === 'user'
          ? undefined
          : s.scope === 'room'
            ? target.id
            : botIdForScope
        if (s.action === 'add' && this.memory.hasSimilarPendingOrActive(s.scope, scopeId, s.content)) {
          continue
        }
        const autoSaveAdd = cfg.memoryWritePolicy === 'auto' && s.action === 'add'
        this.memory.create({
          scope: s.scope,
          scopeId,
          type: s.type,
          content: s.content,
          tags: s.tags,
          importance: s.importance,
          status: autoSaveAdd ? 'active' : 'pending',
          ...(!autoSaveAdd ? {
            suggestedAction: s.action,
            targetMemoryId: s.targetMemoryId,
            previousContent: s.previousContent,
            dmOnly: s.targetMemoryId ? existingById.get(s.targetMemoryId)?.dmOnly : undefined,
          } : {}),
          sourceMessageId: doneReplies.at(-1)?.id ?? userMessage.id,
          sourceConversationId: target.id,
        })
        createdCount++
      }
      return createdCount
    } catch {
      // Background extraction must never disrupt the main conversation
      return 0
    } finally {
      const next = (this.extractingCounts.get(target.id) ?? 1) - 1
      if (next <= 0) this.extractingCounts.delete(target.id)
      else this.extractingCounts.set(target.id, next)
    }
  }

  async draftSkillFromConversation(
    botId: string,
    options?: { messageId?: string; scope?: 'turn' | 'recent3'; hint?: string; signal?: AbortSignal },
  ): Promise<SkillDraft> {
    const target = this.store.requireBot(botId)
    const cfg = this.getConfig()
    if (cfg.backgroundModelMode === 'off') {
      throw new CeteError('后台生成功能已关闭，请在设置中调整「后台模型策略」后再试。', 'CETE_INVALID_ARGS')
    }

    let messages: MessageRecord[]
    if (options?.messageId) {
      const around = this.store.getMessagesAround(target.id, options.messageId, 60)
      if (!around || around.length === 0) {
        throw new CeteError('未找到指定的历史消息（可能已被删除或清理），请刷新后重试。', 'CETE_NOT_FOUND')
      }
      messages = around
    } else {
      messages = this.store.getMessages(target.id, { limit: 60 })
      if (messages.length === 0) {
        throw new CeteError('当前会话暂无消息，无法生成技能草稿。', 'CETE_INVALID_ARGS')
      }
    }

    const scope = options?.scope === 'recent3' ? 'recent3' : 'turn'
    const safeEnd = messages.length - 1

    // Walk back 1 user turn (scope === 'turn') or 3 user turns (scope === 'recent3')
    const neededUserTurns = scope === 'recent3' ? 3 : 1
    let userTurnsSeen = 0
    let startIdx = safeEnd
    for (let i = safeEnd; i >= 0; i -= 1) {
      startIdx = i
      if (messages[i]!.role === 'user') {
        userTurnsSeen += 1
        if (userTurnsSeen >= neededUserTurns) break
      }
    }
    const slice = messages.slice(startIdx, safeEnd + 1)

    // In follow_bot mode for a Room, prefer the speaker bot of the target message (or first room member)
    // so conversations using a custom/local model stay on that model instead of silently falling back to DSH default.
    const speakerBot = target.kind === 'bot'
      ? target
      : (() => {
          const anchor = messages[safeEnd]
          if (anchor?.senderId) {
            const bySpeaker = this.store.getBot(anchor.senderId)
            if (bySpeaker?.kind === 'bot') return bySpeaker
          }
          for (const mid of target.memberIds) {
            const m = this.store.getBot(mid)
            if (m?.kind === 'bot') return m
          }
          return { modelConfig: { source: 'dsh' as const, maxTokens: 2000 } }
        })()

    const routeBot: Pick<BotRecord, 'modelConfig'> = cfg.backgroundModelMode === 'dsh_default'
      ? { modelConfig: { source: 'dsh', maxTokens: 2000 } }
      : cfg.backgroundModelMode === 'custom' && (cfg.backgroundProvider || cfg.backgroundModel)
        ? { modelConfig: { source: 'dsh', provider: cfg.backgroundProvider, model: cfg.backgroundModel, maxTokens: 2000 } }
        : { modelConfig: { ...speakerBot.modelConfig, maxTokens: 2000 } }

    const route = await resolveModelRoute(this.ctx, routeBot, cfg)
    route.meter = this.usage.meter(route, { kind: 'skill', room: target.kind === 'room' ? target.id : undefined, bot: 'id' in speakerBot ? speakerBot.id : undefined })
    const { controller, cleanup } = combineSignals(options?.signal, Math.min(cfg.defaultTimeoutSec, 120) * 1000)
    try {
      const prompt = buildSkillDraftPrompt(slice, options?.hint)
      const out = route.source === 'custom'
        ? await runCustomOpenAiTurn(this.store, route, SKILL_DRAFT_SYSTEM_PROMPT, [{ role: 'user', content: prompt }], controller.signal)
        : await this.chatRunner.run(route, SKILL_DRAFT_SYSTEM_PROMPT, [{ role: 'user', content: prompt }], controller.signal)
      return parseSkillDraft(out.text)
    } finally {
      cleanup()
    }
  }

  /**
   * Compact older conversation history into a rolling structured checkpoint summary.
   * Keeps the most recent `keepRecent` messages verbatim and folds older messages into `compaction.json`.
   */
  async compactHistory(
    botIdOrName: string,
    options?: { keepRecent?: number; signal?: AbortSignal; beforeSeq?: number },
  ): Promise<{ compaction: CompactionSummary | null; summarizedNow: number }> {
    const target = this.store.requireBot(botIdOrName)
    const cfg = this.getConfig()
    const maxRecent = options?.beforeSeq === undefined ? 40 : cfg.maxHistoryMessages
    const keepRecent = Math.min(Math.max(Math.round(Number(options?.keepRecent ?? 8) || 8), 2), maxRecent)
    const { revision, existing, candidates } = this.store.getCompactionWindow(target.id, keepRecent, options?.beforeSeq)
    if (candidates.length === 0) {
      return { compaction: existing, summarizedNow: 0 }
    }

    const routeBot = target.kind === 'room'
      ? (this.store.getBot(target.memberIds[0] ?? '') ?? target)
      : target
    const route = await resolveModelRoute(this.ctx, routeBot, cfg)
    const available = textBudget(route)
    const previous = redactSecrets(existing?.summary ?? '')
    const transcriptBudget = available === undefined ? 24_000
      : Math.min(24_000, Math.floor((available - estimateTokens(previous) - 256) / 0.65))
    const { transcript, count } = checkpointTranscript(this.store, candidates, transcriptBudget)
    if (!count) {
      throw new CeteError('模型上下文窗口不足，无法在保留已有摘要的同时压缩新消息。', 'CETE_RUN_FAILED')
    }

    const compactPrompt = [
      existing?.summary ? `【已有历史摘要（截至 #${existing.upToSeq}）】\n${previous}\n` : '',
      `【待合并的新增早期对话（共 ${count} 条）】\n${transcript}\n`,
      '请将上述内容合并压缩为一份精炼的中文结构化上下文检查点（600 字以内），固定包含：',
      '1. 核心目标与背景',
      '2. 当前有效的决策、约束和例外，保留用户纠正，标明已被取代的旧要求',
      '3. 关键文件/产物路径（如有）',
      '4. 待决问题与下一步',
      '区分用户要求、同事建议和已验证结果。保留具体数字、路径与角色分工，不推断省略部分。',
    ].filter(Boolean).join('\n')

    let summaryText: string
    route.meter = this.usage.meter(route, { kind: 'compact', room: target.kind === 'room' ? target.id : undefined, bot: routeBot.kind === 'bot' ? routeBot.id : undefined })
    const { controller, cleanup } = combineSignals(options?.signal, 45_000)
    try {
      const out = route.source === 'custom'
        ? await runCustomOpenAiTurn(this.store, route, '你是高精度上下文压缩助手，负责生成结构化对话摘要。', [{ role: 'user', content: compactPrompt }], controller.signal)
        : await this.chatRunner.run(route, '你是高精度上下文压缩助手，负责生成结构化对话摘要。', [{ role: 'user', content: compactPrompt }], controller.signal)
      summaryText = out.text.trim()
    } finally {
      cleanup()
    }
    if (!summaryText) throw new CeteError('上下文摘要为空，请重试。', 'CETE_RUN_FAILED')

    const lastSeq = candidates[count - 1]!.seq
    return this.store.commitCompaction(target.id, revision, {
      upToSeq: lastSeq,
      summarizedCount: (existing?.summarizedCount ?? 0) + count,
      summary: summaryText,
      updatedAtMs: Date.now(),
    }, count)
  }
}
