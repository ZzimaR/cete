/**
 * Colors with a meaning, as light and dark. Every theme starts from these and may replace any of them
 * under `colors` in its own file.
 */
export const sharedColors = {
  /** Links, badges and the Cete mark. */
  brand: ['#2955df', '#709bff'],
  ok: ['#117143', '#52d191'],
  err: ['#be2036', '#ff8f9f'],
  /** Waiting for the user, or worth a second look. */
  amber: ['#a04a05', '#f5bd5c'],
  done: ['#4f46e5', '#a5b4fc'],
  sky: ['#2058d9', '#60a5fa'],
  peach: ['#a84b0e', '#f4a261'],
  /** The light on the pier. */
  lamp: ['#eda63a', '#f5bd5c'],
  /** The water in the reasoning effort slider and the swimmers beside a running step. */
  'wave-pale': ['#9ec4ed', '#42639b'],
  wave: ['#477fc7', '#699eec'],
  'wave-deep': ['#285aa4', '#93bbff'],
  /** Models in the usage chart. Neighbors stay apart for every kind of color vision, so keep the order. */
  'series-1': ['#477fc7', '#699eec'],
  'series-2': ['#d46b27', '#e08544'],
  'series-3': ['#12a08c', '#12a48f'],
  'series-4': ['#7c62d6', '#9a86ea'],
  'series-5': ['#dd6f9c', '#d9608f'],
  /** Code syntax tokens tuned for WCAG AA contrast in both light and dark modes. */
  'code-keyword': ['#7c3aed', '#c4a7ff'],
  'code-name': ['#1d5fd6', '#8ab8ff'],
  'code-string': ['#b83b18', '#ff9d7e'],
  'code-number': ['#923968', '#efabc9'],
  'code-title': ['#9a5b00', '#f5c26b'],
} as const satisfies Record<string, readonly [light: string, dark: string]>
export type SharedColor = keyof typeof sharedColors

/** Diagrams are drawn as images, so they take plain colors. Paper, lines and text follow the theme. */
export const diagramColors = {
  light: {
    box: '#eef2fd', boxLine: '#9db3f0', note: '#fdf6e3', noteLine: '#e0cf9c',
    /** Slices, branches and timelines need colors that can be told apart. */
    series: ['#b3c4f5', '#f5caa6', '#b2dcbc', '#e6bcd9', '#eed993', '#aed5e2'],
  },
  dark: {
    box: '#2f3a57', boxLine: '#5f7bc4', note: '#453f2c', noteLine: '#7a6d42',
    series: ['#4a62a8', '#96633f', '#47795a', '#85547a', '#80713c', '#437488'],
  },
}
