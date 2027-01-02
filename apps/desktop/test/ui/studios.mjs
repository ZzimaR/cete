// Drive the real studio workflow with a loopback model. Only the model's replies are scripted.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { realpathSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { studioAvatars } from '@cete/contracts/studios.ts'
import { openApp } from './app.mjs'
import { openDock } from './navigation.mjs'

for (const [language, colorScheme] of [['zh-CN', 'light'], ['en-US', 'dark']]) {
  const zh = language === 'zh-CN'
  const objective = zh ? '比较三个门店的日订单量，计算均值。' : 'Compare daily orders across three stores and calculate the mean.'
  const question = zh ? '遮阴能否减少午后热量？' : 'Does shade reduce afternoon heat?'
  const excerpt = zh ? '同一街区的两支温度计在下午两点分别记录到 28°C 和 31°C。'
    : 'At 2 pm two thermometers on the same block recorded 28°C and 31°C.'
  const report = zh ? '三个门店日订单量均值为 12 单 [D1]。' : 'The three stores averaged 12 orders per day [D1].'
  let requests = 0
  const phases = []
  const cited = zh ? '比较日订单量，引用计算记录。' : 'Compare daily orders and cite the calculation record.'
  const uncitedReport = report.replace(' [D1]', '')
  let attempts = 0
  const research = []
  const errors = []
  const model = createServer(async (req, res) => {
    requests++
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const { messages } = JSON.parse(Buffer.concat(chunks))
    const prompt = JSON.stringify(messages)
    const phase = /\[Studio (WORK|REVIEW)\]/.exec(prompt)?.[1]
    const send = (content, finish_reason = null) => res.write('data: ' + JSON.stringify({
      choices: [{ delta: { content }, finish_reason }],
    }) + '\n\n')
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    if (phase && prompt.includes(question)) {
      // A pending stream lets pause and cancel interrupt actual model requests.
      research.push({ prompt, res })
      model.emit('research')
      send(zh ? '正在核对温度记录' : 'Checking the temperature records')
      return
    }
    if (phase && prompt.includes(objective)) phases.push(phase)
    const verdict = zh ? 'PASS|核实三行订单之和为 36。' : 'PASS|The three rows sum to 36 orders.'
    // Omit the required calculation reference. Only the final report needs it.
    const text = phase === 'WORK' && prompt.includes(cited) ? uncitedReport + ' #' + ++attempts : report
    send(phase === 'REVIEW' ? verdict : phase ? text : 'OK', 'stop')
    res.end('data: [DONE]\n\n')
  })
  const { app, page, profile, connect, close } = await openApp({ language, colorScheme, reducedMotion: 'reduce' })
  try {
    model.listen(0, '127.0.0.1')
    await once(model, 'listening')
    page.on('pageerror', error => errors.push(error.message))
    await connect('http://127.0.0.1:' + model.address().port)
    await page.reload()
    const shell = page.locator('.cete_shell')
    const wizard = shell.locator('.cete_wizard')
    const form = wizard.locator('.cete_studio_form')
    const progress = shell.locator('.cete_studio_progress')
    const state = async status => {
      await shell.locator('.cete_studio_progress[data-status="' + status + '"]').waitFor({ timeout: 20000 })
      // The task list refreshes separately. It must catch up when the workflow stops.
      if (status !== 'running') await shell.locator('.cete_bg_tasks_bar .cete_spinner').waitFor({ state: 'detached' })
    }
    const action = name => progress.locator('[data-action="' + name + '"]')
    const shot = async name => {
      if (!process.env.CETE_VISUAL_DIR) return
      await mkdir(process.env.CETE_VISUAL_DIR, { recursive: true })
      await page.screenshot({ path: join(process.env.CETE_VISUAL_DIR, (zh ? 'zh' : 'en') + '-studio-' + name + '.png'), animations: 'disabled' })
    }
    const checkNarrow = async (region, name) => {
      await page.setViewportSize({ width: 420, height: 720 })
      try {
        await region.evaluate(el => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
        assert.ok(await region.evaluate(el => el.scrollWidth <= el.clientWidth + 1), name + ' overflows at 420 px')
        if (name === 'paused') {
          assert.equal(await shell.locator('.cete_scroll').evaluate(el => el.scrollTop), 0, 'Show the plan from its first step')
        }
        await shot(name + '-narrow')
      } finally {
        await page.setViewportSize({ width: 1360, height: 850 })
      }
    }
    const sprites = region => region.locator('.cete_av .cete_px').evaluateAll(nodes => nodes.map(svg => svg.innerHTML))
    const openStudio = async kind => {
      await shell.locator('.cete_item').first().waitFor()
      await openDock(shell, zh ? '团队模板' : 'Team templates')
      if (kind === 'research' && !requests) {
        await shot('dock')
        const search = wizard.getByRole('searchbox')
        for (const [term, match] of [['Research and analysis', 'research'], ['数据', 'analysis'], ['research', 'research']]) {
          await search.fill(term)
          const cards = wizard.locator('.cete_wizard_cards button')
          assert.equal(await cards.count(), 1, term)
          assert.equal(await cards.getAttribute('data-studio'), match)
        }
        await search.fill('')
      }
      const card = wizard.locator('button[data-studio="' + kind + '"]')
      const pair = await sprites(card)
      assert.equal(pair.length, 2)
      assert.notEqual(pair[0], pair[1])
      await card.click()
      await wizard.getByRole('button', { name: zh ? '创建群聊' : 'Create room', exact: true }).waitFor()
      assert.equal(await form.count(), 0)
      assert.equal(await wizard.locator('.cete_role_toggle').count(), kind === 'research' ? 5 : 3)
      const members = await sprites(wizard.locator('.cete_role_toggle'))
      assert.equal(new Set(members).size, studioAvatars[kind].length)
      assert.ok(pair.every((avatar, i) => avatar === members[i]), 'Card avatars match the first two members')
      return members
    }
    const guided = wizard.getByRole('button', { name: zh ? '单独创建分阶段报告…' : 'Set up a separate guided report…' })
    const start = async (kind, fields) => {
      const members = await openStudio(kind)
      await guided.click()
      await form.locator('summary').click()
      assert.deepEqual(await sprites(form.locator('dl')), members)
      await form.locator('summary').click()
      for (const [name, value] of Object.entries(fields)) await form.locator('[name="' + name + '"]').fill(value)
      await shot(kind)
      await checkNarrow(form, kind)
      await wizard.locator('.cete_btn_primary').click()
      await wizard.waitFor({ state: 'detached' })
    }
    const folder = shell.locator('.cete_folder_switch')
    const project = await mkdtemp(join(realpathSync.native(tmpdir()), 'cete-studio-project-'))
    try {
      await app.evaluate(({ dialog }, dir) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
      }, project)
      for (const kind of ['research', 'analysis']) {
        await openStudio(kind)
        if (kind === 'research') {
          await guided.click()
          await wizard.getByRole('button', { name: zh ? '返回' : 'Back', exact: true }).click()
          await guided.waitFor()
        }
        await shot(kind + '-team')
        await checkNarrow(wizard, kind + '-team')
        const name = await wizard.locator('#cete-wizard-title').innerText()
        await wizard.locator('.cete_btn_primary').click()
        await wizard.waitFor({ state: 'detached' })
        await folder.getByText(zh ? '托管工作区' : 'Managed workspace').waitFor()
        assert.equal(await progress.count(), 0)
        const bots = await page.evaluate(async () => (await (await fetch('/api/cete/bots')).json()).bots)
        const room = bots.find(bot => bot.kind === 'room' && bot.name === name)
        assert.ok(!('roomMode' in room))
        assert.equal(room.memberIds.length, kind === 'research' ? 5 : 3)
        assert.deepEqual(room.memberIds.map(id => bots.find(bot => bot.id === id)?.avatarPreset), studioAvatars[kind])
        assert.ok(room.memberIds.every(id => bots.find(bot => bot.id === id)?.mode === 'agent'))
        if (kind === 'research') {
          await folder.click()
          await page.getByRole('button', { name: zh ? '打开文件夹…' : 'Open folder…', exact: true }).click()
          await shell.locator('.cete_folder_switch').and(page.getByTitle(project, { exact: true })).waitFor()
          await shell.locator('.cete_activity_toggle').click()
          const panel = shell.locator('.cete_file_preview')
          await panel.locator('.cete_panel_title').waitFor()
          await shot('room')
          await panel.locator('.cete_preview_bar > .cete_icon_btn').last().click()
        }
      }
      assert.equal(requests, 0, 'Creating rooms and choosing a folder must not call the model')
    } finally {
      await rm(project, { recursive: true, force: true })
    }
    await start('analysis', { objective, csv: 'store,orders\nEast,9\nWest,12\nNorth,15', label: 'store', value: 'orders' })
    await state('completed')
    const body = shell.locator('.cete_studio_report')
    await body.getByText(report, { exact: false }).first().waitFor()
    assert.equal(await shell.locator('.cete_studio_plan li[aria-current=step]').count(), 0)
    assert.deepEqual(phases, Array(5).fill(['WORK', 'REVIEW']).flat())
    await shot('completed')
    await checkNarrow(progress, 'completed')
    // Electron owns the download dialog. Save the real ZIP inside the temporary profile.
    const file = join(profile, 'delivery.zip')
    const transfer = await app.evaluateHandle(({ session }, path) => ({
      result: new Promise(resolve => {
        const timer = setTimeout(() => resolve('timeout'), 10000)
        session.defaultSession.once('will-download', (_, item) => {
          item.setSavePath(path)
          item.once('done', (_, state) => { clearTimeout(timer); resolve(state) })
        })
      }),
    }), file)
    await action('download').click()
    assert.equal(await transfer.evaluate(handle => handle.result), 'completed')
    await transfer.dispose()
    const zip = unzipSync(await readFile(file))
    const audit = JSON.parse(strFromU8(zip['audit.json']))
    assert.equal(audit.goal, objective)
    assert.equal(audit.reviews.length, 5)
    assert.ok(strFromU8(zip['report.md']).includes(report))
    assert.equal(JSON.parse(strFromU8(zip['analysis/statistics.json'])).stats[0].mean, 12)
    assert.ok(zip['figures/comparison.svg'].length > 0)

    await start('research', { objective: question, title: zh ? '夏季街区温度记录' : 'Summer street temperatures', excerpt })
    const working = async index => {
      await state('running')
      if (!research[index]) await once(model, 'research', { signal: AbortSignal.timeout(10000) })
      assert.ok(research[index].prompt.includes(excerpt))
      assert.equal(research[index].res.destroyed, false)
      return research[index].res
    }
    const checkPlan = async () => {
      const steps = shell.locator('.cete_studio_plan li')
      await steps.nth(7).waitFor()
      assert.equal(await steps.count(), 8)
      assert.equal(await steps.first().getAttribute('aria-current'), 'step')
    }
    const first = await working(0)
    await checkPlan()
    const room = await shell.locator('.cete_item[data-channel=true][data-selected=true]').getAttribute('data-target')
    assert.ok(room)
    await page.reload()
    await shell.locator('.cete_item[data-target="' + room + '"]').click()
    await state('running')
    await checkPlan()
    assert.equal(first.destroyed, false)
    assert.equal(research.length, 1)
    await shot('running')
    await action('pause').click()
    await state('paused')
    if (!first.destroyed) await once(first, 'close', { signal: AbortSignal.timeout(5000) })
    const note = zh ? '区分观测与因果，保留测量时间。' : 'Distinguish observation from causation. Keep the measurement time.'
    await shell.locator('.cete_studio_guidance textarea').fill(note)
    await shot('paused')
    await checkNarrow(progress, 'paused')
    await action('resume').click()
    const resumed = await working(1)
    assert.ok(research[1].prompt.includes(note))
    assert.equal(await shell.locator('.cete_studio_guidance').count(), 0)
    await action('cancel').click()
    await page.locator('.cete_confirm_modal .cete_btn_danger').click()
    await state('cancelled')
    if (!resumed.destroyed) await once(resumed, 'close', { signal: AbortSignal.timeout(5000) })
    assert.equal(research.length, 2)
    assert.equal(await action('download').count(), 0)
    await shot('cancelled')
    // A rejected report is still readable. A rewrite without room for its review cannot start.
    await start('analysis', { objective: cited, csv: 'store,orders\nEast,9\nWest,12\nNorth,15', label: 'store', value: 'orders' })
    await state('paused')
    await action('resume').click()
    await action('resume').waitFor({ state: 'detached' })
    await state('paused')
    await body.getByText(zh ? '未验收草稿' : 'Unapproved draft').waitFor()
    assert.equal(attempts, 9)
    await shell.getByText(zh ? '剩余 1 回合，完成并复核至少还需 2 回合' : 'Turns left: 1. Finishing and reviewing the work requires at least 2').waitFor()
    assert.equal(await action('resume').count(), 0)
    assert.equal(await action('download').count(), 0)
    await checkNarrow(body, 'unapproved')
    await body.locator('li').last().getByRole('button').click()
    const delivery = shell.locator('.cete_inspect_task .cete_work_text').first()
    await delivery.locator('summary').click()
    await delivery.getByText(uncitedReport + ' #9', { exact: false }).waitFor()
    await shot('draft')
    assert.deepEqual(errors, [])
    console.log(language, colorScheme, 'studio export, pause, resume and cancellation OK')
  } catch (error) {
    if (process.env.CETE_VISUAL_DIR) await page.screenshot({ path: join(process.env.CETE_VISUAL_DIR, 'studio-failed.png') }).catch(() => {})
    throw error
  } finally {
    model.closeAllConnections()
    model.close()
    await close()
  }
}
