import { historyTarget } from '@cete/contracts/sessions/catalog.ts'
import { attachmentSavePath } from './execution/file-writes.ts'
import { ROLE_TEMPLATES } from '@cete/contracts/roles.ts'
import { roomTurns } from '@cete/contracts/settings.ts'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { defineTool, type JsonValue, type ToolRunContext } from './tools/index.ts'
import { GROUP_AVATAR_PRESETS, LETTER_PRESET, SEA_CREATURE_PRESET_IDS } from '@cete/contracts/avatars.ts'
import { ROOM_MODES, type AttachmentRecord, type BotKind, type BotMode, type RoomMode } from '@cete/contracts/types.ts'
import type { CeteRuntime } from './engine.ts'
import { CeteError, errorMessage } from './errors.ts'
import type { Context } from './services.ts'
import { type CeteStore, toPublicAttachment, toPublicBot } from './store.ts'

type DshSandboxMode = 'read-only' | 'workspace-write' | 'danger-full-access'

interface DshSandboxExecutionPolicy {
  mode: DshSandboxMode
  workspaceRoot: string
  additionalWritableRoots?: readonly string[]
  sessionId?: unknown
}

interface DshSandboxPolicyService {
  resolve(request?: { session?: unknown; mode?: DshSandboxMode }): DshSandboxExecutionPolicy
}

interface DshFsTarget {
  targetKey: string
  displayPath: string
}

interface DshFsInfo {
  version: string
  type: 'file' | 'directory' | 'other'
  size?: number
}

type DshFsWriteIntent =
  | { kind: 'createIfAbsent' }
  | { kind: 'replaceIfVersion'; version: string }

interface DshFsWriteOutcome {
  operation: 'create' | 'update'
  version: string
  before: string | null
  after: string
}

interface DshFileSystem {
  readonly sandboxMode?: DshSandboxMode
  resolve(path: string, opts?: { cwd?: string; signal?: AbortSignal }): Promise<DshFsTarget>
  stat(target: DshFsTarget, signal?: AbortSignal): Promise<DshFsInfo | undefined>
  readBytes(target: DshFsTarget, signal: AbortSignal | undefined, maxBytes: number): Promise<Uint8Array>
  writeText(
    target: DshFsTarget,
    content: string,
    expected?: DshFsWriteIntent,
    signal?: AbortSignal,
    sandboxPolicy?: DshSandboxExecutionPolicy,
  ): Promise<DshFsWriteOutcome>
}

interface DshWorkingDirectoryService {
  ensure?(agent: NonNullable<ToolRunContext['agent']>, signal?: AbortSignal): Promise<string>
  get?(session: unknown): string
}

const STRICT_UTF8_DECODER = new TextDecoder('utf-8', { fatal: true })

function getToolService<T>(ctx: Context, exec: ToolRunContext | undefined, key: string): T | undefined {
  const agentCtx = exec?.agent?.ctx as { get?: (k: never) => unknown } | undefined
  if (agentCtx && typeof agentCtx.get === 'function') {
    const scoped = agentCtx.get(key as never) as T | undefined
    if (scoped !== undefined) return scoped
  }
  const rootCtx = ctx as { get?: (k: never) => unknown }
  return typeof rootCtx.get === 'function' ? (rootCtx.get(key as never) as T | undefined) : undefined
}

function requireAgentFileSystem(
  ctx: Context,
  exec: ToolRunContext,
  operation: 'read' | 'writeText',
): DshFileSystem {
  const fs = getToolService<DshFileSystem>(ctx, exec, 'fs')
  const hasRequiredMethods = operation === 'read'
    ? Boolean(fs && typeof fs.resolve === 'function' && typeof fs.stat === 'function' && typeof fs.readBytes === 'function')
    : Boolean(fs && typeof fs.resolve === 'function' && typeof fs.writeText === 'function')
  if (!fs || !hasRequiredMethods) {
    throw new CeteError(
      'DSH native filesystem service (ctx.fs) is unavailable for this agent session.',
      'CETE_ATTACHMENT_ERROR',
    )
  }
  return fs
}

