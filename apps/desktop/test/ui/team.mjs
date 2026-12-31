// Teams from templates, reuse of an existing team, and the suggested reviewer.
import assert from 'node:assert/strict'
import { openApp } from './app.mjs'
import { openDock } from './navigation.mjs'

const { page, connect, close } = await openApp({ width: 1360, height: 860, colorScheme: 'dark', reducedMotion: 'reduce' })
try {
  page.setDefaultTimeout(15_000)
  const pageErrors = []
  page.on('pageerror', error => pageErrors.push(error.message))
  await connect()
  await page.reload()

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
    await shell.locator('.cete_item').first().waitFor()
    await openDock(shell)
  }
  await open()
  const initial = await getBots()
  let drafts = 0
  await page.route('**/api/cete/team-draft', route => {
    drafts++
    return route.abort()
  })
  await button('团队模板').click()
  const cards = wizard.locator('.cete_wizard_cards button:not([data-starter],[data-studio])')
  const titles = await cards.locator('strong').allTextContents()
  const catalog = wizard.locator('.cete_wizard_cards button')
  assert.equal(await catalog.count(), 9)
  const search = wizard.getByRole('searchbox')
  for (const [term, target] of [
    ['修复搭档', '软件开发组'], ['regression', '软件开发组'], ['Fix and verify', '软件开发组'],
    ['Software delivery', '软件开发组'], ['看板开发', '软件开发组'], ['需求评审组', '产品设计组'],
    ['文档验收组', '写作与文档组'], ['指标复算搭档', '数据分析工作室'], ['Research and analysis', '科研工作室'],
    ['访谈剪辑组', '视频创作组'], ['日程搭档', '生活规划组'], ['自由讨论', '鲸群议会'],
  ]) {
    await search.fill(term)
    assert.equal(await catalog.count(), 1, term)
    assert.ok((await catalog.locator('strong').innerText()).includes(target), term)
  }
  await search.fill('')
  await button('工程开发').click()
  assert.equal(await catalog.count(), 1)
  await button('全部').click()
  const software = cards.getByText('软件开发组', { exact: true })
  const engineeringTeam = async () => {
    await software.click()
    assert.equal(await wizard.locator('.cete_role_toggle').count(), 4)
    assert.equal(await wizard.getByLabel('协作模式').inputValue(), 'coordinator')
    await wizard.locator('.cete_agreement summary').click()
    await wizard.getByLabel('协作模式').selectOption('relay')
    await wizard.locator('.cete_role_toggle').first().click()
    await button('移除此成员').click()
  }
  const widths = []
  const check = async stage => {
    for (const width of [320, 390, 1360]) {
      await page.setViewportSize({ width, height: 800 })
      await wizard.evaluate(el => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      const overflow = await wizard.evaluate(el => [el, ...el.querySelectorAll('.cete_wizard_cards, .cete_wizard_row, .cete_wizard_cards button, .cete_wizard_members, .cete_wizard_members button')]
        .some(n => n.scrollWidth > n.clientWidth + 1))
      widths.push({ stage, width, overflow })
      if (process.env.CETE_SHOTS) await wizard.screenshot({ path: process.env.CETE_SHOTS + '/' + stage + width + '.png', animations: 'disabled' })
    }
  }
  await check('cards')
  const presets = []
  for (const title of titles) {
    await cards.getByText(title, { exact: true }).click()
    presets.push({ title, mode: await wizard.getByLabel('协作模式').inputValue(),
      agreement: !!(await wizard.getByLabel('群聊约定').inputValue()).trim() })
    await button('返回').click()
  }
  assert.equal((await getBots()).length, initial.length)
  const created = []
  for (let i = 0; i < 2; i++) {
    if (i) {
      await open()
      await button('团队模板').click()
    }
    await engineeringTeam()
    await wizard.locator('.cete_role_toggle').first().click()
    await button('移除此成员').click()
    const actions = ['choose', 'change mode', 'remove lead and tester']
    if (!i) await check('preview')
    const name = await wizard.getByLabel('群聊名称').inputValue()
    const field = wizard.getByLabel('群聊约定')
    assert.match(await field.inputValue(), /独立验证/)
    if (i) {
      if (!await field.isVisible()) await wizard.locator('.cete_agreement summary').click()
      await field.fill('独立核对，记录结果。')
    }
    const agreement = await field.inputValue()
    await button('添加').click()
    await wizard.waitFor({ state: 'hidden' })
    await shell.locator('.cete_header_title').getByText(name, { exact: true }).waitFor()
    const all = await getBots()
    const room = all.find(b => b.name === name)
    assert.equal(room.roomMode, 'relay')
    assert.equal(room.channelMemory || '', agreement)
    assert.equal(room.memberIds.length, 2)
    const names = room.memberIds.map(id => all.find(b => b.id === id).name)
    assert.match(names[0], /开发鱼/)
    assert.match(names[1], /复核鱼/)
    assert.equal(all.length, initial.length + 3 * (i + 1))
    if (i) {
      const first = all.find(b => b.id === created[0].id)
      assert.equal(first.channelMemory || '', created[0].agreement)
      assert.deepEqual(first.memberIds, created[0].ids)
      assert.ok(room.memberIds.every(id => !first.memberIds.includes(id)))
    }
    created.push({ id: room.id, ids: room.memberIds, agreement, actions })
  }
  {
    await open()
    await button('团队模板').click()
    await engineeringTeam()
    const name = await wizard.getByLabel('群聊名称').inputValue()
    await button('添加').click()
    await wizard.waitFor({ state: 'hidden' })
    await shell.locator('.cete_header_title').getByText(name, { exact: true }).waitFor()
    const all = await getBots()
    const room = all.find(b => b.name === name)
    assert.equal(room.roomMode, 'relay')
    assert.match(room.channelMemory, /修复前后/)
    const members = room.memberIds.map(id => all.find(b => b.id === id))
    assert.equal(members.length, 3)
    assert.ok(members.every(m => m.mode === 'agent' && !created.some(c => c.ids.includes(m.id))))
    assert.match(members[0].systemPrompt, /最小复现/)
    assert.match(members[1].systemPrompt, /软件工程师/)
    assert.match(members[2].systemPrompt, /独立复核员/)
    const input = shell.locator('.cete_composer_input')
    await page.route('**/api/cete/tasks?*', async route => {
      const q = new URL(route.request().url()).searchParams
      if (q.get('conversationId') !== room.id || q.get('status') !== 'active' || q.get('limit') !== '200') return route.fallback()
      await route.fulfill({ json: { activeCount: 2, tasks: [
        { ownerId: members[0].id, status: 'running', acceptance: { reviewer: { id: members[1].id } } },
        { ownerId: members[2].id, status: 'paused' },
      ] } })
    })
    await input.fill('@' + members[0].name + ' 复现导出失败的情况。')
    const select = shell.getByLabel('选择复核人')
    await select.locator('option').filter({ hasText: '本群 1 项待办' }).waitFor({ state: 'attached' })
    assert.equal(await select.inputValue(), members[2].id)
    assert.equal(await select.locator('option').count(), 2)
    await select.selectOption(members[1].id)
    await input.press('End')
    await input.pressSequentially(' OK')
    assert.equal(await select.inputValue(), members[1].id)
    await page.setViewportSize({ width: 320, height: 780 })
    assert.ok(await select.evaluate(el => el.getBoundingClientRect().right <= innerWidth))
    if (process.env.CETE_SHOTS) await shell.locator('.cete_review_roles').screenshot({ path: process.env.CETE_SHOTS + '/partner.png' })
    await shell.getByRole('button', { name: '加入验收' }).click()
    assert.ok((await input.inputValue()).startsWith('@' + members[0].name + ' @' + members[1].name + ' '))
    await page.setViewportSize({ width: 1360, height: 860 })
    await open()
    await button('团队模板').click()
    await wizard.getByLabel('沿用已有团队分工').selectOption(room.id)
    assert.equal(await wizard.getByLabel('群聊约定').inputValue(), '')
    const toggles = wizard.locator('.cete_role_toggle')
    if (await toggles.count()) await toggles.first().click()
    assert.equal(await wizard.getByLabel('工作模式').inputValue(), 'chat')
    assert.equal(await wizard.getByLabel('长期职责').inputValue(), members[0].systemPrompt)
    const copyName = await wizard.getByLabel('群聊名称').inputValue()
    assert.notEqual(copyName, name)
    await button('添加').click()
    await wizard.waitFor({ state: 'hidden' })
    const after = await getBots()
    const copy = after.find(b => b.name === copyName)
    assert.equal(copy.memberIds.length, 3)
    assert.ok(!copy.channelMemory)
    for (const [i, id] of copy.memberIds.entries()) {
      const fresh = after.find(b => b.id === id)
      assert.ok(!room.memberIds.includes(id))
      assert.equal(fresh.mode, 'chat')
      assert.equal(fresh.systemPrompt, members[i].systemPrompt)
      assert.equal(after.find(b => b.id === members[i].id).mode, 'agent')
    }
  }
  console.log(JSON.stringify({ presets, widths, actions: created[0].actions, twice: true, drafts, pageErrors }))
  assert.equal(drafts, 0)
  assert.deepEqual(pageErrors, [])
  assert.ok(presets.every(p => p.agreement) && widths.every(w => !w.overflow))
} finally {
  await close()
}
