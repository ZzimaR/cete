import { build } from 'esbuild'
import { Resvg } from '@resvg/resvg-js'
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { basename, dirname, join } from 'node:path'
import { rgPath } from '@vscode/ripgrep'
import { collectLicenses } from './licenses.mjs'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const require = createRequire(import.meta.url)
const manifest = require('./package.json')
const prod = { 'process.env.NODE_ENV': '"production"' }

async function buildIcons() {
  // Render the transparent source directly. The market screenshot has a white matte.
  const svg = await readFile('../../icon.svg')
  const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
  const directory = Buffer.alloc(6 + 16 * sizes.length)
  directory.writeUInt16LE(1, 2)
  directory.writeUInt16LE(sizes.length, 4)
  let offset = directory.length
  const frames = sizes.map((size, index) => {
    const image = new Resvg(svg, { fitTo: { mode: 'width', value: size }, font: { loadSystemFonts: false } }).render()
    const png = image.asPng()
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
  await writeFile('dist/icon.png', frames.at(-1))
  await writeFile('dist/icon.ico', Buffer.concat([directory, ...frames]))
}

await mkdir('dist', { recursive: true })
const bundle = options => build({ ...options, bundle: true, metafile: true, define: { ...prod, ...options.define } })
const bundles = await Promise.all([
  bundle({
    entryPoints: { main: 'src/main/main.ts', worker: 'src/worker/worker.ts' },
    external: ['electron'], platform: 'node', target: 'node22',
    format: 'cjs', outdir: 'dist', outExtension: { '.js': '.cjs' },
    define: { 'import.meta.url': 'moduleURL' },
    banner: { js: "const moduleURL = require('node:url').pathToFileURL(__filename).href;" },
    legalComments: 'eof',
  }),
  bundle({
    entryPoints: ['src/preload/preload.ts', 'src/preload/tray-preload.ts'], outdir: 'dist', outExtension: { '.js': '.cjs' },
    external: ['electron'], platform: 'node', target: 'node22', format: 'cjs',
  }),
  bundle({
    entryPoints: ['src/renderer/renderer.tsx'], outfile: 'dist/renderer.js',
    // Use the desktop React instance throughout the renderer and shared workbench.
    alias: { react: join(process.cwd(), 'node_modules/react') },
    platform: 'browser', jsx: 'automatic', minify: true, target: 'chrome135',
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
  copyFile('src/renderer/index.html', 'dist/index.html'),
  buildIcons(),
  copyFile('../../LICENSE', 'dist/LICENSE'),
  copyFile(rgPath, join('dist', basename(rgPath))),
  writeFile('dist/licenses.txt', collectLicenses(bundles.map(result => result.metafile), join(dirname(rgPath), '..'))),
  writeFile('dist/package.json', JSON.stringify({
    name: manifest.name, productName: 'Cete', main: 'main.cjs',
    version: manifest.version, description: manifest.description, private: true,
  }, null, 2)),
])
if (process.argv.includes('--pack')) {
  const { packager } = await import('@electron/packager')
  const output = await packager({
    dir: join(process.cwd(), 'dist'), out: process.env.CETE_TEST_PACKAGE === '1' ? 'out/test' : 'out', name: 'Cete', platform: 'win32',
    arch: 'x64', electronVersion: manifest.devDependencies.electron,
    icon: 'dist/icon.ico', overwrite: true, asar: { unpack: '{worker.cjs,rg.exe}' }, prune: false,
    ...(process.env.ELECTRON_ZIP_DIR ? { electronZipDir: process.env.ELECTRON_ZIP_DIR } : {}),
    win32metadata: { ProductName: 'Cete', FileDescription: manifest.description },
  })
  console.log(output)
}