async function resolveAgentWorkingDirectory(ctx: Context, exec: ToolRunContext): Promise<string> {
  const agent = exec.agent
  if (!agent) {
    throw new CeteError('Missing agent context for scoped working directory resolution.', 'CETE_ATTACHMENT_ERROR')
  }
  const wd = getToolService<DshWorkingDirectoryService>(ctx, exec, 'workingDirectory')
  if (wd && typeof wd.ensure === 'function') {
    return await wd.ensure(agent, exec.signal)
  }
  if (wd && typeof wd.get === 'function' && agent.session) {
    return wd.get(agent.session)
  }
  const sessionCwd = (agent.session as { meta?: { cwd?: unknown } } | undefined)?.meta?.cwd
  if (typeof sessionCwd === 'string' && sessionCwd.trim().length > 0) {
    return sessionCwd
  }
  throw new CeteError(
    'DSH working directory service (ctx.workingDirectory) is unavailable for this agent session.',
    'CETE_ATTACHMENT_ERROR',
  )
}

function resolveAgentSandboxPolicy(
  ctx: Context,
  exec: ToolRunContext,
  fs: DshFileSystem,
): DshSandboxExecutionPolicy | undefined {
  const policyService = getToolService<DshSandboxPolicyService>(ctx, exec, 'sandboxPolicy')
  if (fs.sandboxMode !== undefined && (!policyService || typeof policyService.resolve !== 'function')) {
    throw new CeteError(
      'DSH sandbox policy service (ctx.sandboxPolicy) is unavailable while filesystem confinement is active.',
      'CETE_ATTACHMENT_ERROR',
    )
  }
  if (!policyService || typeof policyService.resolve !== 'function') {
    return undefined
  }
  return policyService.resolve(exec.agent?.session ? { session: exec.agent.session } : {})
}

function emitFsObserved(
  ctx: Context,
  target: DshFsTarget,
  observation: { kind: 'present'; version: string } | { kind: 'absent' },
  exec: ToolRunContext,
): void {
  const bus = ctx as unknown as {
    emit?: (name: string, target: DshFsTarget, observation: { kind: 'present'; version: string } | { kind: 'absent' }, actor: unknown) => void
  }
  if (typeof bus.emit === 'function') {
    bus.emit('fs/observed', target, observation, exec)
  }
}

async function resolveFsWriteIntent(
  ctx: Context,
  target: DshFsTarget,
  exec: ToolRunContext,
): Promise<DshFsWriteIntent | undefined> {
  const bus = ctx as unknown as {
    waterfall?: (name: string, target: DshFsTarget, actor: unknown, fallback: () => undefined) => Promise<DshFsWriteIntent | undefined>
  }
  if (typeof bus.waterfall === 'function') {
    return await bus.waterfall('fs/write-intent', target, exec, () => undefined)
  }
  return undefined
}

function decodeUtf8TextForSave(record: AttachmentRecord, buffer: Buffer): string | undefined {
  if (!record.isText) return undefined
  if (buffer.includes(0)) return undefined
  try {
    return STRICT_UTF8_DECODER.decode(buffer)
  } catch {
    return undefined
  }
}

async function readAgentFileAsAttachment(
  ctx: Context,
  store: CeteStore,
  exec: ToolRunContext,
  rawFilePath: string,
  maxBytes: number,
): Promise<AttachmentRecord> {
  const cleanPath = String(rawFilePath || '').trim()
  if (!cleanPath) {
    throw new CeteError('File path must be a non-empty string.', 'CETE_INVALID_ARGS')
  }
  const fs = requireAgentFileSystem(ctx, exec, 'read')
  const cwd = await resolveAgentWorkingDirectory(ctx, exec)
  const target = await fs.resolve(cleanPath, { cwd, signal: exec.signal })
  const info = await fs.stat(target, exec.signal)
  if (!info) {
    emitFsObserved(ctx, target, { kind: 'absent' }, exec)
    throw new CeteError(`Local file does not exist: ${target.displayPath}`, 'CETE_ATTACHMENT_ERROR')
  }
  if (info.type !== 'file') {
    throw new CeteError(`Path is not a regular file: ${target.displayPath}`, 'CETE_ATTACHMENT_ERROR')
  }
  if (typeof info.size === 'number' && info.size > maxBytes) {
    throw new CeteError(
      `File too large (${(info.size / (1024 * 1024)).toFixed(1)} MiB); limit is ${(maxBytes / (1024 * 1024)).toFixed(0)} MiB.`,
      'CETE_ATTACHMENT_ERROR',
    )
  }
  const bytes = await fs.readBytes(target, exec.signal, maxBytes)
  if (info.version) {
    emitFsObserved(ctx, target, { kind: 'present', version: info.version }, exec)
  }
  const fileName = basename(target.displayPath.replace(/\\/g, '/')) || basename(cleanPath.replace(/\\/g, '/')) || 'attachment.bin'
  return store.saveAttachmentBuffer(
    fileName,
    Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    maxBytes,
  )
}

