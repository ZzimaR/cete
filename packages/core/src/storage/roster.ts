import { effortNames } from '@cete/contracts/reasoning.ts'
import {
  BUTLER_ID, butlerProfile, BUTLER_NAME, BUTLER_DESCRIPTION, BUTLER_SYSTEM_PROMPT,
  LEGACY_BUTLER_DESCRIPTION, LEGACY_BUTLER_PROMPT,
} from '@cete/contracts/butler.ts'
import type { Language } from '@cete/contracts/language.ts'
import type { BotSavePayload as SaveBotInput } from '@cete/contracts/requests.ts'
import { roomTurns, settings, withinLimits } from '@cete/contracts/settings.ts'
import type { AvatarPhotos } from '../avatars.ts'
import { customModelEndpoint } from '../custom-model.ts'
import { createHash, randomUUID } from 'node:crypto'
import {
  type BotKind, type BotMode, type BotModelConfig, type BotRecord, type PublicBotRecord,
  type RoleMemoryConfig, type SkillBinding, type SkillRecord, DEFAULT_ROOM_MODE,
  isAgentPermissionPreset, isRoomMode,
} from '@cete/contracts/types.ts'
import { CeteError } from '../errors.ts'
import { normalizeSkillBindings } from '../skills/resolver.ts'
import {
  avatarPresetForAllocation, avatarPresetForDisplay, LETTER_PRESET, namedCreaturePreset, pickFreshAvatarPreset,
} from '@cete/contracts/avatars.ts'
import { normalizeAndValidateCwd, normalizeAndValidateExtraCwds, normalizeExtraCwds, writableDirectories } from './grants.ts'

const AVATAR_PALETTE = [
  '#4f6ef7',
  '#0f9d78',
  '#d97706',
  '#7c3aed',
  '#e11d48',
  '#0284c7',
  '#059669',
  '#c026d3',
]

function effectiveBotPreset(preset: string | undefined, id: string, kind: BotKind): string | null {
  if (preset === LETTER_PRESET) return kind === 'room' ? avatarPresetForDisplay(id) : null
  return preset || avatarPresetForAllocation(id, kind)
}

