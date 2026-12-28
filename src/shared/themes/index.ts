import { mist } from './mist.ts'
import type { Theme } from './theme.ts'
import { warm } from './warm.ts'

export type { Theme, ThemeColor } from './theme.ts'

/** To add a theme, write its file and list it here. Settings, the page, diagrams and the desktop windows read this list. */
export const themes = { mist, warm } satisfies Record<string, Theme>
export type ThemeName = keyof typeof themes
export const themeNames = Object.keys(themes) as ThemeName[]
export const defaultTheme: ThemeName = 'mist'

export function isThemeName(value: unknown): value is ThemeName {
  return typeof value === 'string' && Object.hasOwn(themes, value)
}

export function themeVariables(name: ThemeName) {
  return Object.entries(themes[name].colors).map(([color, [light, dark]]) => `--cete-${color}: light-dark(${light}, ${dark});`).join(' ')
}
