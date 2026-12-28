import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { foundationStyles } from '../src/client/styles/foundation.ts'
import { selectStyles } from '../src/client/styles/select.ts'
import { defaultTheme, isThemeName, themeNames, themes, themeVariables, type ThemeColor } from '../src/shared/themes/index.ts'

const root = join(import.meta.dirname, '..')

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
  const brand = /--cete-brand: light-dark\((#\w+), (#\w+)\)/.exec(foundationStyles)!.slice(1)
  for (const name of themeNames) for (const mode of [0, 1] as const) {
    const color = (key: ThemeColor) => themes[name].colors[key][mode]
    for (const background of ['canvas', 'rail', 'surface', 'surface-2', 'session-selected'] as const) {
      for (const [text, value] of [...(['fg', 'fg-2', 'fg-3', 'fg-4'] as const).map(key => [key, color(key)] as const), ['brand', brand[mode]!] as const]) {
        const ratio = contrast(value, color(background))
        assert.ok(ratio >= 4.5, `${name} ${mode ? 'dark' : 'light'} ${text} on ${background}: ${ratio.toFixed(2)}`)
      }
    }
    assert.ok(contrast(color('on-accent'), color('accent')) >= 7)
  }
})

test('the desktop page starts in the default theme before its script runs', () => {
  const page = readFileSync(join(root, 'apps/desktop/src/index.html'), 'utf8')
  for (const color of ['canvas', 'fg'] as const) assert.ok(page.includes(`light-dark(${themes[defaultTheme].colors[color].join(',')})`), color)
})

test('a theme is named only in its own file and the list', () => {
  const names = new RegExp(`['"=](?:${themeNames.join('|')})['"\\]]|${themeNames.flatMap(name => Object.values(themes[name].name)).join('|')}`)
  const sources = ['src', 'apps/desktop/src'].flatMap(folder => readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' })
    .filter(file => /\.(?:tsx?|html)$/.test(file)).map(file => folder + '/' + file.replaceAll('\\', '/')))
  assert.deepEqual(sources.filter(file => !file.startsWith('src/shared/themes/') && names.test(readFileSync(join(root, file), 'utf8'))), [])
})
