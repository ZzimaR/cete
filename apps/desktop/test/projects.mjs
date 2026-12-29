// Exercise the packaged renderer, preload, worker routes and real on-disk versions.
import { _electron as electron } from 'playwright'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { createDeliveryHost } from '../../../test/fixtures/delivery-runtime.mjs'
import * as native from '../lib/test-runtime.mjs'

const sandbox = mkdtempSync(join(tmpdir(), 'cete-ui-projects-'))
const profile = join(sandbox, 'profile')
const alpha = join(sandbox, 'alpha')
const beta = join(sandbox, 'beta')
const file = join(alpha, 'src/demo.ts')
mkdirSync(join(alpha, 'src'), { recursive: true })
mkdirSync(beta)
writeFileSync(file, 'before')
writeFileSync(join(alpha, 'src/items.csv'), 'Name,Quantity\r\n"tea, black",2')
let app
try {
  const { store, runtime } = createDeliveryHost(native, join(profile, 'data'), async ({ tool }) => {
    await tool('write', { file_path: 'src/demo.ts', content: 'after' }, async () => writeFileSync(file, 'after'))
    return '已更新 ' + String.fromCharCode(96) + 'src/demo.ts' + String.fromCharCode(96) + ' 和 [库存清单](src/items.csv)'
  })
  const role = store.saveBot({ name: 'Project tester', mode: 'agent' })
  store.saveBot({ name: 'Project team', kind: 'room', roomMode: 'once', memberIds: [role.id] })
  const session = store.createSession(role.id, { title: 'First project', project: { cwd: alpha } })
  await runtime.ask({ botIdOrName: role.id, sessionId: session.id, text: 'Update the report' })
  store.configureSession(role.id, session.id, { permission: 'workspace-write' })
  store.openProject(alpha)
  await runtime.dispose()
  app = await electron.launch({
    executablePath: resolve('apps/desktop/out/Cete-win32-x64/Cete.exe'), args: ['--lang=zh-CN'],
    env: { ...process.env, DEEPSEEK_API_KEY: '', CETE_DESKTOP_PROFILE: profile },
  })
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(6000)
  const shot = async name => {
    if (process.env.CETE_SHOTS) await page.screenshot({ path: join(process.env.CETE_SHOTS, name + '.png'), animations: 'disabled', scale: 'css' })
  }
  try {
    await app.evaluate(({ dialog }, dir) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
    }, beta)
    await page.locator('.cete_item').filter({ hasText: 'Project tester' }).first().click()
    const folder = page.locator('.cete_folder_switch')
    const access = page.locator('.cete_project_access:not(.cete_folder_switch)')
    const popup = page.locator('.cete_model_menu:popover-open')
    const preview = page.locator('.cete_file_preview')
    const change = page.locator('.cete_change_entry')
    await folder.click()
    await popup.locator('.cete_project_choice button[aria-pressed]').filter({ hasText: 'alpha' }).click()
    await change.waitFor()
    await change.click()
    await preview.getByText('+ after', { exact: true }).waitFor()
    await shot('changes')
    const click = text => preview.getByRole('button', { name: text, exact: true }).click()
    await click('撤销此文件')
    await click('确认')
    await preview.getByText('当前为改动前版本').waitFor()
    assert.equal(readFileSync(file, 'utf8'), 'before')
    await click('重新应用')
    await click('确认')
    await preview.getByText('当前为改动后版本').waitFor()
    assert.equal(readFileSync(file, 'utf8'), 'after')
    await page.locator('.cete_md_ref').filter({ hasText: '库存清单' }).click()
    await preview.getByText('tea, black', { exact: true }).waitFor()
    assert.equal(await preview.getByRole('tab').count(), 2)
    await page.keyboard.press('Escape')
    await access.click()
    await shot('permissions')
    await popup.getByText('完全放行', { exact: true }).click()
    await popup.getByText(/命令没有沙箱/).waitFor()
    await shot('full-access')
    await popup.getByText('取消', { exact: true }).click()
    await popup.locator('[aria-pressed=true]').getByText('每次询问', { exact: true }).waitFor()
    await popup.getByText('完全放行', { exact: true }).click()
    await popup.getByText('确认放行', { exact: true }).click()
    await access.getByText('完全放行').waitFor()
    await access.click()
    await popup.getByText('自动改文件', { exact: true }).click()
    await access.getByText('自动改文件').waitFor()
    await access.click()
    await popup.getByText('只读', { exact: true }).click()
    await popup.waitFor({ state: 'hidden' })
    await folder.click()
    await popup.getByText('项目约定').click()
    await popup.locator('textarea').fill('Always use pnpm')
    await popup.getByText('保存').click()
    await popup.waitFor({ state: 'hidden' })
    await folder.click()
    await popup.getByText('打开文件夹…').click()
    await folder.getByText('beta').waitFor()
    await access.click()
    await popup.getByText('每次询问', { exact: true }).click()
    await access.getByText('每次询问', { exact: true }).waitFor()
    await page.locator('.cete_header_actions').getByRole('button', { name: '新会话', exact: true }).first().click()
    await page.locator('.cete_session_row').filter({ hasText: '草稿' }).first().waitFor()
    await folder.getByText('beta').waitFor()
    assert.equal(await change.count(), 0)
    await folder.click()
    await shot('projects')
    await popup.locator('.cete_project_choice button[aria-pressed]').filter({ hasText: 'alpha' }).click()
    await change.waitFor()
    await page.reload()
    await change.waitFor()
    await folder.click()
    await popup.getByText('项目约定').click()
    await popup.locator('textarea').waitFor()
    assert.equal(await popup.locator('textarea').inputValue(), 'Always use pnpm')
    await page.keyboard.press('Escape')
    await change.click()
    await preview.getByText('只读', { exact: true }).waitFor()
    assert.equal(await preview.getByText('撤销此文件').count(), 0)
    await page.keyboard.press('Escape')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(975, 800))
    await page.locator('.cete_item').filter({ hasText: 'Project team' }).first().click()
    await page.getByRole('button', { name: '本条安排' }).click()
    await page.getByText('交付验收', { exact: true }).waitFor()
    await shot('dispatch')
    assert.deepEqual(errors, [])
    console.log('Project switching, permissions, notes, preview, CSV, undo and replay OK')
  } catch (e) {
    await shot('projects-failure')
    throw e
  }
} finally {
  await app?.close()
  rmSync(sandbox, { recursive: true, force: true, maxRetries: 5 })
}
