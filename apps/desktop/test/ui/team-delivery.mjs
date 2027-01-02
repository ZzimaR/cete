// Reproduce workers finishing while the lead is speaking. Both views read real task and history databases.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CeteStore } from '../../../../packages/core/src/store.ts'
import { taskMessage, taskMessageId } from '../../../../packages/core/src/tasks/delivery.ts'
import { summaryRequests } from '../../../../packages/core/src/tasks/lifecycle.ts'
import { CeteTaskInboxService } from '../../../../packages/core/src/tasks/service.ts'
import { addCouncil, openApp } from './app.mjs'

for (const [language, colorScheme] of [['zh-CN', 'light'], ['en-US', 'dark']]) {
  const zh = language === 'zh-CN'
  const profile = await mkdtemp(join(tmpdir(), 'cete-ui-reading-'))
  const options = { language, colorScheme, reducedMotion: 'reduce', profile }
  let { app, page, connect, close } = await openApp(options)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const shot = async name => {
    if (!process.env.CETE_VISUAL_DIR) return
    await mkdir(process.env.CETE_VISUAL_DIR, { recursive: true })
    if (name !== 'quote') await page.mouse.move(10, 100)
    await page.screenshot({ path: join(process.env.CETE_VISUAL_DIR, name + '-' + language + '.png'), animations: 'disabled' })
  }
  try {
    const { dataDir } = await connect()
    await addCouncil(page)
    const store = new CeteStore(dataDir, { seedDefaults: false })
    const room = store.requireBot('room-council')
    const [lead, analyst, reviewer] = room.memberIds.map(id => store.requireBot(id))
    const secondRoom = store.saveBot({ kind: 'room', name: 'Other team', memberIds: [analyst.id, reviewer.id] })
    for (const id of [lead.id, secondRoom.id]) store.appendMessage(id, { role: 'user', text: 'Check the notes', status: 'done' })
    const other = store.createSession(room.id, { title: zh ? '对照实验' : 'Control experiment' })
    store.appendMessage({ targetId: room.id, sessionId: other.id }, { role: 'user', text: other.title, status: 'done' })
    const target = { targetId: room.id, sessionId: store.createSession(room.id, { title: zh ? '记忆系统研究' : 'Memory systems' }).id }
    const question = zh ? '如何研究智能体的长期记忆？请给我一份研究指南。' : 'How should I study long-term agent memory? Please put together a research guide.'
    const request = store.appendMessage(target, { role: 'user', text: question, status: 'done' })
    const tasks = new CeteTaskInboxService(dataDir)
    const started = Date.now()
    const finish = (owner, text, extra = {}) => {
      const created = tasks.createTask({ conversationId: room.id, sessionId: target.sessionId, chainId: request.id,
        requestMessageId: request.id, objective: question, requesterId: lead.id, requesterName: lead.name,
        ownerId: owner.id, ownerName: owner.name, ...extra })
      const task = tasks.markCompleted(created.id, text)
      const message = taskMessage(task, owner, started, { text }, lead, undefined, tasks)
      // Exercise the same screen with an existing conversation and with newly persisted metadata.
      if (zh) delete message.delivery
      store.appendMessage(target, { ...message, id: taskMessageId(task) })
      return task
    }
    const excerpt = zh ? '区分临时指令和长期偏好。' : 'Distinguish temporary instructions from lasting preferences.'
    const one = finish(reviewer, excerpt, { notifyBotId: lead.id })
    const two = finish(analyst, zh ? '比较各组的更新准确率。' : 'Compare update accuracy across groups.', { notifyBotId: lead.id })
    const opening = zh ? '我会和两位同事分别核对选题和实验方案，再整理成一份研究指南。'
      : 'I’ll check the research question and experiment design with two teammates, then prepare your guide.'
    store.appendMessage(target, { role: 'bot', status: 'done', senderId: lead.id, senderName: lead.name, text: opening,
      ...(!zh && { replyStart: { afterSeq: request.seq, atMs: started } }),
      steps: [one, two].map(task => ({ callId: task.id, name: 'cete_delegate_async', startedAtMs: started,
        endedAtMs: task.createdAtMs, status: 'done', argsPreview: '{}' })) })
    const title = zh ? '智能体长期记忆研究指南与评测方法' : 'A guide to long-term agent memory and evaluation'
    const intro = zh ? '建议先研究记忆更新。当用户更正偏好后，智能体能否采用新信息，同时保留其他仍然有效的偏好？'
      : 'Start with memory updates. When a user corrects a preference, can the agent apply it without losing other valid preferences?'
    const end = zh ? '附录 · 可复现实验清单' : 'Appendix · Reproducibility checklist'
    const topics = zh ? ['明确研究问题', '建立对照组', '设计评测指标'] : ['Research question', 'Baselines', 'Evaluation']
    const notes = zh ? ['把记忆拆成写入、检索和使用三个环节，逐一记录失败发生在哪一步。',
      '用相同的会话、问题和上下文预算比较不同方案。每组单独记录输入长度与延时。',
      '同时报告更新准确率和旧偏好误删率。加入只在当前任务有效的指令，检查是否出现过度更新。']
      : ['Separate writing, retrieval and use. Identify the stage where each error occurs.',
        'Compare methods on the same conversations, questions and context budget. Log input length and latency.',
        'Track update accuracy and unrelated deletions. Include instructions that apply only to a single task.']
    const examples = zh
      ? ['单次例外|今天请用英文，平时仍用中文。|下一次恢复中文', '长期变更|以后请用英文回复。|后续会话沿用英文', '限定范围|项目周报需要英文。|其他对话保留原偏好']
      : ['Exception|Use English today only.|Revert tomorrow', 'Update|Use English from now on.|Keep the change', 'Scope|Write weekly reports in English.|Keep other preferences']
    const table = [zh ? '情形|用户指令|期望结果' : 'Case|Request|Expected', '---|---|---', ...examples].join('\n')
    const report = ['# ' + title, intro, ...topics.flatMap((topic, i) => ['## ' + topic, notes[i]]), table,
      ...Array.from({ length: 100 }, (_, i) => '### ' + (zh ? '样本 ' : 'Case ') + (i + 1) + '\n\n' + [notes[i % 3], examples[i % 3].split('|')[1]].join('\n\n')),
      '## ' + end].join('\n\n')
    assert.ok(report.length > 6000)
    const last = finish(lead, report, { kind: 'decision', wakeKey: summaryRequests([one, two])[0].wakeKey,
      requesterId: reviewer.id, requesterName: reviewer.name, dependsOnTaskIds: [one.id, two.id] })
    tasks.dispose()
    await page.evaluate(([id, key]) => {
      localStorage.setItem('cete.lastTarget', id)
      localStorage.setItem('cete.work.last.v1', JSON.stringify([[id, key]]))
    }, [room.id, target.sessionId])
    let reads = 0
    await page.route('**/api/cete/tasks?report=*', route => { reads++; return route.continue() })
    await page.reload()
    const thread = page.locator('.cete_thread')
    const group = thread.locator('.cete_contributions')
    const doc = thread.locator('.cete_delivery_doc')
    await doc.getByText(title, { exact: true }).waitFor()
    await thread.getByText(intro).waitFor()
    assert.equal(reads, 0)
    const text = await thread.innerText()
    assert.ok(text.includes(opening) && text.indexOf(opening) < text.indexOf(await group.innerText()))
    assert.ok(text.indexOf(await group.innerText()) < text.indexOf(intro))
    assert.doesNotMatch(text, /Full result available|完整结果可在|Background task completed|后台任务已完成/)
    assert.ok(!text.includes(excerpt))
    await shot('conversation')
    await thread.getByText(opening).evaluate(el => document.getSelection().selectAllChildren(el))
    const quote = page.locator('.cete_selection_quote')
    await quote.hover()
    assert.equal(await quote.evaluate(el => {
      const ctx = document.createElement('canvas').getContext('2d')
      ctx.fillStyle = getComputedStyle(el).backgroundColor
      ctx.fillRect(0, 0, 1, 1)
      return ctx.getImageData(0, 0, 1, 1).data[3]
    }), 255, 'The hovered quote button must cover the reply beneath it')
    await shot('quote')
    await page.evaluate(() => document.getSelection().removeAllRanges())
    await quote.waitFor({ state: 'hidden' })
    await group.locator(':scope > summary').click()
    await group.locator('.cete_contribution > summary').first().click()
    await group.getByText(excerpt, { exact: false }).waitFor()
    await group.locator(':scope > summary').click()
    await doc.click()
    const panel = page.locator('.cete_file_preview[data-view="report"]')
    await panel.getByText(end, { exact: true }).waitFor({ state: 'attached' })
    assert.equal(reads, 1)
    const tab = panel.getByRole('tab', { name: title })
    assert.equal(await tab.count(), 1)
    assert.ok(await tab.locator('bdi').evaluate(label => label.scrollWidth > label.clientWidth))
    const right = await tab.evaluate(button => button.getBoundingClientRect().right)
    const left = await panel.locator('.cete_preview_bar button[aria-haspopup]').evaluate(button => button.getBoundingClientRect().left)
    assert.ok(left >= right && left - right <= 5, 'The add button should sit beside the truncated report tab')
    assert.ok((await panel.locator('footer a').getAttribute('href')).includes(last.id))
    await shot('report')
    const grip = panel.locator('.cete_preview_grip')
    await grip.press('ArrowLeft')
    const width = await grip.getAttribute('aria-valuenow')
    const reader = panel.locator('.cete_file_doc')
    await reader.locator('h3').nth(16).evaluate(el => el.scrollIntoView())
    const top = await reader.evaluate(el => el.scrollTop)
    assert.ok(top > 1000)
    await doc.click()
    assert.equal(await panel.getByRole('tab').count(), 1)
    await page.locator(`[data-session-row="${other.id}"]`).click()
    await panel.waitFor({ state: 'hidden' })
    await page.locator(`[data-session-row="${target.sessionId}"]`).click()
    assert.equal(await reader.evaluate(el => el.scrollTop), top)
    await shot('resumed')
    // Switching targets must not close the destination's panel or borrow the previous one's tabs.
    const visit = async id => {
      const item = page.locator(`.cete_item[data-target="${id}"]`)
      await item.click()
      await page.locator(`.cete_item[data-target="${id}"][data-selected=true]`).waitFor()
    }
    const drawer = page.locator('.cete_file_preview')
    await visit(lead.id)
    await drawer.waitFor({ state: 'hidden' })
    await page.locator('.cete_activity_toggle').click()
    await drawer.locator('.cete_panel_list [data-section=files]').click()
    await drawer.locator('.cete_preview_grip').press('ArrowRight')
    const agentWidth = await drawer.locator('.cete_preview_grip').getAttribute('aria-valuenow')
    assert.notEqual(agentWidth, width)
    await visit(room.id)
    assert.equal(await reader.evaluate(el => el.scrollTop), top, 'Returning from an agent restores the report')
    await visit(secondRoom.id)
    await drawer.waitFor({ state: 'hidden' })
    await page.locator('.cete_activity_toggle').click()
    await drawer.locator('.cete_panel_list [data-section=flow]').click()
    await visit(lead.id)
    await drawer.locator('[role=tab][aria-selected=true][data-section=files]').waitFor()
    assert.equal(await drawer.locator('.cete_preview_grip').getAttribute('aria-valuenow'), agentWidth)
    await page.locator('.cete_activity_toggle').click()
    await visit(secondRoom.id)
    await drawer.locator('[role=tab][aria-selected=true][data-section=flow]').waitFor()
    await visit(lead.id)
    await drawer.waitFor({ state: 'hidden' })
    await visit(secondRoom.id)
    await visit(room.id)
    assert.equal(await reader.evaluate(el => el.scrollTop), top, 'Returning from another room restores the report')
    assert.equal(await grip.getAttribute('aria-valuenow'), width)
    await panel.getByRole('tab').press('Escape')
    await panel.waitFor({ state: 'hidden' })
    await doc.click()
    assert.equal(await reader.evaluate(el => el.scrollTop), top, 'Closing a report keeps its place')
    await page.setViewportSize({ width: 420, height: 760 })
    await panel.locator('.cete_file_doc').waitFor()
    assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    await shot('narrow')
    await panel.getByRole('tab').press('Escape')
    await panel.waitFor({ state: 'hidden' })
    const inline = thread.locator('.cete_delivery_inline')
    await inline.click()
    await thread.getByText(end, { exact: true }).waitFor({ state: 'attached' })
    await inline.click()
    await thread.getByText(end, { exact: true }).waitFor({ state: 'detached' })
    assert.ok(await thread.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    // Quit with a new reading position, then reopen at desktop width in the same profile.
    await doc.click()
    await reader.locator('h3').nth(34).evaluate(el => el.scrollIntoView())
    assert.ok(!(await page.evaluate(() => localStorage.getItem('cete.panelHistory.v1'))).includes(title))
    const bounds = await app.evaluate(({ BrowserWindow, screen }) => {
      const win = BrowserWindow.getAllWindows()[0]
      const area = screen.getPrimaryDisplay().workArea
      win.setBounds({ x: area.x + 12, y: area.y + 14, width: Math.min(1050, area.width - 30), height: Math.min(680, area.height - 30) })
      return win.getNormalBounds()
    })
    await close();
    ({ app, page, close } = await openApp(options))
    assert.deepEqual(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getNormalBounds()), bounds)
    page.on('pageerror', error => errors.push(error.message))
    await page.locator('.cete_file_preview').getByRole('tab', { name: title }).waitFor()
    assert.equal(await page.locator('.cete_preview_grip').getAttribute('aria-valuenow'), width)
    const reopened = page.locator('.cete_file_preview .cete_file_doc')
    const distance = await reopened.locator('h3').nth(34).evaluate(el =>
      el.getBoundingClientRect().top - el.closest('.cete_file_doc').getBoundingClientRect().top)
    assert.ok(Math.abs(distance) <= 1, 'Reopening after restart should show the same heading, offset: ' + distance)
    await shot('restarted')
    await reopened.evaluate(el => { el.scrollTop = 0 })
    await page.locator('.cete_preview_tabs [role=tab]').press('Escape')
    await page.locator('.cete_delivery_doc').click()
    assert.equal(await reopened.evaluate(el => el.scrollTop), 0, 'Going back to the top clears the saved position')
    assert.deepEqual(errors, [])
  } catch (error) {
    await shot('failure')
    console.error(errors, (await page.locator('.cete_shell').innerText()).slice(-1300))
    throw error
  } finally {
    await close()
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }
}
