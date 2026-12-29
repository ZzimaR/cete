// Run against a disposable DSH Web profile. All workspace and page data are local fixtures.
import { prepareCouncil } from './starter-fixture.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const { CETE_WEB_URL, CETE_SHOTS, CETE_BROWSER_CHANNEL } = process.env
assert.ok(CETE_WEB_URL)
const browser = await chromium.launch(CETE_BROWSER_CHANNEL ? { channel: CETE_BROWSER_CHANNEL } : {})
const desktop = { width: 1850, height: 900 }
const mobile = { width: 360, height: 790 }
const page = await browser.newPage({ viewport: desktop, reducedMotion: 'reduce', locale: 'zh-CN' })
page.setDefaultTimeout(7500)
const errors = []
page.on('pageerror', error => errors.push(error.message))
const shell = page.locator('.cete_shell')
const preview = shell.locator('.cete_file_preview')
const main = shell.locator('.cete_main')
const summary = main.locator('.cete_process > summary')
const button = (root, name) => root.getByRole('button', { name, exact: true })
const code = [
  "import { enqueue } from './mail'",
  "import type { Invitation } from './types'",
  '',
  '// Coalesce retries while a request is in flight.',
  'const pending = new Map<string, Promise<void>>()',
  '',
  'export function sendInvitation(invite: Invitation) {',
  '  const key = invite.id',
  '  const active = pending.get(key)',
  '  if (active) return active',
  '',
  '  const task = enqueue(invite).finally(() => {',
  '    pending.delete(key)',
  '  })',
  '  pending.set(key, task)',
  '  return task',
  '}',
].join('\n')
const doc = '# 邀请邮件去重\n\n当用户连续点击邀请按钮，或浏览器自动重试时，同一条邀请只发送一封邮件。\n\n## 实现方式\n\n- 使用邀请编号识别重复请求。\n- 发送期间复用同一个任务。\n- 请求结束后释放记录，允许用户重新邀请。\n\n## 验证\n\n运行 `pnpm test -- invitation`，检查快速点击、超时重试和再次邀请。\n\n[查看验证报告](https://review.example.test/invite) · [受限地址](https://reader@review.example.test/report)'
const names = ['invitation.ts', 'README.md', 'notes.txt']
const now = Date.now()
const steps = [
  ['read_file', { path: names[0] }, code.slice(0, 130)],
  ['read_file', { path: names[1] }, '# 邀请邮件去重'],
  ['edit_file', { file_path: names[0] }, 'Updated invitation.ts'],
  ['pwsh', { command: 'pnpm test -- invitation' }, '✓ 快速点击只发送一次\n✓ 超时重试复用同一任务\n✓ 允许再次邀请\n\nTests   3 passed (3)'],
  ['pwsh', { command: 'git diff --check' }, ''],
].map(([name, args, resultPreview], i) => ({ callId: String(i), name, status: 'done',
  argsPreview: JSON.stringify(args), resultPreview, startedAtMs: now, endedAtMs: now + (i === 3 ? 1840 : 86) }))
