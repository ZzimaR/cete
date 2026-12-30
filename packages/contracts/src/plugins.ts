import type { Effort } from './reasoning.ts'

export type PluginPlatform = 'win32' | 'darwin' | 'linux'

/** Safe declarative badge icon for a plugin card (never loads untrusted external URLs). */
export interface PluginIcon {
  /** Built-in icon name (e.g. `sparkles`, `terminal`, `globe`, `code`, `wrench`). */
  symbol?: string
  /** Optional `#rgb` or `#rrggbb` accent tint. */
  color?: string
}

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
  /** Official HTTPS download or installation guide URL shown when the CLI is missing. */
  installUrl?: string
  /** Short instruction telling the user how to sign in to this CLI before connecting. */
  loginHint?: string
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

/** Declarative cloud API provider preset bundled inside a plugin manifest. */
export interface ProviderPreset {
  id: string
  name: string
  baseUrl: string
  protocol: 'openai' | 'anthropic'
  /** Optional HTTPS page where the user obtains an API key. */
  keyUrl?: string
  description?: string
  models: { id: string; name?: string; contextWindow?: number }[]
}

/** Declarative slash command contributed by a plugin. */
export interface PluginCommand {
  /** Lowercase command name without leading slash (e.g. `review`). */
  name: string
  description: string
  prompt: string
}

/** Declarative pure-JSON theme palette contributed by a plugin (no code execution). */
export interface PluginTheme {
  id: string
  name: string
  /** Token name to `[lightHex, darkHex]` pair (e.g. `canvas`, `surface`, `fg`, `accent`). */
  colors: Record<string, [string, string]>
}

/** One plugin marketplace source (official, custom HTTPS index, or local directory). */
export interface MarketSource {
  id: string
  name: string
  /** HTTPS URL ending in `index.json` (or base URL), or an absolute local directory path. */
  url: string
  builtin?: boolean
}

/** Convert a plugin harness ID (e.g. `my_acp`) into its provider ID (`plugin:my_acp`). */
export const pluginProviderId = (harnessId: string) => `plugin:${harnessId}` as const

/** Extract the harness ID from a `plugin:<id>` provider ID. */
export const harnessIdOf = (providerId: string) =>
  providerId.startsWith('plugin:') ? providerId.slice('plugin:'.length) : undefined
