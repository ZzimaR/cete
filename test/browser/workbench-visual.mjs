import { prepareCouncil } from './starter-fixture.mjs'
import { assertCentered, newTarget, openDock, openSettings, openUtility } from './navigation.mjs'
// Capture the workbench using a disposable DSH Web profile. Does not call a model.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const { CETE_WEB_URL, CETE_SHOTS, CETE_BROWSER_CHANNEL } = process.env
assert.ok(CETE_WEB_URL)
const browser = await chromium.launch(CETE_BROWSER_CHANNEL ? { channel: CETE_BROWSER_CHANNEL } : {})
const desktop = { width: 1360, height: 870 }
const mobile = { width: 360, height: 780 }
const page = await browser.newPage({ viewport: desktop, locale: 'zh-CN', reducedMotion: 'reduce' })
const errors = []
page.on('pageerror', e => errors.push(e.message))
page.setDefaultTimeout(7000)
const shell = page.locator('.cete_shell')
const nav = shell.locator('.cete_workspace_nav')
const button = (root, name) => root.getByRole('button', { name, exact: true })
const edit = shell.locator('.cete_editor_modal')
const wizard = shell.locator('.cete_wizard')
const settings = shell.locator('.cete_cfg_shell')
const tools = shell.locator('.cete_workspace_modal')
const escape = async root => {
  if (root === tools) await root.locator('.cete_modal_head .cete_icon_btn').last().click()
  else await page.keyboard.press('Escape')
  // A changed editor asks before it closes.
  const discard = shell.getByRole('alertdialog').getByRole('button', { name: '放弃内容' })
  if (await discard.isVisible()) await discard.click()
  await root.waitFor({ state: 'hidden' })
}
const theme = async scheme => {
  await page.emulateMedia({ colorScheme: scheme })
  await page.evaluate(color => { document.documentElement.style.colorScheme = color }, scheme)
}
async function shot(name, root = shell) {
  await root.waitFor()
  await page.mouse.move(1, 1)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  if (await root.evaluate(el => el.matches('.cete_modal'))) await assertCentered(root)
  const overflow = await root.evaluate(node => [node, ...node.querySelectorAll(
    '.cete_modal_body,.cete_center_view,.cete_modal_foot,.cete_page_head,.cete_set_scroll,.cete_set_card,.cete_center_toolbar,.cete_line_tabs,.cete_segment,.cete_cfg_card,.cete_guide,.cete_wizard_cards,.cete_field_grid,.cete_workspace_actions,.cete_usage_toolbar'
  )].filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 2).map(el => el.className))
  if (overflow.length) errors.push([name, overflow])
  if (CETE_SHOTS) await root.screenshot({ path: CETE_SHOTS + '/' + name + '.png', animations: 'disabled' })
}
async function responsive(name, root = shell) {
  await shot(name, root)
  await page.setViewportSize(mobile)
  await shot(name + '-mobile', root)
  await page.setViewportSize(desktop)
}
try {
  await page.goto(CETE_WEB_URL)
  await page.getByRole('button', { name: /^(Continue|继续)$/ }).first().click({ timeout: 2500 }).catch(() => {})
  await prepareCouncil(page)
  await page.addLocatorHandler(page.locator('[role=presentation] > [aria-hidden=true]').first(), async mask => {
    const proceed = page.getByRole('button', { name: /^(Continue|继续)$/ }).first()
    if (await proceed.isVisible()) await proceed.click({ timeout: 600 }).catch(() => {})
    else await mask.click({ timeout: 600, position: { x: 4, y: 4 } }).catch(() => {})
  }, { noWaitAfter: true })
  await button(page, 'Cete').first().click()
  const row = name => shell.locator('.cete_item').filter({ hasText: name }).first()
  await row('Moby').click()
  await shell.locator('.cete_hero').waitFor()
  await theme('light')
  // Every creature sits on the same faint disc, so the colours that paint it carry the identity.
  const paint = name => row(name).locator('.cete_av').first().evaluate(el => [getComputedStyle(el).backgroundColor,
    [...new Set([...el.querySelectorAll('path')].map(path => getComputedStyle(path).fill))].sort().join()])
  assert.equal((await paint('Moby'))[0], (await paint('Orca'))[0])
  const orcaLight = (await paint('Orca'))[1]
  assert.notEqual((await paint('Cete 管家'))[1], orcaLight)
  await responsive('direct-empty')
  await shell.locator('.cete_header_more').click()
  await responsive('direct-options')
  await page.keyboard.press('Escape')
  assert.equal(await shell.locator('.cete_popover:popover-open').count(), 0)
  await shell.locator('.cete_header').getByRole('button', { name: '群聊动态', exact: true }).click()
  await responsive('team-activity')
  await shell.locator('.cete_header').getByRole('button', { name: '收起会话侧栏', exact: true }).click()
  await row('鲸群议会').click()
  await shell.locator('.cete_hero').waitFor()
  await theme('dark')
  assert.equal((await paint('Moby'))[0], (await paint('Orca'))[0])
  assert.notEqual((await paint('Orca'))[1], orcaLight, 'a dark creature needs a lighter body on a dark page')
  await responsive('room-empty')
  await shell.getByTitle('切换协作模式').click()
  await responsive('collaboration-menu')
  await page.keyboard.press('Escape')
  await shell.locator('.cete_tools_toggle').click()
  await responsive('message-tools')
  await page.keyboard.press('Escape')
  await shell.locator('.cete_composer_input').fill('@')
  await responsive('mention')
  await shell.locator('.cete_composer_input').clear()
  await button(shell, '本条安排').click()
  await shell.getByRole('menuitemradio', { name: /后台并行/ }).click()
  await responsive('dispatch')
  await shell.locator('.cete_composer_input').fill('@Moby @Orca 分别检查按钮和日志，汇总发现。')
  await responsive('dispatch-draft')
  await shell.locator('.cete_composer_input').clear()
  await openUtility(shell, '使用指南')
  await shell.locator('.cete_guide').waitFor()
  await responsive('guide')
  await row('鲸群议会').click()
  await button(shell, '项目设置').click()
  for (const [index, name] of ['room-info', 'room-collaboration', 'room-memory'].entries()) {
    await edit.locator('.cete_line_tab').nth(index).click()
    await responsive(name, edit)
  }
  await escape(edit)
  await theme('light')
  await row('Moby').hover()
  await row('Moby').locator('.cete_item_edit').click()
  const agent = shell.locator('.cete_agent_page')
  await agent.locator('[data-tab=instructions]').click()
  // Only the letter badge has a background to choose.
  assert.equal(await agent.locator('.cete_swatch').count(), 0)
  for (const name of ['overview', 'memory', 'schedule', 'instructions', 'files']) {
    await agent.locator(`[data-tab=${name}]`).click()
    await responsive('agent-' + name)
  }
  await agent.getByText('Agent', { exact: true }).first().click()
  await responsive('agent-permissions')
  await row('Orca').click()
  await shell.getByRole('alertdialog').getByRole('button', { name: '放弃内容' }).click()
  await newTarget(shell, 'bot')
  await responsive('create-agent', edit)
  await escape(edit)
  await openDock(shell)
  await button(wizard, '团队模板').click()
  await responsive('create-team', wizard)
  await button(wizard, '招募').click()
  await responsive('crew-dock', wizard)
  const cards = wizard.locator('.cete_wizard_cards button')
  const searchDock = wizard.getByLabel('搜索鱼才码头')
  await button(wizard, '视频创作').click()
  assert.equal(await cards.count(), 2)
  await searchDock.fill('视频文案')
  assert.equal(await cards.count(), 1)
  await button(wizard, '团队模板').click()
  assert.ok(await cards.count() > 0)
  await searchDock.clear()
  await button(wizard, '招募').click()
  await wizard.getByLabel('创建需求').fill('把访谈逐字稿整理成两分钟的剪辑单')
  // The field owns a single rounded focus ring. The active underline must stay
  // under the tab caption, clear of the next row of filters at compact widths.
  await shot('video-roles', wizard)
  await page.setViewportSize(mobile)
  await wizard.getByLabel('创建需求').focus()
  const layout = await wizard.evaluate(el => {
    const tab = el.querySelector('.cete_dock_tabs button[aria-pressed=true]')
    const field = el.querySelector('.cete_dock_generate textarea')
    const bounds = tab.getBoundingClientRect()
    return {
      separation: el.querySelector('.cete_dock_search').getBoundingClientRect().top - bounds.bottom,
      height: bounds.height,
      inner: getComputedStyle(field).outlineStyle,
      outer: getComputedStyle(field.parentElement).outlineStyle,
    }
  })
  assert.ok(layout.separation >= 12 && layout.height <= 40, JSON.stringify(layout))
  assert.equal(layout.inner, 'none')
  assert.equal(layout.outer, 'solid')
  await shot('video-roles-mobile', wizard)
  await page.setViewportSize(desktop)
  await wizard.getByLabel('创建需求').fill('')
  await searchDock.fill('no-results')
  await button(wizard, '清除筛选').click()
  assert.equal(await searchDock.inputValue(), '')
  await searchDock.fill('界面状态表')
  await wizard.locator('.cete_wizard_cards button').filter({ hasText: '交互设计' }).click()
  await responsive('hire-preview', wizard)
  await wizard.locator('.cete_agreement summary').click()
  assert.match(await wizard.getByLabel('长期职责').inputValue(), /交互设计/)
  await button(wizard, '返回').click()
  await wizard.getByLabel('搜索鱼才码头').clear()
  await button(wizard, '团队模板').click()
  await wizard.locator('.cete_wizard_cards button').filter({ hasText: '回归排查组' }).click()
  await wizard.locator('.cete_role_toggle').first().click()
  await responsive('review-team', wizard)
  await escape(wizard)
  await theme('dark')
  await openSettings(shell)
  for (const [index, name] of ['models', 'agents', 'appearance', 'input', 'data'].entries()) {
    await settings.getByRole('tab').nth(index).click()
    await responsive('settings-' + name)
  }
  await button(settings, '返回').click()
  await openUtility(shell, '技能中心')
  const center = shell.locator('.cete_page')
  await center.getByRole('tab', { name: '内置模板' }).click()
  await responsive('skills-library')
  const search = center.getByRole('searchbox', { name: '搜索技能' })
  await search.fill('no-such-skill')
  await shot('skills-no-match')
  await search.clear()
  await button(center, '创建技能').click()
  await responsive('skills-create')
  await button(center, '导入 SKILL.md').click()
  await responsive('skills-import')
  await page.locator('body').press('Escape')
  await theme('light')
  await button(nav, '搜索').click()
  const searchDialog = shell.locator('.cete_session_search')
  await searchDialog.getByRole('tab', { name: '历史搜索', exact: true }).click()
  await searchDialog.getByLabel('搜索消息正文').fill('测试')
  await button(searchDialog, '搜索').click()
  await searchDialog.getByText('没有匹配消息。').waitFor()
  await responsive('history', searchDialog)
  await escape(searchDialog)
  await openUtility(shell, '定时任务')
  await responsive('schedule')
  await openUtility(shell, '用量与预算')
  await shell.locator('.cete_usage_toolbar').waitFor()
  await responsive('usage')
  await openUtility(shell, '宿主工具')
  await responsive('host-tools', tools)
  await escape(tools)
  await nav.locator('.cete_nav_inbox_btn').click()
  await shell.locator('.cete_tasks_panel').waitFor()
  await responsive('inbox')
  await page.setViewportSize(mobile)
  await shell.locator('.cete_header_left > button').first().click()
  await shot('sidebar-mobile')
  assert.deepEqual(errors, [])
  console.log('Workbench visual checks passed')
} catch (error) {
  console.log(errors)
  if (CETE_SHOTS) await page.screenshot({ path: CETE_SHOTS + '/failed.png' })
  throw error
} finally {
  await browser.close()
}
