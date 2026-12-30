import type { Effort } from './reasoning.ts'

/** Declarative ACP model-engine entry in a plugin's `manifest.json`. */
export interface HarnessDraft {
  id: string
  name: string
  /** A full executable path or installed command name (e.g. `opencode`, `claude-acp`). Resolved to a full path on connect. */
  command: string
  args: string[]
  /** Names of environment variables the harness needs. Their values stay OS-encrypted and outside manifests. */
  env?: string[]
  /** Short one-line description shown on the plugin page. */
  description?: string
}

/** One model discovered from an ACP harness (with optional grouped reasoning effort variants). */
export interface HarnessModel {
  slug: string
  name: string
  /** Underlying ACP model IDs keyed by effort, when variants are grouped. */
  variants?: Partial<Record<Effort, string>>
  efforts?: Effort[]
  defaultEffort?: Effort
  contextWindow?: number
}

/** Runtime state of a configured external plugin ACP harness. */
export interface PluginHarnessState extends HarnessDraft {
  hasKey: boolean
  enabled: boolean
  models: HarnessModel[]
}

/** Convert a plugin harness ID (e.g. `my_acp`) into its provider ID (`plugin:my_acp`). */
export const pluginProviderId = (harnessId: string) => `plugin:${harnessId}` as const

/** Extract the harness ID from a `plugin:<id>` provider ID. */
export const harnessIdOf = (providerId: string) =>
  providerId.startsWith('plugin:') ? providerId.slice('plugin:'.length) : undefined
