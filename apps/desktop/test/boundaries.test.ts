import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { dirname, join, relative, resolve } from 'node:path'
import test from 'node:test'
import ts from 'typescript'

const root = resolve(import.meta.dirname, '../../..')
const local = (path: string) => relative(root, path).replaceAll('\\', '/')
const folders = ['apps/desktop/src', 'apps/desktop/test', 'packages/core/src', 'packages/contracts/src', 'packages/workbench/src']
// This same suite runs in a standalone tree with no DSH package.
if (existsSync(join(root, 'packages/dsh-plugin/src'))) folders.push('packages/dsh-plugin/src')
const shared = ['contracts', 'workbench', 'core']
const exported = new Set<string>()
for (const name of shared) {
  const dir = join(root, 'packages', name)
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  for (const [subpath, path] of Object.entries<string>(manifest.exports)) {
    assert.ok(!subpath.includes('*') && !path.includes('*'), `${name} needs explicit entry points`)
    assert.ok(existsSync(join(dir, path)), `${name} exports missing ${path}`)
    exported.add(manifest.name + subpath.slice(1))
  }
}

const plugin = /^(?:@deepseek-ai\/|dsh-cete(?:\/|$)|packages\/dsh-plugin(?:\/|$)|lib\/)/

function violatesBoundary(file: string, spec: string, target: string) {
  const owner = file.split('/').slice(0, 2).join('/')
  if (spec.startsWith('@cete/') && (!exported.has(spec) || target === owner || target.startsWith(owner + '/'))) return true
  // Adapters use package entry points even if a bundler resolves source aliases.
  if (spec.startsWith('.') && target.startsWith('packages/') && !target.startsWith(owner + '/')) return true
  if (owner === 'packages/dsh-plugin') return target.startsWith('apps/') || target === 'electron'
  if (plugin.test(target)) return true
  if (owner === 'apps/desktop') {
    const surface = /^apps\/desktop\/src\/(renderer|preload)\//.exec(file)?.[1]
    if (!surface) return false
    if (target.startsWith('packages/core/') || isBuiltin(spec)) return true
    if (surface === 'renderer' && /^electron(?:\/|$)/.test(spec)) return true
    return target.startsWith('apps/desktop/src/') && target !== 'apps/desktop/src/transport.ts' &&
      !target.startsWith(`apps/desktop/src/${surface}/`)
  }
  if (/^(?:apps\/|electron$)/.test(target)) return true
  if (owner === 'packages/core') return /^packages\/workbench(?:\/|$)/.test(target)
  if (isBuiltin(spec) || /^packages\/core(?:\/|$)/.test(target)) return true
  if (owner === 'packages/contracts') return /^(?:react(?:-dom)?|packages\/workbench)(?:\/|$)/.test(target)

  const layer = file.split('/')[3] ?? ''
  const dependency = target.startsWith('packages/workbench/src/') ? target.split('/')[3] : undefined
  if (dependency === 'index.ts') return true
  if (dependency === 'app' && layer !== 'app' && layer !== 'index.ts') return true
  if (['components', 'preferences', 'styles', 'themes', 'api', 'i18n'].includes(layer)) {
    return dependency === 'features'
  }
  return false
}

test('hosts use exported package entry points and shared code stays independent of both hosts', () => {
  const violations: string[] = []
  for (const dir of folders) {
    for (const path of readdirSync(resolve(root, dir), { recursive: true, encoding: 'utf8' })) {
      const fullPath = join(root, dir, path)
      const file = local(fullPath)
      if (!/\.(?:tsx?|[cm]?js)$/.test(path)) continue
      const source = readFileSync(fullPath, 'utf8')
      // Includes type-only imports, re-exports, dynamic import() and require().
      for (const { fileName: spec } of ts.preProcessFile(source, true, true).importedFiles) {
        const target = spec.startsWith('.') ? local(resolve(dirname(fullPath), spec))
          : spec.replace(/^@cete\/(contracts|core|workbench|dsh-plugin)(?=\/|$)/, 'packages/$1')
        if (violatesBoundary(file, spec, target)) {
          violations.push(file + ' -> ' + target)
        }
      }
    }
  }
  assert.deepEqual(violations, [])
})

