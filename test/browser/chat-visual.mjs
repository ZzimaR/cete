// Run against a disposable Web profile. All model output is local test data.
import { prepareCouncil } from './starter-fixture.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const { CETE_WEB_URL, CETE_SHOTS, CETE_BROWSER_CHANNEL } = process.env
assert.ok(CETE_WEB_URL)
const browser = await chromium.launch(CETE_BROWSER_CHANNEL ? { channel: CETE_BROWSER_CHANNEL } : {})
const desktop = { width: 1370, height: 940 }
const phone = { width: 320, height: 790 }
const page = await browser.newPage({ viewport: desktop, locale: 'zh-CN', reducedMotion: 'reduce' })
page.setDefaultTimeout(9500)
const errors = []
page.on('pageerror', error => errors.push(error.message))
const shell = page.locator('.cete_shell')
const main = shell.locator('.cete_main')
const details = main.locator('.cete_process')
const input = main.locator('.cete_composer_input')
const button = (root, name) => root.getByRole('button', { name, exact: true })
const userText = '为什么邀请邮件会发两遍？请查一下并告诉我怎么修复。'
const reasoning = '先对照提交按钮和邀请接口，确认重复请求出现在哪一层。'
const text = '复现了。快速连点会产生 **两次提交**。\n\n- 点击后立即禁用发送按钮。\n- 服务端按邀请编号去重。'
const now = Date.now()
const steps = [
  { callId: 'a', name: 'read_file', status: 'done', argsPreview: JSON.stringify({ path: 'src/ui/InvitationForm.tsx' }),
    resultPreview: 'const submit = () => sendInvitation(email)', startedAtMs: now - 2300, endedAtMs: now - 2180 },
  { callId: 'b', name: 'pwsh', status: 'done', argsPreview: JSON.stringify({ command: 'pnpm test -- invitation' }),
    resultPreview: '2 tests passed · 1.4s', startedAtMs: now - 2100, endedAtMs: now - 700 },
]
const first = { id: 'u', role: 'user', status: 'done', text: userText, timestampMs: now - 4800, seq: 1 }
const second = { id: 'r', role: 'bot', status: 'done', senderId: 'bot-architect', senderName: 'Moby', seq: 2, modeUsed: 'agent',
  timestampMs: now, reasoning, text, steps, durationMs: 4800, thinkingMs: 2230, usage: { inputTokens: 4216, outputTokens: 319 },
  modelUsed: 'demo/example-chat' }
const checklist = done => ({ callId: 'list' + done, name: 'todo_write', status: 'done', argsPreview: '{}', startedAtMs: now - 600, endedAtMs: now - 600,
  todos: ['复现重复发送并找到触发位置', '发送期间禁用邀请按钮', '服务端按邀请编号去重，重复请求返回第一次的结果', '补上连点和重试的测试', '运行全部测试']
    .map((content, index) => ({ content, status: index < done ? 'completed' : index === done ? 'in_progress' : 'pending' })) })
