// Run from the repository root after desktop:pack. No network or user profile needed.
import { _electron as electron } from 'playwright'
import { mkdtempSync, readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'

const sandbox = mkdtempSync(join(tmpdir(), 'cete-electron-'))
const profile = join(sandbox, 'profile')
const executablePath = resolve('apps/desktop/out/Cete-win32-x64/Cete.exe')
const errors = []
async function boot(dir, run) {
  mkdirSync(dir, { recursive: true })
  const app = await electron.launch({
    executablePath, args: [], timeout: 20000,
    env: { ...process.env, DEEPSEEK_API_KEY: '', CETE_DESKTOP_PROFILE: dir },
  })
  try {
    const page = await app.firstWindow({ timeout: 12000 })
    page.setDefaultTimeout(5500)
    page.on('pageerror', e => errors.push(e.message))
    const shot = async label => {
      if (process.env.CETE_SHOTS) await page.screenshot({ path: join(process.env.CETE_SHOTS, label + '.png'), scale: 'css' })
    }
    try {
      await run(app, page, shot)
      assert.equal(app.windows().length, 1)
      assert.deepEqual(errors, [])
    } catch (error) {
      await shot('failure').catch(() => {})
      throw error
    }
  } finally { await app.close() }
}

try {
  await boot(profile, async (app, page, shot) => {
    const nav = page.locator('.cete_workspace_nav')
    const button = name => nav.getByRole('button', { name, exact: true })
    const editor = page.locator('.cete_composer_input')
    const picker = page.locator('.cete_model_picker select')
    const target = name => page.locator('.cete_item').filter({ hasText: name }).first()
    await target('看板开发').waitFor()
    await picker.first().waitFor()
    const stats = await page.evaluate(() => [typeof window.require, typeof window.process, document.documentElement.scrollWidth - innerWidth])
    assert.deepEqual(stats, ['undefined', 'undefined', 0])
    await page.mouse.move(640, 120)
    await page.waitForTimeout(200)
    await shot('home')
    await page.locator('.cete_key_shortcut').click()
    await page.locator('.cete_key_setup').waitFor()
    await page.keyboard.press('Escape')
    await page.locator('.cete_key_setup').waitFor({ state: 'hidden' })
    await target('Orca').hover()
    console.log('animations', await page.evaluate(() => [...new Set(document.getAnimations().map(a => a.animationName).filter(Boolean))]))
    await nav.locator('summary').click()
    await shot('more')
    await nav.locator('summary').click()
    await picker.nth(1).selectOption('high')
    await page.waitForFunction(async () => (await window.ceteDesktop.getSettings()).reasoningEffort === 'high')
    await picker.first().selectOption('deepseek-v4-pro')
    await page.waitForFunction(async () => (await window.ceteDesktop.getSettings()).model === 'deepseek-v4-pro')
    await button('新会话').click()
    await page.locator('.cete_session_modes').getByText('全新上下文').click()
    await editor.fill('检查权限与上下文')
    await page.locator('.cete_session_row').filter({ hasText: '检查权限与上下文' }).waitFor()
    await shot('draft')
    await page.locator('.cete_header_more summary').click()
    await page.waitForTimeout(220)
    await shot('session-menu')
    await page.keyboard.press('Escape')
    const toggle = page.locator('.cete_activity_toggle')
    await toggle.click()
    await page.locator('.cete_conversation_panel').waitFor()
    await page.locator('.cete_activity_empty').waitFor()
    await page.waitForTimeout(250)
    await shot('side-panel')
    await page.getByRole('button', { name: '工作区文件', exact: true }).click()
    await page.locator('.cete_side_files').waitFor()
    assert.equal(await editor.inputValue(), '检查权限与上下文')
    await toggle.click()
    assert.equal(await page.locator('.cete_conversation_panel').count(), 0)
    await target('验收记录').click()
    assert.equal(await editor.inputValue(), '')
    await page.mouse.move(640, 110)
    await page.waitForTimeout(200)
    await shot('channel')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(458, 710))
    await page.waitForFunction(() => innerWidth < 460)
    await page.waitForTimeout(350)
    await shot('narrow')
    assert.ok(await page.locator('.cete_header').evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.clientHeight < 62))
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1290, 860))
    await page.waitForFunction(() => innerWidth > 1000)
    await target('Moby').click()
    await page.waitForFunction(() => document.querySelector('.cete_composer_input').value === '检查权限与上下文')
    await page.locator('.cete_foot_settings_btn').click()
    const tabs = page.locator('.cete_cfg_nav_item')
    await tabs.first().waitFor()
    assert.ok(await tabs.count() >= 7)
    for (const [i, tab] of (await tabs.all()).entries()) {
      await tab.click()
      await page.locator('.cete_cfg_main_body').waitFor()
      console.log('settings', i, await tab.innerText())
      await shot('settings-' + i)
      if (await tab.innerText() === '外观与导航') {
        const options = page.locator('.cete_cfg_main_body .cete_setting_choice select')
        await options.nth(0).selectOption('dark')
        await options.nth(1).selectOption('large')
        await options.nth(2).selectOption('en')
        await page.getByText('Cete settings', { exact: false }).first().waitFor({ timeout: 1200 }).catch(() => {})
        assert.match(await page.locator('.cete_cfg_nav').innerText(), /[a-z]{5}/i)
        await shot('dark-english')
        await options.nth(2).selectOption('zh')
        await options.nth(3).selectOption('rail')
        await options.nth(3).selectOption('project')
        await options.nth(3).selectOption('sections')
        await page.getByLabel('减少动效').check()
        await page.waitForFunction(() => document.getAnimations().every(a => a.animationName !== 'cete-fin'))
        await page.getByLabel('减少动效').uncheck()
        await options.nth(0).selectOption('system')
        await options.nth(1).selectOption('default')
      }
      if (await tab.innerText() === '桌面与工具') {
        await page.getByLabel('关闭窗口时最小化到托盘').click()
        await page.waitForFunction(async () => (await window.ceteDesktop.getSettings()).closeToTray)
        await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
        assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()), false)
        await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].show())
        await page.getByLabel('关闭窗口时最小化到托盘').click()
        await page.waitForFunction(async () => !(await window.ceteDesktop.getSettings()).closeToTray)
      }
    }
    const exported = join(sandbox, 'exports')
    mkdirSync(exported)
    await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }) }, exported)
    const data = await page.evaluate(async () => {
      const host = window.ceteDesktop
      const blank = await host.testConnection()
      const settings = await host.saveSettings({ notifications: true, maxToolSteps: 100, apiKey: 'sk-' + 'test'.repeat(6) })
      await host.saveSettings({ apiKey: '' })
      const preview = await host.backupPreview('export')
      await host.backupQueue(preview.token)
      await host.backupCancel()
      const status = await host.backupStatus()
      const next = await host.backupPreview('export')
      await host.backupQueue(next.token)
      return { blank, settings, preview, status }
    })
    assert.equal(data.blank.ok, false)
    assert.equal(data.settings.maxToolSteps, 32)
    assert.equal(data.settings.credentialStorage, 'system')
    assert.equal('encryptedKey' in data.settings || 'apiKey' in data.settings, false)
    assert.equal(data.status, undefined)
    assert.equal(data.preview.targets, 7)
    console.log('IPC, backup preview and cancel OK')
  })
  await boot(profile, async (app, page) => {
    await page.locator('.cete_composer_input').waitFor()
    await page.locator('.cete_session_row').filter({ hasText: '检查权限与上下文' }).waitFor()
    const [settings, backup] = await page.evaluate(() => Promise.all([window.ceteDesktop.getSettings(), window.ceteDesktop.backupStatus()]))
    assert.equal(settings.model, 'deepseek-v4-pro')
    assert.equal(settings.notifications, true)
    assert.equal(settings.hasKey, false)
    assert.equal(backup.state, 'complete')
    assert.ok(existsSync(backup.path))
    assert.ok(!readFileSync(backup.path, 'utf8').includes('test'.repeat(6)))
    await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }) }, backup.path)
    await page.evaluate(async () => {
      localStorage.setItem('test-source-draft', 'old')
      const preview = await window.ceteDesktop.backupPreview('restore')
      await window.ceteDesktop.backupQueue(preview.token)
    })
    console.log('relaunch and backup OK')
  })
  await boot(profile, async (_app, page) => {
    await page.locator('.cete_composer_input').waitFor()
    const restore = await page.evaluate(() => window.ceteDesktop.backupStatus())
    assert.equal(await page.locator('.cete_session_row').filter({ hasText: '检查权限与上下文' }).count(), 0)
    assert.equal(restore.mode, 'restore')
    assert.equal(restore.state, 'complete')
    assert.ok(existsSync(restore.previous))
    assert.equal(await page.evaluate(() => localStorage.getItem('test-source-draft')), null)
    console.log('restore and local storage isolation OK')
  })
  const damaged = join(sandbox, 'damaged')
  mkdirSync(damaged)
  writeFileSync(join(damaged, 'settings.json'), '{')
  await boot(damaged, async (_app, page, shot) => {
    await page.getByText('工作区暂时无法打开').waitFor()
    await shot('startup-failure')
    console.log('inline startup failure OK')
  })
  await boot(join(sandbox, 'empty'), async (app, page) => {
    await page.locator('.cete_composer_input').waitFor()
    await app.evaluate(({ app }) => {
      const worker = app.getAppMetrics().find(p => p.name === 'Cete Workspace')
      if (!worker) throw Error('No local test workspace process')
      process.kill(worker.pid)
    })
    await page.getByText('工作区暂时无法打开').waitFor()
    console.log('worker loss OK')
  })
} finally { rmSync(sandbox, { recursive: true, force: true, maxRetries: 5 }) }
