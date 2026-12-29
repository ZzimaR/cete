// Run only on a disposable DSH Web profile.
import { closeBrowser } from './starter-fixture.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { openUtility } from './navigation.mjs'

const url = process.env.CETE_WEB_URL
assert.ok(url)
const browser = await chromium.launch(process.env.CETE_BROWSER_CHANNEL ? { channel: process.env.CETE_BROWSER_CHANNEL } : {})
const desktop = { width: 1360, height: 850 }
const page = await browser.newPage({ viewport: desktop, locale: 'zh-CN' })
const errors = []
page.on('pageerror', e => errors.push(e.message))
page.setDefaultTimeout(10000)
const shell = page.locator('.cete_shell')
const editor = shell.locator('.cete_agent_page, .cete_editor_modal')
async function checkLayout() {
  const overflowing = () => editor.evaluate(root => [root, ...root.querySelectorAll(
    '.cete_modal_body, .cete_editor_memory, .cete_memory_line, .cete_memory_entry, .cete_memory_control, .cete_mem_suggest, .cete_line_tabs'
  )].filter(n => n.scrollWidth > n.clientWidth + 1).map(n => n.className))
  // The compact layout follows a viewport change a few frames later.
  for (let i = 0; i < 20 && (await overflowing()).length; i++) await page.waitForTimeout(50)
  assert.deepEqual(await overflowing(), [])
}
async function shot(name) {
  await checkLayout()
  if (process.env.CETE_SHOTS) await editor.screenshot({ path: process.env.CETE_SHOTS + '/' + name + '.png', animations: 'disabled' })
}
async function selectPlace(center, name) {
  await center.getByRole('combobox', { name: '记忆范围' }).selectOption({ label: name })
}
async function selectStatus(center, name) {
  await center.getByRole('button', { name: '筛选', exact: true }).click()
  await center.getByRole('menuitemradio', { name: new RegExp('^' + name) }).click()
}
async function choose(card, name) {
  await card.getByRole('button', { name: '更多操作' }).click()
  await card.getByRole('menuitem', { name, exact: true }).click()
}
/** The heading above a memory says where it is used. */
const placeOf = card => card.locator('xpath=ancestor::section[1]').locator('.cete_place')

async function showDetails(card) {
  await card.waitFor()
  if (!await card.locator('.cete_memory_panel').count()) await choose(card, '详情')
}

