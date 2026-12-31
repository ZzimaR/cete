import { executablePath } from './packed.mjs'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch } from './launch.mjs'
import { createDeliveryHost } from '../../../test/fixtures/delivery-runtime.mjs'
import * as native from '../lib/test-runtime.mjs'

const temp = mkdtempSync(join(tmpdir(), 'cete-utilities-'))
const profile = join(temp, 'profile')
const { store, runtime } = createDeliveryHost(native, join(profile, 'data'), async () => '')
store.saveBot({ name: 'Moby', mode: 'agent' })
await runtime.dispose()
const folder = join(temp, '.codex', 'sessions', '2026', '11', '03')
mkdirSync(folder, { recursive: true })
writeFileSync(join(folder, 'rollout-2026-11-03-12345678-1111-4444-aaaa-123456789abc.jsonl'),
  ['整理上周的订单反馈', '有三条改进建议。'].map((text, i) => JSON.stringify({
    type: 'response_item', payload: { type: 'message', role: i ? 'assistant' : 'user',
      content: [{ type: i ? 'output_text' : 'input_text', text }] },
  })).join('\n'))
let app
try {
  app = await launch({ executablePath, args: ['--lang=zh-CN'],
    env: { ...process.env, HOME: temp, USERPROFILE: temp, DEEPSEEK_API_KEY: '', CETE_DESKTOP_PROFILE: profile } })
  assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), profile)
  const page = await app.firstWindow()
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const shot = async name => {
    if (process.env.CETE_SHOTS) await page.screenshot({ path: join(process.env.CETE_SHOTS, name + '.png'), animations: 'disabled', scale: 'css' })
  }
  try {
    await page.locator('.cete_item').filter({ hasText: 'Moby' }).first().click()
    const click = name => page.getByText(name, { exact: true }).first().click()
    const viewer = () => page.locator('.cete_viewer').click()
    const settings = async name => {
      await viewer()
      await page.locator('.cete_viewer_options button:has(kbd)').click()
      await page.getByRole('tab', { name, exact: true }).click()
    }
    await settings('数据与备份')
    await click('选择对话')
    await click('扫描本机记录')
    await page.locator('.cete_import_list label').first().waitFor()
    assert.equal(await page.locator('.cete_import_list label').count(), 1)
    await page.locator('.cete_import_list label').filter({ hasText: '整理上周的订单反馈' }).click()
    await shot('import')
    await click('导入 1 个会话')
    await click('打开会话')
    await page.getByText('有三条改进建议。').first().waitFor()
    await shot('imported')
    const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
    for (const width of [458, 420, 320]) {
      await page.setViewportSize({ width, height: 760 })
      await page.locator('.cete_session_select').waitFor()
      const header = page.locator('.cete_header:has(.cete_session_strip)')
      const buttons = await header.locator('button:visible').evaluateAll(items => items.map(item => item.getBoundingClientRect().toJSON()))
      assert.ok(buttons.length >= 5)
      for (const [i, a] of buttons.entries()) {
        assert.ok(a.left >= 0 && a.right <= width)
        for (const b of buttons.slice(i + 1)) {
          // Adjacent edges differ by ~0.00002 CSS pixels at 125% scaling.
          const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left)
          const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
          assert.ok(Math.min(overlapX, overlapY) < 0.001, 'Overlapping header controls')
        }
      }
      await shot('narrow-' + width)
    }
    await page.setViewportSize(size)
    console.log('Imported session opened')
    const capture = async () => {
      await page.getByRole('button', { name: '消息工具' }).click()
      await click('窗口截图')
      await page.locator('.cete_crop img').waitFor()
    }
    await capture()
    const area = await page.locator('.cete_crop').boundingBox()
    await page.mouse.move(area.x + area.width*.21, area.y + area.height*.12)
    await page.mouse.down()
    await page.mouse.move(area.x + area.width*.93, area.y + area.height*.57)
    await page.mouse.up()
    await shot('selection')
    await click('添加选区')
    const images = page.locator('.cete_att_thumb img')
    await images.first().waitFor()
    await capture()
    await click('添加窗口截图')
    await images.nth(1).waitFor()
    await images.evaluateAll(items => Promise.all(items.map(image => image.decode())))
    assert.equal(await images.count(), 2)
    await shot('attached')
    console.log('Window and selection attached')
    await page.locator('.cete_workspace_nav .cete_nav_more').click()
    await page.getByRole('menuitem', { name: '自定义侧栏', exact: true }).click()
    const navigation = page.getByRole('region', { name: '侧栏导航' })
    await navigation.getByRole('button', { name: '移动 记忆' }).press('ArrowUp')
    for (const name of ['新会话', '搜索', '任务中心', '鱼才码头']) await navigation.getByRole('switch', { name, exact: true }).click()
    const rows = page.getByRole('region', { name: '左上角按钮' }).locator('.cete_order_row')
    await rows.last().scrollIntoViewIfNeeded()
    await rows.nth(2).getByRole('button').press('ArrowUp')
    await rows.nth(2).getByRole('switch').click()
    await shot('order')
    await page.reload()
    await viewer()
    assert.equal(await page.locator('.cete_sidebar_top button:visible').count(), 3)
    assert.deepEqual(await page.locator('.cete_workspace_nav > button:not(.cete_nav_more)').allTextContents(), ['记忆', '插件'])
    assert.ok((await page.locator('.cete_sidebar_top button:visible').nth(1).getAttribute('title')).includes('分组'))
    await page.locator('.cete_viewer_options').getByText('使用指南').click()
    await page.getByRole('tab', { name: '快捷键' }).click()
    assert.equal(await page.locator('.cete_guide_keys dd').count(), 4)
    await shot('keys')
    await page.getByRole('tab', { name: '使用手册' }).click()
    await page.locator('.cete_handbook_toc').getByRole('button', { name: '用量与预算' }).click()
    await page.locator('.cete_handbook').getByText(/过去一年/).first().waitFor()
    await shot('handbook')
    await page.locator('[data-page=memory]').click()
    await click('新增记忆')
    await viewer()
    const discard = page.getByRole('alertdialog')
    assert.equal(await discard.count(), 0)
    await page.keyboard.press('Escape')
    const note = page.locator('.cete_center_editor textarea')
    await note.fill('先问重点，再写周报')
    await page.locator('[data-page=plugins]').click()
    await shot('discard')
    await discard.getByText('继续编辑').click()
    assert.equal(await note.inputValue(), '先问重点，再写周报')
    await page.locator('[data-page=plugins]').click()
    await discard.getByText('放弃内容').click()
    await note.waitFor({ state: 'hidden' })
    await settings('关于')
    await page.getByText('版本 ' + await app.evaluate(({ app }) => app.getVersion()), { exact: true }).waitFor()
    await app.evaluate(({ shell }) => {
      shell.openExternal = async url => { globalThis.opened = url }
      globalThis.fetch = async url => {
        if (!String(url).includes('/releases')) throw Error()
        return Response.json([{ tag_name: 'desktop-v9.0.0', assets: [{ name: 'Cete-9.0.0.exe' }] }])
      }
    })
    await click('打开 GitHub')
    await click('检查更新')
    await page.getByText('打开下载页').waitFor()
    const link = await app.evaluate(() => globalThis.opened)
    assert.match(link, /^https:\/\/github.com\/ZzimaR\/cete\/issues\/new\?body=/)
    assert.ok(!link.includes('Moby') && !link.includes('cete-utilities'))
    await shot('support')
    await page.locator('.cete_set_row').filter({ hasText: '开源许可' }).getByRole('button').click()
    await page.locator('.cete_licenses').getByText(/Meta Platforms/).waitFor()
    await shot('licenses')
    await page.keyboard.press('Escape')
    assert.deepEqual(errors, [])
    console.log('Order, hidden actions, handbook, shortcuts, version check and feedback passed')
  } catch (err) {
    if (await page.locator('.cete_import_list label').count() <= 1) await shot('utilities-issue')
    throw err
  }
} finally {
  await app?.close()
  rmSync(temp, { recursive: true, force: true, maxRetries: 5 })
}
