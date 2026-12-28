import type { Theme } from './theme.ts'

export const mist: Theme = {
  name: { zh: '海雾', en: 'Sea mist' },
  swatch: ['#d3e2ef', '#1d4168'],
  colors: {
    canvas: ['#fafcfd', '#171c22'],
    rail: ['#edf2f6', '#11161b'],
    surface: ['#ffffff', '#20272f'],
    'surface-2': ['#f0f4f8', '#28313b'],
    'session-selected': ['#ffffff', '#2c3641'],
    accent: ['#17324f', '#e6eef6'],
    'on-accent': ['#ffffff', '#12181f'],
    fg: ['#16212c', '#e8edf2'],
    'fg-2': ['#354453', '#ccd5de'],
    'fg-3': ['#4d5c6b', '#a1aebb'],
    'fg-4': ['#5e6c7a', '#91a0ad'],
    line: ['#17324f17', '#dcebfa18'],
    'line-strong': ['#17324f2e', '#dcebfa30'],
    hover: ['#17324f0b', '#dcebfa12'],
    tip: ['#17222d', '#303b47'],
  },
}
