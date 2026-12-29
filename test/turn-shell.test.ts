import assert from 'node:assert/strict'
import test from 'node:test'
import { forbidsShell, getDeniedAgentTools } from '../packages/core/src/turns/agent-tool-policy.ts'

test('a no-shell sentence narrows only the current turn and keeps existing restrictions', () => {
  const bot = { deniedTools: ['write'], canManageBots: false }
  for (const text of ['读一下文件。请不要执行命令。', 'Edit only. Do not use the shell.', 'No shell commands', '禁止使用终端',
    '先看文件，不要运行任何 shell 命令。', '@Moby 请勿执行命令。', 'Do not execute commands.', 'No commands.']) {
    const denied = getDeniedAgentTools(bot, forbidsShell(text))
    for (const name of ['write', 'bash', 'pwsh']) assert.ok(denied.includes(name))
  }
  for (const text of ['Run the tests', 'Translate “Start. Do not use the shell. End.”', '```\n不要执行命令。\n```',
    '不要执行命令行参数解析器', 'Do not run commands outside the project']) {
    assert.equal(forbidsShell(text), false, text)
  }
  assert.deepEqual(bot.deniedTools, ['write'])
})
