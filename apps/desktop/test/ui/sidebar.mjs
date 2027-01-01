import assert from 'node:assert/strict'

const preferences = 'cete.workbench.preferences.v1'
const groups = 'cete.channelGroups'

/** Every row starts its text on one line, centers its mark on another, and looks as heavy as its neighbors. */
export async function assertSidebarAligned(page, label = 'sidebar') {
  const rows = await page.evaluate(async () => {
    const side = document.querySelector('.cete_sidebar')
    await Promise.all(side.getAnimations({ subtree: true }).filter(item => item.effect.getTiming().iterations !== Infinity)
      .map(item => item.finished.catch(() => {})))
    const bounds = side.getBoundingClientRect()
    const middle = el => { const box = el.getBoundingClientRect(); return box.left + box.width / 2 }
    return [...side.querySelectorAll('.cete_workspace_nav button, .cete_section_toggle, .cete_recent_head, .cete_item, .cete_session_row, .cete_project_toggle')]
      .filter(row => row.checkVisibility()).map(row => {
        const walk = document.createTreeWalker(row, NodeFilter.SHOW_TEXT, node =>
          node.textContent.trim() && !node.parentElement.closest('.cete_av') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP)
        const text = walk.nextNode()
        const range = document.createRange()
        range.selectNode(text)
        const first = row.firstElementChild
        const box = row.getBoundingClientRect()
        // The second navigation column repeats the same icon and label insets as the first.
        const nav = row.closest('.cete_workspace_nav')
        const navBox = nav?.getBoundingClientRect()
        const column = navBox && box.left >= navBox.left + navBox.width / 2
          ? (navBox.width + parseFloat(getComputedStyle(nav).columnGap)) / 2 : 0
        const all = document.createRange()
        all.selectNodeContents(row.querySelector('.cete_item_meta, .cete_session_row_body, .cete_tree_session_text') ?? text)
        const lines = [...all.getClientRects()].filter(line => line.height)
        return {
          name: text.textContent.trim(),
          text: range.getBoundingClientRect().left - column,
          mark: first?.matches('svg, .cete_av') ? middle(first) - column : undefined,
          overflow: nav && row.scrollWidth > row.clientWidth,
          avatar: row.matches('.cete_item') && first?.matches('.cete_av') ? first.getBoundingClientRect().left : undefined,
          inset: row.matches('.cete_item, .cete_workspace_nav > button') ? Math.min(box.left - bounds.left, bounds.right - box.right) : undefined,
          head: row.matches('.cete_section_toggle, .cete_recent_head'),
          room: Math.min(...lines.map(line => line.top - box.top), ...lines.map(line => box.bottom - line.bottom)),
          weight: getComputedStyle(text.parentElement).fontWeight,
          height: row.matches('.cete_workspace_nav button, .cete_item:not(:has(.cete_item_sub))')
            ? row.getBoundingClientRect().height : undefined,
          main: row.matches('.cete_workspace_nav button, .cete_item'),
        }
      })
  })
  const same = (kind, list, value) => {
    const values = list.map(value).filter(item => item !== undefined)
    assert.ok(Math.max(...values) - Math.min(...values) < 1,
      `${label}: ${kind} differs. ${list.map(row => `${row.name} ${value(row)}`).join(', ')}`)
  }
  assert.ok(rows.length > 5, `${label}: too few rows to compare`)
  assert.deepEqual(rows.filter(row => row.overflow).map(row => row.name), [], `${label}: navigation must fit`)
  assert.ok(rows.filter(row => row.inset !== undefined).every(row => row.inset >= 14), `${label}: rows need space from both sidebar edges`)
  const tight = rows.filter(row => row.room < 3)
  assert.equal(tight.length, 0, `${label}: text touches the edge of its row. ${tight.map(row => `${row.name} ${row.room}`).join(', ')}`)
  // A heading starts where the avatars below it start, so it reads as one level above them.
  same('heading start', rows, row => row.head ? row.text : row.avatar)
  same('text start', rows.filter(row => !row.head), row => row.text)
  same('mark center', rows, row => row.mark)
  same('row height', rows, row => row.height)
  same('text weight', rows.filter(row => row.main), row => Number(row.weight))
}

/** Check every way to list agents, rooms and sessions, then restore the preferences. */
export async function checkSidebarLayouts(page) {
  const reload = async () => {
    await page.reload()
    await page.locator('.cete_item').first().waitFor()
  }
  const before = await page.evaluate(keys => keys.map(key => localStorage.getItem(key)), [preferences, groups])
  const room = await page.locator('.cete_item[data-channel=true]').first().getAttribute('data-target')
  const show = async (label, change, grouped = []) => {
    await page.evaluate(([preferences, groups, change, grouped]) => {
      localStorage.setItem(preferences, JSON.stringify({ ...JSON.parse(localStorage.getItem(preferences) || '{}'), ...change }))
      localStorage.setItem(groups, JSON.stringify(grouped))
    }, [preferences, groups, change, grouped])
    await reload()
    await assertSidebarAligned(page, label)
  }
  const plain = { sidebarLayout: 'sections', sessionScope: 'tree', compact: false }
  await show('sessions under agents', plain)
  const row = page.locator(`.cete_item[data-target="${room}"]`)
  const title = row.locator('.cete_item_name span').first()
  await title.evaluate(el => { el.textContent = 'Board development and design review' })
  const toggle = row.locator('.cete_tree_toggle')
  await page.mouse.move(0, 0)
  const beforeToggle = await toggle.boundingBox({ timeout: 1000 }).catch(() => null)
  await row.hover()
  const checkActions = async () => {
    const text = await title.boundingBox()
    const actions = await row.locator('.cete_item_actions').boundingBox()
    assert.ok(text.width > 0 && text.x + text.width < actions.x)
    if (beforeToggle) assert.equal((await toggle.boundingBox()).x, beforeToggle.x)
  }
  await checkActions()
  await page.mouse.move(0, 0)
  await page.keyboard.press('Tab')
  await row.locator('.cete_item_actions button').first().focus()
  await checkActions()
  await show('named groups', plain, [[room, 'Finance']])
  await show('compact named groups', { ...plain, compact: true }, [[room, 'Finance']])
  await show('recent sessions of one agent', { ...plain, sessionScope: 'target' })
  await show('all recent sessions', { ...plain, sessionScope: 'all' })
  await show('compact recent sessions', { ...plain, sessionScope: 'all', compact: true })
  await show('group rail', { ...plain, sidebarLayout: 'rail' }, [[room, 'Finance']])
  const tile = page.locator(`.cete_group_rail [data-target="${room}"]`)
  await tile.click({ button: 'right' })
  await page.locator('.cete_sidebar').getByRole('menuitem', { name: /移动到分组|Move to group/ }).waitFor()
  await page.keyboard.press('Escape')
  assert.ok(await tile.evaluate(el => document.activeElement === el))
  await tile.click()
  await page.locator(`.cete_item[data-target="${room}"][data-selected=true]`).waitFor()
  assert.equal(await tile.getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('.cete_item[data-target]').count(), 1)
  await assertSidebarAligned(page, 'group rail with a room open')
  await page.evaluate(entries => {
    for (const [key, value] of entries) if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value)
  }, [[preferences, before[0]], [groups, before[1]]])
  await reload()
}
