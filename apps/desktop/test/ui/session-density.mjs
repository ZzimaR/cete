// Real session catalogs with a held snapshot of live work. No model calls.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'
import { CeteStore } from '../../../../packages/core/src/store.ts'
import { addCouncil, openApp } from './app.mjs'

const { page, connect, close } = await openApp({ width: 1360, height: 850, reducedMotion: 'reduce' })
const shot = async name => {
  if (!process.env.CETE_VISUAL_DIR) return
  mkdirSync(process.env.CETE_VISUAL_DIR, { recursive: true })
  await page.mouse.move(400, 5)
  await page.screenshot({ path: join(process.env.CETE_VISUAL_DIR, 'density-' + name + '.png'), animations: 'disabled' })
}
try {
  const { dataDir } = await connect()
  await addCouncil(page)
  const store = new CeteStore(dataDir, { seedDefaults: false })
  const room = store.requireBot('room-council')
  const people = room.memberIds.map(id => store.requireBot(id))
  const titles = ['留存变化分析', '体验改进建议', '团队周报', '新功能访谈', '数据核对', '界面审查', '销售趋势', '项目复盘', '用户反馈']
  const rows = Array.from({ length: 36 }, (_, i) => store.createSession(room.id, {
    title: titles[i % titles.length] + ' · 第 ' + (Math.floor(i / titles.length) + 1) + ' 季度',
  }))
  const current = rows.at(-1)
  const topic = '按渠道整理本季度的用户反馈，标出较上季度变化最大的三项。'
  const ref = { targetId: room.id, sessionId: current.id }
  store.appendMessage(ref, { role: 'user', text: topic, status: 'done' })
  store.appendMessage(ref, { role: 'bot', senderId: people[0].id, senderName: people[0].name,
    text: '我会先核对各渠道的记录，再按反馈量的变化排序。', status: 'done' })
  const activity = rows.slice(0, 12).concat(current).flatMap(row => people.map((owner, index) => ({
    conversationId: room.id, sessionId: row.id, taskId: row.id + '-' + index, ownerId: owner.id,
    status: index === 0 ? 'running' : 'waiting', dependsOnTaskIds: index ? [row.id + '-' + (index - 1)] : [],
    step: index === 0 ? { name: 'read', status: 'running', file: 'feedback.csv' } : undefined,
  })))
  await page.route('**/api/cete/attention', route => route.fulfill({
    json: { commands: [], failures: [], approvals: [], running: [], activity, tasks: [] },
  }))
  await page.evaluate(([id, key]) => {
    localStorage.setItem('cete.lastTarget', id)
    localStorage.setItem('cete.work.last.v1', JSON.stringify([[id, key]]))
  }, [room.id, current.id])
  await page.reload()
  const tree = page.locator('.cete_tree_node').filter({ has: page.locator('[data-target="room-council"]') })
  const visible = tree.locator('.cete_session_row')
  const tasks = tree.locator('.cete_session_action')
  const more = tree.locator('.cete_session_overflow')
  await tasks.filter({ hasText: 'feedback.csv' }).waitFor()
  await page.getByText(topic, { exact: true }).waitFor()
  assert.equal(await visible.count(), 5)
  assert.equal(await tasks.count(), 3)
  assert.equal(await visible.locator('.cete_session_stamp').count(), 2)
  assert.equal(await tree.locator('.cete_item').evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)')
  await shot('light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await shot('dark')
  // A single unnamed session shares its agent's row. Its session menu must still be reachable.
  const lone = page.locator('.cete_item[data-channel=false][data-session-row]').first()
  await lone.click({ button: 'right' })
  await page.getByRole('menuitem', { name: '更多会话操作' }).click()
  await page.getByRole('menuitem', { name: '重命名会话' }).waitFor()
  await page.keyboard.press('Escape')
  await more.click()
  assert.equal(await visible.count(), 15)
  assert.equal(await tasks.count(), 3)
  await visible.filter({ hasText: rows[0].title }).click()
  await tree.locator('.cete_session_row[aria-current=true]').filter({ hasText: rows[0].title }).waitFor()
  await more.click()
  assert.equal(await visible.count(), 5)
  assert.match(await tree.locator('.cete_session_row[aria-current=true]').innerText(), /留存变化分析/)
  for (const width of [900, 640, 420]) {
    await page.setViewportSize({ width, height: 800 })
    const show = page.getByRole('button', { name: '展开侧栏', exact: true })
    if (await show.isVisible()) await show.click()
    await visible.first().waitFor()
    assert.ok(await page.locator('.cete_sidebar_scroll').evaluate(el => el.scrollWidth <= el.clientWidth))
    if (width === 420) await shot('narrow')
  }
} catch (error) {
  await shot('failure')
  throw error
} finally {
  await close()
}
