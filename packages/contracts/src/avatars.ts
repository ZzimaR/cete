import type { BotKind } from './types.ts'

export const SEA_CREATURE_PRESETS = {
  'blue-whale': '蓝鲸',
  'sperm-whale': '抹香鲸',
  orca: '虎鲸',
  beluga: '白鲸',
  narwhal: '独角鲸',
  dolphin: '海豚',
  jellyfish: '水母',
  octopus: '章鱼',
  pufferfish: '河豚',
  humpback: '座头鲸',
} as const
export const SEA_CREATURE_PRESET_IDS = Object.keys(SEA_CREATURE_PRESETS)

/** In the order the picker shows them. */
export const GROUP_AVATAR_PRESETS = {
  'pod-crew': '三个伙伴',
  'pod-calf': '鲸鱼母子',
  'pod-boat': '扬帆同行',
  'pod-submarine': '潜水小队',
  'pod-lighthouse': '灯塔',
  pod: '并游鲸群',
  'pod-reef': '珊瑚小鱼',
  'pod-circle': '救生圈',
  'pod-tide': '鲸尾浪花',
} as const

/** Rooms without a stored avatar get one of these from their id. Never change this list. */
export const ORIGINAL_GROUP_PRESETS = ['pod', 'pod-reef', 'pod-circle', 'pod-tide'] as const
/** New rooms take turns with the others. */
export const FRESH_GROUP_PRESETS = Object.keys(GROUP_AVATAR_PRESETS).filter(id => !(ORIGINAL_GROUP_PRESETS as readonly string[]).includes(id))

/** Show the letter badge instead of a sprite. */
export const LETTER_PRESET = 'letter'

export function hashAvatarSeed(seed: string, initial = 0): number {
  let hash = initial
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0
  return hash
}

function presetForHash(kind: BotKind, hash: number): string {
  const pool = kind === 'room' ? ORIGINAL_GROUP_PRESETS : SEA_CREATURE_PRESET_IDS
  return pool[hash % pool.length]!
}

/** Preserve the displayed avatar of records saved without a preset. */
export function avatarPresetForDisplay(seed: string): string {
  return presetForHash(seed.startsWith('room-') ? 'room' : 'bot', hashAvatarSeed(seed))
}

/** Preserve how unstored avatars count when allocating a preset to a new bot or room. */
export function avatarPresetForAllocation(seed: string, kind: BotKind): string {
  return presetForHash(kind, hashAvatarSeed(seed, 2166136261))
}

/** Pick the least-used preset, breaking ties in picker order. */
export function pickFreshAvatarPreset(kind: BotKind, roster: readonly { kind: BotKind; id: string; avatarPreset?: string }[],
  resolve: (preset: string | undefined, seed: string, kind: BotKind) => string | null): string {
  const pool = kind === 'room' ? FRESH_GROUP_PRESETS : SEA_CREATURE_PRESET_IDS
  const counts = new Map(pool.map(id => [id, 0]))
  for (const bot of roster) {
    if (bot.kind !== kind) continue
    const preset = resolve(bot.avatarPreset, bot.id, kind)
    if (!preset) continue
    const count = counts.get(preset)
    if (count !== undefined) counts.set(preset, count + 1)
  }
  return pool.reduce((best, preset) => counts.get(preset)! < counts.get(best)! ? preset : best)
}

export function namedCreaturePreset(name: string): string | undefined {
  const creature = name.trim().split(/[\s·・:：—-]/, 1)[0]
  return Object.entries(SEA_CREATURE_PRESETS).find(([, label]) => label === creature)?.[0]
}

/** Uploaded photos are stored by the host and named by their content. */
export function isPhoto(preset: string | undefined): boolean {
  return !!preset && /^photo-[a-f0-9]{24}$/.test(preset)
}
