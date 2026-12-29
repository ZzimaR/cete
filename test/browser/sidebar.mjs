import assert from 'node:assert/strict'

const preferences = 'cete.workbench.preferences.v1'
const groups = 'cete.channelGroups'

/** Every row starts its text on one line, centers its mark on another, and looks as heavy as its neighbors. */
export async function assertSidebarAligned(page, label = 'sidebar') {
  const rows = await page.evaluate(async () => {
    const side = document.querySelector('.cete_sidebar')
    await Promise.all(side.getAnimations({ subtree: true }).filter(item => item.effect.getTiming().iterations !== Infinity)
      .map(item => item.finished.catch(() => {})))
    const middle = el => { const box = el.getBoundingClientRect(); return box.left + box.width / 2 }
    return [...side.querySelectorAll('.cete_workspace_nav button, .cete_section_toggle, .cete_recent_head, .cete_channels_head, .cete_item, .cete_session_row')]
      .filter(row => row.checkVisibility()).map(row => {
        const walk = document.createTreeWalker(row, NodeFilter.SHOW_TEXT, node =>
          node.textContent.trim() && !node.parentElement.closest('.cete_av') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP)
        const text = walk.nextNode()
        const range = document.createRange()
        range.selectNode(text)
        const first = row.firstElementChild
        const box = row.getBoundingClientRect()
        const all = document.createRange()
        all.selectNodeContents(row.querySelector('.cete_item_meta, .cete_session_row_body, .cete_tree_session_text') ?? text)
        const lines = [...all.getClientRects()].filter(line => line.height)
        return {
          name: text.textContent.trim(),
          // Rooms in a named group are indented one step, and so are their sessions.
          depth: row.closest('.cete_channels:not([data-plain])') && !row.matches('.cete_channels_head') ? 1 : 0,
          text: range.getBoundingClientRect().left,
          mark: first?.matches('svg, .cete_av') ? middle(first) : undefined,
          room: Math.min(...lines.map(line => line.top - box.top), ...lines.map(line => box.bottom - line.bottom)),
          weight: getComputedStyle(text.parentElement).fontWeight,
          height: row.matches('.cete_workspace_nav button, .cete_channels_head, .cete_item:not(:has(.cete_item_sub))')
            ? row.getBoundingClientRect().height : undefined,
          main: row.matches('.cete_workspace_nav button, .cete_channels_head, .cete_item'),
        }
      })
  })
  const same = (kind, list, value) => {
    const values = list.map(value).filter(item => item !== undefined)
    assert.ok(Math.max(...values) - Math.min(...values) < 1,
      `${label}: ${kind} differs. ${list.map(row => `${row.name} ${value(row)}`).join(', ')}`)
  }
  assert.ok(rows.filter(row => row.main).length > 5, `${label}: too few rows to compare`)
  const tight = rows.filter(row => row.room < 3)
  assert.equal(tight.length, 0, `${label}: text touches the edge of its row. ${tight.map(row => `${row.name} ${row.room}`).join(', ')}`)
  for (const depth of [0, 1]) {
    const level = rows.filter(row => row.depth === depth)
    if (!level.length) continue
    same('text start', level, row => row.text)
    same('mark center', level, row => row.mark)
  }
  same('row height', rows, row => row.height)
  same('text weight', rows.filter(row => row.main), row => Number(row.weight))
}

/** Check every way to list agents, rooms and sessions, then restore the preferences. `open` shows Cete after a reload. */
export async function checkSidebarLayouts(page, open = async () => {}) {
  const reload = async () => {
    await page.reload()
    await open()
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
  await show('named groups', plain, [[room, 'Finance']])
  await show('compact named groups', { ...plain, compact: true }, [[room, 'Finance']])
  await show('recent sessions of one agent', { ...plain, sessionScope: 'target' })
  await show('all recent sessions', { ...plain, sessionScope: 'all' })
  await show('compact recent sessions', { ...plain, sessionScope: 'all', compact: true })
  await show('group rail', { ...plain, sidebarLayout: 'rail' }, [[room, 'Finance']])
  const tile = page.locator('.cete_group_rail').getByRole('button', { name: 'Finance', exact: true })
  await tile.click()
  await page.locator(`.cete_item[data-target="${room}"][data-selected=true]`).waitFor()
  assert.equal(await tile.getAttribute('aria-pressed'), 'true')
  await assertSidebarAligned(page, 'group rail with a group open')
  await page.evaluate(entries => {
    for (const [key, value] of entries) if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value)
  }, [[preferences, before[0]], [groups, before[1]]])
  await reload()
}
