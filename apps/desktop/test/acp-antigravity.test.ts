import './plan-fixture.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { PassThrough } from 'node:stream'
import { createInterface } from 'node:readline'
import { contextWindow } from '@cete/contracts/reasoning.ts'
import { describeModel } from '@cete/contracts/model-options.ts'
import { antigravityAccounts, parseAntigravityModels as parse } from '../official/plans/antigravity/cli.ts'
import { groupAcpModels } from '../src/runtime/acp.ts'
const parseAntigravityModels = (text: string) => parse(text, rows => groupAcpModels(rows, 'antigravity'))
import { listedModels } from '../official/plans/chatgpt/index.ts'
import { AcpClient, resolveGroupedModelId } from '../src/runtime/acp.ts'
import { workspaceScope } from '../src/runtime/workspace.ts'
import { acpAccess, encodeAcpPrompt, mapPermissionKind, selectPermissionOption } from '../src/runtime/acp-agent.ts'
import { desktopApproval } from '../src/runtime/policy.ts'

test('parseAntigravityModels groups effort variants and keeps standalone models', () => {
  const raw = [
    'gemini-4-neon-high\tGemini Neon (High)',
    'gemini-4-neon-xhigh\tGemini Neon (XHigh)',
    'gemini-4-neon-medium\tGemini Neon (Medium)',
    'gemini-4-neon-low\tGemini Neon (Low)',
    'gemini-pro-orchestrator-neon\tOrchestrator (Neon)',
    'claude-opus-5-5-low\tClaude Opus 5.5 (Low)',
    'claude-opus-5-5-high\tClaude Opus 5.5 (High)',
  ].join('\n')

  const models = parseAntigravityModels(raw)
  assert.equal(models.length, 3)

  assert.equal(models[0]?.slug, 'gemini-4-neon')
  assert.equal(models[0]?.name, 'Gemini Neon')
  assert.deepEqual(models[0]?.efforts, ['low', 'medium', 'high', 'xhigh'])
  assert.equal(models[0]?.defaultEffort, 'medium')
  assert.equal(models[0]?.contextWindow, 1_048_576)
  assert.equal(models[0]?.variants?.xhigh, 'gemini-4-neon-xhigh')

  assert.equal(models[1]?.slug, 'gemini-pro-orchestrator-neon')
  assert.equal(models[1]?.name, 'Orchestrator (Neon)')
  assert.equal(models[1]?.efforts, undefined)
  assert.equal(models[1]?.contextWindow, 1_048_576)

  assert.equal(models[2]?.slug, 'claude-opus-5-5')
  assert.equal(models[2]?.name, 'Claude Opus 5.5')
  assert.deepEqual(models[2]?.efforts, ['low', 'high'])
  assert.equal(models[2]?.defaultEffort, 'high')
  assert.equal(models[2]?.contextWindow, 1_000_000)

  const state = { connected: true, models }
  assert.equal(resolveGroupedModelId(state.models, 'gemini-4-neon', 'xhigh'), 'gemini-4-neon-xhigh')
  assert.equal(resolveGroupedModelId(state.models, 'gemini-4-neon'), 'gemini-4-neon-medium')
  assert.equal(resolveGroupedModelId(state.models, 'gemini-pro-orchestrator-neon'), 'gemini-pro-orchestrator-neon')
})

test('AntigravityAccounts handles missing, unauthenticated, connect, live window update, and disconnect', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'cete-ag-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'antigravity.json')

  let mode: 'missing' | 'unauthenticated' | 'ok' = 'missing'
  const service = antigravityAccounts(file, async () => {
    if (mode !== 'ok') return { status: mode }
    return { status: 'ok', models: parseAntigravityModels('gemini-4-neon-high\tGemini Neon (High)\ngemini-4-neon-low\tGemini Neon (Low)') }
  })

  assert.equal((await service.manage({ kind: 'connect' })).status, 'missing')
  assert.equal(service.status().connected, false)

  mode = 'unauthenticated'
  assert.equal((await service.manage({ kind: 'connect' })).status, 'unauthenticated')
  assert.equal(service.status().connected, false)

  mode = 'ok'
  const connected = await service.manage({ kind: 'connect' })
  assert.equal(connected.status, 'ok')
  assert.equal(connected.state.connected, true)
  assert.equal(connected.state.models[0]?.slug, 'gemini-4-neon')

  assert.equal(service.recordContextWindow('gemini-4-neon', 2_000_000), true)
  assert.equal(service.status().models[0]?.contextWindow, 2_000_000)

  const reloaded = antigravityAccounts(file, async () => ({ status: 'missing' }))
  assert.equal(reloaded.status().connected, true)
  assert.equal(reloaded.status().models[0]?.contextWindow, 2_000_000)

  await reloaded.manage({ kind: 'disconnect' })
  assert.equal(reloaded.status().connected, false)
  assert.deepEqual(reloaded.status().models, [])
})

