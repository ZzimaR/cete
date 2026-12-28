import type { Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'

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

/**
 * Schemastery configuration schema for `dsh-cete`.
 * Live-updatable fields are marked `.volatile()` so DSH's `ctx.settings` /
 * `plugins.bundle.config` form can apply changes without restarting Host.
 * `dataDir` is resolved once at plugin startup and therefore requires a Host restart.
 */
export const Config = z.object({
  defaultProvider: z.string().default('').volatile().description('Default DSH LLM provider id (empty = follow DSH default model)'),
  defaultModel: z.string().default('').volatile().description('Default DSH model id (empty = follow DSH default model)'),
  defaultTimeoutSec: z.number().min(10).max(1800).default(300).volatile().description('Default timeout in seconds for a single Bot turn'),
  maxHistoryMessages: z.number().min(4).max(200).default(40).volatile().description('Maximum historical messages included in LLM context'),
  maxAttachmentMb: z.number().min(1).max(100).default(25).volatile().description('Maximum single attachment upload size in MiB'),
  enableAgentMode: z.boolean().default(true).volatile().description('Allow Bots configured in Agent mode to run via DSH ctx.agents with tools'),
  dataDir: z.string().default('').description('Custom storage directory (empty = $DSH_HOME/cete; requires Host restart)'),
  memoryAtlas: z.boolean().default(false).volatile().description('Opt into Atlas Value for Chinese personal chats with agreement learning'),
  memoryAtlasProactive: z.boolean().default(false).volatile().description('Allow Atlas to mention due plans during conversational breaks'),
  semanticRecall: z.boolean().default(false).volatile().description('Allow background relevance and freshness checks, plus short-message agreement detection in suggest mode'),
  memoryWritePolicy: z.union(['manual', 'suggest', 'auto', 'learn']).default('suggest').volatile().description('Memory write policy for background extraction and Agent tools (manual / suggest / auto / learn)'),
  backgroundModelMode: z.union(['follow_bot', 'dsh_default', 'custom', 'off']).default('follow_bot').volatile().description('Model strategy for background tasks like skill draft generation (follow_bot / dsh_default / custom / off)'),
  backgroundProvider: z.string().default('').volatile().description('Custom provider id when backgroundModelMode is "custom"'),
  backgroundModel: z.string().default('').volatile().description('Custom model id when backgroundModelMode is "custom"'),
})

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