async function edit(name, tab) {
  const item = shell.locator('.cete_item').filter({ has: page.getByText(name, { exact: true }) })
  // Closing a host dialog moves the pointer away, and the button only works while the row is hovered.
  for (let left = 3; ; left--) {
    await item.hover()
    try {
      await item.locator('.cete_item_edit').click({ timeout: 2000 })
      break
    } catch (error) { if (!left) throw error }
  }
  await editor.getByRole('tab', { name: tab, exact: true }).click()
  await editor.locator('.cete_memory_entry').first().waitFor()
}
try {
  await page.goto(url)
  await page.getByRole('button', { name: /^(Continue|继续)$/ }).first().click({ timeout: 2500 }).catch(() => {})
  await page.addLocatorHandler(page.locator('[role=presentation] > [aria-hidden=true]').first(), async () => {
    const proceed = page.getByRole('button', { name: /^(Continue|继续)$/ }).first()
    if (await proceed.isVisible()) await proceed.click({ timeout: 600 }).catch(() => {})
    else await page.locator('[role=presentation] > [aria-hidden=true]').first().click({
      timeout: 1000, position: { x: page.viewportSize().width - 4, y: 4 },
    }).catch(() => {})
  }, { noWaitAfter: true })
  const { bot, room } = await page.evaluate(async () => {
    const post = async (name, body) => {
      const r = await fetch('/api/cete/' + name + '-save', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      if (!r.ok) throw Error(await r.text())
      return r.json()
    }
    const { bot } = await post('bots', { name: '数据鱼', kind: 'bot', description: '负责业务指标与趋势分析',
      roleMemory: { enabled: true, content: '分析月报时先给结论，再解释变化原因。涉及比率时，写清分子、分母和统计周期。' } })
    const { bot: peer } = await post('bots', { name: '月报复核鱼', kind: 'bot' })
    await post('bots', { name: '复核讨论组', kind: 'room', memberIds: [bot.id, peer.id] })
    const { bot: room } = await post('bots', { name: '增长分析组', kind: 'room', memberIds: [bot.id, peer.id],
      channelMemory: '每月复盘复购率和流失原因。数据鱼负责计算，月报复核鱼独立核对统计口径与原始数据。' })
    const memory = (target, content, type, more = {}) => post('memories', { scope: target.kind, scopeId: target.id, content, type, ...more })
    await memory(peer, 'UNRELATED', 'fact')
    await memory(bot, '周报图表优先展示最近 8 周的变化。', 'preference')
    await memory(bot, '单独讨论时，先列出需要我补充的数据。', 'preference', { dmOnly: true })
    await memory(bot, '比较不同月份时，先检查两个样本是否覆盖完整自然月。', 'constraint')
    await memory(room, '月报由月报复核鱼验收后再交付。', 'decision')
    const { memory: old } = await memory(room, '复购率以当月下单人数为分母。', 'decision')
    await memory(room, '复购率以当月实付人数为分母。', 'decision', { status: 'pending', suggestedAction: 'update', targetMemoryId: old.id, previousContent: old.content })
    return { bot, room }
  })
  await page.reload()
  await page.getByRole('button', { name: 'Cete', exact: true }).first().click()
  await edit(bot.name, '记忆')
  assert.doesNotMatch(await editor.innerText(), /UNRELATED|当月下单/)
  await shot('memory-agent')
  const toggle = editor.getByRole('switch')
  await toggle.click()
  assert.equal(await toggle.getAttribute('aria-checked'), 'false')
  await page.setViewportSize({ width: 360, height: 780 })
  await shot('memory-agent-mobile')
  await page.setViewportSize(desktop)
  await editor.getByRole('button', { name: '保存', exact: true }).click()
  await editor.locator('.cete_agent_save').waitFor({ state: 'detached' })
  await edit(bot.name, '记忆')
  assert.equal(await toggle.getAttribute('aria-checked'), 'false')
  assert.equal(await editor.getByLabel('长期说明', { exact: true }).inputValue(), bot.roleMemory.content)
  await editor.getByRole('button', { name: '返回', exact: true }).click()
  await edit(room.name, '群聊记忆')
  assert.doesNotMatch(await editor.innerText(), /UNRELATED|单独讨论|周报图表/)
  await shot('memory-room')
  await page.setViewportSize({ width: 320, height: 720 })
  await checkLayout()
  await page.setViewportSize(desktop)
  await editor.getByRole('button', { name: '确认更新' }).click()
  await editor.locator('.cete_memory_entry').filter({ hasText: '实付人数' }).waitFor()
  assert.doesNotMatch(await editor.innerText(), /下单人数/)
  await toggle.click()
  await editor.getByRole('button', { name: '保存', exact: true }).click()
  await editor.waitFor({ state: 'hidden' })
  await edit(room.name, '群聊记忆')
  assert.equal(await toggle.getAttribute('aria-checked'), 'false')
  assert.equal(await editor.getByLabel('群备忘', { exact: true }).inputValue(), room.channelMemory)
  await editor.getByRole('button', { name: '关闭', exact: true }).click()
  await openUtility(shell, '记忆中心')
  await shell.locator('.cete_place button').filter({ hasText: bot.name }).first().click()
  await editor.getByRole('tab', { name: '记忆', selected: true }).waitFor()
  assert.equal(await toggle.getAttribute('aria-checked'), 'false')
  await editor.getByRole('button', { name: '返回', exact: true }).click()
  await page.evaluate(async ({ room, bot }) => {
    async function post(path, body) {
      const response = await fetch('/api/cete/' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      if (!response.ok) throw Error(await response.text())
      return response.json()
    }
    await post('bots-save', { ...room, useRoleMemory: true })
    await post('memories-save', { scope: 'room', scopeId: room.id, type: 'decision',
      content: '本期活动只统计已签收的订单。', expiresAtMs: Date.now() - 86400000 })
    const origin = { scope: 'bot', scopeId: bot.id, type: 'constraint', sourceConversationId: room.id }
    await post('memories-save', { ...origin, sourceConversationId: bot.id, dmOnly: false, content: '周报草稿只交给我。' })
    const local = { ...origin, sourceConversationId: bot.id, dmOnly: true }
    const { memory: prior } = await post('memories-save', { ...local, content: '每周三核对设备库存。' })
    await post('memories-save', { ...local, status: 'pending', suggestedAction: 'add',
      content: '每周五核对设备库存。', targetMemoryId: prior.id, previousContent: prior.content })
    await post('memories-save', { ...origin, sourceConversationId: bot.id, dmOnly: true,
      status: 'pending', suggestedAction: 'add', content: '周报改为四点交付。' })
    await post('memories-save', { ...origin, scope: 'room', scopeId: room.id, lessonKind: 'correction',
      content: '比较月度复购率时，两个自然月都以当月实付人数为分母。' })
    await post('memories-save', { ...origin, lessonTaskId: 'task-795c3d', lessonKind: 'rework',
      content: '交付月报前，先用原始人数复算百分比，再核对环比变化是否用百分点表示。' })
    await post('memories-save', { ...origin, lessonTaskId: 'task-81b342', lessonKind: 'review',
      status: 'pending', suggestedAction: 'add', content: '汇总各渠道的转化率时，先合并去重后的分子和分母，再计算整体转化率。' })
  }, { room, bot })
  await page.reload()
  await page.getByRole('button', { name: 'Cete', exact: true }).first().click()
  const nav = shell.getByRole('navigation', { name: 'Cete 工作台' })
  await openUtility(shell, '记忆中心')
  const center = shell.locator('.cete_memory_center')
  for (const name of ['待确认', '已归档']) {
    await selectStatus(center, name)
    await center.getByRole('button', { name: '取消筛选：' + name }).click()
    await center.getByRole('button', { name: '取消筛选：' + name }).waitFor({ state: 'detached' })
  }
  // The keyboard reaches every choice, and Escape returns to the button.
  const filter = center.getByRole('button', { name: '筛选', exact: true })
  await filter.press('Enter')
  await center.getByRole('menuitemradio', { name: /^使用中/ }).and(page.locator(':focus')).waitFor()
  await page.keyboard.press('ArrowDown')
  await center.getByRole('menuitemradio', { name: /^待确认/ }).and(page.locator(':focus')).waitFor()
  await page.keyboard.press('Escape')
  await center.getByRole('menuitemradio').first().waitFor({ state: 'detached' })
  await center.locator('.cete_memory_waiting').click()
  const addition = center.locator('.cete_memory_card').filter({ hasText: '周报改为四点交付' })
  await addition.getByRole('button', { name: '确认新增' }).waitFor()
  await addition.getByRole('button', { name: '忽略' }).click()
  await addition.waitFor({ state: 'detached' })
  const choice = center.locator('.cete_memory_card').filter({ hasText: '每周五核对设备库存' })
  await choice.getByRole('button', { name: '两条都留' }).waitFor()
  assert.doesNotMatch(await choice.innerText(), /暂停引用/)
  for (const width of [320, 1360]) {
    await page.setViewportSize({ width, height: 800 })
    await choice.getByRole('button', { name: '替换原记录' }).click({ trial: true })
    assert.deepEqual(await choice.evaluate(el => [el, ...el.querySelectorAll('.cete_memory_actions, .cete_mem_suggest_diff')]
      .filter(n => n.scrollWidth > n.clientWidth + 1).map(n => n.className)), [])
    if (process.env.CETE_SHOTS) await choice.screenshot({ path: process.env.CETE_SHOTS + '/replace-' + width + '.png', animations: 'disabled' })
  }
  await page.setViewportSize(desktop)
  await choice.getByRole('button', { name: '替换原记录' }).click()
  await choice.waitFor({ state: 'detached' })
  await selectStatus(center, '使用中')
  await center.getByText('每周五核对设备库存。', { exact: true }).first().waitFor()
  assert.equal(await center.getByText('每周三核对设备库存。', { exact: true }).count(), 0)
  const legacy = center.locator('.cete_memory_card').filter({ hasText: '周报草稿只交给我' })
  await legacy.getByText('来自单聊 · 群聊可用').waitFor()
  await legacy.getByRole('button', { name: '编辑', exact: true }).click()
  await center.getByLabel('仅用于你和该智能体的单聊').check()
  await center.getByRole('button', { name: '保存记忆', exact: true }).click()
  await placeOf(legacy).getByText('只在单聊里用', { exact: true }).waitFor()
  const revisions = center.locator('.cete_memory_card').filter({ hasText: '复购率以当月实付人数' })
  // A late pin response must refresh the active tab, not put the previous rows into it.
  const held = Promise.withResolvers()
  const release = Promise.withResolvers()
  await page.route('**/api/cete/memories-save', async route => {
    const response = await route.fetch()
    held.resolve()
    await release.promise
    await route.fulfill({ response })
  }, { times: 1 })
  await revisions.getByRole('button', { name: '置顶', exact: true }).click()
  await held.promise
  await selectStatus(center, '已归档')
  await center.getByText('没有已归档的记忆。').waitFor()
  const refreshed = page.waitForResponse(r => r.url().includes('/api/cete/memories?'))
  release.resolve()
  assert.equal(new URL((await refreshed).url()).searchParams.get('status'), 'archived')
  await selectStatus(center, '使用中')
  // Only the approved conclusion crosses the boundary. The source remains private.
  await choose(legacy, '共享结论')
  await legacy.getByRole('combobox', { name: '共享到群聊' }).selectOption({ label: room.name })
  const statement = legacy.getByRole('textbox', { name: '可共享的结论' })
  assert.equal(await statement.inputValue(), '')
  await statement.fill('每周五前核对月报数字。')
  for (const width of [1360, 320]) {
    await page.setViewportSize({ width, height: 820 })
    await statement.scrollIntoViewIfNeeded()
    assert.deepEqual(await legacy.evaluate(el => [el, ...el.querySelectorAll('.cete_decision_share,.cete_memory_meta,.cete_textarea')]
      .filter(n => n.scrollWidth > n.clientWidth + 1).map(n => n.className)), [])
    if (process.env.CETE_SHOTS) await legacy.screenshot({ path: process.env.CETE_SHOTS + '/publish-' + width + '.png', animations: 'disabled' })
  }
  await page.setViewportSize(desktop)
  const pinInRoom = legacy.getByRole('checkbox', { name: '在本群置顶，优先加载这条约定' })
  assert.equal(await pinInRoom.isChecked(), false)
  await pinInRoom.check()
  // Switching recipients must not carry the previous draft or priority.
  await legacy.getByRole('combobox', { name: '共享到群聊' }).selectOption({ label: '复核讨论组' })
  assert.equal(await statement.inputValue(), '')
  assert.equal(await pinInRoom.isChecked(), false)
  assert.equal(await legacy.getByRole('button', { name: '保存为群决定' }).isDisabled(), true)
  await statement.fill('不应转给原群。')
  await legacy.getByRole('combobox', { name: '共享到群聊' }).selectOption({ label: room.name })
  assert.equal(await statement.inputValue(), '')
  await statement.fill('每周五前核对月报数字。')
  await pinInRoom.check()
  const published = page.waitForRequest(req => req.url().endsWith('/api/cete/memories-publish'))
  await legacy.getByRole('button', { name: '保存为群决定' }).click()
  assert.doesNotMatch((await published).postData(), /周报草稿只交给我/)
  assert.equal((await published).postDataJSON().pinned, true)
  const releaseCard = center.locator('.cete_memory_card').filter({ has: page.locator('.cete_memory_content', { hasText: '每周五前核对月报数字。' }) })
  for (const note of ['已共享', '已置顶']) await releaseCard.locator('.cete_memory_notes').getByText(note, { exact: true }).waitFor()
  assert.equal(await releaseCard.getByRole('button', { name: '编辑', exact: true }).count(), 0)
  await legacy.getByRole('button', { name: '编辑', exact: true }).click()
  const sourceEditor = center.locator('.cete_center_editor')
  const shareNote = sourceEditor.getByRole('note')
  await shareNote.getByText(/修改原文会停用 1 个群/).waitFor()
  await page.setViewportSize({ width: 320, height: 820 })
  await shareNote.scrollIntoViewIfNeeded()
  assert.ok(await shareNote.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  if (process.env.CETE_SHOTS) await sourceEditor.screenshot({ path: process.env.CETE_SHOTS + '/edit-shared.png', animations: 'disabled' })
  await sourceEditor.getByText('取消', { exact: true }).click()
  await page.setViewportSize(desktop)
  await releaseCard.waitFor()
  await legacy.getByText('已共享到 1 个群').waitFor()
  await choose(legacy, '管理共享')
  await legacy.getByRole('button', { name: '撤回共享' }).click()
  await releaseCard.waitFor({ state: 'detached' })
  await placeOf(legacy).getByText('只在单聊里用', { exact: true }).waitFor()
  await revisions.getByRole('button', { name: '取消置顶' }).click()
  await revisions.getByRole('button', { name: '置顶', exact: true }).waitFor()
  assert.equal(await revisions.getByRole('button', { name: '修订记录' }).count(), 0)
  await showDetails(revisions)
  await revisions.getByRole('button', { name: '修订记录' }).click()
  await revisions.getByText('复购率以当月下单人数为分母。', { exact: true }).waitFor()
  await revisions.getByText('用此版编辑').click()
  const form = center.locator('.cete_center_editor')
  assert.match(await form.locator('textarea').inputValue(), /下单人数/)
  assert.equal(await form.getByRole('note').count(), 0)
  await form.getByText('取消', { exact: true }).click()
  await selectStatus(center, '已过期 ?1')
  await center.getByRole('button', { name: '重新启用' }).click()
  const changeMode = async name => {
    await form.getByRole('combobox', { name: '保留方式' }).selectOption({ label: name })
  }
  await changeMode('到指定日期过期')
  assert.ok(await form.locator('input[type=date]').inputValue())
  await changeMode('长期未引用后过期')
  await form.getByRole('spinbutton').fill('45')
  await form.getByText('保存记忆', { exact: true }).click()
  await center.getByText('没有已过期的记忆。').waitFor()
  await selectStatus(center, '使用中')
  await selectPlace(center, room.name)
  await center.getByText('45 天未引用后过期').waitFor()
  for (const width of [1360, 360, 320]) {
    await page.setViewportSize({ width, height: width > 400 ? 900 : 820 })
    await page.mouse.move(0, 0)
    await center.evaluate(el => { el.scrollTop = 0 })
    assert.deepEqual(await center.evaluate(el => [el, ...el.querySelectorAll('.cete_memory_bar,.cete_memory_card,.cete_place')]
      .filter(n => n.scrollWidth > n.clientWidth + 1).map(n => n.className)), [])
    if (process.env.CETE_SHOTS && width > 320) await center.screenshot({ path: process.env.CETE_SHOTS + '/simple-' + width + '.png', animations: 'disabled' })
  }
  await page.setViewportSize(desktop)
  assert.equal(await revisions.getByRole('button', { name: '修订记录' }).count(), 0)
  await showDetails(revisions)
  await revisions.getByRole('button', { name: '修订记录' }).click()
  await revisions.getByText('用此版编辑').waitFor()
  for (const width of [1360, 360, 320]) {
    await page.setViewportSize({ width, height: width > 400 ? 940 : 840 })
    await page.mouse.move(0, 0)
    await center.evaluate(el => { el.scrollTop = 0 })
    await center.evaluate(el => Promise.all(el.getAnimations({ subtree: true }).filter(a => a.effect.getTiming().iterations === 1).map(a => a.finished.catch(() => {}))))
    assert.deepEqual(await center.evaluate(el => [el, ...el.querySelectorAll('.cete_memory_card,.cete_memory_bar,.cete_version_row,.cete_memory_panel')]
      .filter(n => n.scrollWidth > n.clientWidth + 1).map(n => n.className)), [])
    if (process.env.CETE_SHOTS && width > 320) await revisions.screenshot({ path: process.env.CETE_SHOTS + '/revision-' + width + '.png', animations: 'disabled' })
    if (process.env.CETE_SHOTS && width > 320) await center.screenshot({ path: process.env.CETE_SHOTS + '/lifetime-' + width + '.png', animations: 'disabled' })
  }
  await page.setViewportSize(desktop)
  // Exercise the badge without requiring a live model in the browser suite.
  const lessonList = '**/api/cete/memories?*lessonsOnly=1*'
  await page.route(lessonList, async route => {
    const response = await route.fetch()
    const json = await response.json()
    for (const m of json.memories) if (m.lessonTaskId === 'task-795c3d') {
      m.supportCount = 2
      m.lastSupportedAtMs = Date.now()
    }
    await route.fulfill({ response, json })
  })
  await selectPlace(center, '全部记忆')
  await selectStatus(center, '经验学习')
  const rework = center.locator('.cete_memory_card').filter({ hasText: '返工通过' })
  await showDetails(rework)
  await center.getByText('验收佐证 2 次').waitFor()
  assert.match(await center.locator('.cete_support').getAttribute('title'), /最近 32 次/)
  await center.getByText('验收退回', { exact: true }).waitFor()
  assert.equal(await center.locator('.cete_memory_card').count(), 3)
  assert.equal(await center.getByText('只在「' + room.name + '」里用', { exact: true }).count(), 1)
  assert.doesNotMatch(await center.innerText(), /UNRELATED|周报图表/)
  for (const [width, height] of [[1360, 850], [360, 820], [320, 700]]) {
    await page.setViewportSize({ width, height })
    await center.evaluate(el => Promise.all(el.getAnimations({ subtree: true }).filter(a => a.effect.getTiming().iterations === 1).map(a => a.finished.catch(() => {}))))
    assert.deepEqual(await center.evaluate(el => [el, ...el.querySelectorAll('.cete_memory_card,.cete_memory_notes,.cete_place,.cete_lesson_help,.cete_memory_actions,.cete_memory_bar')]
      .filter(n => n.scrollWidth > n.clientWidth + 1).map(n => n.className)), [])
    if (process.env.CETE_SHOTS && width > 320) await center.screenshot({ path: process.env.CETE_SHOTS + '/lessons-' + width + '.png', animations: 'disabled' })
  }
  await page.setViewportSize(desktop)
  await page.unroute(lessonList)
  await center.getByRole('button', { name: '确认记住' }).click()
  await center.getByRole('button', { name: '确认记住' }).waitFor({ state: 'detached' })
  await showDetails(rework)
  await rework.getByRole('button', { name: '查看来源' }).click()
  await rework.getByText('无法读取原任务，经验仍可管理。').waitFor()
  await rework.getByRole('button', { name: '收起来源' }).click()
  await page.route('**/api/cete/tasks?*taskId=task-795c3d*', route => route.fulfill({ json: { tasks: [{
    id: 'task-795c3d', status: 'completed', mode: 'async', conversationId: room.id,
    ownerId: bot.id, ownerName: bot.name, requesterId: 'user', objective: '核对月报', createdAtMs: Date.now(),
    acceptance: { reviewer: { id: room.memberIds[1], name: '月报复核鱼' }, criteria: [], maxReworks: 1, reworks: [],
      reviews: [{ atMs: Date.now(), preview: '初稿', outcome: 'returned', reason: '需要核对百分比' }] },
  }] } }))
  await showDetails(rework)
  await rework.getByRole('button', { name: '查看来源' }).click()
  await rework.locator('.cete_timeline').waitFor()
  await rework.getByRole('button', { name: '收起来源' }).click()
  await rework.getByRole('button', { name: '编辑', exact: true }).click()
  assert.equal(await center.getByLabel('记忆作用域', { exact: true }).count(), 0)
  const add = form.getByRole('button', { name: '添加例外' })
  const saveRule = form.locator('button[type=submit]')
  await add.click()
  assert.equal(await saveRule.isDisabled(), true)
  await form.getByLabel('例外条件').fill('缺少上月数据')
  await form.getByLabel('例外做法').fill('标注暂无可比数据，省略环比。')
  await add.click()
  await form.getByLabel('例外条件').last().fill('缺少上月数据')
  await form.getByLabel('例外做法').last().fill('重复规则')
  assert.equal(await saveRule.isDisabled(), true)
  await form.getByRole('button', { name: '移除例外' }).last().click()
  for (const width of [320, 360, 1360]) {
    await page.setViewportSize({ width, height: 980 })
    assert.deepEqual(await form.evaluate(el => [el, ...el.querySelectorAll('.cete_rule_editor,.cete_rule_inputs,.cete_field')]
      .filter(n => n.scrollWidth > n.clientWidth + 1).map(n => n.className)), [])
    if (process.env.CETE_SHOTS && width > 320) await form.screenshot({ path: process.env.CETE_SHOTS + '/conditions-editor-' + width + '.png', animations: 'disabled' })
  }
  await saveRule.click()
  await center.locator('.cete_center_editor').waitFor({ state: 'detached' })
  await rework.getByText('缺少上月数据').waitFor()
  await page.mouse.move(0, 0)
  for (const width of [1360, 360, 320]) {
    await page.setViewportSize({ width, height: 960 })
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
    if (process.env.CETE_SHOTS && width > 320) await rework.screenshot({ path: process.env.CETE_SHOTS + '/conditions-' + width + '.png', animations: 'disabled' })
    assert.deepEqual(await rework.evaluate(el => [el, ...el.querySelectorAll('.cete_rule,.cete_rule_row')]
      .filter(n => n.scrollWidth > n.clientWidth + 1).map(n => [n.className, n.clientWidth, n.scrollWidth])), [], 'Rule layout at ' + width)
  }
  await page.setViewportSize(desktop)
  await rework.getByRole('button', { name: '编辑', exact: true }).click()
  assert.equal(await form.getByLabel('例外条件').inputValue(), '缺少上月数据')
  await form.getByRole('button', { name: '移除例外' }).click()
  await saveRule.click()
  await rework.getByText('缺少上月数据').waitFor({ state: 'detached' })
  await showDetails(rework)
  await rework.getByRole('button', { name: '修订记录' }).click()
  await rework.locator('.cete_version_list').getByText('缺少上月数据').waitFor()
  await choose(rework, '归档')
  await rework.waitFor({ state: 'detached' })
  await selectStatus(center, '已归档')
  const remove = rework.getByRole('button', { name: '永久删除' })
  const deleteDialog = page.getByRole('alertdialog', { name: '永久删除这条记忆？' })
  await remove.click()
  await deleteDialog.getByText(/删除后无法恢复/).waitFor()
  await page.keyboard.press('Escape')
  await deleteDialog.waitFor({ state: 'hidden' })
  await remove.click()
  await deleteDialog.getByRole('button', { name: '永久删除' }).click()
  await rework.waitFor({ state: 'detached' })
  await deleteDialog.waitFor({ state: 'hidden' })
  await releaseCard.waitFor()
  assert.equal(await releaseCard.getByRole('button', { name: '恢复', exact: true }).count(), 0)
  await releaseCard.getByRole('button', { name: '永久删除' }).click()
  await deleteDialog.getByRole('button', { name: '永久删除' }).click()
  await center.getByText('没有已归档的记忆。').waitFor()
  await selectStatus(center, '使用中')
  await page.evaluate(async id => {
    for (const content of ['增长月报统一按实付人数统计复购率。\n例外「只有预售订单」：暂不计算复购率。',
      '复购率的分母采用当月实付人数。\n例外「当月实付人数为零」：显示暂无数据。']) {
      const response = await fetch('/api/cete/memories-save', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ scope: 'room', scopeId: id, content, type: 'decision', lessonKind: 'correction', sourceConversationId: id }) })
      if (!response.ok) throw Error(await response.text())
    }
  }, room.id)
  await selectPlace(center, room.name)
  const group = center.locator('section.cete_consolidation')
  const summary = '增长月报的复购率以当月实付人数为分母。'
  await page.route('**/api/cete/memories-consolidate', async route => {
    const body = route.request().postDataJSON()
    if (body.action !== 'draft') return route.continue()
    assert.equal(body.sources.length, 2)
    await route.fulfill({ json: { ok: true, summary } })
  })
  await center.locator('.cete_memory_card').filter({ hasText: '预售订单' }).waitFor()
  await center.locator('.cete_memory_menu').click()
  await center.getByRole('menuitem', { name: '归纳记忆' }).click()
  const generate = group.getByRole('button', { name: '生成草稿' })
  for (const label of ['预售订单','实付人数为零']) {
    assert.equal(await generate.isDisabled(), true)
    await group.getByRole('checkbox', { name: new RegExp(label) }).check()
  }
  const manual = group.getByRole('textbox', { name: '共同做法' })
  await manual.fill('一行\n另起一行')
  await group.getByText('请将共同做法写在一行内。').waitFor()
  assert.equal(await group.getByRole('button', { name: '确认归纳' }).isDisabled(), true)
  await manual.clear()
  await generate.click()
  await group.getByText('将自动附上 2 条原文例外。').waitFor()
  const confirm = group.getByRole('button', { name: '确认归纳' })
  await generate.waitFor()
  await page.mouse.move(0, 0)
  for (const width of [320, 360, 1360]) {
    await page.setViewportSize({ width, height: 960 })
    assert.deepEqual(await group.evaluate(el => [el, ...el.querySelectorAll('.cete_source_choices,label,.cete_rule')]
      .filter(n => n.scrollWidth > n.clientWidth + 1).map(n => n.className)), [])
    if (process.env.CETE_SHOTS && width !== 320) await group.screenshot({ path: process.env.CETE_SHOTS + '/draft-' + width + '.png', animations: 'disabled' })
  }
  assert.equal(await manual.inputValue(), summary)
  await confirm.click()
  const expand = group.getByText('查看 2 条原文')
  await expand.click()
  await group.getByText(summary, { exact: true }).waitFor()
  assert.equal(await group.locator('.cete_memory_card').count(), 2)
  await page.mouse.move(0, 0)
  for (const width of [1360, 360, 320]) {
    await page.setViewportSize({ width, height: 950 })
    assert.deepEqual(await group.evaluate(el => [el,...el.querySelectorAll('.cete_memory_card,.cete_rule,.cete_rule_row,details')]
      .filter(n => n.scrollWidth > n.clientWidth + 1).map(n => n.className)), [])
    if (process.env.CETE_SHOTS && width !== 320) await group.screenshot({ path: process.env.CETE_SHOTS + '/summary-' + width + '.png', animations: 'disabled' })
  }
  await group.getByRole('button', { name: '解除归纳' }).click()
  await group.waitFor({ state: 'detached' })
  await center.locator('.cete_memory_card').filter({ hasText: '预售订单' }).waitFor()
  if (process.env.CETE_MEMORY_FIXTURE_DIR) {
    const { CeteMemoryService } = await import('../../packages/dsh-plugin/lib/index.js')
    const db = new CeteMemoryService(process.env.CETE_MEMORY_FIXTURE_DIR)
    const refresh = async () => {
      await selectPlace(center, '所有对话都会用到')
      await selectPlace(center, room.name)
    }
    try {
      const scope = { scope: 'room', scopeId: room.id }
      const notes = db.list(scope).filter(m => m.content.includes('预售订单') || m.content.includes('实付人数为零'))
      assert.equal(notes.length, 2)
      for (const time of ['周一上午 10 点', '周三下午 2 点']) {
        notes.push(db.create({ ...scope, content: '增长月报固定在每月首个' + time + '提交。' }))
      }
      await db.organization.discover(notes, () => true, async () => JSON.stringify({ findings: [
        { kind: 'merge', text: summary, indices: [0,1] },
        { kind: 'conflict', text: '增长月报的提交时间有两种约定，需要核对。', indices: [2,3] },
      ] }))
      await refresh()
      const panel = center.locator('.cete_organization')
      await panel.getByText('可能冲突').waitFor()
      for (const width of [320, 360, 1360]) {
        await page.setViewportSize({ width, height: 1000 })
        const assertFits = async () => assert.deepEqual(await panel.evaluate(el => [el,...el.querySelectorAll(
          'section,details,.cete_finding_footer,.cete_memory_actions,.cete_rule,.cete_memory_card,.cete_memory_badges')]
          .filter(n => n.scrollWidth > n.clientWidth + 1).map(n => [n.className,n.clientWidth,n.scrollWidth])), [])
        await assertFits()
        for (const button of await panel.locator('summary').all()) {
          await button.click()
          await panel.locator('.cete_memory_card').first().waitFor()
          await assertFits()
          await button.click()
          await panel.locator('.cete_memory_card').first().waitFor({ state: 'detached' })
        }
        await page.mouse.move(0, 0)
        if (process.env.CETE_SHOTS && width !== 320) await panel.screenshot({ path: process.env.CETE_SHOTS + '/organization-' + width + '.png', animations: 'disabled' })
      }
      await panel.getByRole('button', { name: '确认无冲突' }).click()
      await panel.getByText('可能冲突').waitFor({ state: 'detached' })
      await panel.getByRole('button', { name: '修改建议' }).click()
      await panel.getByLabel('共同做法').fill('复购率统一按当月实付人数计算。')
      await panel.getByRole('button', { name: '采纳归纳' }).click()
      await center.getByText('等待后续任务验证').waitFor()
      const [projection] = db.consolidations.visible(db.list(scope))
      const review = outcome => db.consolidations.recordReview({
        id: 'task-' + outcome, ownerId: bot.id, conversationId: room.id, objective: '月报数据口径',
        status: outcome === 'accepted' ? 'completed' : 'paused', result: '当月实付人数',
        acceptance: { reviewer: { id: room.memberIds[1] }, criteria: [], reworks: [],
          reviews: [{ outcome, preview: '当月实付人数', atMs: Date.now(), reason: outcome === 'accepted' ? '已核对当月实付人数' : '当月实付人数与本次核对口径不符' }] },
      }, '', [projection.id], true)
      review('accepted')
      await refresh()
      await group.getByText('独立验收佐证 1 次').waitFor()
      if (process.env.CETE_SHOTS) await group.screenshot({ path: process.env.CETE_SHOTS + '/validated.png', animations: 'disabled' })
      review('paused')
      await refresh()
      await group.getByText('验收出现异议，已暂停归纳并恢复原文。').waitFor()
      await group.getByText('查看验证记录').click()
      await group.getByText(/task-paused/).click()
      await group.getByText('无法读取原任务，经验仍可管理。').waitFor()
      await group.getByText(/task-paused/).click()
      if (process.env.CETE_SHOTS) await group.screenshot({ path: process.env.CETE_SHOTS + '/challenged.png', animations: 'disabled' })
      assert.equal(db.organization.visible(db.list(scope)).length, 0)
      await checkJudgment(page, shell, db, bot, room)
    } finally { db.dispose() }
  }
  assert.deepEqual(errors, [])
  console.log('Memory editor passed')
} finally {
  await closeBrowser(browser)
}