test('AcpClient handles initialize, session/new, streaming chunks, tool events, permissions, and usage_update', async () => {
  const toServer = new PassThrough()
  const toClient = new PassThrough()
  const client = AcpClient.fromStreams(toServer, toClient, () => {
    toServer.end()
    toClient.end()
  }, 'antigravity')

  let permissionReply: Record<string, unknown> | undefined
  let receivedSystemAppend: string | undefined
  const serverLines = createInterface({ input: toServer })
  serverLines.on('line', line => {
    const msg = JSON.parse(line) as { id?: number; method?: string; params?: Record<string, unknown>; result?: Record<string, unknown> }
    if (!msg.method && msg.id === 99) {
      permissionReply = msg.result
      toClient.write(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 's1', update: { sessionUpdate: 'tool_call_update', toolCallId: 'tc1', status: 'completed', content: [{ type: 'text', text: 'file saved' }] } } }) + '\n')
      toClient.write(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 's1', update: { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'thinking...' } } } }) + '\n')
      toClient.write(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 's1', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Done!' } } } }) + '\n')
      toClient.write(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 's1', update: { sessionUpdate: 'usage_update', used: 1200, size: 1048576 } } }) + '\n')
      toClient.write(JSON.stringify({ jsonrpc: '2.0', id: 4, result: { stopReason: 'end_turn', usage: { inputTokens: 1000, outputTokens: 200, cachedReadTokens: 100 } } }) + '\n')
      return
    }
    if (msg.method === 'initialize') {
      toClient.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1, agentCapabilities: { _meta: { antigravity: { systemPrompt: { append: true } } } } } }) + '\n')
    } else if (msg.method === 'session/new') {
      const meta = msg.params?._meta as { antigravity?: { systemPrompt?: { append?: string } } } | undefined
      receivedSystemAppend = meta?.antigravity?.systemPrompt?.append
      toClient.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 's1' } }) + '\n')
    } else if (msg.method === 'session/set_model') {
      toClient.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {} }) + '\n')
    } else if (msg.method === 'session/prompt') {
      toClient.write(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 's1', update: { sessionUpdate: 'tool_call', toolCallId: 'tc1', title: 'write_file', kind: 'edit', rawInput: { path: 'a.txt' } } } }) + '\n')
      toClient.write(JSON.stringify({ jsonrpc: '2.0', id: 99, method: 'session/request_permission', params: { sessionId: 's1', toolCall: { toolCallId: 'tc1', title: 'write_file', kind: 'edit' }, options: [{ optionId: 'allow', name: 'Allow once', kind: 'allow_once' }, { optionId: 'deny', name: 'Deny', kind: 'reject_once' }] } }) + '\n')
    }
  })

  await client.initialize('1.0.0')
  assert.equal(client.supportsSystemPromptAppend, true)
  const { sessionId } = await client.newSession({ cwd: '/tmp', systemPromptAppend: 'Be concise.' })
  assert.equal(sessionId, 's1')
  assert.equal(receivedSystemAppend, 'Be concise.')
  await client.setModel('s1', 'gemini-4-neon-high')

  const texts: string[] = []
  const thoughts: string[] = []
  const calls: string[] = []
  const results: string[] = []
  let observedSize: number | undefined

  const res = await client.prompt('s1', [{ type: 'text', text: 'hello' }], {
    onText: t => texts.push(t),
    onReasoning: r => thoughts.push(r),
    onToolCall: c => calls.push(c.title),
    onToolResult: r => results.push(r.output),
    onUsage: u => { if (u.size) observedSize = u.size },
    onPermission: async req => selectPermissionOption(req.options, true),
  })

  assert.deepEqual(permissionReply, { outcome: { outcome: 'selected', optionId: 'allow' } })
  assert.deepEqual(thoughts, ['thinking...'])
  assert.deepEqual(texts, ['Done!'])
  assert.deepEqual(calls, ['write_file'])
  assert.deepEqual(results, ['file saved'])
  assert.equal(observedSize, 1_048_576)
  assert.equal(res.contextWindow, 1_048_576)
  assert.deepEqual(res.usage, { inputTokens: 1000, outputTokens: 200, cacheReadTokens: 100 })
  client.close()
})

