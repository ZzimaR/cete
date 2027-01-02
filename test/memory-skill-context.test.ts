import { afterTest, testTempDir } from './fixtures/cleanup.ts'
import { DatabaseSync } from 'node:sqlite'
import { buildSkillDraftPrompt } from '../packages/core/src/skills/generator.ts'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { buildMemoryExtractionPrompt, parseExtractionSuggestions, shouldAttemptMemoryExtraction } from '../packages/core/src/memory/learning/extraction.ts'
import { buildTurnContext } from '../packages/core/src/context/builder.ts'
import { CeteMemoryService } from '../packages/core/src/memory/service.ts'
import { CeteRuntime, CeteStore, createCeteFetchRoutes } from '../packages/core/src/host.ts'
import { containsSecretPattern, redactSecrets } from '../packages/contracts/src/secret-patterns.ts'
import { estimateTokens } from '../packages/core/src/context/budget.ts'
import { exportSkillToMarkdown, parseSkillMarkdown } from '../packages/core/src/skills/importer.ts'
import { normalizeSkillBindings, resolveSkillsForTurn } from '../packages/core/src/skills/resolver.ts'
import { recallMemories, searchMemories } from '../packages/core/src/memory/recall/retrieval.ts'

function makeFixture(t: TestContext) {
  const dir = testTempDir(t, 'cete-mem-skill-')
  const store = new CeteStore(dir)
  return { dir, store }
}

test('SQLite memory service supports hybrid 2-char Chinese + FTS5 trigram search, archive/restore, and strict scope isolation', t => {
  const { dir } = makeFixture(t)
  const mem = new CeteMemoryService(dir)
  afterTest(t, () => mem.dispose())

  const userPref = mem.create({ scope: 'user', type: 'preference', content: '默认使用简体中文回复，先给结论再展开细节。', pinned: true, importance: 5 })
  const roomA = mem.create({ scope: 'room', scopeId: 'room-a', type: 'decision', content: '项目记忆管理采用 SQLite 存储。', tags: ['架构', '周报'] })
  const roomB = mem.create({ scope: 'room', scopeId: 'room-b', type: 'fact', content: '项目 B 的机密预算为 500 万。' })
  const botPublic = mem.create({ scope: 'bot', scopeId: 'bot-1', type: 'constraint', content: '写需求文档时必须附带验收标准。' })
  const botDmOnly = mem.create({ scope: 'bot', scopeId: 'bot-1', type: 'preference', content: '单聊时称呼我为老板。', dmOnly: true })

  // 2-char Chinese search must match both target terms
  assert.equal(mem.list({ query: '记忆' }).some(m => m.id === roomA.id), true)
  assert.equal(mem.list({ query: '周报' }).some(m => m.id === roomA.id), true)
  // 3+ char Chinese FTS5 trigram search
  assert.equal(mem.list({ query: '记忆管理' }).some(m => m.id === roomA.id), true)

  // Scope isolation in room-a: sees userPref + roomA + botPublic, NEVER roomB or botDmOnly
  const inRoomA = recallMemories(mem, { botId: 'bot-1', roomId: 'room-a', queryText: '项目记忆管理和预算以及验收标准' })
  const roomAIds = inRoomA.memories.map(m => m.id)
  assert.ok(roomAIds.includes(userPref.id), 'pinned user pref must be recalled')
  assert.ok(roomAIds.includes(roomA.id), 'room-a memory must be recalled')
  assert.ok(roomAIds.includes(botPublic.id), 'non-dmOnly bot memory must be recalled in room')
  assert.ok(!roomAIds.includes(roomB.id), 'room-b memory must NEVER leak into room-a')
  assert.ok(!roomAIds.includes(botDmOnly.id), 'dmOnly bot memory must NEVER leak into room')

  // Standalone DM: sees botDmOnly, NEVER roomA or roomB
  const inDm = recallMemories(mem, { botId: 'bot-1', queryText: '老板 预算 项目记忆管理' })
  const dmIds = inDm.memories.map(m => m.id)
  assert.ok(dmIds.includes(botDmOnly.id), 'dmOnly bot memory must be recalled in DM')
  assert.ok(!dmIds.includes(roomA.id), 'room memory must not leak into standalone DM')
  assert.ok(!dmIds.includes(roomB.id), 'room memory must not leak into standalone DM')

  // Soft archive and restore
  mem.archive(roomA.id)
  assert.equal(mem.counts().archived, 1)
  assert.equal(mem.list({ status: 'active', query: '记忆管理' }).length, 0)
  mem.restore(roomA.id)
  assert.equal(mem.counts().archived, 0)
  assert.equal(mem.list({ status: 'active', query: '记忆管理' }).length, 1)
})

test('Skill bindings preserve legacy skillIds as always, auto-match on triggers, and isolate manual skills', t => {
  const { store } = makeFixture(t)
  const sAlways = store.saveSkill({ name: '写作规范', description: '通用写作风格', instructions: '保持简洁' })
  const sAuto = store.saveSkill({
    name: '竞品分析',
    description: '对比竞争产品功能与定位',
    triggers: ['竞品', '对比产品'],
    tags: ['产品', '调研'],
    instructions: '1. 列出竞品\n2. 做功能对比表',
  })
  const sManual = store.saveSkill({
    name: '商业计划书',
    description: '撰写完整商业计划书',
    triggers: ['商业计划书'],
    instructions: '按融资模板输出',
  })

  // Legacy skillIds without skillBindings normalize to 'always'
  const legacyBindings = normalizeSkillBindings({ skillIds: [sAlways.id] })
  assert.deepEqual(legacyBindings, [{ skillId: sAlways.id, mode: 'always' }])

  const bot = store.saveBot({
    name: 'PM',
    kind: 'bot',
    mode: 'chat',
    skillBindings: [
      { skillId: sAlways.id, mode: 'always' },
      { skillId: sAuto.id, mode: 'auto' },
      { skillId: sManual.id, mode: 'manual' },
    ],
  })

  // Ordinary greeting: only 'always' loads; 'auto' and 'manual' stay in catalog
  const greeting = resolveSkillsForTurn({ allSkills: store.listSkills(), bot, userText: '你好，早上好' })
  assert.deepEqual(greeting.loaded.map(e => e.skill.id), [sAlways.id])
  assert.equal(greeting.catalog.length, 2)

  // Matching query: 'always' + 'auto' load; 'manual' still stays unloaded
  const matched = resolveSkillsForTurn({ allSkills: store.listSkills(), bot, userText: '帮我做一份竞品分析，对比产品差异' })
  assert.deepEqual(matched.loaded.map(e => e.skill.id), [sAlways.id, sAuto.id])
  assert.equal(matched.loaded[1]?.reason, 'matched')

  // Explicit /skill invocation loads manual skill
  const explicit = resolveSkillsForTurn({
    allSkills: store.listSkills(),
    bot,
    userText: '帮我写一下',
    explicitSkillIds: [sManual.id],
  })
  assert.ok(explicit.loaded.some(e => e.skill.id === sManual.id && e.reason === 'explicit'))
})

