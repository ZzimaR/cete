// End-to-end browser verification for Cete's unified Bots + Project Channels UX,
// Project Drawer (channel memory + workspace files), tabbed BotEditorModal,
// inline Bot/Room mention chips, custom dropdowns, and smooth collapsibles.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'

const url = process.env.CETE_WEB_URL
assert.ok(url, 'Set CETE_WEB_URL to a disposable, model-enabled DSH Web profile.')

const browser = await chromium.launch({
  ...(process.env.CETE_BROWSER_CHANNEL ? { channel: process.env.CETE_BROWSER_CHANNEL } : {}),
})

try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 860 }, locale: 'zh-CN', colorScheme: 'light' })
  page.setDefaultTimeout(20_000)
  const pageErrors: string[] = []
  page.on('pageerror', err => pageErrors.push(err.message))

  const hostMask = page.locator('[role=presentation] > [aria-hidden=true]').first()
  await page.addLocatorHandler(hostMask, async () => {
    const proceed = page.getByRole('button', { name: /^(Continue|继续)$/ }).first()
    if (await proceed.isVisible()) await proceed.click({ timeout: 600 }).catch(() => {})
    else await hostMask.click({ position: { x: 4, y: 4 } }).catch(() => {})
  }, { noWaitAfter: true })

  await page.goto(url)
  await page.getByRole('button', { name: /^(Continue|继续)$/ }).first().click({ timeout: 2500 }).catch(() => {})
  await page.getByRole('button', { name: 'Cete', exact: true }).first().click()

  const shell = page.locator('.cete_shell')
  await shell.waitFor({ state: 'visible' })

  // 1. Verify unified 2-section sidebar (Channels + DMs, no legacy RD/QA ticket button)
  const sectionTitles = await shell.locator('.cete_section_toggle > span:first-of-type').allTextContents()
  assert.deepEqual(sectionTitles, ['群组与频道', '私聊'], `Unexpected sidebar sections: ${JSON.stringify(sectionTitles)}`)
  assert.equal(await shell.locator('button[title="新建本地项目"]').count(), 0, 'Legacy RD/QA project button should be removed')

  const suffix = Date.now().toString(36)
  const botName = `记忆鱼-${suffix}`
  const projName = `频道项目-${suffix}`
  const roleSecret = `ROLE-MEM-${suffix.toUpperCase()}`
  const projSecret = `PROJ-MEM-${suffix.toUpperCase()}`

  // 2. Test tabbed BotEditorModal for creating a Bot with universal roleMemory & zero RD/QA cards
  await shell.locator('.cete_workspace_more summary').click()
  await shell.locator('.cete_new_btn').click()
  const editorModal = shell.locator('form.cete_editor_modal')
  await editorModal.waitFor({ state: 'visible' })
  const tabLabels = await editorModal.getByRole('tab').allTextContents()
  assert.ok(tabLabels.some(t => t.includes('基础与人设')), `Missing 基础与人设 tab: ${tabLabels}`)
  assert.ok(tabLabels.some(t => t.includes('模型与技能')), `Missing 模型与技能 tab: ${tabLabels}`)
  assert.ok(tabLabels.some(t => t.includes('高级设置')), `Missing 高级设置 tab: ${tabLabels}`)

  await editorModal.getByLabel('名称').fill(botName)
  await editorModal.getByLabel('简介').fill('端到端验证角色')
  await editorModal.getByRole('tab', { name: '系统提示词', exact: true }).click()
  await editorModal.getByLabel('系统提示词').fill('你是简洁的测试助手，按要求原样复述暗号。')

  await editorModal.getByRole('tab', { name: /高级设置/ }).click()
  assert.equal(await editorModal.getByText('自动项目交付角色').count(), 0, 'RD/QA role cards should be removed')
  await editorModal.getByRole('tab', { name: '角色记忆' }).click()
  await editorModal.getByRole('switch', { name: '启用长期说明' }).click()
  await editorModal.getByPlaceholder(/长期约束或规范/).fill(`你的角色记忆暗号是 ${roleSecret}`)
  await editorModal.getByRole('button', { name: '创建智能体' }).click()
  await editorModal.waitFor({ state: 'hidden' })

  // Fetch created bot ID via API to verify inline Bot mention chip later
  const createdBot = await page.evaluate(async (name) => {
    const res = await fetch('/api/cete/bots')
    const data = await res.json()
    return data.bots.find((b: { name: string }) => b.name === name)
  }, botName)
  assert.ok(createdBot?.id, 'Created bot must exist in /api/cete/bots')

  // 3. Create a Project Channel via the tabbed modal (Basic Info + Members & Collaboration)
  await shell.locator('button[title="新建群聊"]').click()
  await editorModal.waitFor({ state: 'visible' })
  await editorModal.getByLabel('名称').fill(projName)
  await editorModal.getByRole('tab', { name: /成员与协作/ }).click()
  await editorModal.locator('.cete_member_pick').filter({ hasText: botName }).click()
  await editorModal.getByRole('button', { name: '单轮' }).click()
  await editorModal.getByRole('tab', { name: '群聊记忆' }).click()
  await editorModal.getByLabel(/群备忘/).fill(`初始群备忘：${projSecret}`)
  await editorModal.getByRole('button', { name: '创建群聊' }).click()
  await editorModal.waitFor({ state: 'hidden' })

  // 4. Open ProjectDrawer, update channelMemory, verify workspace files listing
  await shell.getByRole('button', { name: '群聊面板' }).click()
  const drawer = shell.locator('.cete_proj_drawer')
  await drawer.waitFor({ state: 'visible' })
  const memBox = drawer.locator('textarea')
  assert.match(await memBox.inputValue(), new RegExp(projSecret))

  const updatedProjSecret = `PROJ-UPD-${suffix.toUpperCase()}`
  await memBox.fill(`项目暗号是 ${updatedProjSecret}，请原样复述。`)
  await drawer.getByRole('button', { name: '保存备忘' }).click()
  await drawer.getByText(/已保存/).waitFor()

  // Create a real file inside the project's managed workspace and refresh drawer file list
  const wsPath = (await drawer.locator('.cete_proj_drawer_path code').textContent())?.trim()
  assert.ok(wsPath && wsPath.includes('workspaces/rooms'), `Unexpected workspace path: ${wsPath}`)
  mkdirSync(wsPath, { recursive: true })
  const sampleFile = `e2e-${suffix}.txt`
  writeFileSync(join(wsPath, sampleFile), 'hello from e2e\n')
  await drawer.getByRole('button', { name: '刷新' }).click()
  await drawer.locator('.cete_proj_file_list').getByText(sampleFile).waitFor()

  // 5. Send a live message in the Project Channel verifying BOTH roleMemory + updated channelMemory
  //    AND inline Bot/Room mention chip rendering in Markdown!
  const input = shell.locator('.cete_composer_input')
  await input.fill(`请原样输出两项暗号以及字符 \`${createdBot.id}\`，用一行简短回答即可。`)
  await input.press('Enter')

  const stopBtn = shell.getByTitle('停止', { exact: true })
  await stopBtn.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {})
  await stopBtn.waitFor({ state: 'hidden', timeout: 120_000 })

  const latestReply = shell.locator('.cete_turn[data-role="bot"]').last()
  const replyText = await latestReply.innerText()
  assert.ok(replyText.includes(roleSecret), `Expected roleMemory (${roleSecret}) in reply: ${replyText}`)
  assert.ok(replyText.includes(updatedProjSecret), `Expected channelMemory (${updatedProjSecret}) in reply: ${replyText}`)

  // Verify inline bot ID was rendered as an interactive Avatar + Name chip (not raw bot-xxx code)
  const botChip = latestReply.locator('.cete_md_bot_chip').filter({ hasText: botName }).first()
  await botChip.waitFor({ state: 'visible' })
  await botChip.click()
  await shell.locator('.cete_header_title').getByText(botName, { exact: true }).waitFor()

  // 6. Verify ConfigPage SmoothCollapse and removal of RD/QA max returns/stages fields
  await shell.getByRole('button', { name: '设置' }).click()
  const settingsModal = shell.locator('.cete_settings_modal')
  await settingsModal.waitFor({ state: 'visible' })
  await settingsModal.getByRole('tab', { name: '通用设置' }).click()
  const collapseBtn = settingsModal.getByRole('button', { name: '高级参数' })
  await collapseBtn.click()
  assert.equal(await collapseBtn.getAttribute('aria-expanded'), 'true')
  assert.equal(await settingsModal.getByText('项目默认最大复核退回').count(), 0, 'Legacy QA return setting should be removed')
  await settingsModal.getByRole('button', { name: '关闭' }).click()
  await settingsModal.waitFor({ state: 'hidden' })

  // 7. Verify Memory panel lists both roleMemory and channelMemory
  const nav = shell.getByRole('navigation', { name: 'Cete 工作台' })
  await nav.getByLabel('更多工作台工具').click()
  await nav.getByRole('button', { name: '记忆', exact: true }).click()
  const memDialog = shell.getByRole('dialog')
  await memDialog.getByText('角色记忆（单聊与群聊均生效）').waitFor()
  await memDialog.getByText('群备忘（群聊共享记忆）').waitFor()
  await memDialog.getByRole('button', { name: new RegExp(botName) }).waitFor()
  await memDialog.getByRole('button', { name: new RegExp(projName) }).waitFor()
  await memDialog.getByRole('button', { name: '关闭', exact: true }).click()

  assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join('; ')}`)
  console.log('Unified Bots + Project Channels, Project Drawer, live memory injection, inline bot chips, tabs, and smooth collapse E2E passed!')
} finally {
  await browser.close()
}
