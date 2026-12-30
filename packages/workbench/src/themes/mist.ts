import type { Theme } from './theme.ts'

export const mist: Theme = {
  name: { zh: '海雾', en: 'Sea mist' },
  swatch: ['#d3e2ef', '#1d4168'],
  colors: {
    canvas: ['#fafcfd', '#171c22'],
    rail: ['#edf2f6', '#11161b'],
    surface: ['#ffffff', '#20272f'],
    'surface-2': ['#f0f4f8', '#28313b'],
    overlay: ['#ffffff', '#29323d'],
    accent: ['#17324f', '#e6eef6'],
    'on-accent': ['#ffffff', '#12181f'],
    fg: ['#16212c', '#e8edf2'],
    'fg-2': ['#354453', '#ccd5de'],
    'fg-3': ['#4d5c6b', '#a1aebb'],
    'fg-4': ['#576573', '#91a0ad'],
    line: ['#17324f1a', '#dcebfa1a'],
    'line-strong': ['#17324f38', '#dcebfa36'],
    'border-input': ['#768798', '#708397'],
    hover: ['#17324f0c', '#dcebfa14'],
    tip: ['#17222d', '#303b47'],
  },
}