const plan = `看过了表单和接口，问题出在两处。

# 修复重复发送的邀请邮件

改完后，连点发送按钮或网络重试都只会发出一封邮件。

1. 在 \`src/ui/InvitationForm.tsx\` 里，发送期间禁用按钮。
2. 在 \`src/api/invitations.ts\` 里按邀请编号去重，重复请求返回第一次的结果。
3. 在 \`test/invitation.test.ts\` 里加上连点和重试两个用例。

## 怎么检查

运行 \`pnpm test\`，再手动连点三次，确认只收到一封邮件。`
let messages = [first, second]
const layoutIssues = []
async function shot(name) {
  await page.mouse.move(1, 1)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const issues = await main.evaluate(node => [...node.querySelectorAll(
    '.cete_thread, .cete_turn, .cete_edit_inline, .cete_user_bubble, .cete_process_body, .cete_steps, .cete_step_head, .cete_think_body, .cete_reply_footer, .cete_ending, .cete_composer'
  )].filter(el => el.checkVisibility() && !el.closest('[inert]') && el.clientWidth && el.scrollWidth > el.clientWidth + 1).map(el => [el.className, el.clientWidth, el.scrollWidth]))
  if (issues.length) layoutIssues.push([name, issues])
  if (CETE_SHOTS) await main.screenshot({ path: CETE_SHOTS + '/' + name + '.png', animations: 'disabled' })
}
async function open() {
  await page.reload()
  await button(page, 'Cete').first().click()
  await shell.locator('.cete_item').filter({ hasText: 'Moby' }).first().click()
  await input.waitFor()
  // The host may show its sign-in prompt after Cete is interactive.
  const start = page.getByText('开始使用', { exact: true }).first()
  if (await start.waitFor({ timeout: 1600 }).then(() => true, () => false)) {
    await page.keyboard.press('Escape')
    await start.waitFor({ state: 'hidden' })
  }
}
async function appearance(scheme, viewport) {
  await page.setViewportSize(viewport)
  await page.emulateMedia({ colorScheme: scheme })
  await page.evaluate(value => { document.documentElement.style.colorScheme = value }, scheme)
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
  await page.route('**/api/cete/messages?*', route => route.fulfill({ json: { messages, hasMore: false } }))
  await page.route('**/api/cete/send', route => route.abort())
  await open()
  await details.waitFor()
  for (const [label, scheme, viewport] of [['desktop', 'light', desktop], ['phone', 'dark', phone]]) {
    await appearance(scheme, viewport)
    await shot(label + '-01-collapsed')
    await main.locator('.cete_user_bubble').hover()
    await button(main, '编辑并重发').click()
    await main.locator('.cete_edit_inline textarea').fill(userText + '\n请补充复现步骤。')
    await shot(label + '-02-edit')
    assert.ok(await main.locator('.cete_edit_inline').evaluate(el => {
      const box = el.getBoundingClientRect()
      const bubble = el.parentElement.getBoundingClientRect()
      return box.left >= bubble.left + 6 && box.right <= bubble.right - 6
    }))
    await button(main, '取消').click()
    assert.equal(await main.locator('.cete_user_text').innerText(), userText)
    await details.locator(':scope > summary').click()
    const usage = main.locator('.cete_msg_meta')
    await usage.waitFor()
    assert.match(await usage.innerText(), /4216.*319/)
    await shot(label + '-03-details')
    await details.locator('.cete_think_head').click()
    await details.locator('.cete_step .cete_step_head').first().click()
    await details.locator('.cete_step_body pre').first().scrollIntoViewIfNeeded()
    await shot(label + '-04-tool')
    assert.equal(await details.locator('.cete_think_head').getAttribute('aria-expanded'), 'true')
    assert.equal(await details.locator('.cete_step .cete_step_head').first().getAttribute('aria-expanded'), 'true')
    await details.locator('.cete_step .cete_step_head').first().click()
    await details.locator('.cete_think_head').click()
    await details.locator(':scope > summary').click()
    assert.equal(await usage.isVisible(), false)
  }
  messages = [first, { ...second, status: 'error', text: '', error: '请求超时，请检查网络或调整本次任务的超时设置。',
    steps: [{ ...steps[0], status: 'error', resultPreview: 'Timeout after 30s' }] }]
  await appearance('dark', desktop)
  await open()
  await main.locator('.cete_ending').waitFor()
  await details.locator('.cete_step .cete_step_head').first().click()
  await shot('desktop-05-error')
  await appearance('light', phone)
  await shot('phone-05-error')
  assert.ok(await main.locator('.cete_ending_actions .cete_btn').evaluateAll(nodes => nodes.length === 2 &&
    nodes.every(node => node.scrollHeight <= node.clientHeight + 1)))
  const dm = { ...steps[0], name: 'cete_dm', dmTargetId: 'bot-researcher', dmTargetName: 'Orca',
    argsPreview: JSON.stringify({ bot: 'Orca', message: '能帮我复核接口吗？' }),
    subReasoning: '对照请求编号和任务记录。', resultPreview: '确认两次提交都触发了邮件。', subSteps: [steps[1]] }
  messages = [first, { ...second, steps: [dm], durationMs: 119900 }]
  await appearance('light', desktop)
  await open()
  await details.locator(':scope > summary').click()
  await details.locator('.cete_dm_toggle').click()
  await details.locator('.cete_dm_reply').waitFor()
  assert.match(await main.locator('.cete_msg_meta').innerText(), /2 分 0 秒/)
  await shot('desktop-13-consult')
  await appearance('dark', phone)
  await details.locator('.cete_dm_reply').scrollIntoViewIfNeeded()
  await shot('phone-13-consult')
  messages = [first, { ...second, steps: [] }]
  await appearance('light', desktop)
  await open()
  await details.locator(':scope > summary').click()
  await main.getByText(reasoning, { exact: true }).waitFor()
  assert.equal(await main.locator('.cete_think_head').count(), 0)
  await shot('desktop-16-reasoning-only')
  const grouped = ['pwsh', 'pwsh', 'bash', 'web_search', 'edit', 'subagent', 'subagent_fork', 'view_image']
  messages = [first, { ...second, steps: grouped.map((name, index) => ({
    ...steps[0], name, callId: String(index), argsPreview: '{}', resultPreview: undefined,
  })) }]
  await appearance('dark', desktop)
  await open()
  await details.getByText(/执行命令 3 次.*查询网页 1 次.*编辑 1 次.*已派出子智能体 2 次.*查看图片 1 次/).waitFor()
  await shot('desktop-14-dispatch')
  await appearance('light', phone)
  await shot('phone-14-dispatch')
  await details.locator(':scope > summary').click()
  await details.locator('.cete_step .cete_step_head').nth(5).click()
  await main.getByText(/子智能体的完成情况/).first().waitFor()
  await main.getByText(/子智能体的完成情况/).first().scrollIntoViewIfNeeded()
  await shot('phone-15-dispatch-detail')
  const list = main.locator('.cete_todo')
  messages = [first, { ...second, steps: [...steps, checklist(2)] }]
  await appearance('light', desktop)
  await open()
  await list.getByText('已完成 2/5', { exact: true }).waitFor()
  assert.equal(await list.evaluate(el => el.open), true, 'unfinished steps stay in view')
  assert.equal(await list.locator('.cete_spinner').count(), 0, 'nothing spins once the reply is over')
  assert.equal(await details.getByText(/更新步骤|调用工具/).count(), 0)
  await shot('desktop-17-steps-left')
  messages = [first, { ...second, steps: [...steps, checklist(5)] }]
  await open()
  await list.getByText('已完成 5/5', { exact: true }).waitFor()
  assert.equal(await list.evaluate(el => el.open), true, 'the newest reply shows every tick')
  assert.equal(await list.locator('li[data-status=completed] svg').count(), 5)
  await shot('desktop-18-steps-ticked')
  messages = [...messages, { ...first, id: 'u2', seq: 3, text: '谢谢，再看看重试的情况。' }]
  await open()
  await list.getByText('已完成 5/5', { exact: true }).waitFor()
  assert.equal(await list.evaluate(el => el.open), false, 'a finished list folds once the chat moves on')
  await shot('desktop-18-steps-done')
  const planned = main.locator('.cete_plan')
  messages = [first, { ...second, plan: true, text: plan }]
  await open()
  await button(planned, '按计划开始').waitFor()
  await shot('desktop-19-plan')
  await appearance('dark', desktop)
  await shot('desktop-19-plan-dark')
  await appearance('dark', phone)
  await button(planned, '按计划开始').scrollIntoViewIfNeeded()
  await shot('phone-19-plan')
  const accepted = page.waitForRequest(request => request.postData()?.includes('我同意这个计划，按它开始做。') ?? false)
  await button(planned, '按计划开始').click()
  await accepted
  await appearance('dark', desktop)
  messages = [first, { ...second, plan: true, text: plan }, { ...first, id: 'u2', seq: 3, text: '先不改服务端。' }]
  await open()
  await planned.waitFor()
  assert.equal(await button(planned, '按计划开始').count(), 0, 'an answered plan can no longer be started')
  messages = []
  await open()
  await page.route('**/api/cete/outbox?*', route => {
    const body = route.request().method() === 'POST' ? route.request().postDataJSON() : {}
    return route.fulfill({ json: { revision: 1, queued: [], active: body.id ? { id: body.id, local: true } : undefined } })
  })
  await page.evaluate(() => {
    const original = window.fetch
    window.fetch = (url, options) => {
      if (url !== '/api/cete/send') return original(url, options)
      const stream = new ReadableStream({
        start(controller) {
          window.emitCete = event => controller.enqueue(new TextEncoder().encode('data: ' + JSON.stringify(event) + '\n\n'))
        },
      })
      return Promise.resolve(new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } }))
    }
  })
  const emit = event => page.evaluate(event => window.emitCete(event), event)
  await input.fill(userText)
  await shot('desktop-06-compose')
  assert.ok(await input.evaluate(el => el.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'Enter', isComposing: true, bubbles: true, cancelable: true,
  }))))
  assert.equal(await input.inputValue(), userText)
  await input.press('Enter')
  await page.waitForFunction(() => Boolean(window.emitCete))
  await emit({ type: 'run-start', runId: 'run-test', userMessage: first })
  await emit({ type: 'bot-start', botId: 'bot-architect', botName: 'Moby', mode: 'agent' })
  const status = main.locator('.cete_process[data-live]')
  await status.getByRole('status').getByText('正在思考').waitFor()
  // A new message slides in by a few pixels. Measure once it has settled.
  await main.locator('.cete_turn').last().evaluate(el => Promise.all(el.getAnimations().map(item => item.finished)))
  const place = (await status.boundingBox()).y
  await shot('desktop-07-sent')
  await emit({ type: 'reasoning-delta', botId: 'bot-architect', delta: reasoning })
  await status.locator(':scope > summary').getByText('正在思考').waitFor()
  assert.equal(await status.evaluate(el => el.open), false)
  assert.ok(Math.abs((await status.boundingBox()).y - place) <= 1, 'the line stays in place when the first thought arrives')
  await shot('desktop-08-compact')
  await status.locator(':scope > summary').click()
  const thought = main.locator('.cete_think[data-open=true]')
  await thought.waitFor()
  await shot('desktop-08-thinking')
  assert.equal(await thought.locator('.cete_think_body').evaluate(el => getComputedStyle(el).maskImage), 'none')
  await appearance('light', phone)
  await shot('phone-08-thinking')
  await emit({ type: 'tool-call', botId: 'bot-architect', step: steps[0] })
  await emit({ type: 'tool-call', botId: 'bot-architect', step: { ...steps[1], status: 'running', endedAtMs: undefined, startedAtMs: Date.now() } })
  await status.locator('.cete_process_clock').getByText(/第 \d 步/).waitFor()
  await shot('phone-09-running')
  await appearance('dark', desktop)
  await shot('desktop-09-running')
  await emit({ type: 'tool-call', botId: 'bot-architect', step: checklist(1) })
  await list.getByText('已完成 1/5', { exact: true }).waitFor()
  assert.equal(await list.locator('li .cete_spinner').count(), 1)
  await shot('desktop-09-steps')
  await emit({ type: 'tool-call', botId: 'bot-architect', step: checklist(2) })
  await list.getByText('已完成 2/5', { exact: true }).waitFor()
  await appearance('light', phone)
  await shot('phone-09-steps')
  await appearance('dark', desktop)
  await input.fill('下一条排队发送')
  await button(main, '排队发送').waitFor()
  await shot('desktop-09-queue')
  await input.clear()
  await appearance('light', phone)
  await main.locator('.cete_step .cete_step_head').first().click()
  await shot('phone-10-running-open')
  await appearance('dark', desktop)
  await shot('desktop-10-running-open')
  await emit({ type: 'tool-result', botId: 'bot-architect', step: steps[1] })
  await emit({ type: 'text-delta', botId: 'bot-architect', delta: text })
  await main.locator('.cete_streaming').waitFor()
  await shot('desktop-11-reply')
  assert.equal(await main.locator('.cete_caret').isVisible(), false)
  assert.equal(await main.locator('.cete_streaming li').last().evaluate(el => getComputedStyle(el, '::after').display), 'inline-block')
  await emit({ type: 'reasoning-delta', botId: 'bot-architect', delta: '\n检查响应时序。'.repeat(40) })
  await main.locator('.cete_think[data-live=true]').waitFor()
  const liveText = thought.locator('.cete_think_body')
  await liveText.waitFor()
  await liveText.evaluate(el => { el.scrollTop = 20; el.dispatchEvent(new Event('scroll')) })
  await emit({ type: 'reasoning-delta', botId: 'bot-architect', delta: '\n确认最终结果。' })
  await liveText.filter({ hasText: /确认最终结果/ }).waitFor()
  assert.equal(await liveText.evaluate(el => el.scrollTop), 20)
  await shot('desktop-12-reread')
  assert.deepEqual(errors, [])
  assert.deepEqual(layoutIssues, [])
  console.log('Chat disclosures, editing, errors and streaming passed')
} catch (error) {
  console.log(errors, layoutIssues)
  if (CETE_SHOTS) await main.screenshot({ path: CETE_SHOTS + '/failure.png' }).catch(() => {})
  throw error
} finally {
  await browser.close()
}
