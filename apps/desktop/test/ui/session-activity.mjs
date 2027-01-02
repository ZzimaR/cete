// Only the model is scripted. The workbench, file tool, dispatch, attention and task graph are real.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { addCouncil, openApp } from './app.mjs'

async function exercise(language, parallel = false) {
  const zh = language === 'zh-CN'
  const { page, connect, close } = await openApp({ language, width: 1360, height: 850, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const hold = Promise.withResolvers()
  const checked = Promise.withResolvers()
  let started = false
  let checkNext = false
  const server = createServer(async (req, res) => {
    if (req.url !== '/v1/chat/completions') return res.writeHead(404).end()
    let raw = ''
    for await (const chunk of req) raw += chunk
    const { messages, tools } = JSON.parse(raw)
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const send = (delta, finish_reason) => res.end('data: ' + JSON.stringify({ choices: [{ delta, finish_reason }] }) + '\n\ndata: [DONE]\n\n')
    if (!started && tools?.some(tool => tool.function.name === 'write')) {
      started = true
      return send({ tool_calls: [{ id: 'write-report', index: 0, type: 'function',
        function: { name: 'write', arguments: JSON.stringify({ file_path: 'retention.csv', content: 'month,percent\n10,24\n11,27' }) } }] }, 'tool_calls')
    }
    if (checkNext) {
      checkNext = false
      await checked.promise
    }
    if (messages.at(-1).role === 'tool' || parallel) await hold.promise
    send({ content: zh ? '复购率从 24% 提升到 27%。' : 'Repeat purchases rose from 24% to 27%.' }, 'stop')
  })
  const shot = async name => {
    if (process.env.CETE_VISUAL_DIR) await page.screenshot({ path: join(process.env.CETE_VISUAL_DIR, 'activity-' + language + '-' + name + '.png'), animations: 'disabled' })
  }
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    await connect('http://127.0.0.1:' + server.address().port)
    await addCouncil(page)
    const room = page.locator('.cete_item[data-channel=true]').first()
    await room.click()
    const input = page.locator('.cete_composer_input')
    const goal = zh ? '整理十月和十一月的复购率，核对数据，再写一份摘要。'
      : 'Compare October and November repeat purchases, check the data, then write a summary.'
    await input.fill(goal)
    const crew = page.locator('.cete_crew_launch')
    async function openCrew() {
      await page.getByRole('button', { name: zh ? '消息工具' : 'Message tools' }).click()
      await page.getByText(zh ? '指定成员' : 'Choose members', { exact: true }).click()
      await crew.waitFor()
    }
    await openCrew()
    const task = crew.getByRole('textbox')
    assert.equal(await task.inputValue(), goal)
    const start = crew.getByRole('button', { name: zh ? '开始协作' : 'Start work' })
    assert.equal(await crew.getByRole('checkbox', { checked: true }).count(), 0)
    assert.equal(await crew.getByRole('radio', { checked: true }).getAttribute('tabindex'), '0')
    assert.ok(await start.isDisabled())
    assert.match(await crew.getByRole('status').innerText(), zh ? /同一份任务/ : /same task/)
    await crew.getByRole('button', { name: zh ? '全选' : 'Select everyone', exact: true }).click()
    if (!parallel) {
      await crew.getByRole('radio', { name: zh ? '依次接力' : 'Sequence' }).click()
      await crew.getByRole('button', { name: zh ? '将 Orca 前移' : 'Move Orca earlier' }).click()
      await crew.getByRole('checkbox', { name: 'Lumi' }).click()
      await crew.getByRole('checkbox', { name: 'Moby' }).click()
      assert.ok(await start.isDisabled())
      await crew.getByRole('checkbox', { name: 'Moby' }).click()
      await crew.getByRole('checkbox', { name: 'Lumi' }).click()
      await crew.getByRole('button', { name: zh ? '放入草稿' : 'Use in draft' }).click()
      assert.equal(await input.inputValue(), '@Orca @Moby @Lumi ' + goal)
      await openCrew()
      assert.equal(await task.inputValue(), goal)
      assert.equal(await crew.getByRole('checkbox', { checked: true }).count(), 3)
      assert.equal(await crew.getByRole('radio', { checked: true }).getAttribute('data-tab'), 'sequence')
    } else {
      await task.fill('')
      assert.ok(await start.isDisabled())
      await task.fill(goal)
    }
    await page.mouse.move(10, 10)
    await shot(parallel ? 'crew-parallel' : 'crew-sequence')
    await page.emulateMedia({ colorScheme: 'dark' })
    await shot(parallel ? 'crew-parallel-dark' : 'crew-sequence-dark')
    await page.setViewportSize({ width: 420, height: 700 })
    assert.ok(await crew.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().top >= 51))
    assert.ok(await crew.locator('.cete_crew_heading').evaluate(el =>
      el.lastElementChild.getBoundingClientRect().left - el.firstElementChild.getBoundingClientRect().right >= 12))
    await shot(parallel ? 'crew-parallel-phone' : 'crew-sequence-phone')
    await page.setViewportSize({ width: 1360, height: 850 })
    await page.emulateMedia({ colorScheme: 'light' })
    await start.click()
    await crew.waitFor({ state: 'detached' })
    const rows = page.locator('.cete_session_action')
    const file = rows.filter({ hasText: 'retention.csv' })
    await file.waitFor({ timeout: 18000 })
    assert.equal(await input.inputValue(), '')
    assert.equal(await rows.count(), 3)
    if (!parallel) assert.match(await file.innerText(), /Orca/)
    const second = parallel ? rows.filter({ hasText: 'Moby' }) : rows.filter({ hasText: zh ? '等待 Orca 完成' : 'Waiting for Orca' })
    await second.waitFor()
    const receipt = page.locator('.cete_crew_receipt')
    await receipt.getByRole('button', { name: zh ? '查看流程' : 'View workflow' }).click()
    await page.locator('.cete_flow_count').getByText(/0\/3/).waitFor()
    assert.equal(await page.locator('.cete_turn:has(.cete_crew_receipt) .cete_turn_head').count(), 0)
    await page.locator('.cete_item[data-channel=false]').first().click()
    await second.click()
    const selected = page.locator('.cete_flow_action[aria-pressed=true]')
    await selected.waitFor()
    assert.match(await selected.locator('..').innerText(), /Moby/)
    await file.click()
    await page.locator('.cete_flow_node:has([aria-pressed=true])').getByText(/retention\.csv/).waitFor()
    const names = page.locator('.cete_flow_people .cete_md_bot_name')
    assert.equal(await names.count(), 3)
    assert.ok(await names.evaluateAll(labels => labels.every(label => label.scrollWidth <= label.clientWidth + 1)),
      'Short assignee names must fit in the tracking panel')
    await page.mouse.move(10, 10)
    if (parallel) {
      assert.equal(await page.locator('.cete_session_action[data-state=working]').count(), 3)
      assert.equal(new Set(await page.locator('.cete_flow_node').evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().top))).size, 1)
    }
    await shot(parallel ? 'parallel' : 'light')
    await page.emulateMedia({ colorScheme: 'dark' })
    if (!parallel) await shot('dark')
    await page.setViewportSize({ width: 640, height: 800 })
    if (!parallel) await shot('narrow')
    await page.setViewportSize({ width: 420, height: 800 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.setViewportSize({ width: 1360, height: 850 })
    checkNext = zh && !parallel
    hold.resolve()
    if (zh && !parallel) {
      const review = rows.filter({ hasText: '正在工作' })
      await review.waitFor({ timeout: 18000 })
      assert.match(await review.innerText(), /Moby/)
      assert.equal(await rows.count(), 2)
      await review.click()
      await page.locator('.cete_flow_count').getByText(/1\/3/).waitFor()
      await page.locator('.cete_flow_node:has([aria-pressed=true])').getByText('正在工作').waitFor()
      assert.doesNotMatch(await page.locator('.cete_inspect_task').innerText(), /整理十月|0 步/)
      await page.mouse.move(10, 10)
      await shot('handoff')
      checked.resolve()
    }
    await rows.first().waitFor({ state: 'detached', timeout: 18000 })
    await page.locator('.cete_flow_count').getByText(/3\/3/).waitFor()
    await page.locator('.cete_item[data-channel=false]').first().click()
    await page.locator('.cete_item[data-channel=true]').first().click()
    await receipt.getByRole('button').click()
    await page.locator('.cete_flow_count').getByText(/3\/3/).waitFor()
    await page.mouse.move(10, 10)
    await shot(parallel ? 'parallel-finished' : 'finished')
    assert.deepEqual(errors, [])
  } catch (error) {
    await shot('failure')
    console.error(errors, await page.locator('.cete_shell').innerText())
    throw error
  } finally {
    hold.resolve()
    checked.resolve()
    server.closeAllConnections()
    server.close()
    await close()
  }
}

await exercise('zh-CN')
await exercise('en-US')
await exercise('zh-CN', true)