async function resolveToolAttachmentInputs(
  ctx: Context,
  store: CeteStore,
  runtime: CeteRuntime,
  exec: ToolRunContext | undefined,
  files?: string[],
  attachmentIds?: string[],
): Promise<{ files?: string[]; attachmentIds?: string[] }> {
  if (!exec?.agent) {
    return { files, attachmentIds }
  }
  const cleanedFiles = Array.isArray(files)
    ? files.map(fp => String(fp || '').trim()).filter(Boolean)
    : []
  if (cleanedFiles.length === 0) {
    return { files: undefined, attachmentIds }
  }
  const maxBytes = runtime.getConfig().maxAttachmentMb * 1024 * 1024
  const mergedIds: string[] = []
  const seen = new Set<string>()
  if (Array.isArray(attachmentIds)) {
    for (const id of attachmentIds) {
      const cleanId = String(id || '').trim()
      if (!cleanId || seen.has(cleanId)) continue
      seen.add(cleanId)
      mergedIds.push(cleanId)
    }
  }
  for (const fp of cleanedFiles) {
    const saved = await readAgentFileAsAttachment(ctx, store, exec, fp, maxBytes)
    if (!seen.has(saved.id)) {
      seen.add(saved.id)
      mergedIds.push(saved.id)
    }
  }
  return { files: undefined, attachmentIds: mergedIds }
}

async function saveAttachmentForTool(
  ctx: Context,
  exec: ToolRunContext | undefined,
  record: AttachmentRecord,
  buffer: Buffer,
  rawSaveTo: string,
): Promise<string> {
  if (!exec?.agent) {
    const dest = resolve(rawSaveTo)
    const parent = dirname(dest)
    if (!existsSync(parent)) mkdirSync(parent, { recursive: true })
    try {
      writeFileSync(dest, buffer, { flag: 'wx' })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      throw new CeteError('文件冲突：目标已存在，请换一个保存路径。', 'CETE_ATTACHMENT_ERROR')
    }
    return dest
  }

  const textContent = decodeUtf8TextForSave(record, buffer)
  if (textContent === undefined) {
    const downloadUrl = `${toPublicAttachment(record).url}&download=1`
    throw new CeteError(
      `Cannot save binary attachment "${record.fileName}" (${record.mime}) to "${rawSaveTo}" from an agent tool call because DSH native filesystem (ctx.fs) does not support sandboxed binary writes (no writeBytes method). Download it in the Cete UI instead (${downloadUrl}), or inspect metadata by calling cete_attachment_download without saveTo.`,
      'CETE_ATTACHMENT_ERROR',
    )
  }

  const fs = requireAgentFileSystem(ctx, exec, 'writeText')
  const cwd = await resolveAgentWorkingDirectory(ctx, exec)
  const sandboxPolicy = resolveAgentSandboxPolicy(ctx, exec, fs)
  const target = await fs.resolve(rawSaveTo, { cwd, signal: exec.signal })
  const intent = await resolveFsWriteIntent(ctx, target, exec)
  const outcome = await fs.writeText(target, textContent, intent ?? { kind: 'createIfAbsent' }, exec.signal, sandboxPolicy)
  if (outcome?.version) {
    emitFsObserved(ctx, target, { kind: 'present', version: outcome.version }, exec)
  }
  return target.displayPath
}

function textBlock(text: string): Array<{ type: 'text'; text: string }> {
  return [{ type: 'text', text }]
}

function clip(text: string, max = 280): string {
  const s = String(text || '').trim()
  return s.length <= max ? s : `${s.slice(0, max)}…`
}

