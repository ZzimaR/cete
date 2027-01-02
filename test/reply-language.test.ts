import assert from 'node:assert/strict'
import test from 'node:test'
import { BUTLER_SYSTEM_PROMPT, LEGACY_BUTLER_PROMPT } from '../packages/contracts/src/butler.ts'
import { ROLE_TEMPLATES } from '../packages/contracts/src/roles.ts'
import { starters } from '../packages/contracts/src/starters.ts'
import type { BotRecord } from '../packages/contracts/src/types.ts'
import { buildTurnContext } from '../packages/core/src/context/builder.ts'
import { rolePrompt } from '../packages/core/src/context/role-prompt.ts'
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
  assert.match(reviewPlanPrompt, /in the language of the task/)
})

test('catalog role prompts use English in turns and edited prompts stay verbatim', () => {
  assert.equal(rolePrompt({ canManageBots: true, systemPrompt: LEGACY_BUTLER_PROMPT }), BUTLER_SYSTEM_PROMPT.en)
  assert.equal(rolePrompt({ canManageBots: true, systemPrompt: BUTLER_SYSTEM_PROMPT.zh }), BUTLER_SYSTEM_PROMPT.en)
  for (const role of ROLE_TEMPLATES) assert.equal(rolePrompt({ systemPrompt: role.prompt }), role.en.prompt)
  for (const starter of starters) {
    if ('prompt' in starter) assert.equal(rolePrompt({ systemPrompt: starter.prompt.zh }), starter.prompt.en)
  }
  const edited = BUTLER_SYSTEM_PROMPT.zh + '\n先核对日程。'
  assert.equal(rolePrompt({ canManageBots: true, systemPrompt: edited }), edited)
})
