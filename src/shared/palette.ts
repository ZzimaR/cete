export type Palette = 'mist' | 'warm'

/** Window backgrounds shown before the page paints, as light and dark. Keep equal to --cete-canvas. */
export const canvasColors: Record<Palette, readonly [light: string, dark: string]> = {
  mist: ['#fafcfd', '#171c22'],
  warm: ['#f9f8f5', '#1f1f1e'],
}
