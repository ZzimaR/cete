// Disposable DSH Web profile. All task, message and workspace snapshots are synthetic.
import { prepareCouncil } from './starter-fixture.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

assert.ok(process.env.CETE_WEB_URL)
const browser = await chromium.launch(process.env.CETE_BROWSER_CHANNEL ? { channel: process.env.CETE_BROWSER_CHANNEL } : {})
const desktop = { width: 1420, height: 920 }
const page = await browser.newPage({ viewport: desktop, locale: 'zh-CN', reducedMotion: 'reduce' })
const shell = page.locator('.cete_shell')
const panel = shell.locator('.cete_tasks_panel')
const drawer = shell.locator('.cete_proj_drawer')
const errors = []
page.on('pageerror', error => errors.push(error.message))
page.setDefaultTimeout(9000)
async function capture(name, target) {
  await page.mouse.move(3, 3)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  if (process.env.CETE_SHOTS) await target.screenshot({
    path: process.env.CETE_SHOTS + '/' + name + '.png', animations: 'disabled',
  })
  const overflow = await target.evaluate(root => [root, ...root.querySelectorAll(
    '.cete_page_head, .cete_task_card, .cete_inbox_card, .cete_task_filters, .cete_task_create, .cete_question, .cete_proj_drawer_sec, .cete_side_dirs, .cete_proj_drawer_body, .cete_roster_pop_row',
  )].filter(node => node.clientWidth && node.scrollWidth > node.clientWidth + 1)
    .map(node => [node.className, node.clientWidth, node.scrollWidth]))
  if (overflow.length) errors.push([name, overflow])
}
async function theme(scheme) {
  await page.emulateMedia({ colorScheme: scheme })
  await page.evaluate(value => { document.documentElement.style.colorScheme = value }, scheme)
}

