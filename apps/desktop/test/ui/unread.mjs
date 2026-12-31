import assert from 'node:assert/strict'
import { join } from 'node:path'
import { addCouncil, openApp } from './app.mjs'
import { CeteStore } from '../../../../packages/core/src/store.ts'

const { page, connect, close } = await openApp({ reducedMotion: 'reduce' })
try {
  const { dataDir } = await connect()
  await addCouncil(page)
  const store = new CeteStore(dataDir, { seedDefaults: false })
  const room = store.requireBot('room-council')
  const [one, two] = room.memberIds
  const post = (target, role, text) => store.appendMessage(target, { role, text, status: 'done',
    ...(role === 'bot' && { senderId: one, senderName: store.requireBot(one).name }) })
  post(room.id, 'user', 'Compare the reports')
  post(room.id, 'bot', 'First result')
  post(room.id, 'bot', 'Second result')
  post(one, 'user', 'Check privately')
  post(one, 'bot', 'Confirmed')
  await page.evaluate(id => {
    localStorage.setItem('cete.lastTarget', id)
    localStorage.setItem('cete.workbench.preferences.v1', JSON.stringify({ sessionScope: 'target' }))
  }, two)
  await page.reload()
  const row = id => page.locator('.cete_item[data-target="' + id + '"]')
  const count = row(room.id).locator('.cete_unread')
  const dot = row(one).locator('.cete_unread')
  await count.waitFor()
  assert.equal(await count.textContent(), '2')
  assert.equal(await dot.textContent(), '')
  assert.equal(await page.locator('.cete_nav_badges').count(), 0)
  if (process.env.CETE_SHOTS) await page.screenshot({ path: join(process.env.CETE_SHOTS, 'unread.png') })
  await row(room.id).click()
  await page.locator('[data-cete-message]').filter({ hasText: 'Second result' }).waitFor()
  await count.waitFor({ state: 'detached' })
  await dot.waitFor()
  await row(one).click()
  await dot.waitFor({ state: 'detached' })
  post(room.id, 'bot', 'Third result')
  await page.reload()
  await count.waitFor()
  assert.equal(await count.textContent(), '1')
} finally {
  await close()
}