const messages = [
  { id: 'user', seq: 1, role: 'user', status: 'done', timestampMs: now - 14000, text: '为什么邀请邮件会发两遍？请复现一下，再修好它。' },
  { id: 'reply', seq: 2, role: 'bot', senderId: 'bot-architect', senderName: 'Moby', status: 'done',
    timestampMs: now, steps, thinkingMs: 2370, durationMs: 13400, reasoning: '先检查提交按钮和邀请接口，确定重复请求出现在哪一层。',
    text: '复现了。连续点击会提交两次，服务端也会发送两封邮件。\n\n我在 invitation.ts 里加了去重逻辑。同一条邀请还在发送时，后续请求会复用已有任务。\n\n**3 项测试全部通过**，包括超时重试和再次邀请。\n\n[实现说明](./README.md) · [验证报告](https://review.example.test/invite) · [备注](./notes.txt)' },
]
let webRequests = 0
const theme = async color => {
  await page.emulateMedia({ colorScheme: color })
  await page.evaluate(c => { document.documentElement.style.colorScheme = c }, color)
}
async function shot(name, root = shell) {
  await page.mouse.move(2, 2)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const issues = await root.evaluate(el => [el, ...el.querySelectorAll('.cete_file_preview,.cete_main,.cete_file_tools,.cete_process_body,.cete_step_head,.cete_edit_inline,.cete_preview_bar,.cete_web_tools,.cete_thread')].filter(e =>
    e.clientWidth && e.scrollWidth > e.clientWidth + 1).map(e => [e.className, e.clientWidth, e.scrollWidth]))
  assert.deepEqual(issues, [], name + ' ' + JSON.stringify(issues))
  if (CETE_SHOTS) await root.screenshot({ path: CETE_SHOTS + '/' + name + '.png', animations: 'disabled' })
}
try {
  await page.goto(CETE_WEB_URL)
  await page.getByRole('button', { name: /^(Continue|继续)$/ }).first().click({ timeout: 2500 }).catch(() => {})
  await prepareCouncil(page)
  await page.addLocatorHandler(page.locator('[role=presentation] > [aria-hidden=true]').first(), async backdrop => {
    const proceed = page.getByRole('button', { name: /^(Continue|继续)$/ }).first()
    if (await proceed.isVisible()) await proceed.click({ timeout: 600 }).catch(() => {})
    else if (!await shell.locator('dialog:modal').isVisible()) await backdrop.click({ position: { x: 4, y: 4 } })
  }, { noWaitAfter: true })
  const start = page.getByText('开始使用', { exact: true }).first()
  if (await start.waitFor({ timeout: 2000 }).then(() => true, () => false)) await page.keyboard.press('Escape')
  await page.route('**/api/cete/workspace-files?*', route => route.fulfill({ json: {
    workspaceDir: 'project', exists: true, status: 'ok', files: names.map(name => ({ name, kind: 'file', size: 450 })),
  } }))
  await page.route('**/api/cete/workspace-preview?*', route => {
    const name = new URL(route.request().url()).searchParams.get('file')
    return name === names[2] ? route.fulfill({ status: 404, json: { error: 'missing' } })
      : route.fulfill({ json: { text: name === names[1] ? doc : code } })
  })
  await page.route('**/api/cete/messages?*', route => route.fulfill({ json: { messages, hasMore: false } }))
  await page.route('https://review.example.test/**', route => {
    webRequests++
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><style>body{font:16px/1.7 system-ui;color:#202727;margin:10%}small{color:#267964}p{border-top:1px solid #dedede;padding:13px 0}b{float:right;color:#267964}@media(prefers-color-scheme:dark){body{color:#eee;background:#191c1d}small,b{color:#88d6bb}p{border-color:#333}}</style><small>INVITATIONS　 /　 TESTS</small><h1>邀请邮件验证报告</h1><small>全部通过　 ·　 3 / 3</small><p>连续点击发送按钮<b>通过</b></p><p>请求超时后重试<b>通过</b></p><p>完成后再次邀请<b>通过</b></p>' })
  })
  await button(page, 'Cete').first().click()
  await shell.locator('.cete_item').filter({ hasText: '鲸群议会' }).first().click()
  const file = button(main, names[0])
  const readme = button(main, '实现说明')
  await file.waitFor()
  await file.click({ trial: true })
  for (const mode of ['light', 'dark']) {
    await theme(mode)
    await main.locator('.cete_user_bubble').hover()
    await button(main, '编辑并重发').click()
    await shot(mode + '-edit', main)
    await button(main, '取消').click()
    await summary.click()
    await main.locator('.cete_think_head').click()
    await shot(mode + '-workflow', main)
    const command = main.locator('.cete_step button.cete_step_head').nth(3)
    await command.click()
    await shot(mode + '-shell', main)
    await command.click()
    await main.locator('.cete_think_head').click()
    await summary.click()
    await file.click()
    await preview.locator('pre').waitFor()
    await shot(mode + '-file')
    await button(preview, '关闭预览').click()
  }
  assert.equal(webRequests, 0)
  // Multi-tab interactions.
  await theme('light')
  await file.click()
  await button(preview, '自动换行').click()
  await readme.click()
  await preview.getByRole('heading', { name: '邀请邮件去重' }).waitFor()
  // Invalid Markdown links cannot fall through to the browser's default navigation.
  await preview.getByText('受限地址', { exact: true }).waitFor()
  assert.equal(await preview.getByRole('link', { name: '受限地址' }).count(), 0)
  await shot('light-document')
  await preview.getByRole('link', { name: '查看验证报告' }).click()
  await preview.frameLocator('iframe').getByText('邀请邮件验证报告').waitFor()
  assert.equal(webRequests, 1)
  assert.equal(await preview.locator('iframe').getAttribute('sandbox'), 'allow-scripts')
  await shot('light-browser')
  await main.getByRole('link', { name: '验证报告' }).click()
  assert.equal(await preview.locator('.cete_preview_tabs').getByRole('tab').count(), 3)
  await theme('dark')
  await shot('dark-browser')
  const grip = preview.getByRole('separator')
  const initial = await preview.evaluate(el => el.clientWidth)
  await grip.press('ArrowLeft')
  assert.ok(await preview.evaluate(el => el.clientWidth) > initial)
  const bounds = await grip.boundingBox()
  await page.mouse.move(bounds.x + 4, bounds.y + 100)
  await page.mouse.down()
  await page.mouse.move(bounds.x - 125, bounds.y + 100, { steps: 5 })
  await page.mouse.up()
  assert.ok(await preview.evaluate(el => el.clientWidth) > initial + 100)
  const tabs = preview.locator('.cete_preview_tabs').getByRole('tab')
  await tabs.last().press('Home')
  assert.equal(await preview.getByRole('tabpanel').locator('pre').getAttribute('data-wrap'), 'false')
  await file.click()
  assert.equal(await tabs.count(), 3)
  await shot('dark-resized')
  await button(preview, '放大预览').click()
  await shot('dark-expanded')
  await button(preview, '恢复分栏').click()
  await button(preview, '新网页').click()
  const input = preview.getByRole('textbox', { name: '网页地址' })
  await input.fill('javascript:void(0)')
  await input.press('Enter')
  await preview.getByRole('alert').waitFor()
  await input.fill('https://review.example.test/results')
  await input.press('Enter')
  await preview.getByRole('tabpanel').frameLocator('iframe').getByText('邀请邮件验证报告').waitFor()
  assert.equal(webRequests, 2)
  await tabs.last().press('Delete')
  assert.equal(await tabs.count(), 3)
  await button(main, '备注').click()
  await preview.getByText(/无法预览/).waitFor()
  await shot('dark-unavailable')
  await button(preview, '关闭标签页 notes.txt').click()
  // At laptop widths keep chat beside the preview even with DSH navigation visible.
  await page.setViewportSize({ width: 1280, height: 800 })
  await main.locator('.cete_header').waitFor()
  assert.ok(await preview.evaluate(el => el.clientWidth < el.parentElement.clientWidth - 320))
  await shot('laptop-browser')
  await page.setViewportSize(mobile)
  await main.locator('.cete_composer_input').waitFor()
  await shot('mobile-browser')
  assert.ok(await preview.locator('[data-selected=true]').evaluate(el => {
    const tab = el.getBoundingClientRect()
    const list = el.parentElement.getBoundingClientRect()
    return tab.left >= list.left - 1 && tab.right <= list.right + 1
  }))
  await tabs.first().click()
  await shot('mobile-code')
  await page.setViewportSize({ width: 320, height: 760 })
  await tabs.nth(1).click()
  await button(preview, '源码').click()
  await shot('mobile-source')
  await page.setViewportSize(desktop)
  await page.keyboard.press('Escape')
  await preview.waitFor({ state: 'detached' })
  await readme.waitFor()
  await main.locator('.cete_header_more').click()
  await main.getByRole('menuitem', { name: '打开网页' }).click()
  await input.waitFor()
  await shot('dark-address')
  await button(preview, '关闭预览').click()
  await main.locator('.cete_proj_drawer_toggle').click()
  const drawer = shell.locator('.cete_proj_drawer')
  await button(drawer, names[0]).click()
  await preview.locator('pre').waitFor()
  await shot('dark-from-drawer')
  assert.equal(await drawer.isVisible(), false)
  await preview.getByRole('tab', { name: '概览' }).click()
  await drawer.waitFor()
  await shot('dark-drawer-reopened')
  await button(drawer, names[1]).click()
  await preview.getByRole('heading', { name: '邀请邮件去重' }).waitFor()
  assert.equal(await tabs.count(), 2)
  assert.equal(await drawer.isVisible(), false)
  await button(preview, '关闭预览').click()
  await main.locator('.cete_proj_drawer_toggle').click()
  await summary.click()
  await main.locator('.cete_step button.cete_step_head').first().click()
  await main.locator('.cete_step_detail .cete_md_ref').click()
  await preview.locator('pre').waitFor()
  await shot('dark-from-tool')
  await shell.locator('.cete_item').filter({ hasText: 'Moby' }).first().click()
  await preview.waitFor({ state: 'detached' })
  assert.deepEqual(errors, [])
  console.log('Preview and activity checks passed')
} catch (error) {
  if (CETE_SHOTS) await shell.screenshot({ path: CETE_SHOTS + '/failure.png' }).catch(() => {})
  throw error
} finally {
  await browser.close()
}
