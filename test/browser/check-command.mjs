// Isolated DSH Web only. Never submit the draft.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { join } from 'node:path'
const url = process.env.CETE_WEB_URL
assert.ok(url && ['127.0.0.1','localhost'].includes(new URL(url).hostname))
const browser = await chromium.launch(process.env.CETE_BROWSER_CHANNEL ? { channel: process.env.CETE_BROWSER_CHANNEL } : {})
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 850 }, locale: 'zh-CN' })
  page.setDefaultTimeout(9000)
  const shell = page.locator('.cete_shell')
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(url)
  await page.getByRole('button', { name: /^(Continue|继续)$/ }).first().click({ timeout: 2500 }).catch(() => {})
  await page.addLocatorHandler(page.locator('[role=presentation] > [aria-hidden=true]').first(), async () => {
    const proceed = page.getByRole('button', { name: /^(Continue|继续)$/ }).first()
    if (await proceed.isVisible()) await proceed.click({ timeout: 600 }).catch(() => {})
    else await page.locator('[role=presentation] > [aria-hidden=true]').first().click({ timeout: 600, position: { x: 4, y: 4 } }).catch(() => {})
  }, { noWaitAfter: true })
  const open = page.getByRole('button', { name:'Cete', exact:true }).first()
  await open.waitFor()
  const add = data => page.evaluate(async body => {
    const res = await fetch('/api/cete/bots-save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    if (!res.ok) throw Error('HTTP ' + res.status)
    return (await res.json()).bot
  }, data)
  const tester = await add({ name:'小安', kind:'bot', mode:'agent' })
  const editor = await add({ name:'阿远', kind:'bot', mode:'chat' })
  const room = await add({ name:'发布复核', kind:'room', memberIds:[tester.id,editor.id] })
  await page.reload()
  await open.click()
  await shell.locator('.cete_item').filter({ hasText:room.name }).first().click()
  const input = shell.locator('.cete_composer_input')
  await shell.getByRole('button', { name:'本条安排' }).click()
  await shell.getByText('交付验收', { exact:true }).click()
  const button = shell.getByRole('button', { name:'添加测试命令' })
  await input.fill('@阿远 @小安 核对支付去重')
  await shell.getByRole('button', { name:'添加验收项' }).waitFor()
  assert.equal(await button.count(), 0)
  const draft = '@小安 @阿远 核对支付去重\n交付文件：lib.cjs'
  await input.fill(draft)
  await button.waitFor()
  const roles = shell.locator('.cete_review_roles').last()
  for (const width of [1360,1024,768,767,360,320]) {
    if (width === 767) {
      const collapse = shell.getByTitle('收起侧栏', { exact: true })
      if (await collapse.isVisible()) await collapse.click()
    }
    await page.setViewportSize({ width, height: 820 })
    await button.scrollIntoViewIfNeeded()
    await button.click({ trial: true })
    await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations === 1).map(a => a.finished.catch(() => {}))))
    assert.equal(await roles.evaluate(el => el.scrollWidth > el.clientWidth + 1), false)
    const header = shell.locator('.cete_header')
    assert.ok(await header.evaluate(el => {
      const mode = el.querySelector('.cete_mode_pill')
      const meta = el.querySelector('.cete_header_meta')
      return el.scrollWidth <= el.clientWidth + 1 && meta.scrollWidth <= meta.clientWidth + 1
        && mode.getBoundingClientRect().right <= el.getBoundingClientRect().right
        && meta.firstElementChild.getBoundingClientRect().bottom > mode.getBoundingClientRect().top
    }), 'The mode picker must fit alongside the room chip at ' + width)
    await page.mouse.move(0, 0)
    await shell.locator('.cete_dispatch_tag').evaluateAll(tags => {
      if (tags.length !== 2 || tags.some(t => t.clientHeight > 35 || t.scrollWidth > t.clientWidth + 1)) throw Error('Broken review labels')
    })
    if (process.env.CETE_SHOTS) await shell.locator('.cete_composer').screenshot({ path:join(process.env.CETE_SHOTS,'review-'+width+'.png') })
  }
  await button.click()
  assert.equal(await input.inputValue(),draft+'\n验收命令：')
  assert.equal(await button.count(),0)
  assert.equal(await input.evaluate(el => el === document.activeElement), true)
  const file = shell.getByRole('button', { name: '添加交付文件' })
  const suite = shell.getByRole('button', { name: '添加回归测试' })
  await suite.waitFor()
  await input.fill('@小安 @阿远 核对支付去重\n验收命令：pnpm test')
  await file.waitFor()
  assert.equal(await suite.count(), 0)
  await file.click()
  assert.ok((await input.inputValue()).endsWith('\n交付文件：'))
  await page.keyboard.type('lib.cjs')
  assert.ok((await input.inputValue()).endsWith('\n交付文件：lib.cjs'))
  await suite.waitFor()
  await suite.click()
  assert.ok((await input.inputValue()).endsWith('\n交付文件：lib.cjs\n工程验收：'))
  assert.equal(await suite.count(), 0)
  await input.fill('@小安 @阿远 核对支付去重\nCheck command: unit\nDeliverable file: app.js')
  await suite.waitFor()
  assert.equal(await file.count(), 0)
  await input.fill('@小安 @阿远 核对支付去重\nCheck command: unit\nDeliverable file: app.js\nProject check: ci')
  assert.equal(await suite.count(), 0)
  assert.equal(await button.count(), 0)
  assert.deepEqual(errors,[])
  console.log('Review composer passed')
} finally { await browser.close() }