try {
  await page.goto(process.env.CETE_WEB_URL)
  await page.getByRole('button', { name: /^(Continue|继续)$/ }).first().click({ timeout: 2500 }).catch(() => {})
  await prepareCouncil(page)
  const mask = page.locator('[role=presentation] > [aria-hidden=true]').first()
  await page.addLocatorHandler(mask, async () => {
    const proceed = page.getByRole('button', { name: /^(Continue|继续)$/ }).first()
    if (await proceed.isVisible()) await proceed.click({ timeout: 600 }).catch(() => {})
    else if (!await shell.locator('dialog:modal').isVisible()) await mask.click({ position: { x: 4, y: 4 } })
  }, { noWaitAfter: true })
  const seed = await page.evaluate(async () => (await (await fetch('/api/cete/bots')).json()).bots)
  const members = seed.filter(bot => bot.kind === 'bot').slice(0, 3)
  const room = { ...seed.find(bot => bot.kind === 'room'), memberIds: members.map(m => m.id), name: '编辑室' }
  const now = Date.now()
  const tasks = members.map((member, i) => ({
    id: 'demo-' + i, ownerId: member.id, ownerName: member.name, requesterId: 'user',
    conversationId: room.id, conversationName: room.name, mode: 'async',
    status: ['paused', 'completed', 'running'][i],
    objective: ['选择样本范围', '检查发布说明', '整理采访记录与待办事项'][i],
    createdAtMs: now - 300000, updatedAtMs: now - 20000,
  }))
  tasks[0].question = { id: 'question', question: '保留全部记录，还是只筛出近期更新？',
    options: ['全部保留', '只保留近期更新的记录'], askedAtMs: now - 8000 }
  tasks[1].result = '**核对完成。**\n\n- 更新了使用说明\n- 保留了原始链接'
  const notices = tasks.slice(0, 2).map((task, i) => ({
    id: i ? 'done' : task.question.id, taskId: task.id, conversationId: room.id, fromBotId: task.ownerId,
    fromBotName: task.ownerName, title: task.objective, body: task.result || task.question.question,
    kind: i ? 'task_completed' : 'task_question', read: Boolean(i), createdAtMs: now - (i + 1) * 65000,
  }))
  await page.route('**/api/cete/bots', route => route.fulfill({ json: { bots: [...members, room] } }))
  await page.route('**/api/cete/messages?*', route => route.fulfill({ json: { messages: [], hasMore: false } }))
  await page.route('**/api/cete/inbox*', route => route.fulfill({ json: { items: notices, unreadCount: 1 } }))
  await page.route('**/api/cete/tasks*', route => route.fulfill({ json: {
    tasks: route.request().url().includes('results') ? [tasks[1]] : tasks, activeCount: 2 } }))
  await page.route('**/api/cete/workspace-files*', route => route.fulfill({ json: {
    workspaceDir: '/work/docs', exists: true, isCustomCwd: true,
    files: [{ name: 'reports', kind: 'dir' }, { name: '2026-12-release.md', size: 2048, kind: 'file' }],
    extraDirs: [{ workspaceDir: '/work/' + 'supplementary-research-'.repeat(3), exists: true, files: [] }],
  } }))
  await page.getByRole('button', { name: 'Cete', exact: true }).first().click()
  await shell.locator('.cete_item').filter({ hasText: room.name }).click()
  await shell.locator('.cete_header_actions').getByText('群聊面板').click()
  await drawer.locator('.cete_proj_file_list').waitFor()
  await theme('light')
  await capture('overview', drawer)
  const drawerWidth = (await drawer.boundingBox()).width
  await drawer.getByRole('tab', { name: '流程', exact: true }).click()
  await drawer.locator('.cete_flow_map').waitFor()
  assert.equal((await drawer.boundingBox()).width, drawerWidth)
  await drawer.getByRole('tab', { name: '文件', exact: true }).click()
  const directories = drawer.locator('.cete_side_dirs').getByRole('tab')
  await directories.first().press('ArrowRight')
  assert.equal(await directories.last().getAttribute('aria-selected'), 'true')
  await directories.last().press('Home')
  assert.equal(await directories.first().getAttribute('aria-selected'), 'true')
  await drawer.getByRole('tab', { name: '概览', exact: true }).click()
  await drawer.locator('.cete_proj_drawer_path').last().scrollIntoViewIfNeeded()
  await capture('long-path', drawer)
  await drawer.locator('.cete_proj_member_list').scrollIntoViewIfNeeded()
  await capture('folders', drawer)
  await theme('dark')
  await page.setViewportSize({ width: 320, height: 720 })
  await drawer.locator('.cete_proj_member_list').scrollIntoViewIfNeeded()
  await capture('folders-320', drawer)
  await drawer.getByRole('tab', { name: '流程', exact: true }).click()
  await drawer.locator('.cete_flow_map').waitFor()
  await capture('flow-dark-320', drawer)
  await drawer.getByRole('tab', { name: '成果', exact: true }).click()
  await drawer.locator('.cete_product').waitFor()
  assert.doesNotMatch(await drawer.locator('.cete_product_meta').innerText(), /\*\*/)
  await capture('results-dark-320', drawer)
  await drawer.getByRole('button', { name: '关闭群聊面板' }).click()
  await page.setViewportSize(desktop)
  await shell.locator('.cete_nav_inbox_btn').click()
  await panel.locator('.cete_inbox_card .cete_question').waitFor()
  assert.equal(await panel.locator('.cete_inbox_card .cete_question_meta').count(), 0)
  await capture('inbox-dark', panel)
  await panel.getByText('展开全文', { exact: true }).click()
  await panel.locator('.cete_inbox_body').waitFor()
  await theme('light')
  await capture('inbox-open', panel)
  await page.setViewportSize({ width: 320, height: 740 })
  await capture('inbox-320', panel)
  await panel.getByRole('tab', { name: /^任务中心/ }).click()
  await panel.locator('.cete_task_card').first().waitFor()
  await capture('tasks-320', panel)
  await theme('dark')
  await page.setViewportSize(desktop)
  await panel.locator('.cete_timeline_toggle').first().click()
  await panel.locator('.cete_timeline').waitFor()
  await capture('tasks-open-dark', panel)
  await panel.getByText('已完成', { exact: true }).first().click()
  await panel.locator('.cete_task_card').getByText(tasks[1].objective).waitFor()
  await capture('tasks-done-dark', panel)
  assert.deepEqual(errors, [])
  console.log('Project drawer and task views passed')
} catch (error) {
  console.log(errors)
  if (process.env.CETE_SHOTS) await shell.screenshot({ path: process.env.CETE_SHOTS + '/failed.png' }).catch(() => {})
  throw error
} finally {
  await browser.close()
}
