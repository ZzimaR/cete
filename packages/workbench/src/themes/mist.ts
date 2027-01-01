import type { Theme } from './theme.ts'

export const mist: Theme = {
  name: { zh: '海雾', en: 'Sea mist' },
  swatch: ['#e6ebec', '#263135'],
  colors: {
    canvas: ['#ffffff', '#191b1d'],
    rail: ['#f6f7f7', '#131516'],
    surface: ['#ffffff', '#222527'],
    'surface-2': ['#f2f4f4', '#2a2e30'],
    overlay: ['#ffffff', '#25292b'],
    accent: ['#21282b', '#e9edee'],
    'on-accent': ['#ffffff', '#191b1d'],
    brand: ['#126577', '#82cbd6'],
    fg: ['#202427', '#e8ebec'],
    'fg-2': ['#464d51', '#c7cdcf'],
    'fg-3': ['#5e676b', '#a6afb2'],
    'fg-4': ['#667075', '#98a3a7'],
    line: ['#16202517', '#ecf5f818'],
    'line-strong': ['#1620252e', '#ecf5f833'],
    'border-input': ['#838e93', '#778286'],
    hover: ['#1923260c', '#ecf5f810'],
    tip: ['#23292c', '#32383b'],
  },
}
