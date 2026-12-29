// Create a standalone source tree. It has no plugin entry, SDK packages or prebuilt artifacts.
import { cpSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
if (!process.argv[2]) throw Error('Provide a new directory outside the Cete checkout.')
const target = resolve(process.argv[2])
const output = resolve(realpathSync(dirname(target)), basename(target))
const within = relative(realpathSync(root), output)
if (!isAbsolute(within) && within !== '..' && !within.startsWith('..' + sep)) throw Error('Use a location outside the checkout.')
mkdirSync(output)
for (const name of ['packages/core', 'packages/contracts', 'packages/workbench', 'apps/desktop',
  'market', 'docs/guide.md', 'docs/guide.en.md', 'test/fixtures/cleanup.ts', 'test/fixtures/delivery-runtime.mjs',
  'LICENSE', 'icon.svg', 'tsconfig.base.json', 'pnpm-workspace.yaml', 'pnpm-lock.yaml']) {
  cpSync(resolve(root, name), resolve(output, name), {
    recursive: true,
    filter: path => !['node_modules', 'dist', 'lib', 'out'].includes(basename(path)),
  })
}
const manifest = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
const desktop = JSON.parse(readFileSync(resolve(root, 'apps/desktop/package.json'), 'utf8'))
const devDependencies = Object.fromEntries(Object.entries(manifest.devDependencies)
  .filter(([name]) => !name.startsWith('@deepseek-ai/') && name !== 'tsdown'))
const scripts = Object.fromEntries(Object.entries(manifest.scripts)
  .filter(([name]) => name.startsWith('desktop:') && name !== 'desktop:workspace'))
writeFileSync(resolve(output, 'package.json'), JSON.stringify({
  name: 'cete-standalone', private: true, version: desktop.version, type: 'module', packageManager: manifest.packageManager,
  engines: { node: manifest.engines.node }, scripts, devDependencies,
}, null, 2) + '\n')
console.log('Desktop workspace:', output)
console.log('Run pnpm install --no-frozen-lockfile in this directory to prune the plugin lock entries.')

