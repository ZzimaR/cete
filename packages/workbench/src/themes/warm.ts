import type { Theme } from './theme.ts'

export const warm: Theme = {
  name: { zh: '暖白', en: 'Warm white' },
  swatch: ['#f8efe1', '#d86437'],
  colors: {
    canvas: ['#fcfaf6', '#201f1e'],
    rail: ['#f4f1eb', '#1a1918'],
    surface: ['#fffefa', '#292725'],
    'surface-2': ['#f5f2ec', '#302e2b'],
    overlay: ['#fffefa', '#32302e'],
    accent: ['#292825', '#f6f2eb'],
    brand: ['#af4021', '#ffb28b'],
    'brand-fill': ['#d86437', '#f5a276'],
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
