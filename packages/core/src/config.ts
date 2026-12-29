import { settings, settingValue, type SettingKey, type SettingValues } from '@cete/contracts/settings.ts'

/** Live settings are read on demand. Plain values are also valid. */
interface Volatile<T> { get(): T }

export type RawCeteConfig = { [Key in SettingKey]?: unknown }

export type ResolvedCeteConfig = SettingValues
export type MemoryWritePolicy = SettingValues['memoryWritePolicy']

function unwrap(value: unknown): unknown {
  return typeof (value as Volatile<unknown> | undefined)?.get === 'function' ? (value as Volatile<unknown>).get() : value
}

export function readCeteConfig(raw?: RawCeteConfig): ResolvedCeteConfig {
  const keys = Object.keys(settings) as SettingKey[]
  return Object.fromEntries(keys.map(key => [key, settingValue(key, unwrap(raw?.[key]))])) as unknown as ResolvedCeteConfig
}
