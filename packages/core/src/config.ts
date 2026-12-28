/** Live settings are read on demand. Plain values are also valid. */
interface Volatile<T> { get(): T }

export type BackgroundModelMode = 'follow_bot' | 'dsh_default' | 'custom' | 'off'

export type MemoryWritePolicy = 'manual' | 'suggest' | 'auto' | 'learn'

export interface RawCeteConfig {
  defaultProvider?: Volatile<string> | string
  defaultModel?: Volatile<string> | string
  defaultTimeoutSec?: Volatile<number> | number
  maxHistoryMessages?: Volatile<number> | number
  maxAttachmentMb?: Volatile<number> | number
  enableAgentMode?: Volatile<boolean> | boolean
  dataDir?: Volatile<string> | string
  memoryAtlas?: Volatile<boolean> | boolean
  memoryAtlasProactive?: Volatile<boolean> | boolean
  semanticRecall?: Volatile<boolean> | boolean
  memoryWritePolicy?: Volatile<string> | string
  backgroundModelMode?: Volatile<string> | string
  backgroundProvider?: Volatile<string> | string
  backgroundModel?: Volatile<string> | string
}

export interface ResolvedCeteConfig {
  defaultProvider: string
  defaultModel: string
  defaultTimeoutSec: number
  maxHistoryMessages: number
  maxAttachmentMb: number
  enableAgentMode: boolean
  dataDir: string
  memoryAtlas: boolean
  memoryAtlasProactive: boolean
  semanticRecall: boolean
  memoryWritePolicy: MemoryWritePolicy
  backgroundModelMode: BackgroundModelMode
  backgroundProvider: string
  backgroundModel: string
}

function unwrap<T>(value: Volatile<T> | T | undefined, fallback: T): T {
  if (value === undefined || value === null) return fallback
  if (typeof value === 'object' && 'get' in (value as object) && typeof (value as Volatile<T>).get === 'function') {
    const resolved = (value as Volatile<T>).get()
    return resolved === undefined || resolved === null ? fallback : (resolved as unknown as T)
  }
  return value as T
}

export function readCeteConfig(raw?: RawCeteConfig): ResolvedCeteConfig {
  const defaultTimeoutSec = Number(unwrap(raw?.defaultTimeoutSec, 300))
  const maxHistoryMessages = Number(unwrap(raw?.maxHistoryMessages, 40))
  const maxAttachmentMb = Number(unwrap(raw?.maxAttachmentMb, 25))
  const rawBgMode = String(unwrap(raw?.backgroundModelMode, 'follow_bot')).trim()
  const backgroundModelMode: BackgroundModelMode =
    rawBgMode === 'dsh_default' || rawBgMode === 'custom' || rawBgMode === 'off' ? rawBgMode : 'follow_bot'
  const rawMemPolicy = String(unwrap(raw?.memoryWritePolicy, 'suggest')).trim()
  const memoryWritePolicy: MemoryWritePolicy =
    rawMemPolicy === 'manual' || rawMemPolicy === 'auto' || rawMemPolicy === 'learn' ? rawMemPolicy : 'suggest'
  return {
    defaultProvider: String(unwrap(raw?.defaultProvider, '')).trim(),
    defaultModel: String(unwrap(raw?.defaultModel, '')).trim(),
    defaultTimeoutSec: Number.isFinite(defaultTimeoutSec) ? Math.min(Math.max(Math.round(defaultTimeoutSec), 10), 1800) : 300,
    maxHistoryMessages: Number.isFinite(maxHistoryMessages) ? Math.min(Math.max(Math.round(maxHistoryMessages), 4), 200) : 40,
    maxAttachmentMb: Number.isFinite(maxAttachmentMb) ? Math.min(Math.max(Math.round(maxAttachmentMb), 1), 100) : 25,
    enableAgentMode: Boolean(unwrap(raw?.enableAgentMode, true)),
    dataDir: String(unwrap(raw?.dataDir, '')).trim(),
    memoryAtlas: unwrap(raw?.memoryAtlas, false) === true,
    memoryAtlasProactive: unwrap(raw?.memoryAtlasProactive, false) === true,
    semanticRecall: Boolean(unwrap(raw?.semanticRecall, false)),
    memoryWritePolicy,
    backgroundModelMode,
    backgroundProvider: String(unwrap(raw?.backgroundProvider, '')).trim(),
    backgroundModel: String(unwrap(raw?.backgroundModel, '')).trim(),
  }
}
