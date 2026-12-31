import { duplicateKey } from './memory/diversity.ts'
import { defineTool, type ToolDefinition } from './tools/index.ts'
import type { BotRecord, MemoryRecord, MemoryScope, MemoryType, SkillRecord } from '@cete/contracts/types.ts'
import { defaultProject } from '@cete/contracts/projects.ts'
import type { MemoryWritePolicy } from './config.ts'
import { CeteError } from './errors.ts'
import { containsSecretPattern } from '@cete/contracts/secret-patterns.ts'
import { searchMemories } from './memory/retrieval.ts'
import type { CeteMemoryService } from './memory/service.ts'
import { formatSkillBlock, normalizeSkillBindings } from './skills/resolver.ts'

export interface RegisterAgentExperienceToolsOptions {
  tools: { register: (tool: ToolDefinition) => () => void }
  bot: BotRecord
  room?: BotRecord
  deniedTools: Set<string>
  disableMemory?: boolean
  sessionId?: string
  privateSession?: string
  projectId?: string
  currentRoom?: () => BotRecord | undefined
  excludedMemoryKeys?: ReadonlySet<string>
  memoryService: CeteMemoryService
  memoryWritePolicy?: MemoryWritePolicy
  allSkills: SkillRecord[]
  conversationId: string
  decisionRefs?: LessonRef[]
  onSkillInvoked?: (skillId: string) => void
}

function isMemoryAccessible(mem: MemoryRecord, bot: BotRecord, room: BotRecord | undefined, allowBotMemory: boolean): boolean {
  if (mem.status !== 'active' || (mem.expiresAtMs != null && mem.expiresAtMs <= Date.now())) return false
  if (mem.lessonKind && mem.sourceConversationId !== (room?.id ?? bot.id)) return false
  if (mem.scope === 'user') return true
  if (mem.scope === 'bot') {
    if (!allowBotMemory || mem.scopeId !== bot.id) return false
    if (room && mem.dmOnly) return false
    return true
  }
  if (mem.scope === 'room') {
    return Boolean(room && mem.scopeId === room.id)
  }
  return false
}

/**
 * Mount scoped native memory tools (`cete_memory_*`) and on-demand skill reader (`cete_skill_read`)
 * onto an agent session. Strictly respects `deniedTools`, scope isolation, and secret filtering.
 */
