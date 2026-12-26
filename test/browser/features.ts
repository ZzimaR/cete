import { openUtility } from './navigation.mjs'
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
  await page.getByRole('button', { name: 'Cete', exact: true }).first().click()
  const shell = page.locator('.cete_shell')
  const nav = shell.getByRole('navigation', { name: 'Cete 工作台' })
  const dialog = shell.getByRole('dialog')
  const suffix = Date.now().toString(36)
  const roleName = `复核鱼-${suffix}`
  await shell.getByTitle('新建智能体', { exact: true }).click()
  const editor = shell.locator('.cete_editor_modal')
  await editor.getByLabel('名称', { exact: true }).fill(roleName)
  await editor.getByRole('tab', { name: '系统提示词', exact: true }).click()
  await editor.getByLabel('系统提示词').fill('你负责短文复核。测试指令要求原样复述标记时，请只输出标记。')
  await editor.getByRole('button', { name: '创建智能体', exact: true }).click()
  await editor.waitFor({ state: 'hidden' })
  await shell.locator('.cete_header_title').getByText(roleName, { exact: true }).waitFor()
  await openUtility(shell, '定时任务')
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
  await nav.getByRole('button', { name: '查找会话' }).click()
  await dialog.getByRole('button', { name: '历史搜索' }).click()
  await dialog.getByRole('textbox', { name: '搜索消息正文' }).fill(marker)
  await dialog.getByRole('button', { name: '搜索', exact: true }).click()
  const promptHit = dialog.locator('.cete_workspace_result').filter({ hasText: `请原样输出测试标记 ${marker}。` })
  await promptHit.click()
  await dialog.getByRole('button', { name: '打开会话' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await shell.getByText(`请原样输出测试标记 ${marker}。`, { exact: true }).waitFor()
  await shell.locator('.cete_workspace_more summary').click()
  await nav.getByRole('button', { name: '记忆中心', exact: true }).click()
  await dialog.getByRole('button', { name: new RegExp(roleName) }).waitFor()
  console.log('Manual setup, scheduled execution, search, and memory UI passed')
} finally {
  await browser.close()
}
