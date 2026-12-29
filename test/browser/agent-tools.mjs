import { prepareCouncil } from './starter-fixture.mjs'
import { openUtility } from './navigation.mjs'
// Disposable DSH host only. Exercise tool discovery without starting a model turn.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const { CETE_WEB_URL, CETE_SHOTS, CETE_BROWSER_CHANNEL } = process.env
assert.ok(CETE_WEB_URL)
const browser = await chromium.launch(CETE_BROWSER_CHANNEL ? { channel: CETE_BROWSER_CHANNEL } : {})
const page = await browser.newPage({ locale: 'zh-CN', reducedMotion: 'reduce', viewport: { width: 1350, height: 900 } })
page.setDefaultTimeout(5500)
const shell = page.locator('.cete_shell')
const modal = shell.locator('.cete_workspace_modal')
const panel = modal.locator('.cete_subagent_guide')
let tools = [{ name: 'subagent', description: '委派一个独立任务' }, { name: 'read_file', description: '读取文件' }]
let roleId
let sent = false
async function inspect(name, expected) {
  await openUtility(shell, '使用指南')
  await shell.locator('.cete_guide').getByText('DSH 子智能体').click()
  await panel.getByText(expected, { exact: false }).first().waitFor()
  if (CETE_SHOTS) await modal.screenshot({ path: CETE_SHOTS + '/' + name + '.png', animations: 'disabled' })
}
try {
  await page.goto(CETE_WEB_URL)
  await page.getByRole('button', { name: /^(Continue|继续)$/ }).first().click({ timeout: 2500 }).catch(() => {})
  await prepareCouncil(page)
  await page.addLocatorHandler(page.locator('[role=presentation] > [aria-hidden=true]').first(), async backdrop => {
    const proceed = page.getByRole('button', { name: /^(Continue|继续)$/ }).first()
    if (await proceed.isVisible()) await proceed.click({ timeout: 600 }).catch(() => {})
    else await backdrop.click({ timeout: 600, position: { x: 4, y: 4 } }).catch(() => {})
  }, { noWaitAfter: true })
  await page.route('**/api/cete/send', route => { sent = true; return route.abort() })
  await page.route('**/api/cete/host-tools*', route => {
    roleId = new URL(route.request().url()).searchParams.get('botId')
    return route.fulfill({ json: { tools } })
  })
  await page.reload()
  await page.getByRole('button', { name: 'Cete', exact: true }).first().click()
  await shell.locator('.cete_item').filter({ hasText: 'Orca' }).first().click()
  await inspect('available', '发现工具')
  assert.equal(roleId, 'bot-researcher')
  await page.setViewportSize({ width: 320, height: 740 })
  await page.emulateMedia({ colorScheme: 'dark' })
  if (CETE_SHOTS) await modal.screenshot({ path: CETE_SHOTS + '/narrow.png', animations: 'disabled' })
  assert.ok(await panel.evaluate(node => node.scrollWidth <= node.clientWidth))
  await panel.locator('summary').click()
  assert.equal(await panel.getByText('填入示例').isVisible(), false)
  await panel.locator('summary').click()
  await page.setViewportSize({ width: 1350, height: 900 })
  await modal.getByRole('searchbox').fill('read')
  assert.equal(await modal.locator('.cete_host_tools strong').allTextContents().then(names => names.join()), 'read_file')
  await panel.getByText('填入示例').click()
  assert.match(await shell.locator('.cete_composer_input').inputValue(), /DSH 子智能体/)
  assert.equal(sent, false)
  await inspect('draft', '已有草稿')
  await modal.getByTitle('关闭', { exact: true }).click()
  tools = [{ name: 'subagent_fork', description: '分派任务', denied: true }]
  await inspect('denied', '当前智能体已禁用')
  assert.equal(await panel.getByText('填入示例').count(), 0)
  await modal.getByTitle('关闭', { exact: true }).click()
  tools = [{ name: 'other_subagent', description: 'not a delegation tool' }]
  await inspect('missing', '未发现子智能体工具')
  await modal.getByTitle('关闭', { exact: true }).click()
  tools = [{ name: 'subagent', description: '委派任务' }]
  await shell.locator('.cete_item').filter({ hasText: 'Moby' }).first().click()
  await inspect('chat-mode', '需使用 DSH 模型')
  assert.equal(await panel.getByText('填入示例').count(), 0)
  await modal.getByTitle('关闭', { exact: true }).click()
  await shell.locator('.cete_item').filter({ hasText: '鲸群议会' }).first().click()
  await inspect('room', '请在成员的单聊中查看')
  assert.equal(await panel.getByText('填入示例').count(), 0)
  assert.equal(sent, false)
  console.log('Subagent guidance passed')
} finally {
  await browser.close()
}
