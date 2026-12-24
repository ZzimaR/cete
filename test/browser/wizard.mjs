// Use a disposable DSH profile. Only model generation is stubbed.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url = process.env.CETE_WEB_URL
assert.ok(url, 'Set CETE_WEB_URL to a disposable DSH Web profile.')
const browser = await chromium.launch({
  ...(process.env.CETE_BROWSER_CHANNEL ? { channel: process.env.CETE_BROWSER_CHANNEL } : {}),
})
const suffix = Date.now().toString(36)
const roomName = `管家验收-${suffix}`

try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 860 }, locale: 'zh-CN', colorScheme: 'dark', reducedMotion: 'reduce' })
  page.setDefaultTimeout(15_000)
  const pageErrors = []
  page.on('pageerror', error => pageErrors.push(error.message))
  const hostMask = page.locator('[role=presentation] > [aria-hidden=true]').first()
  await page.addLocatorHandler(hostMask, async () => {
    const proceed = page.getByRole('button', { name: /^(Continue|继续)$/ }).first()
    if (await proceed.isVisible()) await proceed.click({ timeout: 600 }).catch(() => {})
    else await hostMask.click({ timeout: 600, position: { x: 4, y: 4 } }).catch(() => {})
  }, { noWaitAfter: true })
  await page.goto(url)
  await page.getByRole('button', { name: /^(Continue|继续)$/ }).first().click({ timeout: 2500 }).catch(() => {})
  await page.getByRole('button', { name: 'Cete', exact: true }).first().click()

  const shell = page.locator('.cete_shell')
  const nav = shell.getByRole('navigation', { name: 'Cete 工作台' })
  const getBots = () => page.evaluate(async () => {
    const response = await fetch('/api/cete/bots')
    if (!response.ok) throw new Error(`Roster HTTP ${response.status}`)
    return (await response.json()).bots
  })
  const wizard = shell.locator('.cete_wizard')
  const button = name => wizard.getByRole('button', { name, exact: true })
  const open = async () => {
    await nav.getByRole('button', { name: /Cete 管家/ }).click()
    await shell.getByRole('button', { name: '创建向导' }).click()
  }
  await open()
  const initial = await getBots()
  await button('协作团队').click()
  const regression = wizard.locator('.cete_wizard_cards button').filter({ hasText: '回归排查组' })
  await regression.getByText('新增 3 位助手').waitFor()
  await regression.getByText('智能协作 · 复现测试 · 开发 · 独立复核').waitFor()
  await regression.click()
  assert.equal(await wizard.getByLabel('协作模式').inputValue(), 'relay')
  assert.match(await wizard.getByLabel('长期职责').inputValue(), /最小复现/)
  assert.match(await wizard.getByLabel('项目约定').inputValue(), /修复前后/)
  const roles = wizard.getByRole('group', { name: '成员分工' })
  await roles.getByRole('button', { name: /复核鱼/ }).click()
  assert.match(await wizard.getByLabel('长期职责').inputValue(), /独立复算/)
  await roles.getByText(/独立核查原始交付物/).waitFor()
  await wizard.getByLabel('工作模式').selectOption('chat')
  await roles.getByRole('button', { name: /复核鱼.*仅对话/ }).waitFor()
  await wizard.getByLabel('协作模式').selectOption('coordinator')
  await wizard.getByText(/首位成员派工/).waitFor()
  await button('重新选择').click()
  assert.equal((await getBots()).length, initial.length)
  await wizard.getByText('科研分析组', { exact: true }).click()
  await wizard.getByLabel('群聊名称').fill(roomName)
  await wizard.getByLabel('项目约定').fill('复算时保留原始数据和缺失值标记。')
  await wizard.getByLabel('添加成员').selectOption('editor')
  assert.match(await wizard.getByLabel('长期职责').inputValue(), /读者/)
  await button('移除此成员').click()
  await wizard.getByRole('button', { name: /分析鱼/ }).click()
  await wizard.getByLabel('助手名称').fill(initial[0].name)
  assert.ok(await button('确认创建').isDisabled())
  const analystName = '复算-' + suffix
  await wizard.getByLabel('助手名称').fill(analystName)
  await wizard.getByLabel('长期职责').fill('按月复算，提供计算依据和反例。')
  await button('设为总管').click()
  assert.equal((await getBots()).length, initial.length)
  await button('确认创建').click()
  await wizard.waitFor({ state: 'hidden' })
  await shell.locator('.cete_header_title').getByText(roomName, { exact: true }).waitFor()
  const saved = await getBots()
  const room = saved.find(bot => bot.name === roomName)
  assert.equal(saved.length, initial.length + 5)
  assert.equal(room.roomMode, 'coordinator')
  assert.match(room.channelMemory, /原始数据/)
  const analyst = saved.find(bot => bot.id === room.memberIds[0])
  assert.equal(analyst.name, analystName)
  assert.match(analyst.systemPrompt, /按月复算/)
  await page.route('**/api/cete/team-draft', async route => {
    assert.equal(route.request().postDataJSON().singleRole, true)
    await route.fulfill({ json: { ok: true, draft: { name: '', description: '', roles: [
      { name: analystName, mode: 'chat', description: '稿件核对', systemPrompt: '校对文稿，标明来源。' },
    ] } } })
  })
  await open()
  await page.setViewportSize({ width: 390, height: 780 })
  await wizard.getByLabel('创建需求').fill('需要一个稿件核对助手')
  await button('生成草稿').click()
  await wizard.getByLabel('长期职责').waitFor()
  assert.notEqual(await wizard.getByLabel('助手名称').inputValue(), analystName)
  assert.ok(await wizard.evaluate(el => el.scrollWidth <= el.clientWidth))
  await button('取消').click()
  assert.equal((await getBots()).length, saved.length)
  await page.setViewportSize({ width: 1360, height: 860 })
  await shell.getByText(analystName, { exact: true }).click()
  await shell.locator('.cete_header_more summary').click()
  await shell.locator('.cete_header_more').getByRole('button', { name: '编辑', exact: true }).click()
  const editor = shell.locator('.cete_editor_modal')
  await editor.getByRole('tab', { name: '系统提示词' }).click()
  const field = editor.getByRole('textbox', { name: '系统提示词' })
  await editor.getByLabel('职责模板').selectOption('reviewer')
  assert.equal(await field.inputValue(), analyst.systemPrompt)
  await editor.getByRole('button', { name: '替换提示词' }).click()
  assert.match(await field.inputValue(), /不修改文件/)
  await editor.getByRole('button', { name: '撤销替换' }).click()
  assert.equal(await field.inputValue(), analyst.systemPrompt)
  assert.deepEqual(pageErrors, [])
  console.log('Butler wizard passed')
} finally {
  await browser.close()
}
