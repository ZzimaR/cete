import { executablePath } from './packed.mjs'
// A scripted local model drives the packaged app: live status, scrolling and side questions.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { launch } from './launch.mjs'
import { openApp } from './ui/app.mjs'
import { openSection } from './ui/navigation.mjs'
import { createDeliveryHost } from '../../../test/fixtures/delivery-runtime.mjs'
import * as native from '../lib/test-runtime.mjs'

const assertReplyOrder = async turn => {
  assert.equal(await turn.evaluate(el => {
    const blocks = Array.from(el.children)
    const progress = blocks.findIndex(block => block.classList.contains('cete_turn_body') && block.textContent.includes('I will write the report.'))
    const final = blocks.findIndex(block => block.classList.contains('cete_turn_body') && block.textContent.includes('Paragraph 29'))
    return progress >= 0 && final > progress && blocks.slice(progress + 1, final).some(block => block.classList.contains('cete_process'))
  }), true, 'The completed reply retains the progress, work, and final text in order')
}

const temp = mkdtempSync(join(tmpdir(), 'cete-conversation-'))
const profile = join(temp, 'profile'), work = join(temp, 'shop')
mkdirSync(join(work, 'docs'), { recursive: true })
for (const name of ['a.md', 'a-much-longer-name.md']) writeFileSync(join(work, name), 'text')
const broken = 'module.exports = (a, b) => a - b\n'
const fixed = 'module.exports = (a, b) => a + b\n'
writeFileSync(join(work, 'sum.cjs'), broken)
const { store, runtime } = createDeliveryHost(native, join(profile, 'data'), async () => '')
const bot = store.saveBot({ name: 'Moby', mode: 'agent', cwd: work, workspaceWriteCwds: [work] })
const worker = store.saveBot({ name: 'Worker', mode: 'agent', cwd: work, workspaceWriteCwds: [work] })
store.saveBot({ name: 'Delivery', kind: 'room', memberIds: [bot.id, worker.id] })
execFileSync('git', ['init', '-q'], { cwd: work })
execFileSync('git', ['add', '--', 'sum.cjs'], { cwd: work })
execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false',
  '-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'Initial sum'], { cwd: work })
await runtime.dispose()

