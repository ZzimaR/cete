// Run before other suites, on an empty disposable profile.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch(process.env.CETE_BROWSER_CHANNEL ? { channel: process.env.CETE_BROWSER_CHANNEL } : {})
try {
  const page = await browser.newPage({ locale: 'zh-CN' })
  page.setDefaultTimeout(10000)
  const shell = page.locator('.cete_shell')
  const sent = []
  page.on('request', request => {
    if (request.method() === 'POST' && /\/api\/cete\/(send|outbox|team-draft)/.test(request.url())) sent.push(request.url())
  })
  await page.goto(process.env.CETE_WEB_URL)
  // The optional sign-in sheet also has a Continue button, disabled without credentials.
  const proceed = page.getByRole('button', { name: /^(Continue|继续)$/, disabled: false }).first()
  await proceed.click({ timeout: 2500 }).catch(() => {})
  const mask = page.locator('[role=presentation] > [aria-hidden=true]').first()
  await page.addLocatorHandler(mask, async () => {
    if (await proceed.isVisible()) await proceed.click({ timeout: 600 }).catch(() => {})
    // The host sheet can appear while Crew Dock is open. It is underneath then, so leave it for later.
    else if (!await page.locator('dialog:modal').count()) await mask.click({ timeout: 600, position: { x: 4, y: 4 } }).catch(() => {})
  }, { noWaitAfter: true })
  await page.getByRole('button', { name: 'Cete', exact: true }).first().click()
  const welcome = shell.locator('.cete_welcome_actions')
  await welcome.waitFor()
  assert.deepEqual(await shell.locator('.cete_item_name > span:first-child').allTextContents(), ['Cete 管家'])
  assert.equal(await welcome.locator('button').count(), 3)
  await shell.locator('.cete_dock_btn').click()
  await shell.locator('.cete_dock_tabs').getByRole('button', { name: '招募' }).click()
  await shell.locator('[data-starter="bot-scribe"]').waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await shell.locator('.cete_item').count(), 1)
  await welcome.getByText('整理一份材料').click()
  await page.waitForFunction(() => document.querySelector('.cete_composer_input')?.value.includes('截止日期'))
  assert.equal(await shell.locator('.cete_item').count(), 2)
  assert.equal(await shell.locator('.cete_item[data-channel=true]').count(), 0)
  assert.deepEqual(sent, [])
  console.log('Task-first onboarding and on-demand roster OK')
} finally { await browser.close() }
