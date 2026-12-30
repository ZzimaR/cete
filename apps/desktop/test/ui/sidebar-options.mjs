import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { openApp } from './app.mjs'
import { openUtility } from './navigation.mjs'

for (const [language, colorScheme] of [['zh-CN', 'light'], ['en-US', 'dark']]) {
  const { page, close } = await openApp({ language, colorScheme, reducedMotion: 'reduce' })
  const en = language === 'en-US'
  const nav = page.locator('.cete_workspace_nav')
  const dialog = page.locator('.cete_sidebar_options')
  const group = dialog.getByRole('region', { name: en ? 'Sidebar navigation' : '侧栏导航' })
  const switches = group.getByRole('switch')
  const shot = async name => {
    if (!process.env.CETE_SHOTS) return
    mkdirSync(process.env.CETE_SHOTS, { recursive: true })
    await page.screenshot({ path: join(process.env.CETE_SHOTS, `sidebar-${language}-${name}.png`), animations: 'disabled' })
  }
  try {
    await nav.waitFor()
    const original = await nav.locator('button').allTextContents()
    assert.equal(original.length, 6)
    await nav.locator('[data-page=memory]').click({ button: 'right' })
    await group.waitFor()
    assert.equal(await switches.count(), 6)
    assert.ok(await group.locator('.cete_icon_btn').first().isDisabled())
    assert.ok(await group.locator('.cete_icon_btn').last().isDisabled())
    await group.getByRole('button', { name: en ? 'Move Memory up' : '上移 记忆' }).click()
    for (let i = 0; i < 4; i++) await switches.nth(i).click()
    await shot('options')
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    assert.deepEqual(await nav.locator('button').allTextContents(), original.slice(-2).reverse())
    await shot('two')
    await nav.locator('[data-page=plugins]').click({ button: 'right' })
    await switches.nth(4).click()
    await switches.nth(5).click()
    await nav.waitFor({ state: 'detached' })
    await page.reload()
    await page.locator('.cete_viewer').waitFor()
    assert.equal(await nav.count(), 0)
    await shot('empty')
    await page.keyboard.press('ControlOrMeta+k')
    await page.locator('.cete_session_search').waitFor()
    await page.keyboard.press('Escape')
    await openUtility(page, en ? 'Customize sidebar' : '自定义侧栏')
    await group.waitFor()
    await page.setViewportSize({ width: 420, height: 640 })
    await shot('narrow')
    assert.ok(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth))
    await group.getByRole('button', { name: en ? 'Restore defaults' : '恢复默认' }).click()
    assert.deepEqual(await nav.locator('button').allTextContents(), original)
  } finally {
    await close()
  }
}
