// Exercise deletion through the sidebar with a real room, session, memory and inbox item.
import assert from 'node:assert/strict'
import { addCouncil, openApp } from './app.mjs'
import { openSection } from './navigation.mjs'

const { page, connect, close } = await openApp({ colorScheme: 'dark', reducedMotion: 'reduce' })
const shell = page.locator('.cete_shell')
const errors = []
page.on('pageerror', error => errors.push(error.message))
const button = name => page.getByRole('button', { name, exact: true })
const item = name => shell.locator('.cete_item').filter({ hasText: name }).first()
const select = name => shell.locator('.cete_item_name').getByText(name, { exact: true }).click()
const removeRoom = async (name, fromEditor = false) => {
  const row = item(name)
  await row.click({ button: 'right' })
  if (fromEditor) {
    await shell.getByRole('menuitem', { name: '编辑群聊' }).click()
    await button('删除').click()
  } else {
    await shell.getByRole('menuitem', { name: '删除群聊' }).click()
  }
  assert.ok((await page.getByRole('alertdialog').innerText()).includes(name))
  const response = page.waitForResponse(res => res.url().endsWith('/api/cete/bots-delete'))
  await button('确认删除').click()
  const deleted = await (await response).json()
  assert.equal(deleted.ok, true)
  await row.waitFor({ state: 'detached' })
  assert.deepEqual(errors, [])
  await shell.locator('.cete_composer_input').waitFor()
  return deleted
}

try {
  const { dataDir } = await connect()
  await addCouncil(page)
  const room = await page.evaluate(async () => {
    const post = async (path, body) => {
      const res = await fetch('/api/cete/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      if (!res.ok) throw Error(await res.text())
      return res.json()
    }
    const { bots } = await (await fetch('/api/cete/bots')).json()
    const bot = bots.find(b => b.id === 'room-council')
    await post('memories-save', { scope: 'room', scopeId: bot.id, content: '本组每周五汇总数据。', type: 'fact' })
    return bot
  })
  if (dataDir) {
    const { CeteStore } = await import('../../../../packages/core/src/store.ts')
    const { CeteTaskInboxService } = await import('../../../../packages/core/src/tasks/service.ts')
    const store = new CeteStore(dataDir, { seedDefaults: false })
    const session = store.createSession(room.id, { title: '历史讨论' })
    const ref = { targetId: room.id, sessionId: session.id }
    store.appendMessage(ref, { role: 'user', status: 'done', text: '整理调研材料' })
    const tasks = new CeteTaskInboxService(dataDir)
    try {
      tasks.inbox.push({ kind: 'note', conversationId: room.id, sessionId: session.id, title: '调研完成', body: '请检查材料。' })
    } finally {
      tasks.dispose()
    }
  }
  await page.reload()
  await select(room.name)
  if (dataDir) await shell.locator('[data-session-row]').filter({ hasText: '历史讨论' }).first().click()
  await button('侧面板').click()
  await openSection(page, '概览')
  await shell.locator('[role=tab][data-section=overview]').waitFor()
  const result = await removeRoom(room.name, true)
  assert.equal(result.deletedId, room.id)
  assert.equal(result.archivedMemories, 1)
  assert.equal(result.workspaceRemoved, false)
  await shell.locator('.cete_activity_toggle').click()
  await openSection(page, '动态')
  await shell.locator('[role=tab][data-section=activity]').waitFor()
  await addCouncil(page)
  await select(room.name)
  assert.equal(await shell.locator('.cete_file_preview').isVisible(), false, 'A recreated team starts with a fresh panel')
  await button('侧面板').click()
  await openSection(page, '成果')
  await select('Moby')
  await shell.locator('.cete_activity_toggle').click()
  await openSection(page, '动态')
  await shell.locator('.cete_composer_input').fill('保留私聊草稿')
  await removeRoom(room.name)
  assert.equal(await item('Moby').getAttribute('data-selected'), 'true')
  assert.equal(await shell.locator('.cete_composer_input').inputValue(), '保留私聊草稿')
  await page.reload()
  await item('Moby').waitFor()
  assert.equal(await item(room.name).count(), 0)
  assert.deepEqual(errors, [])
} finally {
  await close()
}
