import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { access, mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { promisify } from 'node:util'
import { launch } from './launch.mjs'

assert.equal(process.platform, 'win32')
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted', 'Run the installer test on a clean Windows runner.')
const [setupPath, unpackedPath] = process.argv.slice(2)
assert.ok(setupPath && unpackedPath)
const setup = resolve(setupPath)
const installed = join(process.env.LOCALAPPDATA, 'Programs', 'Cete')
const executable = join(installed, 'Cete.exe')
const uninstaller = join(installed, 'unins000.exe')
const expectedProfile = join(await realpath(process.env.APPDATA), 'Cete')
const shortcut = join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Cete.lnk')
const workspace = await mkdtemp(join(process.env.RUNNER_TEMP, 'cete-workspace-'))
const workspaceFile = join(workspace, 'project.txt')
await writeFile(workspaceFile, 'Workspace data')

const exec = promisify(execFile)
const silent = ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART']
const install = () => exec(setup, silent, { windowsHide: true, timeout: 120000 })

async function openApp(executablePath, checkShortcut = false) {
  const env = { ...process.env, DEEPSEEK_API_KEY: '' }
  delete env.CETE_DESKTOP_PROFILE
  const app = await launch({ executablePath, env, args: ['--lang=en'], timeout: 30000 })
  try {
    const page = await app.firstWindow({ timeout: 20000 })
    await page.locator('.cete_connect').waitFor({ timeout: 20000 })
    assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), expectedProfile)
    if (checkShortcut) {
      if (executablePath !== executable) {
        // Reproduce the asynchronous rewrite made when Electron initializes Windows notifications.
        await app.evaluate(({ shell }, file) => {
          if (!shell.writeShortcutLink(file, 'update', { target: process.execPath })) throw Error('Cannot simulate notification shortcut')
        }, shortcut)
        for (let attempt = 0; attempt < 50; attempt++) {
          const target = await app.evaluate(({ shell }, file) => shell.readShortcutLink(file).target, shortcut)
          if (target === executable) break
          await setTimeout(100)
        }
      }
      const link = await app.evaluate(({ shell }, file) => shell.readShortcutLink(file), shortcut)
      assert.equal(link.appUserModelId, 'org.cete.desktop')
      assert.equal(await realpath(link.target), await realpath(executable))
      assert.equal(await page.evaluate(async () => (await window.ceteDesktop.getSettings()).closeToTray), true)
    }
  } finally {
    await app.close()
  }
}

await openApp(resolve(unpackedPath))
const profileFile = join(expectedProfile, 'installer-test.txt')
await writeFile(profileFile, 'Existing desktop profile')

await install()
await openApp(executable, true)
await openApp(resolve(unpackedPath), true)
assert.equal(await readFile(profileFile, 'utf8'), 'Existing desktop profile')

await install()
await openApp(executable)
assert.equal(await readFile(profileFile, 'utf8'), 'Existing desktop profile')

await exec(uninstaller, silent, { windowsHide: true, timeout: 120000 })
for (let attempt = 0; attempt < 40 && existsSync(executable); attempt++) await setTimeout(500)
await assert.rejects(access(executable), { code: 'ENOENT' })
assert.equal(await readFile(profileFile, 'utf8'), 'Existing desktop profile')
assert.equal(await readFile(workspaceFile, 'utf8'), 'Workspace data')
console.log('The installed app reuses the unpacked app profile. Reinstalling and uninstalling preserve it and the workspace.')
