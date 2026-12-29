import { historyTarget } from '@cete/contracts/sessions/catalog.ts'
import { ROLE_TEMPLATES } from '@cete/contracts/roles.ts'
import { roomTurns } from '@cete/contracts/settings.ts'
import { defineTool } from './tools/index.ts'
import { GROUP_AVATAR_PRESETS, LETTER_PRESET, SEA_CREATURE_PRESET_IDS } from '@cete/contracts/avatars.ts'
import { ROOM_MODES, type BotKind, type BotMode, type RoomMode } from '@cete/contracts/types.ts'
import type { CeteRuntime } from './engine.ts'
import { CeteError } from './errors.ts'
import type { Context } from './services.ts'
import { toPublicBot } from './store.ts'

function textBlock(text: string): Array<{ type: 'text'; text: string }> {
  return [{ type: 'text', text }]
}

export function registerCeteTools(ctx: Context, runtime: CeteRuntime): Array<() => void> {
  const disposers: Array<() => void> = []
  const store = runtime.getStore()

  disposers.push(ctx.tools.register(defineTool({
    name: 'cete_bot_list',
    description: 'List all Cete Bots and Team Rooms with their mode, model config, description, and message count.',
    parameters: {
      kind: { type: 'string', enum: ['all', 'bot', 'room'], description: 'Filter by kind: all (default), bot, or room.' },
    },
    timeoutMs: 10_000,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          bots: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                id: { type: 'string', required: true },
                name: { type: 'string', required: true },
                kind: { type: 'string', required: true },
                mode: { type: 'string', required: true },
                description: { type: 'string', required: true },
                model: { type: 'string', required: true },
                memberIds: { type: 'array', required: true, items: { type: 'string' } },
                messageCount: { type: 'integer', required: true },
              },
            },
          },
        },
      },
      render(_args, value) {
        const { bots } = value as { bots: Array<{ id: string; name: string; kind: string; mode: string; description: string; model: string; messageCount: number }> }
        if (bots.length === 0) return textBlock('No Bots or Rooms exist yet. Use cete_bot_manage to create one.')
        const lines = bots.map(b =>
          `- **${b.name}** (\`${b.id}\`, ${b.kind}/${b.mode}, model: ${b.model}, ${b.messageCount} msgs)${b.description ? ` — ${b.description}` : ''}`,
        )
        return textBlock(lines.join('\n'))
      },
    },
    async execute(args) {
      const filter = args.kind || 'all'
      const all = store.listPublicBots().filter(b => filter === 'all' || b.kind === filter)
      return {
        bots: all.map(b => ({
          id: b.id,
          name: b.name,
          kind: b.kind,
          mode: b.mode,
          description: b.description,
          model: b.modelConfig.source === 'custom'
            ? `custom/${b.modelConfig.model || '(unset)'}`
            : (b.modelConfig.provider && b.modelConfig.model ? `${b.modelConfig.provider}/${b.modelConfig.model}` : 'default'),
          memberIds: b.memberIds,
          messageCount: b.messageCount ?? 0,
        })),
      }
    },
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'cete_bot_manage',
    description: 'Create or update a Cete Bot or Team Room. New ones use the default model and a managed folder. Include a concise routing description and durable instructions for each new bot.',
    parameters: {
      action: { type: 'string', required: true, enum: ['create', 'update'], description: 'Operation: create or update.' },
      id: { type: 'string', description: 'Bot or Room id (required for update).' },
      name: { type: 'string', description: 'Display name (required for create; optional for update).' },
      kind: { type: 'string', enum: ['bot', 'room'], description: 'Entity kind: bot (default) or room.' },
      mode: { type: 'string', enum: ['chat', 'agent'], description: 'Execution mode for bots: chat (fast LLM) or agent (works with files, commands and other tools).' },
      description: { type: 'string', description: 'Short role description.' },
      roleTemplate: { type: 'string', enum: ROLE_TEMPLATES.map(r => r.id), description: 'New bots only. Optional role baseline. Without a template provide a complete systemPrompt.' },
      systemPrompt: { type: 'string', description: 'Long-term scope, limits, evidence and handoff. With roleTemplate supply only additional domain instructions.' },
      channelMemory: { type: 'string', description: 'Room only. Shared project context, constraints and agreed workflow.' },
      avatarPreset: {
        type: 'string',
        enum: [...SEA_CREATURE_PRESET_IDS, ...Object.keys(GROUP_AVATAR_PRESETS), LETTER_PRESET],
        description: 'Optional avatar. For bots use a sea creature matching the name, or leave this unset for automatic selection. For rooms leave unset to rotate among group avatars, or choose a pod-* preset when the user asks for one. For bots only, letter shows a text badge.',
      },
      memberIds: { type: 'array', items: { type: 'string' }, description: 'Member Bot IDs when kind is "room".' },
      skillIds: { type: 'array', items: { type: 'string' }, description: 'Opt-in private skill IDs from the Cete shared skill library (bots only).' },
      roomMode: { type: 'string', enum: [...ROOM_MODES], description: 'Collaboration mode for a room: relay (default, smart routing + private cete_dm + explicit cete_handoff tool), coordinator (first member acts as Chief of Staff, delegates and synthesizes), roundtable (multi-round discussion), or once (single pass).' },
      maxTurns: { type: 'integer', description: `Maximum bot replies per prompt in a room (${roomTurns.min}..${roomTurns.max}, default ${roomTurns.default}).` },
      timeoutSec: { type: 'integer', description: 'Optional per-turn timeout override in seconds (10..1800, default inherits 300s).' },
    },
    timeoutMs: 15_000,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string', required: true },
          id: { type: 'string', required: true },
          name: { type: 'string', required: true },
          kind: { type: 'string', required: true },
          mode: { type: 'string', required: true },
        },
      },
      render(_args, value) {
        const v = value as { action: string; id: string; name: string; kind: string; mode: string }
        return textBlock(`cete_bot_manage(${v.action}): ${v.name} (${v.id}, ${v.kind}/${v.mode})`)
      },
    },
    async execute(args) {
      const existing = args.action === 'update'
        ? store.requireBot(String(args.id || args.name || '').trim())
        : undefined

      const kind = args.kind ?? existing?.kind ?? 'bot'
      const role = ROLE_TEMPLATES.find(r => r.id === args.roleTemplate)
      const template = role && { mode: role.mode, ...(store.language() === 'en' ? role.en : role) }
      if (template && (existing || kind === 'room')) {
        throw new CeteError('职责模板只适用于新建智能体。', 'CETE_INVALID_ARGS')
      }
      const extra = args.systemPrompt?.trim()
      const saved = store.saveBot({
        ...(template ? { mode: template.mode, description: template.description } : {}),
        ...(kind === 'room' && args.channelMemory !== undefined ? { channelMemory: args.channelMemory } : {}),
        ...(existing ? { id: existing.id } : {}),
        name: String(args.name || existing?.name || '').trim(),
        ...(args.kind ? { kind: args.kind as BotKind } : {}),
        ...(args.mode ? { mode: args.mode as BotMode } : {}),
        ...(args.description !== undefined ? { description: args.description } : {}),
        ...(template ? { systemPrompt: [template.prompt, extra].filter(Boolean).join('\n') }
          : args.systemPrompt !== undefined ? { systemPrompt: args.systemPrompt } : {}),
        ...(args.avatarPreset !== undefined ? { avatarPreset: args.avatarPreset } : {}),
        ...(args.memberIds !== undefined ? { memberIds: args.memberIds } : {}),
        ...(args.skillIds !== undefined ? { skillIds: args.skillIds } : {}),
        ...(args.roomMode !== undefined ? { roomMode: args.roomMode as RoomMode } : {}),
        ...(args.maxTurns !== undefined ? { maxTurns: args.maxTurns } : {}),
        ...(args.timeoutSec !== undefined ? { timeoutSec: args.timeoutSec } : {}),
      })
      const pub = toPublicBot(saved)
      return { action: args.action, id: pub.id, name: pub.name, kind: pub.kind, mode: pub.mode }
    },
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'cete_history',
    description: 'Read recent conversation history of a Cete Bot or Team Room without sending a new message.',
    parameters: {
      bot: { type: 'string', required: true, description: 'Bot or Room name or id.' },
      sessionId: { type: 'string', description: 'Optional Cete work session ID. A Cete agent can only access its own session.' },
      limit: { type: 'integer', description: 'Number of recent messages to return (default 12, max 100).' },
      afterSeq: { type: 'integer', description: 'Only return messages with seq greater than this value.' },
      full: { type: 'boolean', description: 'Return full untruncated messages when true (default false clips at 1500 chars).' },
    },
    timeoutMs: 10_000,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string', required: true },
          name: { type: 'string', required: true },
          kind: { type: 'string', required: true },
          messages: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                seq: { type: 'integer', required: true },
                role: { type: 'string', required: true },
                senderName: { type: 'string', required: true },
                text: { type: 'string', required: true },
                status: { type: 'string', required: true },
                timestampMs: { type: 'integer', required: true },
              },
            },
          },
        },
      },
      render(_args, value) {
        const v = value as { name: string; messages: Array<{ seq: number; role: string; senderName: string; text: string; status: string }> }
        if (v.messages.length === 0) return textBlock(`No messages yet in "${v.name}".`)
        const lines = v.messages.map(m => `[#${m.seq}] ${m.role === 'user' ? 'User' : (m.senderName || v.name)}: ${m.text || `(${m.status})`}`)
        return textBlock(lines.join('\n\n'))
      },
    },
    async execute(args, exec) {
      const bot = store.requireBot(args.bot)
      const scope = exec.agent && runtime.historyScope(exec.agent.id)
      const sessionId = args.sessionId === undefined ? scope?.sessionId : store.resolveSessionId(bot.id, args.sessionId)
      if (scope?.targetId !== bot.id || sessionId !== scope.sessionId) {
        throw new CeteError('当前智能体只能读取获授权的会话历史。', 'CETE_INVALID_ARGS')
      }
      const limit = Math.min(Math.max(Number(args.limit || 12), 1), 100)
      const messages = store.getMessages(historyTarget(bot.id, sessionId), {
        limit,
        afterSeq: Number(args.afterSeq || 0),
        maxChars: args.full === true ? 0 : 1500,
      })
      return {
        id: bot.id,
        name: bot.name,
        kind: bot.kind,
        messages: messages.map(m => ({
          seq: m.seq,
          role: m.role,
          senderName: m.senderName || (m.role === 'user' ? 'User' : bot.name),
          text: m.text,
          status: m.status,
          timestampMs: m.timestampMs,
        })),
      }
    },
  })))

  return disposers
}
