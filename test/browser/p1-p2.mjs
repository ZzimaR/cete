import { openUtility } from './navigation.mjs'
// Comprehensive Browser E2E suite for P1 + P2 features & edge cases.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url = process.env.CETE_WEB_URL
assert.ok(url, 'Set CETE_WEB_URL to a disposable DSH Web profile with Cete installed.')

const browser = await chromium.launch({
  ...(process.env.CETE_BROWSER_CHANNEL ? { channel: process.env.CETE_BROWSER_CHANNEL } : {}),
})

try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 850 }, locale: 'zh-CN' })
  page.setDefaultTimeout(12_000)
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
    else if (await hostMask.evaluate(mask => document.elementFromPoint(4, 4) === mask)) {
      await hostMask.click({ position: { x: 4, y: 4 } })
    }
  }, { noWaitAfter: true })

  const bots = await page.evaluate(async () => (await (await fetch('/api/cete/bots')).json()).bots)
  const moby = bots.find(b => b.name === 'Moby')
  const orca = bots.find(b => b.name === 'Orca')
  const room = bots.find(b => b.name === '鲸群议会')
  assert.ok(moby && orca && room, 'Seeded bots Moby, Orca, and room must exist')

  // Mock Moby messages + delete + send to test Edit & Resend, Regenerate, Single Delete, and Task-list Markdown
  let mobyMessages = [
    { id: 'u1', seq: 1, role: 'user', text: 'Original prompt', timestampMs: 1000, status: 'done' },
    { id: 'b1', seq: 2, role: 'bot', senderId: moby.id, senderName: 'Moby', text: '- [x] Done item\n- [ ] Pending item', timestampMs: 2000, status: 'done' },
  ]
  const deleteCalls = []
  const sendCalls = []

  await page.route('**/api/cete/messages?*', async route => {
    const q = new URL(route.request().url()).searchParams
    if (q.get('botId') === moby.id) {
      await route.fulfill({ json: { ok: true, hasMore: false, messages: mobyMessages } })
    } else {
      await route.continue()
    }
  })
  await page.route('**/api/cete/messages-delete', async route => {
    const body = route.request().postDataJSON()
    deleteCalls.push(body)
    if (body.botId === moby.id) {
      const idx = mobyMessages.findIndex(m => m.id === body.messageId)
      if (idx >= 0) {
        mobyMessages = body.truncateAfter ? mobyMessages.slice(0, idx) : mobyMessages.filter(m => m.id !== body.messageId)
      }
    }
    await route.fulfill({ json: { ok: true, deletedCount: 1, remaining: mobyMessages.length } })
  })
  await page.route('**/api/cete/outbox?*', async route => {
    if (route.request().method() === 'GET') return route.continue()
    const body = route.request().postDataJSON()
    sendCalls.push(body)
    const userMsg = { id: `u-${sendCalls.length + 1}`, seq: 10 + sendCalls.length * 2, role: 'user', text: body.text, timestampMs: Date.now(), status: 'done' }
    const botMsg = { id: `b-${sendCalls.length + 1}`, seq: 11 + sendCalls.length * 2, role: 'bot', senderId: moby.id, senderName: 'Moby', text: `Reply to: ${body.text}`, timestampMs: Date.now(), status: 'done' }
    mobyMessages = [...mobyMessages, userMsg, botMsg]
    await route.fulfill({ json: { queued: [], revision: sendCalls.length } })
  })

  await page.getByRole('button', { name: 'Cete', exact: true }).first().click()
  const shell = page.locator('.cete_shell')
  await shell.waitFor()

  // 1. Task-list markdown rendering + Edit & Resend + Regenerate + Single Delete on Moby
  await shell.locator('.cete_item').filter({ has: page.getByText('Moby', { exact: true }) }).click()
  await shell.getByText('Done item', { exact: true }).waitFor()
  assert.equal(await shell.locator('.cete_md_task input[type="checkbox"]').count(), 2, 'Markdown task list checkboxes must render')

  // Regenerate bot message b1
  await shell.getByRole('button', { name: '重新生成' }).first().click()
  await shell.getByText('Reply to: Original prompt', { exact: true }).waitFor()
  assert.equal(deleteCalls.length, 1)
  assert.equal(deleteCalls[0].truncateAfter, true)
  assert.equal(sendCalls[0].text, 'Original prompt')

  // Edit & Resend user message
  await shell.getByRole('button', { name: '编辑并重发' }).first().click()
  const editBox = shell.locator('.cete_edit_inline textarea')
  await editBox.fill('Updated prompt')
  await shell.getByRole('button', { name: '保存并重发', exact: true }).click()
  await shell.getByText('Reply to: Updated prompt', { exact: true }).waitFor()
  assert.equal(sendCalls[1].text, 'Updated prompt')

  // Delete single bot message
  await shell.getByRole('button', { name: '删除消息' }).last().click()
  await shell.getByText('Reply to: Updated prompt', { exact: true }).waitFor({ state: 'detached' })
  assert.equal(deleteCalls.at(-1).truncateAfter, false)

  // 2. Switch Room Mode to Coordinator
  await shell.locator('.cete_item').filter({ has: page.getByText(room.name, { exact: true }) }).click()
  await shell.getByTitle('切换团队协作模式').click()
  await shell.getByRole('button', { name: /总管统筹/ }).click()
  await shell.locator('.cete_mode_pill[data-mode="coordinator"]').filter({ hasText: '总管' }).waitFor()

  // 3. Configure per-role deniedTools on Agent bot Orca (inside folded Advanced section)
  await shell.locator('.cete_item').filter({ has: page.getByText('Orca', { exact: true }) }).click()
  await shell.getByLabel('更多会话操作').click()
  await shell.locator('.cete_header_more').getByRole('button', { name: '编辑', exact: true }).click()
  await shell.getByRole('tab', { name: /高级设置/ }).click()
  const restrictions = [/\(bash\)/, /\(write\)/].map(name => shell.getByRole('button', { name }))
  for (const chip of restrictions) {
    if (await chip.getAttribute('aria-pressed') !== 'true') await chip.click()
  }
  await shell.getByRole('button', { name: '保存', exact: true }).click()
  // Re-open the editor and verify the saved tool restrictions.
  await shell.getByLabel('更多会话操作').click()
  await shell.locator('.cete_header_more').getByRole('button', { name: '编辑', exact: true }).click()
  await shell.getByRole('tab', { name: /高级设置/ }).click()
  for (const chip of restrictions) assert.equal(await chip.getAttribute('aria-pressed'), 'true')
  await shell.getByRole('button', { name: '取消', exact: true }).click()

  // 4. Cron Schedule creation & removal via built-in ConfirmDialog
  const nav = shell.getByRole('navigation', { name: 'Cete 工作台' })
  await openUtility(shell, '定时任务')
  const schedDialog = shell.getByRole('dialog')
  await schedDialog.getByLabel('任务名称').fill('早报定时')
  await schedDialog.getByRole('button', { name: '目标会话' }).click()
  await schedDialog.getByRole('option', { name: /^Moby/ }).click()
  await schedDialog.getByLabel('任务内容').fill('生成每日简报')
  await schedDialog.getByLabel(/Cron 表达式/).fill('0 9 * * *')
  await schedDialog.getByLabel('启用定时执行').uncheck()
  await schedDialog.getByRole('button', { name: '创建定时任务', exact: true }).click()
  await schedDialog.getByText('早报定时 · Cron 0 9 * * *', { exact: true }).waitFor()
  await schedDialog.getByRole('button', { name: '移除', exact: true }).click()
  const schedConfirm = shell.getByRole('alertdialog')
  await schedConfirm.waitFor()
  await schedConfirm.getByRole('button', { name: '确认移除', exact: true }).click()
  await schedDialog.getByText('早报定时 · Cron 0 9 * * *', { exact: true }).waitFor({ state: 'detached' })
  await schedDialog.getByRole('button', { name: '关闭' }).click()

  // 5. Install a skill template and clean the attachment cache from Settings.
  await shell.getByTitle('打开 Cete 设置').click()
  const settingsDialog = shell.getByRole('dialog')
  await settingsDialog.waitFor()
  await settingsDialog.getByRole('tab', { name: '技能中心', exact: true }).click()
  // Confirm RD/QA section is gone from Settings
  assert.equal(await settingsDialog.getByText('项目角色能力与私有记忆').count(), 0, 'Global RD/QA section must be removed from Settings')
  // One-click install the deep-research skill template
  const researchCard = settingsDialog.locator('.cete_skill_card').filter({ hasText: '深度调研' })
  const installed = researchCard.getByText('已添加', { exact: true })
  const install = researchCard.getByRole('button', { name: '添加到技能库', exact: true })
  await installed.or(install).first().waitFor()
  if (!await installed.isVisible()) await install.click()
  await installed.waitFor()
  // Switch to Storage tab and test attachment cleanup via alertdialog
  await settingsDialog.getByRole('tab', { name: /存储与诊断/ }).click()
  await settingsDialog.getByRole('button', { name: '清理附件', exact: true }).click()
  const cleanConfirm = shell.getByRole('alertdialog')
  await cleanConfirm.waitFor()
  await cleanConfirm.getByRole('button', { name: '确认清理附件', exact: true }).click()
  await cleanConfirm.waitFor({ state: 'hidden' })
  await settingsDialog.getByText(/已清理/).waitFor()
  await settingsDialog.getByRole('button', { name: '返回工作台' }).click()

  // Queue a room message with an explicit skill and background dispatch.
  await shell.locator('.cete_item').filter({ has: page.getByText(room.name, { exact: true }) }).click()
  const composer = shell.locator('.cete_composer_input')
  await page.unroute('**/api/cete/outbox?*')
  const queuedSends = []
  await page.route('**/api/cete/outbox?*', async route => {
    if (new URL(route.request().url()).searchParams.get('botId') !== room.id) return route.continue()
    if (route.request().method() === 'POST') queuedSends.push(route.request().postDataJSON())
    await route.fulfill({ json: {
      revision: queuedSends.length,
      active: queuedSends.length ? { id: queuedSends[0].id, local: false } : undefined,
      queued: queuedSends.slice(1).map(item => ({ ...item, fileNames: [] })),
    } })
  })

  await composer.fill('First inflight message')
  await composer.press('Enter')
  await shell.getByTitle('停止', { exact: true }).waitFor()
  await composer.fill('/深度')
  await shell.getByRole('listbox', { name: '快捷技能' }).getByText('/深度调研', { exact: true }).waitFor()
  await composer.press('Enter')
  await shell.getByRole('button', { name: '消息工具' }).click()
  await shell.getByRole('button', { name: /后台并行/ }).click()
  await composer.fill('Second queued message')
  await composer.press('Enter')
  await shell.locator('.cete_queue_bar').getByText('Second queued message', { exact: true }).waitFor()
  await page.unroute('**/api/cete/outbox?*')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  assert.equal(queuedSends[1].dispatchMode, 'parallel')
  assert.equal(queuedSends[1].explicitSkillIds.length, 1)
  assert.deepEqual(queuedSends.map(body => body.text), ['First inflight message', 'Second queued message'])

  // 8. Delete dialog inside BotEditorModal: toggling workspace cleanup checkbox must NOT close modal
  await shell.locator('.cete_item').filter({ has: page.getByText(room.name, { exact: true }) }).click()
  await shell.getByLabel('更多会话操作').click()
  await shell.locator('.cete_header_more').getByRole('button', { name: '编辑', exact: true }).click()
  await shell.getByRole('button', { name: '删除', exact: true }).click()
  const delConfirm = shell.getByRole('alertdialog')
  await delConfirm.waitFor()
  const wsCheckbox = delConfirm.getByRole('checkbox')
  assert.equal(await wsCheckbox.isChecked(), false, 'Workspace cleanup checkbox must default to unchecked')
  await wsCheckbox.click()
  assert.equal(await wsCheckbox.isChecked(), true, 'Clicking checkbox must check it without closing the modal')
  assert.equal(await delConfirm.isVisible(), true, 'ConfirmDialog must remain open after checking checkbox')
  await delConfirm.getByRole('button', { name: '取消', exact: true }).click()
  await delConfirm.waitFor({ state: 'hidden' })
  await shell.getByRole('button', { name: '取消', exact: true }).click()

  // Updating the sidebar counts must not restart the inbox's initial fetch.
  let inboxLoads = 0
  await page.route('**/api/cete/inbox?*', route => {
    inboxLoads++
    return route.fulfill({ json: { ok: true, items: [], unreadCount: 0 } })
  })
  await page.route('**/api/cete/tasks?*', route => route.fulfill({ json: { ok: true, tasks: [], activeCount: 0 } }))
  await shell.locator('.cete_workspace_more summary').click()
  await shell.getByRole('button', { name: '任务与收件箱' }).click()
  await shell.getByText(/收件箱为空/).waitFor()
  await shell.getByText('任务中心', { exact: true }).click()
  await shell.getByRole('tab', { name: '收件箱', exact: true }).click()
  await shell.getByText(/收件箱为空/).waitFor()
  assert.equal(inboxLoads, 1)

  assert.equal(nativeDialogFired, false, 'Zero native window.confirm dialogs should ever fire')
  assert.deepEqual(errors, [], `Unexpected page errors: ${errors.join('; ')}`)
  console.log('P1 + P2 comprehensive browser E2E checks passed!')
} finally {
  await browser.close()
}
