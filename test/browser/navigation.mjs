import assert from 'node:assert/strict'

const nav = shell => shell.locator('.cete_workspace_nav')

/** Memory and Skills are folded under More until the user opens it. */
export async function openMore(shell, page) {
  const more = nav(shell).locator('.cete_nav_more')
  if (await more.getAttribute('aria-expanded') === 'false') await more.click()
  await nav(shell).locator(`[data-page=${page}]`).click()
}

/** Each page has one entry: the sidebar, the profile menu, or a tab inside a page. */
export async function openUtility(shell, name) {
  if (name === '技能中心') return openMore(shell, 'skills')
  if (name === '记忆中心') return openMore(shell, 'memory')
  if (name === '定时任务') {
    const tab = shell.getByRole('tab', { name, exact: true })
    if (!await tab.isVisible()) await nav(shell).locator('.cete_nav_inbox_btn').click()
    return tab.click()
  }
  if (name === '宿主工具') {
    await openUtility(shell, '使用指南')
    return shell.getByRole('button', { name: /^DSH 子智能体/ }).click()
  }
  await shell.locator('.cete_viewer').click()
  await shell.locator('.cete_viewer_options').getByRole('button', { name, exact: true }).click()
}

/** Settings sit in the account menu. The shortcut marks the entry in every language. */
export async function openSettings(shell) {
  await shell.locator('.cete_viewer').click()
  await shell.locator('.cete_viewer_options button:has(kbd)').click()
}

export async function openDock(shell, tab = '招募') {
  await nav(shell).locator('.cete_dock_btn').click()
  await shell.locator('.cete_dock_tabs').getByRole('button', { name: tab, exact: true }).click()
}

/** The blank editors open from Crew Dock. */
export async function newTarget(shell, kind) {
  await openDock(shell, kind === 'room' ? '团队模板' : '招募')
  await shell.getByRole('button', { name: kind === 'room' ? '从空白创建群聊' : '从空白创建智能体' }).click()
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