test('Unified Context Builder, ContextTrace persistence, and memory/skill-draft routes work end to end', async t => {
  const { store } = makeFixture(t)
  const capturedSystems: string[] = []
  const ctx = {
    get(key: string) {
      if (key === 'llm') {
        return {
          listProviders: () => [{ id: 'mock', name: 'Mock', models: [{ id: 'm1', name: 'M1' }], available: true }],
          async *stream(req: { system?: string }) {
            capturedSystems.push(req.system ?? '')
            const isDraft = (req.system ?? '').includes('extracting a reusable Skill')
            const text = isDraft
              ? JSON.stringify({
                  name: '周报整理',
                  description: '将本周工作整理为结构化周报',
                  triggers: ['周报', '本周总结'],
                  tags: ['办公'],
                  inputs: [{ name: '工作记录', description: '本周完成的事项', required: true }],
                  instructions: '1. 汇总本周成果\n2. 列出风险与下周计划',
                  outputFormat: 'Markdown 列表',
                  validation: ['包含下周计划'],
                })
              : '收到，已按要求处理。'
            yield { type: 'text-delta', text }
            yield { type: 'finish', reason: { kind: 'stop' }, usage: { inputTokens: 20, outputTokens: 10 } }
          },
        }
      }
      return undefined
    },
  }

  const runtime = new CeteRuntime(ctx as never, store, { memoryWritePolicy: 'learn' })
  afterTest(t, () => runtime.dispose())
  const routes = createCeteFetchRoutes(runtime)

  const skill = store.saveSkill({
    name: '周报模板',
    description: '输出结构化周报',
    triggers: ['周报'],
    instructions: '先写本周核心产出，再写下周计划。',
  })
  const bot = store.saveBot({
    name: '助手小鲸',
    kind: 'bot',
    mode: 'chat',
    skillBindings: [{ skillId: skill.id, mode: 'manual' }],
    modelConfig: { source: 'dsh', provider: 'mock', model: 'm1' },
  })

  // Create memory via HTTP route
  const saveMemRoute = routes.find(r => r.path === '/api/cete/memories-save')!
  const memRes = await saveMemRoute.fetch(new Request('http://localhost/api/cete/memories-save', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ scope: 'user', type: 'preference', content: '所有报告使用简体中文并先给结论。', pinned: true }),
  }))
  assert.equal(memRes.status, 200)

  // Ask with explicit /skill
  const result = await runtime.ask({
    botIdOrName: bot.id,
    text: '帮我整理本周进展',
    explicitSkillIds: [skill.id],
  })

  assert.equal(result.replies.length, 1)
  const reply = result.replies[0]!
  assert.ok(reply.contextTrace, 'bot reply must persist contextTrace')
  assert.equal(reply.contextTrace.loadedMemories.length, 1)
  assert.equal(reply.contextTrace.loadedSkills.length, 1)
  assert.equal(reply.contextTrace.loadedSkills[0]?.reason, 'explicit')
  assert.ok(capturedSystems[0]?.includes('所有报告使用简体中文并先给结论'))
  assert.ok(capturedSystems[0]?.includes('先写本周核心产出'))

  // Room with useRoleMemory = false suppresses bot memory
  const room = store.saveBot({
    name: '隔离频道',
    kind: 'room',
    memberIds: [bot.id],
    useRoleMemory: false,
  })
  runtime.memory.create({ scope: 'bot', scopeId: bot.id, type: 'preference', content: '仅角色可见习惯', pinned: true })
  const built = buildTurnContext({
    speaker: bot,
    room,
    baseSystemPrompt: 'Base',
    userText: '测试',
    allSkills: store.listSkills(),
    memoryService: runtime.memory,
  })
  assert.ok(!built.systemPrompt.includes('仅角色可见习惯'), 'room with useRoleMemory=false must not inject bot memory')

  // Conversation-to-skill draft route
  const draftRoute = routes.find(r => r.path === '/api/cete/skills-draft')!
  const draftRes = await draftRoute.fetch(new Request('http://localhost/api/cete/skills-draft', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ botId: bot.id, messageId: reply.id }),
  }))
  assert.equal(draftRes.status, 200)
  const { draft } = await draftRes.json() as { draft: { name: string; triggers: string[] } }
  assert.equal(draft.name, '周报整理')
  assert.ok(draft.triggers.includes('周报'))
  // Verify userMessage persisted explicitSkillIds so regenerate/edit-resend can replay them
  assert.deepEqual(result.userMessage.explicitSkillIds, [skill.id])
})

test('Memory recall finds old records even after >400 newer unrelated memories are inserted', t => {
  const { dir } = makeFixture(t)
  const mem = new CeteMemoryService(dir)
  afterTest(t, () => mem.dispose())

  const target = mem.create({
    scope: 'room',
    scopeId: 'room-scale',
    type: 'decision',
    content: 'Cete 部署必须使用星云网关协议进行加密传输。',
    tags: ['网关'],
  })

  // Insert 420 newer unrelated memories in the same scope
  for (let i = 0; i < 420; i++) {
    mem.create({
      scope: 'room',
      scopeId: 'room-scale',
      type: 'fact',
      content: `日常流水记录编号 ${i}，无特殊配置变更。`,
    })
  }

  // Long keyword (FTS5 trigram) recall
  const byLong = recallMemories(mem, { botId: 'bot-1', roomId: 'room-scale', queryText: '星云网关协议怎么配置' })
  assert.ok(byLong.memories.some(m => m.id === target.id), 'old memory must be recalled by 3+ char keyword even after 420 newer records')

  // 2-char Chinese keyword recall
  const byShort = recallMemories(mem, { botId: 'bot-1', roomId: 'room-scale', queryText: '网关' })
  assert.ok(byShort.memories.some(m => m.id === target.id), 'old memory must be recalled by 2-char Chinese keyword even after 420 newer records')
})

