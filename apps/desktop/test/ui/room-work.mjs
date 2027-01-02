// Room work, reviews and questions with deterministic snapshots.
import assert from 'node:assert/strict'
import { formatNotice } from '@cete/contracts/notice.ts'
import { addCouncil, openApp } from './app.mjs'
import { openSection } from './navigation.mjs'

const desktop = { width: 1440, height: 920 }
const { page, close } = await openApp(desktop)
const errors = []
page.on('pageerror', e => errors.push(e.message))
const shell = page.locator('.cete_shell')
const drawer = shell.locator('.cete_proj_drawer')
const needs = shell.locator('.cete_needs')
const receipt = shell.locator('.cete_review_receipt')
const turn = shell.locator('.cete_turn').filter({ has: page.locator('.cete_review_receipt') })
async function checkLayout(root) {
  const overflow = await root.evaluate(el => [el, ...el.querySelectorAll(
    '.cete_turn_head, .cete_turn_body, .cete_reviews, .cete_findings, .cete_review_entry, .cete_receipt_bar, .cete_delivery_files, ' +
    '.cete_work, .cete_product, .cete_product_head, .cete_product_meta, .cete_work_actions, .cete_flow_count, .cete_flow_scroll, ' +
    '.cete_flow_node, .cete_flow_people, .cete_question, .cete_question_options, .cete_question_reply, .cete_need_task, .cete_need_team'
  )].filter(n => n.clientWidth && n.scrollWidth > n.clientWidth + 1).map(n => [n.className, n.scrollWidth, n.clientWidth]))
  assert.deepEqual(overflow, [])
}
const button = (loc, name) => loc.getByRole('button', { name, exact: true })
const chatLink = (loc, bot) => button(loc, '打开 ' + bot.name + ' 的对话')
const hasArrow = link => link.evaluate(async el => {
  await Promise.all(el.getAnimations({ subtree: true }).map(a => a.finished))
  const arrow = getComputedStyle(el.querySelector('.cete_md_bot_avatar'), '::before')
  return arrow.content.includes('↗') && arrow.opacity === '1'
})
async function checkHover(link) {
  await page.mouse.move(2, 2)
  // A viewport change can still be animating the sidebar and the panel width.
  await shell.locator('.cete_sidebar').evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)))
  await link.scrollIntoViewIfNeeded()
  assert.equal(await hasArrow(link), false)
  const bounds = () => link.evaluate(el => [
    el, el.querySelector('.cete_md_bot_avatar'), el.querySelector('.cete_md_bot_name'),
    el.parentElement, ...el.parentElement.querySelectorAll('.cete_md_bot_chip_btn'),
  ].map(n => n.getBoundingClientRect().toJSON()))
  const before = await bounds()
  const [chip, avatar, name] = before
  assert.ok(Math.abs((avatar.left - chip.left) - (chip.right - name.right)) < 1, 'Unbalanced chip gutters')
  await link.hover()
  assert.deepEqual(await bounds(), before)
  assert.equal(await hasArrow(link), true)
  assert.deepEqual(await bounds(), before)
  await page.mouse.move(2, 2)
  assert.equal(await hasArrow(link), false)
  assert.deepEqual(await bounds(), before)
}
async function checkChips(root, names) {
  assert.equal(await root.locator('button button').count(), 0)
  const chips = root.locator('.cete_md_bot_chip_btn')
  assert.deepEqual(await chips.locator('.cete_md_bot_name').allTextContents(), names)
  assert.equal(await chips.locator('.cete_md_bot_avatar').count(), names.length)
  assert.ok(await chips.evaluateAll(items => items.every(el => {
    const name = el.querySelector('.cete_md_bot_name')
    const box = el.getBoundingClientRect()
    const left = el.querySelector('.cete_md_bot_avatar').getBoundingClientRect().left - box.left
    const right = box.right - name.getBoundingClientRect().right
    return Math.abs(left - right) < 1 && name.clientWidth > 0 &&
      el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1
  })))
}
async function checkVisible(item, viewport) {
  const frame = await viewport.boundingBox()
  const rect = await item.boundingBox()
  assert.ok(rect.x >= frame.x && rect.y >= frame.y && rect.x + rect.width <= frame.x + frame.width + 1 &&
    rect.y + rect.height <= frame.y + frame.height + 1, 'Expected ' + item + ' inside ' + viewport)
}
const capture = async (name, target = shell) => {
  if (!process.env.CETE_SHOTS) return
  await page.mouse.move(2, 2)
  await page.waitForTimeout(400)
  await target.screenshot({ path: process.env.CETE_SHOTS + '/' + name + '.png', animations: 'disabled', scale: target === shell ? 'css' : 'device' })
}
try {
  await addCouncil(page)
  const seed = await page.evaluate(async () => (await (await fetch('/api/cete/bots')).json()).bots)
  const template = seed.find(bot => bot.name === 'Moby')
  const now = Date.now()
  const members = ['总管鱼', '数据鱼', '调研鱼', '复核鱼'].map((name, i) => ({
    ...template, id: 'bot-demo' + i, name, avatarPreset: ['narwhal', 'blue-whale', 'dolphin', 'jellyfish'][i],
    description: ['任务分工与报告汇总', '清洗数据，核对统计口径', '用户研究与反馈分析', '独立核对交付依据'][i],
  }))
  const [lead, data, study, qa] = members
  const room = { ...seed.find(bot => bot.name === '鲸群议会'), id: 'room-demo', name: '增长分析组',
    memberIds: members.map(m => m.id), avatarPreset: 'pod-reef', lastMessagePreview: '11 月复购分析' }
  const bots = [...seed.filter(b => ['Moby', 'Cete 管家', '鲸群议会'].includes(b.name)), ...members, room]
  const task = (bot, objective, status) => ({
    id: 'task-' + bot.id, ownerId: bot.id, ownerName: bot.name, requesterId: lead.id, requesterName: lead.name,
    conversationId: room.id, conversationName: room.name, mode: 'async', status, objective, chainId: 'chain-demo',
    createdAtMs: now - 300000, updatedAtMs: now - 20000,
  })
  const stats = task(data, '对比两个月的复购率', 'paused')
  const notes = task(study, '整理流失用户回访', 'completed')
  const report = task(lead, '汇总 11 月复购分析报告', 'waiting')
  const tasks = [report, stats, notes]
  notes.result = '访谈中最常见的两类反馈是配送时效和优惠券使用限制。'
  notes.completedAtMs = now - 90000
  stats.question = { id: 'decision', memoryRef: { id: 'fixture', updatedAtMs: now, key: 'request' }, question: '计算复购率时，分母用当月实付用户数，还是所有下单用户数？',
    options: ['按实付用户统计', '按下单用户统计'], askedAtMs: now - 8000 }
  report.dependsOnTaskIds = [stats.id, notes.id]
  report.verifierId = 'cete:room-review'
  report.acceptance = { reviewer: { id: qa.id, name: qa.name }, criteria: ['两个月使用相同的统计口径', '列出复购率及环比变化', '回访结论附原始记录编号'],
    itemized: true, reworks: [], maxReworks: 1, checks: { files: ['复购分析.md'] } }
  const messages = []
  function add(bot, text, mins, reviewTaskId) {
    messages.push({ id: 'msg-' + messages.length, seq: messages.length, role: bot ? 'bot' : 'user',
      timestampMs: now - mins * 60000, status: 'done', senderId: bot?.id, senderName: bot?.name,
      senderColor: bot?.avatarColor, senderAvatar: bot?.avatarPreset, text, reviewTaskId, reviewerBotId: reviewTaskId ? qa.id : undefined })
  }
  add(null, '@总管鱼 帮我做一份 11 月复购分析，对比上月，再结合回访反馈找找原因。', 6)
  report.acceptance.requestMessageId = messages[0].id
  add(lead, '@数据鱼 核对两个月的复购率，@调研鱼 整理回访记录。我汇总成报告后，请 @复核鱼 逐项验收。', 5)
  add(study, notes.result + ' 已附上访谈记录编号，方便复核。', 3)
  messages.at(-1).outdatedBasis = true
  await page.route('**/api/cete/bots', r => r.fulfill({ json: { bots } }))
  await page.route('**/api/cete/messages?*', r => r.fulfill({ json: { hasMore: false,
    messages: new URL(r.request().url()).searchParams.get('botId') === room.id ? messages : [] } }))
  let includeMissing = true
  await page.route('**/api/cete/tasks*', async route => {
    const req = route.request()
    const q = new URL(req.url()).searchParams
    const send = json => route.fulfill({ json: { ok: true, ...json } })
    if (req.method() === 'POST') {
      const body = req.postDataJSON()
      if (body.action === 'retry-review') {
        assert.deepEqual(body, { action: 'retry-review', taskId: stats.id, reviewAtMs: now })
        stats.status = 'pending'
        delete stats.pauseReason
        return send({ task: stats })
      }
      assert.deepEqual(body, { action: 'answer', taskId: stats.id, conversationId: room.id, questionId: 'decision', message: '按实付用户统计', quiet: true })
      delete stats.question
      stats.status = 'completed'
      stats.completedAtMs = now - 60000
      stats.result = '10 月为 24%，11 月为 27%，提高 3 个百分点。'
      report.status = 'pending'
      report.reviewPhase = 'review'
      report.reviewQueuedAtMs = now
      return send({})
    }
    if (q.has('reviewTask')) return send(q.has('file') ? { text: report.result } : { task: report, requestText: messages[0].text })
    if (q.has('results')) return send({ tasks: tasks.filter(t => t.status === 'completed'), more: false })
    const rows = q.get('conversationId') === room.id || (!q.has('conversationId') && !q.has('ownerId')) ? tasks : []
    return send({ tasks: rows, activeCount: rows.filter(t => t.status !== 'completed').length })
  })
  await page.route('**/api/cete/attention', r => r.fulfill({ json: { approvals: [], commands: [], failures: [], running: [], tasks: stats.question ? [
    { taskId: stats.id, conversationId: room.id, ownerId: data.id, ownerName: '原数据员',
      objective: stats.objective, reason: 'answer', minutes: 1, blocked: 1 },
    { taskId: 'task-summary', conversationId: bots.find(bot => bot.name === '鲸群议会').id, ownerId: template.id, ownerName: 'Moby',
      objective: '核对本周用户反馈与改进清单', reason: 'verification', minutes: 12, blocked: 0 },
    ...(includeMissing ? [{ taskId: 'task-missing', conversationId: room.id, ownerId: 'removed', ownerName: data.name,
      objective: '已离群成员的任务', reason: 'missing', minutes: 1, blocked: 0 }] : []),
  ] : [] } }))
  await page.reload()
  const openInbox = async () => {
    // Until the first attention response renders, this button opens Tasks instead of Notifications.
    await shell.locator('.cete_nav_inbox_btn:has(.cete_nav_badge_need)').click()
    await needs.waitFor()
  }
  const openIssue = async objective => {
    await openInbox()
    await needs.locator('.cete_need_task').filter({ hasText: objective }).getByRole('button', { name: '查看任务' }).click()
  }
  await openInbox()
  const missing = needs.locator('.cete_need_task').filter({ hasText: '已离群成员的任务' })
  await missing.getByText(data.name, { exact: true }).waitFor()
  assert.equal(await missing.locator('.cete_need_team button').count(), 1)
  includeMissing = false
  await missing.waitFor({ state: 'detached' })
  assert.equal(await shell.locator('.cete_nav_badge_need').innerText(), '2')
  assert.equal(await needs.locator('button button').count(), 0)
  assert.equal(await needs.locator('.cete_need_team button .cete_md_bot_avatar').count(), 4)
  await checkLayout(needs)
  await capture('cete-needs', needs)
  const links = needs.locator('.cete_need_team').first()
  const roomLink = button(links, '打开 ' + room.name + ' 的对话')
  const memberLink = button(links, '打开 ' + data.name + ' 的对话')
  const title = shell.locator('.cete_header_title')
  await checkHover(roomLink)
  await needs.getByRole('button', { name: '查看任务' }).first().focus()
  await page.keyboard.press('Tab')
  assert.equal(await hasArrow(roomLink), true)
  await page.keyboard.press('Tab')
  assert.equal(await hasArrow(roomLink), false)
  assert.equal(await hasArrow(memberLink), true)
  await memberLink.blur()
  await memberLink.hover()
  assert.equal(await hasArrow(roomLink), false)
  assert.equal(await hasArrow(memberLink), true)
  await roomLink.locator('.cete_md_bot_avatar').click()
  const retired = shell.locator('.cete_turn').filter({ hasText: '已附上访谈记录编号' })
  await retired.getByText('历史回复 · 共享结论已失效或待确认', { exact: true }).waitFor()
  await checkLayout(retired)
  await capture('cete-retired', retired)
  await title.filter({ hasText: room.name }).waitFor()
  assert.equal(await drawer.isVisible(), false)
  // A waiting question takes priority over the first listed task and opens its exact node.
  const progress = shell.locator('.cete_bg_tasks_head')
  await button(progress, '查看任务').waitFor()
  await button(progress, '查看流程').click()
  await drawer.locator('.cete_flow_map [aria-pressed=true]').getByText(stats.objective).waitFor()
  await drawer.locator('.cete_question').waitFor()
  await button(progress, '查看任务').waitFor()
  await openInbox()
  await memberLink.getByText(data.name).click()
  await title.filter({ hasText: data.name }).waitFor()
  assert.equal(await drawer.isVisible(), false)
  await openIssue(stats.objective)
  await drawer.locator('.cete_flow_map [aria-pressed=true]').getByText(stats.objective).waitFor()
  const graph = drawer.locator('.cete_flow_map')
  await checkChips(graph, [data.name, study.name, lead.name, qa.name])
  await checkHover(chatLink(graph, data))
  await graph.locator('.cete_flow_action').filter({ hasText: notes.objective }).press('Enter')
  await graph.locator('[aria-pressed=true]').getByText(notes.objective).waitFor()
  await shell.locator('.cete_activity_toggle').click()
  await drawer.waitFor({ state: 'hidden' })
  await shell.locator('.cete_activity_toggle').click()
  await graph.locator('[aria-pressed=true]').getByText(notes.objective).waitFor()
  await chatLink(graph, qa).click()
  await title.filter({ hasText: qa.name }).waitFor()
  assert.equal(await drawer.isVisible(), false, 'Room tabs never render in the reviewer’s direct chat')
  assert.deepEqual(errors, [])
  await openIssue(stats.objective)
  await drawer.locator('.cete_question').waitFor()
  await openInbox()
  await roomLink.click()
  // Returning from the inbox to the same conversation restores its open panel.
  await title.filter({ hasText: room.name }).waitFor()
  await drawer.locator('.cete_flow_map').getByText(stats.objective).waitFor()
  await openIssue('等你答复')
  await drawer.locator('.cete_flow_map [aria-pressed=true]').getByText(stats.objective).waitFor()
  assert.equal(await drawer.locator('.cete_flow_map > svg path').count(), 2)
  await drawer.locator('.cete_question').waitFor()
  await checkChips(drawer.locator('.cete_question_meta'), [data.name])
  assert.equal(await shell.locator('.cete_question:visible').count(), 1)
  await drawer.locator('.cete_question_reply input').fill('Draft')
  await openSection(page, '概览')
  assert.equal(await shell.locator('.cete_bg_tasks_bar .cete_question_reply input').inputValue(), 'Draft')
  await openSection(page, '流程')
  await drawer.locator('.cete_question_reply input').fill('')
  await drawer.locator('.cete_question_reply input').blur()
  await capture('cete-flow')
  await capture('cete-flow-panel', drawer)
  for (const zoom of [1.25, 1.5, 1]) {
    await page.evaluate(value => { document.body.style.zoom = value === 1 ? '' : String(value) }, zoom)
    await checkLayout(drawer)
  }
  await page.setViewportSize({ width: 320, height: 760 })
  await checkLayout(drawer)
  await checkChips(graph, [data.name, study.name, lead.name, qa.name])
  await checkVisible(drawer.locator('.cete_question'), drawer.locator('.cete_work'))
  assert.ok(await drawer.locator('.cete_flow_map [aria-pressed=true] strong').evaluate(el => el.scrollHeight <= el.clientHeight + 1))
  await capture('cete-flow-320', drawer)
  await page.setViewportSize(desktop)
  await button(shell.locator('.cete_bg_tasks_head'), '查看任务').click()
  const center = shell.locator('.cete_tasks_panel')
  const summary = center.locator('.cete_task_card').filter({ hasText: report.objective })
  await summary.waitFor()
  await checkChips(summary.locator('.cete_task_card_meta'), [room.name, lead.name, qa.name])
  await checkChips(summary.locator('.cete_task_dependencies'), [data.name])
  await checkHover(chatLink(summary, room))
  await capture('cete-task-links', center)
  await capture('cete-task-people', summary)
  await button(summary, '补充指令').click()
  await checkChips(center.locator('.cete_steer_recipient'), [lead.name])
  await button(center.locator('.cete_bg_steer_form'), '取消').click()
  await page.setViewportSize({ width: 320, height: 844 })
  await checkLayout(center)
  await checkChips(summary.locator('.cete_task_card_meta'), [room.name, lead.name, qa.name])
  await page.setViewportSize(desktop)
  await chatLink(summary, room).click()
  await title.filter({ hasText: room.name }).waitFor()
  await openIssue(stats.objective)
  const quiet = drawer.getByRole('checkbox', { name:/下次同样任务/ })
  assert.equal(await quiet.isChecked(),false)
  await quiet.check()
  await capture('feedback-question',drawer.locator('.cete_question'))
  await button(drawer, '按实付用户统计').click()
  await drawer.locator('.cete_flow_map').getByText('已交稿，等待验收').waitFor()
  await openSection(page, '成果')
  await drawer.locator('.cete_product').getByText('已交稿，等待验收').waitFor()
  assert.equal(await drawer.locator('.cete_product').count(), 3)
  await chatLink(drawer.locator('.cete_product_owner'), study).click()
  await title.filter({ hasText: study.name }).waitFor()
  await shell.locator('.cete_item').filter({ has: page.getByText(room.name, { exact: true }) }).click()
  await drawer.locator('[role=tab][data-section=results][aria-selected=true]').waitFor()
  await drawer.locator('.cete_product').getByText('已交稿，等待验收').waitFor()
  report.status = 'completed'
  report.completedAtMs = now
  delete report.reviewPhase
  delete report.reviewQueuedAtMs
  report.result = '11 月复购率为 **27%**，比 10 月提高 **3 个百分点**。两个月均以实付用户为分母。\n\n建议优先跟进配送超时和优惠券使用限制。'
  report.acceptance.reviews = [{ outcome: 'accepted', atMs: now, preview: report.result, reason: '统计口径、计算结果和回访来源均已核对。',
    proofs: ['复购分析.md'], findings: ['两个月都以当月实付用户为分母。', '10 月 24%，11 月 27%，提高 3 个百分点。', '配送和优惠券反馈分别对应访谈 R03、R07。']
      .map((evidence, i) => ({ id: i + 1, status: 'pass', evidence })) }]
  add(data, stats.result, 1)
  const completion = { key: '**[Background task completed · {id}]**\n\n{review}{body}{more}', params: {
    id: report.id, body: report.result, more: '',
    review: { key: '@{reviewer} completed a read-only review · Revisions {count}\n\n', params: { reviewer: '原复核员', count: 0 } },
  } }
  add(lead, formatNotice(completion), 0, report.id)
  Object.assign(messages.at(-1), { taskReceipt: true, notice: completion })
  await button(drawer, '刷新本群任务').click()
  await drawer.getByText('3 项通过').waitFor()
  const product = drawer.locator('.cete_product_head').filter({ hasText: report.objective })
  await product.click({ position: { x: 6, y: 65 } })
  assert.equal(await product.locator('.cete_product_toggle').getAttribute('aria-expanded'), 'true')
  await product.locator('.cete_product_toggle').press('Space')
  assert.equal(await product.locator('.cete_product_toggle').getAttribute('aria-expanded'), 'false')
  await product.locator('.cete_product_toggle').click()
  await product.locator('.cete_product_toggle').blur()
  await checkChips(product, [lead.name])
  await checkHover(chatLink(product, lead))
  await checkChips(drawer.locator('.cete_review_team'), [lead.name, qa.name])
  report.outdatedBasis = true
  await button(drawer, '刷新本群任务').click()
  await product.getByText('历史交付 · 请核实最新群决定').waitFor()
  const oldResult = drawer.locator('.cete_work_text').filter({ hasText: '历史交付' })
  await oldResult.locator('summary').click()
  await oldResult.getByText('这份结果依据的群决定已变更或待确认。后续任务不会自动沿用这份结果。').waitFor()
  await checkLayout(drawer)
  await oldResult.locator('summary').click()
  delete report.outdatedBasis
  await button(drawer, '刷新本群任务').click()
  await product.getByText('历史交付 · 请核实最新群决定').waitFor({ state: 'detached' })
  const download = new URL(await drawer.locator('.cete_work_actions a').evaluate(link => link.href))
  assert.equal(download.searchParams.get('id'), report.id)
  assert.equal(download.searchParams.get('conversationId'), room.id)
  assert.equal(download.searchParams.get('download'), '1')
  assert.equal(await drawer.locator('.cete_findings > div').count(), 3)
  await shell.locator('.cete_review_receipt').waitFor()
  for (const zoom of [1.25, 1.5, 1]) {
    await page.evaluate(value => { document.body.style.zoom = value === 1 ? '' : String(value) }, zoom)
    await checkLayout(drawer)
  }
  await checkVisible(drawer.locator('.cete_product[data-open=true]'), drawer.locator('.cete_work'))
  if (process.env.CETE_SHOTS) {
    await page.setViewportSize({ width: 1440, height: 1060 })
    await capture('cete-results')
    await capture('cete-results-panel', drawer)
    await capture('cete-result-people', drawer.locator('.cete_product[data-open=true]'))
    await page.setViewportSize(desktop)
  }
  await drawer.locator('.cete_delivery_files button').click()
  await shell.locator('.cete_file_preview :is(.cete_file_source, .cete_file_doc)').waitFor()
  await shell.locator('.cete_preview_tabs [data-selected=true] .cete_icon_btn').click()
  await button(drawer, '查看流程').click()
  await drawer.locator('.cete_flow_map [aria-pressed=true]').getByText(report.objective).waitFor()
  await button(drawer, '定位群消息').click()
  await shell.locator('.cete_result_focus').waitFor()
  await button(shell, '查看验收记录').click()
  await receipt.locator('.cete_findings').waitFor()
  const source = receipt.locator('.cete_review_request')
  await source.locator('summary').click()
  assert.equal(await source.locator('div').innerText(), messages[0].text)
  await source.locator('summary').click()
  assert.equal(await receipt.locator('.cete_review_team, .cete_review_heading').count(), 0)
  await checkChips(receipt.locator('.cete_receipt_bar'), [qa.name])
  assert.equal(await turn.locator('.cete_turn_head .cete_turn_name').textContent(), lead.name)
  assert.equal(await turn.locator('.cete_turn_head .cete_profile_trigger').count(), 1)
  await page.mouse.move(2, 2)
  await page.waitForFunction(() => {
    const turn = document.querySelector('.cete_result_focus')
    return turn && turn.getBoundingClientRect().bottom <= turn.closest('.cete_scroll').getBoundingClientRect().bottom - 30
  }, undefined, { timeout: 1800 })
  // The painted frame extends into the thread gutter. Check the actual
  // scroll container and all content boxes, including the inner text column.
  await checkLayout(shell.locator('.cete_scroll'))
  const focused = await turn.evaluate(el => {
    const frame = getComputedStyle(el, '::before')
    const box = el.getBoundingClientRect()
    return { inset: [frame.top, frame.right, frame.bottom, frame.left].map(v => parseFloat(v)), width: box.width, height: box.height }
  })
  assert.ok(focused.inset.every(offset => offset <= -9), 'Highlight needs breathing room on all sides')
  assert.ok(await turn.evaluate(el => {
    const frame = getComputedStyle(el, '::before')
    const rect = el.getBoundingClientRect()
    const viewport = el.closest('.cete_scroll').getBoundingClientRect()
    return rect.left + parseFloat(frame.left) >= viewport.left && rect.right - parseFloat(frame.right) <= viewport.right
  }))
  assert.equal(await turn.locator('.cete_review_passed').getAttribute('title'), report.id)
  assert.ok(!(await turn.innerText()).includes(report.id))
  assert.match(await turn.innerText(), /27%/)
  if (process.env.CETE_SHOTS) {
    await receipt.evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished)))
    const box = await turn.boundingBox()
    await page.screenshot({ path: process.env.CETE_SHOTS + '/cete-review-focus.png',
      clip: { x: box.x - 24, y: box.y - 20, width: box.width + 48, height: box.height + 40 }, animations: 'disabled' })
  }
  await page.locator('.cete_result_focus').waitFor({ state: 'detached' })
  const settled = await turn.boundingBox()
  for (const side of ['width', 'height']) assert.ok(Math.abs(focused[side] - settled[side]) < 0.1, side)
  await capture('cete-checklist')
  await checkHover(chatLink(receipt.locator('.cete_receipt_bar'), qa))
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await button(receipt, '收起验收记录').click()
    await button(receipt, '查看验收记录').click()
    await receipt.locator('.cete_findings').waitFor()
    await page.waitForFunction(() => {
      const card = document.querySelector('.cete_review_receipt .cete_reviews')
      const frame = card.closest('.cete_scroll').getBoundingClientRect()
      const rect = card.getBoundingClientRect()
      return rect.top >= frame.top && rect.bottom <= frame.bottom - 24
    })
    await checkLayout(turn)
    await capture('cete-review-' + width)
  }
  await button(receipt, '收起验收记录').click()
  report.acceptance.checks.files = ['archive/' + 'long_project_name_'.repeat(10) + '.md']
  report.acceptance.criteria[0] = 'requirement'.repeat(20)
  report.acceptance.reviews[0].findings[0].evidence = 'evidence'.repeat(60)
  await button(receipt, '查看验收记录').click()
  await receipt.locator('.cete_findings').waitFor()
  await checkLayout(turn)
  await page.setViewportSize({ width: 1440, height: 920 })
  for (const zoom of [1.25, 1.5, 1]) {
    await page.evaluate(value => { document.body.style.zoom = value === 1 ? '' : String(value) }, zoom)
    await checkLayout(turn)
  }
  await button(receipt, '收起验收记录').click()
  const originalAcceptance = report.acceptance
  const reason = '本群决定已更新。请按最新约定重新核算，只更新答复。'
  report.acceptance = { reviewer: originalAcceptance.reviewer, criteria: ['按当前约定计算'], reworks: [{ atMs: now, reason }],
    reviews: [
      { outcome: 'returned', reason, refreshDecisionIds: ['room-decision'], atMs: now - 5000, preview: '上一版' },
      { outcome: 'accepted', reason: '已按实付用户数重新核算，11 月复购率为 27%。', atMs: now, preview: report.result },
    ] }
  await button(receipt, '查看验收记录').click()
  await receipt.getByText('约定更新，重新核算', { exact: true }).waitFor()
  await receipt.getByText('验收通过', { exact: true }).waitFor()
  for (const width of [1360, 320]) {
    await page.setViewportSize({ width, height: 860 })
    await checkLayout(receipt)
    await capture('recalculated-' + width, receipt.locator('.cete_reviews'))
  }
  await page.setViewportSize({ width: 1440, height: 920 })
  report.acceptance = originalAcceptance
  let decision
  await page.route('**/api/cete/memories-save', async route => {
    decision = route.request().postDataJSON()
    await route.fulfill({ json: { memory: { ...decision, id: 'fixture' }, counts: { active: 1, pending: 0, archived: 0 } } })
  }, { times: 1 })
  await turn.hover()
  await button(turn, '保存为记忆').click()
  const modal = page.getByRole('dialog', { name: '保存为记忆' })
  const content = modal.locator('textarea').first()
  assert.equal(await content.inputValue(), report.result)
  await content.fill('文'.repeat(4001))
  assert.ok(await button(modal, '保存记忆').isDisabled())
  await modal.getByRole('alert').waitFor()
  await content.fill('文'.repeat(4000))
  assert.ok(await button(modal, '保存记忆').isEnabled())
  await content.fill('暂缓调整统计口径')
  await modal.getByText('补充理由与重新考虑的条件').click()
  await modal.getByLabel('为什么这样决定？').fill('缺少上月数据')
  await modal.getByLabel('什么时候值得重新考虑？').fill('补齐上月数据')
  await modal.getByText('标签与优先级').click()
  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 667 })
    await checkLayout(modal)
    const save = await button(modal, '保存记忆').boundingBox()
    assert.ok(save && save.y >= 0 && save.y + save.height <= 667)
  }
  await page.setViewportSize(desktop)
  await modal.getByRole('combobox', { name: '保存到' }).selectOption({ label: '全局偏好（所有智能体）' })
  assert.equal(await content.inputValue(), '')
  assert.ok(await button(modal, '保存记忆').isDisabled())
  await content.fill('另写的偏好')
  assert.equal(await modal.getByLabel('为什么这样决定？').count(), 0)
  await modal.getByRole('combobox', { name: '保存到' }).selectOption({ label: '智能体 · ' + qa.name })
  const privateOnly = modal.getByRole('checkbox', { name: '仅用于你和该智能体的单聊' })
  assert.ok(await privateOnly.isChecked())
  assert.equal(await content.inputValue(), '')
  await content.fill('仅角色可见')
  await privateOnly.uncheck()
  await modal.getByText('该智能体在群聊或回答其他智能体时也能使用这条记忆。').waitFor()
  assert.equal(await content.inputValue(), '')
  await modal.getByRole('combobox', { name: '保存到' }).selectOption({ label: '群聊 · 鲸群议会' })
  assert.equal(await content.inputValue(), '')
  await content.fill('跨群核对口径')
  await modal.getByText('可共享的结论').waitFor()
  assert.ok(await button(modal, '保存为群决定').isEnabled())
  await page.setViewportSize({ width: 320, height: 667 })
  await checkLayout(modal)
  await capture('share-decision', modal)
  await page.setViewportSize(desktop)
  await modal.getByRole('combobox', { name: '保存到' }).selectOption({ label: '群聊 · ' + room.name })
  assert.equal(await privateOnly.count(), 0)
  await button(modal, '保存记忆').click()
  await modal.waitFor({ state: 'hidden' })
  assert.equal(decision.scopeId, room.id)
  assert.equal(decision.dmOnly, undefined)
  assert.equal(decision.type, 'decision')
  assert.equal(decision.content, '暂缓调整统计口径\n决定依据：缺少上月数据\n重新评估条件：补齐上月数据')
  await turn.hover()
  await button(turn, '保存为记忆').click()
  await modal.getByRole('combobox', { name: '保存到' }).selectOption({ label: '群聊 · 鲸群议会' })
  assert.equal(await content.inputValue(), '')
  await content.fill('跨群核对口径')
  await page.route('**/api/cete/memories-save', async route => {
    decision = route.request().postDataJSON()
    await route.fulfill({ json: { memory: { ...decision, id: 'shared' }, counts: { active: 1, pending: 0, archived: 0 } } })
  }, { times: 1 })
  await button(modal, '保存为群决定').click()
  await modal.waitFor({ state: 'hidden' })
  assert.equal(decision.content, '跨群核对口径')
  assert.equal(decision.scopeId, seed.find(b => b.name === '鲸群议会').id)
  assert.equal(decision.sourceMessageId, undefined)
  assert.equal(decision.sourceConversationId, undefined)
  await chatLink(receipt.locator('.cete_receipt_bar'), qa).click()
  await title.filter({ hasText: qa.name }).waitFor()
  await shell.locator('.cete_item').filter({ has: page.getByText(room.name, { exact: true }) }).click()
  await button(shell, '侧面板').click()
  for (const width of [560, 320]) {
    await page.setViewportSize({ width, height: 760 })
    for (const tab of ['成果', '流程']) {
      await openSection(page, tab)
      if (tab === '成果') await drawer.locator('.cete_product_head').filter({ hasText: report.objective }).click()
      else await drawer.locator('.cete_flow_map button').filter({ hasText: report.objective }).click()
      await drawer.locator('.cete_work .cete_findings').waitFor()
      await checkLayout(drawer)
      const file = drawer.locator('.cete_work .cete_delivery_files button span')
      assert.equal(await file.getAttribute('title'), report.acceptance.checks.files[0])
      assert.ok(await file.evaluate(el => el.clientHeight < parseFloat(getComputedStyle(el).fontSize) * 2))
    }
  }
  // Opening a result near the bottom must reveal its heading and actions.
  await openSection(page, '成果')
  const last = drawer.locator('.cete_product').last()
  await last.locator('.cete_product_head').click()
  await checkVisible(last.locator('.cete_work_actions'), drawer.locator('.cete_work'))
  // Return to a wide graph through a result outside the initial map viewport.
  tasks.unshift(...Array.from({ length: 6 }, (_, index) => ({
    ...task(data, '并行核对记录 ' + index, 'completed'), id: 'task-extra-' + index, createdAtMs: now - 400000,
    acceptance: report.acceptance,
  })))
  await button(last, '查看流程').click()
  await page.waitForFunction(() => document.querySelectorAll('.cete_flow_node').length === 9)
  const map = drawer.locator('.cete_flow_scroll')
  assert.ok(await map.evaluate(el => el.scrollLeft > 0))
  await checkVisible(map.locator('.cete_flow_node:has([aria-pressed=true])'), map)
  const pair = map.locator('.cete_flow_people[data-stacked=true]').first()
  await checkChips(pair, [data.name, qa.name])
  assert.ok(await pair.evaluate(el => el.getBoundingClientRect().bottom <= el.nextElementSibling.getBoundingClientRect().top))
  // Both gutters should shrink evenly to fit a long name on narrow screens.
  await page.setViewportSize(desktop)
  data.name = '数据分析专员'
  qa.name = '独立验收负责人'
  stats.status = 'paused'
  delete stats.result
  delete stats.completedAtMs
  report.status = 'waiting'
  delete report.completedAtMs
  delete report.acceptance.reviews
  delete report.result
  stats.question = { id: 'new', question: '请确认口径', options: [], askedAtMs: now }
  tasks.splice(0, 6)
  await page.reload()
  await openIssue(stats.objective)
  await page.setViewportSize({ width: 320, height: 844 })
  await graph.locator('.cete_flow_node').first().waitFor()
  await checkLayout(drawer)
  await capture('cete-flow-long', drawer)
  await capture('cete-flow-compact-links', map)
  await checkChips(graph, [data.name, study.name, lead.name, qa.name])
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await checkHover(chatLink(graph, data))
  assert.ok(await chatLink(graph, data).evaluate(el => {
    const name = el.querySelector('.cete_md_bot_name')
    const arrow = getComputedStyle(el.querySelector('.cete_md_bot_avatar'), '::before')
    const range = document.createRange()
    range.selectNodeContents(name)
    return range.getBoundingClientRect().width <= name.getBoundingClientRect().width && arrow.transitionDuration === '0s'
  }))
  await chatLink(graph, data).click()
  await title.filter({ hasText: data.name }).waitFor()
  delete stats.question
  await page.setViewportSize(desktop)
  stats.pauseReason = 'verification'
  stats.verifierId = 'cete:room-review'
  stats.acceptance = { reviewer: { id: qa.id, name: qa.name }, criteria: [], reworks: [], maxReworks: 0,
    checks: { files: ['conversion.ts'], command: 'pnpm test' },
    reviews: [{ outcome: 'paused', source: 'host', failedCheck: true, reason: '验收命令退出码为 1。',
      atMs: now, preview: '已提交计算函数。', proofs: ['pnpm test · exit 1'] }] }
  await page.reload()
  await shell.locator('.cete_item').filter({ has: page.getByText(room.name, { exact: true }) }).click()
  await drawer.locator('[role=tab][data-section=flow][aria-selected=true]').waitFor()
  await graph.locator('.cete_flow_action').filter({ hasText: stats.objective }).click()
  await page.setViewportSize({ width: 320, height: 844 })
  const panel = drawer.locator('.cete_inspect_task')
  await button(panel, '修复并复验').waitFor()
  await panel.getByText('测试未通过', { exact: true }).waitFor()
  await panel.locator('.cete_review_excerpt').getByText('执行人会先核对文件，尝试修复后重跑原测试。').waitFor()
  await checkLayout(drawer)
  assert.ok(await panel.locator('.cete_review_excerpt').evaluate(el => el.scrollHeight <= el.clientHeight + 1))
  await capture('fix-retest', panel)
  stats.reviewPhase = 'review'
  stats.reviewQueuedAtMs = now
  stats.acceptance.reviews = [{ source: 'host', outcome: 'paused', interrupted: true,
    atMs: now, preview: '', reason: '未收到有效结论，可以重试验收。' }]
  await page.setViewportSize(desktop)
  await page.reload()
  await shell.locator('.cete_item').filter({ has: page.getByText(room.name, { exact: true }) }).click()
  await drawer.locator('[role=tab][data-section=flow][aria-selected=true]').waitFor()
  await graph.locator('.cete_flow_action').filter({ hasText: stats.objective }).click()
  await page.setViewportSize({ width: 320, height: 844 })
  await button(panel, '继续验收').waitFor()
  await panel.getByText('验收中断', { exact: true }).waitFor()
  assert.equal(await button(panel, '修复并复验').count(), 0)
  assert.equal(await panel.getByText('第 2 版', { exact: true }).count(), 0)
  await checkLayout(drawer)
  await capture('resume-review', panel)
  await button(panel, '继续验收').click()
  await graph.locator('.cete_flow_node').filter({ hasText: stats.objective }).getByText('已交稿，等待验收', { exact: true }).waitFor()
  await button(panel, '暂停').waitFor()
  assert.equal(await panel.locator('.cete_review_heading').getByText('验收中断').count(), 0)
  assert.equal(stats.status, 'pending')
  delete stats.reviewPhase
  delete stats.reviewQueuedAtMs
  stats.status = 'paused'
  stats.pauseReason = 'verification'
  stats.acceptance.reviews = [{ outcome: 'paused', source: 'reviewer', reason: '需要核对未成交月份的处理。',
    atMs: now, preview: '已提交计算函数。', proofs: ['pnpm test · exit 0'],
    probe: { input: '订单数为 0，复购人数为 0', expected: '显示暂无数据，避免除以零。' } }]
  await page.setViewportSize(desktop)
  await page.reload()
  await shell.locator('.cete_item').filter({ has: page.getByText(room.name, { exact: true }) }).click()
  await drawer.locator('[role=tab][data-section=flow][aria-selected=true]').waitFor()
  await graph.locator('.cete_flow_action').filter({ hasText: stats.objective }).click()
  await page.setViewportSize({ width: 320, height: 844 })
  await button(panel, '核实用例').waitFor()
  await panel.getByText('复核人提出的用例', { exact: true }).click()
  await panel.getByText('预期结果（待核实）', { exact: true }).waitFor()
  assert.equal(await panel.getByText('测试未通过', { exact: true }).count(), 0)
  await checkLayout(drawer)
  await capture('review-example', panel)
  messages.findLast(m => m.reviewTaskId === report.id).reviewLimited = true
  report.acceptance.plan = { scope: 'limited', summary: '没有可执行的回归测试' }
  await page.setViewportSize(desktop)
  await page.reload()
  await shell.locator('.cete_item').filter({ has: page.getByText(room.name, { exact: true }) }).click()
  await turn.getByText('未运行回归测试', { exact: true }).waitFor()
  assert.equal(await turn.locator('.cete_review_passed').count(), 0)
  for (const width of [1360, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await checkLayout(turn)
    await capture('limited-review-' + width, turn)
  }
  assert.deepEqual(errors, [])
  console.log('Room issues, flow, results and checklist passed')
} catch (error) {
  if (process.env.CETE_SHOTS) await page.screenshot({ path: process.env.CETE_SHOTS + '/room-debug.png' })
  throw error
} finally { await close() }
