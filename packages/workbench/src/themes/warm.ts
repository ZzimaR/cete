import type { Theme } from './theme.ts'

export const warm: Theme = {
  name: { zh: '暖白', en: 'Warm white' },
  swatch: ['#ece4d3', '#3b362f'],
  colors: {
    canvas: ['#f9f8f5', '#1f1f1e'],
    rail: ['#f1f0ec', '#191918'],
    surface: ['#ffffff', '#282826'],
    'surface-2': ['#f3f2ee', '#30302e'],
    'session-selected': ['#ffffff', '#343431'],
    accent: ['#1d1d1c', '#f5f4ef'],
    'on-accent': ['#ffffff', '#1b1b1a'],
    fg: ['#1d1d1c', '#f0efe9'],
    'fg-2': ['#3d3d3a', '#d4d3cd'],
    'fg-3': ['#575652', '#a8a7a2'],
    'fg-4': ['#6c6b67', '#9f9e98'],
    line: ['#1d1d1a14', '#f4f3ed18'],
    'line-strong': ['#1d1d1a29', '#f4f3ed30'],
    hover: ['#1d1d1a0a', '#f4f3ed12'],
    tip: ['#20201f', '#353532'],
  },
}