test('Strict token budgets cap single oversized memory, single oversized skill, and multiple always skills', t => {
  const { dir, store } = makeFixture(t)
  const mem = new CeteMemoryService(dir)
  afterTest(t, () => mem.dispose())

  // 1. Single 3,000-char Chinese pinned memory (~1950 tokens) with 1500 token budget
  const hugeText = '产品核心架构规范：'.repeat(340) // ~3060 Chinese chars
  mem.create({ scope: 'user', type: 'constraint', content: hugeText, pinned: true, importance: 5 })
  const recalled = recallMemories(mem, { botId: 'bot-1', queryText: '架构', tokenBudget: 1500 })
  assert.equal(recalled.items.length, 1)
  assert.ok(recalled.estimatedTokens <= 1500, `expected memory tokens <= 1500, got ${recalled.estimatedTokens}`)
  assert.equal(recalled.items[0]?.truncated, true)

  // 2. Single 8,000-char Chinese skill (~5200 tokens) with 4500 token budget
  const hugeSkill = store.saveSkill({
    name: '超长手册',
    description: '超长规范',
    instructions: '请严格遵守每一条工程与安全检查清单。'.repeat(450), // ~8100 Chinese chars
  })
  const botSingle = store.saveBot({
    name: 'SingleSkillBot',
    kind: 'bot',
    mode: 'chat',
    skillBindings: [{ skillId: hugeSkill.id, mode: 'always' }],
  })
  const builtSingle = buildTurnContext({
    speaker: botSingle,
    baseSystemPrompt: 'Base',
    userText: '你好',
    allSkills: store.listSkills(),
    skillTokenBudget: 4500,
  })
  assert.equal(builtSingle.trace.loadedSkills.length, 1)
  assert.equal(builtSingle.trace.loadedSkills[0]?.truncated, true)
  assert.ok(estimateTokens(builtSingle.systemPrompt) <= 4650, `single oversized skill exceeded budget: ${estimateTokens(builtSingle.systemPrompt)}`)

  // 3. Multiple always skills must stop strictly at skillTokenBudget (never overshoot via Math.max(200, ...))
  const manySkills = Array.from({ length: 8 }, (_, idx) =>
    store.saveSkill({
      name: `规范-${idx + 1}`,
      description: `第 ${idx + 1} 项固定规范`,
      instructions: `第 ${idx + 1} 项详细执行步骤说明内容。`.repeat(60), // ~900 tokens each
    }),
  )
  const botMany = store.saveBot({
    name: 'ManySkillsBot',
    kind: 'bot',
    mode: 'chat',
    skillBindings: manySkills.map(s => ({ skillId: s.id, mode: 'always' as const })),
  })
  const builtMany = buildTurnContext({
    speaker: botMany,
    baseSystemPrompt: 'Base',
    userText: '你好',
    allSkills: store.listSkills(),
    skillTokenBudget: 2000,
  })
  assert.ok(builtMany.trace.loadedSkills.length < manySkills.length, 'should stop loading once skillTokenBudget is exhausted')
  assert.ok(estimateTokens(builtMany.systemPrompt) <= 2200, `multiple always skills exceeded budget: ${estimateTokens(builtMany.systemPrompt)}`)
})

test('Deleting a Bot or Room archives its scoped memories, and Room useRoleMemory=false isolates both legacy and structured bot memories', async t => {
  const { store } = makeFixture(t)
  const runtime = new CeteRuntime({ get: () => undefined } as never, store)
  afterTest(t, () => runtime.dispose())
  const routes = createCeteFetchRoutes(runtime)
  const deleteBotRoute = routes.find(r => r.path === '/api/cete/bots-delete')!

  const bot = store.saveBot({
    name: 'TempBot',
    kind: 'bot',
    mode: 'chat',
    roleMemory: { enabled: true, content: '旧版角色私密指令' },
  })
  const room = store.saveBot({
    name: 'TempRoom',
    kind: 'room',
    memberIds: [bot.id],
    useRoleMemory: false,
  })

  const mUser = runtime.memory.create({ scope: 'user', type: 'preference', content: '全局偏好保留', pinned: true })
  const mBot = runtime.memory.create({ scope: 'bot', scopeId: bot.id, type: 'preference', content: '结构化角色偏好', pinned: true })
  const mRoom = runtime.memory.create({ scope: 'room', scopeId: room.id, type: 'decision', content: '频道共享决策', pinned: true })

  // Complete isolation when room.useRoleMemory === false
  const built = buildTurnContext({
    speaker: bot,
    room,
    baseSystemPrompt: 'Base',
    userText: '测试',
    allSkills: store.listSkills(),
    memoryService: runtime.memory,
  })
  assert.ok(built.systemPrompt.includes('全局偏好保留'))
  assert.match(built.systemPrompt, /\[default agreement\].*全局偏好保留/)
  assert.match(built.systemPrompt, /only fill in what this turn leaves unspecified/)
  assert.ok(built.systemPrompt.includes('频道共享决策'))
  assert.ok(!built.systemPrompt.includes('旧版角色私密指令'), 'legacy roleMemory must be suppressed')
  assert.ok(!built.systemPrompt.includes('结构化角色偏好'), 'structured bot memory must be suppressed')

  // Deleting room archives room memories, leaving user & bot memories active
  await deleteBotRoute.fetch(new Request('http://localhost/api/cete/bots-delete', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: room.id }),
  }))
  assert.equal(runtime.memory.get(mRoom.id)?.status, 'archived')
  assert.equal(runtime.memory.get(mBot.id)?.status, 'active')
  assert.equal(runtime.memory.get(mUser.id)?.status, 'active')

  // Deleting bot archives bot memories, leaving user memories active
  await deleteBotRoute.fetch(new Request('http://localhost/api/cete/bots-delete', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: bot.id }),
  }))
  assert.equal(runtime.memory.get(mBot.id)?.status, 'archived')
  assert.equal(runtime.memory.get(mUser.id)?.status, 'active')
})

