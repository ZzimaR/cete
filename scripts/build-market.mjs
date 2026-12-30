import { createHash } from 'node:crypto'
import { lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { bundle } from '../apps/desktop/src/extensions/packages.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const marketDir = join(root, 'market')
const indexPath = join(marketDir, 'index.json')
const checkOnly = process.argv.includes('--check')

const entries = readdirSync(marketDir, { withFileTypes: true })
  .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))
  .sort((a, b) => a.name.localeCompare(b.name))

const items = []
for (const entry of entries) {
  const manifestPath = join(marketDir, entry.name, 'manifest.json')
  const stat = lstatSync(manifestPath, { throwIfNoEntry: false })
  if (!stat?.isFile()) continue
  const raw = readFileSync(manifestPath)
  const parsed = JSON.parse(raw.toString('utf8').replace(/^\uFEFF/, ''))
  const plugin = bundle(parsed)
  if (plugin.id !== entry.name) {
    throw new Error(`Directory "${entry.name}" does not match manifest id "${plugin.id}"`)
  }
  const sha256 = createHash('sha256').update(raw).digest('hex')
  items.push({
    id: plugin.id,
    name: plugin.name,
    version: plugin.version,
    ...(plugin.description ? { description: plugin.description } : {}),
    ...(plugin.author ? { author: plugin.author } : {}),
    ...(plugin.platforms ? { platforms: plugin.platforms } : {}),
    ...(plugin.icon ? { icon: plugin.icon } : {}),
    sha256,
  })
}

const nextText = JSON.stringify(items, null, 2) + '\n'
if (checkOnly) {
  const current = readFileSync(indexPath, 'utf8').replace(/\r\n/g, '\n')
  if (current !== nextText) {
    console.error('market/index.json is out of date. Run: node --experimental-strip-types scripts/build-market.mjs')
    process.exit(1)
  }
  console.log(`market/index.json verified (${items.length} plugins).`)
} else {
  writeFileSync(indexPath, nextText, 'utf8')
  console.log(`Wrote market/index.json (${items.length} plugins).`)
}
