// Browser E2E verification for P0 UI fixes (compact sidebar nav + built-in ConfirmDialog).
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
  const hostMask = page.locator('[role=presentation] > [aria-hidden=true]').first()
  await page.addLocatorHandler(hostMask, async () => {
    const proceed = page.getByRole('button', { name: /^(Continue|继续)$/ }).first()
    if (await proceed.isVisible()) await proceed.click({ timeout: 600 }).catch(() => {})
    else await hostMask.click({ position: { x: 4, y: 4 } })
  }, { noWaitAfter: true })

  const bots = await page.evaluate(async () => (await (await fetch('/api/cete/bots')).json()).bots)
  const dm = bots.find(b => b.name === 'Moby')
  assert.ok(dm, 'Seeded bot Moby must exist')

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
  await shell.locator('.cete_session_row').first().waitFor()
  // 1. Verify the four primary navigation entries and accessible overflow actions.
  const nav = shell.getByRole('navigation', { name: 'Cete 工作台' })
  await nav.waitFor()
  const navBox = await nav.boundingBox()
  assert.ok(navBox && navBox.height <= 2 * 44 + 8, `Workspace navigation exceeds two rows (got ${navBox?.height}px)`)
  for (const name of ['新会话', '查找会话', '人才市场']) {
    assert.ok(await nav.getByRole('button', { name, exact: true }).isVisible())
  }
  await nav.getByLabel('更多工作台工具').click()

  assert.equal(await nav.getByRole('button', { name: /Cete 管家/ }).count(), 1)
  assert.equal(await nav.getByRole('button', { name: '模板与草稿', exact: true }).count(), 0)
  for (const label of ['新建智能体', '组建团队', '记忆中心', '任务与收件箱']) {
    await nav.getByRole('button', { name: label, exact: true }).waitFor()
  }
  await nav.getByRole('button', { name: '查找会话', exact: true }).click()
  await shell.getByRole('dialog').getByRole('button', { name: '历史搜索', exact: true }).click()
  const toolDialog = shell.getByRole('dialog')
  await toolDialog.waitFor()
  await toolDialog.getByRole('button', { name: '关闭' }).click()
  await toolDialog.waitFor({ state: 'hidden' })

  // 2. Verify Clear Messages uses built-in alertdialog instead of native window.confirm
  await shell.locator('.cete_item').filter({ has: page.getByText('Moby', { exact: true }) }).click()
  await shell.getByText('hello p0', { exact: true }).waitFor()
  await shell.getByLabel('更多会话操作').click()
  await shell.getByRole('button', { name: '清空记录', exact: true }).click()

  const confirmDialog = shell.getByRole('alertdialog')
  await confirmDialog.waitFor()
  assert.equal(nativeDialogFired, false, 'Must NOT trigger native browser window.confirm()')
  await confirmDialog.getByRole('button', { name: '确认清空', exact: true }).click()
  await confirmDialog.waitFor({ state: 'hidden' })
  assert.equal(clearCalled, true, 'Confirming alertdialog must call /api/cete/messages-clear')
  await shell.getByText('hello p0', { exact: true }).waitFor({ state: 'detached' })

  assert.deepEqual(errors, [], `Unexpected page errors: ${errors.join('; ')}`)
  console.log('P0 browser E2E checks passed (compact nav height:', Math.round(navBox.height), 'px)')
} finally {
  await browser.close()
}
