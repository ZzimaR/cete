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
try {
  const visible = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible())

  // Starting Cete again reaches the open window, with whatever it was started for.
  const again = async (...args) => {
    const child = spawn(file, [...first, ...args], { env: { ...process.env, CETE_DESKTOP_PROFILE: profile }, stdio: 'ignore', windowsHide: true })
    await new Promise(resolve => child.on('exit', resolve))
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    await again('--settings')
    await page.getByRole('tab', { name: '输入与通知' }).waitFor()
    await again('--new-session')
    await page.waitForFunction(() => document.activeElement?.matches('.cete_composer_input'))
    await page.keyboard.type('draft ' + attempt)
    assert.equal(await page.locator('.cete_composer_input').inputValue(), 'draft ' + attempt)
  }

  // Menus are native, so keep what the app hands over.
  await app.evaluate(({ Menu, Tray }) => {
    const { setContextMenu } = Tray.prototype
    Tray.prototype.setContextMenu = function (menu) { globalThis.tray = { icon: this, menu }; setContextMenu.call(this, menu) }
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
  await page.getByRole('tab', { name: '输入与通知' }).click()
  await choose('开机时启动')
  await page.waitForFunction(async () => (await window.ceteDesktop.getSettings()).startAtLogin)
  assert.equal((await menuItems('tray')).find(item => item.label === '开机时启动').checked, true)
  await page.getByRole('switch', { name: '开机时启动 Cete' }).click()
  await page.waitForFunction(async () => !(await window.ceteDesktop.getSettings()).startAtLogin)
  assert.equal((await menuItems('tray')).find(item => item.label === '开机时启动').checked, false)

  // Closing keeps Cete running, and says so once.
  await app.evaluate(({ BrowserWindow, Notification }) => {
    globalThis.told = 0
    Notification.prototype.show = () => { globalThis.told++ }
    BrowserWindow.getAllWindows()[0].close()
  })
  assert.equal(await visible(), false)
  await choose('打开 Cete')
  assert.equal(await visible(), true)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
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

  // A size chosen by hand is there next time.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1000, 600))
  await page.waitForTimeout(600)
  await close();
  ({ app, page, close } = await openApp({ profile }))
  assert.deepEqual(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getSize()), [1000, 600])
  console.log('Tray, second launch, text menu and window size OK')
} finally {
  await close()
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}
