// The first screen on an empty profile: connect a model, then start from a task.
import assert from 'node:assert/strict'
import { defaultTheme, themes } from '@cete/workbench/themes'
import { openApp } from './app.mjs'
import { openSettings } from './navigation.mjs'

const { page, connect, close } = await openApp()
try {
  const shell = page.locator('.cete_shell')
  const sent = []
  page.on('request', request => {
    if (request.method() === 'POST' && /\/api\/cete\/(send|outbox|team-draft)/.test(request.url())) sent.push(request.url())
  })
  const welcome = shell.locator('.cete_try')
  // Without a model the first screen only asks for one.
  await shell.locator('.cete_hero .cete_connect').waitFor()
  assert.equal(await shell.locator('.cete_starters').count(), 0)
  await connect()
  await welcome.waitFor()
  assert.deepEqual(await shell.locator('.cete_item_name > span:first-child').allTextContents(), ['Cete 管家'])
  const rows = welcome.locator('.cete_try_rows button')
  assert.ok(await welcome.evaluate(el => {
    const list = el.getBoundingClientRect(), box = document.querySelector('.cete_composer').getBoundingClientRect()
    return Math.abs(list.left - box.left) < 2 && list.bottom <= box.top && box.top - list.bottom < 24
  }), 'Starters sit on the message box')
  assert.equal(await rows.count(), 4)
  const first = await rows.allInnerTexts()
  await welcome.getByRole('button', { name: '换一批' }).click()
  assert.ok((await rows.allInnerTexts()).every(text => !first.includes(text)))
  // Hiding them is remembered, and Settings brings them back.
  await welcome.getByRole('button', { name: '不再显示' }).click()
  await welcome.waitFor({ state: 'detached' })
  await page.reload()
  await shell.locator('.cete_hero_title').waitFor()
  assert.equal(await welcome.count(), 0)
  await openSettings(shell)
  await shell.getByRole('tab', { name: '对话与输入' }).click()
  await shell.getByRole('switch', { name: '起始提示' }).click()
  await page.keyboard.press('Escape')
  await welcome.waitFor()
  await shell.locator('.cete_dock_btn').click()
  await shell.locator('.cete_dock_tabs').getByRole('button', { name: '招募' }).click()
  await shell.locator('[data-starter="bot-scribe"]').waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await shell.locator('.cete_item').count(), 1)
  await welcome.getByText('整理一份材料，提炼要点和待办').click()
  await page.waitForFunction(() => document.querySelector('.cete_composer_input')?.value.includes('截止日期'))
  assert.equal(await shell.locator('.cete_item').count(), 2)
  assert.equal(await shell.locator('.cete_item[data-channel=true]').count(), 0)
  const pressWithoutShrinking = async button => {
    await button.hover()
    const before = await button.boundingBox()
    await page.mouse.down()
    try {
      await button.evaluate(async el => Promise.all(el.getAnimations().map(animation => animation.finished)))
      assert.deepEqual(await button.boundingBox(), before)
    } finally { await page.mouse.up() }
  }
  await pressWithoutShrinking(shell.locator('.cete_viewer'))
  const menu = shell.locator('.cete_viewer_options')
  await pressWithoutShrinking(menu.locator('.cete_viewer_portraits button').nth(1))
  await menu.getByRole('button', { name: '切换到深色' }).click()
  await menu.getByRole('button', { name: '切换到浅色' }).click()
  await menu.getByRole('button', { name: '切换到深色' }).waitFor()
  await page.keyboard.press('Escape')
  const background = () => shell.evaluate(node => getComputedStyle(node).backgroundColor)
  const lightCanvas = name => 'rgb(' + themes[name].colors.canvas[0].slice(1).match(/../g).map(pair => parseInt(pair, 16)).join(', ') + ')'
  assert.equal(await background(), lightCanvas(defaultTheme))
  await openSettings(shell)
  await shell.getByRole('tab', { name: '外观' }).click()
  const theme = shell.getByRole('combobox', { name: '主题', exact: true })
  assert.equal(await theme.inputValue(), defaultTheme)
  await theme.click()
  await theme.getByRole('option', { name: '暖白' }).click()
  assert.equal(await theme.inputValue(), 'warm')
  assert.equal(await background(), lightCanvas('warm'))
  await page.reload()
  await shell.waitFor()
  assert.equal(await background(), lightCanvas('warm'))
  assert.deepEqual(sent, [])
  console.log('Task-first onboarding and on-demand roster OK')
} finally { await close() }
