import assert from 'node:assert/strict'
import test from 'node:test'
import { BUTLER_SYSTEM_PROMPT } from '../packages/contracts/src/butler.ts'
import type { BotRecord } from '../packages/contracts/src/types.ts'
import { buildTurnContext } from '../packages/core/src/context/builder.ts'
import { reviewPlanPrompt } from '../packages/core/src/tasks/delivery-audit.ts'

test('every turn is told to reply in the language of the request', () => {
  const speaker = { id: 'bot', name: 'Orca', kind: 'bot', mode: 'chat', memberIds: [] } as unknown as BotRecord
  for (const baseSystemPrompt of ['', BUTLER_SYSTEM_PROMPT.zh, BUTLER_SYSTEM_PROMPT.en]) {
    const { systemPrompt } = buildTurnContext({ speaker, baseSystemPrompt, userText: 'What can you do?', allSkills: [], roomContextHint: '\n\n[提示]' })
    // Last, so a Chinese role prompt or note does not have the final word.
    assert.match(systemPrompt, /\[Reply language\]\nReply in the language of the request[^\n]+$/)
  }
})

test('an acceptance plan follows the language of the task', () => {
  assert.doesNotMatch(reviewPlanPrompt, /用一句中文/)
  assert.match(reviewPlanPrompt, /使用原任务的语言/)
})
