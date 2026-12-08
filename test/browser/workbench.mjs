// Run against a disposable DSH Web profile with the candidate installed.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url = process.env.CETE_WEB_URL
assert.ok(url, 'Set CETE_WEB_URL to a disposable DSH Web profile with Cete installed.')

function gate() {
  let release
  const promise = new Promise(resolve => { release = resolve })
  return { promise, release }
}
const browser = await chromium.launch({
  ...(process.env.CETE_BROWSER_CHANNEL ? { channel: process.env.CETE_BROWSER_CHANNEL } : {}),
})
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 850 } })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(url)
  await page.getByRole('button', { name: /^(Continue|继续)$/ }).first().click({ timeout: 2500 }).catch(() => {})
  const shell = page.locator('.cete_shell')
  const bots = await page.evaluate(async () => (await (await fetch('/api/cete/bots')).json()).bots)
  const dm = bots.find(bot => bot.name === 'Moby')
  const room = bots.find(bot => bot.name === '鲸群议会')
  assert.ok(dm && room, 'The profile must have its seeded bot and room.')

  const uploads = gate()
  const uploadStarted = gate()
  const history = gate()
  const historyStarted = gate()
  const calls = []
  await page.route('**/api/cete/attachment-upload', async route => {
    uploadStarted.release()
    await uploads.promise
    await route.continue()
  })
  await page.route('**/api/cete/messages?*', async route => {
    const query = new URL(route.request().url()).searchParams
    if (query.get('botId') === room.id) {
      historyStarted.release()
      await history.promise
      await route.fulfill({ status: 503, json: { error: 'history temporarily unavailable' } })
    } else if (query.get('botId') === dm.id) {
      const before = query.get('beforeSeq')
      await route.fulfill({
        json: {
          ok: true,
          hasMore: !before,
          messages: [{ id: before ? 'older-msg' : 'current-msg', seq: before ? 1 : 101, role: 'user',
            text: before ? 'older history entry' : 'private history entry', timestampMs: 1 }],
        },
      })
    } else {
      await route.continue()
    }
  })
  await page.route('**/api/cete/send', async route => {
    calls.push(route.request().postDataJSON())
    await route.fulfill({ status: 409, json: { error: 'send rejected by test' } })
  })
  // The new-profile host welcome sheet can remain open over the workbench.
  const hostMask = page.locator('[role=presentation] > [aria-hidden=true]').first()
  if (await hostMask.isVisible()) await hostMask.click({ position: { x: 4, y: 4 } })
  await page.getByRole('button', { name: /^(鲸集|Cete)$/ }).first().click()
  const select = name => shell.locator('.cete_item').filter({ has: page.getByText(name, { exact: true }) }).click()
  const input = shell.locator('.cete_composer_input')
  await select(dm.name)
  await shell.getByText('private history entry', { exact: true }).waitFor()
  await shell.getByRole('button', { name: '加载更早的消息' }).click()
  await shell.getByText('older history entry', { exact: true }).waitFor()
  await input.fill('draft for Moby')
  const uploaded = page.waitForResponse(response => response.url().endsWith('/attachment-upload'))
  await shell.locator('input[type=file]').setInputFiles({
    name: 'private.txt', mimeType: 'text/plain', buffer: Buffer.from('sample attachment'),
  })
  await uploadStarted.promise
  assert.equal(await shell.getByTitle('发送', { exact: true }).isDisabled(), true)
  await input.press('Enter')
  await select(room.name)
  await historyStarted.promise
  assert.equal(await input.inputValue(), '')
  await shell.getByText('正在加载对话…', { exact: true }).waitFor()
  assert.equal(await shell.getByText('private history entry', { exact: true }).count(), 0)
  await input.fill('team draft')
  uploads.release()
  assert.ok((await uploaded).ok())
  assert.equal(await shell.getByText('private.txt', { exact: true }).count(), 0)

  await select(dm.name)
  await shell.getByText('private.txt', { exact: true }).waitFor()
  assert.equal(await input.inputValue(), 'draft for Moby')
  history.release()
  await select(room.name)
  await shell.getByText('history temporarily unavailable', { exact: true }).waitFor()
  assert.equal(await input.inputValue(), 'team draft')
  assert.equal(await shell.getByText('private history entry', { exact: true }).count(), 0)
  assert.equal(calls.length, 0, 'Enter must be blocked while the attachment uploads.')

  const rejection = page.waitForResponse(response => response.url().endsWith('/api/cete/send'))
  await select(dm.name)
  await input.press('Enter')
  await rejection
  await shell.getByText(/send rejected by test/).waitFor()
  assert.equal(calls.length, 1)
  assert.equal(calls[0].botId, dm.id)
  assert.equal(calls[0].attachmentIds.length, 1)
  assert.equal(await input.inputValue(), 'draft for Moby')
  await shell.getByText('private.txt', { exact: true }).waitFor()
  await select(room.name)
  await page.setViewportSize({ width: 390, height: 844 })
  const title = shell.locator('.cete_header_title')
  assert.equal(await title.innerText(), room.name)
  assert.ok(await title.evaluate(el => el.scrollWidth <= el.clientWidth), 'Mobile room title should fit.')
  const mode = shell.getByTitle('切换团队协作模式')
  assert.equal(await mode.isVisible(), true)
  assert.ok(await mode.evaluate(el => el.getBoundingClientRect().bottom <= document.querySelector('.cete_header').getBoundingClientRect().bottom))
  assert.deepEqual(errors, [])
  console.log('DSH Web browser regressions passed')
} finally {
  await browser.close()
}
