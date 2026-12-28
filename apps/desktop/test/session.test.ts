import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { CeteRuntime, CeteStore, registerCeteTools } from '../lib/test-runtime.mjs'
import { testTempDir, trackDisposable } from '../../../test/fixtures/cleanup.ts'
import { localAgents, permissions } from '../src/runtime/agent.ts'
import type { Tool } from '../src/runtime/files.ts'
import { DeepSeek } from '../src/runtime/deepseek.ts'
import { official as provider } from '@cete/contracts/providers.ts'

test('Desktop honors clean history and effective file permissions on the actual provider request', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-profile-'), { seedDefaults: false })
  const cwd = testTempDir(t, 'cete-files-')
  const other = testTempDir(t, 'cete-extra-')
  const file = join(other, 'test.md')
  const model = 'deepseek-flash'
  const llm = new DeepSeek(() => ({ model, reasoningEffort: 'off', maxToolSteps: 3 }), () => 'test-only')
  let approvals = 0
  const tools: Tool[] = []
  const services = {
    agents: localAgents(llm, async () => { approvals++; return true }, () => 3, { tools }),
    agentDefaultModel: { currentSelection: () => ({ provider, model }) },
    ceteDesktop: true, permissionPresets: permissions, llm,
  }
  const context = {
    tools: { register(tool: Tool) {
      if (tool.name === 'cete_history') tools.push(tool)
      return () => {}
    } },
    get: (name: keyof typeof services) => services[name], effect() {},
  }
  const runtime = trackDisposable(t, new CeteRuntime(context as never, store, {
    memoryWritePolicy: 'suggest', backgroundModelMode: 'off',
  }))
  registerCeteTools(context as never, runtime)
  const bot = store.saveBot({
    name: 'Reader', mode: 'agent', permissionPreset: 'read-only', deniedTools: ['read'], cwd,
    extraCwds: [other], workspaceWriteCwds: [other],
    roleMemory: { enabled: true, content: 'ROLE-MARKER' },
  })
  const isolated = store.createSession(bot.id, { title: 'Independent', contextMode: 'clean' }).id
  const shared = store.createSession(bot.id, { title: 'Main' }).id
  store.appendMessage(bot.id, { role: 'user', text: 'LEGACY-MARKER', status: 'done' })
  runtime.memory.create({ scope: 'bot', scopeId: bot.id, type: 'constraint', content: 'PERSISTED-MARKER', pinned: true })

  type RequestBody = { messages: { content: string }[]; tools: { function: { name: string; parameters: { type: string } } }[] }
  const requests: RequestBody[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
    requests.push(JSON.parse(String(options.body)))
    const invoke = requests.length % 2 === 1
    // Deliberately request write even when not advertised. Only the authorized turn can reach approval.
    const call = (index: number, name: string, args: object) => ({
      index, id: 'call-' + index, function: { name, arguments: JSON.stringify(args) },
    })
    const delta = invoke ? { tool_calls: [
      call(0, 'write', { file_path: file, content: 'done' }),
      call(1, 'cete_history', { bot: bot.id }),
      call(2, 'cete_history', { bot: bot.id, sessionId: requests.length === 1 ? store.getSession(bot.id).id : isolated }),
    ] } : { content: 'OK' }
    const frame = { choices: [{ delta, finish_reason: invoke ? 'tool_calls' : 'stop' }] }
    return new Response('data: ' + JSON.stringify(frame) + '\n\ndata: [DONE]\n\n')
  })
  const ask = (sessionId: string, text: string) => runtime.ask({ botIdOrName: bot.id, sessionId, text })
  const names = (index: number) => requests[index]!.tools.map(t => t.function.name)
  await ask(isolated, 'CLEAN-MARKER')
  assert.equal(requests.length, 2)
  assert.ok(names(0).includes('list'))
  assert.ok(!names(0).some(name => ['read', 'write', 'edit'].includes(name) || name.startsWith('cete_memory_')))
  assert.doesNotMatch(JSON.stringify(requests[0]!.messages), /ROLE-MARKER|LEGACY-MARKER|PERSISTED-MARKER|写入文件|编辑文件/)
  assert.equal(approvals, 0)
  assert.equal(existsSync(file), false)
  const steps = (sessionId: string) => store.readAllMessages({ targetId: bot.id, sessionId }).at(-1)?.steps
  assert.deepEqual(steps(isolated)?.map(step => step.status), ['error', 'done', 'error'])
  assert.match(requests[1]!.messages.at(-2)!.content, /CLEAN-MARKER/)
  assert.doesNotMatch(JSON.stringify(requests[1]!.messages), /LEGACY-MARKER/)

  store.saveBot({ ...bot, permissionPreset: 'workspace-write' })
  await ask(shared, 'Write now')
  assert.equal(requests.length, 4)
  assert.ok(names(2).includes('write') && !names(2).includes('read'))
  assert.ok(names(2).some(name => name.startsWith('cete_memory_')))
  for (const tool of requests[2]!.tools) assert.equal(tool.function.parameters.type, 'object', tool.function.name)
  const prompt = JSON.stringify(requests[2]!.messages)
  assert.ok(requests[2]!.messages[0]!.content.includes(JSON.stringify(realpathSync.native(other))))
  assert.ok(requests[2]!.messages[0]!.content.includes('Primary (read-only)'))
  assert.match(prompt, /ROLE-MARKER/)
  assert.match(prompt, /PERSISTED-MARKER/)
  assert.doesNotMatch(prompt, /CLEAN-MARKER|LEGACY-MARKER/)
  assert.equal(approvals, 1, steps(shared)?.[0]?.resultPreview)
  assert.equal(readFileSync(file, 'utf8'), 'done')
  assert.deepEqual(steps(shared)?.map(step => step.status), ['done', 'done', 'error'])
  assert.match(requests[3]!.messages.at(-2)!.content, /Write now/)
  assert.doesNotMatch(JSON.stringify(requests[3]!.messages), /CLEAN-MARKER|LEGACY-MARKER/)
})
