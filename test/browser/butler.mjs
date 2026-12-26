// Runs real Butler and project-channel turns in a disposable, model-enabled DSH Web profile.
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'

const url = process.env.CETE_WEB_URL
assert.ok(url, 'Set CETE_WEB_URL to a disposable, model-enabled DSH Web profile.')
const browser = await chromium.launch({
  ...(process.env.CETE_BROWSER_CHANNEL ? { channel: process.env.CETE_BROWSER_CHANNEL } : {}),
})
const suffix = Date.now().toString(36)
const roomName = `管家验收-${suffix}`

try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 860 }, locale: 'zh-CN', colorScheme: 'dark', reducedMotion: 'reduce' })
  page.setDefaultTimeout(15_000)
  const pageErrors = []
  page.on('pageerror', error => pageErrors.push(error.message))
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
  const nav = shell.getByRole('navigation', { name: 'Cete 工作台' })
  const editor = shell.locator('.cete_editor_modal')
  const settings = shell.locator('.cete_settings_modal')
  const composer = shell.locator('.cete_composer_input')
  const bounds = async locator => {
    await locator.waitFor()
    return locator.evaluate(el => ({ width: el.offsetWidth, height: el.offsetHeight }))
  }
  const getBots = () => page.evaluate(async () => {
    const response = await fetch('/api/cete/bots')
    if (!response.ok) throw new Error(`Roster HTTP ${response.status}`)
    return (await response.json()).bots
  })
  const getReplies = id => page.evaluate(async botId => {
    const response = await fetch(`/api/cete/messages?botId=${encodeURIComponent(botId)}`, { cache: 'no-store' })
    if (!response.ok) throw new Error(`History HTTP ${response.status}`)
    return (await response.json()).messages.filter(message => message.role === 'bot')
  }, id)
  async function waitForResult(read, accept, description, timeout = 120_000) {
    const deadline = Date.now() + timeout
    while (Date.now() < deadline) {
      const value = await read()
      if (accept(value)) return value
      await delay(350)
    }
    assert.fail(`Timed out waiting for ${description}`)
  }
  const selectSettings = async title => {
    const tab = settings.getByRole('tab', { name: title })
    await tab.click()
    assert.equal(await tab.getAttribute('aria-selected'), 'true')
    assert.equal(await settings.getByRole('tab', { selected: true }).count(), 1)
    const activeColors = await tab.evaluate(async el => {
      await Promise.all(el.getAnimations().map(animation => animation.finished.catch(() => {})))
      const { backgroundColor, color } = getComputedStyle(el)
      return { backgroundColor, color }
    })
    assert.notEqual(activeColors.backgroundColor, 'rgba(0, 0, 0, 0)')
    assert.notEqual(activeColors.color, await settings.getByRole('tab', { selected: false }).first().evaluate(el => getComputedStyle(el).color))
    assert.notEqual(await tab.evaluate(el => getComputedStyle(el).boxShadow), 'none')
  }

  await shell.locator('.cete_sidebar_scroll .cete_item').first().waitFor()
  assert.equal(await nav.getByRole('button', { name: '模板与草稿', exact: true }).count(), 0)
  await shell.locator('.cete_workspace_more summary').click()
  await nav.getByRole('button', { name: /Cete 管家/ }).click()
  await shell.locator('.cete_header_title').getByText('Cete 管家', { exact: true }).waitFor()
  await shell.locator('.cete_welcome_actions').waitFor()
  assert.equal(await shell.locator('.cete_welcome_actions button').count(), 3)
  await shell.getByRole('button', { name: '浏览更多角色' }).click()
  await shell.locator('[data-starter="bot-architect"]').waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await composer.inputValue(), '')
  assert.equal(await shell.locator('.cete_turn[data-role="user"]').count(), 0, 'A starter card should fill the draft without sending it')
  const firstRoster = await getBots()
  const initialIds = new Set(firstRoster.map(bot => bot.id))
  const butler = firstRoster.find(bot => bot.canManageBots)
  await composer.fill('端到端验收。请实际调用工具创建一个 Chat 智能体，只负责短文事实复核；我没有指定名称，请使用你的默认命名规范。不要搜索、运行命令或改文件。')
  await composer.press('Enter')
  const firstReplies = await waitForResult(() => getReplies(butler.id), replies => replies.length === 1, 'the Butler reply')
  assert.equal(firstReplies[0].status, 'done', firstReplies[0].error)
  assert.ok(firstReplies[0].steps?.some(step => step.name === 'cete_bot_manage' && step.status === 'done'))
  const reviewer = (await getBots()).find(bot => !initialIds.has(bot.id) && bot.kind === 'bot' && bot.name.endsWith('鱼') && /复核|核查/.test(bot.name))
  assert.ok(reviewer, 'The Butler should create a default-named reviewer')
  assert.equal(reviewer.mode, 'chat')
  assert.ok(reviewer.avatarPreset)
  await shell.getByTitle('停止', { exact: true }).waitFor({ state: 'hidden' })
  assert.equal(await shell.locator('.cete_butler_strip').count(), 0)

  await composer.fill(`请实际创建项目频道「${roomName}」，明确使用总管模式，第一位为总管。创建两位新的 Chat 成员：负责任务协调的总管、负责事实复核的成员。两位的名字由你按默认命名规范决定。禁止联网和修改文件。这个请求已确认，请直接调用工具并汇报。`)
  await composer.press('Enter')
  const teamReplies = await waitForResult(() => getReplies(butler.id), replies => replies.length === 2, 'the team creation reply', 140_000)
  assert.equal(teamReplies.at(-1).status, 'done', teamReplies.at(-1).error)
  assert.ok(teamReplies.at(-1).steps?.filter(step => step.name === 'cete_bot_manage' && step.status === 'done').length >= 3)
  await shell.getByTitle('停止', { exact: true }).waitFor({ state: 'hidden' })
  const roster = await getBots()
  const room = roster.find(bot => bot.kind === 'room' && bot.name === roomName)
  assert.ok(room, 'The Butler should create the exact project name requested')
  assert.equal(room.roomMode, 'coordinator')
  assert.equal(room.memberIds.length, 2)
  assert.match(room.avatarPreset, /^pod(?:-|$)/)
  const members = room.memberIds.map(id => roster.find(bot => bot.id === id))
  assert.ok(members.every(bot => bot.mode === 'chat' && bot.name.endsWith('鱼')), 'Default names should end in 鱼 even when the role name already exists')
  assert.ok(members.every(bot => bot.id !== reviewer.id), 'The team should contain two newly created roles')

  await shell.locator('.cete_item').filter({ has: page.getByText(roomName, { exact: true }) }).click()
  await composer.fill('纯文字验收。请总管先用 @完整名称 把核对 2+2 的任务交给另一位成员。等对方发言后，请总管用一句话完成最终汇总。无需工具。')
  await composer.press('Enter')
  const roomReplies = await waitForResult(() => getReplies(room.id), replies => replies.length >= 3, 'three coordinator-mode replies')
  assert.deepEqual(roomReplies.map(message => message.senderId), [members[0].id, members[1].id, members[0].id])
  assert.ok(roomReplies.every(message => message.status === 'done'))
  assert.match(roomReplies.at(-1).text, /4|四/)
  console.log('Live Butler created a default-named agent and a two-role project. Coordinator delegated and synthesized.')

  await shell.getByTitle('新建智能体', { exact: true }).click()
  const editorSize = await bounds(editor)
  await editor.getByLabel('名称', { exact: true }).fill('蓝鲸 · 端到端校验')
  await editor.getByRole('tab', { name: '模型与技能' }).click()
  assert.deepEqual(await bounds(editor), editorSize)
  await editor.getByRole('tab', { name: '高级设置' }).click()
  assert.deepEqual(await bounds(editor), editorSize)
  await editor.getByRole('tab', { name: '基础与人设' }).click()
  assert.equal(await editor.getByTitle('蓝鲸').getAttribute('data-active'), 'true')
  assert.equal(await editor.getByTitle('珊瑚鱼群').count(), 0)
  await editor.getByRole('button', { name: '关闭', exact: true }).click()

  await shell.getByTitle('新建群聊', { exact: true }).click()
  const projectSize = await bounds(editor)
  assert.equal(await editor.getByText('群组头像', { exact: true }).count(), 1)
  assert.equal(await editor.locator('.cete_av_pick').count(), 5)
  await editor.getByRole('tab', { name: /成员与协作/ }).click()
  assert.deepEqual(await bounds(editor), projectSize)
  await editor.getByRole('button', { name: '关闭', exact: true }).click()

  await shell.getByRole('button', { name: '设置', exact: true }).click()
  const desktopSize = await bounds(settings)
  await selectSettings('通用设置')
  const disclosure = settings.getByRole('button', { name: '高级参数' })
  assert.equal(await disclosure.evaluate(el => getComputedStyle(el.parentElement).opacity), '1')
  await disclosure.click()
  assert.equal(await disclosure.getAttribute('aria-expanded'), 'true')
  await disclosure.click()
  await selectSettings('存储与诊断')
  assert.deepEqual(await bounds(settings), desktopSize)
  await page.setViewportSize({ width: 390, height: 700 })
  const mobileSize = await bounds(settings)
  await selectSettings('技能中心')
  await selectSettings('通用设置')
  assert.deepEqual(await bounds(settings), mobileSize)
  assert.ok(mobileSize.width <= 390 && mobileSize.height <= 700)
  if (process.env.CETE_SETTINGS_SCREENSHOT) await settings.screenshot({ path: process.env.CETE_SETTINGS_SCREENSHOT })
  await settings.getByRole('button', { name: '返回工作台', exact: true }).click()
  assert.deepEqual(pageErrors, [])
  console.log('Stable agent, project, and settings tab sizes, visible settings selection, and separate avatar sets verified.')
} finally {
  await browser.close()
}
