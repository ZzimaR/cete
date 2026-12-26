import { assertCentered, openUtility } from './navigation.mjs'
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
const settings = shell.locator('.cete_settings_modal')
const tools = shell.locator('.cete_workspace_modal')
const escape = async root => {
  if (root === tools) await root.locator('.cete_modal_head .cete_icon_btn').last().click()
  else await page.keyboard.press('Escape')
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
    '.cete_modal_body,.cete_center_view,.cete_modal_foot,.cete_center_head,.cete_cfg_main_body,.cete_center_toolbar,.cete_modal_tabs,.cete_cfg_card,.cete_guide,.cete_wizard_cards,.cete_field_grid,.cete_workspace_actions,.cete_usage_toolbar'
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
  await page.addLocatorHandler(page.locator('[role=presentation] > [aria-hidden=true]').first(), async mask => {
    const proceed = page.getByRole('button', { name: /^(Continue|继续)$/ }).first()
    if (await proceed.isVisible()) await proceed.click({ timeout: 600 }).catch(() => {})
    else if (!await shell.locator('.cete_backdrop').isVisible() && !await wizard.isVisible()) {
      await mask.click({ timeout: 600, position: { x: 4, y: 4 } }).catch(() => {})
    }
  }, { noWaitAfter: true })
  await button(page, 'Cete').first().click()
  const row = name => shell.locator('.cete_item').filter({ hasText: name }).first()
  await row('Moby').click()
  await shell.locator('.cete_hero').waitFor()
  await theme('light')
  const tile = name => row(name).locator('.cete_av').first().evaluate(el => getComputedStyle(el).backgroundColor)
  // Check the rendered tile, including any CSS overrides on the selected row.
  assert.equal(await tile('Moby'), 'rgb(148, 218, 250)')
  assert.notEqual(await tile('Cete 管家'), await tile('Orca'))
  await responsive('direct-empty')
  await shell.locator('.cete_header_more summary').click()
  await responsive('direct-options')
  await page.keyboard.press('Escape')
  assert.equal(await shell.locator('.cete_header_more[open]').count(), 0)
  await shell.locator('.cete_header').getByRole('button', { name: '团队动态', exact: true }).click()
  await responsive('team-activity')
  await shell.locator('.cete_header').getByRole('button', { name: '收起会话侧栏', exact: true }).click()
  await row('鲸群议会').click()
  await shell.locator('.cete_hero').waitFor()
  await theme('dark')
  assert.equal(await tile('Moby'), 'rgb(35, 90, 136)')
  assert.notEqual(await tile('Cete 管家'), await tile('Orca'))
  await responsive('room-empty')
  await shell.getByTitle('切换团队协作模式').click()
  await responsive('collaboration-menu')
  await page.keyboard.press('Escape')
  await shell.locator('.cete_tools_toggle').click()
  await responsive('message-tools')
  await page.keyboard.press('Escape')
  await shell.locator('.cete_composer_input').fill('@')
  await responsive('mention')
  await shell.locator('.cete_composer_input').clear()
  await button(shell, '本条安排').click()
  await shell.locator('.cete_tools_menu').getByText('后台并行').click()
  await responsive('dispatch')
  await shell.locator('.cete_composer_input').fill('@Moby @Orca 分别检查按钮和日志，汇总发现。')
  await responsive('dispatch-draft')
  await shell.locator('.cete_composer_input').clear()
  await nav.locator('summary').click()
  await shot('workspace-more')
  await nav.locator('summary').click()
  await openUtility(shell, '使用指南')
  await shell.locator('.cete_guide').waitFor()
  await responsive('guide')
  await row('鲸群议会').click()
  await button(shell, '项目设置').click()
  for (const [index, name] of ['room-info', 'room-collaboration', 'room-memory'].entries()) {
    await edit.locator('.cete_modal_tab').nth(index).click()
    await responsive(name, edit)
  }
  await escape(edit)
  await theme('light')
  await row('Moby').hover()
  await row('Moby').locator('.cete_item_edit').click()
  const selectedSwatch = edit.locator('.cete_swatch[aria-pressed=true]')
  assert.equal(await selectedSwatch.evaluate(el => getComputedStyle(el).backgroundColor), await tile('Moby'))
  for (const [index, name] of ['agent-info', 'agent-prompt', 'agent-model', 'agent-memory', 'agent-advanced'].entries()) {
    await edit.locator('.cete_modal_tab').nth(index).click()
    await responsive(name, edit)
  }
  await edit.locator('.cete_modal_tab').nth(2).click()
  await edit.getByText('Agent', { exact: true }).first().click()
  await edit.locator('.cete_modal_tab').nth(4).click()
  await responsive('agent-permissions', edit)
  await escape(edit)
  await nav.locator('summary').click()
  await shell.locator('.cete_new_btn').click()
  await responsive('create-agent', edit)
  await escape(edit)
  await button(nav, '鱼才码头').click()
  await button(wizard, '协作团队').click()
  await responsive('create-team', wizard)
  await button(wizard, '单个助手').click()
  await responsive('crew-dock', wizard)
  const cards = wizard.locator('.cete_wizard_cards button')
  const searchDock = wizard.getByLabel('搜索鱼才码头')
  await button(wizard, '视频创作').click()
  assert.equal(await cards.count(), 2)
  await searchDock.fill('视频文案')
  assert.equal(await cards.count(), 1)
  await button(wizard, '协作团队').click()
  assert.ok(await cards.count() > 0)
  await searchDock.clear()
  await button(wizard, '单个助手').click()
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
  assert.match(await wizard.getByLabel('长期职责').inputValue(), /交互设计/)
  await button(wizard, '重新选择').click()
  await wizard.getByLabel('搜索鱼才码头').clear()
  await button(wizard, '协作团队').click()
  await wizard.locator('.cete_wizard_cards button').filter({ hasText: '回归排查组' }).click()
  await wizard.locator('.cete_role_toggle').first().click()
  await responsive('review-team', wizard)
  await escape(wizard)
  await theme('dark')
  await shell.locator('.cete_foot_settings_btn').click()
  for (const [index, name] of ['general', 'skills', 'storage'].entries()) {
    await settings.locator('.cete_cfg_nav_item').nth(index).click()
    if (index === 2) await settings.locator('.cete_badge').first().waitFor()
    await responsive('settings-' + name, settings)
  }
  await escape(settings)
  await openUtility(shell, '技能中心')
  const center = shell.locator('.cete_center_view')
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
  await button(center, '返回对话').click()
  await theme('light')
  await button(nav, '查找会话').click()
  const searchDialog = shell.locator('.cete_session_search')
  await button(searchDialog, '历史搜索').click()
  await searchDialog.getByLabel('搜索消息正文').fill('测试')
  await button(searchDialog, '搜索').click()
  await searchDialog.getByText('没有匹配消息。').waitFor()
  await responsive('history', searchDialog)
  await escape(searchDialog)
  for (const [label, name] of [['定时任务', 'schedule'], ['宿主工具', 'host-tools'], ['用量与预算', 'usage']]) {
    await openUtility(shell, label)
    const usage = name === 'usage'
    const target = usage ? shell.locator('.cete_usage') : tools
    await target.waitFor()
    if (usage) await target.locator('.cete_usage_toolbar').waitFor()
    await responsive(name, target)
    if (usage) await button(target, '关闭').click()
    else await escape(target)
  }
  await nav.locator('summary').click()
  await button(nav, '任务与收件箱').click()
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
