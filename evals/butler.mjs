// Exercise both creation paths against an isolated roster. Never load a real workspace.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CeteRuntime, CeteStore, registerCeteTools } from '../packages/dsh-plugin/lib/index.js'
import { BUTLER_CREATION_GUIDANCE, BUTLER_SYSTEM_PROMPT } from '../packages/contracts/src/butler.ts'
import { host } from './host.mjs'
import { evaluationKey } from './key.mjs'
import { provider } from './provider.mjs'

const model = 'deepseek-flash'
const trace = { calls: [] }
const llm = provider(model, trace, await evaluationKey())
const ctx = host(model, llm, trace, '')
const registered = new Map()
ctx.tools = { register(tool) { registered.set(tool.name, tool); return () => {} } }
const dir = mkdtempSync(join(tmpdir(), 'cete-butler-'))
const store = new CeteStore(dir, { seedDefaults: false })
const runtime = new CeteRuntime(ctx, store, { backgroundModelMode: 'off', enableAgentMode: true })
const signal = AbortSignal.timeout(120000)
try {
  registerCeteTools(ctx, runtime)
  const prompts = [
    '创建一个名叫「清样」的中文编辑，只核对我发来的长篇论文摘要，标明论证断点、证据缺口和夸大结论，不用工具，不直接改稿。',
    '组建「候鸟研究」团队，总管先派工再汇总，数据分析师用文件工具复算原始观测表，独立复核员只报告异常并退回原作者。项目约定是保留原始记录、按季度分层并区分缺失值和零值。',
  ]
  for (const [i, instruction] of prompts.entries()) {
    const draft = await runtime.draftTeam(instruction, !i, signal)
    assert.equal(store.listBots().length, 0)
    assert.ok(draft.roles.every(r => r.description && r.systemPrompt))
    if (!i) {
      assert.equal(draft.roles[0].name, '清样')
      assert.equal(draft.roles[0].mode, 'chat')
    } else {
      assert.equal(draft.name, '候鸟研究')
      assert.equal(draft.roomMode, 'coordinator')
      assert.match(draft.channelMemory, /季度/)
      assert.match(draft.roles[0].systemPrompt, /统筹|协调|分派|派工|分配|分工/)
      assert.ok(draft.roles.some(r => r.mode === 'agent' && /复算/.test(r.systemPrompt)))
    }
    console.log('draft', draft.roles.map(r => [r.name, r.mode, r.systemPrompt.length]))
  }

  const tools = ['cete_bot_list', 'cete_bot_manage'].map(name => {
    const { description, parameters } = registered.get(name)
    if (parameters.type === 'object') return { name, description, parameters }
    const properties = Object.fromEntries(Object.entries(parameters).map(([k, { required, ...v }]) => [k, v]))
    return { name, description, parameters: { type: 'object', properties,
      required: Object.keys(parameters).filter(k => parameters[k].required) } }
  })
  const messages = [{ role: 'system', content: BUTLER_SYSTEM_PROMPT.zh + '\n\n' + BUTLER_CREATION_GUIDANCE }]
  async function turn(content) {
    messages.push({ role: 'user', content })
    for (let i = 0; i < 10; i++) {
      const answer = await llm.complete(messages, tools, signal, 1200)
      messages.push(answer)
      if (!answer.tool_calls?.length) return
      for (const call of answer.tool_calls) {
        const args = JSON.parse(call.function.arguments)
        assert.ok(tools.some(t => t.name === call.function.name))
        if (call.function.name === 'cete_bot_manage') assert.equal(args.action, 'create')
        const result = await registered.get(call.function.name).execute(args, { signal })
        messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) })
      }
    }
    assert.fail('Butler did not finish')
  }
  await turn('只给我方案，暂不创建。需要一个叫「存储迁移」的团队，三人，负责人派工汇总、开发者修改代码并做回归测试、独立复核者只报问题交回开发者。项目约定是保留旧版兼容性。')
  assert.equal(store.listBots().length, 0)
  await turn('按刚才的方案直接创建三名成员和群聊，使用托管目录，保存项目约定。')
  const room = store.requireBot('存储迁移')
  assert.equal(room.roomMode, 'coordinator')
  assert.equal(room.memberIds.length, 3)
  assert.match(room.channelMemory, /兼容/)
  const members = room.memberIds.map(id => store.requireBot(id))
  assert.ok(members.every(r => r.description && r.systemPrompt))
  assert.match(members[0].systemPrompt, /派工|分配|分工|统筹|协调/)
  assert.ok(members.some(r => r.mode === 'agent' && /回归/.test(r.systemPrompt)))
  assert.ok(members.some(r => /不修改|只报|只进行|不得修改|禁止修改/.test(r.systemPrompt)))
  console.log('created', members.map(r => [r.name, r.mode, r.systemPrompt.length]), trace.calls.length)
} finally {
  runtime.dispose()
  rmSync(dir, { recursive: true, force: true })
}
