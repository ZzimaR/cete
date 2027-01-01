import type { SharedColor } from './shared.ts'

/** Every neutral color a theme decides, as light and dark. The rest of the interface is derived from these. */
export type ThemeColor = 'canvas' | 'rail' | 'surface' | 'surface-2' | 'overlay' | 'accent' | 'on-accent' |
  'fg' | 'fg-2' | 'fg-3' | 'fg-4' | 'line' | 'line-strong' | 'border-input' | 'hover' | 'tip'

export type ColorPair = readonly [light: string, dark: string]

export interface Theme {
  name: { zh: string; en: string }
  /** Page and button color of the round sample in settings, a little stronger than on the page. */
  swatch: readonly [page: string, button: string]
  /** The neutrals, plus any color from shared.ts this theme wants to replace. */
  colors: Record<ThemeColor, ColorPair> & Partial<Record<SharedColor | 'brand-fill', ColorPair>>
}
