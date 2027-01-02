// Message actions, schedules, skill templates, attachments cleanup, queued sends and deletion.
import { openSettings, openSkills, openUtility } from './navigation.mjs'
import assert from 'node:assert/strict'
import { addCouncil, openApp } from './app.mjs'

const { page, connect, close } = await openApp({ width: 1360, height: 850 })
try {
  page.setDefaultTimeout(12_000)
  const errors = []
  let nativeDialogFired = false
  page.on('pageerror', err => errors.push(err.message))
  page.on('dialog', async dialog => {
    nativeDialogFired = true
    await dialog.dismiss()
  })

  await connect()
  await addCouncil(page)

  const bots = await page.evaluate(async () => (await (await fetch('/api/cete/bots')).json()).bots)
  const moby = bots.find(b => b.name === 'Moby')
  const orca = bots.find(b => b.name === 'Orca')
  const room = bots.find(b => b.name === '鲸群议会')
  assert.ok(moby && orca && room, 'Council fixture must include Moby, Orca and the room')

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

  await page.reload()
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

  // 2. Keep room configuration out of the header
  await shell.locator('.cete_item').filter({ has: page.getByText(room.name, { exact: true }) }).click()
  assert.equal(await shell.getByTitle('切换协作模式').count(), 0)
  assert.equal(await shell.locator('.cete_mode_pill').count(), 0)

  // 3. Configure per-role deniedTools on Agent bot Orca (inside folded Advanced section)
  await shell.locator('.cete_item').filter({ has: page.getByText('Orca', { exact: true }) }).click()
  await shell.locator('.cete_header_more').click()
  await shell.getByRole('menuitem', { name: '编辑', exact: true }).click()
  await shell.getByRole('tab', { name: '文件与权限' }).click()
  const restrictions = [/\(bash\)/, /\(write\)/].map(name => shell.getByRole('button', { name }))
  // The first change can finish saving before the second click.
  const restrictionsSaved = page.waitForResponse(response => {
    if (!response.url().endsWith('/api/cete/bots-save')) return false
    const body = response.request().postDataJSON()
    return body.id === orca.id && ['bash', 'write'].every(id => body.deniedTools?.includes(id))
  })
  for (const chip of restrictions) {
    if (await chip.getAttribute('aria-pressed') !== 'true') await chip.click()
  }
  assert.ok((await restrictionsSaved).ok())
  await shell.locator('.cete_agent_page').getByText('已保存').waitFor()
  await shell.getByRole('button', { name: '返回', exact: true }).click()
  // Re-open the page and verify the saved tool restrictions.
  await shell.locator('.cete_header_more').click()
  await shell.getByRole('menuitem', { name: '编辑', exact: true }).click()
  await shell.getByRole('tab', { name: '文件与权限' }).click()
  for (const chip of restrictions) assert.equal(await chip.getAttribute('aria-pressed'), 'true')
  await shell.getByRole('tab', { name: '日程', exact: true }).click()
  const newSchedule = shell.locator('.cete_agent_schedule .cete_schedule_add')
  await newSchedule.click()
  const singleAgent = shell.getByRole('dialog', { name: '新建定时任务' })
  assert.equal(await singleAgent.getByRole('combobox', { name: '智能体或群聊' }).count(), 0)
  await singleAgent.getByLabel('任务名称').fill('保留当前智能体')
  await singleAgent.getByRole('button', { name: '取消' }).click()
  await shell.getByRole('alertdialog').getByRole('button', { name: '放弃内容' }).click()
  await singleAgent.waitFor({ state: 'detached' })
  assert.equal(await newSchedule.evaluate(el => el === document.activeElement), true)
  await shell.getByRole('button', { name: '返回', exact: true }).click()

  // 4. Cron Schedule creation & removal via built-in ConfirmDialog
  const nav = shell.getByRole('navigation', { name: 'Cete 工作台' })
  await openUtility(shell, '定时任务')
  const scheduleList = shell.locator('.cete_tasks_schedules')
  await scheduleList.getByRole('button', { name: '新建定时任务' }).click()
  const schedDialog = shell.getByRole('dialog')
  await schedDialog.getByLabel('任务名称').fill('早报定时')
  await schedDialog.getByRole('combobox', { name: '智能体或群聊' }).selectOption({ label: 'Moby' })
  await schedDialog.getByLabel('任务内容').fill('生成每日简报')
  const repeat = schedDialog.getByRole('combobox', { name: '重复方式' })
  await repeat.selectOption('cron')
  await schedDialog.getByLabel('Cron 表达式', { exact: true }).fill('0 9 * * 1-5')
  await schedDialog.getByLabel('启用定时执行').uncheck()
  await schedDialog.getByRole('button', { name: '创建定时任务', exact: true }).click()
  await scheduleList.getByText('Moby · Cron 0 9 * * 1-5', { exact: true }).waitFor()
  const editSchedule = scheduleList.getByRole('button', { name: '编辑', exact: true })
  await editSchedule.click()
  assert.equal(await repeat.inputValue(), 'cron')
  await repeat.selectOption('daily')
  await schedDialog.getByLabel('本地时间').fill('08:15')
  await page.keyboard.press('Escape')
  await shell.getByRole('alertdialog').getByRole('button', { name: '继续编辑' }).click()
  assert.equal(await schedDialog.getByLabel('本地时间').inputValue(), '08:15')
  await schedDialog.getByRole('button', { name: '保存更改' }).click()
  await scheduleList.getByText('Moby · 每天 08:15').waitFor()
  await editSchedule.click()
  assert.equal(await schedDialog.getByLabel('本地时间').inputValue(), '08:15')
  await page.keyboard.press('Escape')
  await schedDialog.waitFor({ state: 'detached' })
  await scheduleList.getByRole('button', { name: '移除', exact: true }).click()
  const schedConfirm = shell.getByRole('alertdialog')
  await schedConfirm.waitFor()
  await schedConfirm.getByRole('button', { name: '确认移除', exact: true }).click()
  await scheduleList.getByText('早报定时', { exact: true }).waitFor({ state: 'detached' })

  // 5. Install a skill template and clean the attachment cache from Settings.
  await openSkills(shell)
  await shell.getByRole('tab', { name: '内置模板' }).click()
  // One-click install the deep-research skill template
  const researchCard = shell.locator('.cete_skill_card').filter({ hasText: '深度调研' })
  const installed = researchCard.getByRole('button', { name: '已添加', exact: true })
  const install = researchCard.getByRole('button', { name: '添加到技能库', exact: true })
  await installed.or(install).first().waitFor()
  if (!await installed.isVisible()) await install.click()
  await installed.waitFor()
  // Switch to Storage tab and test attachment cleanup via alertdialog
  await openSettings(shell)
  const settingsDialog = shell.locator('.cete_cfg_shell')
  await settingsDialog.getByRole('tab', { name: '数据与备份' }).click()
  await settingsDialog.getByRole('button', { name: '清理附件', exact: true }).click()
  const cleanConfirm = shell.getByRole('alertdialog')
  await cleanConfirm.waitFor()
  await cleanConfirm.getByRole('button', { name: '确认清理附件', exact: true }).click()
  await cleanConfirm.waitFor({ state: 'hidden' })
  await settingsDialog.getByText(/已清理/).waitFor()
  await page.keyboard.press('Escape')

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
  const followUp = '@Moby Second queued message'
  await composer.fill(followUp)
  await shell.getByRole('button', { name: '消息工具' }).click()
  await shell.getByText('指定成员', { exact: true }).click()
  const crew = page.locator('.cete_crew_launch')
  await crew.getByRole('checkbox', { name: 'Moby', checked: true }).waitFor()
  await crew.getByRole('button', { name: '放入草稿' }).click()
  await composer.press('Enter')
  await shell.locator('.cete_queue_bar').getByText(followUp, { exact: true }).waitFor()
  await page.unroute('**/api/cete/outbox?*')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  assert.equal(queuedSends[1].dispatchMode, 'parallel')
  assert.equal(queuedSends[1].explicitSkillIds.length, 1)
  assert.deepEqual(queuedSends.map(body => body.text), ['First inflight message', followUp])

  // 8. Delete dialog inside BotEditorModal: never offers a workspace deletion checkbox
  await shell.locator('.cete_item').filter({ has: page.getByText(room.name, { exact: true }) }).click()
  await shell.locator('.cete_header_more').click()
  await shell.getByRole('menuitem', { name: '编辑', exact: true }).click()
  await shell.getByRole('button', { name: '删除', exact: true }).click()
  const delConfirm = shell.getByRole('alertdialog')
  await delConfirm.waitFor()
  assert.equal(await delConfirm.getByRole('checkbox').count(), 0, 'Delete dialog must not offer deleting project workspaces')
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
  await shell.locator('.cete_nav_inbox_btn').click()
  assert.equal(await shell.getByRole('tab', { name: '任务列表' }).getAttribute('aria-selected'), 'true')
  await shell.getByRole('tab', { name: '通知', exact: true }).click()
  await shell.getByText('暂无通知', { exact: true }).waitFor()
  assert.equal(inboxLoads, 1)

  assert.equal(nativeDialogFired, false, 'Zero native window.confirm dialogs should ever fire')
  assert.deepEqual(errors, [], `Unexpected page errors: ${errors.join('; ')}`)
  console.log('Actions, schedules, skills and queued sends OK')
} finally {
  await close()
}