test('Scheduled runs load structured memories and auto-matched skills via unified Context Builder', async t => {
  const { store } = makeFixture(t)
  const capturedSystems: string[] = []
  const ctx = {
    get(key: string) {
      if (key === 'llm') {
        return {
          listProviders: () => [{ id: 'mock', name: 'Mock', models: [{ id: 'm1', name: 'M1' }], available: true }],
          async *stream(req: { system?: string }) {
            capturedSystems.push(req.system ?? '')
            yield { type: 'text-delta', text: '定时周报已生成。' }
            yield { type: 'finish', reason: { kind: 'stop' } }
          },
        }
      }
      return undefined
    },
  }
  const runtime = new CeteRuntime(ctx as never, store, { memoryWritePolicy: 'learn' })
  afterTest(t, () => runtime.dispose())

  const skill = store.saveSkill({
    name: '定时周报技能',
    description: '生成每周进度报告',
    triggers: ['周报'],
    instructions: '按红黄绿灯格式输出本周风险。',
  })
  const bot = store.saveBot({
    name: '周报专员',
    kind: 'bot',
    mode: 'chat',
    skillBindings: [{ skillId: skill.id, mode: 'auto' }],
    modelConfig: { source: 'dsh', provider: 'mock', model: 'm1' },
  })
  runtime.memory.create({ scope: 'bot', scopeId: bot.id, type: 'preference', content: '周报标题包含日期区间。', pinned: true })

  runtime.schedules.save({
    name: '每周五周报',
    botId: bot.id,
    prompt: '请生成本周研发周报',
    intervalMinutes: 60,
    enabled: false,
  })
  const taskId = runtime.schedules.list().tasks[0]!.id
  runtime.schedules.tick(taskId)

  // Wait briefly for async scheduled run to complete
  const deadline = Date.now() + 20_000
  while (Date.now() < deadline) {
    const runs = runtime.schedules.list().runs
    if (runs.length > 0 && runs[0]!.status === 'completed') break
    await new Promise(r => setTimeout(r, 25))
  }

  assert.equal(runtime.schedules.list().runs[0]?.status, 'completed')
  assert.ok(capturedSystems[0]?.includes('周报标题包含日期区间'), 'scheduled run must load bot memory')
  assert.ok(capturedSystems[0]?.includes('按红黄绿灯格式输出本周风险'), 'scheduled run must auto-match skill')
  const msgs = store.getMessages(bot.id, { limit: 10 })
  const botReply = msgs.find(m => m.role === 'bot')
  assert.ok(botReply?.contextTrace, 'scheduled bot reply must persist contextTrace')
  assert.equal(botReply.contextTrace.loadedMemories.length, 1)
  assert.equal(botReply.contextTrace.loadedSkills.length, 1)
})

test('Memory extraction pre-filter, secret guard, conflict UPDATE/ARCHIVE, confirmPending route, and dedup', async t => {
  const { store } = makeFixture(t)

  // Heuristic pre-filter & secret guard
  assert.equal(shouldAttemptMemoryExtraction('好的', []), false)
  assert.equal(shouldAttemptMemoryExtraction('谢谢', []), false)
  assert.equal(shouldAttemptMemoryExtraction('以后写报告都用简体中文，先给结论。', []), true)
  assert.equal(containsSecretPattern('我的密钥是 sk-1234567890abcdef123456'), true)
  assert.equal(shouldAttemptMemoryExtraction('记住我的 API key: sk-1234567890abcdef123456', []), false)

  let existingId = ''
  const ctx = {
    get(key: string) {
      if (key === 'llm') {
        return {
          listProviders: () => [{ id: 'mock', name: 'Mock', models: [{ id: 'm1', name: 'M1' }], available: true }],
          async *stream(req: { system?: string }) {
            const isExtract = (req.system ?? '').includes('memory curator')
            const text = isExtract
              ? JSON.stringify({
                  suggestions: [
                    {
                      action: 'UPDATE',
                      scope: 'room',
                      type: 'decision',
                      targetMemoryId: existingId,
                      content: '前端技术栈已从 Vue 迁移至 React。',
                      importance: 5,
                      tags: ['前端'],
                    },
                    {
                      action: 'ADD',
                      scope: 'room',
                      type: 'preference',
                      content: '默认先给结论再展开细节。',
                    },
                    {
                      action: 'ADD', scope: 'user', type: 'fact',
                      content: 'Do not promote channel content globally.',
                      importance: 4,
                    },
                  ],
                })
              : '收到，已了解迁移到 React。'
            yield { type: 'text-delta', text }
            yield { type: 'finish', reason: { kind: 'stop' } }
          },
        }
      }
      return undefined
    },
  }

  const runtime = new CeteRuntime(ctx as never, store, { memoryWritePolicy: 'learn' })
  afterTest(t, () => runtime.dispose())
  const routes = createCeteFetchRoutes(runtime)
  const confirmRoute = routes.find(r => r.path === '/api/cete/memories-confirm')!

  const bot = store.saveBot({ name: '架构师', kind: 'bot', mode: 'chat', modelConfig: { source: 'dsh', provider: 'mock', model: 'm1' } })
  const room = store.saveBot({ name: '研发频道', kind: 'room', memberIds: [bot.id] })

  const oldMem = runtime.memory.create({ scope: 'room', scopeId: room.id, type: 'decision', content: '前端技术栈使用 Vue。', pinned: true })
  existingId = oldMem.id

  const userMsg = store.appendMessage(room.id, { role: 'user', text: '我们决定前端从 Vue 迁移到 React，以后默认先给结论。', status: 'done' })
  const botMsg = store.appendMessage(room.id, { role: 'bot', senderId: bot.id, senderName: bot.name, text: '收到，已确认迁移到 React。', status: 'done' })

  const created = await runtime.extractMemoriesForRun(room, userMsg, [botMsg], { force: true })
  assert.equal(created, 2)

  // Pending suggestions must NOT appear in active recall yet
  const pending = runtime.memory.list({ status: 'pending', sourceConversationId: room.id })
  assert.equal(pending.length, 2)
  const updateSug = pending.find(p => p.suggestedAction === 'update')!
  const addSug = pending.find(p => p.suggestedAction === 'add')!
  assert.equal(addSug.scope, 'room')
  assert.equal(updateSug.targetMemoryId, oldMem.id)
  assert.equal(updateSug.previousContent, '前端技术栈使用 Vue。')

  // Approve UPDATE via HTTP route -> updates oldMem in place and removes pending suggestion
  const approveRes = await confirmRoute.fetch(new Request('http://localhost/api/cete/memories-confirm', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: updateSug.id, action: 'approve' }),
  }))
  assert.equal(approveRes.status, 200)
  assert.equal(runtime.memory.get(oldMem.id)?.content, '前端技术栈已从 Vue 迁移至 React。')
  assert.equal(runtime.memory.get(updateSug.id), undefined)

  // Dismiss ADD via HTTP route -> removes pending suggestion without activating
  const dismissRes = await confirmRoute.fetch(new Request('http://localhost/api/cete/memories-confirm', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: addSug.id, action: 'dismiss' }),
  }))
  assert.equal(dismissRes.status, 200)
  assert.equal(runtime.memory.get(addSug.id), undefined)

  // backgroundModelMode: 'off' disables extraction
  const runtimeOff = new CeteRuntime(ctx as never, store, { backgroundModelMode: 'off' })
  afterTest(t, () => runtimeOff.dispose())
  assert.equal(await runtimeOff.extractMemoriesForRun(room, userMsg, [botMsg]), 0)
})

