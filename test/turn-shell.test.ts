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

test('only a leading address list may precede the command restriction', () => {
  const members = ['Code', 'Code Reviewer', 'Dr. Patel', 'dev.qa', '甲', '乙'].map(name => ({ name }))
  for (const line of [
    '@Dr. Patel Do not run commands.', '@dev.qa Do not run commands.',
    '@Code: Do not run commands.', '@甲： 不要执行命令。', '@Code Reviewer: Do not run commands.',
    '@Code Reviewer Do not run commands.', '@Code and @Code Reviewer Do not execute commands.',
    '@甲 和 @乙 不要执行命令。', '@甲和@乙 请勿使用终端。', '＠乙、＠甲 不要执行命令。',
  ]) assert.equal(forbidsShell(line, members), true, line)
  for (const line of [
    '@Code Reviewer explains why we do not use the shell.', 'Ask @Code Reviewer do not run commands.',
    '“@甲 和 @乙 不要执行命令。”', '@甲 告诉 @乙 不要执行命令。', '@Code Reviewer do not run commands outside this folder.',
  ]) assert.equal(forbidsShell(line, members), false, line)
})
