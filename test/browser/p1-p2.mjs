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
    else await hostMask.click({ position: { x: 4, y: 4 } })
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
  await page.route('**/api/cete/send', async route => {
    const body = route.request().postDataJSON()
    sendCalls.push(body)
    const userMsg = { id: `u-${sendCalls.length + 1}`, seq: 10 + sendCalls.length * 2, role: 'user', text: body.text, timestampMs: Date.now(), status: 'done' }
    const botMsg = { id: `b-${sendCalls.length + 1}`, seq: 11 + sendCalls.length * 2, role: 'bot', senderId: moby.id, senderName: 'Moby', text: `Reply to: ${body.text}`, timestampMs: Date.now(), status: 'done' }
    mobyMessages = [...mobyMessages, userMsg, botMsg]
    const sse = [
      `data: ${JSON.stringify({ type: 'run-start', runId: 'r1', botId: moby.id, userMessage: userMsg })}\n\n`,
      `data: ${JSON.stringify({ type: 'bot-done', runId: 'r1', botId: moby.id, message: botMsg })}\n\n`,
      `data: ${JSON.stringify({ type: 'run-done', runId: 'r1', replies: [botMsg] })}\n\n`,
    ].join('')
    await route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: sse })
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
  await shell.locator('.cete_mode_pill').getByText('总管', { exact: true }).waitFor()

  // 3. Configure per-role deniedTools on Agent bot Orca (inside folded Advanced section)
  await shell.locator('.cete_item').filter({ has: page.getByText('Orca', { exact: true }) }).click()
  await shell.getByLabel('更多会话操作').click()
  await shell.locator('.cete_header_more').getByRole('button', { name: '编辑', exact: true }).click()
  await shell.getByText('高级与项目选项', { exact: true }).click()
  const deniedInput = shell.getByPlaceholder(/逗号分隔工具名/)
  await deniedInput.fill('bash, write')
  await shell.getByRole('button', { name: '保存', exact: true }).click()
  // Re-open editor to verify persistence (auto-opens details when deniedTools is populated)
  await shell.getByLabel('更多会话操作').click()
  await shell.locator('.cete_header_more').getByRole('button', { name: '编辑', exact: true }).click()
  assert.equal(await shell.getByPlaceholder(/逗号分隔工具名/).inputValue(), 'bash, write')
  await shell.getByRole('button', { name: '取消', exact: true }).click()

  // 4. Cron Schedule creation & removal via built-in ConfirmDialog
  const nav = shell.getByRole('navigation', { name: 'Cete 工作台' })
  await nav.getByRole('button', { name: '定时任务', exact: true }).click()
  const schedDialog = shell.getByRole('dialog')
  await schedDialog.getByLabel('任务名称').fill('早报定时')
  await schedDialog.getByLabel('目标会话').selectOption(moby.id)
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

  // 5. Project creation modal: One-click RD + QA creation + project removal via built-in ConfirmDialog
  await shell.getByTitle('新建本地项目').click()
  const quickPairBtn = shell.getByRole('button', { name: '一键创建默认 RD + QA 角色', exact: true })
  await quickPairBtn.waitFor()
  await quickPairBtn.click()
  await quickPairBtn.waitFor({ state: 'detached' })

  await shell.getByLabel('项目名称').fill('E2E 演示项目')
  await shell.getByLabel(/目标（Goal）/).fill('生成一个 hello.txt 文件')
  await shell.locator('summary').filter({ hasText: '高级交付与验收选项' }).click()
  await shell.getByLabel(/验收标准/).fill('hello.txt 存在且非空')
  await shell.getByRole('button', { name: '创建并入队', exact: true }).click()
  await shell.locator('.cete_header_title').getByText('E2E 演示项目', { exact: true }).waitFor()

  // Stop/Pause if running, then remove project record via alertdialog
  const stopBtn = shell.getByRole('button', { name: '停止', exact: true })
  if (await stopBtn.isVisible().catch(() => false)) {
    await stopBtn.click()
    await page.waitForTimeout(300)
  }
  await shell.getByRole('button', { name: '移除记录', exact: true }).click()
  const projConfirm = shell.getByRole('alertdialog')
  await projConfirm.waitFor()
  await projConfirm.getByRole('button', { name: '确认移除', exact: true }).click()
  await projConfirm.waitFor({ state: 'hidden' })

  // 6. Settings Skills Hub: one-click install template, Storage cleanup tab, and /skill slash menu in composer
  await shell.getByTitle('打开 Cete 设置').click()
  const settingsDialog = shell.getByRole('dialog')
  await settingsDialog.waitFor()
  // Confirm RD/QA section is gone from Settings
  assert.equal(await settingsDialog.getByText('项目角色能力与私有记忆').count(), 0, 'Global RD/QA section must be removed from Settings')
  // One-click install the deep-research skill template
  const researchCard = settingsDialog.locator('.cete_skill_card').filter({ hasText: '深度调研' })
  await researchCard.getByRole('button', { name: '安装', exact: true }).click()
  await researchCard.getByText('已安装', { exact: true }).waitFor()
  // Switch to Storage tab and test attachment cleanup via alertdialog
  await settingsDialog.getByRole('tab', { name: /存储与诊断/ }).click()
  await settingsDialog.getByRole('button', { name: '清理附件', exact: true }).click()
  const cleanConfirm = shell.getByRole('alertdialog')
  await cleanConfirm.waitFor()
  await cleanConfirm.getByRole('button', { name: '确认清理附件', exact: true }).click()
  await cleanConfirm.waitFor({ state: 'hidden' })
  await settingsDialog.getByText(/已清理/).waitFor()
  await settingsDialog.getByRole('button', { name: '返回工作台' }).click()

  // Test /skill slash menu in chat composer
  await shell.locator('.cete_item').filter({ has: page.getByText('Moby', { exact: true }) }).click()
  const composer = shell.locator('.cete_composer_input')
  await composer.fill('/深度')
  await shell.getByRole('listbox', { name: '快捷技能' }).getByText('/深度调研', { exact: true }).waitFor()
  await composer.press('Enter')
  assert.ok((await composer.inputValue()).includes('请按技能「深度调研」执行'), 'Selecting /skill must populate composer')
  await composer.fill('')

  // 7. Test message queuing during an active run
  let releaseFirstRun
  const firstRunGate = new Promise(resolve => { releaseFirstRun = resolve })
  let holdFirst = true
  await page.unroute('**/api/cete/send')
  const queuedSendTexts = []
  await page.route('**/api/cete/send', async route => {
    const body = route.request().postDataJSON()
    queuedSendTexts.push(body.text)
    if (holdFirst) {
      holdFirst = false
      await firstRunGate
    }
    const userMsg = { id: `qu-${queuedSendTexts.length}`, seq: 50 + queuedSendTexts.length * 2, role: 'user', text: body.text, timestampMs: Date.now(), status: 'done' }
    const botMsg = { id: `qb-${queuedSendTexts.length}`, seq: 51 + queuedSendTexts.length * 2, role: 'bot', senderId: moby.id, senderName: 'Moby', text: `Done: ${body.text}`, timestampMs: Date.now(), status: 'done' }
    mobyMessages = [...mobyMessages, userMsg, botMsg]
    const sse = [
      `data: ${JSON.stringify({ type: 'run-start', runId: `qr-${queuedSendTexts.length}`, botId: moby.id, userMessage: userMsg })}\n\n`,
      `data: ${JSON.stringify({ type: 'bot-done', runId: `qr-${queuedSendTexts.length}`, botId: moby.id, message: botMsg })}\n\n`,
      `data: ${JSON.stringify({ type: 'run-done', runId: `qr-${queuedSendTexts.length}`, replies: [botMsg] })}\n\n`,
    ].join('')
    await route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: sse })
  })

  await composer.fill('First inflight message')
  await composer.press('Enter')
  await shell.getByTitle('停止', { exact: true }).waitFor()
  await composer.fill('Second queued message')
  await composer.press('Enter')
  await shell.locator('.cete_queue_bar').getByText('Second queued message', { exact: true }).waitFor()
  releaseFirstRun()
  await shell.getByText('Done: Second queued message', { exact: true }).waitFor()
  assert.deepEqual(queuedSendTexts, ['First inflight message', 'Second queued message'])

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

  assert.equal(nativeDialogFired, false, 'Zero native window.confirm dialogs should ever fire')
  assert.deepEqual(errors, [], `Unexpected page errors: ${errors.join('; ')}`)
  console.log('P1 + P2 comprehensive browser E2E checks passed!')
} finally {
  await browser.close()
}