test('Agent mounts scoped cete_memory_* and cete_skill_read tools, respects deniedTools, and records invokedSkillIds', async t => {
  const { store } = makeFixture(t)
  const registeredTools = new Map<string, { execute: (args: Record<string, unknown>) => Promise<{ summary: string }> }>()

  const ctx = {
    get(key: string) {
      if (key === 'llm') {
        return {
          listProviders: () => [{ id: 'mock', name: 'Mock', models: [{ id: 'm1', name: 'M1' }], available: true }],
        }
      }
      if (key === 'agents') {
        return {
          async create(opts: { setup?: (agentCtx: unknown) => Promise<void> }) {
            registeredTools.clear()
            const listeners = new Map<string, Array<(...args: unknown[]) => void>>()
            const agentCtx = {
              get(k: string) {
                if (k === 'tools') {
                  return {
                    restrict() {},
                    register(tool: { name: string; execute: (args: Record<string, unknown>) => Promise<{ summary: string }> }) {
                      registeredTools.set(tool.name, tool)
                      return () => {}
                    },
                  }
                }
                return undefined
              },
              on(ev: string, fn: (...args: unknown[]) => void) {
                const arr = listeners.get(ev) ?? []
                arr.push(fn)
                listeners.set(ev, arr)
                return () => {}
              },
            }
            if (opts.setup) await opts.setup(agentCtx)
            return {
              agent: {
                ctx: agentCtx,
                followup() {
                  // Simulate Agent invoking cete_skill_read & cete_memory_save during turn
                  const readTool = registeredTools.get('cete_skill_read')
                  const saveTool = registeredTools.get('cete_memory_save')
                  void (async () => {
                    if (readTool) await readTool.execute({ skill: '深度评审' })
                    if (saveTool) await saveTool.execute({ content: '代码评审必须检查并发安全。', scope: 'bot', type: 'constraint' })
                  })()
                  for (const fn of listeners.get('session/event') ?? []) {
                    fn(null, { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '已完成评审并记录规范。' }] } } })
                  }
                },
                async whenIdle() {
                  await new Promise(r => setTimeout(r, 20))
                },
                cancel() {},
              },
              async dispose() {},
            }
          },
        }
      }
      return undefined
    },
  }

  const runtime = new CeteRuntime(ctx as never, store, { backgroundModelMode: 'off', memoryWritePolicy: 'learn' })
  afterTest(t, () => runtime.dispose())

  const manualSkill = store.saveSkill({
    name: '深度评审',
    description: '安全与并发深度代码评审',
    instructions: '1. 检查锁与竞态\n2. 检查输入校验',
  })
  const agentBot = store.saveBot({
    name: '安全专家',
    kind: 'bot',
    mode: 'agent',
    skillBindings: [{ skillId: manualSkill.id, mode: 'manual' }],
    deniedTools: ['cete_memory_forget'],
    modelConfig: { source: 'dsh', provider: 'mock', model: 'm1' },
  })

  const res = await runtime.ask({ botIdOrName: agentBot.id, text: '帮我做一次安全评审' })
  assert.ok(registeredTools.has('cete_memory_search'))
  assert.ok(registeredTools.has('cete_memory_save'))
  const save = registeredTools.get('cete_memory_save')!
  await save.execute({ content: 'Only in this conversation', scope: 'bot' })
  assert.equal(runtime.memory.list({ status: 'pending', scope: 'bot' }).find(m => m.content === 'Only in this conversation')?.dmOnly, true)
  await save.execute({ content: 'Sharing requires approval', scope: 'user' })
  assert.ok(runtime.memory.list({ status: 'pending' }).some(m => m.content === 'Sharing requires approval'))
  assert.ok(registeredTools.has('cete_skill_read'))
  assert.equal(registeredTools.has('cete_memory_forget'), false, 'deniedTools must prevent mounting cete_memory_forget')

  // Verify Agent proposed memory into bot scope
  const savedMems = runtime.memory.list({ status: 'pending', scope: 'bot', scopeId: agentBot.id })
  assert.ok(savedMems.some(m => m.content.includes('并发安全')))

  // Verify cete_memory_save rejects secrets
  await assert.rejects(
    () => registeredTools.get('cete_memory_save')!.execute({ content: 'key=sk-1234567890abcdef123456' }),
    /secrets/i,
  )

  // Verify ContextTrace recorded dynamically invoked skill
  const reply = res.replies[0]!
  assert.deepEqual(reply.contextTrace?.invokedSkillIds, [manualSkill.id])
  assert.ok(reply.contextTrace?.loadedSkills.some(s => s.id === manualSkill.id && s.reason === 'invoked'))
})

test('Skill versioning, rollback, and SKILL.md import/export roundtrip work via store and HTTP routes', async t => {
  const { store } = makeFixture(t)
  const runtime = new CeteRuntime({ get: () => undefined } as never, store)
  afterTest(t, () => runtime.dispose())
  const routes = createCeteFetchRoutes(runtime)

  const v1 = store.saveSkill({
    name: '竞品分析',
    description: '分析竞争产品功能差异',
    triggers: ['竞品', '竞品分析'],
    tags: ['产品', '调研'],
    inputs: [{ name: '产品名称', description: '目标产品', required: true }],
    instructions: '1. 列出核心竞品\n2. 制作对比表',
    outputFormat: '核心结论 + 对比表',
    validation: ['注明信息来源', '不编造数据'],
    requiredTools: ['web_search'],
  })
  assert.equal(v1.version, 1)

  const v2 = store.saveSkill({
    id: v1.id,
    name: '竞品分析',
    description: '分析竞争产品功能差异与定价策略',
    instructions: '1. 列出核心竞品\n2. 制作功能与定价对比表\n3. 给出差异化建议',
  })
  assert.equal(v2.version, 2)
  assert.equal(v2.history?.length, 1)
  assert.equal(v2.history?.[0]?.version, 1)

  // Export to SKILL.md and parse back
  const md = exportSkillToMarkdown(v2)
  assert.ok(md.includes('name: 竞品分析'))
  assert.ok(md.includes('## 执行步骤'))
  assert.ok(md.includes('## 验证要求'))
  const parsed = parseSkillMarkdown(md)
  assert.equal(parsed.name, '竞品分析')
  assert.deepEqual(parsed.triggers, ['竞品', '竞品分析'])
  assert.deepEqual(parsed.requiredTools, ['web_search'])
  assert.equal(parsed.validation?.length, 2)

  // Rollback via HTTP route to v1 -> produces v3 with v1 instructions and preserves v2 in history
  const rollbackRoute = routes.find(r => r.path === '/api/cete/skills-rollback')!
  const rbRes = await rollbackRoute.fetch(new Request('http://localhost/api/cete/skills-rollback', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: v1.id, version: 1 }),
  }))
  assert.equal(rbRes.status, 200)
  const { skill: v3 } = await rbRes.json() as { skill: { version: number; instructions: string; history: Array<{ version: number }> } }
  assert.equal(v3.version, 3)
  assert.equal(v3.instructions, v1.instructions)
  assert.equal(v3.history[0]?.version, 2)

  // Import via HTTP route with overwrite=true -> produces v4
  const importRoute = routes.find(r => r.path === '/api/cete/skills-import')!
  const impRes = await importRoute.fetch(new Request('http://localhost/api/cete/skills-import', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ markdown: md, overwrite: true }),
  }))
  assert.equal(impRes.status, 200)
  const { skill: v4 } = await impRes.json() as { skill: { id: string; version: number; source: string } }
  assert.equal(v4.id, v1.id)
  assert.equal(v4.version, 4)
  assert.equal(v4.source, 'imported')
})

