// What the operating system sees: the tray, launches from the taskbar, the text menu and the window itself.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openApp } from './app.mjs'

const mac = process.platform === 'darwin'
const profile = mkdtempSync(join(tmpdir(), 'cete-ui-system-'))
const labels = items => items.filter(item => item.type !== 'separator').map(item => item.label)
let { app, page, command: [file, first], close } = await openApp({ profile })
// The panels of the tray are windows as well.
const remember = () => app.evaluate(({ BrowserWindow }) => { [globalThis.main] = BrowserWindow.getAllWindows() })
try {
  await remember()
  const visible = () => app.evaluate(() => globalThis.main.isVisible())

  // Starting Cete again reaches the open window, with whatever it was started for.
  const again = async (...args) => {
    const child = spawn(file, [...first, ...args], { env: { ...process.env, CETE_DESKTOP_PROFILE: profile }, stdio: 'ignore', windowsHide: true })
    await new Promise(resolve => child.on('exit', resolve))
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    await again('--settings')
    await page.getByRole('tab', { name: '通用' }).waitFor()
    await again('--new-session')
    await page.waitForFunction(() => document.activeElement?.matches('.cete_composer_input'))
    await page.keyboard.type('draft ' + attempt)
    assert.equal(await page.locator('.cete_composer_input').inputValue(), 'draft ' + attempt)
  }

  // Menus are native, so keep what the app hands over.
  await app.evaluate(({ Menu, Tray }) => {
    const { on } = Tray.prototype
    const { buildFromTemplate } = Menu
    globalThis.tray = {}
    Tray.prototype.on = function (...args) { globalThis.tray.icon = this; return on.apply(this, args) }
    Menu.buildFromTemplate = template => {
      const menu = buildFromTemplate(template)
      if (menu.items.some(item => item.id === 'login')) globalThis.tray.menu = menu
      return menu
    }
    Menu.prototype.popup = function () { globalThis.popup = this }
  })
  const menuItems = name => app.evaluate((_electron, name) => {
    const menu = name === 'tray' ? globalThis.tray.menu : globalThis[name]
    return menu.items.map(({ type, label, checked, enabled }) => ({ type, label, checked, enabled }))
  }, name)
  await page.evaluate(() => window.ceteDesktop.saveSettings({ closeToTray: true }))
  assert.deepEqual(labels(await menuItems('tray')), ['打开 Cete', '新会话', '设置…', '开机时启动', '退出 Cete'])
  const choose = label => app.evaluate((_electron, label) => globalThis.tray.menu.items.find(item => item.label === label).click(), label)
  await choose('设置…')
  await page.getByRole('tab', { name: '通用' }).click()
  await choose('开机时启动')
  await page.waitForFunction(async () => (await window.ceteDesktop.getSettings()).startAtLogin)
  assert.equal((await menuItems('tray')).find(item => item.label === '开机时启动').checked, true)
  await page.getByRole('switch', { name: '开机时启动 Cete' }).click()
  await page.waitForFunction(async () => !(await window.ceteDesktop.getSettings()).startAtLogin)
  assert.equal((await menuItems('tray')).find(item => item.label === '开机时启动').checked, false)

  // Windows gets a menu of Cete's own, and it takes the place of the overview.
  if (process.platform === 'win32') {
    const signal = name => app.evaluate(({ screen }, name) => { globalThis.tray.icon.emit(name, {}, screen.getCursorScreenPoint()) }, name)
    const shown = file => app.evaluate(({ BrowserWindow }, file) =>
      BrowserWindow.getAllWindows().some(item => item.webContents.getURL().endsWith(file) && item.isVisible()), file)
    const until = async (file, expected) => {
      for (const end = Date.now() + 5000; await shown(file) !== expected;) {
        assert.ok(Date.now() < end, `${file} should ${expected ? 'open' : 'close'}`)
        await page.waitForTimeout(30)
      }
    }
    // Electron may report visibility before Playwright has attached to the page.
    const peek = app.windows().find(item => item.url().endsWith('/tray.html')) ?? app.waitForEvent('window')
    await signal('mouse-move')
    await until('/tray.html', true)
    // Each connected plan gets a line, and the overview grows to fit them.
    const overview = await peek
    await overview.waitForURL('**/tray.html')
    const height = () => overview.evaluate(() => [innerHeight, Math.ceil(document.documentElement.getBoundingClientRect().height)])
    assert.equal(new Set(await height()).size, 1)
    assert.equal(await overview.locator('#plans > div').count(), 0)
    await app.evaluate(({ BrowserWindow }) => {
      const page = BrowserWindow.getAllWindows().find(item => item.webContents.getURL().endsWith('/tray.html')).webContents
      page.send('tray:plans', { language: 'zh', theme: 'light', palette: 'mist' }, [{ source: 'codex', name: 'ChatGPT' }, { source: 'antigravity', name: 'Antigravity' }])
      const resetAt = Date.now() + 3600000
      page.send('tray:limits', 'codex', [{ group: 'codex', name: '300', remaining: 64, resetAt }, { group: 'codex', name: '10080', remaining: 38, resetAt }])
      page.send('tray:limits', 'antigravity')
    })
    await overview.getByText('剩余 38%').waitFor()
    assert.deepEqual(await overview.locator('#plans > div').allInnerTexts(), ['ChatGPT\n剩余 38%', 'Antigravity\n—'])
    if (process.env.CETE_SHOTS) await overview.locator('html').screenshot({ path: join(process.env.CETE_SHOTS, 'tray-plans.png') })
    const opened = app.waitForEvent('window')
    await signal('right-click')
    const menu = await opened
    assert.equal(await shown('/tray.html'), false)
    await until('/tray-menu.html', true)
    // The pointer still rests on the icon. That does not bring the overview back.
    await signal('mouse-move')
    await page.waitForTimeout(400)
    assert.equal(await shown('/tray.html'), false)
    assert.equal(await shown('/tray-menu.html'), true)
    assert.deepEqual(await menu.locator('button').allInnerTexts(), ['打开 Cete', '新会话', '设置…', '开机时启动', '退出 Cete'])
    assert.equal(await menu.locator('button > svg:first-child > use').evaluateAll(icons =>
      icons.every(icon => document.querySelector(icon.getAttribute('href')))), true)
    assert.equal(await menu.evaluate(() => typeof window.ceteDesktop), 'undefined')
    assert.ok(await menu.evaluate(() => document.querySelector('menu').offsetHeight === innerHeight))
    if (process.env.CETE_SHOTS) await menu.screenshot({ path: join(process.env.CETE_SHOTS, 'tray-menu.png') })
    const on = () => menu.evaluate(() => document.activeElement.innerText)
    for (const [key, label] of [['ArrowDown', '打开 Cete'], ['ArrowUp', '退出 Cete'], ['Home', '打开 Cete'], ['End', '退出 Cete'], ['ArrowUp', '开机时启动']]) {
      await menu.keyboard.press(key)
      assert.equal(await on(), label)
    }
    await menu.keyboard.press('Enter')
    await until('/tray-menu.html', false)
    await page.waitForFunction(async () => (await window.ceteDesktop.getSettings()).startAtLogin)
    await signal('right-click')
    await until('/tray-menu.html', true)
    assert.equal(await menu.getByRole('menuitemcheckbox', { checked: true }).innerText(), '开机时启动')
    await menu.keyboard.press('Escape')
    await until('/tray-menu.html', false)
    await page.evaluate(() => window.ceteDesktop.saveSettings({ startAtLogin: false }))
  }

  // Closing keeps Cete running, and says so once.
  await app.evaluate(({ BrowserWindow, Notification }) => {
    globalThis.told = 0
    Notification.prototype.show = () => { globalThis.told++ }
    globalThis.main.close()
  })
  assert.equal(await visible(), false)
  await choose('打开 Cete')
  assert.equal(await visible(), true)
  await app.evaluate(() => globalThis.main.close())
  await again()
  assert.equal(await visible(), true)
  // A system without a notification service has no way to say it.
  if (!mac && await app.evaluate(({ Notification }) => Notification.isSupported())) assert.equal(await app.evaluate(() => globalThis.told), 1)

  // Text can be cut, copied and pasted with the mouse.
  await choose('新会话')
  const box = page.locator('.cete_composer_input')
  await box.fill('复制这一句')
  await box.selectText()
  await box.click({ button: 'right' })
  await app.evaluate(async () => { while (!globalThis.popup) await new Promise(resolve => setTimeout(resolve, 20)) })
  assert.deepEqual(labels(await menuItems('popup')), ['剪切', '复制', '粘贴', '全选'])

  const menuBar = await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.items.map(item => item.label))
  assert.deepEqual(menuBar, mac ? ['Cete', '文件', '编辑', '窗口'] : undefined)

  // Language changes update the native tray and macOS menu bar without a restart.
  await choose('设置…')
  await page.getByRole('tab', { name: '通用' }).click()
  await page.getByRole('radio', { name: 'English', exact: true }).click()
  await page.getByRole('tab', { name: 'General' }).waitFor()
  await page.evaluate(() => window.ceteDesktop.getSettings())
  assert.deepEqual(labels(await menuItems('tray')), ['Open Cete', 'New session', 'Settings…', 'Start at Sign-in', 'Quit Cete'])
  assert.deepEqual(await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.items.map(item => item.label)),
    mac ? ['Cete', 'File', 'Edit', 'Window'] : undefined)
  if (process.platform === 'win32') {
    const overview = app.windows().find(item => item.url().endsWith('/tray.html'))
    await app.evaluate(({ screen }) => globalThis.tray.icon.emit('mouse-move', {}, screen.getCursorScreenPoint()))
    await overview.getByRole('button', { name: 'Open Cete', exact: true }).waitFor()
    await app.evaluate(({ BrowserWindow }) => {
      const view = BrowserWindow.getAllWindows().find(item => item.webContents.getURL().endsWith('/tray.html')).webContents
      view.send('tray:data', { language: 'en', theme: 'dark', palette: 'mist' },
        { provider: 'Fixture', input: 1500, cached: 500, output: 250, active: 1, tasks: 2, unread: 3 })
    })
    await overview.getByText('Cache hit 25%').waitFor()
    assert.equal(await overview.locator('#tokens').textContent(), '2,250')
    assert.equal(await overview.locator('html').getAttribute('lang'), 'en')
    if (process.env.CETE_SHOTS) await overview.locator('html').screenshot({ path: join(process.env.CETE_SHOTS, 'tray-en-dark.png') })
    await overview.keyboard.press('Escape')
  }

  // A size chosen by hand is there next time.
  await app.evaluate(() => globalThis.main.setSize(1000, 600))
  await page.waitForTimeout(600)
  await close();
  ({ app, page, close } = await openApp({ profile }))
  await remember()
  assert.deepEqual(await app.evaluate(() => globalThis.main.getSize()), [1000, 600])
  console.log('Tray, second launch, text menu and window size OK')
} finally {
  await close()
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}