let outcomes = []
let directTools
const server = createServer(async (req, res) => {
  if (req.url === '/first' || req.url === '/second') {
    const label = req.url.slice(1)
    return res.writeHead(200, { 'Content-Type': 'text/html' }).end(`<title>${label}</title><h1>${label}</h1>`)
  }
  let raw = ''
  for await (const part of req) raw += part
  if (req.url !== '/v1/chat/completions') return res.writeHead(404).end()
  const { messages, tools = [] } = JSON.parse(raw)
  const send = (delta, finish_reason = null) => res.write('data: ' + JSON.stringify({ choices: [{ delta, finish_reason }] }) + '\n\n')
  const end = reason => { send({}, reason); res.end('data: [DONE]\n\n') }
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  const asked = JSON.stringify(messages.findLast(m => m.role === 'user')?.content ?? '')
  if (/@Moby Check this directly/.test(asked)) {
    directTools = tools.map(tool => tool.function.name)
    send({ content: 'Handled by Moby' })
    return end('stop')
  }
  if (/Inspect only/.test(asked) && !/Fix the sum/.test(asked)) {
    const names = tools.map(tool => tool.function.name)
    assert.ok(names.includes('read') && names.includes('edit'))
    assert.ok(!names.includes('pwsh') && !names.includes('bash') && !names.includes('command_output'))
    if (messages.at(-1).role !== 'tool') {
      send({ tool_calls: [{ id: 'blocked', index: 0, type: 'function', function: {
        name: process.platform === 'win32' ? 'pwsh' : 'bash', arguments: JSON.stringify({ command: 'node --version' }),
      } }] })
      return end('tool_calls')
    }
    assert.match(messages.at(-1).content, /^\[Tool failed\]/)
    send({ content: 'File tools only' })
    return end('stop')
  }
  if (/Side/.test(asked)) {
    send({ content: '**Yes.** See `a.md`.' })
    return end('stop')
  }
  if (/Stop me/.test(asked) && !/Run the check/.test(asked)) {
    send({ content: 'Working' })
    await wait(15000)
    return end('stop')
  }
  if (/Fix the sum/.test(asked) && !/Run the check/.test(asked)) {
    const terminal = process.platform === 'win32' ? 'pwsh' : 'bash'
    const step = [
      [terminal, { command: 'git status --short; git diff' }],
      ['write', { file_path: 'sum.test.cjs', content: "require('node:test')('sum', () => require('node:assert/strict').equal(require('./sum.cjs')(7, 2), 9))\n" }],
      [terminal, { command: 'node --test' }],
      ['read', { file_path: 'sum.cjs' }],
      ['write', { file_path: 'sum.cjs', content: fixed }],
      [terminal, { command: 'node --test sum.test.cjs' }],
      [terminal, { command: 'node --test' }],
      [terminal, { command: "rg -n 'module.exports' sum.cjs" }],
      [terminal, { command: "git grep -n -E 'exports|unused' HEAD -- sum.cjs" }],
    ][messages.slice(messages.findLastIndex(m => m.role === 'user')).filter(m => m.role === 'tool').length]
    if (step) {
      send({ tool_calls: [{ id: 'fix-' + messages.length, index: 0, type: 'function', function: { name: step[0], arguments: JSON.stringify(step[1]) } }] })
      return end('tool_calls')
    }
    outcomes = messages.filter(m => m.role === 'tool').slice(-9).map(m => m.content)
    send({ content: 'The sum is fixed' })
    return end('stop')
  }
  if (/Run the check/.test(asked)) {
    send({ tool_calls: [{ id: 'run-' + messages.length, index: 0, type: 'function', function: { name: process.platform === 'win32' ? 'pwsh' : 'bash', arguments: JSON.stringify({ command: 'node -e "process.exit(0)"' }) } }] })
    return end('tool_calls')
  }
  if (!/Update the report/.test(asked) || !tools.some(tool => tool.function.name === 'write')) {
    send({ content: 'Report' })
    return end('stop')
  }
  if (messages.at(-1).role !== 'tool') {
    send({ reasoning_content: 'Read the report first. Then write' })
    await wait(1500)
    send({ content: 'I will write the report.' })
    // The arguments of a long call arrive without any words for the reader.
    await wait(4000)
    send({ tool_calls: [{ id: 'write-1', index: 0, type: 'function',
      function: { name: 'write', arguments: JSON.stringify({ file_path: 'report.md', content: 'one\ntwo\n' }) } }] })
    return end('tool_calls')
  }
  send({ reasoning_content: 'The report is on disk.' })
  await wait(850)
  send({ content: '\n\n' + Array.from({ length: 30 }, (_, i) => 'Paragraph ' + i).join('\n\n') })
  end('stop')
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
let app
try {
  app = await launch({ executablePath, args: ['--lang=zh-CN'],
    env: { ...process.env, DEEPSEEK_API_KEY: '', CETE_DESKTOP_PROFILE: profile } })
  await app.evaluate(({ Notification, dialog, shell }) => {
    dialog.showMessageBox = async () => { globalThis.system = true; return { response: 0 } }
    shell.openExternal = async url => { globalThis.opened = url }
    globalThis.shown = 0
    Notification.prototype.show = () => { globalThis.shown++ }
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(9000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const shot = async name => {
    if (process.env.CETE_SHOTS) await page.screenshot({ path: join(process.env.CETE_SHOTS, name + '.png'), scale: 'device' })
  }
  try {
    await page.locator('.cete_shell').waitFor()
    await page.evaluate(origin => window.ceteDesktop.saveSettings({ upsertCustomProvider: { name: 'Fixture', baseUrl: origin + '/v1',
      model: 'test', protocol: 'openai', apiKey: 'fixture-only-key' }, activateCustomProvider: true }),
    'http://127.0.0.1:' + server.address().port)
    const moby = page.locator('.cete_item').filter({ has: page.getByText('Moby', { exact: true }) })
    await moby.click()
    const status = page.locator('.cete_process[data-live] .cete_process_line')
    const moving = () => status.evaluate(line => line.getAnimations({ subtree: true })
      .filter(animation => animation.effect.getTiming().iterations === Infinity).length)

    await page.evaluate(() => {
      window.chimes = 0
      window.AudioContext = class extends AudioContext { constructor() { super(); window.chimes++ } }
    })
    const chimes = () => page.evaluate(() => window.chimes)
    await page.locator('.cete_composer_input').fill('Update the report')
    await page.locator('.cete_composer_input').press('Enter')
    await status.getByText('正在思考').waitFor()
    await page.locator('.cete_session_action').filter({ hasText: '正在思考' }).waitFor()
    await status.getByText('Read the report first.').waitFor()
    assert.ok(await moving() >= 3)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    assert.equal(await moving(), 0)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await shot('thinking')
    await status.getByText('正在准备下一步').waitFor()
    assert.ok(await moving() >= 3)
    await shot('preparing')
    console.log('The live status keeps moving between calls')

    await status.getByText('The report is on disk.', { exact: true }).waitFor()
    assert.equal(await page.locator('.cete_turn[data-live=true]').evaluate(turn => {
      const progress = Array.from(turn.querySelectorAll('.cete_turn_body')).find(body => body.textContent.includes('I will write the report.'))
      const working = turn.querySelector('.cete_process[data-live]')
      return !!(progress && working && (progress.compareDocumentPosition(working) & Node.DOCUMENT_POSITION_FOLLOWING))
    }), true, 'The next thinking state follows the words already sent')
    await shot('interleaved-progress')

    const card = page.locator('.cete_changes')
    await card.waitFor()
    await page.locator('.cete_session_action').first().waitFor({ state: 'detached' })
    await page.waitForTimeout(1200)
    assert.equal(await chimes(), 1, 'A finished reply plays one sound')
    const bottomOf = locator => locator.evaluate(el => el.getBoundingClientRect().bottom)
    const composerTop = () => page.locator('.cete_composer').evaluate(el => el.getBoundingClientRect().top)
    assert.ok(await bottomOf(card) <= await composerTop(), 'The changed files hide behind the composer')
    const edges = locator => locator.evaluate(el => { const { left, right } = el.getBoundingClientRect(); return [Math.round(left), Math.round(right)] })
    const [cardLeft, cardRight] = await edges(card)
    const portrait = await edges(page.locator('.cete_turn_head > :is(.cete_profile_trigger, .cete_av)').last())
    const [inputLeft, inputRight] = await edges(page.locator('.cete_composer textarea'))
    assert.equal(cardLeft, inputLeft, 'The reading column and input text start together')
    assert.ok(Math.abs(cardRight - inputRight) <= 1, 'The reading column and input text end together')
    assert.ok(cardLeft - portrait[1] >= 8, 'The portrait has its own gutter')
    const composer = page.locator('.cete_composer')
    const composerWidth = async () => Math.round((await composer.boundingBox()).width)
    assert.equal(await composerWidth(), 736, 'The composer reaches its width cap on desktop')
    assert.equal((await edges(page.locator('.cete_turn_name').last()))[0], cardLeft)
    assert.equal((await edges(page.locator('.cete_turn_body > .cete_md').last()))[0], (await edges(card))[0])
    await assertReplyOrder(page.locator('.cete_turn[data-role=bot]').last())
    await shot('changes')
    // Content that grows after the reply stays in view, but a step the reader opens does not move away.
    const grow = height => page.locator('.cete_changes').evaluate((el, value) => { el.style.minHeight = value }, height)
    await grow('420px')
    await page.waitForTimeout(300)
    assert.ok(await bottomOf(card) <= await composerTop())
    const scroller = card.locator('xpath=ancestor::*[contains(@class,"cete_scroll")][1]')
    const top = () => scroller.evaluate(el => el.scrollTop)
    const before = await top()
    await card.locator('.cete_change_entry').first().evaluate(el => el.addEventListener('click', event => event.stopPropagation(), { once: true }))
    await card.locator('.cete_change_entry').first().click()
    await grow('900px')
    await page.waitForTimeout(300)
    assert.equal(await top(), before)
    await grow('')
    console.log('New content is followed and opened steps stay in place')

    const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
    await page.setViewportSize({ width: 1920, height: viewport.height })
    assert.equal(await composerWidth(), 736, 'Extra space does not widen the composer')
    assert.equal((await edges(card))[0], (await edges(composer.locator('textarea')))[0], 'The reply stays aligned on an extra-wide display')
    await shot('wide-composer')
    await page.setViewportSize({ width: 820, height: viewport.height })
    assert.ok(await composerWidth() < 736, 'The composer shrinks with the conversation')
    const latestReply = page.locator('.cete_turn[data-role=bot]').last()
    await latestReply.scrollIntoViewIfNeeded()
    await latestReply.locator('.cete_turn_head').scrollIntoViewIfNeeded()
    assert.equal(await latestReply.locator('.cete_turn_head > :is(.cete_profile_trigger, .cete_av)').evaluate(el => getComputedStyle(el).position),
      'static', 'On a narrow conversation the portrait shares the name line')
    await shot('compact-reply')
    await page.setViewportSize(viewport)

    const panel = page.locator('.cete_file_preview')
    const toggle = page.locator('.cete_header_actions').getByRole('button', { name: /侧栏/ }).last()
    if (!await panel.isVisible()) await toggle.click()
    await openSection(page, '文件')
    const rows = panel.locator('.cete_proj_file_item')
    await rows.nth(2).waitFor()
    const lefts = await rows.evaluateAll(items => items.map(item => Math.round(item.firstElementChild.getBoundingClientRect().left)))
    assert.equal(new Set(lefts).size, 1, 'File names start at different places: ' + lefts)
    await shot('files')

    const open = () => openSection(page, '追问')
    const ask = async text => {
      await panel.locator('.cete_side_question textarea').fill(text)
      await panel.getByRole('button', { name: '发送' }).click()
    }
    const sessions = () => page.evaluate(async id => (await (await fetch('/api/cete/sessions?botId=' + id)).json()).sessions.length, bot.id)
    await open()
    await ask('Side question one')
    await panel.locator('.cete_side_question strong').filter({ hasText: 'Yes.' }).waitFor()
    const count = await sessions()
    await toggle.click()
    await panel.waitFor({ state: 'hidden' })
    await toggle.click()
    await open()
    assert.equal(await panel.locator('.cete_side_question article').count(), 1)
    await ask('Side question two')
    await panel.locator('.cete_side_question article').nth(1).locator('strong').filter({ hasText: 'Yes.' }).waitFor()
    assert.equal(await sessions(), count, 'A second question opened another branch')
    await shot('question')
    await toggle.click()
    console.log('Side questions keep their format, text and branch')

    const sort = page.locator('.cete_list_trigger')
    await sort.hover()
    await page.locator('.cete_tooltip').waitFor()
    await sort.click()
    const box = await sort.boundingBox()
    await page.mouse.move(box.x + box.width / 2 + 3, box.y + box.height / 2 + 3)
    await page.waitForTimeout(500)
    assert.equal(await page.locator('.cete_tooltip').count(), 0)
    await shot('list-menu')
    await page.keyboard.press('Escape')

    let heard
    const say = async text => {
      await page.locator('.cete_composer_input').fill(text)
      await page.locator('.cete_composer_input').press('Enter')
    }
    await page.evaluate(() => {
      window.asked = new Set()
      const note = () => document.querySelectorAll('[data-approval]').forEach(card => window.asked.add(card.dataset.approval))
      new MutationObserver(note).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-approval'] })
    })
    await say('Inspect only. Do not use the shell.')
    await page.locator('.cete_turn_body').getByText('File tools only', { exact: true }).waitFor()
    assert.equal(await page.evaluate(() => window.asked.size), 0)
    assert.doesNotMatch(await page.locator('.cete_telemetry').innerText(), /缓存|\bt\/s\b|tokens/)
    if (!await panel.isVisible()) await toggle.click()
    await openSection(page, '浏览器')
    const origin = 'http://127.0.0.1:' + server.address().port
    const browserAddress = panel.getByRole('textbox', { name: '网址', exact: true })
    const webview = panel.locator('.cete_preview_pane:not([hidden]) webview')
    const browse = async route => {
      await browserAddress.fill(origin + route)
      await browserAddress.press('Enter')
      await page.waitForFunction(url => document.querySelector('.cete_preview_pane:not([hidden]) webview')?.getURL() === url, origin + route)
    }
    await browse('/first')
    await browse('/second')
    const browserId = await webview.evaluate(view => view.getWebContentsId())
    const grip = panel.locator('.cete_preview_grip')
    await grip.press('ArrowLeft')
    const browserWidth = await grip.getAttribute('aria-valuenow')
    await panel.getByRole('button', { name: '放大面板', exact: true }).click()
    const currentSession = page.locator('.cete_session_row[aria-current=true]').first()
    const currentTitle = await currentSession.getAttribute('title')
    await page.locator('.cete_nav_inbox_btn').click()
    await panel.waitFor({ state: 'hidden' })
    await page.locator('.cete_session_row').filter({ hasText: currentTitle.split('\n')[0] }).first().click()
    await panel.waitFor()
    assert.equal(await panel.getAttribute('data-wide'), 'true')
    assert.equal(await grip.getAttribute('aria-valuenow'), browserWidth)
    assert.equal(await webview.evaluate(view => view.getWebContentsId()), browserId)
    assert.equal(await webview.evaluate(view => view.getURL()), origin + '/second')
    assert.equal(await webview.evaluate(view => view.canGoBack()), true)
    await webview.evaluate(view => view.goBack())
    await page.waitForFunction(url => document.querySelector('.cete_preview_pane:not([hidden]) webview')?.getURL() === url, origin + '/first')
    await shot('browser-restored')
    await panel.getByRole('button', { name: '关闭侧栏', exact: true }).click()
    await panel.waitFor({ state: 'hidden' })
    await page.locator('.cete_nav_inbox_btn').click()
    await page.locator('.cete_session_row').filter({ hasText: currentTitle.split('\n')[0] }).first().click()
    await page.locator('.cete_composer_input').waitFor()
    assert.equal(await panel.isVisible(), false)
    console.log('Inbox navigation preserves the browser and its history')
    await say('Fix the sum')
    const always = page.getByRole('button', { name: '本会话都允许 node --test …', exact: true })
    await always.waitFor()
    await page.locator('.cete_session_action[data-state=approval]').click()
    await always.waitFor()
    assert.ok(existsSync(join(work, 'sum.test.cjs')), 'The file was written without asking')
    await shot('approval')
    await always.click()
    await page.locator('.cete_turn_body').getByText('The sum is fixed', { exact: true }).waitFor({ timeout: 30000 })
    assert.equal(await page.evaluate(() => window.asked.size), 1, 'One session grant covers the failing test and both reruns')
    assert.match(outcomes[0], /\?\? a\.md/)
    assert.match(outcomes[2], /fail 1[\s\S]*exit code 1/)
    assert.ok(outcomes[3].includes(broken.trim()))
    assert.equal(readFileSync(join(work, 'sum.cjs'), 'utf8'), fixed)
    for (const outcome of outcomes.slice(5, 7)) assert.match(outcome, /pass 1[\s\S]*exit code 0/)
    assert.match(outcomes[7], /module\.exports = \(a, b\) => a \+ b/)
    assert.match(outcomes[8], /HEAD:sum\.cjs:1:module\.exports = \(a, b\) => a - b/)
    console.log('Only the tests request approval, and both shell searches run without a prompt')
    await page.locator('.cete_item').filter({ hasText: 'Delivery' }).first().click()
    await say('@Moby Check this directly')
    await page.locator('.cete_turn_body').getByText('Handled by Moby', { exact: true }).waitFor()
    assert.ok(directTools.includes('read'))
    assert.ok(!directTools.some(tool => ['cete_delegate_async', 'cete_handoff', 'cete_dm', 'subagent'].includes(tool)))
    await moby.click()
    console.log('An addressed member runs with workspace tools and without dispatch tools')
    await page.waitForTimeout(1200)
    heard = await chimes()
    await say('Stop me')
    await page.getByText('Working', { exact: true }).first().waitFor()
    await page.getByTitle('停止', { exact: true }).click()
    await page.getByTitle('停止', { exact: true }).waitFor({ state: 'hidden' })
    assert.equal(await chimes(), heard, 'Stopping a reply makes no sound')
    const shown = () => app.evaluate(() => globalThis.shown)
    const quiet = await shown()
    await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].isFocused = () => false })
    await say('Run the check')
    const deny = page.getByRole('button', { name: '拒绝', exact: true }).first()
    await deny.waitFor()
    assert.equal(await chimes(), heard + 1, 'A request for approval plays a sound')
    assert.equal(await shown(), quiet, 'System notifications start switched off')
    await page.evaluate(() => window.ceteDesktop.saveSettings({ notifications: true }))
    await deny.click()
    await deny.waitFor({ state: 'hidden' })
    await deny.waitFor()
    assert.equal(await shown(), quiet + 1)
    console.log('Sounds and system notifications follow their own switches')
    const question = page.getByRole('alertdialog')
    const reply = name => question.getByRole('button', { name, exact: true }).click()
    const link = 'https://example.com/a/long/address?with=' + 'several-parts-'.repeat(12)
    for (const [answer, opened] of [['取消', undefined], ['打开', link]]) {
      await page.evaluate(url => { window.open(url) }, link)
      await question.getByText(link).waitFor()
      await shot('open-link')
      await reply(answer)
      await question.waitFor({ state: 'hidden' })
      await page.waitForTimeout(150)
      assert.equal(await app.evaluate(() => globalThis.opened), opened)
    }
    const quit = () => app.evaluate(({ app }) => { setTimeout(() => app.quit()) })
    await quit()
    await question.getByText('仍有任务正在运行，退出会中断它们。').waitFor()
    await shot('quit')
    await reply('继续运行')
    await question.waitFor({ state: 'hidden' })
    await deny.waitFor()
    assert.equal(await app.evaluate(() => globalThis.system), undefined, 'The system is never asked')
    assert.deepEqual(errors, [])
    await quit()
    const closed = app.waitForEvent('close', { timeout: 15000 })
    await reply('退出 Cete')
    await closed
    app = undefined
    console.log('Links and quitting are asked about in the window')
  } catch (err) {
    await shot('conversation-issue')
    if (errors.length) console.error('Renderer errors:', errors)
    throw err
  }

  const restored = await openApp({ profile, language: 'en-US', colorScheme: 'dark' })
  try {
    await restored.page.locator('.cete_item').filter({ has: restored.page.getByText('Moby', { exact: true }) }).click()
    const report = restored.page.locator('.cete_turn[data-role=bot]').filter({ hasText: 'Paragraph 29' })
    await assertReplyOrder(report)
    await report.getByText('I will write the report.', { exact: true }).scrollIntoViewIfNeeded()
    assert.equal(await restored.page.evaluate(() => document.documentElement.lang), 'en')
    if (process.env.CETE_SHOTS) await restored.page.screenshot({ path: join(process.env.CETE_SHOTS, 'restored-dark-english.png') })
    console.log('The reply keeps its stages after restarting in dark English')
  } finally {
    await restored.close()
  }
} finally {
  // A failed step can leave a reply running. Leave without asking anyone.
  await app?.evaluate(({ app }) => { setTimeout(() => app.exit(1)) }).catch(() => {})
  await app?.close()
  server.closeAllConnections()
  server.close()
  rmSync(temp, { recursive: true, force: true, maxRetries: 5 })
}
