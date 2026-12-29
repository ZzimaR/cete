// Approvals, failures, stopped queues and unsaved edits, with a mocked API.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { openApp } from './app.mjs'

const now = Date.now()
const bot = (id, name, extra = {}) => ({
  id, name, kind: 'bot', mode: 'agent', description: '', systemPrompt: '', avatarColor: '#2563eb', avatarEmoji: name[0],
  modelConfig: { source: 'dsh', provider: '', model: '' }, memberIds: [], skillIds: [], messageCount: 1, lastMessageAtMs: now, ...extra,
})
const bots = [
  bot('bot-idle', 'Idle'), bot('bot-working', 'Working'), bot('bot-waiting', 'Waiting'), bot('bot-failed', 'Failed'),
  bot('room-crew', 'Crew', { kind: 'room', mode: 'chat', memberIds: ['bot-idle', 'bot-working', 'bot-waiting'], roomMode: 'relay' }),
]
const failures = ['HTTP 401 Unauthorized', 'HTTP 429 Too Many Requests', 'terminated', '模型没有返回文本。', '请求超时，请重试。']
const message = (id, extra) => ({ seq: extra.seq, id, timestampMs: now, ...extra })
const histories = {
  'bot-idle': [message('mention', { seq: 1, role: 'user', text: '@Working @Waiting 比较两种方案' }),
    message('long', { seq: 2, role: 'bot', senderId: 'bot-idle', senderName: 'Idle', status: 'done', text: '请 @Working 先看，再由 @Waiting 复核。' })],
  'bot-failed': [message('ask', { seq: 1, role: 'user', text: 'Go' }), ...failures.map((error, i) =>
    message('failed-' + i, { seq: i + 2, role: 'bot', senderId: 'bot-failed', senderName: 'Failed', status: 'error', text: '', error,
      ...(i === 4 ? { abortedReason: 'timeout' } : {}) })),
  message('stopped', { seq: 9, role: 'bot', senderId: 'bot-failed', senderName: 'Failed', status: 'aborted', abortedReason: 'user', text: 'Half a reply' })],
}
const taskQuestion = { id: 'question-one', question: 'Count orders or payments?', options: ['Payments', 'Orders'], askedAtMs: now }
const issue = { taskId: 'task-one', conversationId: 'room-crew', ownerId: 'bot-idle', ownerName: 'Idle', objective: 'Compare two months',
  reason: 'answer', minutes: 1, blocked: 1 }
const approval = {
  id: 'approval-one', botId: 'bot-waiting', botName: 'Waiting', targetId: 'bot-waiting', targetName: 'Waiting', callId: 'call-one',
  tool: 'write', kind: 'edit', path: '/work/app/index.ts', detail: '@@ L1 · -1 +1\n- before\n+ after', canRemember: true, createdAtMs: now,
}

