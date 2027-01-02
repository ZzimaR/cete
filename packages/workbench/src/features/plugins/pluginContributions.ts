import { useSyncExternalStore } from 'react'
import type { PluginBundle, ServiceSummary } from '@cete/contracts/desktop.ts'
import type { PluginCommand, PluginTheme } from '@cete/contracts/plugins.ts'
import { defaultTheme, isPluginPalette, themeColors } from '../../themes/index.ts'
import { updatePreferences, workbenchPreferences } from '../../preferences/workbenchPreferences.ts'
import { getLocale, t } from '../../i18n/index.ts'

export interface McpAppBinding {
  serverId: string
  tool: string
  toolName: string
  description: string
  uiResourceUri: string
}

export interface InstalledPluginTheme {
  key: `plugin:${string}`
  pluginId: string
  pluginName: string
  pluginLocales?: PluginBundle['locales']
  theme: PluginTheme
}

export interface InstalledPluginCommand {
  key: string
  pluginId: string
  pluginName: string
  command: PluginCommand
}

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/
const ALLOWED_TOKENS = new Set(Object.keys(themeColors(defaultTheme)))
const STYLE_ID = 'cete-plugin-themes'

export function pluginThemeKey(pluginId: string, themeId: string): `plugin:${string}` {
  return `plugin:${pluginId}:${themeId}`
}

export function templateText(item: Pick<PluginBundle, 'name' | 'description' | 'locales'>) {
  const text = item.locales?.[getLocale()]
  return { name: text?.name ?? item.name, description: text?.description ?? item.description }
}

/** Older official manifests combined both names before localized display fields were available. */
export function contributionLabel(pluginId: string, name: string): string {
  if (pluginId === 'review_notes' && name === 'Review notes · 审查笔记') return t("plugin::Review notes")
  if (pluginId === 'review_notes' && name === 'Review editor · 审查编辑') return t("plugin::Review editor")
  if (pluginId === 'atelier_theme' && name === '松林 · Forest') return t("plugin::Forest")
  return name
}

export function extractPluginThemes(plugins: readonly PluginBundle[]): InstalledPluginTheme[] {
  const out: InstalledPluginTheme[] = []
  for (const plugin of plugins) {
    for (const theme of plugin.themes ?? []) {
      const key = pluginThemeKey(plugin.id, theme.id)
      if (!isPluginPalette(key)) continue
      out.push({ key, pluginId: plugin.id, pluginName: plugin.name, theme,
        ...(plugin.locales && { pluginLocales: plugin.locales }) })
    }
  }
  return out
}

export function extractPluginCommands(plugins: readonly PluginBundle[]): InstalledPluginCommand[] {
  const out: InstalledPluginCommand[] = []
  for (const plugin of plugins) {
    for (const command of plugin.commands ?? []) {
      out.push({ key: `${plugin.id}:${command.name}`, pluginId: plugin.id, pluginName: plugin.name, command })
    }
  }
  return out
}

/** Compile declarative plugin theme tokens into scoped CSS custom properties (never executes code). */
export function buildPluginThemesCss(items: readonly InstalledPluginTheme[]): string {
  const defaults = themeColors(defaultTheme)
  const rules: string[] = []
  for (const { key, theme } of items) {
    if (!isPluginPalette(key)) continue
    const decls: string[] = []
    for (const [token, pair] of Object.entries(theme.colors)) {
      if (!ALLOWED_TOKENS.has(token) || !Array.isArray(pair) || pair.length !== 2) continue
      const [light, dark] = pair
      if (typeof light !== 'string' || typeof dark !== 'string' || !HEX_COLOR.test(light) || !HEX_COLOR.test(dark)) continue
      decls.push(`--cete-${token}: light-dark(${light}, ${dark});`)
    }
    if (!decls.length) continue
    rules.push(`:is(.cete_shell, .cete_cfg_shell)[data-cete-palette="${key}"] { ${decls.join(' ')} }`)
    const pageColor = (theme.colors.rail?.[0] && HEX_COLOR.test(theme.colors.rail[0]) ? theme.colors.rail[0]
      : theme.colors.canvas?.[0] && HEX_COLOR.test(theme.colors.canvas[0]) ? theme.colors.canvas[0]
      : defaults.rail[0])
    const buttonColor = (theme.colors.accent?.[0] && HEX_COLOR.test(theme.colors.accent[0]) ? theme.colors.accent[0]
      : theme.colors.brand?.[0] && HEX_COLOR.test(theme.colors.brand[0]) ? theme.colors.brand[0]
      : defaults.accent[0])
    rules.push(`[data-swatch="${key}"] { --swatch-page: ${pageColor}; --swatch-button: ${buttonColor}; }`)
  }
  return rules.join('\n')
}

export function extractMcpApps(servers: readonly ServiceSummary[]): Map<string, McpAppBinding> {
  const out = new Map<string, McpAppBinding>()
  for (const server of servers) {
    if (!server.enabled) continue
    for (const tool of server.tools) {
      if (!tool.uiResourceUri || !tool.toolName || !server.selected.includes(tool.name)) continue
      out.set(tool.toolName, {
        serverId: server.id,
        tool: tool.name,
        toolName: tool.toolName,
        description: tool.description,
        uiResourceUri: tool.uiResourceUri,
      })
    }
  }
  return out
}

let installedThemes: InstalledPluginTheme[] = []
let installedCommands: InstalledPluginCommand[] = []
let installedApps = new Map<string, McpAppBinding>()
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

function applyThemeStylesheet(items: readonly InstalledPluginTheme[]) {
  if (typeof document === 'undefined') return
  const css = buildPluginThemesCss(items)
  let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null
  if (!css) {
    style?.remove()
    return
  }
  if (!style) {
    style = document.createElement('style')
    style.id = STYLE_ID
    document.head.appendChild(style)
  }
  if (style.textContent !== css) style.textContent = css
}

export function syncInstalledExtensions(plugins: readonly PluginBundle[], servers?: readonly ServiceSummary[]) {
  installedThemes = extractPluginThemes(plugins)
  installedCommands = extractPluginCommands(plugins)
  if (servers) installedApps = extractMcpApps(servers)
  applyThemeStylesheet(installedThemes)
  const currentPalette = workbenchPreferences().palette
  if (isPluginPalette(currentPalette) && !installedThemes.some(item => item.key === currentPalette)) {
    updatePreferences({ palette: defaultTheme })
  }
  emit()
}

export function syncInstalledPlugins(plugins: readonly PluginBundle[]) {
  syncInstalledExtensions(plugins)
}

export async function refreshInstalledPlugins() {
  if (typeof window === 'undefined' || !window.ceteDesktop?.extensions) return
  try {
    const res = await window.ceteDesktop.extensions({ action: 'list' })
    if (!res.error) syncInstalledExtensions(res.plugins, res.servers)
  } catch { /* Desktop extensions bridge may be unavailable in standalone web tests. */ }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function usePluginThemes(): readonly InstalledPluginTheme[] {
  return useSyncExternalStore(subscribe, () => installedThemes, () => installedThemes)
}

export function usePluginCommands(): readonly InstalledPluginCommand[] {
  return useSyncExternalStore(subscribe, () => installedCommands, () => installedCommands)
}

export function useMcpAppTools(): ReadonlyMap<string, McpAppBinding> {
  return useSyncExternalStore(subscribe, () => installedApps, () => installedApps)
}