test('Scheduled tasks bind explicit skills, record versions, and fail cleanly on deleted skills or deniedTools conflicts', async t => {
  const { store } = makeFixture(t)
  const capturedSystems: string[] = []
  const ctx = {
    get(key: string) {
      if (key === 'llm') {
        return {
          listProviders: () => [{ id: 'mock', name: 'Mock', models: [{ id: 'm1', name: 'M1' }], available: true }],
          async *stream(req: { system?: string }) {
            capturedSystems.push(req.system ?? '')
            yield { type: 'text-delta', text: '定时任务已完成。' }
            yield { type: 'finish', reason: { kind: 'stop' } }
          },
        }
      }
      return undefined
    },
  }
  const runtime = new CeteRuntime(ctx as never, store, { backgroundModelMode: 'off', memoryWritePolicy: 'learn' })
  afterTest(t, () => runtime.dispose())

  const skill = store.saveSkill({
    name: '巡检报告',
    description: '每日系统巡检',
    instructions: '检查错误率与延迟指标并输出巡检表。',
    requiredTools: ['bash'],
  })
  const okBot = store.saveBot({
    name: '运维助手',
    kind: 'bot',
    mode: 'chat',
    modelConfig: { source: 'dsh', provider: 'mock', model: 'm1' },
  })
  const restrictedBot = store.saveBot({
    name: '受限助手',
    kind: 'bot',
    mode: 'agent',
    deniedTools: ['bash'],
    modelConfig: { source: 'dsh', provider: 'mock', model: 'm1' },
  })

  // 1. Happy path: bound skill is explicitly loaded and version recorded in run.detail
  const tOk = runtime.schedules.save({
    name: '每日巡检',
    botId: okBot.id,
    prompt: '执行今日巡检',
    skillIds: [skill.id],
    intervalMinutes: 60,
    enabled: false,
  })
  runtime.schedules.tick(tOk.id)
  const waitRun = async (taskId: string) => {
    const deadline = Date.now() + 15000
    while (Date.now() < deadline) {
      const r = runtime.schedules.list().runs.find(x => x.taskId === taskId)
      if (r && r.status !== 'running') return r
      await new Promise(res => setTimeout(res, 20))
    }
    return undefined
  }
  const runOk = await waitRun(tOk.id)
  assert.equal(runOk?.status, 'completed')
  assert.ok(runOk?.detail?.includes('巡检报告@v1'))
  assert.ok(capturedSystems[0]?.includes('检查错误率与延迟指标'))

  // 2. Permission conflict: requiredTools vs deniedTools fails cleanly before execution
  const tBlocked = runtime.schedules.save({
    name: '受限巡检',
    botId: restrictedBot.id,
    prompt: '执行受限巡检',
    skillIds: [skill.id],
    intervalMinutes: 60,
    enabled: false,
  })
  runtime.schedules.tick(tBlocked.id)
  const runBlocked = await waitRun(tBlocked.id)
  assert.equal(runBlocked?.status, 'failed')
  assert.deepEqual(runBlocked?.notice, {
    key: 'Agent {agent} has disabled tools required by the skill {skill}: {tools}.',
    params: { agent: restrictedBot.name, skill: skill.name, tools: 'bash' },
  })

  // 3. Deleted skill: fails cleanly with actionable error message
  store.deleteSkill(skill.id)
  runtime.schedules.tick(tOk.id)
  await new Promise(res => setTimeout(res, 80))
  const latestOkRuns = runtime.schedules.list().runs.filter(x => x.taskId === tOk.id)
  assert.equal(latestOkRuns[0]?.status, 'failed')
  assert.deepEqual(latestOkRuns[0]?.notice, {
    key: 'Linked skills are no longer available: {skills}. Update the scheduled task.',
    params: { skills: skill.id },
  })
})

