// Runs the interface suites, a few at a time. Names on the command line pick some of them.
import { spawn } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const helpers = ['app.mjs', 'navigation.mjs', 'run.mjs', 'sidebar.mjs']
const picked = process.argv.slice(2)
const suites = readdirSync(import.meta.dirname).filter(name => name.endsWith('.mjs') && !helpers.includes(name))
  .filter(name => !picked.length || picked.includes(name.slice(0, -4)))
const failed = []
// The first use may still have to download Electron, which suites must not do at the same time.
if (process.env.CETE_TEST_PACKAGE !== '1') createRequire(import.meta.url)('electron')

async function next() {
  for (let name; (name = suites.shift());) {
    const started = Date.now()
    const child = spawn(process.execPath, [join(import.meta.dirname, name)])
    let output = ''
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output += chunk })
    const code = await new Promise(resolve => child.on('close', resolve))
    console.log(`${code ? 'FAIL' : 'ok  '} ${name.slice(0, -4)} (${Math.round((Date.now() - started) / 1000)} s)`)
    if (code) failed.push(name + '\n' + output)
  }
}

if (!suites.length) throw Error('No such suite')
await Promise.all(Array.from({ length: 3 }, next))
if (failed.length) {
  console.error('\n' + failed.join('\n'))
  process.exitCode = 1
}
