// Collects the license of everything that ends up in the app, so a new dependency cannot ship without its notice.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

// Parts that no installed package lists: a copied program, icons, and code inside a dependency's own bundle.
const others = [
  { name: 'Langium', source: 'https://github.com/eclipse-langium/langium', file: 'langium.txt' },
  { name: 'Lucide', source: 'https://github.com/lucide-icons/lucide', file: 'lucide.txt' },
  { name: 'vscode-languageserver', source: 'https://github.com/microsoft/vscode-languageserver-node', file: 'vscode-languageserver.txt' },
  { name: 'vscode-uri', source: 'https://github.com/microsoft/vscode-uri', file: 'vscode-uri.txt' },
]
const rule = '\n\n' + '-'.repeat(32) + '\n\n'

const read = path => readFileSync(path, 'utf8').replaceAll('\r\n', '\n').trim()

/** The folder of the package a bundled file belongs to. Workspace packages and Cete's own files have none. */
function packageOf(file) {
  if (!file.includes('node_modules/')) return
  for (let folder = dirname(resolve(file)); folder !== dirname(folder); folder = dirname(folder)) {
    const manifest = join(folder, 'package.json')
    // Some packages keep a nameless manifest beside each module format.
    if (existsSync(manifest) && JSON.parse(readFileSync(manifest, 'utf8')).name) return folder
  }
}

function notice(folder) {
  const { name, version, repository } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'))
  const texts = [folder, join(folder, 'dist/licenses')].filter(existsSync).flatMap(from => readdirSync(from, { withFileTypes: true })
    .filter(file => file.isFile() && /^(licen[cs]e|copying|notice|third.?party)/i.test(file.name))
    .map(file => join(from, file.name)).sort()).map(read)
  const address = typeof repository === 'string' ? repository : repository?.url
  const source = address?.replace(/^git\+|\.git$/g, '').replace(/^git:/, 'https:').replace(/^(?:github:)?(?=[\w-]+\/[\w.-]+$)/, 'https://github.com/')
  return { name, version, source, text: texts.join('\n\n') }
}

/** `metafiles` come from esbuild, `ripgrep` is the folder of the bundled program, `copied` are packages shipped as they are. */
export function collectLicenses(metafiles, ripgrep, copied = []) {
  const folders = new Set(metafiles.flatMap(meta => Object.keys(meta.inputs)).map(packageOf).filter(Boolean))
  const found = new Map([...folders, ...copied].map(notice).map(item => [item.name + '@' + item.version, item]))
  // The file icons carry their notice in a comment.
  const icons = read(join(import.meta.dirname, '../../packages/workbench/src/components/ui/fileIcons.data.ts'))
  const items = [...found.values(),
    ...others.map(({ file, ...item }) => ({ ...item, text: read(join(import.meta.dirname, 'licenses', file)) })),
    { name: 'material-icon-theme', source: 'https://github.com/material-extensions/vscode-material-icon-theme',
      text: icons.slice(icons.indexOf('The MIT License'), icons.indexOf('*/')).replace(/^ \* ?/gm, '').trim() },
    { name: 'ripgrep', source: 'https://github.com/BurntSushi/ripgrep', text: read(join(ripgrep, 'LICENSE')) },
  ].sort((a, b) => a.name.localeCompare(b.name))
  const missing = items.filter(item => !item.text)
  if (missing.length) throw Error('No license text for ' + missing.map(item => item.name).join(', '))
  const projectLicense = read(join(import.meta.dirname, '../../LICENSE'))
  const projectNotice = read(join(import.meta.dirname, '../../NOTICE'))
  return [`${projectNotice}\n\n${projectLicense}`,
  'Electron and Chromium list their licenses in LICENSE and LICENSES.chromium.html, next to the application.',
  ...items.map(item => [[item.name, item.version].filter(Boolean).join(' '), item.source, '', item.text].filter(line => line !== undefined).join('\n')),
  ].join(rule) + '\n'
}
