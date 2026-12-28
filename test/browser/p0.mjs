// Browser E2E verification for P0 UI fixes (compact sidebar nav + built-in ConfirmDialog).
import { prepareCouncil } from './starter-fixture.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url = process.env.CETE_WEB_URL
assert.ok(url, 'Set CETE_WEB_URL to a disposable DSH Web profile with Cete installed.')

const browser = await chromium.launch({
  ...(process.env.CETE_BROWSER_CHANNEL ? { channel: process.env.CETE_BROWSER_CHANNEL } : {}),
})

try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 850 }, locale: 'zh-CN' })
  page.setDefaultTimeout(10_000)
  const errors = []
  let nativeDialogFired = false
  page.on('pageerror', err => errors.push(err.message))
  page.on('dialog', async dialog => {
    nativeDialogFired = true
    await dialog.dismiss()
  })

  await page.goto(url)
  await page.getByRole('button', { name: /^(Continue|继续)$/ }).first().click({ timeout: 2500 }).catch(() => {})
  await prepareCouncil(page)
  const hostMask = page.locator('[role=presentation] > [aria-hidden=true]').first()
  await page.addLocatorHandler(hostMask, async () => {
    const proceed = page.getByRole('button', { name: /^(Continue|继续)$/ }).first()
    if (await proceed.isVisible()) await proceed.click({ timeout: 600 }).catch(() => {})
    else await hostMask.click({ position: { x: 4, y: 4 } })
  }, { noWaitAfter: true })

  const bots = await page.evaluate(async () => (await (await fetch('/api/cete/bots')).json()).bots)
  const dm = bots.find(b => b.name === 'Moby')
  assert.ok(dm, 'Council fixture must include Moby')

  let cleared = false
  await page.route('**/api/cete/messages?*', async route => {
    const q = new URL(route.request().url()).searchParams
    if (q.get('botId') === dm.id) {
      await route.fulfill({
        json: {
          ok: true,
          hasMore: false,
          messages: cleared ? [] : [{ id: 'msg-p0-1', seq: 1, role: 'user', text: 'hello p0', timestampMs: Date.now() }],
        },
      })
    } else {
      await route.continue()
    }
  })

  let clearCalled = false
  await page.route('**/api/cete/messages-clear', async route => {
    clearCalled = true
    cleared = true
    await route.fulfill({ json: { ok: true, cleared: 1 } })
  })

  await page.getByRole('button', { name: 'Cete', exact: true }).first().click()
  const shell = page.locator('.cete_shell')
  await shell.waitFor()

  // Wait for the initial server selection before opening the contextual menu.
  await shell.locator('.cete_item[data-selected=true]').waitFor()
  // 1. Every page and action has one labelled row.
  const nav = shell.getByRole('navigation', { name: 'Cete 工作台' })
  await nav.waitFor()
  const rows = async names => {
    for (const name of names) assert.equal(await nav.getByRole('button', { name, exact: true }).count(), 1)
    assert.equal(await nav.getByRole('button').count(), names.length)
  }
  const usual = ['新会话', '搜索', '任务与收件箱', /^鱼才码头/, '更多']
  await rows(usual)
  await nav.getByRole('button', { name: '更多', exact: true }).click()
  await rows([...usual, '记忆', '技能'])
  // Folding the list keeps the row of the page on screen.
  await nav.getByRole('button', { name: '技能', exact: true }).click()
  await nav.getByRole('button', { name: '更多', exact: true }).click()
  await rows([...usual, '技能'])
  await nav.getByRole('button', { name: '技能', exact: true }).click()
  await rows(usual)
  await nav.getByRole('button', { name: '搜索', exact: true }).click()
  await shell.getByRole('dialog').getByRole('button', { name: '历史搜索', exact: true }).click()
  const toolDialog = shell.getByRole('dialog')
  await toolDialog.waitFor()
  await toolDialog.getByRole('button', { name: '关闭' }).click()
  await toolDialog.waitFor({ state: 'hidden' })

  // 2. Verify Clear Messages uses built-in alertdialog instead of native window.confirm
  await shell.locator('.cete_item').filter({ has: page.getByText('Moby', { exact: true }) }).click()
  await shell.getByText('hello p0', { exact: true }).waitFor()
  await shell.locator('.cete_header_more').click()
  await shell.getByRole('button', { name: '清空记录', exact: true }).click()

  const confirmDialog = shell.getByRole('alertdialog')
  await confirmDialog.waitFor()
  assert.equal(nativeDialogFired, false, 'Must NOT trigger native browser window.confirm()')
  await confirmDialog.getByRole('button', { name: '确认清空', exact: true }).click()
  await confirmDialog.waitFor({ state: 'hidden' })
  assert.equal(clearCalled, true, 'Confirming alertdialog must call /api/cete/messages-clear')
  await shell.getByText('hello p0', { exact: true }).waitFor({ state: 'detached' })

  assert.deepEqual(errors, [], `Unexpected page errors: ${errors.join('; ')}`)
  console.log('P0 browser E2E checks passed')
} finally {
  await browser.close()
}
