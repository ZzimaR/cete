import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { openApp } from './app.mjs'
import { openSettings } from './navigation.mjs'

const { page, close } = await openApp()
const nav = page.locator('.cete_workspace_nav')
const more = nav.locator('.cete_nav_more')
const menu = nav.getByRole('menu', { name: '更多导航' })
const dialog = page.locator('.cete_sidebar_options')
const switches = dialog.getByRole('switch')
const shot = async name => {
  if (!process.env.CETE_VISUAL_DIR) return
  mkdirSync(process.env.CETE_VISUAL_DIR, { recursive: true })
  await page.screenshot({ path: join(process.env.CETE_VISUAL_DIR, 'motion-' + name + '.png'), scale: 'css' })
}
const focused = async item => assert.ok(await item.evaluate(el =>
  el === document.activeElement && el.matches(':focus-visible') && getComputedStyle(el).outlineStyle !== 'none'))
const settle = item => item.evaluate(el => Promise.allSettled(el.getAnimations().map(a => a.finished)))
const still = async () => {
  assert.equal(await dialog.evaluate(el => getComputedStyle(el, '::backdrop').animationName), 'none')
  assert.deepEqual(await dialog.evaluate(el => el.getAnimations({ subtree: true })
    .filter(a => a.effect.getComputedTiming().endTime > 1).map(a => a.animationName || a.transitionProperty)), [])
}

// Pause the real CSS effect at its midpoint. Sampling after a timeout can miss the entire transition on a busy runner.
async function midway(selector, property, trigger, pseudo = '') {
  await page.evaluate(({ selector, property, pseudo }) => {
    const capture = event => {
      if (!event.target.matches(selector) || event.pseudoElement !== pseudo) return
      if ((event.animationName || event.propertyName) !== property) return
      const motion = event.target.getAnimations({ subtree: true }).find(a =>
        a.effect.target === event.target && (a.animationName || a.transitionProperty) === property)
      if (!motion) return
      document.removeEventListener('transitionrun', capture, true)
      document.removeEventListener('animationstart', capture, true)
      motion.pause()
      motion.currentTime = motion.effect.getComputedTiming().duration / 2
      window.capturedMotion = motion
    }
    document.addEventListener('transitionrun', capture, true)
    document.addEventListener('animationstart', capture, true)
  }, { selector, property, pseudo })
  await trigger()
  await page.waitForFunction(() => window.capturedMotion?.playState === 'paused', null, { timeout: 5000 })
  return page.evaluate(pseudo => {
    const style = getComputedStyle(window.capturedMotion.effect.target, pseudo || null)
    const matrix = new DOMMatrix(style.transform === 'none' ? undefined : style.transform)
    return { opacity: +style.opacity, x: matrix.e, y: matrix.f, scale: matrix.a, background: style.backgroundColor }
  }, pseudo)
}
async function finish() {
  await page.evaluate(() => {
    window.capturedMotion.finish()
    delete window.capturedMotion
  })
}

try {
  await more.waitFor()
  const fade = await midway('.cete_nav_overflow', 'cete_fade', () => more.press('ArrowDown'))
  assert.ok(fade.opacity > 0 && fade.opacity < 1)
  assert.deepEqual([fade.x, fade.y, fade.scale], [0, 0, 1])
  await shot('menu-half')
  await finish()
  await focused(menu.getByRole('menuitem').first())
  const enter = await midway('.cete_sidebar_options', 'cete_pop', () => page.keyboard.press('Enter'))
  assert.ok(enter.opacity > 0 && enter.opacity < 1 && enter.y > 0 && enter.scale === 1)
  await shot('dialog-half')
  await finish()
  await menu.waitFor({ state: 'hidden' })

  const button = dialog.locator('.cete_modal_head .cete_icon_btn')
  const background = () => button.evaluate(el => getComputedStyle(el).backgroundColor)
  const before = await background()
  const hover = await midway('.cete_sidebar_options .cete_modal_head button', 'background-color', () => button.hover())
  assert.notEqual(hover.background, before)
  await finish()
  assert.notEqual(hover.background, await background())
  const box = await button.boundingBox()
  await page.mouse.down()
  assert.deepEqual(await button.boundingBox(), box, 'Pressing an icon must keep its original hit area')
  assert.notEqual(await button.evaluate(el => getComputedStyle(el).boxShadow), 'none')
  await page.mouse.move(10, 500)
  await page.mouse.up()

  // A held pointer also deforms the thumb. Isolate the checked transition here, and test the Space shortcut below.
  const thumb = await midway('.cete_sidebar_options .cete_set_switch', 'transform', () => switches.first().evaluate(el => el.click()), '::before')
  assert.ok(thumb.x > 0 && thumb.x < 16)
  await shot('switch-half')
  await finish()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await focused(more)

  await more.press('ArrowUp')
  const entries = menu.getByRole('menuitem')
  await entries.nth(1).waitFor()
  await focused(entries.last())
  await page.keyboard.press('Home')
  await focused(entries.first())
  await page.keyboard.press('ArrowUp')
  await focused(entries.last())
  await settle(menu)
  await shot('menu-keyboard')
  await page.keyboard.press('Tab')
  await menu.waitFor({ state: 'hidden' })

  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await more.press('ArrowUp')
  await entries.last().press('Enter')
  await switches.first().press('Space')
  await focused(switches.first())
  await still()
  await shot('dark-system-reduced')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })

  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await openSettings(page)
  await page.getByRole('tab', { name: '外观' }).click()
  const picker = page.locator('.cete_swatch_pick select')
  await picker.waitFor()
  await settle(page.locator('.cete_set_body'))
  await shot('dark-settings')
  const field = await picker.boundingBox()
  await page.mouse.click(field.x + field.width / 2, field.y + field.height / 2)
  await page.locator('.cete_swatch_pick select:open').waitFor()
  await settle(picker)
  await shot('dark-picker')
  assert.deepEqual(await picker.boundingBox(), field, 'Opening the picker leaves its field in place')
  await page.keyboard.press('Escape')
  await page.locator('.cete_swatch_pick select:open').waitFor({ state: 'hidden' })
  const choices = page.getByRole('radiogroup', { name: '显示模式' })
  await choices.getByRole('radio').first().press('End')
  const last = choices.getByRole('radio').last()
  await focused(last)
  assert.equal(await last.getAttribute('aria-checked'), 'true')
  assert.equal(await choices.locator('[tabindex="0"]').count(), 1)
  await page.getByRole('switch', { name: '减少动效' }).check()
  await page.locator('.cete_shell[data-cete-still=true]').waitFor()
  await page.locator('.cete_set_back').click()
  await more.click()
  await entries.last().click()
  await dialog.waitFor()
  await still()
  await shot('dark-app-reduced')
} finally {
  await close()
}
