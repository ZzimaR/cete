// Settings and recovery follow the selected language, including when its value matches the system.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CeteStore } from '../../../../packages/core/src/store.ts'
import { launch } from '../launch.mjs'
import { addCouncil, openApp } from './app.mjs'
import { openSettings } from './navigation.mjs'

const profile = await mkdtemp(join(tmpdir(), 'cete-ui-locale-'))
const screenshots = process.env.CETE_VISUAL_DIR || process.env.CETE_SHOTS
const shot = async (page, name) => {
  if (!screenshots) return
  await mkdir(screenshots, { recursive: true })
  await page.screenshot({ path: join(screenshots, 'locale-' + name + '.png'), animations: 'disabled' })
}
let running
let recovery
try {
  running = await openApp({ profile, language: 'zh-CN', reducedMotion: 'reduce' })
  const { page, connect, command: [executablePath, first] } = running
  const { dataDir } = await connect()
  await addCouncil(page)
  const store = new CeteStore(dataDir, { seedDefaults: false })
  const room = store.requireBot('room-council')
  const session = store.createSession(room.id, { title: '中文与 English' })
  store.appendMessage({ targetId: room.id, sessionId: session.id }, { role: 'user', text: '请保留中文 / Keep this English.', status: 'done' })
  await page.evaluate(([id, sessionId]) => {
    localStorage.setItem('cete.lastTarget', id)
    localStorage.setItem('cete.work.last.v1', JSON.stringify([[id, sessionId]]))
  }, [room.id, session.id])
  await page.reload()

  const nav = page.locator('.cete_workspace_nav')
  const language = () => page.getByRole('radiogroup', { name: /^(界面语言|Language)$/ })
  const checkLanguage = tag => page.waitForFunction(tag => document.documentElement.lang === tag, tag)
  const setting = name => page.getByRole('tab', { name, exact: true })
  const savedLanguage = async () => {
    // The settings IPC runs after the renderer applied its appearance change.
    await page.evaluate(() => window.ceteDesktop.getSettings())
    return JSON.parse(await readFile(join(profile, 'window.json'), 'utf8')).languageOverride
  }

  const general = async zh => {
    if (!await setting(zh ? '通用' : 'General').isVisible()) await openSettings(page)
    await setting(zh ? '通用' : 'General').click()
  }
  await checkLanguage('zh')
  await general(true)
  await language().getByRole('radio', { name: '简体中文' }).click()
  assert.equal(await savedLanguage(), 'zh', 'a choice that matches the system is still explicit')

  for (const [tag, option, generalLabel, memoryLabel, roomLabel] of [
    ['zh', '简体中文', '通用', '记忆', '鲸群议会'],
    ['en', 'English', 'General', 'Memory', 'Whale Council'],
  ]) {
    await language().getByRole('radio', { name: option }).click()
    await checkLanguage(tag)
    assert.equal(await setting(generalLabel).getAttribute('aria-selected'), 'true')
    for (const [mode, width] of [['light', 1360], ['dark', 420]]) {
      await page.emulateMedia({ colorScheme: mode, reducedMotion: 'reduce' })
      await page.setViewportSize({ width, height: 850 })
      await page.waitForFunction(mode => document.documentElement.dataset.ceteTheme === mode, mode)
      const region = language()
      assert.ok(await region.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'language options fit')
      const search = page.locator('.cete_set_search input')
      assert.ok(await search.evaluate(input => {
        const { font, paddingLeft, paddingRight } = getComputedStyle(input)
        const text = document.createElement('canvas').getContext('2d')
        text.font = font
        const available = input.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight)
        return text.measureText(input.placeholder).width <= available
      }), 'settings search placeholder fits')
      await shot(page, tag + '-settings-' + mode + '-' + width)
    }
    await page.setViewportSize({ width: 1360, height: 850 })
    await page.locator('.cete_set_back').click()
    await nav.locator('[data-page=memory]').click()
    await page.getByRole('heading', { name: memoryLabel, exact: true }).waitFor()
    await shot(page, tag + '-memory')
    const roomEntry = page.locator('.cete_item').filter({ has: page.getByText(roomLabel, { exact: true }) })
    await roomEntry.click()
    await page.getByText('请保留中文 / Keep this English.', { exact: true }).waitFor()
    await shot(page, tag + '-group-chat')
    await general(tag === 'zh')
  }

  await language().getByRole('radio', { name: 'Match system' }).click()
  await checkLanguage('zh')
  assert.equal(await savedLanguage(), null)
  await language().getByRole('radio', { name: 'English' }).click()
  await checkLanguage('en')
  assert.equal(await savedLanguage(), 'en')
  await running.close()
  running = undefined

  await writeFile(join(profile, 'settings.json'), '{ invalid fixture JSON')
  recovery = await launch({ executablePath, args: [...first, '--lang=zh-CN', '--force-device-scale-factor=1'],
    env: { ...process.env, DEEPSEEK_API_KEY: '', CETE_DESKTOP_PROFILE: profile } })
  const failed = await recovery.firstWindow()
  await failed.getByRole('heading', { name: 'Workspace unavailable' }).waitFor()
  assert.equal(await failed.locator('html').getAttribute('lang'), 'en')
  await failed.getByRole('link', { name: 'Reset settings and keep original' }).click()
  await failed.getByRole('heading', { name: 'Reset settings?' }).waitFor()
  await shot(failed, 'en-recovery-confirm')
  await failed.getByRole('link', { name: 'Cancel', exact: true }).click()
  await failed.getByRole('heading', { name: 'Workspace unavailable' }).waitFor()
  console.log('Language switching, retention, conversation text, narrow settings and startup recovery OK')
} finally {
  await running?.close()
  await recovery?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}
