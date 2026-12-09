// This optional live test sends benign sample tasks to the model configured in a disposable DSH profile.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url = process.env.CETE_WEB_URL
assert.ok(url, 'Set CETE_WEB_URL to a disposable, model-enabled DSH Web profile.')
const browser = await chromium.launch({
  ...(process.env.CETE_BROWSER_CHANNEL ? { channel: process.env.CETE_BROWSER_CHANNEL } : {}),
})
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' })
  page.setDefaultTimeout(15_000)
  await page.goto(url)
  await page.getByRole('button', { name: /^(Continue|继续)$/ }).first().click({ timeout: 2500 }).catch(() => {})
  const mask = page.locator('[role=presentation] > [aria-hidden=true]').first()
  if (await mask.isVisible()) await mask.click({ position: { x: 4, y: 4 } })
  await page.getByRole('button', { name: /^(鲸集|Cete)$/ }).first().click()
  const shell = page.locator('.cete_shell')
  const nav = shell.getByRole('navigation', { name: '鲸集工作台' })
  const dialog = shell.getByRole('dialog')
  const suffix = Date.now().toString(36)
  await nav.getByRole('button', { name: '模板与草稿' }).click()
  await dialog.getByRole('button', { name: '软件交付团队' }).click()
  await dialog.getByLabel('团队名称（留空只创建角色）').fill(`工程组-${suffix}`)
  assert.equal(await dialog.getByRole('group').count(), 2)
  await dialog.getByRole('button', { name: '关闭' }).click()
  await nav.getByRole('button', { name: '模板与草稿' }).click()
  await dialog.getByLabel('用自然语言描述你需要的角色').fill('创建一个只负责短文风格复核的 Chat 角色，请用简短的中文说明职责。')
  await dialog.getByLabel('只生成一个角色').check()
  await dialog.getByRole('button', { name: '生成草稿' }).click()
  const role = dialog.getByRole('group', { name: '角色 1' })
  const roleName = `复核鱼-${suffix}`
  await role.getByLabel('名称').fill(roleName, { timeout: 90_000 })
  assert.ok(await role.getByLabel('角色说明').inputValue())
  await dialog.getByRole('button', { name: '确认创建' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await shell.locator('.cete_header_title').getByText(roleName, { exact: true }).waitFor()
  await nav.getByRole('button', { name: '定时任务' }).click()
  const taskName = `回归试跑-${suffix}`
  const marker = `CETE-SEARCH-${suffix}`
  await dialog.getByLabel('任务名称').fill(taskName)
  await dialog.getByRole('button', { name: '目标会话' }).click()
  await dialog.getByRole('option', { name: new RegExp(roleName) }).click()
  await dialog.getByLabel('任务内容').fill(`请原样输出测试标记 ${marker}。`)
  await dialog.getByLabel('启用定时执行').uncheck()
  await dialog.getByRole('button', { name: '创建定时任务' }).click()
  const task = dialog.locator('.cete_cfg_card').filter({ has: page.getByText(taskName, { exact: true }) })
  await task.getByRole('button', { name: '现在运行' }).click()
  await dialog.getByText(`${taskName} · 已完成`, { exact: true }).waitFor({ timeout: 120_000 })
  await dialog.getByRole('button', { name: '关闭' }).click()
  await nav.getByRole('button', { name: '历史搜索' }).click()
  await dialog.getByRole('textbox', { name: '搜索消息正文' }).fill(marker)
  await dialog.getByRole('button', { name: '搜索', exact: true }).click()
  const promptHit = dialog.locator('.cete_workspace_result').filter({ hasText: `请原样输出测试标记 ${marker}。` })
  await promptHit.click()
  await dialog.getByRole('button', { name: '打开会话' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await shell.getByText(`请原样输出测试标记 ${marker}。`, { exact: true }).waitFor()
  await nav.getByRole('button', { name: '记忆', exact: true }).click()
  await dialog.getByRole('button', { name: new RegExp(roleName) }).waitFor()
  console.log('Natural-language draft, scheduled execution, search, and memory UI passed')
} finally {
  await browser.close()
}
