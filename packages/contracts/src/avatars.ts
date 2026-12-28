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

/** In the order the picker shows them. */
export const GROUP_AVATAR_PRESETS = {
  'pod-crew': '三个伙伴',
  'pod-calf': '鲸鱼母子',
  'pod-boat': '扬帆同行',
  'pod-submarine': '潜水小队',
  'pod-lighthouse': '灯塔',
  pod: '并游鲸群',
  'pod-reef': '珊瑚鱼群',
  'pod-circle': '深海鱼环',
  'pod-tide': '潮汐鲸群',
} as const

/** Rooms without a stored avatar get one of these from their id. Never change this list. */
export const ORIGINAL_GROUP_PRESETS = ['pod', 'pod-reef', 'pod-circle', 'pod-tide'] as const
/** New rooms take turns with the others. */
export const FRESH_GROUP_PRESETS = Object.keys(GROUP_AVATAR_PRESETS).filter(id => !(ORIGINAL_GROUP_PRESETS as readonly string[]).includes(id))

export function namedCreaturePreset(name: string): string | undefined {
  const creature = name.trim().split(/[\s·・:：—-]/, 1)[0]
  return Object.entries(SEA_CREATURE_PRESETS).find(([, label]) => label === creature)?.[0]
}

/** Uploaded photos are stored by the host and named by their content. */
export function isPhoto(preset: string | undefined): boolean {
  return !!preset && /^photo-[a-f0-9]{24}$/.test(preset)
}
