/**
 * General settings. Each one is defined here once: its default, limits and choices also shape the
 * stored types, the plugin form, the keys Desktop may save and the inputs in the workbench.
 */
interface NumberSetting { kind: 'number'; default: number; min: number; max: number }
interface TextSetting { kind: 'text'; default: string }
interface SwitchSetting { kind: 'switch'; default: boolean }
interface ChoiceSetting { kind: 'choice'; default: string; options: readonly string[] }
export type SettingDefinition = NumberSetting | TextSetting | SwitchSetting | ChoiceSetting

export const settings = {
  defaultProvider: { kind: 'text', default: '' },
  defaultModel: { kind: 'text', default: '' },
  defaultTimeoutSec: { kind: 'number', default: 300, min: 10, max: 1800 },
  maxHistoryMessages: { kind: 'number', default: 40, min: 4, max: 200 },
  /** MiB for one file. */
  maxAttachmentMb: { kind: 'number', default: 25, min: 1, max: 100 },
  enableAgentMode: { kind: 'switch', default: true },
  /** Empty selects the default directory. Read once at startup. */
  dataDir: { kind: 'text', default: '' },
  memoryAtlas: { kind: 'switch', default: false },
  memoryAtlasProactive: { kind: 'switch', default: false },
  semanticRecall: { kind: 'switch', default: false },
  memoryWritePolicy: { kind: 'choice', default: 'suggest', options: ['manual', 'suggest', 'auto', 'learn'] },
  backgroundModelMode: { kind: 'choice', default: 'follow_bot', options: ['follow_bot', 'dsh_default', 'custom', 'off'] },
  backgroundProvider: { kind: 'text', default: '' },
  backgroundModel: { kind: 'text', default: '' },
} as const satisfies Record<string, SettingDefinition>

export type SettingKey = keyof typeof settings

type ValueOf<S> = S extends { options: readonly (infer Option)[] } ? Option
  : S extends { kind: 'number' } ? number
  : S extends { kind: 'switch' } ? boolean
  : string

export type SettingValues = { [Key in SettingKey]: ValueOf<(typeof settings)[Key]> }

/** How many replies one message may trigger in a room. */
export const roomTurns = { default: 8, min: 1, max: 16 } as const

/** Round into the allowed range. Missing and unusable values take the default. */
export function withinLimits(value: unknown, limits: { default: number; min: number; max: number }): number {
  return Math.min(Math.max(Math.round(Number(value)) || limits.default, limits.min), limits.max)
}

/** The value to use for a stored or submitted setting, whatever its shape. */
export function settingValue<Key extends SettingKey>(key: Key, raw: unknown): SettingValues[Key] {
  const setting: SettingDefinition = settings[key]
  const read = () => {
    if (setting.kind === 'number') return withinLimits(raw, setting)
    if (setting.kind === 'switch') return typeof raw === 'boolean' ? raw : setting.default
    const text = String(raw ?? setting.default).trim()
    return setting.kind === 'text' || setting.options.includes(text) ? text : setting.default
  }
  return read() as SettingValues[Key]
}
