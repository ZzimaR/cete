// Exercise the same folder picker in a room and a direct chat without a live model.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { realpathSync } from 'node:fs'
import { join } from 'node:path'
import { addCouncil, openApp } from './app.mjs'
import { openSection } from './navigation.mjs'

for (const zh of [true, false]) {
  const { app, page, connect, close } = await openApp({
    language: zh ? 'zh-CN' : 'en-US', width: 1280, height: 860, colorScheme: zh ? 'light' : 'dark', reducedMotion: 'reduce',
  })
  const root = await mkdtemp(join(realpathSync.native(tmpdir()), 'cete-folders-'))
  const first = join(root, 'Cete Desktop')
  const second = join(root, 'Research Notes')
  const shell = page.locator('.cete_shell')
  const picker = shell.locator('.cete_session_folders')
  const folder = shell.locator('.cete_folder_switch')
  const editor = shell.locator('.cete_composer_input')
  const current = picker.locator('[aria-pressed=true]')
  const errors = []
  const sends = []
  const newSession = () => shell.locator('.cete_workspace_nav').getByRole('button', { name: zh ? '新会话' : 'New session', exact: true }).click()
  const select = async dir => {
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: !path, filePaths: path ? [path] : [] })
    }, dir)
    await picker.locator('header button').click()
    if (dir) await current.filter({ hasText: dir }).waitFor()
  }
  const shot = async name => {
    if (!process.env.CETE_SHOTS) return
    await page.mouse.move(10, 10)
    await shell.screenshot({ path: join(process.env.CETE_SHOTS, name + (zh ? '-zh' : '-en') + '.png'), animations: 'disabled' })
  }
  try {
    await mkdir(first)
    await mkdir(second)
    await writeFile(join(first, 'desktop.md'), 'one')
    await writeFile(join(second, 'notes.md'), 'two')
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/api/cete/outbox?*', route => {
      if (route.request().method() !== 'POST') return route.continue()
      sends.push(new URL(route.request().url()).searchParams.get('sessionId'))
      return route.fulfill({ json: { revision: 1, queued: [] } })
    })
    await connect()
    await addCouncil(page)
    const item = name => shell.locator('.cete_item_name').getByText(name, { exact: true })
    await item(zh ? '鲸群议会' : 'Orca').click()
    await editor.waitFor()
    // The room starts on its unused original conversation. Use the explicit new session command in the direct chat.
    if (!zh) await newSession()
    await picker.waitFor()
    await select('')
    await current.filter({ hasText: zh ? '从零开始' : 'Start from scratch' }).waitFor()
    const text = zh ? '帮我整理本周的用户反馈' : 'Review the latest design changes'
    await editor.fill(text)
    await select(first)
    assert.equal(await editor.inputValue(), text)
    await select(second)
    assert.equal(await editor.inputValue(), text)
    assert.equal(await folder.getAttribute('title'), second)
    assert.equal(await page.evaluate(path => Object.keys(localStorage).some(key =>
      key.startsWith('cete.drafts.') && localStorage[key].includes(path)), 'Research Notes'), false)
    await page.reload()
    await current.filter({ hasText: second }).waitFor()
    assert.equal(await editor.inputValue(), text)
    await picker.getByTitle(first, { exact: true }).click()
    await current.filter({ hasText: first }).waitFor()
    await shell.locator('.cete_session_folder').getByText('Cete Desktop').waitFor()
    await shot('new-session')
    if (zh) {
      const settings = shell.getByRole('button', { name: '群聊面板', exact: true })
      await settings.click()
      const modal = page.locator('#cete-editor')
      const shared = modal.locator('.cete_room_directory')
      await modal.locator('.cete_room_path').filter({ hasText: 'Cete Desktop' }).click()
      await shared.filter({ hasText: first }).waitFor()
      assert.equal(await shell.locator('.cete_file_preview').count(), 0)
      await modal.locator('.cete_menu_row').filter({ hasText: second }).click()
      await shared.filter({ hasText: second }).waitFor()
      assert.equal(await folder.getAttribute('title'), second)
      await modal.locator('.cete_menu_row').filter({ hasText: first }).click()
      await shared.filter({ hasText: first }).waitFor()
      await page.getByRole('button', { name: '保存', exact: true }).click()
      await modal.waitFor({ state: 'hidden' })
      const room = await page.evaluate(async () => (await (await fetch('/api/cete/bots')).json()).bots.find(bot => bot.id === 'room-council'))
      assert.ok(!room.cwd, 'The selected session folder must not become a grant for every session')
      assert.equal(await editor.inputValue(), text)
    }
    for (const width of [1280, 880, 360, 320]) {
      await page.setViewportSize({ width, height: width > 880 ? 860 : 740 })
      const layout = await picker.evaluate(node => {
        const box = node.getBoundingClientRect()
        const title = node.querySelector('header strong').getBoundingClientRect()
        const action = node.querySelector('header button').getBoundingClientRect()
        return { width: box.width, gap: action.left - title.right, inset: box.right - action.right,
          offset: Math.abs((title.top + title.bottom - action.top - action.bottom) / 2),
          overflow: node.scrollWidth - node.clientWidth }
      })
      console.log(zh ? 'zh' : 'en', width, layout)
      if (process.env.CETE_SHOTS) await picker.screenshot({
        path: join(process.env.CETE_SHOTS, 'folder-card-' + (zh ? 'zh' : 'en') + '-' + width + '.png'), animations: 'disabled',
      })
      assert.ok(layout.gap >= 10 && layout.inset >= 4 && layout.inset <= 18 && layout.offset <= 2 && layout.overflow <= 0,
        'The action stays at the right of the card with space after the heading')
    }
    await page.setViewportSize({ width: 1280, height: 860 })
    await folder.click()
    const menu = page.locator('.cete_model_menu:popover-open')
    await menu.locator('.cete_project_choice').filter({ hasText: 'Research Notes' }).waitFor()
    await shot('working-folder')
    await menu.locator('.cete_project_choice button[aria-pressed]').filter({ hasText: 'Research Notes' }).click()
    await current.filter({ hasText: second }).waitFor()
    assert.equal(await editor.inputValue(), text)
    assert.deepEqual(sends, [])
    if (zh) {
      await shell.locator('.cete_activity_toggle').click()
      await openSection(page, '文件')
      await page.getByRole('button', { name: '在此文件夹启动会话' }).click()
      await page.locator('.cete_file_preview').getByText('notes.md', { exact: true }).waitFor()
      assert.equal(await page.locator('.cete_file_preview').getByText('desktop.md').count(), 0)
      await page.keyboard.press('Escape')
    }
    await editor.press('Enter')
    await picker.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => !document.querySelector('.cete_session_modes'))
    assert.equal(sends.length, 1)
    const target = zh ? 'room-council' : 'bot-researcher'
    const rows = await page.evaluate(async id => (await (await fetch('/api/cete/sessions?botId=' + id)).json()).sessions, target)
    assert.deepEqual(rows.filter(row => !row.legacy).map(row => [row.id, row.project.cwd]), [[sends[0], second]])
    await newSession()
    await current.filter({ hasText: second }).waitFor()
    await picker.getByText(zh ? '从零开始' : 'Start from scratch').click()
    await current.filter({ hasText: zh ? '从零开始' : 'Start from scratch' }).waitFor()
    await shell.locator('.cete_list_trigger').click()
    await page.locator('.cete_list_menu:popover-open').getByLabel(zh ? '工作文件夹' : 'Working folder').selectOption('1')
    await page.keyboard.press('Escape')
    await shell.locator('.cete_project_toggle').getByText('Research Notes').waitFor()
    await shot('grouped')
    await item('Moby').click()
    await newSession()
    await picker.waitFor()
    assert.equal(await picker.getByText('Research Notes').count(), 0)
    assert.deepEqual(errors, [])
  } catch (error) {
    await shot('folders-error')
    throw error
  } finally {
    await close()
    await rm(root, { recursive: true, force: true })
  }
}
