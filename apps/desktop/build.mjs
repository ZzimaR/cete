import { buildPlans } from './official/scripts/build.mjs'
import { build } from 'esbuild'
import { Resvg } from '@resvg/resvg-js'
import { chmod, copyFile, cp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { rgPath } from '@vscode/ripgrep'
import { collectLicenses } from './licenses.mjs'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const require = createRequire(import.meta.url)
const manifest = require('./package.json')
const prod = { 'process.env.NODE_ENV': '"production"' }

const render = (svg, size) => new Resvg(svg, { fitTo: { mode: 'width', value: size }, font: { loadSystemFonts: false } }).render().asPng()

/** One Windows icon file with a picture for every size, so each place it appears stays sharp. */
function windowsIcon(svg) {
  const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
  const directory = Buffer.alloc(6 + 16 * sizes.length)
  directory.writeUInt16LE(1, 2)
  directory.writeUInt16LE(sizes.length, 4)
  let offset = directory.length
  const frames = sizes.map((size, index) => {
    const png = render(svg, size)
    const entry = 6 + 16 * index
    // ICO stores a dimension of 256 as zero.
    directory[entry] = directory[entry + 1] = size % 256
    directory.writeUInt16LE(1, entry + 4)
    directory.writeUInt16LE(32, entry + 6)
    directory.writeUInt32LE(png.length, entry + 8)
    directory.writeUInt32LE(offset, entry + 12)
    offset += png.length
    return png
  })
  return Buffer.concat([directory, ...frames])
}

/** The macOS application icon. Each entry names its size, then holds a PNG. */
function macIcon(svg) {
  const entries = [['ic11', 32], ['ic12', 64], ['ic07', 128], ['ic08', 256], ['ic09', 512], ['ic10', 1024]].map(([type, size]) => {
    const png = render(svg, size)
    const head = Buffer.alloc(8)
    head.write(type, 'latin1')
    head.writeUInt32BE(png.length + 8, 4)
    return Buffer.concat([head, png])
  })
  const body = Buffer.concat(entries)
  const head = Buffer.alloc(8)
  head.write('icns', 'latin1')
  head.writeUInt32BE(body.length + 8, 4)
  return Buffer.concat([head, body])
}

async function buildIcons() {
  // Render the transparent source directly. The market screenshot has a white matte.
  const svg = await readFile('../../icon.svg', 'utf8')
  const waiting = svg.replace('</svg>', '<circle cx="37" cy="11" r="9.5" fill="#e5484d" stroke="#fff" stroke-width="3"/></svg>')
  // The wave from the tray panel. macOS only reads its shape and picks the color itself.
  const wave = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -2 27 26" fill="none" stroke="#000" stroke-width="2.6"
    stroke-linecap="round"><path d="M2 8 Q7 3 12 8 T23 8 M2 14 Q7 9 12 14 T23 14"/></svg>`
  await Promise.all([
    writeFile('dist/icon.png', render(svg, 256)),
    writeFile('dist/icon.ico', windowsIcon(svg)),
    writeFile('dist/icon.icns', macIcon(svg)),
    writeFile('dist/icon-waiting.png', render(waiting, 256)),
    writeFile('dist/icon-waiting.ico', windowsIcon(waiting)),
    writeFile('dist/trayTemplate.png', render(wave, 18)),
    writeFile('dist/trayTemplate@2x.png', render(wave, 36)),
  ])
}

const terminalFolder = dirname(require.resolve('node-pty/package.json'))
/** Only what this computer needs. The package brings every platform and large debugging files. */
async function copyTerminal() {
  const to = 'dist/node_modules/node-pty'
  await rm(to, { recursive: true, force: true })
  const wanted = path => {
    const file = relative(terminalFolder, path).replaceAll('\\', '/')
    // Windows brings its own console host, so the bundled one and the library for older versions stay out.
    if (/\.(?:test\.js|map|pdb)$|winpty|^prebuilds\/win32-\w+\/(?:conpty|pty\.node)$/.test(file)) return false
    return /^(?:$|package\.json$|LICENSE$|lib(?:\/|$)|prebuilds$|build$|build\/Release(?:$|\/(?:pty\.node|spawn-helper)$))/.test(file)
      || new RegExp(`^prebuilds/${process.platform}-${process.arch}(?:/|$)`).test(file)
  }
  await cp(terminalFolder, to, { recursive: true, dereference: true, filter: wanted })
  // The package loses this permission when it is published.
  if (process.platform === 'darwin') await chmod(join(to, `prebuilds/darwin-${process.arch}/spawn-helper`), 0o755)
}

await mkdir('dist', { recursive: true })
const bundle = options => build({ ...options, bundle: true, metafile: true, define: { ...prod, ...options.define } })
// Build independent trusted packages. Only this installation directory is searched at runtime.
await rm('dist/cete-plans', { recursive: true, force: true })
const bundles = await Promise.all([
  buildPlans('dist/cete-plans'),
  bundle({
    entryPoints: { main: 'src/main/main.ts', worker: 'src/worker/worker.ts', terminal: 'src/terminal/host.ts' },
    // The terminal library loads a compiled part from its own folder, so it is copied below.
    external: ['electron', 'node-pty'], platform: 'node', target: 'node22',
    format: 'cjs', outdir: 'dist', outExtension: { '.js': '.cjs' },
    define: { 'import.meta.url': 'moduleURL' },
    banner: { js: "const moduleURL = require('node:url').pathToFileURL(__filename).href;" },
    legalComments: 'eof',
  }),
  bundle({
    entryPoints: ['src/preload/preload.ts', 'src/preload/tray-preload.ts', 'src/preload/tray-menu-preload.ts'], outdir: 'dist', outExtension: { '.js': '.cjs' },
    external: ['electron'], platform: 'node', target: 'node22', format: 'cjs',
  }),
  bundle({
    entryPoints: ['src/renderer/renderer.tsx'], outfile: 'dist/renderer.js',
    // Use the desktop React instance throughout the renderer and shared workbench.
    alias: { react: join(process.cwd(), 'node_modules/react') },
    platform: 'browser', jsx: 'automatic', minify: true, target: 'chrome135', loader: { '.css': 'text' },
  }),
  bundle({
    entryPoints: { diagram: require.resolve('@cete/workbench/diagram/asset') }, outdir: 'dist',
    // Optional diagram parts that Cete does not offer.
    alias: { katex: require.resolve('@cete/workbench/diagram/omitted'),
      'elkjs/lib/elk.bundled.js': require.resolve('@cete/workbench/diagram/omitted') },
    platform: 'browser', format: 'iife', minify: true, target: 'chrome135', legalComments: 'eof',
  }),
])
await Promise.all([
  copyFile('../../docs/guide.md', 'dist/guide.md'),
  copyFile('../../docs/guide.en.md', 'dist/guide.en.md'),
  copyFile('src/renderer/tray.html', 'dist/tray.html'),
  copyFile('src/renderer/tray-menu.html', 'dist/tray-menu.html'),
  copyFile('src/renderer/index.html', 'dist/index.html'),
  buildIcons(),
  copyFile('../../LICENSE', 'dist/LICENSE'),
  copyFile(rgPath, join('dist', basename(rgPath))),
  copyTerminal(),
  writeFile('dist/licenses.txt', collectLicenses(bundles.map(result => result.metafile), join(dirname(rgPath), '..'), [terminalFolder])),
  writeFile('dist/package.json', JSON.stringify({
    name: manifest.name, productName: 'Cete', main: 'main.cjs',
    version: manifest.version, description: manifest.description, private: true,
  }, null, 2)),
])
const release = process.argv.includes('--release')
if (release || process.argv.includes('--pack')) {
  const { packager } = await import('@electron/packager')
  const [output] = await packager({
    dir: join(process.cwd(), 'dist'), out: release ? 'out/release' : process.env.CETE_TEST_PACKAGE === '1' ? 'out/test' : 'out', name: 'Cete',
    // The bundled search program only fits the computer that builds it.
    platform: process.platform, arch: process.arch, electronVersion: manifest.devDependencies.electron,
    icon: process.platform === 'darwin' ? 'dist/icon.icns' : 'dist/icon.ico', overwrite: true, asar: { unpack: '{worker.cjs,terminal.cjs,rg,rg.exe,**/node_modules/node-pty/**}' }, prune: false,
    ignore: [/^\/cete-plans(?:\/|$)/], extraResource: [resolve('dist/cete-plans')],
    ...(process.env.ELECTRON_ZIP_DIR ? { electronZipDir: process.env.ELECTRON_ZIP_DIR } : {}),
    appBundleId: 'org.cete.desktop', appCategoryType: 'public.app-category.productivity',
    win32metadata: { ProductName: 'Cete', FileDescription: manifest.description },
  })
  if (release) {
    // One place to start the newest build from. The old one is only removed once the new one is there.
    const [to, old] = ['../../release/Cete', '../../release/old']
    await mkdir('../../release', { recursive: true })
    await rm(old, { recursive: true, force: true })
    await rename(to, old).catch(error => {
      if (error.code !== 'ENOENT') throw Error('Cete is still running from release/Cete. Quit it from the tray and try again.', { cause: error })
    })
    await rename(output, to)
    await rm(old, { recursive: true, force: true })
    console.log(resolve(to))
  } else console.log(output)
}
