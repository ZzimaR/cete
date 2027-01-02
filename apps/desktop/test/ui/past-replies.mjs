import assert from 'node:assert/strict'
import { addCouncil, openApp } from './app.mjs'
import { CeteStore } from '../../../../packages/core/src/store.ts'
import { taskMessage } from '../../../../packages/core/src/tasks/delivery.ts'

const { page, connect, close } = await openApp({ language: 'en-US', reducedMotion: 'reduce' })
try {
  const { dataDir } = await connect()
  await addCouncil(page)
  const store = new CeteStore(dataDir, { seedDefaults: false })
  const [bot] = store.requireBot('room-council').memberIds
  const author = { role: 'bot', senderId: bot, senderName: store.requireBot(bot).name }
  store.appendMessage(bot, { role: 'user', text: 'Compare the reports', status: 'done' })
  store.appendMessage(bot, { ...author, text: 'Both reports agree.', status: 'done', steps: [
    { callId: 'list', name: 'update_plan', status: 'done', argsPreview: '{}', todos: [
      { content: 'Read reports', status: 'completed' }, { content: 'Compare results', status: 'in_progress' },
    ] },
  ] })
  const error = 'ChatGPT 请求未完成，请检查模型和方案权限。'
  store.appendMessage(bot, taskMessage({ id: 'task-123', terminationReason: 'error' }, store.requireBot(bot), Date.now(), error))
  await page.evaluate(id => localStorage.setItem('cete.lastTarget', id), bot)
  await page.reload()
  const plan = page.locator('.cete_todo')
  await plan.getByText(/Earlier plan/).waitFor()
  assert.equal(await plan.getAttribute('open'), null)
  await plan.locator('summary').click()
  await plan.getByText('Compare results').waitFor()
  const failure = page.locator('[data-cete-message]').last()
  await failure.getByText('Background task failed', { exact: true }).waitFor()
  await failure.locator('.cete_ending_text').filter({ hasText: 'Retry first' }).waitFor()
  assert.ok(!(await failure.innerText()).includes(error))
  const reply = page.locator('[data-cete-message]').filter({ hasText: 'Both reports agree.' })
  await reply.hover()
  await reply.getByRole('button', { name: 'Save as memory' }).click()
  await page.locator('.cete_audience').filter({ hasText: 'Only this session' }).waitFor()
} finally {
  await close()
}
