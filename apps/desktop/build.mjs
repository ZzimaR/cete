import { build } from 'esbuild'
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const require = createRequire(import.meta.url)
const manifest = require('./package.json')
const prod = { 'process.env.NODE_ENV': '"production"' }
await mkdir('dist', { recursive: true })
await Promise.all([
  build({
    entryPoints: ['src/main.ts', 'src/worker.ts'],
    bundle: true, external: ['electron'], platform: 'node', target: 'node22',
    alias: { '@deepseek-ai/dsh-llm': join(process.cwd(), 'src/messages.ts') },
    format: 'cjs', outdir: 'dist', outExtension: { '.js': '.cjs' },
    define: { ...prod, 'import.meta.url': 'moduleURL' },
    banner: { js: "const moduleURL = require('node:url').pathToFileURL(__filename).href;" },
    legalComments: 'eof',
  }),
  build({
    entryPoints: ['src/preload.ts', 'src/tray-preload.ts'], outdir: 'dist', outExtension: { '.js': '.cjs' }, bundle: true,
    external: ['electron'], platform: 'node', target: 'node22', format: 'cjs',
  }),
  build({
    entryPoints: ['src/renderer.tsx'], outfile: 'dist/renderer.js', bundle: true,
    // Shared sources resolve React from the plugin root by default. Use one renderer instance.
    alias: { react: join(process.cwd(), 'node_modules/react') },
    platform: 'browser', jsx: 'automatic', minify: true, target: 'chrome135', define: prod,
  }),
  copyFile('src/tray.html', 'dist/tray.html'),
  copyFile('src/index.html', 'dist/index.html'),
  copyFile('../../docs/screenshots/market-icon.png', 'dist/icon.png'),
  copyFile('../../LICENSE', 'dist/LICENSE'),
  writeFile('dist/package.json', JSON.stringify({
    name: manifest.name, productName: 'Cete', main: 'main.cjs',
    version: manifest.version, description: manifest.description, private: true,
  }, null, 2)),
])
if (process.argv.includes('--pack')) {
  const { packager } = await import('@electron/packager')
  const icon = await readFile('dist/icon.png')
  const header = Buffer.alloc(22)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(1, 4)
  header[6] = icon.readUInt32BE(16) % 256
  header[7] = icon.readUInt32BE(20) % 256
  header.writeUInt16LE(1, 10)
  header.writeUInt16LE(32, 12)
  header.writeUInt32LE(icon.length, 14)
  header.writeUInt32LE(header.length, 18)
  await writeFile('dist/icon.ico', Buffer.concat([header, icon]))
  const output = await packager({
    dir: join(process.cwd(), 'dist'), out: 'out', name: 'Cete', platform: 'win32',
    arch: 'x64', electronVersion: manifest.devDependencies.electron,
    icon: 'dist/icon.ico', overwrite: true, asar: { unpack: 'worker.cjs' }, prune: false,
    ...(process.env.ELECTRON_ZIP_DIR ? { electronZipDir: process.env.ELECTRON_ZIP_DIR } : {}),
    win32metadata: { ProductName: 'Cete', FileDescription: manifest.description },
  })
  console.log(output)
}