function pickFreshAvatarColor(kind: BotKind, bots: BotRecord[]): string {
  const counts = new Map<string, number>(AVATAR_PALETTE.map(c => [c.toLowerCase(), 0]))
  for (const b of bots) {
    if (b.kind !== kind) continue
    const key = b.avatarColor.trim().toLowerCase()
    if (counts.has(key)) counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  let best = AVATAR_PALETTE[0]!
  let bestCount = counts.get(best.toLowerCase()) ?? 0
  for (const color of AVATAR_PALETTE) {
    const c = counts.get(color.toLowerCase()) ?? 0
    if (c < bestCount) {
      best = color
      bestCount = c
    }
  }
  return best
}

export function normalizeAvatarPreset(raw: unknown): string {
  const v = String(raw ?? '').trim().toLowerCase()
  return /^[a-z0-9-]{1,32}$/.test(v) ? v : ''
}

type MemberRoute = NonNullable<BotRecord['memberModels']>[string]

/** Keep strength independent so a member can follow the agent's model without pinning it. */
function memberRoute(route: MemberRoute): MemberRoute | undefined {
  if (!route || typeof route !== 'object' || Array.isArray(route) ||
    Object.keys(route).some(key => !['provider', 'model', 'reasoningEffort'].includes(key))) return
  const { provider, model, reasoningEffort } = route
  if (reasoningEffort !== undefined && (typeof reasoningEffort !== 'string' || !Object.hasOwn(effortNames, reasoningEffort))) return
  if (provider === undefined && model === undefined && reasoningEffort) return { reasoningEffort }
  if (typeof provider === 'string' && provider.trim() && typeof model === 'string' && model.trim()) {
    return { provider: provider.trim(), model: model.trim(), ...(reasoningEffort && { reasoningEffort }) }
  }
}

export function roomModels(ids: string[], routes: BotRecord['memberModels']) {
  if (!routes) return undefined
  const entries = ids.flatMap(id => {
    const route = Object.hasOwn(routes, id) && memberRoute(routes[id]!)
    return route ? [[id, route] as const] : []
  })
  return entries.length ? Object.fromEntries(entries) : undefined
}

export function toPublicBot(bot: BotRecord, stats?: { count: number; lastPreview?: string; lastAtMs?: number }): PublicBotRecord {
  const { apiKey, ...restModel } = bot.modelConfig
  return {
    id: bot.id,
    name: bot.name,
    kind: bot.kind,
    mode: bot.mode,
    description: bot.canManageBots && bot.description === LEGACY_BUTLER_DESCRIPTION ? BUTLER_DESCRIPTION : bot.description,
    systemPrompt: bot.systemPrompt,
    avatarColor: bot.avatarColor,
    avatarEmoji: bot.avatarEmoji,
    ...(bot.avatarPreset ? { avatarPreset: bot.avatarPreset } : {}),
    modelConfig: {
      ...restModel,
      hasApiKey: Boolean(apiKey && apiKey.trim().length > 0),
    },
    memberIds: [...bot.memberIds],
    ...(bot.kind === 'bot' ? {
      skillIds: normalizeSkillBindings(bot).map(b => b.skillId),
      skillBindings: normalizeSkillBindings(bot),
      ...(bot.deniedTools && bot.deniedTools.length > 0 ? { deniedTools: [...bot.deniedTools] } : {}),
      ...(bot.permissionPreset ? { permissionPreset: bot.permissionPreset } : {}),
      ...(bot.canManageBots ? { canManageBots: true } : {}),
      roleMemory: {
        enabled: Boolean(bot.roleMemory?.enabled),
        content: String(bot.roleMemory?.content ?? ''),
      },
    } : {}),
    ...(bot.kind === 'room' ? {
      ...(bot.memberModels && { memberModels: roomModels(bot.memberIds, bot.memberModels) }),
      roomMode: bot.roomMode ?? DEFAULT_ROOM_MODE,
      maxTurns: bot.maxTurns ?? roomTurns.default,
      useRoleMemory: bot.useRoleMemory !== false,
      ...(bot.channelMemory ? { channelMemory: bot.channelMemory } : {}),
    } : {}),
    ...(bot.cwd ? { cwd: bot.cwd } : {}),
    ...(bot.extraCwds && bot.extraCwds.length > 0 ? { extraCwds: [...bot.extraCwds] } : {}),
    ...(bot.workspaceWriteCwds ? { workspaceWriteCwds: [...bot.workspaceWriteCwds] } : {}),
    ...(typeof bot.timeoutSec === 'number' && bot.timeoutSec > 0 ? { timeoutSec: bot.timeoutSec } : {}),
    createdAtMs: bot.createdAtMs,
    updatedAtMs: bot.updatedAtMs,
    ...(stats ? {
      messageCount: stats.count,
      ...(stats.lastPreview ? { lastMessagePreview: stats.lastPreview } : {}),
      ...(stats.lastAtMs ? { lastMessageAtMs: stats.lastAtMs } : {}),
    } : {}),
  }
}

export function migrateButlerBrand(bots: BotRecord[]): boolean {
  const legacyBrands = ['鲸歌', '鲸集']
  const names = new Set(bots.map(bot => bot.name.toLowerCase()))
  let changed = false
  for (const bot of bots) {
    if (bot.kind !== 'bot' || !bot.canManageBots) continue
    if (legacyBrands.some(brand => bot.name === `${brand}管家`)) {
      let name = BUTLER_NAME
      for (let suffix = 2; names.has(name.toLowerCase()); suffix++) name = `${BUTLER_NAME} ${suffix}`
      bot.name = name
      names.add(name.toLowerCase())
      changed = true
    }
    // Only replace the exact previous stock prompt, never a user's edited version.
    if (bot.id === BUTLER_ID && createHash('sha256').update(bot.systemPrompt).digest('hex') ===
        '836caf49f3a7ba229d8d25ef995f291c2e480c32670bbbd1582bf0a1a653d4ef') {
      bot.systemPrompt = BUTLER_SYSTEM_PROMPT.zh
      changed = true
    }
    for (const brand of legacyBrands) {
      const intro = `你是「${brand}管家（Cete Butler）」，${brand}（Cete）`
      if (bot.systemPrompt.trim() === LEGACY_BUTLER_PROMPT.replace('鲸歌', brand)) {
        bot.systemPrompt = BUTLER_SYSTEM_PROMPT.zh
        changed = true
      } else if (bot.systemPrompt.startsWith(intro)) {
        bot.systemPrompt = bot.systemPrompt.replace(intro, `你是「${BUTLER_NAME}」，Cete `)
          .replace(`（${brand}面板内`, '（Cete 面板内')
        changed = true
      }
    }
  }
  return changed
}

export function createButler(now: number, language: Language): BotRecord {
  return {
    id: BUTLER_ID, ...butlerProfile, systemPrompt: BUTLER_SYSTEM_PROMPT[language],
    modelConfig: { source: 'dsh' }, memberIds: [], createdAtMs: now, updatedAtMs: now,
  }
}

const MAX_ROLE_MEMORY_CHARS = 16_000

function normalizeRoleMemory(raw?: Partial<RoleMemoryConfig>, prev?: RoleMemoryConfig): RoleMemoryConfig | undefined {
  if (raw === undefined) return prev
  const enabled = raw.enabled !== undefined ? Boolean(raw.enabled) : Boolean(prev?.enabled ?? false)
  const content = raw.content !== undefined ? String(raw.content).trim() : String(prev?.content ?? '').trim()
  if (content.length > MAX_ROLE_MEMORY_CHARS) {
    throw new CeteError(`Role memory must be ${MAX_ROLE_MEMORY_CHARS} characters or fewer.`, 'CETE_INVALID_ARGS')
  }
  if (!enabled && !content) return undefined
  return { enabled, content }
}

/** Apply to the in-memory roster. The caller owns the lock and commits the entire team together. */
export function applyBotInput(store: { photos: AvatarPhotos; listSkills(): SkillRecord[] }, bots: BotRecord[], input: SaveBotInput): BotRecord {
  const name = String(input.name || '').trim()
  if (!name) throw new CeteError('Bot or room name is required.', 'CETE_INVALID_ARGS')
  if (name.length > 80) throw new CeteError('Bot or room name must be 80 characters or fewer.', 'CETE_INVALID_ARGS')

  const existingIdx = input.id ? bots.findIndex(b => b.id === input.id) : -1
  const existing = existingIdx >= 0 ? bots[existingIdx] : undefined

  const kind: BotKind = input.kind ?? existing?.kind ?? 'bot'
  if (kind !== 'bot' && kind !== 'room') {
    throw new CeteError(`Invalid kind "${String(kind)}"; expected "bot" or "room".`, 'CETE_INVALID_ARGS')
  }

  if (existing && existing.kind !== kind) {
    throw new CeteError('A private agent and a room cannot share a history identity.', 'CETE_INVALID_ARGS')
  }

  const mode: BotMode = kind === 'room' ? 'chat' : (input.mode ?? existing?.mode ?? 'chat')
  if (mode !== 'chat' && mode !== 'agent') {
    throw new CeteError(`Invalid mode "${String(mode)}"; expected "chat" or "agent".`, 'CETE_INVALID_ARGS')
  }

  const duplicate = bots.find(b => b.name.toLowerCase() === name.toLowerCase() && b.id !== existing?.id)
  if (duplicate) {
    throw new CeteError(`A ${duplicate.kind} named "${name}" already exists.`, 'CETE_INVALID_ARGS')
  }

  const memberIds = kind === 'room'
    ? [...new Set((input.memberIds ?? existing?.memberIds ?? []).map(s => String(s).trim()).filter(Boolean))]
    : []

  if (kind === 'room') {
    for (const mid of memberIds) {
      const target = bots.find(b => b.id === mid && b.kind === 'bot')
      if (!target) {
        throw new CeteError(`Room member "${mid}" does not exist or is not a bot.`, 'CETE_INVALID_ARGS')
      }
    }
  }

  const routes = input.memberModels
  if (routes !== undefined && (kind !== 'room' || !routes || typeof routes !== 'object' || Array.isArray(routes)
    || Object.entries(routes).some(([id, route]) => !memberIds.includes(id) || !memberRoute(route)))) {
    throw new CeteError('Invalid room member model.', 'CETE_INVALID_ARGS')
  }
  const memberModels = roomModels(memberIds, routes ?? existing?.memberModels)

  const prevModel = existing?.modelConfig ?? { source: 'dsh' as const }
  const nextModelInput = input.modelConfig ?? {}
  const source = nextModelInput.source ?? prevModel.source ?? 'dsh'
  const nativeAgent = mode === 'agent' && source === 'dsh'
  if (input.permissionPreset != null && (!nativeAgent ||
    !isAgentPermissionPreset(input.permissionPreset))) {
    throw new CeteError('只有能使用工具的智能体才能设置执行权限。', 'CETE_INVALID_ARGS')
  }
  const permissionPreset = input.permissionPreset === undefined ? existing?.permissionPreset : input.permissionPreset
  if (source !== 'dsh' && source !== 'custom') {
    throw new CeteError(`Invalid model source "${String(source)}".`, 'CETE_INVALID_ARGS')
  }

  const baseUrl = (nextModelInput.baseUrl ?? prevModel.baseUrl ?? '').trim()
  const endpoint = customModelEndpoint(baseUrl)
  if (source === 'custom' && baseUrl && !endpoint) {
    throw new CeteError('Custom model URL must be a valid HTTP(S) URL without credentials or a fragment.', 'CETE_INVALID_ARGS')
  }
  const sameEndpoint = Boolean(endpoint) && endpoint === customModelEndpoint(prevModel.baseUrl)
    && source === 'custom' && prevModel.source === 'custom'
  let apiKey = sameEndpoint ? prevModel.apiKey : undefined
  const providedEnv = nextModelInput.apiKeyEnv?.trim()
  const apiKeyEnv = source === 'custom' && endpoint
    ? (sameEndpoint ? providedEnv ?? prevModel.apiKeyEnv : providedEnv === prevModel.apiKeyEnv ? undefined : providedEnv)
    : undefined
  if (nextModelInput.clearApiKey) {
    apiKey = undefined
  } else if (source === 'custom' && endpoint && typeof nextModelInput.apiKey === 'string' && nextModelInput.apiKey.trim().length > 0) {
    apiKey = nextModelInput.apiKey.trim()
  }

  const modelConfig: BotModelConfig = {
    source,
    ...(nextModelInput.provider !== undefined
      ? (nextModelInput.provider.trim() ? { provider: nextModelInput.provider.trim() } : {})
      : (prevModel.provider ? { provider: prevModel.provider } : {})),
    ...(nextModelInput.model !== undefined
      ? (nextModelInput.model.trim() ? { model: nextModelInput.model.trim() } : {})
      : (prevModel.model ? { model: prevModel.model } : {})),
    ...(baseUrl ? { baseUrl } : {}),
    ...(apiKeyEnv ? { apiKeyEnv } : {}),
    ...(apiKey ? { apiKey } : {}),
    ...(typeof nextModelInput.temperature === 'number' && Number.isFinite(nextModelInput.temperature)
      ? { temperature: Math.min(Math.max(nextModelInput.temperature, 0), 2) }
      : (prevModel.temperature !== undefined ? { temperature: prevModel.temperature } : {})),
    ...(typeof nextModelInput.maxTokens === 'number' && Number.isFinite(nextModelInput.maxTokens) && nextModelInput.maxTokens > 0
      ? { maxTokens: Math.round(nextModelInput.maxTokens) }
      : (prevModel.maxTokens !== undefined ? { maxTokens: prevModel.maxTokens } : {})),
    ...(nextModelInput.reasoningEffort !== undefined
      ? (nextModelInput.reasoningEffort.trim() ? { reasoningEffort: nextModelInput.reasoningEffort.trim() } : {})
      : (prevModel.reasoningEffort ? { reasoningEffort: prevModel.reasoningEffort } : {})),
  }

  const now = Date.now()
  const id = existing?.id ?? `${kind}-${randomUUID().slice(0, 8)}`
  const color = String(input.avatarColor || existing?.avatarColor || pickFreshAvatarColor(kind, bots)).trim()
  const emoji = String(input.avatarEmoji || existing?.avatarEmoji || name.slice(0, 1).toUpperCase()).trim().slice(0, 4)
  let avatarPreset = existing?.avatarPreset ?? ''
  if (input.avatarPreset !== undefined) {
    avatarPreset = normalizeAvatarPreset(input.avatarPreset)
  } else if (!existing) {
    const namedPreset = kind === 'bot' ? namedCreaturePreset(name) : undefined
    avatarPreset = namedPreset ?? pickFreshAvatarPreset(kind, bots, effectiveBotPreset)
  }
  // Rooms always show a picture, never a letter.
  if (kind === 'room' && avatarPreset === LETTER_PRESET) {
    avatarPreset = existing ? avatarPresetForDisplay(id) : pickFreshAvatarPreset(kind, bots, effectiveBotPreset)
  }
  let skillBindings: SkillBinding[] = []
  if (kind === 'bot') {
    if (input.skillBindings !== undefined) {
      const seen = new Set<string>()
      for (const sb of input.skillBindings) {
        const sid = String(sb?.skillId ?? '').trim()
        if (!sid || seen.has(sid)) continue
        seen.add(sid)
        const modeVal = sb.mode === 'always' || sb.mode === 'manual' ? sb.mode : 'auto'
        skillBindings.push({ skillId: sid, mode: modeVal })
      }
    } else if (input.skillIds !== undefined) {
      // Legacy callers passing skillIds preserve existing binding mode or default to 'always' for backward compatibility
      const prevModes = new Map(normalizeSkillBindings(existing ?? {}).map(b => [b.skillId, b.mode]))
      const ids = [...new Set(input.skillIds.map(s => String(s).trim()).filter(Boolean))]
      skillBindings = ids.map(sid => ({ skillId: sid, mode: prevModes.get(sid) ?? 'always' }))
    } else if (existing) {
      skillBindings = normalizeSkillBindings(existing)
    }
  }
  const skillIds = skillBindings.map(b => b.skillId)

  if (kind === 'bot' && skillIds.length > 0) {
    const knownSkills = new Set(store.listSkills().map(s => s.id))
    for (const sid of skillIds) {
      if (!knownSkills.has(sid)) {
        throw new CeteError(`Assigned skill "${sid}" does not exist in the Cete skill library.`, 'CETE_INVALID_ARGS')
      }
    }
  }

  const deniedTools = kind === 'bot'
    ? [...new Set((input.deniedTools ?? existing?.deniedTools ?? []).map(s => String(s).trim()).filter(s => s.length > 0 && s.length <= 120))]
    : []
  const cwd = input.cwd !== undefined
    ? normalizeAndValidateCwd(input.cwd)
    : existing?.cwd
  const extraCwds = input.extraCwds !== undefined
    ? normalizeAndValidateExtraCwds(input.extraCwds, cwd, existing?.extraCwds)
    : normalizeExtraCwds(existing?.extraCwds, cwd)
  const writeCwds = writableDirectories(input.workspaceWriteCwds, existing, cwd, extraCwds)
  const roleMemory = kind === 'bot'
    ? normalizeRoleMemory(input.roleMemory, existing?.roleMemory)
    : undefined
  const channelMemory = kind === 'room'
    ? String(input.channelMemory !== undefined ? input.channelMemory : (existing?.channelMemory ?? '')).trim().slice(0, 8000)
    : ''
  const useRoleMemory = kind === 'room'
    ? (input.useRoleMemory !== undefined ? Boolean(input.useRoleMemory) : (existing?.useRoleMemory !== false))
    : undefined
  const rawRoomMode = input.roomMode ?? existing?.roomMode ?? DEFAULT_ROOM_MODE
  if (kind === 'room' && !isRoomMode(rawRoomMode)) {
    throw new CeteError(`Invalid roomMode "${String(rawRoomMode)}"; expected "once", "relay", "roundtable", or "coordinator".`, 'CETE_INVALID_ARGS')
  }
  const maxTurns = withinLimits(input.maxTurns ?? existing?.maxTurns, roomTurns)
  const rawTimeoutSec = input.timeoutSec !== undefined
    ? (input.timeoutSec === null || input.timeoutSec === 0 || String(input.timeoutSec).trim() === '' ? undefined : Number(input.timeoutSec))
    : existing?.timeoutSec
  const timeoutSec = rawTimeoutSec !== undefined && Number.isFinite(rawTimeoutSec) && rawTimeoutSec > 0
    ? withinLimits(rawTimeoutSec, settings.defaultTimeoutSec)
    : undefined

  if (input.avatarPhoto !== undefined) {
    const photo = typeof input.avatarPhoto === 'string' ? store.photos.save(Buffer.from(input.avatarPhoto, 'base64')) : undefined
    if (!photo) throw new CeteError('头像图片无法使用，请换一张 JPG、PNG 或 WebP。', 'CETE_INVALID_ARGS')
    avatarPreset = photo
  }

  const saved: BotRecord = {
    id,
    name,
    kind,
    mode,
    description: String(input.description ?? existing?.description ?? '').trim(),
    systemPrompt: String(input.systemPrompt ?? existing?.systemPrompt ?? '').trim(),
    avatarColor: color,
    avatarEmoji: emoji || 'B',
    ...(avatarPreset ? { avatarPreset } : {}),
    modelConfig,
    memberIds,
    ...(memberModels && { memberModels }),
    ...(kind === 'bot' && skillIds.length > 0 ? { skillIds, skillBindings } : {}),
    ...(kind === 'bot' && deniedTools.length > 0 ? { deniedTools } : {}),
    ...(nativeAgent && permissionPreset ? { permissionPreset } : {}),
    ...(kind === 'bot' && (input.canManageBots ?? existing?.canManageBots) ? { canManageBots: true } : {}),
    ...(kind === 'bot' && roleMemory ? { roleMemory } : {}),
    ...(kind === 'room' ? { roomMode: rawRoomMode, maxTurns, useRoleMemory, ...(channelMemory ? { channelMemory } : {}) } : {}),
    ...(cwd ? { cwd } : {}),
    ...(extraCwds.length > 0 ? { extraCwds } : {}),
    ...(writeCwds ? { workspaceWriteCwds: writeCwds } : {}),
    ...(timeoutSec !== undefined ? { timeoutSec } : {}),
    createdAtMs: existing?.createdAtMs ?? now,
    updatedAtMs: now,
  }

  if (existingIdx >= 0) {
    bots[existingIdx] = saved
  } else {
    bots.unshift(saved)
  }
  return saved
}