for (const language of ['zh-CN', 'en-US']) {
  const zh = language === 'zh-CN'
  const { page, close } = await openApp({ language })
  try {
    const shell = page.locator('.cete_shell')
    const shot = async name => {
      if (!process.env.CETE_VISUAL_DIR) return
      await page.waitForTimeout(250) // Let entrance fades finish.
      await mkdir(process.env.CETE_VISUAL_DIR, { recursive: true })
      await page.screenshot({ path: join(process.env.CETE_VISUAL_DIR, `${zh ? 'zh' : 'en'}-${name}.png`) })
    }
    // Inspect the built-in agent before replacing the roster with fixtures.
    await shell.locator('.cete_item').first().waitFor()
    await shell.locator('.cete_workspace_nav .cete_dock_btn').click()
    await shell.locator('.cete_wizard [data-agent="bot-assistant"]').click()
    const butler = shell.locator('.cete_agent_page')
    const remove = butler.getByRole('button', { name: zh ? '删除智能体' : 'Delete agent', exact: true })
    await remove.waitFor()
    await shot('agent-overview')
    await butler.locator('[data-tab=instructions]').click()
    assert.equal(await remove.count(), 0)
    assert.equal(await butler.getByLabel(zh ? '名称' : 'Name', { exact: true }).inputValue(), zh ? 'Cete 管家' : 'Cete Butler')
    assert.match(await butler.getByRole('textbox', { name: zh ? '简介' : 'Description', exact: true }).inputValue(),
      zh ? /^通过对话创建智能体/ : /^Create agents and rooms/)
    const prompt = butler.locator('.cete_prompt_input')
    assert.match(await prompt.inputValue(), zh ? /^你是「Cete 管家」/ : /^You are Cete Butler/)
    await shot('agent-instructions')
    const roster = () => page.evaluate(async () => (await (await fetch('/api/cete/bots')).json()).bots[0])
    const before = await roster()
    await prompt.fill('Custom prompt')
    await butler.locator('.cete_agent_save .cete_btn_primary').click()
    await butler.locator('.cete_agent_save').waitFor({ state: 'detached' })
    const saved = await roster()
    assert.equal(saved.systemPrompt, 'Custom prompt')
    assert.equal(saved.name, before.name)
    assert.equal(saved.description, before.description)
    await butler.locator('.cete_page_head .cete_icon_btn').first().click()
    await butler.waitFor({ state: 'detached' })

    let approvals = [approval]
    let issues = [issue]
    const answers = []
    const decisions = []
    const failure = { targetId: 'bot-failed', sessionId: 'legacy:bot-failed', legacy: true, atMs: now, error: failures[0] }
    await page.route('**/api/cete/bots', route => route.fulfill({ json: { ok: true, bots } }))
    await page.route('**/api/cete/attention', route => {
      if (route.request().method() === 'POST') {
        decisions.push(route.request().postDataJSON())
        approvals = []
      }
      return route.fulfill({ json: { commands: [], approvals, failures: [failure], tasks: issues, running: ['bot-working'] } })
    })
    const notice = { id: 'question-one', kind: 'task_question', taskId: 'task-one', conversationId: 'room-crew', fromBotId: 'bot-idle',
      fromBotName: 'Idle', title: 'Question', body: taskQuestion.question, read: false, createdAtMs: now }
    await page.route('**/api/cete/inbox*', route => route.fulfill({ json: { items: [notice], unreadCount: 1 } }))
    await page.route('**/api/cete/tasks*', route => {
      if (route.request().method() === 'POST') {
        answers.push(route.request().postDataJSON())
        issues = []
        return route.fulfill({ json: {} })
      }
      return route.fulfill({ json: { activeCount: 1, tasks: [{ id: 'task-one', mode: 'async', status: 'paused', objective: issue.objective,
        conversationId: 'room-crew', ownerId: 'bot-idle', ownerName: 'Idle', createdAtMs: now, updatedAtMs: now,
        ...(issues.length && { question: taskQuestion }) }] } })
    })
    await page.route('**/api/cete/messages?*', route => {
      const messages = histories[new URL(route.request().url()).searchParams.get('botId')] ?? []
      return route.fulfill({ json: { ok: true, messages, hasEarlier: false, total: messages.length, compaction: null } })
    })
    await page.reload()

    // Every state is named in the sidebar, in words and with a mark.
    const row = name => shell.locator('.cete_item').filter({ has: page.getByText(name, { exact: true }) })
    await row('Idle').click()
    await row('Waiting').getByText(zh ? '等你批准 · index.ts' : 'Needs your approval · index.ts', { exact: true }).waitFor()
    await row('Failed').getByText(zh ? '回复失败' : 'Reply failed', { exact: true }).waitFor()
    await row('Working').getByText(zh ? '正在工作' : 'Working', { exact: true }).last().waitFor()
    assert.equal(await row('Waiting').locator('.cete_need[data-need=approval]').count(), 1)
    assert.equal(await row('Failed').locator('.cete_need[data-need=failed]').count(), 1)
    assert.equal(await row('Failed').locator('.cete_av').getAttribute('data-state'), 'failed')
    assert.equal(await shell.locator('.cete_nav_badge_need').innerText(), '3')
    await row('Crew').getByText(zh ? '等你答复' : 'Awaiting your answer', { exact: true }).waitFor()
    assert.equal(await row('Crew').locator('.cete_need[data-need=task]').count(), 1)

    // A mention sits on the baseline of the text around it.
    const offsets = await shell.locator('.cete_md_bot_name').evaluateAll(names => names.map(name => {
      const bottom = (node, before) => {
        const mark = document.createElement('span')
        mark.style.cssText = 'display:inline-block;width:1px;height:0;vertical-align:baseline'
        if (before) node.before(mark); else node.append(mark)
        const y = mark.getBoundingClientRect().bottom
        mark.remove()
        return y
      }
      return Math.abs(bottom(name) - bottom(name.closest('.cete_md_bot_chip'), true))
    }))
    assert.equal(offsets.length, 4)
    assert.ok(offsets.every(offset => offset <= 0.5), JSON.stringify(offsets))
    await shot('states')

    // Five causes, one layout, no raw provider text on the surface.
    await row('Failed').click()
    const endings = shell.locator('.cete_ending')
    await endings.nth(5).waitFor()
    const texts = await endings.locator('> div > span').allInnerTexts()
    assert.equal(new Set(texts).size, 6)
    assert.ok(texts.every(text => !/HTTP|terminated/.test(text)), texts.join('\n'))
    if (!zh) assert.ok(texts.every(text => !/\p{Script=Han}/u.test(text)), texts.join('\n'))
    assert.equal(new Set(await endings.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().width))).size, 1)
    assert.deepEqual(await endings.evaluateAll(nodes => nodes.map(node => node.dataset.tone)), [...failures.map(() => 'error'), 'neutral'])
    assert.equal(await shell.locator('.cete_notices .cete_notice').count(), 0)
    assert.equal(await shell.locator('.cete_remember_btn').count(), 1, 'only the stopped reply with text can be saved')
    await shot('failures')

    // The request sits next to the message box and answers one call.
    await row('Waiting').click()
    const card = shell.locator('.cete_approval')
    await card.waitFor()
    assert.equal(await card.locator('[data-kind=add]').innerText().then(text => text.trim()), '+ after')
    if (!zh) assert.doesNotMatch(await card.innerText(), /\p{Script=Han}/u)
    await shot('approval')
    await shell.locator('.cete_nav_inbox_btn').click()
    await shell.locator('.cete_needs .cete_approval').waitFor()
    // A room task waits in the same place, once, and can be answered there.
    const waiting = shell.locator('.cete_need_task')
    await waiting.getByText(taskQuestion.question).waitFor()
    assert.equal(await shell.locator('.cete_inbox_card').count(), 0)
    if (!zh) assert.doesNotMatch(await waiting.innerText(), /\p{Script=Han}/u)
    await shot('inbox')
    await waiting.getByRole('button', { name: 'Payments', exact: true }).click()
    await waiting.waitFor({ state: 'detached' })
    assert.equal(answers[0].message, 'Payments')
    await shell.locator('.cete_inbox_card').waitFor()
    assert.equal(await row('Crew').locator('.cete_need').count(), 0)
    await row('Waiting').click()
    await card.getByRole('button', { name: zh ? '允许这一次' : 'Allow once' }).click()
    await card.waitFor({ state: 'detached' })
    assert.deepEqual(decisions, [{ id: approval.id, decision: 'allow' }])

    // Unsaved edits survive Escape and a click outside. An untouched form closes at once.
    let unavailable = true
    await page.route('**/api/cete/tasks?*ownerId=bot-idle*', route => unavailable
      ? route.fulfill({ status: 503, json: { error: 'Unavailable' } })
      : route.fulfill({ json: { tasks: [], activeCount: 0 } }))
    await row('Idle').hover()
    await row('Idle').locator('.cete_item_edit').click()
    const editor = shell.locator('.cete_agent_page')
    await editor.waitFor()
    const warning = editor.getByText(zh ? '暂时无法读取任务记录。' : 'Task history is temporarily unavailable.')
    await warning.waitFor()
    assert.equal(await editor.locator('.cete_agent_empty').count(), 0)
    unavailable = false
    await editor.getByRole('button', { name: zh ? '重试' : 'Retry', exact: true }).first().click()
    await warning.waitFor({ state: 'detached' })
    await editor.getByText(zh ? '还没有工作记录。发一条消息就能开始。' : 'No work yet. Send a message to start.').waitFor()
    await row('Waiting').click()
    await editor.waitFor({ state: 'detached' })
    await row('Idle').hover()
    await row('Idle').locator('.cete_item_edit').click()
    await editor.locator('[data-tab=instructions]').click()
    const name = editor.locator('input').first()
    await name.fill('Renamed')
    // Changes stay while the user looks at another tab of the same page.
    await editor.locator('[data-tab=files]').click()
    await editor.locator('.cete_agent_save').waitFor()
    await editor.locator('[data-tab=instructions]').click()
    const ask = shell.getByRole('alertdialog')
    for (const leave of [() => row('Waiting').click(), () => shell.locator('.cete_nav_inbox_btn').click(), () => editor.locator('.cete_page_head .cete_icon_btn').first().click()]) {
      await leave()
      await ask.waitFor()
      await shot('unsaved')
      await page.keyboard.press('Escape')
      await ask.waitFor({ state: 'detached' })
      assert.equal(await name.inputValue(), 'Renamed')
    }
    await name.fill('Idle')
    await row('Waiting').click()
    await editor.waitFor({ state: 'detached' })
  } finally { await close() }
}
console.log('Approvals, failures, mention baseline and unsaved edits OK in both languages')
