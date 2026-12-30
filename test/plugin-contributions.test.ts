import assert from 'node:assert/strict'
import test from 'node:test'
import type { PluginBundle } from '@cete/contracts/desktop.ts'
import {
  buildPluginThemesCss, extractPluginCommands, extractPluginThemes, pluginThemeKey,
} from '../packages/workbench/src/features/plugins/pluginContributions.ts'
import { isPaletteId, resolveBuiltInTheme } from '../packages/workbench/src/themes/index.ts'

test('plugin themes compile to scoped CSS variables and strip unsafe tokens/colors', () => {
  const manifest: PluginBundle = {
    schemaVersion: 1,
    id: 'atelier_theme',
    name: 'Atelier Forest',
    version: '1.0.0',
    services: [],
    skills: [],
    agents: [],
    themes: [
      {
        id: 'forest',
        name: 'Forest',
        colors: {
          canvas: ['#f9fcfb', '#131b18'],
          rail: ['#edf4f1', '#0e1512'],
          accent: ['#164a38', '#cdeee0'],
          line: ['#164a381a', '#cdeee01a'],
        },
      },
    ],
    commands: [
      { name: 'brief', description: 'Short summary', prompt: 'Summarize concisely.' },
    ],
  }

  const themes = extractPluginThemes([manifest])
  assert.equal(themes.length, 1)
  assert.equal(themes[0]?.key, pluginThemeKey('atelier_theme', 'forest'))
  assert.equal(isPaletteId(themes[0]?.key), true)
  assert.equal(resolveBuiltInTheme(themes[0]?.key), 'mist')

  const css = buildPluginThemesCss(themes)
  assert.match(css, /\[data-cete-palette="plugin:atelier_theme:forest"\]/)
  assert.match(css, /--cete-canvas: light-dark\(#f9fcfb, #131b18\);/)
  assert.match(css, /--cete-line: light-dark\(#164a381a, #cdeee01a\);/)
  assert.match(css, /\[data-swatch="plugin:atelier_theme:forest"\] \{ --swatch-page: #edf4f1; --swatch-button: #164a38; \}/)

  // Defense-in-depth: unknown token or non-hex color injection is ignored
  const unsafeCss = buildPluginThemesCss([
    {
      key: 'plugin:evil:inject',
      pluginId: 'evil',
      pluginName: 'Evil',
      theme: {
        id: 'inject',
        name: 'Inject',
        colors: {
          canvas: ['#fff; } body { display:none', '#000'],
          'not-a-real-token': ['#ffffff', '#000000'],
        },
      },
    },
  ])
  assert.equal(unsafeCss, '')

  const commands = extractPluginCommands([manifest])
  assert.equal(commands.length, 1)
  assert.equal(commands[0]?.command.name, 'brief')
  assert.equal(commands[0]?.command.prompt, 'Summarize concisely.')
})
