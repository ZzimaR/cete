import assert from 'node:assert/strict'
import test from 'node:test'
import { foundationStyles } from '../src/client/styles/foundation.ts'
import { canvasColors } from '../src/shared/palette.ts'

function tokens(block: string) {
  return new Map([...block.matchAll(/--cete-([\w-]+): light-dark\((#\w+), (#\w+)\)/g)].map(([, name, light, dark]) => [name!, [light!, dark!] as const]))
}
const start = foundationStyles.indexOf('[data-cete-palette=warm]')
const mist = tokens(foundationStyles.slice(0, start))
const overrides = tokens(foundationStyles.slice(start, foundationStyles.indexOf('}', start)))
const palettes = { mist, warm: new Map([...mist, ...overrides]) }

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
  return .2126 * r! + .7152 * g! + .0722 * b!
}
function contrast(a: string, b: string) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (high! + .05) / (low! + .05)
}

test('the warm palette replaces every neutral color and nothing else', () => {
  assert.deepEqual([...overrides.keys()].sort(), ['accent', 'canvas', 'fg', 'fg-2', 'fg-3', 'fg-4', 'hover', 'line', 'line-strong',
    'on-accent', 'rail', 'session-selected', 'surface', 'surface-2', 'tip'])
  for (const name of overrides.keys()) assert.ok(mist.has(name), name)
})

test('text stays readable on every background in both palettes', () => {
  for (const [name, palette] of Object.entries(palettes)) for (const mode of [0, 1]) {
    for (const text of ['fg', 'fg-2', 'fg-3', 'fg-4', 'brand']) for (const background of ['canvas', 'rail', 'surface', 'surface-2', 'session-selected']) {
      const value = contrast(palette.get(text)![mode]!, palette.get(background)![mode]!)
      assert.ok(value >= 4.5, `${name} ${mode ? 'dark' : 'light'} ${text} on ${background}: ${value.toFixed(2)}`)
    }
    assert.ok(contrast(palette.get('on-accent')![mode]!, palette.get('accent')![mode]!) >= 7)
  }
})

test('desktop window backgrounds match the page', () => {
  for (const [name, palette] of Object.entries(palettes)) assert.deepEqual([...palette.get('canvas')!], [...canvasColors[name as keyof typeof canvasColors]])
})
