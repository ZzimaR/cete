// The side panel: its list, tabs, a real terminal and real pages.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { addCouncil, openApp } from './app.mjs'

const shots = process.env.CETE_SHOTS
const [language = 'zh-CN', colorScheme = 'light'] = (process.env.CETE_SHOT_LOOK ?? '').split(' ').filter(Boolean)
const folder = mkdtempSync(join(tmpdir(), 'cete-ui-panel-'))
mkdirSync(join(folder, 'src'))
writeFileSync(join(folder, 'README.md'), '# Orders\n\nA small service.\n')
writeFileSync(join(folder, 'src', 'index.ts'), 'export const answer = 42\n')

const agents = []
const server = createServer((request, response) => {
  if (request.url !== '/favicon.ico') agents.push(request.headers['user-agent'])
  if (request.url === '/away') return response.writeHead(302, { location: 'file:///C:/' }).end()
  response.setHeader('content-type', 'text/html; charset=utf-8')
  response.end(`<title>Orders ${request.url}</title><style>body{font:16px system-ui;padding:32px}</style>
    <h1>Orders</h1><p><input id="note" placeholder="note"></p><a id="next" href="/next">Next</a> <a id="window" href="/window" target="_blank">New window</a>`)
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const origin = 'http://127.0.0.1:' + server.address().port

const { app, page, close } = await openApp({ language, colorScheme })
try {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await addCouncil(page)
  const bot = await page.evaluate(async cwd => {
    const { bots } = await (await fetch('/api/cete/bots')).json()
    const moby = bots.find(item => item.name === 'Moby')
    const saved = await fetch('/api/cete/bots-save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...moby, cwd }) })
    return { ok: saved.ok, text: await saved.text(), id: moby.id }
  }, folder)
  assert.ok(bot.ok, bot.text)
  await page.reload()
  await page.locator('.cete_item').filter({ hasText: 'Moby' }).first().click()
  const shot = async name => { if (shots) await page.waitForTimeout(300); if (shots) await page.screenshot({ path: join(shots, name + '.png') }) }

  const toggle = page.locator('.cete_activity_toggle')
  const panel = page.locator('.cete_file_preview')
  const checkTitleBar = async () => {
    if (process.platform === 'darwin') return
    const gap = await panel.locator('.cete_preview_bar > .cete_icon_btn').last()
      .evaluate(button => innerWidth - button.getBoundingClientRect().right)
    assert.ok(gap >= 138, 'Panel controls overlap the native window buttons, gap: ' + gap)
  }
  const row = id => panel.locator(`.cete_panel_list [data-section=${id}]`)
  const tabs = panel.getByRole('tab')
  const selected = panel.locator('[role=tab][aria-selected=true]')
  const more = panel.locator('.cete_preview_bar button[aria-haspopup]')
  const add = async icon => { await more.click(); await page.getByRole('menuitem').nth(icon).click() }

  // Without anything open, the panel lists what it can show.
  await toggle.click()
  await row('terminal').waitFor()
  assert.equal(await tabs.count(), 0)
  await checkTitleBar()
  await shot('list')
  const expand = panel.locator('.cete_file_expand')
  await expand.click()
  await checkTitleBar()
  await expand.click()

  // A shell in the folder of the agent.
  await row('terminal').click()
  const screen = panel.locator('.cete_preview_pane:not([hidden]) .xterm-rows')
  const printed = () => page.evaluate(() => document.querySelector('.cete_preview_pane:not([hidden]) .xterm-rows')?.textContent ?? '')
  const says = async (text, wanted = true) => {
    for (const end = Date.now() + 10_000; (await printed()).includes(text) !== wanted;) {
      if (Date.now() > end) assert.fail(`The terminal ${wanted ? 'never shows' : 'still shows'} ${text}:\n${await printed()}`)
      await page.waitForTimeout(50)
    }
  }
  await screen.waitFor()
  await page.keyboard.type('pwd')
  await page.keyboard.press('Enter')
  await says(folder.split(/[\\/]/).at(-1))
  await page.keyboard.type('echo $((40+2))')
  await page.keyboard.press('Enter')
  await says('42')
  await page.keyboard.type('ls')
  await page.keyboard.press('Enter')
  await says('README.md')
  await shot('terminal')
  // Escape belongs to the program in the terminal.
  await page.keyboard.press('Escape')
  assert.equal(await tabs.count(), 1)
  // Bash and zsh take Escape and the next letter as one key, so start on a fresh line.
  await page.keyboard.press('Control+c')

  // A page keeps its state while another tab is in front.
  await add(3)
  const address = panel.locator('.cete_page_bar input')
  await address.fill(origin.replace('http://', ''))
  await address.press('Enter')
  const inPage = code => page.locator('.cete_preview_pane:not([hidden]) webview').evaluate((view, code) => view.executeJavaScript(code), code)
  const titled = name => page.waitForFunction(name => document.querySelector('.cete_file_preview [role=tab][aria-selected=true]')?.textContent === name, name)
  await titled('Orders /')
  await inPage(`document.querySelector('#note').value = 'kept'`)
  assert.equal(await inPage(`typeof window.ceteDesktop + typeof require`), 'undefinedundefined')
  assert.ok(agents.every(agent => !/electron|cete/i.test(agent)), agents[0])
  await shot('browser')
  await tabs.first().click()
  await says('README.md')
  await tabs.nth(1).click()
  assert.equal(await inPage(`document.querySelector('#note').value`), 'kept')
  await inPage(`document.querySelector('#window').click()`)
  await titled('Orders /window')
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1)
  await panel.locator('.cete_page_bar button').first().click()
  await titled('Orders /')
  // Files and other programs stay out of reach, whether a page or the address bar asks.
  await inPage(`location.href = '/away'`).catch(() => {})
  await address.fill('file:///C:/Windows')
  await address.press('Enter')
  await panel.locator('.cete_preview_pane:not([hidden]) .cete_notice').waitFor()
  assert.ok((await page.locator('webview').evaluate(view => view.getURL())).startsWith(origin))

  // The main process checks both on its own, whatever the window asks for.
  assert.deepEqual(await page.evaluate(() => window.ceteDesktop.terminal.open({ id: 'other', target: 'nobody', cols: 80, rows: 24 })), { failed: true })
  await page.evaluate(origin => {
    for (const [partition, src] of [['persist:other', origin], ['persist:cete-pages', 'file:///C:/']]) {
      const view = document.body.appendChild(document.createElement('webview'))
      view.className = 'extra'
      view.setAttribute('partition', partition)
      view.setAttribute('src', src)
    }
  }, origin)
  await page.waitForTimeout(500)
  assert.equal(await app.evaluate(({ webContents }) => webContents.getAllWebContents().filter(item => item.getType() === 'webview' && item.getURL()).length), 1)
  await page.evaluate(() => document.querySelectorAll('webview.extra').forEach(view => view.remove()))

  // Files open as tabs of their own, and closing one goes back to the tab before it.
  await add(0)
  await shot('files')
  await panel.locator('.cete_inspector_content:not([hidden])').getByRole('button', { name: /README\.md/ }).first().click()
  assert.match(await selected.textContent(), /README\.md/)
  assert.equal((await selected.getAttribute('title')).replaceAll('\\', '/'), join(folder, 'README.md').replaceAll('\\', '/'))
  await shot('tabs')
  await page.keyboard.press('Escape')
  assert.equal(await selected.getAttribute('data-section'), 'files')

  // Closing the panel ends nothing. The terminal still has its text, and typing at once loses nothing.
  await panel.locator('.cete_preview_bar > .cete_icon_btn').last().click()
  assert.equal(await panel.count(), 0)
  await toggle.click()
  await tabs.first().click()
  await page.keyboard.type('exit 3')
  await says('README.md')
  await page.keyboard.press('Enter')
  await says('Enter')
  await page.keyboard.press('Enter')
  await says('Enter', false)
  await page.keyboard.type('pwd')
  await page.keyboard.press('Enter')
  await says(folder.split(/[\\/]/).at(-1))

  // In a narrow window the panel takes the whole place of the conversation.
  for (const [width, height] of [[900, 700], [640, 800], [420, 700]]) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(350)
    const box = await page.evaluate(() => {
      const [panel, host] = ['.cete_file_preview', '.cete_inspect'].map(name => document.querySelector(name).getBoundingClientRect())
      return { sameTop: panel.top === host.top, sameHeight: panel.height === host.height, full: panel.width === host.width,
        hidden: getComputedStyle(document.querySelector('.cete_main')).visibility === 'hidden', space: host.width }
    })
    assert.ok(box.sameTop && box.sameHeight, JSON.stringify(box))
    if (box.space <= 790) assert.ok(box.full && box.hidden, JSON.stringify(box))
    await checkTitleBar()
    await shot('narrow-' + width)
  }
  while (await tabs.count()) { await selected.focus(); await page.keyboard.press('Delete') }
  assert.deepEqual(errors, [])
  console.log('SIDE_PANEL_OK')
} finally {
  await close()
  server.close()
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}
