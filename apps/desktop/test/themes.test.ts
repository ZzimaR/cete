import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { defaultTheme, themeNames, themes } from '@cete/workbench/themes'

const root = join(import.meta.dirname, '../../..')

test('the desktop page starts in the default theme before its script runs', () => {
  const page = readFileSync(join(root, 'apps/desktop/src/renderer/index.html'), 'utf8')
  for (const color of ['canvas', 'fg'] as const) assert.ok(page.includes(`light-dark(${themes[defaultTheme].colors[color].join(',')})`), color)
})

test('a theme is named only in its own file and the list', () => {
  const names = new RegExp(`['"=](?:${themeNames.join('|')})['"\\]]|${themeNames.flatMap(name => Object.values(themes[name].name)).join('|')}`)
  const folders = ['apps/desktop/src', 'packages/contracts/src', 'packages/core/src', 'packages/workbench/src']
  if (existsSync(join(root, 'packages/dsh-plugin/src'))) folders.push('packages/dsh-plugin/src')
  const sources = folders.flatMap(folder => readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' })
    .filter(file => /\.(?:tsx?|html)$/.test(file)).map(file => folder + '/' + file.replaceAll('\\', '/')))
  assert.deepEqual(sources.filter(file => !file.startsWith('packages/workbench/src/themes/') && names.test(readFileSync(join(root, file), 'utf8'))), [])
})
