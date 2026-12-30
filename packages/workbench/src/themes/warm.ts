import type { Theme } from './theme.ts'

export const warm: Theme = {
  name: { zh: '暖白', en: 'Warm white' },
  swatch: ['#ece4d3', '#3b362f'],
  colors: {
    canvas: ['#f9f8f5', '#1f1f1e'],
    rail: ['#f1f0ec', '#191918'],
    surface: ['#ffffff', '#282826'],
    'surface-2': ['#f3f2ee', '#30302e'],
    overlay: ['#ffffff', '#31312e'],
    accent: ['#1d1d1c', '#f5f4ef'],
    'on-accent': ['#ffffff', '#1b1b1a'],
    fg: ['#1d1d1c', '#f0efe9'],
    'fg-2': ['#3d3d3a', '#d4d3cd'],
    'fg-3': ['#575652', '#a8a7a2'],
    'fg-4': ['#63625e', '#9f9e98'],
    line: ['#1d1d1a17', '#f4f3ed1a'],
    'line-strong': ['#1d1d1a33', '#f4f3ed36'],
    'border-input': ['#7d7b74', '#7b7972'],
    hover: ['#1d1d1a0b', '#f4f3ed14'],
    tip: ['#20201f', '#353532'],
  },
}
