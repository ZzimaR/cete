import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const { files, homepage } = JSON.parse(readFileSync(resolve(here, 'package.json'), 'utf8'))
const repository = homepage.split('#')[0]

// The repository and the market share these canonical assets.
for (const file of files) {
  const readme = file.startsWith('README.')
  if (!readme && !file.startsWith('docs/screenshots/') && !['icon.svg', 'CHANGELOG.md', 'LICENSE'].includes(file)) continue
  const source = resolve(here, '../..', file)
  const destination = resolve(here, file)
  mkdirSync(dirname(destination), { recursive: true })
  if (readme) {
    // The plugin archive omits the full guides, Desktop sources and demo images.
    const markdown = readFileSync(source, 'utf8').replace(
      /(\]\(|(?:src|srcset|href)=")(docs\/screenshots\/|docs\/|apps\/|CONTRIBUTING\.)/g,
      (_, open, prefix) => `${open}${repository}/${prefix === 'docs/screenshots/' ? 'raw' : 'blob'}/main/${prefix}`,
    )
    writeFileSync(destination, markdown)
  } else {
    copyFileSync(source, destination)
  }
}
