import assert from 'node:assert/strict'

export async function openUtility(shell, name) {
  await shell.locator('.cete_foot_settings_btn').click()
  const settings = shell.locator('.cete_settings_modal')
  const skills = name === '技能中心'
  await settings.getByRole('tab', { name: skills ? name : '工作台工具', exact: true }).click()
  await settings.getByRole('button', { name: skills ? '打开技能库' : name, exact: true }).click()
  await settings.waitFor({ state: 'hidden' })
}

export async function assertCentered(dialog) {
  await dialog.waitFor()
  const offsets = await dialog.evaluate(async el => {
    await Promise.all(el.getAnimations().map(animation => animation.finished.catch(() => {})))
    const box = el.getBoundingClientRect()
    const shell = el.closest('.cete_shell').getBoundingClientRect()
    return [Math.abs(box.left + box.width / 2 - shell.left - shell.width / 2),
      Math.abs(box.top + box.height / 2 - shell.top - shell.height / 2)]
  })
  assert.ok(offsets.every(value => value < 2), 'Dialog center offsets in workbench: ' + offsets.join(', '))
}
