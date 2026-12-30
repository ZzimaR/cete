import { themeColors, resolveBuiltInTheme, type SharedColor, type ThemeColor, type ThemeName } from '@cete/workbench/themes'
import type { TrayAppearance } from '../transport.ts'

/** The panels are their own pages, so they take the few colors they need from the workbench theme. */
export function paint(theme: ThemeName) {
  const colors = themeColors(resolveBuiltInTheme(theme))
  for (const name of ['fg', 'fg-3', 'fg-4', 'canvas', 'surface', 'overlay', 'accent', 'brand', 'hover', 'line', 'line-strong', 'border-input', 'on-accent', 'wave-deep', 'amber', 'err'] satisfies (ThemeColor | SharedColor)[]) {
    document.documentElement.style.setProperty('--' + name, `light-dark(${colors[name].join(', ')})`)
  }
}

export function dress({ language, theme, palette }: TrayAppearance) {
  document.documentElement.lang = language
  document.documentElement.style.colorScheme = theme === 'system' ? 'light dark' : theme
  paint(palette)
}
