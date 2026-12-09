import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import {
  buildTurnContext,
  CeteMemoryService,
  CeteRuntime,
  CeteStore,
  createCeteFetchRoutes,
  normalizeSkillBindings,
  recallMemories,
  resolveSkillsForTurn,
} from '../lib/index.js'

function makeFixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'cete-mem-skill-'))
  const store = new CeteStore(dir)
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return { dir, store }
}

test('SQLite memory service supports hybrid 2-char Chinese + FTS5 trigram search, archive/restore, and strict scope isolation', t => {
  const { dir } = makeFixture(t)
  const mem = new CeteMemoryService(dir)
  t.after(() => mem.dispose())

  const userPref = mem.create({ scope: 'user', type: 'preference', content: '默认使用简体中文回复，先给结论再展开细节。', pinned: true, importance: 5 })
  const roomA = mem.create({ scope: 'room', scopeId: 'room-a', type: 'decision', content: '项目记忆管理采用 SQLite 存储。', tags: ['架构', '周报'] })
  const roomB = mem.create({ scope: 'room', scopeId: 'room-b', type: 'fact', content: '项目 B 的机密预算为 500 万。' })
  const botPublic = mem.create({ scope: 'bot', scopeId: 'bot-1', type: 'constraint', content: '写需求文档时必须附带验收标准。' })
  const botDmOnly = mem.create({ scope: 'bot', scopeId: 'bot-1', type: 'preference', content: '单聊时称呼我为老板。', dmOnly: true })

  // 2-char Chinese search must match ("记忆" and "周报")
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

  const runtime = new CeteRuntime(ctx as never, store)
  t.after(() => runtime.dispose())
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
})