// Persist a real context trace and read it back through the ordinary message endpoint.
async function checkJudgment(page, shell, db, bot, room) {
  const { CeteStore, buildTurnContext } = await import('../../packages/dsh-plugin/lib/index.js')
  const store = new CeteStore(process.env.CETE_MEMORY_FIXTURE_DIR, { seedDefaults: false })
  const target = store.saveBot({ kind: 'room', name: '会员运营组', memberIds: room.memberIds, useRoleMemory: false })
  const add = (content, options = {}) => db.create({ scope: 'room', scopeId: target.id, content, type: 'decision', ...options })
  const userText = '帮我算一下本周的会员转化率。'
  const context = (options = {}) => buildTurnContext({ speaker: bot, room: target, baseSystemPrompt: '', allSkills: [],
    userText, memoryService: db, ...options }).trace
  const prior = add('本周会员转化率涉及的到店人数为 532 人。', { type: 'fact' })
  add('本周到店人数为 480 人。', { type: 'fact', status: 'pending', suggestedAction: 'update',
    previousContent: prior.content, targetMemoryId: prior.id })
  const save = (text, contextTrace) => store.appendMessage(target.id,
    { role: 'bot', senderId: bot.id, senderName: bot.name, status: 'done', text, contextTrace })
  store.appendMessage(target.id, { role: 'user', status: 'done', text: userText })
  const gap = context()
  assert.equal(gap.loadedMemories.length, 0)
  save('本周的到店人数有变动，请确认最新数据。', gap)
  add('会员转化率按新增会员人数除以到店人数计算。', { pinned: true })
  add('本周会员转化率统计覆盖所有门店。\n例外「试营业门店」：单独统计。', {
    lessonKind: 'correction', type: 'constraint', sourceConversationId: target.id })
  const note = add('会员转化率的原始数据来自门店签到表。', { type: 'fact' })
  const { requestKey } = await import('../../packages/core/src/memory/feedback.ts')
  const key = requestKey({ roomId:target.id, botId:bot.id, queryText:userText, includeBotMemory:false }, false)
  const ref = { id:note.id, updatedAtMs:note.updatedAtMs, key }
  for (const [i, signal] of ['accepted','returned','needed'].entries()) {
    db.feedback.record({ ...ref, key:key + (i === 2 ? '-ask' : '-task') },
      target.id,signal,'fixture-' + i,bot.id,'reviewer-' + i)
  }
  const judgments = new Map([[note.id, { label:'durable', cached:true, content:note.content, updated:note.updatedAtMs }]])
  save('我会按新增会员人数除以到店人数计算，试营业门店单列。请确认本周的到店人数。', context({ feedbackKey:key, judgments }))
  await page.reload()
  await page.getByRole('button', { name: 'Cete', exact: true }).first().click()
  await shell.locator('.cete_item').filter({ hasText: target.name }).first().click()
  const toggles = shell.locator('.cete_reply_footer > .cete_trace_wrap .cete_trace_toggle')
  for (const toggle of [toggles.first(), toggles.last()]) {
    await toggle.waitFor()
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
    await toggle.click()
  }
  const trace = shell.locator('.cete_trace_wrap').last()
  assert.equal(await shell.locator('.cete_use_gap').count(), 2)
  for (const label of ['本群决定', '默认约定', '本次要求优先', '可直接用', '需核对', '需向你求证', '复用了近期判断']) await trace.getByText(label).last().waitFor()
  if (process.env.CETE_FEEDBACK_DISABLED) {
    assert.equal(await trace.getByText('这条用错了').count(), 0)
    return
  }
  await trace.getByText('这条用错了').last().waitFor()
  assert.doesNotMatch(await trace.innerText(), /532|480/)
  for (const width of [320, 360, 1360]) {
    await page.setViewportSize({ width, height: 900 })
    await page.mouse.move(0,0)
    assert.deepEqual(await trace.evaluate(el => [el,...el.querySelectorAll('button,div,span')]
      .filter(n => n.clientWidth && n.scrollWidth > n.clientWidth + 1).map(n => n.className)), [])
    if (process.env.CETE_SHOTS && width !== 320) await trace.screenshot({
      path: process.env.CETE_SHOTS + '/feedback-trace-' + width + '.png', animations: 'disabled' })
  }
  await trace.locator('.cete_use_record').filter({ hasText:'门店签到表' }).getByText('这条用错了').click()
  await trace.getByText('已反馈，同样请求将重新核实').waitFor()
  if (process.env.CETE_SHOTS) await trace.screenshot({
    path: process.env.CETE_SHOTS + '/feedback-undo.png', animations:'disabled' })
  await trace.getByText('撤回反馈').click()
  await trace.getByText('撤回反馈').waitFor({ state:'detached' })
  await trace.locator('.cete_use_record').filter({ hasText:'门店签到表' }).getByText('这条用错了').click()
  await trace.getByText('撤回反馈').waitFor()
  await trace.getByText('管理记忆').click()
  const center = shell.locator('.cete_memory_center')
  await selectPlace(center, target.name)
  await center.locator('.cete_memory_card').filter({ hasText: '532' }).getByText('需向你求证').waitFor()
  const card = center.locator('.cete_memory_card').filter({ hasText:'门店签到表' })
  await card.getByText('1 项判断有分歧，暂不引用').waitFor()
  assert.equal(await card.getByText('重置判断').count(), 0)
  await showDetails(card)
  await card.getByText('用错反馈').waitFor()
  await card.getByText('1 项需重新核对').waitFor()
  for (const width of [320,360,1360]) {
    await page.setViewportSize({ width, height:900 })
    await page.mouse.move(0,0)
    assert.deepEqual(await card.evaluate(el => [el,...el.querySelectorAll('button,div')]
      .filter(n => n.clientWidth && n.scrollWidth > n.clientWidth+1).map(n => n.className)), [])
    if (process.env.CETE_SHOTS && width !== 320) await card.screenshot({
      path: process.env.CETE_SHOTS + '/feedback-card-' + width + '.png', animations:'disabled' })
  }
  await card.getByText('重置判断').click()
  await card.getByText('取消',{exact:true}).click()
  await card.getByText('重置判断').click()
  await card.getByText('确认清除').click()
  await card.getByText('判断反馈',{exact:true}).waitFor({ state:'detached' })
  assert.equal(db.get(note.id).content,note.content)
}
