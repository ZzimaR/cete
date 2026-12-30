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
    const names = () => group.locator('.cete_order_row > span').allTextContents()
    const before = await names()
    const handle = name => group.getByRole('button', { name })
    // Dragging the first row past the second swaps them, and the arrow keys bring it back.
    const grip = await handle(en ? 'Move New session' : '移动 新会话').boundingBox()
    await page.mouse.move(grip.x + 14, grip.y + 14)
    await page.mouse.down()
    await page.mouse.move(grip.x + 14, grip.y + 54, { steps: 5 })
    await shot('drag')
    await page.mouse.up()
    assert.deepEqual(await names(), [before[1], before[0], ...before.slice(2)])
    await handle(en ? 'Move New session' : '移动 新会话').press('ArrowUp')
    assert.deepEqual(await names(), before)
    await handle(en ? 'Move Memory' : '移动 记忆').press('ArrowUp')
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