export function registerCeteTools(ctx: Context, runtime: CeteRuntime): Array<() => void> {
  const disposers: Array<() => void> = []
  const store = runtime.getStore()

  // 1. cete_status
  disposers.push(ctx.tools.register(defineTool({
    name: 'cete_status',
    description: 'Check Cete plugin health, available DSH models, storage directory, and Bot/Room counts.',
    parameters: {},
    isConcurrencySafe: () => true,
    timeoutMs: 15_000,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          version: { type: 'string', required: true },
          dataDir: { type: 'string', required: true },
          botsCount: { type: 'integer', required: true },
          roomsCount: { type: 'integer', required: true },
          skillsCount: { type: 'integer', required: true },
          activeRunsCount: { type: 'integer', required: true },
          hasLlm: { type: 'boolean', required: true },
          hasAgents: { type: 'boolean', required: true },
          hasJobs: { type: 'boolean', required: true },
          hasApproval: { type: 'boolean', required: true },
          defaultModel: { type: 'string', required: true },
          modelCount: { type: 'integer', required: true },
          models: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                provider: { type: 'string', required: true },
                id: { type: 'string', required: true },
                name: { type: 'string', required: true },
              },
            },
          },
        },
      },
      render(_args, value) {
        const v = value as {
          botsCount: number; roomsCount: number; skillsCount: number; activeRunsCount: number
          defaultModel: string; modelCount: number; dataDir: string; hasAgents: boolean; hasJobs: boolean; hasApproval: boolean
        }
        return textBlock(
          `Cete OK · ${v.botsCount} bots, ${v.roomsCount} rooms, ${v.skillsCount} skills, ${v.activeRunsCount} active runs\n`
          + `Default model: ${v.defaultModel || '(none)'} (${v.modelCount} DSH models available)\n`
          + `Capabilities: agents=${v.hasAgents}, jobs=${v.hasJobs}, approval=${v.hasApproval} · Data: ${v.dataDir}`,
        )
      },
      presentationMeta(_args, value) {
        const v = value as Record<string, JsonValue>
        return {
          card: 'cete_status',
          botsCount: v.botsCount ?? 0,
          roomsCount: v.roomsCount ?? 0,
          defaultModel: v.defaultModel ?? '',
          modelCount: v.modelCount ?? 0,
        }
      },
    },
    async execute() {
      const st = await runtime.getStatus()
      return {
        ok: true,
        version: st.version,
        dataDir: st.dataDir,
        botsCount: st.botsCount,
        roomsCount: st.roomsCount,
        skillsCount: st.skillsCount,
        activeRunsCount: st.activeRunsCount,
        hasLlm: st.hasLlm,
        hasAgents: st.hasAgents,
        hasJobs: st.hasJobs,
        hasApproval: st.hasApproval,
        defaultModel: st.defaultSelection ? `${st.defaultSelection.provider}/${st.defaultSelection.model}` : '',
        modelCount: st.models.length,
        models: st.models.map(m => ({ provider: m.provider, id: m.id, name: m.name })),
      }
    },
  })))

  // 2. cete_bot_list
  disposers.push(ctx.tools.register(defineTool({
    name: 'cete_bot_list',
    description: 'List all Cete Bots and Team Rooms with their mode, model config, description, and message count.',
    parameters: {
      kind: { type: 'string', enum: ['all', 'bot', 'room'], description: 'Filter by kind: all (default), bot, or room.' },
    },
    isConcurrencySafe: () => true,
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
      presentationMeta(_args, value) {
        const { bots } = value as { bots: Array<{ id: string; name: string; kind: string; mode: string; messageCount: number }> }
        return {
          card: 'cete_bot_list',
          count: bots.length,
          items: bots.slice(0, 8).map(b => ({ id: b.id, name: b.name, kind: b.kind, mode: b.mode, messageCount: b.messageCount })),
        }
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
            : (b.modelConfig.provider && b.modelConfig.model ? `${b.modelConfig.provider}/${b.modelConfig.model}` : 'dsh-default'),
          memberIds: b.memberIds,
          messageCount: b.messageCount ?? 0,
        })),
      }
    },
  })))

  // 3. cete_bot_manage
  disposers.push(ctx.tools.register(defineTool({
    name: 'cete_bot_manage',
    description: 'Create, update, or delete a Cete Bot or Team Room. Include a concise routing description and durable instructions for each new bot.',
    parameters: {
      action: { type: 'string', required: true, enum: ['create', 'update', 'delete'], description: 'Operation: create, update, or delete.' },
      id: { type: 'string', description: 'Bot or Room id (required for update/delete; optional for create).' },
      name: { type: 'string', description: 'Display name (required for create; optional for update).' },
      kind: { type: 'string', enum: ['bot', 'room'], description: 'Entity kind: bot (default) or room.' },
      mode: { type: 'string', enum: ['chat', 'agent'], description: 'Execution mode for bots: chat (fast LLM) or agent (DSH native agent with tools).' },
      description: { type: 'string', description: 'Short role description.' },
      roleTemplate: { type: 'string', enum: ROLE_TEMPLATES.map(r => r.id), description: 'New bots only. Optional role baseline. Without a template provide a complete systemPrompt.' },
      systemPrompt: { type: 'string', description: 'Long-term scope, limits, evidence and handoff. With roleTemplate supply only additional domain instructions.' },
      channelMemory: { type: 'string', description: 'Room only. Shared project context, constraints and agreed workflow.' },
      avatarPreset: {
        type: 'string',
        enum: [...SEA_CREATURE_PRESET_IDS, ...Object.keys(GROUP_AVATAR_PRESETS), LETTER_PRESET],
        description: 'Optional avatar. For bots use a sea creature matching the name, or leave this unset for automatic selection. For rooms leave unset to rotate among group avatars, or choose a pod-* preset when the user asks for one. For bots only, letter shows a text badge.',
      },
      provider: { type: 'string', description: 'Optional DSH provider id (leave empty to inherit DSH default).' },
      model: { type: 'string', description: 'Optional model id (leave empty to inherit DSH default).' },
      memberIds: { type: 'array', items: { type: 'string' }, description: 'Member Bot IDs when kind is "room".' },
      skillIds: { type: 'array', items: { type: 'string' }, description: 'Opt-in private skill IDs from the Cete shared skill library (bots only).' },
      roomMode: { type: 'string', enum: [...ROOM_MODES], description: 'Collaboration mode for a room: relay (default, smart routing + private cete_dm + explicit cete_handoff tool), coordinator (first member acts as Chief of Staff, delegates and synthesizes), roundtable (multi-round discussion), or once (single pass).' },
      maxTurns: { type: 'integer', description: `Maximum bot replies per prompt in a room (${roomTurns.min}..${roomTurns.max}, default ${roomTurns.default}).` },
      timeoutSec: { type: 'integer', description: 'Optional per-turn timeout override in seconds (10..1800, default inherits 300s).' },
      cwd: { type: 'string', description: 'Primary working directory for Agent bots, or explicit shared working directory for Rooms (overrides member bot cwd; empty falls back to managed Cete dir; must be an absolute path; not a security sandbox).' },
      extraCwds: { type: 'array', items: { type: 'string' }, description: 'Optional additional working directories for multi-directory projects (absolute paths or ~/...).' },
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
      presentationMeta(_args, value) {
        const v = value as Record<string, JsonValue>
        return { card: 'cete_bot_manage', ...v }
      },
    },
    async execute(args) {
      if (args.action === 'delete') {
        const targetId = String(args.id || args.name || '').trim()
        if (!targetId) throw new CeteError('id or name is required to delete.', 'CETE_INVALID_ARGS')
        const { deleted } = runtime.deleteBot(targetId)
        return { action: 'delete', id: deleted.id, name: deleted.name, kind: deleted.kind, mode: deleted.mode }
      }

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
        ...(args.provider !== undefined || args.model !== undefined
          ? {
              modelConfig: {
                source: 'dsh',
                ...(args.provider !== undefined ? { provider: args.provider } : {}),
                ...(args.model !== undefined ? { model: args.model } : {}),
              },
            }
          : {}),
        ...(args.memberIds !== undefined ? { memberIds: args.memberIds } : {}),
        ...(args.skillIds !== undefined ? { skillIds: args.skillIds } : {}),
        ...(args.roomMode !== undefined ? { roomMode: args.roomMode as RoomMode } : {}),
        ...(args.maxTurns !== undefined ? { maxTurns: args.maxTurns } : {}),
        ...(args.timeoutSec !== undefined ? { timeoutSec: args.timeoutSec } : {}),
        ...(args.cwd !== undefined ? { cwd: args.cwd } : {}),
        ...(args.extraCwds !== undefined ? { extraCwds: args.extraCwds } : {}),
      })
      const pub = toPublicBot(saved)
      return { action: args.action, id: pub.id, name: pub.name, kind: pub.kind, mode: pub.mode }
    },
  })))

  // 4. cete_history
  disposers.push(ctx.tools.register(defineTool({
    name: 'cete_history',
    description: 'Read recent conversation history of an Cete Bot or Team Room without sending a new message.',
    parameters: {
      bot: { type: 'string', required: true, description: 'Bot or Room name or id.' },
      sessionId: { type: 'string', description: 'Optional Cete work session ID. A Cete agent can only access its own session.' },
      limit: { type: 'integer', description: 'Number of recent messages to return (default 12, max 100).' },
      afterSeq: { type: 'integer', description: 'Only return messages with seq greater than this value.' },
      full: { type: 'boolean', description: 'Return full untruncated messages when true (default false clips at 1500 chars).' },
    },
    isConcurrencySafe: () => true,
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
      presentationMeta(_args, value) {
        const v = value as { id: string; name: string; kind: string; messages: Array<{ seq: number }> }
        return { card: 'cete_history', id: v.id, name: v.name, kind: v.kind, count: v.messages.length }
      },
    },
    async execute(args, exec) {
      const bot = store.requireBot(args.bot)
      if (!runtime.canReadHistory(String(exec.agent?.id ?? ''), bot.id)) {
        throw new CeteError('当前智能体只能读取获授权的会话历史。', 'CETE_INVALID_ARGS')
      }
      const limit = Math.min(Math.max(Number(args.limit || 12), 1), 100)
      const hostSessionId = String(exec.agent?.id ?? '')
      const bound = runtime.historySessionId(hostSessionId)
      const sessionId = args.sessionId === undefined ? bound : store.resolveSessionId(bot.id, args.sessionId)
      if (hostSessionId.startsWith('cete-') && sessionId !== bound) {
        throw new CeteError('当前智能体只能读取获授权的会话历史。', 'CETE_INVALID_ARGS')
      }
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

  // 5. cete_ask
  disposers.push(ctx.tools.register(defineTool({
    name: 'cete_ask',
    description: 'Send a prompt (with optional local files or attachmentIds) to an Cete Bot or Team Room. Set wait=false to run asynchronously via DSH native ctx.jobs (auto completion notice).',
    parameters: {
      bot: { type: 'string', required: true, description: 'Target Bot or Team Room name or id.' },
      sessionId: { type: 'string', description: 'Optional Cete work session ID belonging to the specified bot or room.' },
      text: { type: 'string', description: 'Message text to send. In a Room, use @BotName to target specific members.' },
      files: { type: 'array', items: { type: 'string' }, description: 'Optional local file paths to attach and send.' },
      attachmentIds: { type: 'array', items: { type: 'string' }, description: 'Optional already-uploaded Cete attachment IDs.' },
      wait: { type: 'boolean', description: 'Wait synchronously for replies (default true). Set false to dispatch as a DSH background job.' },
      roomMode: { type: 'string', enum: [...ROOM_MODES], description: 'Optional override for room collaboration mode (relay, coordinator, roundtable, or once).' },
      maxTurns: { type: 'integer', description: `Optional override for maximum bot replies in a room (${roomTurns.min}..${roomTurns.max}).` },
      timeoutSec: { type: 'number', description: 'Maximum seconds to wait (10..600).' },
    },
    timeoutMs: 300_000,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          status: { type: 'string', required: true, enum: ['done', 'background'] },
          botId: { type: 'string', required: true },
          botName: { type: 'string', required: true },
          kind: { type: 'string', required: true },
          jobId: { type: 'string' },
          reply: { type: 'string' },
          replies: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                senderName: { type: 'string', required: true },
                text: { type: 'string', required: true },
                modelUsed: { type: 'string', required: true },
                status: { type: 'string', required: true },
              },
            },
          },
        },
      },
      render(_args, value) {
        const v = value as {
          status: string; botName: string; jobId?: string; reply?: string
          replies?: Array<{ senderName: string; text: string; status: string }>
        }
        if (v.status === 'background' && v.jobId) {
          return textBlock(`Dispatched to **${v.botName}** in background (jobId: \`${v.jobId}\`). DSH will notify you when it finishes; use \`job_output\` or \`job_kill\` to manage it.`)
        }
        if (v.replies && v.replies.length > 1) {
          return textBlock(v.replies.map(r => `### ${r.senderName}\n${r.text}`).join('\n\n'))
        }
        return textBlock(v.reply || '(empty reply)')
      },
      presentationMeta(args, value) {
        const a = (args || {}) as { text?: string }
        const v = value as {
          status: string; botId: string; botName: string; kind: string; jobId?: string; reply?: string
          replies?: Array<{ senderName: string; text: string; modelUsed: string; status: string }>
        }
        return {
          card: 'cete_ask',
          status: v.status,
          botId: v.botId,
          botName: v.botName,
          kind: v.kind,
          promptPreview: clip(a.text || '', 160),
          ...(v.jobId ? { jobId: v.jobId } : {}),
          replyPreview: clip(v.reply || '', 360),
          replyCount: v.replies?.length ?? 0,
        }
      },
    },
    async execute(args, exec) {
      const sessionId = args.sessionId === undefined ? undefined :
        store.resolveSessionId(store.requireBot(args.bot).id, args.sessionId, true)
      const resolvedAttachments = await resolveToolAttachmentInputs(
        ctx,
        store,
        runtime,
        exec,
        args.files,
        args.attachmentIds,
      )
      const wait = args.wait !== false
      if (!wait) {
        const owner = exec.agent?.id
        const started = runtime.tryStartBackgroundJob({
          botIdOrName: args.bot, sessionId,
          text: args.text || '',
          files: resolvedAttachments.files,
          attachmentIds: resolvedAttachments.attachmentIds,
          roomMode: args.roomMode as RoomMode | undefined,
          maxTurns: args.maxTurns,
          timeoutSec: args.timeoutSec,
          owner,
          parentSessionId: owner,
        })
        if (started) {
          return {
            status: 'background' as const,
            botId: started.target.id,
            botName: started.target.name,
            kind: started.target.kind,
            jobId: String(started.jobId),
          }
        }
      }

      const res = await runtime.ask({
        botIdOrName: args.bot, sessionId,
        text: args.text || '',
        files: resolvedAttachments.files,
        attachmentIds: resolvedAttachments.attachmentIds,
        roomMode: args.roomMode as RoomMode | undefined,
        maxTurns: args.maxTurns,
        timeoutSec: args.timeoutSec,
        parentSessionId: exec.agent?.id,
        signal: exec.signal,
      })

      const combinedReply = res.replies
        .map(r => (res.target.kind === 'room' ? `[${r.senderName}]: ${r.text}` : r.text))
        .filter(Boolean)
        .join('\n\n')

      return {
        status: 'done' as const,
        botId: res.target.id,
        botName: res.target.name,
        kind: res.target.kind,
        reply: combinedReply,
        replies: res.replies.map(r => ({
          senderName: r.senderName || res.target.name,
          text: r.text,
          modelUsed: r.modelUsed || '',
          status: r.status,
        })),
      }
    },
  })))

  // 6. cete_ask_team
  disposers.push(ctx.tools.register(defineTool({
    name: 'cete_ask_team',
    description: 'Send the same prompt in parallel to up to 8 Cete Bots. Set wait=false to dispatch each Bot as a DSH background job.',
    parameters: {
      bots: { type: 'array', required: true, items: { type: 'string' }, description: 'List of Bot names or IDs (1..8).' },
      text: { type: 'string', required: true, description: 'Prompt text to send to every listed Bot.' },
      wait: { type: 'boolean', description: 'Wait for all Bots in parallel (default true), or dispatch as background jobs (false).' },
      timeoutSec: { type: 'number', description: 'Timeout in seconds per Bot.' },
    },
    timeoutMs: 300_000,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          results: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                botId: { type: 'string', required: true },
                botName: { type: 'string', required: true },
                status: { type: 'string', required: true },
                jobId: { type: 'string' },
                reply: { type: 'string' },
                error: { type: 'string' },
              },
            },
          },
        },
      },
      render(_args, value) {
        const { results } = value as { results: Array<{ botName: string; status: string; jobId?: string; reply?: string; error?: string }> }
        return textBlock(results.map((r) => {
          if (r.status === 'background') return `- **${r.botName}**: background job \`${r.jobId}\``
          if (r.status === 'error') return `- **${r.botName}**: error — ${r.error}`
          return `### ${r.botName}\n${r.reply || '(empty)'}`
        }).join('\n\n'))
      },
      presentationMeta(_args, value) {
        const { results } = value as { results: Array<{ botName: string; status: string; jobId?: string }> }
        return {
          card: 'cete_ask_team',
          count: results.length,
          items: results.map(r => ({ botName: r.botName, status: r.status, ...(r.jobId ? { jobId: r.jobId } : {}) })),
        }
      },
    },
    async execute(args, exec) {
      const names = args.bots.map(s => String(s).trim()).filter(Boolean)
      if (names.length === 0) throw new CeteError('bots must include at least one Bot name or id.', 'CETE_INVALID_ARGS')
      if (names.length > 8) throw new CeteError('cete_ask_team accepts at most 8 Bots at once.', 'CETE_INVALID_ARGS')

      const targets = names.map(name => store.requireBot(name))
      const wait = args.wait !== false
      const owner = exec.agent?.id

      const results = await Promise.all(targets.map(async (target) => {
        try {
          if (!wait) {
            const started = runtime.tryStartBackgroundJob({
              botIdOrName: target.id,
              text: args.text,
              timeoutSec: args.timeoutSec,
              owner,
              parentSessionId: owner,
            })
            if (started) {
              return { botId: target.id, botName: target.name, status: 'background', jobId: String(started.jobId) }
            }
          }
          const res = await runtime.ask({
            botIdOrName: target.id,
            text: args.text,
            timeoutSec: args.timeoutSec,
            parentSessionId: owner,
            signal: exec.signal,
          })
          return {
            botId: target.id,
            botName: target.name,
            status: 'done',
            reply: res.replies.map(r => r.text).filter(Boolean).join('\n\n'),
          }
        } catch (err) {
          return {
            botId: target.id,
            botName: target.name,
            status: 'error',
            error: errorMessage(err),
          }
        }
      }))

      return { results }
    },
  })))

  // 7. cete_attachment_upload
  disposers.push(ctx.tools.register(defineTool({
    name: 'cete_attachment_upload',
    description: 'Upload a local file into Cete storage ($DSH_HOME/cete/attachments/) and return its attachmentId.',
    parameters: {
      filePath: { type: 'string', required: true, description: 'Path to the local file to store in Cete.' },
    },
    timeoutMs: 30_000,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string', required: true },
          fileName: { type: 'string', required: true },
          mime: { type: 'string', required: true },
          size: { type: 'integer', required: true },
          isImage: { type: 'boolean', required: true },
          url: { type: 'string', required: true },
        },
      },
      render(_args, value) {
        const v = value as { id: string; fileName: string; mime: string; size: number }
        return textBlock(`Uploaded attachment \`${v.id}\`: ${v.fileName} (${v.mime}, ${v.size} bytes)`)
      },
      presentationMeta(_args, value) {
        const v = value as Record<string, JsonValue>
        return { card: 'cete_attachment', action: 'upload', ...v }
      },
    },
    async execute(args, exec) {
      const maxBytes = runtime.getConfig().maxAttachmentMb * 1024 * 1024
      const saved = exec?.agent
        ? await readAgentFileAsAttachment(ctx, store, exec, args.filePath, maxBytes)
        : store.saveAttachmentFromLocalFile(args.filePath, maxBytes)
      const pub = toPublicAttachment(saved)
      return {
        id: pub.id,
        fileName: pub.fileName,
        mime: pub.mime,
        size: pub.size,
        isImage: pub.isImage,
        url: pub.url,
      }
    },
  })))

  // 8. cete_attachment_download
  disposers.push(ctx.tools.register(defineTool({
    name: 'cete_attachment_download',
    description: 'Inspect an Cete attachment or save it to a target local file path.',
    parameters: {
      attachmentId: { type: 'string', required: true, description: 'Cete attachment id.' },
      saveTo: { type: 'string', description: 'Optional new destination path. Existing files require a version-checked DSH write intent.' },
    },
    isConcurrencySafe: (args) => !attachmentSavePath((args as { saveTo?: string })?.saveTo),
    timeoutMs: 30_000,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string', required: true },
          fileName: { type: 'string', required: true },
          mime: { type: 'string', required: true },
          size: { type: 'integer', required: true },
          savedTo: { type: 'string' },
          previewText: { type: 'string' },
        },
      },
      render(_args, value) {
        const v = value as { id: string; fileName: string; size: number; savedTo?: string; previewText?: string }
        const parts = [`Attachment \`${v.id}\` (${v.fileName}, ${v.size} bytes)`]
        if (v.savedTo) parts.push(`Saved to: ${v.savedTo}`)
        if (v.previewText) parts.push(`\n${v.previewText}`)
        return textBlock(parts.join('\n'))
      },
      presentationMeta(_args, value) {
        const v = value as { id: string; fileName: string; mime: string; size: number; savedTo?: string }
        return {
          card: 'cete_attachment',
          action: 'download',
          id: v.id,
          fileName: v.fileName,
          mime: v.mime,
          size: v.size,
          ...(v.savedTo ? { savedTo: v.savedTo } : {}),
        }
      },
    },
    async execute(args, exec) {
      const { record, buffer } = store.readAttachmentBytes(args.attachmentId)
      const rawSaveTo = attachmentSavePath(args.saveTo)
      const savedTo = rawSaveTo
        ? await saveAttachmentForTool(ctx, exec, record, buffer, rawSaveTo)
        : undefined
      const previewText = record.isText ? clip(buffer.toString('utf8'), 4000) : undefined
      return {
        id: record.id,
        fileName: record.fileName,
        mime: record.mime,
        size: record.size,
        ...(savedTo ? { savedTo } : {}),
        ...(previewText ? { previewText } : {}),
      }
    },
  })))

  return disposers
}
