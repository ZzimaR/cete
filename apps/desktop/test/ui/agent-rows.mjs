import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { CeteStore } from '../../../../packages/core/src/store.ts'
import { addCouncil, openApp } from './app.mjs'

for (const [language, colorScheme] of [['zh-CN', 'light'], ['en-US', 'dark']]) {
  const { page, connect, close } = await openApp({ language, colorScheme, reducedMotion: 'reduce' })
  try {
    const { dataDir } = await connect()
    await addCouncil(page)
    const store = new CeteStore(dataDir, { seedDefaults: false })
    const [targetId] = store.requireBot('room-council').memberIds
    const titles = ['Read the project notes', 'Review the launch checklist', 'Compare the last two weekly reports']
    for (const [index, title] of titles.entries()) {
      const ref = { targetId, sessionId: store.createSession(targetId, { title }).id }
      store.appendMessage(ref, { role: 'bot', status: 'done', text: 'Review complete.', changes: index === 2 ? [
        { id: 'report', file: 'report.md', kind: 'edit', added: 2, removed: 1 },
      ] : [] })
    }
    await page.reload()
    await page.locator(`.cete_item[data-target="${targetId}"]`).click({ button: 'right' })
    await page.getByRole('menuitem', { name: language === 'en-US' ? 'Edit agent' : '编辑智能体' }).click()
    const work = page.locator('.cete_agent_row').filter({ hasText: 'Review complete.' })
    const file = page.locator('.cete_agent_row').filter({ hasText: 'report.md' }).first()
    await work.nth(2).waitFor()
    await file.waitFor()
    for (const width of [1360, 900, 640, 420]) {
      await page.setViewportSize({ width, height: 850 })
      await file.evaluate(el => el.scrollIntoView({ block: 'center' }))
      await file.hover({ position: { x: 4, y: 20 } })
      const rows = await page.locator('.cete_agent_row').evaluateAll(items => items.map(row => {
        const card = row.parentElement
        const outer = card.getBoundingClientRect()
        const inner = row.getBoundingClientRect()
        const style = getComputedStyle(row)
        return {
          fullWidth: Math.abs(inner.left - outer.left - card.clientLeft) < 1 && Math.abs(inner.width - card.clientWidth) < 1,
          top: !!parseFloat(style.borderTopLeftRadius) === row.matches(':first-child'),
          bottom: !!parseFloat(style.borderBottomRightRadius) === row.matches(':last-child'),
          overflow: row.scrollWidth > row.clientWidth,
        }
      }))
      for (const row of rows) assert.deepEqual(row, { fullWidth: true, top: true, bottom: true, overflow: false })
      assert.ok(await file.evaluate(el => el.matches(':hover') && getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)'))
      if (process.env.CETE_SHOTS) {
        mkdirSync(process.env.CETE_SHOTS, { recursive: true })
        await page.screenshot({ path: join(process.env.CETE_SHOTS, `agent-rows-${language}-${width}.png`) })
      }
    }
    await page.setViewportSize({ width: 1360, height: 850 })
    await page.locator('.cete_sidebar_foot > button').last().click()
    const search = page.locator('.cete_set_search input')
    await search.fill('language')
    await search.press('Enter')
    const found = page.locator('.cete_set_card > .cete_set_row[data-flash=true]')
    await found.waitFor()
    assert.ok(await found.evaluate(el => el.offsetWidth === el.parentElement.clientWidth))
    if (process.env.CETE_SHOTS) await page.screenshot({ path: join(process.env.CETE_SHOTS, `settings-${language}.png`) })
  } finally { await close() }
}
