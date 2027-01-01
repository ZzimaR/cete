import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { addCouncil, openApp } from './app.mjs'

for (const [language, colorScheme] of [['zh-CN', 'light'], ['en-US', 'dark']]) {
  const { page, connect, close } = await openApp({ language, colorScheme, reducedMotion: 'reduce' })
  const en = language === 'en-US'
  const room = page.locator('.cete_item[data-target="room-council"]')
  const agent = page.locator('.cete_item[data-channel=false]').last()
  const menu = page.locator('.cete_sidebar').getByRole('menu')
  const action = (zh, english) => menu.getByRole('menuitem', { name: en ? english : zh, exact: true })
  const shot = async name => {
    if (!process.env.CETE_SHOTS) return
    mkdirSync(process.env.CETE_SHOTS, { recursive: true })
    await page.screenshot({ path: join(process.env.CETE_SHOTS, `roster-${language}-${name}.png`) })
  }
  try {
    await connect()
    await addCouncil(page)
    await room.click()
    await page.locator('.cete_composer_input').fill('Keep this draft')
    const id = await agent.getAttribute('data-target')
    const row = page.locator(`.cete_item[data-target="${id}"]`)
    await row.click({ button: 'right' })
    await action('编辑智能体', 'Edit agent').waitFor()
    assert.equal(await action('移动到分组', 'Move to group').count(), 0)
    await shot('agent')
    await action('置顶', 'Pin').click()
    assert.equal(await row.getAttribute('data-pinned'), 'true')
    await row.press('Shift+F10')
    await action('取消置顶', 'Unpin').click()
    assert.equal(await row.getAttribute('data-pinned'), null)
    await row.hover()
    await row.locator('.cete_item_more').click()
    await action('全部会话', 'All sessions').click()
    assert.equal(await page.locator('.cete_session_scope').inputValue(), id)
    await page.keyboard.press('Escape')
    await row.click({ button: 'right' })
    await action('删除智能体', 'Delete agent').click()
    const confirm = page.getByRole('alertdialog')
    assert.ok((await confirm.innerText()).includes(await row.locator('.cete_item_name span').first().innerText()))
    await page.keyboard.press('Escape')
    await confirm.waitFor({ state: 'hidden' })
    assert.equal(await room.getAttribute('data-selected'), 'true')
    assert.equal(await page.locator('.cete_composer_input').inputValue(), 'Keep this draft')
    await row.click({ button: 'right' })
    await action('新建会话', 'New session').click()
    await page.locator('[data-session-row^="draft:"][aria-current=true]').waitFor()
    assert.equal(await row.getAttribute('data-selected'), 'true')
    await page.setViewportSize({ width: 420, height: 760 })
    await page.locator('.cete_shell[data-narrow=true]').waitFor()
    if (await page.locator('.cete_shell[data-sidebar=false]').count()) {
      await page.getByRole('button', { name: en ? 'Expand sidebar' : '展开侧栏' }).click()
    }
    await room.click({ button: 'right' })
    await action('移动到分组', 'Move to group').waitFor()
    await shot('room')
    const box = await menu.boundingBox()
    assert.ok(box.x >= 0 && box.x + box.width <= 420 && box.y >= 0 && box.y + box.height <= 760)
    await action('移动到分组', 'Move to group').click()
    await page.locator('.cete_group_dialog input').waitFor()
  } finally { await close() }
}