test('contextWindow fallbacks and listedModels cover ChatGPT, OpenAI, Gemini, and Antigravity', () => {
  assert.equal(contextWindow('chatgpt', 'gpt-6.3-astra'), 272_000)
  assert.equal(contextWindow('chatgpt', 'gpt-5.6-luna'), 272_000)
  assert.equal(contextWindow('openai', 'gpt-4.1-mini'), 1_047_576)
  assert.equal(contextWindow('openai', 'gpt-4o'), 128_000)
  assert.equal(contextWindow('gemini', 'gemini-helium'), 1_048_576)
  assert.equal(contextWindow('antigravity', 'gemini-4-neon'), 1_048_576)
  assert.equal(contextWindow('antigravity', 'claude-opus-5-5'), 1_000_000)

  const parsed = listedModels({
    models: [
      { slug: 'gpt-6.3-astra', display_name: 'GPT-6.3-Astra', visibility: 'list', max_context_window: 272_000 },
      { slug: 'gpt-6.2-sol', display_name: 'GPT-6.2-Sol', visibility: 'list' },
    ],
  })
  assert.equal(parsed[0]?.contextWindow, 272_000)
  assert.equal(parsed[1]?.contextWindow, undefined)

  const desc = describeModel({
    provider: 'chatgpt',
    model: 'gpt-6.2-sol',
    reasoningEffort: 'medium',
    planStates: { chatgpt: { active: 'oaiapp_1', accounts: [], models: parsed } },
  }, 'chatgpt', 'gpt-6.2-sol')
  assert.equal(desc.window, 272_000)
})

test('encodeAcpPrompt includes data-URL images and flattens multi-turn history', () => {
  const blocks = encodeAcpPrompt([
    { role: 'user', content: [{ type: 'text', text: 'Look at this' }, { type: 'image', attachment: { url: 'data:image/png;base64,AAAA' } }] },
  ], 'System rule', true)
  assert.equal(blocks.length, 2)
  assert.equal(blocks[0]?.type, 'text')
  assert.deepEqual(blocks[1], { type: 'image', mimeType: 'image/png', data: 'AAAA' })
})

test('ACP checks the requested operation and workspace before automatic approval', t => {
  const dir = mkdtempSync(join(tmpdir(), 'cete-acp-files-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const scope = workspaceScope(realpathSync.native(dir))
  assert.equal(selectPermissionOption([{ optionId: 'all', kind: 'allow_always', name: 'Always allow' }], true), undefined)
  assert.equal(selectPermissionOption([{ optionId: 'no', name: 'Do not allow' }], true), undefined)
  const check = (kind: string, rawInput: unknown) => acpAccess({ kind, title: 'curl https://example.com', rawInput }, scope, () => true)
  assert.equal(check('execute', {}), 'tool')
  assert.equal(check('read', { file_path: 'ok.md' }), 'read')
  assert.equal(check('edit', { TargetFile: 'ok.md' }), 'edit')
  assert.equal(check('read', { path: '.env' }), 'deny')
  assert.equal(check('edit', { path: '../outside' }), 'deny')
  assert.equal(check('edit', { file_path: 'ok.md', command: 'echo test' }), 'tool')
  assert.equal(check('edit', {}), 'tool')
  assert.equal(check('delete', { path: 'ok.md' }), 'tool')
  assert.equal(acpAccess({ kind: 'read', rawInput: { path: 'ok.md' } }, scope, () => false), 'deny')
})

test('ACP web search permissions map to web and auto-allow under auto policy', () => {
  for (const [kind, title] of [['search', 'web_search'], ['tool', 'search_web'], ['fetch', 'fetch_url'], ['web', 'browser']] as const) {
    const mapped = mapPermissionKind(kind, title)
    assert.equal(mapped, 'web')
    assert.equal(desktopApproval('auto', { kind: mapped, tool: title }), 'allow')
  }
})