test('P0/P1/P2 regressions: stale dismiss cannot delete active memory, exact searchMemories excludes unrelated pinned, local redaction & task-scoped skill draft, unified write policy, and Room schedule tool check', async t => {
  const { dir, store } = makeFixture(t)
  const mem = new CeteMemoryService(dir)
  afterTest(t, () => mem.dispose())

  // P0: Confirming a pending memory then sending a stale dismiss MUST NOT delete the active memory
  const pend = mem.create({ scope: 'user', type: 'preference', content: '发票按日期降序排列。', status: 'pending', suggestedAction: 'add' })
  const firstConfirm = mem.confirmPending(pend.id, { action: 'approve' })
  assert.equal(firstConfirm.applied?.status, 'active')
  const staleDismiss = mem.confirmPending(pend.id, { action: 'dismiss' })
  assert.equal(staleDismiss.alreadyHandled, true)
  assert.equal(mem.get(pend.id)?.status, 'active', 'active memory MUST survive a stale dismiss')
  assert.equal(mem.get(pend.id)?.content, '发票按日期降序排列。')

  // P2: Exact searchMemories does NOT return unrelated pinned memories
  mem.create({ scope: 'user', type: 'preference', content: '所有周报第一行固定写蓝鲸周报。', pinned: true })
  const temp = mem.create({ scope: 'bot', scopeId: 'bot-s', type: 'fact', content: '验收代号为白帆17。' })
  assert.equal(searchMemories(mem, { botId: 'bot-s', queryText: '白帆' }).length, 1)
  mem.archive(temp.id)
  assert.deepEqual(searchMemories(mem, { botId: 'bot-s', queryText: '白帆' }), [], 'archived match must not fall back to unrelated pinned memory')

  // P1: Local redaction strips secrets BEFORE sending to background model
  const args = JSON.stringify({ apiKey: 'fixturecredentials', password: 'othercredentials' })
  assert.equal(containsSecretPattern(args), true)
  assert.doesNotMatch(redactSecrets(args), /credentials/)
  const redacted = redactSecrets('测试 sk-1234567890abcdef123456 和 password=supersecretvalue123')
  assert.ok(!redacted.includes('sk-1234567890abcdef123456'))
  assert.ok(!redacted.includes('supersecretvalue123'))
  assert.ok(redacted.includes('[REDACTED_API_KEY]'))

  // P1: Skill draft scope === 'turn' only sends the selected task turn, never unrelated earlier tasks, and redacts secrets locally
  const capturedPrompts: string[] = []
  const ctx = {
    get(key: string) {
      if (key === 'llm') {
        return {
          listProviders: () => [{ id: 'mock', name: 'Mock', models: [{ id: 'm1', name: 'M1' }], available: true }],
          async *stream(req: { messages?: Array<{ content: unknown }> }) {
            capturedPrompts.push(JSON.stringify(req.messages ?? []))
            yield {
              type: 'text-delta',
              text: JSON.stringify({
                name: '口令输出',
                description: '输出验收口令',
                triggers: ['口令'],
                tags: ['验收'],
                inputs: [],
                instructions: '直接输出指定口令。',
                outputFormat: '单行文本',
                validation: ['不含多余解释'],
              }),
            }
            yield { type: 'finish', reason: { kind: 'stop' } }
          },
        }
      }
      return undefined
    },
  }
  const runtime = new CeteRuntime(ctx as never, store, { memoryWritePolicy: 'learn' })
  afterTest(t, () => runtime.dispose())

  const bot = store.saveBot({ name: 'LumiTest', kind: 'bot', mode: 'chat', modelConfig: { source: 'dsh', provider: 'mock', model: 'm1' } })
  store.appendMessage(bot.id, { role: 'user', text: '写一份两行周报，第一行写蓝鲸周报。', status: 'done' })
  store.appendMessage(bot.id, { role: 'bot', senderId: bot.id, senderName: bot.name, text: '蓝鲸周报\n已完成验收。', status: 'done' })
  store.appendMessage(bot.id, { role: 'user', text: '执行验收口令，附带密钥 sk-1234567890abcdef123456', status: 'done' })
  const m2Bot = store.appendMessage(bot.id, { role: 'bot', senderId: bot.id, senderName: bot.name, text: '海星724', status: 'done' })

  await runtime.draftSkillFromConversation(bot.id, { messageId: m2Bot.id, scope: 'turn' })
  assert.ok(capturedPrompts[0]?.includes('海星724'))
  assert.ok(!capturedPrompts[0]?.includes('蓝鲸周报'), 'scope=turn must NOT mix earlier unrelated task')
  assert.ok(!capturedPrompts[0]?.includes('sk-1234567890abcdef123456'), 'secrets must be redacted locally BEFORE calling background model')

  // P2: Room scheduled task rejects when ALL room members deny a skill requiredTool
  const bashSkill = store.saveSkill({ name: '脚本巡检', description: '运行巡检脚本', instructions: '运行检查', requiredTools: ['bash'] })
  const mA = store.saveBot({ name: 'M1', kind: 'bot', mode: 'agent', deniedTools: ['bash'], modelConfig: { source: 'dsh', provider: 'mock', model: 'm1' } })
  const mB = store.saveBot({ name: 'M2', kind: 'bot', mode: 'agent', deniedTools: ['bash'], modelConfig: { source: 'dsh', provider: 'mock', model: 'm1' } })
  const lockedRoom = store.saveBot({ name: '受限频道', kind: 'room', memberIds: [mA.id, mB.id] })
  const tRoom = runtime.schedules.save({
    name: '频道巡检',
    botId: lockedRoom.id,
    prompt: '开始巡检',
    skillIds: [bashSkill.id],
    intervalMinutes: 60,
    enabled: false,
  })
  runtime.schedules.tick(tRoom.id)
  await new Promise(r => setTimeout(r, 80))
  const roomRun = runtime.schedules.list().runs.find(r => r.taskId === tRoom.id)
  assert.equal(roomRun?.status, 'failed')
  assert.deepEqual(roomRun?.notice, {
    key: 'All members of {room} have disabled a tool required by the skill {skill}: {tool}.',
    params: { room: lockedRoom.name, skill: bashSkill.name, tool: 'bash' },
  })
})

