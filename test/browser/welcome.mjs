// Run before other suites, on an empty disposable profile.
import { openSettings } from './navigation.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { closeBrowser, connectModel } from './starter-fixture.mjs'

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
  const welcome = shell.locator('.cete_try')
  // Without a model the first screen only asks for one.
  await shell.locator('.cete_hero .cete_connect').waitFor()
  assert.equal(await shell.locator('.cete_starters').count(), 0)
  await connectModel(page)
  await shell.getByRole('button', { name: '重新检查' }).click()
  await welcome.waitFor()
  assert.deepEqual(await shell.locator('.cete_item_name > span:first-child').allTextContents(), ['Cete 管家'])
  const rows = welcome.locator('.cete_try_rows button')
  assert.ok(await welcome.evaluate(el => {
    const list = el.getBoundingClientRect(), box = document.querySelector('.cete_composer').getBoundingClientRect()
    return Math.abs(list.left - box.left) < 2 && list.bottom <= box.top && box.top - list.bottom < 24
  }), 'Starters sit on the message box')
  assert.equal(await rows.count(), 4)
  const first = await rows.allInnerTexts()
  await welcome.getByRole('button', { name: '换一批' }).click()
  assert.ok((await rows.allInnerTexts()).every(text => !first.includes(text)))
  // Hiding them is remembered, and Settings brings them back.
  await welcome.getByRole('button', { name: '不再显示' }).click()
  await welcome.waitFor({ state: 'detached' })
  await page.reload()
  await page.getByRole('button', { name: 'Cete', exact: true }).first().click()
  await shell.locator('.cete_hero_title').waitFor()
  assert.equal(await welcome.count(), 0)
  await openSettings(shell)
  await shell.getByRole('tab', { name: '输入与通知' }).click()
  await shell.getByRole('switch', { name: '起始提示' }).click()
  await page.keyboard.press('Escape')
  await welcome.waitFor()
  await shell.locator('.cete_dock_btn').click()
  await shell.locator('.cete_dock_tabs').getByRole('button', { name: '招募' }).click()
  await shell.locator('[data-starter="bot-scribe"]').waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await shell.locator('.cete_item').count(), 1)
  await welcome.getByText('整理一份材料，提炼要点和待办').click()
  await page.waitForFunction(() => document.querySelector('.cete_composer_input')?.value.includes('截止日期'))
  assert.equal(await shell.locator('.cete_item').count(), 2)
  assert.equal(await shell.locator('.cete_item[data-channel=true]').count(), 0)
  await shell.locator('.cete_viewer').click()
  const menu = shell.locator('.cete_viewer_options')
  await menu.getByRole('button', { name: '切换到深色' }).click()
  await menu.getByRole('button', { name: '切换到浅色' }).click()
  await menu.getByRole('button', { name: '切换到深色' }).waitFor()
  await page.keyboard.press('Escape')
  const background = () => shell.evaluate(node => getComputedStyle(node).backgroundColor)
  assert.equal(await background(), 'rgb(250, 252, 253)')
  await openSettings(shell)
  await shell.getByRole('tab', { name: '外观' }).click()
  const theme = shell.getByRole('combobox', { name: '主题', exact: true })
  assert.equal(await theme.inputValue(), 'mist')
  await theme.click()
  await theme.getByRole('option', { name: '暖白' }).click()
  assert.equal(await theme.inputValue(), 'warm')
  assert.equal(await background(), 'rgb(249, 248, 245)')
  await page.reload()
  await page.getByRole('button', { name: 'Cete', exact: true }).first().click()
  await shell.waitFor()
  assert.equal(await background(), 'rgb(249, 248, 245)')
  assert.deepEqual(sent, [])
  console.log('Task-first onboarding and on-demand roster OK')
} finally { await closeBrowser(browser) }