export function registerAgentExperienceTools(options: RegisterAgentExperienceToolsOptions): void {
  const { tools, bot, room, deniedTools, memoryService, allSkills, conversationId, onSkillInvoked } = options
  const allowsRole = () => {
    if (!room) return true
    const current = options.currentRoom ? options.currentRoom() : room
    if (!current || current.id !== room.id || (options.currentRoom && !current.memberIds.includes(bot.id))) {
      throw new CeteError('Conversation or member no longer available.', 'CETE_NOT_FOUND')
    }
    return room.useRoleMemory !== false && current.useRoleMemory !== false
  }
  const accessible = (m: MemoryRecord) => isMemoryAccessible(m, bot, room, allowsRole()) &&
    (!m.projectId || m.projectId === options.projectId) &&
    (!m.dmOnly || conversationId === bot.id && (options.privateSession === undefined ||
      m.sourceConversationId !== bot.id || (m.sourceSessionId ?? '') === options.privateSession))
  const writePolicy: MemoryWritePolicy = options.memoryWritePolicy ?? 'suggest'

  const registerIfAllowed = (name: string, toolDef: ToolDefinition) => {
    if (deniedTools.has(name) || (options.disableMemory && name.startsWith('cete_memory_'))) return
    try {
      tools.register(toolDef)
    } catch {}
  }

  const visible = (records: MemoryRecord[]) => {
    const changes = memoryService.pendingChangeIds(records)
    return records.filter(m => !changes.has(m.id) && !options.excludedMemoryKeys?.has(duplicateKey(m)))
  }
  const describe = (m: MemoryRecord) => {
    const refs = options.decisionRefs
    if (refs && m.scope === 'room' && m.scopeId === room?.id && m.type === 'decision' && !m.lessonKind &&
        !refs.some(ref => ref.id === m.id && ref.updatedAtMs === m.updatedAtMs)) {
      refs.push({ id: m.id, updatedAtMs: m.updatedAtMs })
    }
    const caution = m.type === 'fact' || m.type === 'summary' ? ', a past record does not prove the current state' : ''
    return `- [${m.id}] (${m.scope}/${m.type}${m.projectId ? ', this project only' : ''}${m.pinned ? ', pinned' : ''}${caution}) ${m.content}`
  }

  // 1. cete_memory_search
  registerIfAllowed('cete_memory_search', defineTool({
    name: 'cete_memory_search',
    description: 'Search long-term memories (user preferences, role experience, and current project channel memories) relevant to a query.',
    parameters: {
      query: { type: 'string', required: true, description: 'Keywords or question to search in memories.' },
      limit: { type: 'integer', description: 'Maximum number of memories to return (1..20, default 8).' },
    },
    timeoutMs: 10_000,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { summary: { type: 'string', required: true } },
      },
      render(_args, value) {
        return [{ type: 'text', text: (value as { summary: string }).summary }]
      },
    },
    execute: async (args) => {
      const query = String(args.query ?? '').trim()
      const limit = Math.min(Math.max(Number(args.limit) || 8, 1), 20)
      const candidates = searchMemories(memoryService, {
        privateSession: options.privateSession,
        projectId: options.projectId,
        botId: bot.id,
        roomId: room?.id,
        conversationId,
        includeBotMemory: allowsRole(),
        queryText: query,
        limit,
      })
      const matched = visible(candidates)
      if (matched.length === 0) {
        return { summary: 'No related memory found.' }
      }
      memoryService.markUsed(matched.map(m => m.id))
      const summary = matched
        .map(describe)
        .join('\n')
      return { summary }
    },
  }))

  // 2. cete_memory_list
  registerIfAllowed('cete_memory_list', defineTool({
    name: 'cete_memory_list',
    description: 'List active long-term memories accessible in the current conversation scope.',
    parameters: {
      scope: { type: 'string', enum: ['user', 'bot', 'room'], description: 'Optional scope filter.' },
      limit: { type: 'integer', description: 'Maximum records to return (default 20, max 50).' },
    },
    timeoutMs: 10_000,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { summary: { type: 'string', required: true } },
      },
      render(_args, value) {
        return [{ type: 'text', text: (value as { summary: string }).summary }]
      },
    },
    execute: async (args) => {
      const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 50)
      const allowBotMemory = allowsRole()
      const reqScope = args.scope as MemoryScope | undefined
      const audience = { privateSession: options.privateSession, projectId: options.projectId, botId: bot.id, roomId: room?.id,
        conversationId, includeBotMemory: allowBotMemory }
      const items = (['user', 'bot', 'room'] as const).filter(scope => !reqScope || scope === reqScope)
        .flatMap(scope => memoryService.list({ scope, audience, limit }))
      const clipped = visible(items).slice(0, limit)
      if (clipped.length === 0) return { summary: 'No active memory in this scope.' }
      return {
        summary: clipped
          .map(describe)
          .join('\n'),
      }
    },
  }))

  // 3. cete_memory_save (respects memoryWritePolicy & room.useRoleMemory)
  if (writePolicy !== 'local' && writePolicy !== 'manual' && conversationId === (room?.id ?? bot.id)) {
    registerIfAllowed('cete_memory_save', defineTool({
      name: 'cete_memory_save',
      description: writePolicy !== 'auto'
        ? 'Propose a durable user preference, project decision, constraint, or fact as a pending memory suggestion for user confirmation. Never save passwords, API keys, or secrets.'
        : 'Save a durable user preference, project decision, constraint, or fact to long-term memory. Never save passwords, API keys, or secrets.',
      parameters: {
        content: { type: 'string', required: true, description: 'Concise, self-contained memory statement.' },
        scope: { type: 'string', enum: ['user', 'bot', 'room'], description: 'Target scope: "user" (global), "bot" (this role), or "room" (current project channel).' },
        type: { type: 'string', enum: ['preference', 'fact', 'decision', 'constraint', 'summary'], description: 'Memory category.' },
        importance: { type: 'integer', description: 'Importance from 1 to 5 (default 3).' },
        pinned: { type: 'boolean', description: 'Pin memory for priority recall (default false).' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Optional short tags.' },
      },
      timeoutMs: 10_000,
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { summary: { type: 'string', required: true } },
        },
        render(_args, value) {
          return [{ type: 'text', text: (value as { summary: string }).summary }]
        },
      },
      execute: async (args) => {
        const content = String(args.content ?? '').trim()
        if (!content) throw new CeteError('Memory content is required.', 'CETE_INVALID_ARGS')
        if (containsSecretPattern(content)) {
          throw new CeteError('Refused to save memory containing potential credentials or secrets.', 'CETE_INVALID_ARGS')
        }
        const requestedScope = (args.scope as MemoryScope | undefined) ?? (room ? 'room' : 'bot')
        if (requestedScope === 'room' && !room) {
          throw new CeteError('Cannot save room-scoped memory outside a project channel.', 'CETE_INVALID_ARGS')
        }
        if (!allowsRole() && requestedScope === 'bot') {
          throw new CeteError('Role memory is disabled for this project channel; save to "room" or "user" instead.', 'CETE_INVALID_ARGS')
        }
        const scopeId = requestedScope === 'user' ? undefined : requestedScope === 'room' ? room!.id : bot.id
        // Sharing beyond the originating conversation requires explicit approval.
        const isPending = writePolicy !== 'auto' || requestedScope !== (room ? 'room' : 'bot')
        const type = (args.type as MemoryType | undefined) ?? 'fact'
        const dmOnly = requestedScope === 'bot' && !room
        const saved = memoryService.create({
          scope: requestedScope,
          dmOnly,
          scopeId,
          projectId: defaultProject({ scope: requestedScope, dmOnly, type }, options.projectId),
          type,
          content,
          importance: typeof args.importance === 'number' ? args.importance : 3,
          pinned: Boolean(args.pinned),
          tags: Array.isArray(args.tags) ? args.tags.map(String) : undefined,
          status: isPending ? 'pending' : 'active',
          ...(isPending ? { suggestedAction: 'add' as const } : {}),
          sourceConversationId: conversationId,
          sourceSessionId: options.sessionId,
        })
        return {
          summary: isPending
            ? `Suggested memory [${saved.id}] (${saved.scope}/${saved.type}${saved.projectId ? ', this project only' : ''}). It takes effect once the user confirms it: ${saved.content}`
            : `Saved memory [${saved.id}] (${saved.scope}/${saved.type}${saved.projectId ? ', this project only' : ''}): ${saved.content}`,
        }
      },
    }))

    // 4. cete_memory_update (always proposes a pending update for user confirmation, consistent with background extraction)
    registerIfAllowed('cete_memory_update', defineTool({
      name: 'cete_memory_update',
      description: 'Propose an update to an existing accessible long-term memory by id for user confirmation.',
      parameters: {
        id: { type: 'string', required: true, description: 'Memory id (e.g. mem-xxxxxxxx).' },
        content: { type: 'string', required: true, description: 'Updated memory content.' },
        pinned: { type: 'boolean', description: 'Optional pinned state.' },
      },
      timeoutMs: 10_000,
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { summary: { type: 'string', required: true } },
        },
        render(_args, value) {
          return [{ type: 'text', text: (value as { summary: string }).summary }]
        },
      },
      execute: async (args) => {
        const id = String(args.id ?? '').trim()
        const content = String(args.content ?? '').trim()
        if (containsSecretPattern(content)) {
          throw new CeteError('Refused to store potential credentials or secrets in memory.', 'CETE_INVALID_ARGS')
        }
        const existing = memoryService.require(id)
        if (!accessible(existing)) {
          throw new CeteError(`Memory "${id}" is outside the current allowed scope.`, 'CETE_INVALID_ARGS')
        }
        const sug = memoryService.create({
          scope: existing.scope,
          scopeId: existing.scopeId,
          projectId: existing.projectId,
          type: existing.type,
          content,
          importance: existing.importance,
          pinned: typeof args.pinned === 'boolean' ? args.pinned : undefined,
          status: 'pending',
          suggestedAction: 'update',
          targetMemoryId: existing.id,
          previousContent: existing.content,
          dmOnly: existing.dmOnly,
          sourceConversationId: conversationId,
          sourceSessionId: options.sessionId,
          lessonKind: existing.lessonKind,
          lessonTaskId: existing.lessonTaskId,
        })
        return { summary: `Suggested an update [${sug.id}] to ${existing.id}. It takes effect once the user confirms it: ${content}` }
      },
    }))

    // 5. cete_memory_forget (always proposes a pending archive for user confirmation, consistent with background extraction)
    registerIfAllowed('cete_memory_forget', defineTool({
      name: 'cete_memory_forget',
      description: 'Propose archiving (forgetting) an outdated or incorrect accessible memory by id for user confirmation.',
      parameters: {
        id: { type: 'string', required: true, description: 'Memory id to archive.' },
      },
      timeoutMs: 10_000,
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { summary: { type: 'string', required: true } },
        },
        render(_args, value) {
          return [{ type: 'text', text: (value as { summary: string }).summary }]
        },
      },
      execute: async (args) => {
        const id = String(args.id ?? '').trim()
        const existing = memoryService.require(id)
        if (!accessible(existing)) {
          throw new CeteError(`Memory "${id}" is outside the current allowed scope.`, 'CETE_INVALID_ARGS')
        }
        const sug = memoryService.create({
          scope: existing.scope,
          scopeId: existing.scopeId,
          projectId: existing.projectId,
          type: existing.type,
          content: `归档记忆：${existing.content}`,
          importance: existing.importance,
          status: 'pending',
          suggestedAction: 'archive',
          targetMemoryId: existing.id,
          previousContent: existing.content,
          dmOnly: existing.dmOnly,
          sourceConversationId: conversationId,
          sourceSessionId: options.sessionId,
          lessonKind: existing.lessonKind,
          lessonTaskId: existing.lessonTaskId,
        })
        return { summary: `Suggested archiving [${sug.id}] for ${existing.id}. It takes effect once the user confirms it.` }
      },
    }))
  }

  // 6. cete_skill_read (on-demand progressive loading for Agent mode)
  const boundIds = new Set(normalizeSkillBindings(bot).map(b => b.skillId))
  const boundSkills = allSkills.filter(s => boundIds.has(s.id))
  if (boundSkills.length > 0) {
    registerIfAllowed('cete_skill_read', defineTool({
      name: 'cete_skill_read',
      description: 'Read the full step-by-step instructions of one of your bound skills on demand.',
      parameters: {
        skill: { type: 'string', required: true, description: 'Bound skill name or id.' },
      },
      timeoutMs: 10_000,
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { summary: { type: 'string', required: true } },
        },
        render(_args, value) {
          return [{ type: 'text', text: (value as { summary: string }).summary }]
        },
      },
      execute: async (args) => {
        const wanted = String(args.skill ?? '').trim().toLowerCase()
        const found = boundSkills.find(s => s.id.toLowerCase() === wanted || s.name.toLowerCase() === wanted)
          ?? boundSkills.find(s => s.name.toLowerCase().includes(wanted))
        if (!found) {
          throw new CeteError(
            `Bound skill "${String(args.skill ?? '')}" not found. Available bound skills: ${boundSkills.map(s => s.name).join(', ')}`,
            'CETE_NOT_FOUND',
          )
        }
        onSkillInvoked?.(found.id)
        return { summary: formatSkillBlock(found) }
      },
    }))
  }
}
import type { LessonRef } from './memory/evidence.ts'
