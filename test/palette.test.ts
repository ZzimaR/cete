import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { foundationStyles } from '../packages/workbench/src/styles/foundation.ts'
import { selectStyles } from '../packages/workbench/src/styles/select.ts'
import { defaultTheme, isThemeName, themeNames, themeColors, themes, themeVariables, type SharedColor, type ThemeColor } from '../packages/workbench/src/themes/index.ts'

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
  return .2126 * r! + .7152 * g! + .0722 * b!
}
function contrast(a: string, b: string) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (high! + .05) / (low! + .05)
}

test('every theme reaches the page and the settings list', () => {
  assert.ok(foundationStyles.includes(themeVariables(defaultTheme)))
  for (const name of themeNames) {
    if (name !== defaultTheme) assert.ok(foundationStyles.includes(`[data-cete-palette=${name}] { ${themeVariables(name)} }`), name)
    assert.ok(selectStyles.includes(`[data-swatch=${name}]`), name)
  }
  assert.ok(isThemeName('warm'))
  for (const other of ['toString', 'blue', undefined, 1]) assert.equal(isThemeName(other), false)
})

test('text stays readable on every background in every theme', () => {
  for (const name of themeNames) for (const mode of [0, 1] as const) {
    const color = (key: ThemeColor | SharedColor) => themeColors(name)[key][mode]
    const fill = themes[name].colors['brand-fill']?.[mode] ?? color('brand')
    for (const background of ['canvas', 'rail', 'surface', 'surface-2', 'overlay'] as const) {
      assert.ok(contrast(fill, color(background)) >= 3, `${name} ${mode} control on ${background}`)
      for (const text of ['fg', 'fg-2', 'fg-3', 'fg-4', 'brand', 'ok', 'err', 'amber', 'done', 'sky', 'peach'] as const) {
        const ratio = contrast(color(text), color(background))
        assert.ok(ratio >= 4.5, `${name} ${mode ? 'dark' : 'light'} ${text} on ${background}: ${ratio.toFixed(2)}`)
      }
    }
    for (const background of ['canvas', 'surface'] as const) {
      const ratio = contrast(color('border-input'), color(background))
      assert.ok(ratio >= 3, `${name} ${mode ? 'dark' : 'light'} border-input on ${background}: ${ratio.toFixed(2)}`)
    }
    assert.ok(contrast(color('on-accent'), color('accent')) >= 7)
    for (const token of ['code-keyword', 'code-name', 'code-string', 'code-number', 'code-title'] as const) {
      for (const paper of ['rail', 'surface', 'canvas', 'surface-2'] as const) {
        const ratio = contrast(color(token), color(paper))
        assert.ok(ratio >= 4.5, `${name} ${mode ? 'dark' : 'light'} ${token} on ${paper}: ${ratio.toFixed(2)}`)
      }
    }
  }
})

test('a chosen row keeps its text readable and stands out more than the pointer', () => {
  const [light, dark] = [...foundationStyles.match(/--cete-selected: ([^;]+);/)![1]!.matchAll(/var\(--cete-fg\) (\d+)%/g)].map(([, share]) => Number(share) / 100)
  const rail = [...foundationStyles.match(/--cete-selected-rail: ([^;]+);/)![1]!.matchAll(/var\(--cete-fg\) (\d+)%/g)].map(([, share]) => Number(share) / 100)
  assert.equal(rail.length, 2)
  const channels = (hex: string) => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16))
  const over = (top: string, share: number, below: string) => '#' + channels(top)
    .map((value, i) => Math.round(value * share + channels(below)[i]! * (1 - share)).toString(16).padStart(2, '0')).join('')
  for (const name of themeNames) for (const mode of [0, 1] as const) {
    const color = (key: ThemeColor | SharedColor) => themeColors(name)[key][mode]
    const hovered = (below: string) => over(color('hover').slice(0, 7), parseInt(color('hover').slice(7), 16) / 255, below)
    const plates = [
      ...(['canvas', 'surface'] as const).map(key => [color(key), over(color('fg'), mode ? dark! : light!, color(key))]),
      [color('rail'), over(color('fg'), rail[mode]!, color('rail'))],
    ] as [string, string][]
    for (const [below, plate] of plates) {
      assert.ok(contrast(plate, below) > contrast(hovered(below), below), `${name} ${mode ? 'dark' : 'light'} plate on ${below}`)
      for (const text of ['fg', 'fg-2', 'fg-3'] as const) {
        const ratio = contrast(color(text), plate)
        assert.ok(ratio >= 4.5, `${name} ${mode ? 'dark' : 'light'} ${text} on ${plate}: ${ratio.toFixed(2)}`)
      }
    }
  }
})

test('colors with a hue live in the themes, not in the style sheets', () => {
  // Avatars are pictures with their own colors. They sit in foundation.ts.
  const directory = join(import.meta.dirname, '../packages/workbench/src/styles')
  const off: string[] = []
  for (const file of readdirSync(directory).filter(file => file !== 'foundation.ts')) {
    for (const [color, hex] of readFileSync(join(directory, file), 'utf8').matchAll(/#([0-9a-f]{3,8})\b/gi)) {
      const translucent = hex!.length === 4 || hex!.length === 8
      if (!translucent && !/^(?:fff|000)$/i.test(hex!)) off.push(`${file} ${color}`)
    }
  }
  assert.deepEqual(off, [])
})