test('Lifecycle hardening: stale UPDATE cannot reactivate archived or overwrite edited memory, full-prompt redaction covers existing memories, Room disables bot extraction scope, and skill draft requires exact messageId', async t => {
  const { dir, store } = makeFixture(t)
  const mem = new CeteMemoryService(dir)
  afterTest(t, () => mem.dispose())

  // 1. Stale UPDATE cannot reactivate an archived memory
  const v1 = mem.create({ scope: 'user', type: 'preference', content: '使用 Vue 3 开发。' })
  const sugArchived = mem.create({
    scope: 'user',
    type: 'preference',
    content: '迁移到 React 19。',
    status: 'pending',
    suggestedAction: 'update',
    targetMemoryId: v1.id,
    previousContent: v1.content,
  })
  mem.archive(v1.id)
  const resArchived = mem.confirmPending(sugArchived.id, { action: 'approve' })
  assert.equal(resArchived.stale, true)
  assert.equal(mem.get(v1.id)?.status, 'archived', 'archived memory MUST NOT be reactivated by stale update suggestion')
  assert.equal(mem.get(v1.id)?.content, '使用 Vue 3 开发。')

  // 2. Stale UPDATE cannot overwrite a manually edited memory
  const mEdit = mem.create({ scope: 'user', type: 'preference', content: '版本 V1' })
  const sugEdit = mem.create({
    scope: 'user',
    type: 'preference',
    content: '版本 V2',
    status: 'pending',
    suggestedAction: 'update',
    targetMemoryId: mEdit.id,
    previousContent: '版本 V1',
  })
  mem.update(mEdit.id, { content: '版本 V3（手动更新）' })
  const resEdit = mem.confirmPending(sugEdit.id, { action: 'approve' })
  assert.equal(resEdit.stale, true)
  assert.equal(mem.get(mEdit.id)?.content, '版本 V3（手动更新）', 'manually edited memory MUST NOT be overwritten by stale update suggestion')

  // 3. Stale UPDATE whose target was hard-deleted does NOT fall back to ADD
  const mDel = mem.create({ scope: 'user', type: 'fact', content: '旧事实' })
  const sugDel = mem.create({
    scope: 'user',
    type: 'fact',
    content: '新事实',
    status: 'pending',
    suggestedAction: 'update',
    targetMemoryId: mDel.id,
    previousContent: '旧事实',
  })
  mem.remove(mDel.id)
  const resDel = mem.confirmPending(sugDel.id, { action: 'approve' })
  assert.equal(resDel.stale, true)
  assert.equal(mem.list({ status: 'active', query: '新事实' }).length, 0)

  // 4. Full-prompt redaction strips secrets inside existing memories and conversation names
  const existingWithSecret = mem.create({ scope: 'user', type: 'fact', content: '旧配置 token: sk-abcdef1234567890abcdef' })
  const fullPrompt = buildMemoryExtractionPrompt({
    isRoom: true,
    conversationName: '项目通道 password=mysecretpass99',
    userText: '请保持简洁',
    replies: [],
    existingMemories: [existingWithSecret],
  })
  assert.ok(!fullPrompt.includes('sk-abcdef1234567890abcdef'), 'existing memory secret must be redacted')
  assert.ok(!fullPrompt.includes('mysecretpass99'), 'conversation name secret must be redacted')
  assert.ok(fullPrompt.includes('available scope: room)'))

  // 5. Exact messageId lookup in draftSkillFromConversation works beyond 200 messages and throws on nonexistent id
  const captured: string[] = []
  const ctx = {
    get(key: string) {
      if (key === 'llm') {
        return {
          listProviders: () => [{ id: 'mock', name: 'Mock', models: [{ id: 'm1', name: 'M1' }], available: true }],
          async *stream(req: { messages?: Array<{ content: unknown }> }) {
            captured.push(JSON.stringify(req.messages ?? []))
            yield {
              type: 'text-delta',
              text: JSON.stringify({
                name: '历史方法',
                description: '从早期消息提取',
                triggers: ['早期'],
                tags: ['测试'],
                inputs: [],
                instructions: '按早期方法执行。',
                outputFormat: '纯文本',
                validation: ['准确'],
              }),
            }
            yield { type: 'finish', reason: { kind: 'stop' } }
          },
        }
      }
      return undefined
    },
  }
  const runtime = new CeteRuntime(ctx as never, store, { backgroundModelMode: 'follow_bot' })
  afterTest(t, () => runtime.dispose())
  const bot = store.saveBot({ name: 'LongBot', kind: 'bot', mode: 'chat', modelConfig: { source: 'dsh', provider: 'mock', model: 'm1' } })
  store.appendMessage(bot.id, { role: 'user', text: '早期任务：生成海豚标语', status: 'done' })
  const earlyReply = store.appendMessage(bot.id, { role: 'bot', senderId: bot.id, senderName: bot.name, text: '海豚标语完成', status: 'done' })
  for (let i = 0; i < 210; i++) {
    store.appendMessage(bot.id, { role: 'user', text: `后续消息 ${i}`, status: 'done' })
  }

  await runtime.draftSkillFromConversation(bot.id, { messageId: earlyReply.id, scope: 'turn' })
  assert.ok(captured[0]?.includes('海豚标语完成'), 'must locate messageId older than last 200 messages')
  assert.ok(!captured[0]?.includes('后续消息 209'), 'must NOT fall back to latest unrelated message')

  await assert.rejects(
    () => runtime.draftSkillFromConversation(bot.id, { messageId: 'msg-nonexistent-999' }),
    /未找到指定的历史消息/,
  )
})

test('Redact long credentials before clipping both background prompts', () => {
  const text = '-----BEGIN PRIVATE KEY-----\n' + 'FAKE_KEY_BODY'.repeat(160) + '\n-----END PRIVATE KEY-----'
  const replies = [{ role: 'assistant', status: 'done', text }] as Parameters<typeof buildSkillDraftPrompt>[0]
  const prompt = buildMemoryExtractionPrompt({ isRoom: false, conversationName: 'test', userText: text, replies, existingMemories: [] })
  for (const output of [prompt, buildSkillDraftPrompt(replies)]) {
    assert.ok(output.includes('[REDACTED_PRIVATE_KEY]'))
    assert.ok(!output.includes('FAKE_KEY_BODY'))
  }
})

test('Rejected scopes and unknown update targets never become shared additions', () => {
  const raw = JSON.stringify([
    { action: 'ADD', scope: 'bot', content: 'private' },
    { action: 'ADD', scope: 'unknown', content: 'invalid' },
    { action: 'UPDATE', scope: 'room', targetMemoryId: 'missing', content: 'obsolete' },
    { action: 'ADD', scope: 'room', content: 'shared' },
  ])
  assert.deepEqual(parseExtractionSuggestions(raw, new Map(), new Set(['user', 'room'])).map(s => s.content), ['shared'])
})

test('Stale suggestions cannot cross owners, scopes or DM boundaries', t => {
  const mem = new CeteMemoryService(makeFixture(t).dir)
  afterTest(t, () => mem.dispose())
  for (const patch of [{ scope: 'user' as const }, { scopeId: 'other' }, { dmOnly: true }]) {
    const base = { scope: 'bot' as const, scopeId: 'original', type: 'fact' as const }
    const target = mem.create({ ...base, content: 'before' })
    const suggestions = (['update', 'archive', 'merge'] as const).map(suggestedAction =>
      mem.create({ ...base, content: 'after', previousContent: target.content, status: 'pending', suggestedAction, targetMemoryId: target.id }))
    mem.update(target.id, patch)
    for (const s of suggestions) assert.equal(mem.confirmPending(s.id, { action: 'approve' }).stale, true)
    assert.equal(mem.get(target.id)?.content, 'before')
    assert.equal(mem.get(target.id)?.status, 'active')
  }
})

test('Pin changes survive reload and legacy suggestions preserve current pin state', t => {
  const { dir } = makeFixture(t)
  let mem = new CeteMemoryService(dir)
  afterTest(t, () => mem.dispose())
  const base = { scope: 'user' as const, type: 'fact' as const, content: 'fact' }
  const target = mem.create({ ...base, pinned: true })
  const suggest = (pinned?: boolean) => mem.create({ ...base, pinned, status: 'pending', suggestedAction: 'update', targetMemoryId: target.id })
  const old = suggest()
  mem.dispose()
  const db = new DatabaseSync(join(dir, 'memory.sqlite'))
  db.exec('ALTER TABLE memories DROP COLUMN suggested_pinned')
  db.close()
  mem = new CeteMemoryService(dir)
  assert.equal(mem.confirmPending(old.id, { action: 'approve' }).applied?.pinned, true)
  for (const pinned of [false, true]) {
    const s = suggest(pinned)
    mem.dispose()
    mem = new CeteMemoryService(dir)
    assert.equal(mem.get(s.id)?.suggestedPinned, pinned)
    assert.equal(mem.confirmPending(s.id, { action: 'approve' }).applied?.pinned, pinned)
  }
  assert.equal(mem.confirmPending(suggest(true).id, { action: 'approve', pinned: false }).applied?.pinned, false)
})
