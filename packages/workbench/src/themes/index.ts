import { mist } from './mist.ts'
import { sharedColors, type SharedColor } from './shared.ts'
import type { ColorPair, Theme, ThemeColor } from './theme.ts'
import { warm } from './warm.ts'

export { diagramColors, type SharedColor } from './shared.ts'
export type { Theme, ThemeColor } from './theme.ts'

/** To add a theme, write its file and list it here. Settings, the page, diagrams and the desktop windows read this list. */
export const themes = { mist, warm } satisfies Record<string, Theme>
export type ThemeName = keyof typeof themes
export type PaletteId = ThemeName | `plugin:${string}`
export const themeNames = Object.keys(themes) as ThemeName[]
export const defaultTheme: ThemeName = 'mist'

export function isThemeName(value: unknown): value is ThemeName {
  return typeof value === 'string' && Object.hasOwn(themes, value)
}

export function isPluginPalette(value: unknown): value is `plugin:${string}` {
  return typeof value === 'string' && /^plugin:[a-z][a-z0-9_]{0,19}:[a-z][a-z0-9_]{0,19}$/.test(value)
}

export function isPaletteId(value: unknown): value is PaletteId {
  return isThemeName(value) || isPluginPalette(value)
}

export function resolveBuiltInTheme(value: unknown): ThemeName {
  return isThemeName(value) ? value : defaultTheme
}

export function themeColors(name: ThemeName): Record<ThemeColor | SharedColor, ColorPair> {
  return { ...sharedColors, ...themes[name].colors }
}

export function themeVariables(name: ThemeName) {
  return Object.entries(themeColors(name)).map(([color, [light, dark]]) => `--cete-${color}: light-dark(${light}, ${dark});`).join(' ')
}
